// Application entry point.
// Load all modules and initialize

// Import modules (loaded via manifest.json content_scripts)
// Modules: PasteEnabler, CopyEnabler, QuestionCollector, UEditorUnlock, AIAnswerHelper

const ChaoxingHelper = {
  // Init early modules (document_start)
  initEarlyModules() {
    try {
      PasteEnabler.init();
      UEditorUnlock.init();
    } catch (err) {
      GlobalLogger.error('Early modules initialization failed', err.message);
    }
  },

  // Init DOM-dependent modules
  initDOMModules() {
    try {
      CopyEnabler.ready().catch((err) => {
        GlobalLogger.error('字体解密失败', err.message);
      });
      
      // Initialize new modules
      if (typeof QuestionCollector !== 'undefined') {
        QuestionCollector.init();
      } else {
        GlobalLogger.error('QuestionCollector 未加载');
      }

      if (typeof AIAnswerHelper !== 'undefined') {
        AIAnswerHelper.init();
      }
      
      // The top frame owns extraction; child frames only serve the frame bridge.
      if (window.self === window.top) this.autoExtractQuestions();
    } catch (err) {
      GlobalLogger.error('模块初始化失败', err.message);
    }
  },

  // 自动提取题目逻辑
  async autoExtractQuestions() {
    try {
      const url = window.location.href;
      if (!QuestionCollector.extractors.some(extractor => extractor.canHandle(url))) return;
      const result = await QuestionCollector.collectForExtraction();
      if (!result.count) return;
      GlobalLogger.success(`自动提取完成，共 ${result.count} 道题目`);
      await chrome.runtime.sendMessage({ action: 'updateBadge', count: result.count });
    } catch (err) {
      console.error('[Fk-Chaoxing] 自动提取失败', err);
    }
  },

  // Main init
  init() {
    try {
      this.initEarlyModules();
      
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.initDOMModules());
      } else {
        this.initDOMModules();
      }
    } catch (err) {
      console.error('[Fk-Chaoxing] 初始化严重错误:', err);
    }
  }
};

FK.app.main = ChaoxingHelper;

chrome.storage.local.get('pluginEnabled').then(data => {
  if (data.pluginEnabled !== false) ChaoxingHelper.init();
}).catch(error => GlobalLogger.error('插件启动失败', error.message));
