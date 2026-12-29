// Frame positions join one scan. Writes target the exact browser document.
const QuestionFrame = {
  localQuestions: new Map(),
  inbound: new Map(),
  path(view) {
    const parts = [];
    while (view !== view.top) {
      const parent = view.parent;
      let i = 0;
      while (i < parent.length && parent[i] !== view) i++;
      if (i === parent.length) throw new Error('题目框架已移除');
      parts.unshift(i);
      view = parent;
    }
    return parts.join('.');
  },
  allowed(frame) {
    try {
      const url = new URL(frame.getAttribute('src') || frame.src, frame.ownerDocument.baseURI);
      return /^https?:$/.test(url.protocol) && /(^|\.)(chaoxing|xuexitong)\.com$/i.test(url.hostname);
    } catch { return false; }
  },
  async exportFrame() {
    if (window === window.top || !this.installed) return null;
    try { if (window.parent.document) return null; } catch { /* Cross-origin subtree. */ }
    const path = this.path(window);
    const result = await QuestionCollector.collectOnce(document, { remote: true });
    const locals = new Map();
    const sections = result.sections.map(section => ({ header: section.header,
      questions: section.questions.map(question => {
        locals.set(question.questionKey, question);
        return QuestionSnapshot.question(question);
      }) }));
    this.localQuestions = locals;
    return { ...result, sections, path };
  },
  async scan(frames) {
    if (!frames.length) return [];
    const response = await this.send({ action: 'scanQuestionFrames' }, 2500).catch(() => null);
    const results = new Map(response?.frames?.map(frame => [frame.result.path, frame]));
    const collect = path => {
      const frame = results.get(path);
      if (!frame?.documentId) return [{ sections: [], pendingFrames: 1 }];
      results.delete(path);
      const { result, documentId } = frame;
      for (const section of result.sections) for (const question of section.questions) {
        question.remote = { documentId, key: question.questionKey };
        question.questionKey = `${documentId}/${question.questionKey}`;
      }
      return [result, ...result.children.flatMap(collect)];
    };
    return frames.flatMap(frame => frame.contentWindow ? collect(this.path(frame.contentWindow)) : [{ sections: [], pendingFrames: 1 }]);
  },
  async send(message, timeoutMs, signal) {
    signal?.throwIfAborted();
    let timer, cancel;
    const stopped = new Promise((_, reject) => {
      cancel = () => {
        if (message.requestId) chrome.runtime.sendMessage({ action: 'cancelQuestionWrite',
          remote: message.remote, requestId: message.requestId }).catch(() => {});
        reject(signal?.reason || Object.assign(new Error('题目框架响应超时'), { examSaveError: Boolean(message.snap?.exam) }));
      };
      timer = setTimeout(cancel, timeoutMs);
      signal?.addEventListener('abort', cancel, { once: true });
    });
    try { return await Promise.race([chrome.runtime.sendMessage(message), stopped]); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  },
  async apply(remote, snap, answer, { signal, timeoutSeconds } = {}) {
    const requestId = AIAnswerEnvelope.token();
    const response = await this.send({ action: 'writeQuestion', remote, snap, answer, timeoutSeconds, requestId },
      AIConfig.normalizeTimeoutSeconds(timeoutSeconds) * 1000, signal);
    if (response?.error || !response?.result) throw Object.assign(new Error(response?.error || '题目所在页面已失效'),
      { examSaveError: response?.examSaveError === true });
    return response.result;
  },
  async applyLocal(data, signal) {
    const { snap, remote } = data;
    const question = this.localQuestions.get(remote.key);
    if (!question || snap.questionKey !== `${remote.documentId}/${remote.key}` || question.id !== snap.id ||
        !QuestionSnapshot.same({ ...question, questionKey: snap.questionKey }, snap)) {
      throw new Error('题目已变化，请刷新后重新生成');
    }
    const result = await AIAnswerCore.applyAnswerToQuestion(question, data.answer, { signal, timeoutSeconds: data.timeoutSeconds });
    if (!result.ok) return result;
    const current = AIAnswerCore.parseQuestionContainer(question.container, question.docRef, question.sectionHeader);
    this.localQuestions.set(remote.key, current);
    return { ...result, question: { ...QuestionSnapshot.question(current), questionKey: snap.questionKey, index: snap.index, remote },
      editorState: JSON.stringify(current.existingAnswer ?? null) };
  },
  install() {
    if (this.installed) return;
    this.installed = true;
    if (window === window.top) return;
    chrome.runtime.onMessage.addListener((message, sender, reply) => {
      if (sender.id !== chrome.runtime.id || sender.tab || !message.requestId) return;
      if (message.action === 'cancelQuestionWrite') {
        this.inbound.get(message.requestId)?.abort();
        reply({ cancelled: true });
        return;
      }
      if (message.action !== 'writeQuestion') return;
      const controller = new AbortController();
      this.inbound.set(message.requestId, controller);
      this.applyLocal(message, controller.signal).then(result => reply({ result }),
        error => reply({ error: error.message, examSaveError: error.examSaveError === true }))
        .finally(() => this.inbound.delete(message.requestId));
      return true;
    });
  }
};
FK.question.scan.frame = QuestionFrame;
