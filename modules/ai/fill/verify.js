const AIFillVerify = {
  result(ok, status, expected, actual, rolledBack = false) {
    return { ok: Boolean(ok), status: status || (ok ? 'written' : 'verification_failed'), expected, actual, rolledBack };
  },
  current(question) {
    return question?.type === 'programming' ? AIAnswerCore.readProgramContent(question.programTarget)
      : AIAnswerCore.parseQuestionContainer(question.container, question.docRef, question.sectionHeader)?.existingAnswer;
  },
  capture(question) {
    const previous = this.current(question);
    if (previous == null) throw new Error('无法读取原答案');
    const entries = [];
    const remember = (node, read, write) => {
      if (!node?.isConnected) throw new Error('答题控件已失效');
      const value = read();
      entries.push({ node, read, write, value });
    };
    const property = (node, key) => remember(node, () => node[key], value => { node[key] = value; });
    const attribute = (node, key) => remember(node, () => node.getAttribute(key), value => {
      if (value === null) node.removeAttribute(key);
      else node.setAttribute(key, value);
    });
    const editor = target => {
      if (!target?.textarea && !target?.iframe && !target?.inputDiv) throw new Error('无法读取编辑器');
      if (target.textarea) {
        if (target.textarea.disabled || target.textarea.readOnly) throw new Error('答题控件只读');
        property(target.textarea, 'value');
      }
      if (target.iframe) property(target.iframe.contentDocument?.body, 'innerHTML');
      if (target.inputDiv) property(target.inputDiv, 'innerHTML');
    };
    if (question.type === 'programming') {
      const target = question.programTarget;
      if (target.kind === 'code') remember(target.element, () => AIAnswerCore.readProgramContent(target),
        value => AIAnswerCore.writeProgramContent(target, value));
      else editor(target);
    } else if (question.type === 'short_answer' || question.type === 'fill_blank') {
      const targets = question.type === 'fill_blank' ? question.fillTargets : question.shortAnswerTargets;
      if (!Array.isArray(previous) || previous.length !== targets.length) throw new Error('原答案数量不完整');
      targets.forEach(editor);
    } else if (question.type === 'matching' || question.type === 'sorting') {
      for (const target of DropdownQuestions.getTargets(question.container, question.type)) {
        const node = target.select || target.span;
        attribute(node, 'value');
        property(node, target.select ? 'selectedIndex' : 'innerHTML');
        const label = target.box?.querySelector('.chosen-single span');
        if (label) property(label, 'innerHTML');
      }
      const owner = question.container.closest('.singleQuesId') || question.container;
      for (const field of owner.querySelectorAll('input[type="hidden"]')) {
        if (/^answer(?:s|type)?\d+$/.test(field.name || field.id)) property(field, 'value');
      }
    } else {
      for (const target of question.choiceTargets) {
        if (target.input) property(target.input, 'checked');
        if (target.marker) attribute(target.marker, 'class');
        attribute(target.item, 'aria-checked');
        attribute(target.item, 'aria-pressed');
      }
      const field = AIAnswerCore.choiceAnswerInput(question);
      if (field) property(field, 'value');
    }
    if (!entries.length) throw new Error('缺少可恢复的原答案');
    return entries;
  },
  restore(entries) {
    if (!entries?.length) return false;
    let restored = true;
    for (const { node, read, write, value } of entries) {
      try {
        if (read() === value) continue;
        write(value);
        if (node.matches('input, textarea, select')) AIAnswerCore.dispatchChoiceEvents(node);
      } catch { restored = false; }
    }
    for (const { node, read, value } of entries) {
      try { if (!node.isConnected || read() !== value) restored = false; }
      catch { restored = false; }
    }
    return restored;
  }
};
FK.ai.fill.verify = AIFillVerify;
