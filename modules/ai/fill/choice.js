const AIFillChoice = {
  expected(question, answer) {
    const values = question.type === 'multiple_choice' ? answer.answers : [answer.answer];
    return Array.isArray(values) ? [...values].sort() : [];
  },
  actual(question) { return AIAnswerCore.selectedChoiceLetters(question); }
};
FK.ai.fill.choice = AIFillChoice;
