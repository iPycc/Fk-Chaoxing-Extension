// UEditorUnlock - Unlock UEditor rich text editor
// Inject script to page context to access window.UE

const UEditorUnlock = {
  // Inject page script to access UE instances
  injectPageScript() {
    try {
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('injected.js');
      script.onload = function() { this.remove(); };
      script.onerror = () => { script.remove(); GlobalLogger.error('页面编辑器脚本加载失败'); };
      
      const parent = document.head || document.documentElement;
      if (parent) {
        parent.appendChild(script);
        // GlobalLogger.info('Injected UEditor unlock script');
      } else {
        document.addEventListener('DOMContentLoaded', () => {
          (document.head || document.documentElement).appendChild(script);
          // GlobalLogger.info('Injected UEditor unlock script (delayed)');
        }, { once: true });
      }
    } catch (err) {
      GlobalLogger.error('编辑器初始化失败', err.message);
    }
  },

  init() {
    this.injectPageScript();
  }
};
