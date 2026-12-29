const QuestionKey = {
  identities: new WeakMap(),
  nextId: 0,
  identity(node) {
    if (!this.identities.has(node)) this.identities.set(node, ++this.nextId);
    return this.identities.get(node);
  },
  framePath(doc = document) {
    return doc === document ? 'top' : `doc${this.identity(doc)}`;
  },
  from(question = {}, context = {}) {
    if (question.questionKey) return question.questionKey;
    const container = question.container;
    const owner = container?.closest?.('.singleQuesId');
    const frame = context.framePath || this.framePath(question.docRef || context.doc || document);
    const platformId = question.subquestionId || question.itemId || container?.getAttribute?.('itemid') ||
      container?.getAttribute?.('qid') || owner?.getAttribute?.('data') || owner?.id || container?.id;
    const parent = question.parentId ? encodeURIComponent(question.parentId) + '/' : '';
    if (platformId) return `${frame}:${parent}${encodeURIComponent(platformId)}`;
    if (container) return `${frame}:node${this.identity(container)}`;
    return JSON.stringify([frame, context.header, question.title, question.options, context.ordinal ?? question.index]);
  }
};
FK.question.model.key = QuestionKey;
