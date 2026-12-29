// Popup controller — streamlined for page control, question extraction, AI chat launch, and logs.
class PopupController {
  constructor() {
    this.logContainer = document.getElementById('log-content');
    this.pageTitleEl = document.getElementById('page-title');
    this.pageUrlEl = document.getElementById('page-url');
    this.pageFaviconEl = document.getElementById('page-favicon');
    this.pluginToggleEl = document.getElementById('plugin-toggle');
    this.btnExtractAuto = document.getElementById('btn-extract-auto');
    this.btnAiAnswer = document.getElementById('btn-ai-answer');
    this.btnAiText = document.getElementById('btn-ai-text');
    this.currentTab = null;
    this.pageRuntimeReady = false;
    this.isEnabled = true;
    this.init().catch(error => this.log('error', `初始化失败：${error.message}`));
  }

  async init() {
    const version = document.querySelector('.plugin-title .version');
    if (version) version.textContent = `v${chrome.runtime.getManifest().version}`;
    this.bindEvents();
    await this.loadPluginState();
    await this.getCurrentTab();
    this.detectPageType();
    await this.checkPageRuntime();
    await this.loadInitialLogs();
    this.updateQuestionCount();
    this.startLogListener();
  }

  async loadPluginState() {
    const data = await chrome.storage.local.get('pluginEnabled');
    this.isEnabled = data.pluginEnabled !== false;
    this.pluginToggleEl.checked = this.isEnabled;
    this.updateButtonsState();
  }

  updateButtonsState() {
    this.btnExtractAuto.disabled = !this.isEnabled || !this.pageRuntimeReady;
    this.btnAiAnswer.disabled = !this.isEnabled || !this.pageRuntimeReady;
  }

  async togglePluginState() {
    const enabled = this.pluginToggleEl.checked;
    this.pluginToggleEl.disabled = true;
    try {
      await chrome.storage.local.set({ pluginEnabled: enabled });
      this.isEnabled = enabled;
    } catch (error) {
      this.pluginToggleEl.checked = this.isEnabled;
      return this.log('error', `保存开关失败：${error.message}`);
    } finally {
      this.pluginToggleEl.disabled = false;
    }
    this.log(this.isEnabled ? 'success' : 'warning', `插件已${this.isEnabled ? '开启' : '关闭'}，刷新页面生效`);
    this.updateButtonsState();
  }

