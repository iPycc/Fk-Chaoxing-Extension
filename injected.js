// Chaoxing Copy & Paste Helper - Injected Page Script
// This script runs in the page context to access window.UE (UEditor instances)

(function() {
  'use strict';

  // Synchronous bridge to the page-owned CodeMirror 5 instance. DOM line nodes
  // may be virtualized, so they must never be treated as the complete source.
  document.addEventListener('CX_CODE_EDITOR_READ', event => {
    const element = event.target;
    const editor = element?.CodeMirror;
    if (!editor?.getValue) return;
    element.dataset.cxCodeValue = editor.getValue();
  });
  document.addEventListener('CX_CODE_EDITOR_WRITE', event => {
    const element = event.target;
    const editor = element?.CodeMirror;
    if (!editor?.setValue || !element.hasAttribute('data-cx-code-write')) return;
    editor.setValue(element.dataset.cxCodeWrite);
    element.dataset.cxCodeWritten = 'true';
  });

  function handlePaste(e, instance) {
    if (!e.isTrusted || instance.body?.contentEditable === 'false') return;
    const doc = e.target.ownerDocument || document;
    const clipboardData = e.clipboardData || window.clipboardData;
    
    // 仅处理文本粘贴
    const text = clipboardData?.getData?.('text/plain') || 
                 window.clipboardData?.getData?.('Text') || '';
    
    if (text) {
      e.stopPropagation();
      if (insertText(doc, text)) {
        e.preventDefault();
        syncUEditorContent(instance);
      }
    }
  }

  /**
   * Insert text at cursor position
   * @param {Document} doc - Document object
   * @param {string} text - Text to insert
   */
  function insertText(doc, text) {
    // 尝试使用 execCommand 插入文本
    if (doc.execCommand?.('insertText', false, text)) {
      return true;
    }
    
    // 回退方案：使用 Selection API
    const selection = doc.getSelection();
    if (selection?.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const textNode = doc.createTextNode(text);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    }
    
    return false;
  }

  function dispatchChangeEvents(target) {
    if (!target?.dispatchEvent) return;

    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function normalizeEditorHtml(html) {
    const normalized = String(html || '').trim();
    const plainText = normalized
      .replace(/<br\s*\/?>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();

    return plainText || /<(?:img|svg|math|video|audio|object|embed|canvas|table)\b/i.test(normalized) ? normalized : '<p><br/></p>';
  }

  function getInstanceDocument(instance) {
    return instance?.textarea?.ownerDocument
      || instance?.container?.ownerDocument
      || instance?.iframe?.ownerDocument
      || document;
  }

  function syncBlankPreview(textarea, html) {
    if (!textarea) return;

    if (textarea.value !== html) {
      textarea.value = html;
      dispatchChangeEvents(textarea);
    }

    if (!/^answerEditor/.test(textarea.id)) return;

    const inputDivId = textarea.id.replace(/^answerEditor/, 'inpDiv');
    const inputDiv = textarea.ownerDocument?.getElementById(inputDivId);
    if (inputDiv && inputDiv.innerHTML !== html) {
      inputDiv.innerHTML = html;
    }
  }

  function syncUEditorContent(instance) {
    if (!instance) return;

    let html = '';
    try {
      html = typeof instance.getContent === 'function'
        ? instance.getContent()
        : instance.body?.innerHTML || '';
    } catch (err) {
      html = instance.body?.innerHTML || '';
    }

    if (!html && instance.body?.innerHTML) html = instance.body.innerHTML;
    if (html == null || (!html && !instance.body)) return;
    html = normalizeEditorHtml(html);

    try {
      if (typeof instance.sync === 'function') {
        instance.sync();
      }
    } catch (err) {
      // 忽略同步异常，继续手动补齐显示层
    }

    let textarea = instance.textarea || null;
    const ownerDoc = getInstanceDocument(instance);
    if (!textarea && instance.key) {
      textarea = ownerDoc.getElementById(instance.key);
    }
    if (!textarea && instance.container) {
      textarea = instance.container.parentElement?.querySelector(
        'textarea[id^="answerEditor"], textarea[id^="answer"]:not([id^="answertype"])'
      ) || null;
    }

    syncBlankPreview(textarea, html);

  }

  function monitorUEditor() {
    const bound = new WeakSet();
    let attempts = 0;
    const check = () => {
      for (const instance of Object.values(window.UE?.instants || {})) {
        const body = instance?.body;
        if (!body || bound.has(body) || instance.options?.readonly || instance.options?.disabled) continue;
        bound.add(body);
        body.addEventListener('paste', event => handlePaste(event, instance), true);
        body.addEventListener('blur', () => syncUEditorContent(instance), true);
      }
      if (++attempts < 40) setTimeout(check, 500);
    };
    check();
  }

  function monitorDialogueState() {
    if (!window.location.pathname.startsWith('/mooc2-ans-vue/situationalDialogue')) return;

    let boundVm = null;
    let unwatch = null;
    const emit = requestId => {
      const vm = document.querySelector('.chat-page')?.__vue__;
      const send = () => window.postMessage({
        type: 'CX_DIALOGUE_STATE',
        requestId,
        isSending: document.querySelector('.chat-page')?.__vue__ === vm &&
          typeof vm?.isSending === 'boolean' && typeof vm.$watch === 'function' ? vm.isSending : null
      }, location.origin);
      if (typeof vm?.$nextTick === 'function') vm.$nextTick(send);
      else send();
    };
    const bind = () => {
      const vm = document.querySelector('.chat-page')?.__vue__ || null;
      if (vm === boundVm) return;
      unwatch?.();
      boundVm = vm;
      unwatch = typeof vm?.$watch === 'function' && typeof vm.isSending === 'boolean'
        ? vm.$watch('isSending', () => emit(null), { immediate: true }) : null;
      if (!unwatch) emit(null);
    };

    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'CX_DIALOGUE_STATE_REQUEST') return;
      bind();
      emit(event.data.requestId);
    });
    const observe = () => {
      new MutationObserver(bind).observe(document.documentElement, { childList: true, subtree: true });
      bind();
    };
    if (document.documentElement) observe();
    else document.addEventListener('DOMContentLoaded', observe, { once: true });
  }

  monitorDialogueState();

  // 启动 UEditor 监控
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', monitorUEditor);
  } else {
    monitorUEditor();
  }

})();
