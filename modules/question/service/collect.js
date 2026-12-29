// Unified question collection service.
const QuestionCollector = {
  extractors: [ExamExtractor, HomeworkExtractor],
  snapshot: null,
  live: [],
  pending: null,
  getExtractor(doc = document) {
    let url = '';
    try { url = doc.location?.href || doc.defaultView?.location?.href || ''; } catch (_) { /* Cross-origin. */ }
    return this.extractors.find(extractor => extractor.canHandle(url)) || HomeworkExtractor;
  },

  findHeaderTitle(doc) {
    for (const selector of ['h2.mark_title', '.ceyan_name h3', '.newTestTitle .TestTitle_name']) {
      const text = doc.querySelector(selector)?.textContent?.trim();
      if (text) return text;
    }
    const heading = Array.from(doc.querySelectorAll('h1, h2')).find(node =>
      /章节详情|章节测验|作业|考试/.test(node.textContent || ''));
    return heading?.textContent?.trim() || '';
  },

  local(doc, parser) {
    const header = this.findHeaderTitle(doc) || doc.title || '';
    const extractor = this.getExtractor(doc);
    const questions = extractor.extract(doc, true, node => parser(node, doc, header)).map((question, ordinal) => {
      if (question.container) return question;
      // Title-only fallback questions can be referenced, but have no writable controls.
      const questionKey = QuestionKey.from(question, { doc, header, ordinal });
      return { ...question, sectionHeader: header, questionKey, id: questionKey,
        fillTargets: [], shortAnswerTargets: [], choiceTargets: [], blankCount: 0, existingAnswer: [] };
    });
    return questions.length ? [{ header, questions }] : [];
  },

  async collectOnce(rootDoc = document, { parser, remote = false } = {}) {
    parser ||= (container, doc, header) => AIAnswerCore.parseQuestionContainer(container, doc, header);
    if (rootDoc === document && typeof CopyEnabler !== 'undefined') await CopyEnabler.ready();
    const { docs, frames, loading } = QuestionTree.walk(rootDoc);
    const sections = docs.flatMap(doc => this.local(doc, parser));
    let pendingFrames = 0, remoteLoading = 0, remoteEncrypted = 0, remoteIncomplete = 0;
    const children = remote ? frames.map(frame => QuestionFrame.path(frame.contentWindow)) : [];
    if (!remote) {
      for (const response of await QuestionFrame.scan(frames)) {
        sections.push(...response.sections);
        pendingFrames += response.pendingFrames;
        remoteLoading += response.loadingFrames || 0;
        remoteEncrypted += response.encryptedNodes || 0;
        remoteIncomplete += response.incompleteQuestions || 0;
      }
    }
    const seen = new Set();
    let incompleteQuestions = 0;
    sections.forEach(section => {
      section.questions = (section.questions || []).filter((question, ordinal) => {
        question.questionKey = QuestionKey.from(question, { header: section.header,
          doc: question.docRef || rootDoc, ordinal });
        if (!question.title || !question.type ||
            (['single_choice', 'multiple_choice'].includes(question.type) && !question.options?.length) ||
            (question.type === 'sorting' && !question.sortingLabels?.length) ||
            (question.type === 'matching' && !(question.matchingGroups?.left?.length && question.matchingGroups?.right?.length)) ||
            (question.type === 'fill_blank' && !question.blankCount)) incompleteQuestions++;
        if (seen.has(question.questionKey)) { incompleteQuestions++; return false; }
        seen.add(question.questionKey);
        return true;
      });
    });
    return {
      sections: sections.filter(section => section.questions.length), pendingFrames,
      children, loadingFrames: loading + remoteLoading,
      encryptedNodes: docs.reduce((sum, doc) => sum + doc.querySelectorAll('.font-cxsecret').length, 0) + remoteEncrypted,
      incompleteQuestions: incompleteQuestions + remoteIncomplete
    };
  },

  async collectForExtraction() {
    const result = await this.collectStable();
    if (result.status !== 'stable') throw new Error(QuestionReport.message(result.diagnostics));
    const { sections } = result;
    return { sections, count: result.snapshot.items.length, content: this.formatSections(sections) };
  },

  async collectStable({ parser, maxMs } = {}) {
    if (this.pending) return this.pending;
    this.pending = this.runStable({ parser, maxMs }).finally(() => { this.pending = null; });
    return this.pending;
  },

  async runStable({ parser, maxMs } = {}) {
    const result = await QuestionStable.wait(() => this.collectOnce(document, { parser }), document, { maxMs });
    const live = (result.sections || []).flatMap(section => section.questions);
    const snapshot = result.status === 'stable' ? QuestionSnapshot.create(live, { status: result.status }) : null;
    result.snapshot = snapshot;
    result.diagnostics = QuestionReport.create(result);
    if (result.status === 'stable') { this.snapshot = snapshot; this.live = live; }
    return result;
  },

  collectLive() { return this.collectStable(); },

  async collectAll() {
    const result = await this.collectStable();
    if (result.status !== 'stable') throw new Error(QuestionReport.message(result.diagnostics));
    return this.formatSections(result.sections);
  },

  async collectFromDocumentRecursive(doc) {
    const result = doc === document ? await this.collectStable() : await this.collectOnce(doc);
    return result.sections;
  },

  formatSections(sections) {
    const lines = [];
    let number = 0;
    const inline = text => text.replace(/\s+/g, ' ').trim();
    sections.forEach(({ header, questions }) => {
      if (!questions?.length) return;
      if (header) lines.push(`# ${header}`, '');
      let previousParent = null;
      questions.forEach(question => {
        const parent = question.parentId ? `${question.parentId}\n${question.parentTitle}` : null;
        if (question.parentTitle && parent !== previousParent) lines.push(`## 大题：${question.parentTitle}`, '');
        previousParent = parent;
        // 旧版采集结果可能把页面编号单独放在正文前一行，合并空白后就无法区分。
        const stem = question.title.replace(/^\d+\s*\n\s*(?=【[^】\n]+题】)/, '');
        const title = question.type === 'programming' || stem.includes(' | ') ? stem : inline(stem);
        lines.push(`${++number}. ${question.subquestionNumber ? `（子题 ${question.subquestionNumber}）` : ''}${title}`);
        (question.options || []).forEach(option => {
          lines.push(inline(option.replace(/^([A-Z])\.\s*\1\s*\n\s*(?=\S)/, '$1. ')));
        });
        if (question.type === 'matching' && question.matchingGroups) {
          lines.push('第1组：', ...question.matchingGroups.left.map(item => `${item.id}. ${inline(item.text)}`),
            '第2组：', ...question.matchingGroups.right.map(item => `${item.id}. ${inline(item.text)}`));
        }
        lines.push('');
      });
    });
    return lines.join('\n');
  },

  setupListener() { QuestionFrame.install(); },
  init() { this.setupListener(); }
};

FK.question.service.collect = QuestionCollector;
