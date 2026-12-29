// Content-script message router.
// 处理来自 popup 的消息请求

const ContentMessageHandler = {
  // 初始化消息监听
  init() {
    if (window !== window.top) return;
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (sender.id !== chrome.runtime.id || sender.tab) return;
      if (request.action === 'frameLog') {
        GlobalLogger.addLogEntry(request.entry, false);
        sendResponse({ success: true });
        return;
      }
      this.handleMessage(request, sender, sendResponse);
      return true; // 保持消息通道开启以支持异步响应
    });
    // GlobalLogger.info('Message handler initialized');
  },

  // 处理消息
  async handleMessage(request, sender, sendResponse) {
    try {
      if (window.self !== window.top) return;
      switch (request.action) {
        case 'getRuntimeInfo':
          sendResponse({ success: true, ...FK.runtime });
          break;

        case 'getQuestions':
          await this.handleGetQuestions(sendResponse);
          break;
        
        case 'showQuestionModal':
          this.handleShowModal(request, sendResponse);
          break;
        
        case 'aiAnswer':
          await this.handleAIAnswer(sendResponse, request.config);
          break;

        case 'openAiChat':
          if (window.self !== window.top) return;
          if (AIChat.pending) throw new Error('当前任务尚未结束，请稍后重试');
          AIChat.quickEffort = request.reasoningEffort ?? null;
          AIChat.singleUseEffort = AIChat.quickEffort !== null;
          await AIChat.open();
          sendResponse({ success: true });
          break;

        case 'insertTestAnswer':
          await this.handleInsertTestAnswer(sendResponse);
          break;
        
        case 'getLogs':
          this.handleGetLogs(sendResponse);
          break;
        
        case 'getQuestionCount':
          await this.handleGetQuestionCount(sendResponse);
          break;
        
        default:
          sendResponse({ success: false, message: '未知操作' });
      }
    } catch (err) {
      GlobalLogger.error('Message handling failed', err.message);
      sendResponse({ success: false, message: err.message });
    }
  },

  // 处理获取题目请求
  async handleGetQuestions(sendResponse) {
    try {
      const result = await QuestionCollector.collectForExtraction();
      if (!result.count) {
        sendResponse({ success: false, message: '未找到题目，请等待页面加载完成后重试' });
        return;
      }
      // Show the result in the page before replying, so a closed popup cannot
      // discard the result between collection and a second display request.
      CXModal.show(result.content);
      GlobalLogger.success(`共获取 ${result.count} 道题目`);
      sendResponse({ success: true, status: 'stable', count: result.count, content: result.content });
    } catch (err) {
      if (window.self === window.top) {
        GlobalLogger.error('获取题目失败', err.message);
      }
      sendResponse({
        success: false,
        message: err.message || '获取题目失败'
      });
    }
  },

  // 处理显示弹窗请求
  handleShowModal(request, sendResponse) {
    try {
      if (window.self !== window.top) return;

      // 调用 CXModal 显示弹窗
      CXModal.show(request.content);
      sendResponse({ success: true });
    } catch (err) {
      sendResponse({ success: false, message: err.message });
    }
  },

  // 处理 AI 答题请求
  handleAIAnswer(sendResponse, config) {
    try {
      if (window.self !== window.top) return;

      // GlobalLogger.info('AI 开始分析');
      
      // 检查 AI 模块是否可用
      if (typeof AIAnswerCore === 'undefined') {
        throw new Error('AI 模块未加载');
      }
      if (AIAnswerCore.isProcessing || AIChat.pending) throw new Error('答题任务正在进行中');
      AIAnswerCore.processAllQuestions(config).catch(() => {
        // Core reports the terminal error to the page panel and global log.
      });
      sendResponse({ success: true, message: '答题任务已启动' });
    } catch (err) {
      GlobalLogger.error('AI 分析失败', err.message);
      sendResponse({
        success: false,
        message: 'AI 答题失败: ' + err.message
      });
    }
  },

  async handleInsertTestAnswer(sendResponse) {
    try {
      if (window.self !== window.top) return;

      if (typeof AIAnswerCore === 'undefined') {
        throw new Error('AI 模块未加载');
      }

      const insertedCount = await AIAnswerCore.insertRandomFillAnswers();

      sendResponse({
        success: true,
        insertedCount,
        message: `已写入 ${insertedCount} 个填空编辑器`
      });
    } catch (err) {
      GlobalLogger.error('测试插入失败', err.message);
      sendResponse({
        success: false,
        message: '测试插入失败: ' + err.message
      });
    }
  },

  // 处理获取日志请求
  handleGetLogs(sendResponse) {
    try {
      // 仅返回顶层窗口的日志，防止 iframe 抢答空日志
      if (window.self !== window.top) return;
      
      const logs = GlobalLogger.getAllLogs();
      sendResponse({
        success: true,
        logs: logs
      });
    } catch (err) {
      sendResponse({
        success: false,
        message: err.message
      });
    }
  },

  // 处理获取题目数量请求
  async handleGetQuestionCount(sendResponse) {
    try {
      const result = await QuestionCollector.collectForExtraction();
      sendResponse({ success: result.count > 0, count: result.count });
    } catch (err) {
      sendResponse({
        success: false,
        message: err.message
      });
    }
  }
};

FK.app.message = ContentMessageHandler;

// 初始化消息处理器
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    ContentMessageHandler.init();
  });
} else {
  ContentMessageHandler.init();
}
