const QuestionSnapshot = {
  version: 2,
  revision: 0,
  fields: ['type', 'title', 'options', 'blankCount', 'parentTitle', 'parentId', 'subquestionId',
    'subquestionNumber', 'images', 'parentImages', 'examContainerId', 'matchingGroups', 'sortingLabels',
    'answerDraft', 'codeStatus', 'existingAnswer', 'editorHtml'],
  transient: new Set(['container', 'docRef', 'examContainer', 'fillTargets', 'shortAnswerTargets', 'programTarget', 'choiceTargets']),
  content(question) { return this.fields.map(key => question[key] ?? null); },
  question(question, context = {}) {
    const plain = {};
    for (const [key, value] of Object.entries(question || {})) {
      if (this.transient.has(key) || typeof value === 'function') continue;
      try { plain[key] = structuredClone(value); }
      catch (_) { try { plain[key] = JSON.parse(JSON.stringify(value)); } catch (_) { /* DOM value. */ } }
    }
    plain.questionKey = QuestionKey.from(question, context);
    return plain;
  },
  create(questions, meta = {}) {
    const createdAt = Date.now();
    const items = questions.map((question, index) => ({ ...this.question(question, { ...meta, ordinal: index }), index: index + 1 }));
    const signature = JSON.stringify(items.map(item => [item.questionKey, ...this.content(item)]));
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return Object.freeze({ ...meta, version: this.version, id: `${createdAt}-${this.revision}`,
      revision: String(this.revision), createdAt, items: Object.freeze(items) });
  },
  same(left, right) {
    return Boolean(left && right && left.questionKey === right.questionKey &&
      JSON.stringify(this.content(left)) === JSON.stringify(this.content(right)));
  }
};
FK.question.model.snapshot = QuestionSnapshot;
