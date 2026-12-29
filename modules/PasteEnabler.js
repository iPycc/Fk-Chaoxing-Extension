const PasteEnabler = {
  init() {
    const style = document.createElement('style');
    style.textContent = '.singleQuesId, .singleQuesId *, .TiMu, .TiMu *, .question-item, .question-item * { user-select:text!important }';
    if (document.documentElement) (document.head || document.documentElement).append(style);
    else document.addEventListener('DOMContentLoaded', () => document.head.append(style), { once: true });
    for (const type of ['copy', 'paste', 'selectstart', 'contextmenu']) {
      document.addEventListener(type, event => {
        const field = event.target;
        if (location.pathname === '/mooc2-ans-vue/situationalDialogue/chat' &&
            field?.matches?.('.chat-page textarea.input-textarea')) return event.stopPropagation();
        if (!field?.closest?.('.singleQuesId, .TiMu, .question-item')) return;
        if (type === 'paste' && (!field.matches('textarea:enabled:not([readonly]), input:enabled:not([readonly]), [contenteditable=true]') ||
            field.closest('.edui-editor, .CodeMirror, .cm-editor, .monaco-editor'))) return;
        event.stopPropagation();
      }, true);
    }
  }
};