  async getCurrentTab() {
    [this.currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  }

  async checkPageRuntime({ report = true } = {}) {
    this.pageRuntimeReady = false;
    if (!this.currentTab?.id) return false;
    try {
      const info = await chrome.tabs.sendMessage(this.currentTab.id, { action: 'getRuntimeInfo' }, { frameId: 0 });
      this.pageRuntimeReady = info?.success === true && info.protocol === 2;
    } catch (_) { /* The page may not have a content script yet. */ }
    if (!this.pageRuntimeReady && report) {
      await chrome.action.setBadgeText({ text: '', tabId: this.currentTab.id });
      this.log('error', '页面仍在运行旧脚本或尚未加载插件，请刷新当前页面');
    }
    this.updateButtonsState();
    return this.pageRuntimeReady;
  }

  async requirePageRuntime() {
    if (await this.checkPageRuntime({ report: false })) return;
    throw new Error('页面仍在运行旧脚本，请刷新当前页面后重试');
  }

  detectPageType() {
    if (!this.currentTab) return;
    const { url = '', title = '未知页面', favIconUrl } = this.currentTab;
    this.pageTitleEl.textContent = title;
    try { this.pageUrlEl.textContent = new URL(url).hostname; }
    catch { this.pageUrlEl.textContent = url; }
    if (favIconUrl?.startsWith('data:image/')) this.pageFaviconEl.src = favIconUrl;
  }

  async getQuestions() {
    if (!this.isEnabled || !this.currentTab) return;
    this.btnExtractAuto.disabled = true;
    try {
      await this.requirePageRuntime();
      const result = await chrome.tabs.sendMessage(this.currentTab.id, { action: 'getQuestions' }, { frameId: 0 });
      if (!result?.success) {
        await chrome.action.setBadgeText({ text: '', tabId: this.currentTab.id });
        throw new Error(result?.message || '获取题目失败');
      }
      await chrome.action.setBadgeText({ text: String(result.count), tabId: this.currentTab.id });
      this.log('success', `共获取 ${result.count} 道题目`);
    } catch (err) {
      this.log('error', `获取题目失败：${err.message}`);
    } finally {
      this.btnExtractAuto.disabled = !this.isEnabled || !this.pageRuntimeReady;
    }
  }

  async openAiChat() {
    if (!this.isEnabled || !this.currentTab) return;
    this.btnAiAnswer.disabled = true;
    try {
      await this.requirePageRuntime();
      const response = await chrome.tabs.sendMessage(this.currentTab.id, { action: 'openAiChat' }, { frameId: 0 });
      if (!response?.success) throw new Error(response?.message || '打开作答页面失败');
      this.log('info', '已打开页面内 AI 对话窗');
    } catch (err) {
      this.log('error', `打开失败：${err.message}`);
    } finally {
      this.btnAiAnswer.disabled = !this.isEnabled || !this.pageRuntimeReady;
    }
  }

  async updateQuestionCount() {
    if (!this.currentTab) return;
    try {
      if (!await this.checkPageRuntime({ report: false })) return;
      const result = await chrome.tabs.sendMessage(this.currentTab.id, { action: 'getQuestionCount' }, { frameId: 0 });
      if (result?.success && result.count > 0) {
        await chrome.action.setBadgeText({ text: String(result.count), tabId: this.currentTab.id });
        await chrome.action.setBadgeBackgroundColor({ color: '#f53f3f', tabId: this.currentTab.id });
      } else await chrome.action.setBadgeText({ text: '', tabId: this.currentTab.id });
    } catch (_) { /* Page may not be ready. */ }
  }

  log(type, message) {
    const item = document.createElement('div');
    item.className = `log-item ${type}`;
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const text = document.createElement('span');
    text.className = 'log-msg';
    text.textContent = message;
    if (this.logContainer.firstElementChild?.textContent.includes('等待操作')) this.logContainer.replaceChildren();
    item.append(time, text);
    this.logContainer.appendChild(item);
    while (this.logContainer.children.length > 50) this.logContainer.firstElementChild.remove();
    this.logContainer.scrollTop = this.logContainer.scrollHeight;
  }

  async loadInitialLogs() {
    if (!this.currentTab) return;
    try {
      if (!this.pageRuntimeReady) return;
      const result = await chrome.tabs.sendMessage(this.currentTab.id, { action: 'getLogs' }, { frameId: 0 });
      if (result?.success) result.logs?.forEach(entry => this.log(entry.type, entry.message));
    } catch (_) { /* Page may not be ready. */ }
  }

  startLogListener() {
    chrome.runtime.onMessage.addListener((request, sender) => {
      if (sender.tab?.id !== this.currentTab?.id || sender.frameId !== 0 || sender.id !== chrome.runtime.id) return;
      if (request?.action === 'log' && typeof request.log?.message === 'string') this.log(request.log.type, request.log.message);
    });
  }

  bindEvents() {
    const on = (id, event, handler) => document.getElementById(id).addEventListener(event, handler);
    on('btn-ai-answer', 'click', () => this.openAiChat());
    on('btn-extract-auto', 'click', () => this.getQuestions());
    on('plugin-toggle', 'change', () => this.togglePluginState());
    on('btn-refresh', 'click', async () => {
      if (!this.currentTab?.id) return;
      try { await chrome.tabs.reload(this.currentTab.id); }
      catch (error) { return this.log('error', error.message); }
      window.close();
    });
    on('btn-clear-log', 'click', () => this.logContainer.replaceChildren());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.pluginEnabled) return;
      this.isEnabled = changes.pluginEnabled.newValue !== false;
      this.pluginToggleEl.checked = this.isEnabled;
      this.updateButtonsState();
    });
  }
}

document.addEventListener('DOMContentLoaded', () => new PopupController());
