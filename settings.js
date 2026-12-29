// Embedded settings controller for AI chat dialog (models, batch settings, host permissions).
class SettingsController {
  constructor() {
    this.aiProfileName = document.getElementById('ai-profile-name');
    this.aiBaseUrl = document.getElementById('ai-base-url');
    this.aiApiKey = document.getElementById('ai-api-key');
    this.aiModelId = document.getElementById('ai-model-id');
    this.aiApiPath = document.getElementById('ai-api-path');
    this.aiTemperature = document.getElementById('ai-temperature');
    this.aiApiType = document.getElementById('ai-api-type');
    this.aiApiVersion = document.getElementById('ai-api-version');
    this.aiWorkspaceId = document.getElementById('ai-workspace-id');
    this.aiClaudeFallbackMaxTokens = document.getElementById('ai-claude-fallback-max-tokens');
    this.aiModelChoice = document.getElementById('ai-model-choice');
    this.aiModelOptions = document.getElementById('ai-model-options');
    this.aiModelOptionsToggle = document.getElementById('btn-ai-model-options');
    this.aiReasoningEffort = document.getElementById('ai-reasoning-effort');
    this.aiAnswerPrompt = document.getElementById('ai-answer-prompt');
    this.aiChatPrompt = document.getElementById('ai-chat-prompt');
    this.remoteModels = [];
    this.activeModelIndex = -1;
    this.aiProfiles = [];
    this.invalidProfiles = [];
    this.activeAiProfileId = null;
    this.editorId = null;
    this.editorSnapshot = '';
    this.currentView = 'models';
    this.modelQuery = null;
    this.init();
  }

  async init() {
    const authOrigin = new URLSearchParams(location.search).get('authorize');
    if (authOrigin) {
      this.renderAuthScreen(authOrigin);
      return;
    }
    this.bindEvents();
    await Promise.all([this.loadBatchSettings(), this.loadAiProfiles()]);
    const initial = location.hash === '#general' ? 'general' : 'models';
    this.navigate(initial, true);
  }

