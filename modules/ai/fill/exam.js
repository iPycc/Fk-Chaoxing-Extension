// This function runs in the page world. Its return value travels through chrome.scripting.
function saveExamInPage(request) {
  return new Promise(resolve => {
    let view = window;
    for (const index of request.framesPath) view = view.frames[index];
    const doc = view.document;
    const container = doc.getElementById(request.containerId);
    if (!container || !/^sigleQuestionDiv_\d+$/.test(request.containerId)) {
      resolve({ ok: false, sent: false, error: '题目已变化，无法暂存' });
      return;
    }
    const qid = request.containerId.slice('sigleQuestionDiv_'.length);
    let finished = false, sent = false, poll, timeout;
    const cancel = () => finish('已停止等待暂存，已发出的请求仍可能完成');
    const finish = error => {
      if (finished) return;
      finished = true;
      clearInterval(poll);
      clearTimeout(timeout);
      window.removeEventListener(request.cancelEvent, cancel);
      resolve({ ok: !error, error, sent });
    };
    window.addEventListener(request.cancelEvent, cancel, { once: true });
    const fieldsMatch = () => {
      const fields = Array.from(container.querySelectorAll('input, textarea')).filter(field =>
        /^answers?\d+$/.test(field.name) || /^answerEditor\d+$/.test(field.name));
      const frames = container.querySelectorAll('iframe');
      return fields.length && fields.length === request.fields.length && request.fields.every((expected, index) => {
        const field = fields[index];
        return field.name === expected.name && field.id === expected.id && field.value === expected.value;
      }) && frames.length === request.frames.length && request.frames.every((expected, index) =>
        frames[index].id === expected.id && frames[index].contentDocument?.body?.innerHTML === expected.html);
    };
    const idle = () => !view.submitOnce && !view.submitAjaxHandle && !view.Edit_Timed_Saving &&
      !view.Edit_LocalCache_Saving && !view.Ueditor_Attachment_Saving;
    const step = () => {
      if (finished) return;
      try {
        if (doc.getElementById('answerMode')?.value !== '1') throw new Error('当前页面不支持整卷单题暂存');
        if (!container.isConnected || !fieldsMatch()) throw new Error('答题区已变化，暂存未确认');
        if (sent) return;
        if (!idle()) return;
        if (typeof view.submitForm !== 'function' || typeof view.setStuAnswerOfSomeQues !== 'function' ||
            typeof view.$ !== 'function') {
          throw new Error('页面未提供可用的单题暂存能力，请刷新后重试');
        }
        // Only answerEditor* is a UEditor; writing questions use a plain textarea
        // and passing it to UE.getEditor creates a broken instance.
        for (const textarea of container.querySelectorAll('textarea[id^="answerEditor"]')) {
          if (!view.UE?.getEditor) throw new Error('页面编辑器尚未准备好');
          const editor = view.UE.getEditor(textarea.id);
          if (!editor?.setContent || !editor.sync) throw new Error('页面编辑器尚未准备好');
          editor.sync();
        }
        const wrapped = view.$(container);
        view.setStuAnswerOfSomeQues(wrapped);
        if (!fieldsMatch()) throw new Error('原生答案字段与填写内容不一致，已暂停暂存');
        sent = true;
        const unsaved = container.classList.contains('_unsavedstate');
        const card = doc.getElementById(`answerSheet${qid}`);
        const active = card?.classList.contains('active');
        view.submitForm(true, wrapped, result => {
          if (finished) return;
          try {
            if (!container.isConnected || !fieldsMatch()) throw new Error('暂存期间答题区已变化，结果未确认');
            const confirmed = result === true || result?.success === true || result?.status === true;
            const changed = unsaved || (!active && card?.classList.contains('active'));
            if (result === false || result?.success === false || result?.status === false ||
                container.classList.contains('_unsavedstate') || (!confirmed && !changed)) {
              throw new Error('页面未确认本次暂存，请检查单题保存状态');
            }
            finish();
          } catch (error) { finish(error.message); }
        });
      } catch (error) { finish(error.message); }
    };
    timeout = setTimeout(() => finish('等待单题暂存超时'), request.timeoutMs);
    poll = setInterval(step, 100);
    step();
  });
}

const AIFillExam = {
  async save(container, signal, timeoutMs, onDispatch) {
    const controls = Array.from(container.querySelectorAll('input, textarea')).filter(field =>
      /^answers?\d+$/.test(field.name) || /^answerEditor\d+$/.test(field.name));
    if (!controls.length) throw new Error('未找到原生答案字段');
    const fields = controls.map(field => ({ id: field.id, name: field.name, value: field.value }));
    const frames = Array.from(container.querySelectorAll('iframe')).map(frame =>
      ({ id: frame.id, html: frame.contentDocument?.body?.innerHTML }));
    const framesPath = [];
    for (let view = container.ownerDocument.defaultView; view !== window; view = view.parent) {
      const index = Array.from(view.parent.frames).indexOf(view);
      if (index < 0 || view === view.parent) throw new Error('题目框架已移除');
      framesPath.unshift(index);
    }
    const cancelEvent = 'cx-cancel-' + AIAnswerEnvelope.token();
    const cancel = () => chrome.runtime.sendMessage({ action: 'cancelExamSave', cancelEvent }).catch(() => {});
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      onDispatch?.();
      const response = await chrome.runtime.sendMessage({ action: 'saveExam', request: {
        containerId: container.id, framesPath, fields, frames, timeoutMs, cancelEvent
      } });
      if (response?.sent === false && !response.ok) {
        throw Object.assign(new Error(response.error || '页面未发出暂存请求'), { sent: false });
      }
      signal?.throwIfAborted();
      if (response?.ok !== true) throw new Error(response?.error || '页面未确认暂存');
      if (!container.isConnected || controls.some((node, i) => !node.isConnected || node.value !== fields[i].value)) {
        throw new Error('暂存期间答题区已变化');
      }
      return true;
    } finally { signal?.removeEventListener('abort', cancel); }
  }
};
FK.ai.fill.exam = AIFillExam;
