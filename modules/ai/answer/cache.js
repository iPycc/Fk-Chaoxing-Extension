const AIAnswerCache = {
  snapshots: new Map(),
  put(snapshotId, question, answer) {
    if (!snapshotId || !question?.questionKey) return;
    if (!this.snapshots.has(snapshotId)) this.snapshots.set(snapshotId, new Map());
    this.snapshots.get(snapshotId).set(question.questionKey, { questionKey: question.questionKey, answer,
      content: JSON.stringify(QuestionSnapshot.content(question)) });
    while (this.snapshots.size > 3) this.snapshots.delete(this.snapshots.keys().next().value);
  },
  get(snapshotId, questions = []) {
    const cache = this.snapshots.get(snapshotId);
    if (!cache) return [];
    return questions.flatMap((question, index) => {
      const item = cache.get(question.questionKey);
      return item && item.content === JSON.stringify(QuestionSnapshot.content(question)) ? [{ index, answer: item.answer }] : [];
    });
  },
  carry(previous, current, questions) {
    if (!previous || previous === current) return;
    for (const { index, answer } of this.get(previous, questions)) this.put(current, questions[index], answer);
    this.clear(previous);
  },
  remove(snapshotId, questions) {
    const cache = this.snapshots.get(snapshotId);
    for (const question of questions) cache?.delete(question.questionKey);
  },
  count(snapshotId) { return this.snapshots.get(snapshotId)?.size || 0; },
  clear(snapshotId) { if (snapshotId) this.snapshots.delete(snapshotId); else this.snapshots.clear(); }
};
FK.ai.answer.cache = AIAnswerCache;