  renderAuthScreen(origin) {
    const display = origin.replace(/\/\*$/, '');
    document.body.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100vh;padding:24px;background:var(--surface-subtle)">
      <div style="max-width:400px;width:100%;padding:24px;border:1px solid var(--border);border-radius:16px;background:#fff;box-shadow:var(--shadow-popover);text-align:center">
        <h2 style="margin:0 0 8px;font-size:16px;font-weight:600">域名访问授权</h2>
        <p style="margin:0 0 18px;font-size:13px;color:var(--text-secondary);line-height:1.6">需要授权扩展访问以下地址，授权完成后即可自动关闭本页并返回对话使用：<br><strong style="color:var(--text)">${display}</strong></p>
        <button id="btn-grant-origin" class="btn btn-primary" type="button" style="width:100%;height:38px;border-radius:10px">确认授权</button>
        <p id="grant-msg" class="settings-caption" style="margin-top:12px" hidden></p>
      </div>
    </div>`;
    const btn = document.getElementById('btn-grant-origin');
    const msg = document.getElementById('grant-msg');
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const granted = await chrome.permissions.request({ origins: [origin] });
        if (granted) {
          msg.textContent = '授权成功，正在关闭…';
          msg.hidden = false;
          setTimeout(() => window.close(), 500);
        } else {
          msg.textContent = '未获得授权，可再次点击重试。';
          msg.hidden = false;
          btn.disabled = false;
        }
      } catch (err) {
        msg.textContent = err.message;
        msg.hidden = false;
        btn.disabled = false;
      }
    };
  }

  navigate(view, force = false) {
    if (!force && this.currentView === 'model-editor' && view !== 'model-editor' &&
        this.editorSnapshot !== JSON.stringify(this.formState()) &&
        !window.confirm('模型配置尚未保存，确定放弃修改吗？')) return false;
    if (this.currentView === 'model-editor' && view !== 'model-editor') this.invalidateModelQuery();
    for (const name of ['models', 'general', 'model-editor']) {
      document.getElementById(`view-${name}`).hidden = name !== view;
    }
    this.currentView = view;
    const isEditor = view === 'model-editor';
    document.getElementById('settings-tabs').hidden = isEditor;
    document.getElementById('btn-ai-profile-new').hidden = view !== 'models';
    document.getElementById('back-label').textContent = isEditor ? '返回列表' : '返回对话';
    document.getElementById('tab-models').classList.toggle('active', view === 'models');
    document.getElementById('tab-models').setAttribute('aria-selected', String(view === 'models'));
    document.getElementById('tab-general').classList.toggle('active', view === 'general');
    document.getElementById('tab-general').setAttribute('aria-selected', String(view === 'general'));
    return true;
  }

  getDefaultAiProfile() {
    return { id: '', name: '', baseUrl: '', path: '/chat/completions', apiKey: '', model: '',
      apiType: 'chat_completions', apiVersion: '2026-10-21', workspaceId: '', reasoningEffort: '', temperature: 0.3,
      answerPrompt: AIConfig.defaultAnswerPrompt, chatPrompt: AIConfig.defaultChatPrompt };
  }

  setProfiles(profiles) {
    const { valid, invalid } = AIConfig.storedProfiles(profiles);
    this.aiProfiles = valid.map(profile => ({ ...profile, name: profile.name || profile.model || '未命名模型' }));
    this.invalidProfiles = invalid;
  }

  async loadAiProfiles() {
    const data = await chrome.storage.local.get(['aiProfiles', 'activeAiProfileId', 'aiConfig', 'aiConfigDraft']);
    this.setProfiles(data.aiProfiles);
    if (data.aiProfiles === undefined && data.activeAiProfileId == null && data.aiConfig) {
      try {
        const profile = AIConfig.normalize(data.aiConfig);
        profile.id ||= crypto.randomUUID();
        profile.name ||= profile.model || '未命名模型';
        await this.persistAiProfiles([profile], profile.id);
      } catch (_) { /* Invalid legacy config ignored. */ }
    } else {
      this.activeAiProfileId = this.aiProfiles.some(item => item.id === data.activeAiProfileId)
        ? data.activeAiProfileId : null;
    }
    this.renderAiProfileList();
    if (!this.aiProfiles.length && data.aiConfigDraft) this.openEditor(null, data.aiConfigDraft);
  }

  async persistAiProfiles(profiles = this.aiProfiles, activeId = this.activeAiProfileId) {
    const active = profiles.find(item => item.id === activeId) || null;
    await chrome.storage.local.set({ aiProfiles: profiles.concat(this.invalidProfiles), activeAiProfileId: activeId, aiConfig: active });
    this.aiProfiles = profiles;
    this.activeAiProfileId = activeId;
  }

  async requestHostPermission(urlString) {
    const origin = `${AIConfig.endpoint(urlString, true).origin}/*`;
    if (await chrome.permissions.contains({ origins: [origin] })) return;
    try {
      const granted = await chrome.permissions.request({ origins: [origin] });
      if (!granted) throw new Error(`未授权访问 ${origin}`);
    } catch (error) {
      if (window !== window.top && /gesture|popup|iframe|not allowed|must be called/i.test(error?.message || '')) {
        window.open(chrome.runtime.getURL(`settings.html#${this.currentView === 'general' ? 'general' : 'models'}`), '_blank');
        throw new Error(`浏览器限制在嵌入页弹窗授权，已在新标签页打开配置页，请在那里完成 ${origin} 授权`);
      }
      throw error;
    }
  }

  renderAiProfileList() {
    const list = document.getElementById('ai-profile-list');
    list.replaceChildren();
    if (!this.aiProfiles.length) {
      const empty = document.createElement('p');
      empty.className = 'settings-caption';
      empty.textContent = '还没有模型。点击右上角“＋ 添加模型”开始配置。';
      list.appendChild(empty);
      return;
    }
    this.aiProfiles.forEach(profile => {
      const row = document.createElement('div');
      row.className = 'profile-row';
      const meta = document.createElement('div');
      meta.className = 'profile-meta';
      const name = document.createElement('strong');
      name.textContent = profile.name || profile.model || '未命名模型';
      const model = document.createElement('small');
      model.textContent = profile.model;
      meta.append(name, model);
      row.appendChild(meta);
      if (profile.id === this.activeAiProfileId) {
        const active = document.createElement('span');
        active.className = 'profile-active';
        active.textContent = '当前使用';
        row.appendChild(active);
      } else {
        const activate = document.createElement('button');
        activate.type = 'button';
        activate.className = 'btn btn-outline profile-activate';
        activate.textContent = '使用';
        activate.addEventListener('click', async () => {
          activate.disabled = true;
          try {
            await this.requestHostPermission(profile.baseUrl);
            await this.persistAiProfiles(this.aiProfiles, profile.id);
            this.renderAiProfileList();
          } catch (err) {
            alert(`切换模型失败：${err.message}`);
            activate.disabled = false;
          }
        });
        row.appendChild(activate);
      }
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn-icon';
      edit.title = `编辑 ${name.textContent}`;
      edit.setAttribute('aria-label', edit.title);
      edit.innerHTML = '<svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
      edit.addEventListener('click', () => this.openEditor(profile));
      row.appendChild(edit);
      list.appendChild(row);
    });
  }

  async loadBatchSettings() {
    const settings = await AIConfig.loadBatchSettings();
    document.getElementById('ai-batch-size').value = settings.batchSize;
    document.getElementById('ai-concurrency').value = settings.concurrency;
    document.getElementById('ai-max-retries').value = settings.maxRetries;
    document.getElementById('ai-first-timeout').value = settings.firstByteTimeoutSeconds;
    document.getElementById('ai-idle-timeout').value = settings.idleTimeoutSeconds;
    document.getElementById('ai-max-timeout').value = settings.maxRequestSeconds;
  }

  async saveBatchSettings() {
    const error = document.getElementById('batch-settings-error');
    const status = document.getElementById('batch-settings-status');
    error.hidden = true;
    status.hidden = true;
    try {
      const settings = AIConfig.normalizeBatchSettings({
        batchSize: document.getElementById('ai-batch-size').value,
        concurrency: document.getElementById('ai-concurrency').value,
        maxRetries: document.getElementById('ai-max-retries').value,
        firstByteTimeoutSeconds: document.getElementById('ai-first-timeout').value,
        idleTimeoutSeconds: document.getElementById('ai-idle-timeout').value,
        maxRequestSeconds: document.getElementById('ai-max-timeout').value
      });
      await chrome.storage.local.set({ aiBatchSettings: settings });
      status.textContent = '答题设置已保存';
      status.hidden = false;
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  }

  formState() {
    return { name: this.aiProfileName.value, baseUrl: this.aiBaseUrl.value, apiKey: this.aiApiKey.value,
      model: this.aiModelId.value, path: this.aiApiPath.value, apiType: this.aiApiType.value,
      apiVersion: this.aiApiVersion.value, workspaceId: this.aiWorkspaceId.value,
      claudeFallbackMaxTokens: this.aiClaudeFallbackMaxTokens.value,
      reasoningEffort: this.aiReasoningEffort.value, temperature: this.aiTemperature.value,
      answerPrompt: this.aiAnswerPrompt.value, chatPrompt: this.aiChatPrompt.value };
  }

  openEditor(profile = null, draft = null) {
    this.invalidateModelQuery();
    this.editorId = profile?.id || null;
    const data = AIConfig.normalize(profile || draft || this.getDefaultAiProfile());
    this.aiProfileName.value = data.name || '';
    this.aiBaseUrl.value = data.baseUrl || '';
    this.aiApiKey.value = data.apiKey || '';
    this.keyAddress = data.baseUrl;
    this.editorRevision = (this.editorRevision || 0) + 1;
    this.aiModelId.value = data.model || '';
    this.aiApiType.value = data.apiType || 'chat_completions';
    this.aiApiVersion.value = data.apiVersion || '2026-10-21';
    this.aiWorkspaceId.value = data.workspaceId || '';
    this.aiClaudeFallbackMaxTokens.value = data.claudeFallbackMaxTokens ?? '';
    this.aiApiPath.value = data.path || AIConfig.defaultPath(data.apiType);
    this.aiReasoningEffort.value = data.reasoningEffort || '';
    this.aiTemperature.value = data.temperature ?? '';
    this.aiAnswerPrompt.value = data.answerPrompt;
    this.aiChatPrompt.value = data.chatPrompt;
    this.aiApiKey.type = 'password';
    const visBtn = document.getElementById('btn-key-visibility');
    visBtn.textContent = '显示';
    visBtn.title = '显示密钥';
    document.getElementById('model-editor-title').textContent = profile ? '编辑模型' : '添加模型';
    document.getElementById('btn-ai-config-delete').hidden = !profile;
    document.getElementById('model-editor-error').hidden = true;
    document.getElementById('model-editor-status').hidden = true;
    document.getElementById('prompt-preview').hidden = true;
    this.updateTemperatureState();
    this.editorSnapshot = JSON.stringify(this.formState());
    this.navigate('model-editor', true);
  }

  readAiProfileForm() {
    return AIConfig.normalize({ ...this.formState(), id: this.editorId || crypto.randomUUID() });
  }

  validateAiConnection(profile, keyAddress = this.keyAddress) {
    if (!profile.baseUrl) throw new Error('请填写 API 地址');
    AIConfig.endpoint(profile.baseUrl);
    if (profile.baseUrl !== keyAddress) throw new Error('接口地址已变化，请重新输入密钥');
    if (!profile.apiKey) throw new Error('请填写 API 密钥');
  }

  validateAiProfile(profile, keyAddress) {
    if (!profile.name) throw new Error('请填写显示名称');
    this.validateAiConnection(profile, keyAddress);
    if (!profile.model) throw new Error('请填写模型 ID');
  }

  renderModelOptions(models) {
    this.setModelOptionsOpen(false);
    this.remoteModels = models;
    this.aiModelOptions.replaceChildren();
    models.forEach((model, index) => {
      const option = document.createElement('li');
      option.id = `ai-model-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = model.id;
      option.addEventListener('click', () => this.selectModelOption(index));
      this.aiModelOptions.appendChild(option);
    });
    if (!models.length) {
      const empty = document.createElement('li');
      empty.className = 'model-options-empty';
      empty.setAttribute('role', 'presentation');
      empty.textContent = '暂无可选模型，可拉取模型或直接输入 ID。';
      this.aiModelOptions.appendChild(empty);
    }
  }

  setModelOptionsOpen(open) {
    this.aiModelOptions.hidden = !open;
    this.aiModelId.setAttribute('aria-expanded', String(open));
    this.aiModelOptionsToggle.setAttribute('aria-expanded', String(open));
    this.setActiveModelOption(open ? this.remoteModels.findIndex(m => m.id === this.aiModelId.value) : -1);
  }

  setActiveModelOption(index) {
    this.activeModelIndex = index;
    const options = this.aiModelOptions.querySelectorAll('[role="option"]');
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    if (index >= 0) options[index].scrollIntoView({ block: 'nearest' });
  }

  selectModelOption(index) {
    this.aiModelId.value = this.remoteModels[index].id;
    this.setModelOptionsOpen(false);
    this.aiModelId.focus();
  }

  invalidateModelQuery() {
    const query = this.modelQuery;
    this.modelQuery = null;
    if (query?.keepAliveTimer) clearInterval(query.keepAliveTimer);
    if (query?.port) {
      try { query.port.postMessage({ type: 'cancel' }); } catch (_) {}
      query.port.disconnect();
    }
    document.getElementById('btn-ai-models-fetch').disabled = false;
    document.getElementById('ai-models-status').hidden = true;
    this.renderModelOptions([]);
  }

  async fetchAiModels() {
    this.invalidateModelQuery();
    const query = {};
    this.modelQuery = query;
    const button = document.getElementById('btn-ai-models-fetch');
    const status = document.getElementById('ai-models-status');
    const finish = (message, models) => {
      if (this.modelQuery !== query || query.finished) return;
      query.finished = true;
      if (query.keepAliveTimer) clearInterval(query.keepAliveTimer);
      query.port?.disconnect();
      query.port = null;
      button.disabled = false;
      status.hidden = false;
      status.textContent = message;
      this.renderModelOptions(models || []);
    };
    button.disabled = true;
    status.hidden = false;
    status.textContent = '正在拉取模型…';
    try {
      const config = AIConfig.normalize({ baseUrl: this.aiBaseUrl.value, apiKey: this.aiApiKey.value,
        path: this.aiApiPath.value, apiType: this.aiApiType.value,
        apiVersion: this.aiApiVersion.value, workspaceId: this.aiWorkspaceId.value });
      this.validateAiConnection(config);
      await this.requestHostPermission(config.baseUrl);
      if (this.modelQuery !== query) return;
      const port = chrome.runtime.connect({ name: 'AI_MODEL_QUERY' });
      query.port = port;
      query.keepAliveTimer = setInterval(() => {
        try { port.postMessage({ type: 'ping' }); }
        catch (_) { finish('模型查询连接中断，可重试或手动填写 ID。'); }
      }, 20000);
      port.onMessage.addListener(message => {
        if (message.type === 'done') finish(message.models.length ? `已拉取 ${message.models.length} 个模型，请选择或手动填写 ID。` : '模型列表为空，可继续手动填写 ID。', message.models);
        if (message.type === 'error') finish(`拉取失败：${message.message}`);
      });
      port.onDisconnect.addListener(() => {
        if (query.port === port) { query.port = null; finish('模型查询连接中断，可重试或手动填写 ID。'); }
      });
      port.postMessage({ type: 'start', config });
    } catch (error) { finish(`拉取失败：${error.message}`); }
  }

  showEditorMessage(message, type = 'error') {
    const element = document.getElementById(`model-editor-${type}`);
    element.textContent = message;
    element.hidden = !message;
    if (message && type === 'error') element.scrollIntoView?.({ block: 'nearest' });
    document.getElementById(`model-editor-${type === 'error' ? 'status' : 'error'}`).hidden = true;
  }

  async saveAiProfile() {
    const button = document.getElementById('btn-ai-config-save');
    const revision = this.editorRevision;
    button.disabled = true;
    try {
      const profile = this.readAiProfileForm();
      this.validateAiProfile(profile);
      await this.requestHostPermission(profile.baseUrl);
      if (revision !== this.editorRevision || this.currentView !== 'model-editor') return;
      const profiles = this.aiProfiles.slice();
      const index = profiles.findIndex(item => item.id === profile.id);
      if (this.editorId && index < 0) throw new Error('该模型已删除，请重新打开设置');
      if (index < 0) profiles.push(profile);
      else profiles[index] = profile;
      await this.persistAiProfiles(profiles, profile.id);
      await chrome.storage.local.remove('aiConfigDraft').catch(() => {});
      if (revision !== this.editorRevision) return;
      this.editorSnapshot = JSON.stringify(this.formState());
      this.renderAiProfileList();
      this.navigate('models', true);
    } catch (err) {
      if (revision === this.editorRevision) this.showEditorMessage(`保存失败：${err.message}`);
    } finally {
      button.disabled = false;
    }
  }

  async deleteAiProfile() {
    if (!this.editorId || !window.confirm('确定删除这个模型配置吗？')) return;
    const profiles = this.aiProfiles.filter(item => item.id !== this.editorId);
    try {
      await this.persistAiProfiles(profiles, this.activeAiProfileId === this.editorId ? null : this.activeAiProfileId);
    } catch (error) { return this.showEditorMessage(`删除失败：${error.message}`); }
    this.renderAiProfileList();
    this.navigate('models', true);
  }

  async authorizeImageSite() {
    const button = document.getElementById('btn-image-site-authorize');
    const status = document.getElementById('image-site-status');
    button.disabled = true;
    status.hidden = true;
    try {
      const url = AIConfig.endpoint(document.getElementById('ai-image-site').value.trim(), true);
      await this.requestHostPermission(url.origin);
      status.className = 'field-status';
      status.textContent = `已授权 ${url.origin}，请回到对话重试。`;
    } catch (error) {
      status.className = 'field-error';
      status.textContent = error.message;
    } finally {
      status.hidden = false;
      button.disabled = false;
    }
  }

  async testAiConnection() {
    const button = document.getElementById('btn-ai-config-test');
    const revision = this.editorRevision;
    button.disabled = true;
    this.showEditorMessage('正在测试连接（会调用一次模型）…', 'status');
    try {
      const profile = this.readAiProfileForm();
      this.validateAiProfile(profile);
      await this.requestHostPermission(profile.baseUrl);
      if (revision !== this.editorRevision || this.currentView !== 'model-editor') return;
      const result = await chrome.runtime.sendMessage({ type: 'AI_API_REQUEST',
        data: { config: profile, messages: [{ role: 'user', content: '仅回复 OK' }] } });
      if (revision !== this.editorRevision) return;
      if (!result?.success) throw new Error(result?.error || '连接测试失败');
      this.showEditorMessage('连接测试通过。尚未保存的修改仍需点击“保存”。', 'status');
    } catch (err) {
      if (revision === this.editorRevision) this.showEditorMessage(`连接测试失败：${err.message}`);
    } finally {
      button.disabled = false;
    }
  }

  updateTemperatureState() {
    this.aiTemperature.disabled = this.aiReasoningEffort.value !== '' || this.aiApiType.value === 'anthropic_messages';
    document.getElementById('ai-native-connection').hidden = this.aiApiType.value !== 'anthropic_messages';
  }

  bindEvents() {
    const on = (id, event, handler) => document.getElementById(id).addEventListener(event, handler);
    on('btn-back-chat', 'click', () => {
      if (this.currentView === 'model-editor') this.navigate('models');
      else if (window !== window.top) window.parent.postMessage({ type: 'FK_SETTINGS_CLOSE' }, '*');
      else window.close();
    });
    on('tab-models', 'click', () => this.navigate('models'));
    on('tab-general', 'click', () => this.navigate('general'));
    on('btn-ai-profile-new', 'click', () => this.openEditor());
    on('btn-batch-save', 'click', () => this.saveBatchSettings());
    on('btn-image-site-authorize', 'click', () => this.authorizeImageSite());
    on('ai-image-site', 'input', () => { document.getElementById('image-site-status').hidden = true; });
    ['ai-batch-size', 'ai-concurrency', 'ai-max-retries', 'ai-first-timeout', 'ai-idle-timeout', 'ai-max-timeout'].forEach(id => {
      on(id, 'input', () => {
        document.getElementById('batch-settings-error').hidden = true;
        document.getElementById('batch-settings-status').hidden = true;
      });
    });
    on('btn-ai-config-save', 'click', () => this.saveAiProfile());
    on('btn-ai-config-delete', 'click', () => this.deleteAiProfile());
    on('btn-ai-config-test', 'click', () => this.testAiConnection());
    on('btn-ai-models-fetch', 'click', () => this.fetchAiModels());
    on('btn-ai-model-options', 'click', () => {
      this.setModelOptionsOpen(this.aiModelOptions.hidden);
      this.aiModelId.focus();
    });
    on('ai-model-id', 'input', () => this.setModelOptionsOpen(false));
    on('ai-model-options', 'mousedown', event => event.preventDefault());
    document.addEventListener('click', event => {
      if (!this.aiModelChoice.contains(event.target)) this.setModelOptionsOpen(false);
    });
    document.getElementById('view-model-editor').addEventListener('input', () => {
      this.editorRevision++;
      this.showEditorMessage('');
      const address = this.aiBaseUrl.value.trim().replace(/\/+$/, '');
      if (address !== this.keyAddress) {
        if (this.aiApiKey.value) this.showEditorMessage('接口地址已变化，请重新输入密钥。', 'status');
        this.aiApiKey.value = '';
        this.keyAddress = address;
      }
    });
    ['ai-base-url', 'ai-api-key', 'ai-api-path', 'ai-api-type', 'ai-api-version', 'ai-workspace-id'].forEach(id => {
      on(id, 'input', () => this.invalidateModelQuery());
      on(id, 'change', () => this.invalidateModelQuery());
    });
    on('btn-prompt-reset', 'click', () => {
      this.aiAnswerPrompt.value = AIConfig.defaultAnswerPrompt;
      this.aiChatPrompt.value = AIConfig.defaultChatPrompt;
      document.getElementById('prompt-preview').hidden = true;
    });
    on('btn-prompt-preview', 'click', () => {
      const preview = document.getElementById('prompt-preview');
      const config = { answerPrompt: this.aiAnswerPrompt.value, chatPrompt: this.aiChatPrompt.value };
      preview.textContent = ['answer', 'chat'].map(mode => {
        const label = { answer: '作答：生成答案', chat: '讨论：发送' }[mode];
        return `${label}\nSystem: ${AIConfig.buildSystemPrompt(config, mode)}\n\nUser: [所选题目与答题区现有内容]${mode === 'chat' ? '\n[本轮输入]' : ''}`;
      }).join('\n\n────────\n\n');
      preview.hidden = false;
    });
    on('btn-key-visibility', 'click', event => {
      const visible = this.aiApiKey.type === 'password';
      this.aiApiKey.type = visible ? 'text' : 'password';
      event.currentTarget.textContent = visible ? '隐藏' : '显示';
      event.currentTarget.title = visible ? '隐藏密钥' : '显示密钥';
    });
    on('ai-api-type', 'change', () => {
      this.aiApiPath.value = AIConfig.switchPath(this.aiApiPath.value, this.aiApiType.value);
      if (this.aiApiType.value === 'responses' && this.aiTemperature.value === '0.3') this.aiTemperature.value = '';
      this.updateTemperatureState();
    });
    on('ai-reasoning-effort', 'change', () => this.updateTemperatureState());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.aiProfiles) this.setProfiles(changes.aiProfiles.newValue);
      if (changes.activeAiProfileId) this.activeAiProfileId = changes.activeAiProfileId.newValue;
      if (changes.aiProfiles || changes.activeAiProfileId) this.renderAiProfileList();
      if (changes.aiBatchSettings && this.currentView === 'general') this.loadBatchSettings();
    });
  }
}

document.addEventListener('DOMContentLoaded', () => new SettingsController());
