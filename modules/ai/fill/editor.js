const AIFillEditor = {
  expected(question, answer) {
    return question.type === 'fill_blank' ? answer.answers : answer.answer;
  },
  actual(question) { return AIFillVerify.current(question); },
  matches(target, expected) {
    const plain = value => value.replace(/\r\n?/g, '\n');
    if (target.textarea && !target.iframe && !target.inputDiv && !/^answerEditor/i.test(target.textarea.id)
        && !target.root?.querySelector('.edui-editor') && !target.textarea.closest('.edui-editor')) {
      return plain(target.textarea.value) === plain(expected);
    }
    const html = AIAnswerCore.buildEditorHtml(expected);
    if (target.textarea && target.textarea.value !== html) return false;
    for (const node of [target.iframe?.contentDocument?.body, target.inputDiv]) {
      if (node && AIAnswerCore.readCodeText(node).trim() !== plain(expected).trim()) return false;
    }
    return true;
  }
};
FK.ai.fill.editor = AIFillEditor;
