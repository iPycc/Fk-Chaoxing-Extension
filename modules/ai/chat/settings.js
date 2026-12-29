// In-panel AI settings controller (mounted directly inside AI Chat Shadow DOM — no iframe).
const AIChatSettings = {
  mount(container, { onClose } = {}) {
    if (!container || container.dataset.mounted) return;
    container.dataset.mounted = '1';
    container.innerHTML = `
      <div class="settings-app">
        <div class="settings-topbar">
          <button id="s-back" class="btn-text back-btn" type="button">
            <svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
            <span id="s-back-label">返回对话</span>
          </button>
          <nav id="s-tabs" class="s-tabs" role="tablist" aria-label="配置分类">
            <button id="s-tab-models" class="s-tab active" type="button" role="tab" aria-selected="true">模型管理</button>
            <button id="s-tab-general" class="s-tab" type="button" role="tab" aria-selected="false">答题与权限</button>
          </nav>
          <button id="s-new-model" class="btn btn-primary s-compact-btn" type="button">＋ 添加模型</button>
        </div>

        <section id="s-view-models" class="s-pane">
          <div class="s-scroll">
            <p class="s-caption">选择一个模型作为当前答题模型，或进入编辑页修改配置。</p>
            <div id="s-profile-list" class="s-profile-list"></div>
          </div>
        </section>

        <section id="s-view-general" class="s-pane" hidden>
          <div class="s-scroll">
            <div class="s-card">
              <h3 class="s-card-title">答题任务</h3>
              <div class="s-grid">
                <div class="s-field"><label for="s-batch-size">每次请求题目数</label><input id="s-batch-size" class="form-control" type="number" min="1" max="100" step="1"><small class="s-caption">生成与讨论按此上限分批</small></div>
                <div class="s-field"><label for="s-concurrency">同时并发数</label><input id="s-concurrency" class="form-control" type="number" min="1" max="16" step="1"><small class="s-caption">同时处理的批次数</small></div>
                <div class="s-field"><label for="s-max-retries">失败重试次数</label><input id="s-max-retries" class="form-control" type="number" min="0" max="5" step="1"><small class="s-caption">0 表示不重试</small></div>
                <div class="s-field"><label for="s-first-timeout">首次响应（秒）</label><input id="s-first-timeout" class="form-control" type="number" min="60" max="3600" step="1"></div>
                <div class="s-field"><label for="s-idle-timeout">流空闲（秒）</label><input id="s-idle-timeout" class="form-control" type="number" min="30" max="1800" step="1"></div>
                <div class="s-field"><label for="s-max-timeout">最长时间（秒）</label><input id="s-max-timeout" class="form-control" type="number" min="60" max="7200" step="1"></div>
              </div>
              <p id="s-batch-error" class="s-error" role="alert" hidden></p>
              <p id="s-batch-status" class="s-status" role="status" hidden></p>
              <div class="s-card-actions"><button id="s-batch-save" class="btn btn-primary" type="button">保存答题设置</button></div>
            </div>
            <div class="s-card">
              <h3 class="s-card-title">图片访问权限</h3>
              <div class="s-field">
                <label for="s-image-site">图片网站地址</label>
                <div class="s-inline">
                  <input id="s-image-site" class="form-control" type="url" placeholder="https://images.example.com" autocomplete="off">
                  <button id="s-image-auth" class="btn btn-outline" type="button">去授权</button>
                </div>
                <small class="s-caption">若提示图片网站未授权，填写地址后点击“去授权”，在弹出的授权页确认即可。</small>
              </div>
              <p id="s-image-status" class="s-caption" hidden></p>
            </div>
          </div>
        </section>

        <section id="s-view-editor" class="s-pane" hidden>
          <div class="s-scroll">
            <div class="s-editor-inner">
              <h3 id="s-editor-title" class="s-card-title">添加模型</h3>
              <div class="s-grid">
                <div class="s-field"><label for="s-name">显示名称</label><input id="s-name" class="form-control" type="text" placeholder="如：常用模型"></div>
                <div class="s-field"><label for="s-api-type">接口协议</label>
                  <select id="s-api-type" class="form-control">
                    <option value="chat_completions">Chat Completions</option>
                    <option value="responses">Responses</option>
                    <option value="anthropic_messages">Claude Messages</option>
                    <option value="gemini_generate_content">Gemini GenerateContent</option>
                  </select>
                </div>
              </div>
              <div class="s-field">
                <label for="s-base-url">API 地址</label>
                <input id="s-base-url" class="form-control" type="url" placeholder="https://api.example.com/v1" autocomplete="off">
                <small class="s-caption">仅本机可用 HTTP。更改地址会清空密钥。</small>
              </div>
              <div class="s-field">
                <label for="s-api-key">API 密钥</label>
                <div class="s-inline">
                  <input id="s-api-key" class="form-control" type="password" autocomplete="off" placeholder="API Key">
                  <button id="s-key-vis" class="btn btn-outline" type="button">显示</button>
                </div>
              </div>
              <div class="s-field">
                <label for="s-api-path">接口路径</label>
                <input id="s-api-path" class="form-control" type="text" placeholder="/chat/completions">
              </div>
              <div class="s-field">
                <div class="s-label-row">
                  <label for="s-model-id">模型 ID</label>
                  <button id="s-fetch-models" class="btn-text" type="button">拉取模型列表</button>
                </div>
                <p id="s-models-status" class="s-caption" hidden></p>
                <div id="s-model-choice" class="s-model-choice">
                  <div class="s-model-choice-input">
                    <input id="s-model-id" class="form-control" type="text" autocomplete="off" placeholder="选择或输入模型 ID">
                    <button id="s-model-options-btn" class="s-model-choice-toggle" type="button" aria-label="展开模型列表">▾</button>
                  </div>
                  <ul id="s-model-options" class="s-model-options" role="listbox" hidden></ul>
                </div>
              </div>
              <div id="s-native-box" class="s-native-box" hidden>
                <div class="s-grid">
                  <div class="s-field"><label for="s-api-version">Claude API 版本</label><input id="s-api-version" class="form-control" type="text" placeholder="2026-10-21"></div>
                  <div class="s-field"><label for="s-workspace-id">Claude 工作区 ID（可选）</label><input id="s-workspace-id" class="form-control" type="text" placeholder="未绑定时填写"></div>
                </div>
                <div class="s-field"><label for="s-claude-fallback">查询失败时的最大输出 tokens（可选）</label><input id="s-claude-fallback" class="form-control" type="number" min="1" step="1" placeholder="自动查询失败时使用"></div>
              </div>
              <div class="s-grid">
                <div class="s-field"><label for="s-effort">默认思考等级</label>
                  <select id="s-effort" class="form-control">
                    <option value="">模型默认</option><option value="none">即时</option>
                    <option value="low">Low</option><option value="medium">Medium</option>
                    <option value="high">High</option><option value="xhigh">XHigh</option><option value="max">Max</option>
                  </select>
                </div>
                <div class="s-field"><label for="s-temperature">温度</label><input id="s-temperature" class="form-control" type="number" min="0" max="2" step="0.1" placeholder="默认"></div>
              </div>
              <div class="s-field"><label for="s-answer-prompt">作答提示词</label><textarea id="s-answer-prompt" class="form-control" rows="4"></textarea></div>
              <div class="s-field"><label for="s-chat-prompt">对话提示词</label><textarea id="s-chat-prompt" class="form-control" rows="3"></textarea></div>
              <div class="s-inline">
                <button id="s-prompt-reset" class="btn btn-outline" type="button">恢复默认提示词</button>
                <button id="s-prompt-preview-btn" class="btn btn-outline" type="button">预览提示词模板</button>
              </div>
              <pre id="s-prompt-preview" class="s-prompt-preview" hidden></pre>
              <p id="s-editor-error" class="s-error" role="alert" hidden></p>
              <p id="s-editor-status" class="s-status" role="status" hidden></p>
            </div>
          </div>
          <div class="s-editor-actions">
            <button id="s-delete" class="btn btn-danger" type="button">删除</button>
            <div class="s-editor-actions-right">
              <button id="s-test" class="btn btn-outline" type="button">测试连接</button>
              <button id="s-save" class="btn btn-primary" type="button">保存</button>
            </div>
          </div>
        </section>
      </div>`;

    const q = id => container.querySelector(`#${id}`);
    const state = {
      profiles: [], invalidProfiles: [], activeId: null, editorId: null,
      editorSnapshot: '', keyAddress: '', revision: 0, view: 'models',
      remoteModels: [], modelQuery: null
    };

    const formState = () => ({
      name: q('s-name').value, baseUrl: q('s-base-url').value, apiKey: q('s-api-key').value,
      model: q('s-model-id').value, path: q('s-api-path').value, apiType: q('s-api-type').value,
      apiVersion: q('s-api-version').value, workspaceId: q('s-workspace-id').value,
      claudeFallbackMaxTokens: q('s-claude-fallback').value, reasoningEffort: q('s-effort').value,
      temperature: q('s-temperature').value, answerPrompt: q('s-answer-prompt').value, chatPrompt: q('s-chat-prompt').value
    });

    const showMsg = (message, type = 'error') => {
      const target = q(type === 'error' ? 's-editor-error' : 's-editor-status');
      const other = q(type === 'error' ? 's-editor-status' : 's-editor-error');
      target.textContent = message;
      target.hidden = !message;
      other.hidden = true;
    };

    const ensurePermission = async urlStr => {
      const origin = `${AIConfig.endpoint(urlStr, true).origin}/*`;
      const res = await chrome.runtime.sendMessage({ type: 'CHECK_HOST_PERMISSION', origin });
      if (res?.granted) return true;
      await chrome.runtime.sendMessage({ type: 'OPEN_AUTH_PAGE', origin });
      throw new Error(`尚未授权访问 ${origin.replace(/\/\*$/, '')}，已在新标签页打开授权页，点击确认后返回重试`);
    };

    const invalidateQuery = () => {
      const query = state.modelQuery;
      state.modelQuery = null;
      if (query?.timer) clearInterval(query.timer);
      if (query?.port) { try { query.port.postMessage({ type: 'cancel' }); } catch (_) {} query.port.disconnect(); }
      q('s-fetch-models').disabled = false;
      q('s-models-status').hidden = true;
      renderModelOptions([]);
    };

    const renderModelOptions = models => {
      state.remoteModels = models;
      const ul = q('s-model-options');
      ul.hidden = true;
      ul.replaceChildren();
      if (!models.length) {
        const li = document.createElement('li');
        li.className = 's-model-options-empty';
        li.textContent = '暂无可选模型，可拉取模型或直接输入 ID';
        ul.append(li);
        return;
      }
      models.forEach(m => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.textContent = m.id;
        li.onclick = () => { q('s-model-id').value = m.id; ul.hidden = true; };
        ul.append(li);
      });
    };

    const navigate = (view, force = false) => {
      if (!force && state.view === 'editor' && view !== 'editor' &&
          state.editorSnapshot !== JSON.stringify(formState()) &&
          !window.confirm('模型配置尚未保存，确定放弃修改吗？')) return false;
      if (state.view === 'editor' && view !== 'editor') invalidateQuery();
      for (const name of ['models', 'general', 'editor']) q(`s-view-${name}`).hidden = name !== view;
      state.view = view;
      q('s-tabs').hidden = view === 'editor';
      q('s-new-model').hidden = view !== 'models';
      q('s-back-label').textContent = view === 'editor' ? '返回列表' : '返回对话';
      q('s-tab-models').classList.toggle('active', view === 'models');
      q('s-tab-general').classList.toggle('active', view === 'general');
      return true;
    };

    const persistProfiles = async (profiles = state.profiles, activeId = state.activeId) => {
      const active = profiles.find(p => p.id === activeId) || null;
      await chrome.storage.local.set({ aiProfiles: profiles.concat(state.invalidProfiles), activeAiProfileId: activeId, aiConfig: active });
      state.profiles = profiles;
      state.activeId = activeId;
    };

    const renderProfiles = () => {
      const list = q('s-profile-list');
      list.replaceChildren();
      if (!state.profiles.length) {
        const p = document.createElement('p');
        p.className = 's-caption';
        p.textContent = '还没有模型。点击右上角“＋ 添加模型”开始配置。';
        list.append(p);
        return;
      }
      state.profiles.forEach(profile => {
        const row = document.createElement('div');
        row.className = 's-profile-row';
        const meta = document.createElement('div');
        meta.className = 's-profile-meta';
        const name = document.createElement('strong');
        name.textContent = profile.name || profile.model || '未命名模型';
        const model = document.createElement('small');
        model.textContent = profile.model;
        meta.append(name, model);
        row.append(meta);
        if (profile.id === state.activeId) {
          const badge = document.createElement('span');
          badge.className = 's-profile-active';
          badge.textContent = '当前使用';
          row.append(badge);
        } else {
          const useBtn = document.createElement('button');
          useBtn.type = 'button';
          useBtn.className = 'btn btn-outline s-profile-use';
          useBtn.textContent = '使用';
          useBtn.onclick = async () => {
            useBtn.disabled = true;
            try {
              await ensurePermission(profile.baseUrl);
              await persistProfiles(state.profiles, profile.id);
              renderProfiles();
            } catch (err) {
              alert(err.message);
              useBtn.disabled = false;
            }
          };
          row.append(useBtn);
        }
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'icon-btn';
        editBtn.title = `编辑 ${name.textContent}`;
        editBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
        editBtn.onclick = () => openEditor(profile);
        row.append(editBtn);
        list.append(row);
      });
    };

    const updateTempState = () => {
      q('s-temperature').disabled = q('s-effort').value !== '' || q('s-api-type').value === 'anthropic_messages';
      q('s-native-box').hidden = q('s-api-type').value !== 'anthropic_messages';
    };

    const openEditor = (profile = null) => {
      invalidateQuery();
      state.editorId = profile?.id || null;
      const fallback = { id: '', name: '', baseUrl: '', path: '/chat/completions', apiKey: '', model: '',
        apiType: 'chat_completions', apiVersion: '2026-10-21', workspaceId: '', reasoningEffort: '', temperature: 0.3,
        answerPrompt: AIConfig.defaultAnswerPrompt, chatPrompt: AIConfig.defaultChatPrompt };
      const data = AIConfig.normalize(profile || fallback);
      q('s-name').value = data.name || '';
      q('s-base-url').value = data.baseUrl || '';
      q('s-api-key').value = data.apiKey || '';
      state.keyAddress = data.baseUrl;
      state.revision++;
      q('s-model-id').value = data.model || '';
      q('s-api-type').value = data.apiType || 'chat_completions';
      q('s-api-version').value = data.apiVersion || '2026-10-21';
      q('s-workspace-id').value = data.workspaceId || '';
      q('s-claude-fallback').value = data.claudeFallbackMaxTokens ?? '';
      q('s-api-path').value = data.path || AIConfig.defaultPath(data.apiType);
      q('s-effort').value = data.reasoningEffort || '';
      q('s-temperature').value = data.temperature ?? '';
      q('s-answer-prompt').value = data.answerPrompt;
      q('s-chat-prompt').value = data.chatPrompt;
      q('s-api-key').type = 'password';
      q('s-key-vis').textContent = '显示';
      q('s-editor-title').textContent = profile ? '编辑模型' : '添加模型';
      q('s-delete').hidden = !profile;
      q('s-prompt-preview').hidden = true;
      showMsg('');
      updateTempState();
      state.editorSnapshot = JSON.stringify(formState());
      navigate('editor', true);
    };

    const loadAll = async () => {
      const [data, batch] = await Promise.all([
        chrome.storage.local.get(['aiProfiles', 'activeAiProfileId', 'aiConfig']),
        AIConfig.loadBatchSettings()
      ]);
      const { valid, invalid } = AIConfig.storedProfiles(data.aiProfiles);
      state.profiles = valid.map(p => ({ ...p, name: p.name || p.model || '未命名模型' }));
      state.invalidProfiles = invalid;
      state.activeId = state.profiles.some(p => p.id === data.activeAiProfileId) ? data.activeAiProfileId : null;
      renderProfiles();
      q('s-batch-size').value = batch.batchSize;
      q('s-concurrency').value = batch.concurrency;
      q('s-max-retries').value = batch.maxRetries;
      q('s-first-timeout').value = batch.firstByteTimeoutSeconds;
      q('s-idle-timeout').value = batch.idleTimeoutSeconds;
      q('s-max-timeout').value = batch.maxRequestSeconds;
    };

    q('s-back').onclick = () => {
      if (state.view === 'editor') navigate('models');
      else onClose?.();
    };
    q('s-tab-models').onclick = () => navigate('models');
    q('s-tab-general').onclick = () => navigate('general');
    q('s-new-model').onclick = () => openEditor(null);

    q('s-batch-save').onclick = async () => {
      q('s-batch-error').hidden = true;
      q('s-batch-status').hidden = true;
      try {
        const settings = AIConfig.normalizeBatchSettings({
          batchSize: q('s-batch-size').value, concurrency: q('s-concurrency').value,
          maxRetries: q('s-max-retries').value, firstByteTimeoutSeconds: q('s-first-timeout').value,
          idleTimeoutSeconds: q('s-idle-timeout').value, maxRequestSeconds: q('s-max-timeout').value
        });
        await chrome.storage.local.set({ aiBatchSettings: settings });
        q('s-batch-status').textContent = '答题设置已保存';
        q('s-batch-status').hidden = false;
      } catch (err) {
        q('s-batch-error').textContent = err.message;
        q('s-batch-error').hidden = false;
      }
    };

    q('s-image-auth').onclick = async () => {
      const st = q('s-image-status');
      st.hidden = true;
      try {
        const url = AIConfig.endpoint(q('s-image-site').value.trim(), true);
        await ensurePermission(url.origin);
        st.className = 's-status';
        st.textContent = `${url.origin} 已获得授权，可直接使用。`;
      } catch (err) {
        st.className = 's-error';
        st.textContent = err.message;
      } finally { st.hidden = false; }
    };

    q('s-key-vis').onclick = () => {
      const vis = q('s-api-key').type === 'password';
      q('s-api-key').type = vis ? 'text' : 'password';
      q('s-key-vis').textContent = vis ? '隐藏' : '显示';
    };

    q('s-api-type').onchange = () => {
      q('s-api-path').value = AIConfig.switchPath(q('s-api-path').value, q('s-api-type').value);
      if (q('s-api-type').value === 'responses' && q('s-temperature').value === '0.3') q('s-temperature').value = '';
      updateTempState();
    };
    q('s-effort').onchange = updateTempState;

    q('s-view-editor').addEventListener('input', () => {
      state.revision++;
      showMsg('');
      const addr = q('s-base-url').value.trim().replace(/\/+$/, '');
      if (addr !== state.keyAddress) {
        if (q('s-api-key').value) showMsg('接口地址已变化，请重新输入密钥。', 'status');
        q('s-api-key').value = '';
        state.keyAddress = addr;
      }
    });

    q('s-model-options-btn').onclick = () => { q('s-model-options').hidden = !q('s-model-options').hidden; };

    q('s-fetch-models').onclick = async () => {
      invalidateQuery();
      const query = {};
      state.modelQuery = query;
      const btn = q('s-fetch-models'), st = q('s-models-status');
      const finish = (msg, models) => {
        if (state.modelQuery !== query || query.done) return;
        query.done = true;
        clearInterval(query.timer);
        query.port?.disconnect();
        btn.disabled = false;
        st.hidden = false;
        st.textContent = msg;
        renderModelOptions(models || []);
      };
      btn.disabled = true; st.hidden = false; st.textContent = '正在拉取模型…';
      try {
        const cfg = AIConfig.normalize({ baseUrl: q('s-base-url').value, apiKey: q('s-api-key').value,
          path: q('s-api-path').value, apiType: q('s-api-type').value,
          apiVersion: q('s-api-version').value, workspaceId: q('s-workspace-id').value });
        if (!cfg.baseUrl) throw new Error('请填写 API 地址');
        AIConfig.endpoint(cfg.baseUrl);
        if (!cfg.apiKey) throw new Error('请填写 API 密钥');
        await ensurePermission(cfg.baseUrl);
        if (state.modelQuery !== query) return;
        const port = chrome.runtime.connect({ name: 'AI_MODEL_QUERY' });
        query.port = port;
        query.timer = setInterval(() => { try { port.postMessage({ type: 'ping' }); } catch (_) { finish('模型查询连接中断'); } }, 20000);
        port.onMessage.addListener(m => {
          if (m.type === 'done') finish(m.models.length ? `已拉取 ${m.models.length} 个模型` : '模型列表为空，可手动输入 ID', m.models);
          if (m.type === 'error') finish(`拉取失败：${m.message}`);
        });
        port.onDisconnect.addListener(() => { if (query.port === port) finish('模型查询连接中断'); });
        port.postMessage({ type: 'start', config: cfg });
      } catch (err) { finish(`拉取失败：${err.message}`); }
    };

    q('s-prompt-reset').onclick = () => {
      q('s-answer-prompt').value = AIConfig.defaultAnswerPrompt;
      q('s-chat-prompt').value = AIConfig.defaultChatPrompt;
      q('s-prompt-preview').hidden = true;
    };

    q('s-prompt-preview-btn').onclick = () => {
      const pre = q('s-prompt-preview');
      const cfg = { answerPrompt: q('s-answer-prompt').value, chatPrompt: q('s-chat-prompt').value };
      pre.textContent = ['answer', 'chat'].map(mode =>
        `${mode === 'answer' ? '作答：生成答案' : '讨论：发送'}\nSystem: ${AIConfig.buildSystemPrompt(cfg, mode)}`
      ).join('\n\n────────\n\n');
      pre.hidden = false;
    };

    q('s-test').onclick = async () => {
      const btn = q('s-test'), rev = state.revision;
      btn.disabled = true;
      showMsg('正在测试连接…', 'status');
      try {
        const profile = AIConfig.normalize({ ...formState(), id: state.editorId || crypto.randomUUID() });
        if (!profile.name) throw new Error('请填写显示名称');
        if (!profile.baseUrl) throw new Error('请填写 API 地址');
        AIConfig.endpoint(profile.baseUrl);
        if (!profile.apiKey) throw new Error('请填写 API 密钥');
        if (!profile.model) throw new Error('请填写模型 ID');
        await ensurePermission(profile.baseUrl);
        const res = await chrome.runtime.sendMessage({ type: 'AI_TEST_CONNECTION', data: { config: profile, messages: [{ role: 'user', content: '仅回复 OK' }] } });
        if (rev !== state.revision) return;
        if (!res?.success) throw new Error(res?.error || '连接测试失败');
        showMsg('连接测试通过，请点击“保存”应用配置。', 'status');
      } catch (err) {
        if (rev === state.revision) showMsg(`连接测试失败：${err.message}`);
      } finally { btn.disabled = false; }
    };

    q('s-save').onclick = async () => {
      const btn = q('s-save'), rev = state.revision;
      btn.disabled = true;
      try {
        const profile = AIConfig.normalize({ ...formState(), id: state.editorId || crypto.randomUUID() });
        if (!profile.name) throw new Error('请填写显示名称');
        if (!profile.baseUrl) throw new Error('请填写 API 地址');
        AIConfig.endpoint(profile.baseUrl);
        if (!profile.apiKey) throw new Error('请填写 API 密钥');
        if (!profile.model) throw new Error('请填写模型 ID');
        await ensurePermission(profile.baseUrl);
        if (rev !== state.revision) return;
        const next = state.profiles.slice();
        const idx = next.findIndex(p => p.id === profile.id);
        if (idx < 0) next.push(profile); else next[idx] = profile;
        await persistProfiles(next, profile.id);
        state.editorSnapshot = JSON.stringify(formState());
        renderProfiles();
        navigate('models', true);
      } catch (err) {
        if (rev === state.revision) showMsg(`保存失败：${err.message}`);
      } finally { btn.disabled = false; }
    };

    q('s-delete').onclick = async () => {
      if (!state.editorId || !window.confirm('确定删除这个模型配置吗？')) return;
      const next = state.profiles.filter(p => p.id !== state.editorId);
      try { await persistProfiles(next, state.activeId === state.editorId ? null : state.activeId); }
      catch (err) { return showMsg(`删除失败：${err.message}`); }
      renderProfiles();
      navigate('models', true);
    };

    container._openSettings = (tab = 'models') => {
      loadAll().then(() => navigate(tab === 'general' ? 'general' : 'models', true));
    };
    loadAll();
  }
};

FK.ai.chat.settings = AIChatSettings;
