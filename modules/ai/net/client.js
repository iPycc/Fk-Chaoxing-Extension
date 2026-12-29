// Provider request client.
const AIApi = {
  buildPrompt(questions) {
    const payload = {
      questions: questions.map((question, index) => ({
        questionIndex: index + 1,
        questionKey: question.questionKey,
        pageIndex: question.index || index + 1,
        type: question.type,
        title: question.title,
        parentTitle: question.parentTitle || '',
        subquestionId: question.subquestionId || '',
        subquestionNumber: question.subquestionNumber || '',
        images: [...(question.parentImages || []), ...(question.images || [])],
        blankCount: question.blankCount || 0,
        options: Array.isArray(question.options) ? question.options : [],
        existingAnswer: question.existingAnswer ?? null,
        ...(question.type === 'programming' ? { answerDraft: question.answerDraft || '', codeStatus: question.codeStatus || 'unavailable' } : {}),
        ...(question.type === 'matching' ? { matchingGroups: question.matchingGroups } : {})
      }))
    };

    return `题目数据如下：\n${JSON.stringify(payload, null, 2)}`;
  },

  questionIndices(keys = [], questions = []) {
    const indices = new Map();
    for (const question of questions) {
      if (!Number.isInteger(question.index) || question.index < 1) continue;
      indices.set(question.questionKey || `${question.index}:${question.id}`, question.index);
      indices.set(`${question.index}:${question.id}`, question.index);
    }
    return keys.filter(key => indices.has(key)).map(key => indices.get(key));
  },

  requestText(request, questions = request.context) {
    if (request.mode !== 'chat') {
      const keys = new Set(request.target.map(q => q.questionKey));
      const extra = request.context.filter(q => !keys.has(q.questionKey));
      return `${this.buildPrompt(request.target)}\n\n辅助题目上下文：\n${this.buildPrompt(extra)}\n\n请解答作答目标。`;
    }
    const indices = keys => this.questionIndices(keys, questions).join('、');
    const reference = indices(request.referenceKeys || request.context.map(q => q.questionKey || `${q.index}:${q.id}`));
    const added = indices(request.addedKeys);
    const updated = indices(request.updatedKeys);
    const focus = indices(request.focusKeys);
    return [
      ...(reference ? [`本轮引用：第 ${reference} 题。`] : []),
      ...(added ? [`本轮加入资料：第 ${added} 题。`] : []),
      ...(updated ? [`本轮更新资料：第 ${updated} 题，以最新题目资料为准。`] : []),
      ...(focus ? [`最近引用范围：第 ${focus} 题；具体讨论对象以用户输入为准。`] : []),
      `本轮输入：\n${request.input || '仅加入题目资料，暂不解答。'}`
    ].join('\n');
  },

  buildMessages(config, request, history = []) {
    const protocol = request.protocolToken ? `\n\n${AIAnswerEnvelope.instruction(request.protocolToken, request.mode, request.structuredOnly)}` : '';
    const system = { role: 'system', content: AIConfig.buildSystemPrompt(config, request.mode) + protocol };
    if (request.mode === 'chat') {
      return [system,
        ...(request.context.length ? [{ role: 'user', content: this.withImages(
          `当前批次题目资料：\n${this.buildPrompt(request.context)}`, request.context) }] : []),
        ...history, { role: 'user', content: this.requestText(request) }];
    }
    return [system, ...history, { role: 'user', content: this.withImages(this.requestText(request), request.context) }];
  },

  withImages(text, questions = []) {
    const content = [{ type: 'text', text }];
    const seen = new Set();
    questions.forEach((question, index) => {
      [...(question.parentImages || []), ...(question.images || [])].forEach(image => {
        if (!image?.url || seen.has(image.url)) return;
        if (!/^https?:\/\//i.test(image.url) && !/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(image.url)) return;
        seen.add(image.url);
        content.push({ type: 'text', text: `第 ${question.index || index + 1} 题引用图片：${image.alt || '题目图片'}（相同 URL 的图片可供其他子题共同引用）` });
        content.push({ type: 'image_url', image_url: { url: image.url } });
      });
    });
    return content.length > 1 ? content : text;
  },

  normalizeConfig(config = {}) {
    return AIConfig.normalize(config);
  },

  async loadConfig() {
    const data = await chrome.storage.local.get(['aiProfiles', 'activeAiProfileId', 'aiConfig']);
    return AIConfig.selected(data) || this.normalizeConfig();
  },

  validateConfig(config) {
    if (!config.baseUrl) {
      throw new Error('请先配置 AI API 地址');
    }
    AIConfig.endpoint(config.baseUrl);
    if (!config.apiKey) {
      throw new Error('请先配置 AI API 密钥');
    }
    if (!config.model) {
      throw new Error('请先配置模型 ID');
    }
  },

  async getAnswers(questions, requestConfig) {
    const config = requestConfig ? this.normalizeConfig(requestConfig) : await this.loadConfig();
    const request = { mode: 'answer', context: questions, target: questions, protocolToken: AIAnswerEnvelope.token() };
    this.validateConfig(config);
    const timeouts = config.timeouts || await AIConfig.loadBatchSettings();

    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        type: 'AI_API_REQUEST',
        data: {
          config,
          timeouts,
          messages: this.buildMessages(config, request)
        }
      }, (response) => {
        if (chrome.runtime.lastError) {
          const error = new Error(chrome.runtime.lastError.message);
          error.retryable = true;
          reject(error);
          return;
        }
        if (response && response.success) {
          try {
            const envelope = AIAnswerEnvelope.parse(response.data, request.protocolToken);
            resolve(JSON.stringify(envelope.data));
          } catch (error) { reject(error); }
        } else {
          const error = new Error(response?.error || 'AI API 请求失败');
          error.retryable = response?.retryable === true || !response;
          error.contextLimit = response?.contextLimit === true;
          reject(error);
        }
      });
    });
  },

  stripCodeFence(text = '') {
    const trimmed = String(text || '').trim();
    const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return fenced ? fenced[1].trim() : trimmed;
  },

  normalizeAnswerEntry(entry, question, index) {
    const base = { questionIndex: index + 1, type: question.type };
    const invalid = () => { throw AIAnswerValidate.error(`第 ${index + 1} 题的答案格式不正确`); };
    const field = question.type === 'matching' ? 'pairs'
      : ['sorting', 'fill_blank', 'multiple_choice'].includes(question.type) ? 'answers' : 'answer';
    if (['answer', 'answers', 'pairs'].some(key => key !== field && key in entry)) invalid();
    const value = entry[field];
    const letter = item => typeof item === 'string' && /^[A-Z]$/.test(item);
    if (field === 'pairs') {
      if (!Array.isArray(value) || !value.every(pair => typeof pair?.left === 'string' && letter(pair.right))) invalid();
      return { ...base, pairs: value };
    }
    if (field === 'answers') {
      if (!Array.isArray(value)) invalid();
      if (question.type === 'fill_blank') {
        if (value.length > question.blankCount || !value.every(item => typeof item === 'string')) invalid();
        return { ...base, answers: value.map(item => item.trim()) };
      }
      if (!value.every(letter)) invalid();
      return { ...base, answers: value };
    }
    if (typeof value !== 'string' || (question.type === 'single_choice' && !letter(value))) invalid();
    return { ...base, answer: question.type === 'programming' ? value : value.trim() };
  },

  choiceLabels(question) {
    return (question.options || []).map((option, index) =>
      String(option).match(/^\s*([A-Z])[.、．]/i)?.[1]?.toUpperCase() || String.fromCharCode(65 + index));
  },

  validateAnswer(answer, question) {
    if (answer.error) return answer.error;
    const labels = this.choiceLabels(question);
    if (['single_choice', 'multiple_choice'].includes(question.type) && new Set(labels).size !== labels.length) {
      return '题目选项编号重复';
    }
    if (question.type === 'single_choice') {
      return labels.includes(answer.answer) ? '' : '单选答案不在题目选项中';
    }
    if (question.type === 'multiple_choice') {
      if (!Array.isArray(answer.answers) || !answer.answers.length) return '多选答案为空';
      if (new Set(answer.answers).size !== answer.answers.length) return '多选答案包含重复选项';
      return answer.answers.every(value => labels.includes(value)) ? '' : '多选答案包含题目中不存在的选项';
    }
    if (question.type === 'fill_blank') {
      const values = answer.answers;
      // Allow partial answers: unfilled blanks stay empty for manual work.
      return Array.isArray(values) && values.length <= question.blankCount && values.some(Boolean)
        ? '' : '填空答案数量不完整';
    }
    if (question.type === 'sorting' || question.type === 'matching') {
      return DropdownQuestions.validateAnswer(question, answer) || '';
    }
    return typeof answer.answer === 'string' && answer.answer.trim() ? '' : '答案为空';
  },

  parseAnswers(responseText, questions) {
    const raw = this.stripCodeFence(responseText);
    let parsed;

    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      const error = new Error('AI 返回内容不是合法 JSON');
      error.retryable = true;
      throw error;
    }

    return AIAnswerValidate.entries(parsed, questions, { complete: true }).map(entry => entry.answer);
  }
};

FK.ai.net.client = AIApi;
