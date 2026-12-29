// In-page assistant controller.
const AIChat = {
  root: null, questions: [], history: [], contextQuestions: [], lastReferenceKeys: [], discussionMode: false, pending: null, selected: new Set(),
  lastUsage: null, contextError: null, currentConfig: null, contextInfo: null, infoPort: null, infoRevision: 0,
  quickEffort: null, opening: null, launcher: null,
  snapshotId: '',
  autoApply: true,
  el(id) { return this.root?.getElementById(id); },
  clampPosition() {
    const host = this.root?.host;
    if (!host || host.classList.contains('expanded')) return;
    const rect = host.getBoundingClientRect();
    if (rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight) return;
    host.style.left = `${Math.max(0, Math.min(innerWidth - rect.width, rect.left))}px`;
    host.style.top = `${Math.max(0, Math.min(innerHeight - rect.height, rect.top))}px`;
    host.style.right = 'auto'; host.style.bottom = 'auto';
  },
  bindDragging(header) {
    const host = this.root.host;
    header.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button, select, label') || host.classList.contains('expanded')) return;
      const rect = host.getBoundingClientRect();
      const start = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
      header.setPointerCapture(event.pointerId);
      const move = next => {
        const bounds = host.getBoundingClientRect();
        host.style.left = `${Math.max(0, Math.min(innerWidth - bounds.width, start.left + next.clientX - start.x))}px`;
        host.style.top = `${Math.max(0, Math.min(innerHeight - bounds.height, start.top + next.clientY - start.y))}px`;
        host.style.right = 'auto'; host.style.bottom = 'auto';
      };
      const end = () => {
        header.removeEventListener('pointermove', move);
        header.removeEventListener('pointerup', end);
        header.removeEventListener('lostpointercapture', end);
      };
      header.addEventListener('pointermove', move);
      header.addEventListener('pointerup', end);
      header.addEventListener('lostpointercapture', end);
    });
    window.addEventListener('resize', () => this.clampPosition());
  },
  init() {
    if (window !== window.top) return;
    this.mountLauncher();
    const check = async () => {
      if (this.root) { observer.disconnect(); return; }
      if (this.opening) return;
      this.opening = QuestionCollector.collectLive();
      try {
        const result = await this.opening;
        if (result.status === 'stable' && !this.root) { await this.open(true); observer.disconnect(); }
      } catch (_) { /* The question frame may still be loading. */ }
      finally { this.opening = null; }
    };
    const observer = new MutationObserver(() => {
      clearTimeout(this.initTimer);
      this.initTimer = setTimeout(check, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('load', event => { if (event.target?.tagName === 'IFRAME') check(); }, true);
    check();
  },
  mountLauncher() {
    if (this.launcher) return;
    const host = document.createElement('div');
    host.id = 'fk-ai-chat-launcher';
    host.style.cssText = 'position:fixed!important;right:24px!important;bottom:24px!important;z-index:2147483641!important;width:48px!important;height:48px!important;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>:host([hidden]){display:none!important}button{display:flex;align-items:center;justify-content:center;width:48px;height:48px;padding:8px;border:1px solid rgba(15,23,42,.1);border-radius:16px;background:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.06);transition:transform .16s ease,box-shadow .16s ease,background-color .16s ease}button:hover{background:#f8fafc;transform:translateY(-2px);box-shadow:0 10px 26px rgba(15,23,42,.18),0 2px 8px rgba(15,23,42,.08)}button:active{transform:scale(.96)}button:focus-visible{outline:2px solid #1a73e8;outline-offset:2px}img{width:30px;height:30px;object-fit:contain}</style><button title="打开 AI 对话" aria-label="打开 AI 对话"><img src="${chrome.runtime.getURL('icons/chaoxing.png')}" alt="超星"></button>`;
    root.querySelector('button').onclick = event => event.isTrusted && this.open().catch(error => this.task(error.message, 'error'));
    document.body.append(host);
    this.launcher = host;
  },
  async open(automatic = false) {
    if (window !== window.top) return;
    if (!this.root) this.mount();
    this.root.host.hidden = false;
    if (this.launcher) this.launcher.hidden = true;
    if (!automatic && this.root.host.classList.contains('minimized')) this.el('minimize').click();
    if (this.pending) { if (!automatic) this.el('input').focus(); return; }
    this.renderHistory();
    await this.refresh();
    if (!automatic) this.el('input').focus();
  },
  mount() {
    if (document.head && !document.getElementById('fk-google-fonts')) {
      const fontLink = document.createElement('link');
      fontLink.id = 'fk-google-fonts';
      fontLink.rel = 'stylesheet';
      fontLink.href = 'https://fonts.loli.net/css2?family=Inter:wght@400;500;600&family=Noto+Sans+SC:wght@400;500;600&display=swap';
      document.head.append(fontLink);
    }
    const host = document.createElement('div');
    host.id = 'fk-ai-chat';
    document.body.append(host);
    this.root = host.attachShadow({ mode: 'closed' });
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = chrome.runtime.getURL('modules/ai/chat/main.css');
    this.root.append(css);
    const panel = document.createElement('section');
    panel.className = 'shell';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'AI 对话');
    panel.innerHTML = `<header>
      <div class="header-tools">
        <button id="open-settings" class="icon-btn" type="button" title="模型与答题配置" aria-label="配置"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/></svg></button>
        <button id="clear-context" class="icon-btn" type="button" title="清空上下文（保留题目引用）" aria-label="清空上下文" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg></button>
        <button id="regenerate" class="icon-btn" type="button" title="重新执行上一轮操作" aria-label="重新生成" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button>
        <button id="preview" class="icon-btn" type="button" title="预览发送内容" aria-label="预览"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg></button>
      </div>
      <span class="header-divider" aria-hidden="true"></span>
      <div class="window-controls">
        <button id="minimize" class="icon-btn" type="button" title="收起对话" aria-label="收起对话" aria-expanded="true">−</button>
        <button id="maximize" class="icon-btn" type="button" title="放大对话" aria-label="放大对话" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1"/></svg></button>
        <button id="close" class="icon-btn" type="button" title="关闭" aria-label="关闭">×</button>
      </div>
    </header>
    <div class="layout"><main>
      <div id="settings-overlay" hidden></div>
      <div id="feed" aria-live="polite"></div>
      <div class="composer-dock">
        <p id="context-warning" role="status" hidden></p>
        <details id="question-panel">
          <summary class="sr-only">引用题目</summary>
          <div class="picker-popover">
            <div class="picker-head">
              <div class="picker-head-left">
                <span class="picker-title">引用题目</span>
                <span id="picker-count" class="picker-badge">0/0</span>
              </div>
              <div class="picker-head-actions">
                <div class="context-tools"><label class="all"><input type="checkbox" id="all" checked>全选</label><button id="refresh" type="button">刷新</button></div>
                <button id="picker-close" class="icon-btn" type="button" title="收起" aria-label="收起题目选择">×</button>
              </div>
            </div>
            <div id="questions"></div>
            <div class="picker-footer">
              <div class="picker-footer-row">
                <div class="target-row">
                  <label for="target-trigger">作答目标</label>
                  <select id="target" class="sr-only" tabindex="-1"><option value="all">所选全部题目</option></select>
                  <div class="custom-select">
                    <button id="target-trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
                      <span id="target-trigger-label">所选全部题目</span>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                    </button>
                    <div id="target-menu" role="listbox" hidden></div>
                  </div>
                </div>
                <button id="preview-toggle" type="button" aria-expanded="false">发送内容</button>
              </div>
              <p id="context-note"></p>
              <details id="preview-panel"><summary>查看发送内容</summary><pre id="preview-text"></pre></details>
            </div>
          </div>
        </details>
        <div class="composer-card">
          <div class="chips-area"><div id="references"></div><div id="session-references"></div></div>
          <textarea id="input" aria-label="对话内容" rows="1" placeholder="留空可直接生成并填写答案；发送内容后进入讨论模式…"></textarea>
          <div class="composer-bar">
            <div class="bar-left">
              <button id="picker-toggle" class="plus-btn" type="button" title="选择引用题目" aria-label="引用题目" aria-expanded="false">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
                <span id="context-summary" class="plus-label">引用题目</span>
              </button>
              <label class="write-option" title="生成答案后自动写入页面"><input type="checkbox" id="auto-apply" checked><span class="toggle-dot" aria-hidden="true"></span><span class="write-label">自动写入</span></label>
              <button id="fill" type="button" disabled>填入答案</button>
            </div>
            <div class="bar-right">
              <div class="context-ring-wrap">
                <div id="context-ring" class="context-ring" tabindex="0" role="img" aria-label="上下文占用：—">
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle class="context-ring-track" cx="10" cy="10" r="7.5"/>
                    <circle id="context-ring-fill" class="context-ring-fill" cx="10" cy="10" r="7.5" stroke-dasharray="47.12" stroke-dashoffset="47.12"/>
                  </svg>
                </div>
                <span id="usage-summary" class="context-tooltip">上下文：—</span>
              </div>
              <div class="model-pill-wrap">
                <select id="model-select" class="sr-only" aria-label="当前模型" tabindex="-1"></select>
                <select id="effort" class="sr-only" aria-label="思考等级" tabindex="-1">
                  <option value="">模型默认</option><option value="none">即时</option><option value="low">Low</option>
                  <option value="medium">Medium</option><option value="high">High</option><option value="xhigh">XHigh</option><option value="max">Max</option>
                </select>
                <button id="model-trigger" type="button" aria-haspopup="true" aria-expanded="false" title="切换模型与思考力度">
                  <span id="model-trigger-name">选择模型</span>
                  <span id="model-trigger-effort"></span>
                </button>
                <div id="model-popover" hidden>
                  <div id="codex-effort-view">
                    <div class="codex-header">
                      <span class="codex-spacer" aria-hidden="true"></span>
                      <div class="codex-title-group">
                        <span id="codex-effort-title">模型默认</span>
                        <button id="codex-model-switch" type="button" title="切换模型">
                          <span id="codex-model-switch-name">选择模型</span>
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
                        </button>
                      </div>
                      <button id="codex-reset" type="button" title="恢复模型默认思考等级" aria-label="恢复默认">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
                      </button>
                    </div>
                    <div class="codex-slider-row">
                      <div id="codex-track" role="slider" tabindex="0" aria-label="思考等级" aria-valuemin="0" aria-valuemax="5" aria-valuenow="0">
                        <div id="codex-fill" data-empty="true"></div>
                        <div class="codex-dots" aria-hidden="true"><span class="codex-dot"></span><span class="codex-dot"></span><span class="codex-dot"></span><span class="codex-dot"></span><span class="codex-dot"></span><span class="codex-dot"></span></div>
                        <div id="codex-thumb"></div>
                      </div>
                    </div>
                  </div>
                  <div id="codex-models-view" hidden>
                    <div class="codex-models-head">
                      <button id="codex-back" type="button" title="返回思考力度调节" aria-label="返回"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>
                      <span class="codex-models-title">选择模型</span>
                    </div>
                    <div id="model-list" class="model-list"></div>
                    <div class="codex-models-foot">
                      <button id="codex-manage-models" type="button">配置模型</button>
                    </div>
                  </div>
                </div>
              </div>
              <button id="send" type="button">生成答案</button>
              <button id="stop" type="button" title="停止生成" aria-label="停止" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2"/></svg></button>
            </div>
          </div>
        </div>
        <div id="status" role="status" hidden></div>
      </div>
    </main></div>`;
    this.root.append(panel);
    const closePopovers = () => {
      const mp = this.el('model-popover');
      if (mp && !mp.hidden) { mp.hidden = true; this.el('model-trigger')?.setAttribute('aria-expanded', 'false'); }
      const tm = this.el('target-menu');
      if (tm && !tm.hidden) { tm.hidden = true; this.el('target-trigger')?.setAttribute('aria-expanded', 'false'); }
      const qp = this.el('question-panel');
      if (qp?.open) { qp.open = false; this.el('picker-toggle')?.setAttribute('aria-expanded', 'false'); }
    };
    this.closePopovers = closePopovers;
    this.el('picker-toggle').onclick = () => {
      const qp = this.el('question-panel');
      const next = !qp.open;
      closePopovers();
      qp.open = next;
      this.el('picker-toggle').setAttribute('aria-expanded', String(next));
    };
    this.el('picker-close').onclick = () => {
      this.el('question-panel').open = false;
      this.el('picker-toggle').setAttribute('aria-expanded', 'false');
    };
    this.el('question-panel').addEventListener('toggle', () => {
      this.el('picker-toggle')?.setAttribute('aria-expanded', String(this.el('question-panel').open));
      if (!this.el('question-panel').open) {
        const tm = this.el('target-menu');
        if (tm) tm.hidden = true;
        this.el('target-trigger')?.setAttribute('aria-expanded', 'false');
      }
    });
    this.el('target-trigger').onclick = () => {
      const menu = this.el('target-menu');
      const next = menu.hidden;
      menu.hidden = !next;
      this.el('target-trigger').setAttribute('aria-expanded', String(next));
    };
    this.el('preview-toggle').onclick = () => {
      const pp = this.el('preview-panel');
      pp.open = !pp.open;
      this.el('preview-toggle').setAttribute('aria-expanded', String(pp.open));
    };
    this.el('preview-panel').addEventListener('toggle', () => {
      this.el('preview-toggle')?.setAttribute('aria-expanded', String(this.el('preview-panel').open));
    });
    this.el('model-trigger').onclick = () => {
      const mp = this.el('model-popover');
      const next = mp.hidden;
      closePopovers();
      mp.hidden = !next;
      this.el('model-trigger').setAttribute('aria-expanded', String(next));
      if (next) {
        this.el('codex-effort-view').hidden = false;
        this.el('codex-models-view').hidden = true;
        this.syncModelUI();
      }
    };
    this.el('codex-model-switch').onclick = () => {
      this.el('codex-effort-view').hidden = true;
      this.el('codex-models-view').hidden = false;
    };
    this.el('codex-back').onclick = () => {
      this.el('codex-models-view').hidden = true;
      this.el('codex-effort-view').hidden = false;
      this.syncModelUI();
    };
    const openSettings = (tab = 'models') => {
      closePopovers();
      const overlay = this.el('settings-overlay');
      if (typeof AIChatSettings !== 'undefined') {
        AIChatSettings.mount(overlay, { onClose: closeSettings });
        overlay._openSettings?.(tab);
      }
      overlay.hidden = false;
    };
    const closeSettings = () => {
      const overlay = this.el('settings-overlay');
      if (overlay) overlay.hidden = true;
    };
    this.el('open-settings').onclick = () => {
      const overlay = this.el('settings-overlay');
      if (overlay.hidden) openSettings('models');
      else closeSettings();
    };
    this.el('codex-manage-models').onclick = () => openSettings('models');
    this.el('codex-reset').onclick = event => {
      if (!event.isTrusted || this.pending) return;
      this.setEffortValue('');
    };
    const track = this.el('codex-track');
    const effortSteps = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
    const applyFromClientX = clientX => {
      const rect = track.getBoundingClientRect();
      if (!rect.width) return;
      const pad = 15;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left - pad) / Math.max(1, rect.width - pad * 2)));
      const idx = Math.round(ratio * (effortSteps.length - 1));
      this.setEffortValue(effortSteps[idx]);
    };
    track.addEventListener('pointerdown', event => {
      if (!event.isTrusted || this.pending || event.button !== 0) return;
      event.preventDefault();
      track.classList.add('dragging');
      track.setPointerCapture(event.pointerId);
      applyFromClientX(event.clientX);
      const onMove = next => applyFromClientX(next.clientX);
      const onEnd = () => {
        track.classList.remove('dragging');
        track.removeEventListener('pointermove', onMove);
        track.removeEventListener('pointerup', onEnd);
        track.removeEventListener('lostpointercapture', onEnd);
      };
      track.addEventListener('pointermove', onMove);
      track.addEventListener('pointerup', onEnd);
      track.addEventListener('lostpointercapture', onEnd);
    });
    track.addEventListener('wheel', event => {
      if (!event.isTrusted || this.pending) return;
      event.preventDefault();
      const cur = effortSteps.indexOf(this.el('effort').value);
      const dir = event.deltaY < 0 || event.deltaX > 0 ? 1 : -1;
      const base = cur < 0 ? (dir > 0 ? 0 : effortSteps.length - 1) : cur + dir;
      const next = Math.max(0, Math.min(effortSteps.length - 1, base));
      this.setEffortValue(effortSteps[next]);
    }, { passive: false });
    track.addEventListener('keydown', event => {
      if (!event.isTrusted || this.pending) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const cur = effortSteps.indexOf(this.el('effort').value);
      const dir = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
      const base = cur < 0 ? (dir > 0 ? 0 : effortSteps.length - 1) : cur + dir;
      this.setEffortValue(effortSteps[Math.max(0, Math.min(effortSteps.length - 1, base))]);
    });
    panel.addEventListener('pointerdown', event => {
      if (!event.target.closest('#model-popover, #model-trigger')) {
        const mp = this.el('model-popover');
        if (mp && !mp.hidden) { mp.hidden = true; this.el('model-trigger')?.setAttribute('aria-expanded', 'false'); }
      }
      if (!event.target.closest('.custom-select')) {
        const tm = this.el('target-menu');
        if (tm && !tm.hidden) { tm.hidden = true; this.el('target-trigger')?.setAttribute('aria-expanded', 'false'); }
      }
      if (!event.target.closest('#question-panel, #picker-toggle, #preview')) {
        const qp = this.el('question-panel');
        if (qp?.open) { qp.open = false; this.el('picker-toggle')?.setAttribute('aria-expanded', 'false'); }
      }
    });
    const resizeInput = () => {
      const field = this.el('input');
      if (!field) return;
      field.style.height = 'auto';
      field.style.height = `${Math.min(140, Math.max(44, field.scrollHeight))}px`;
    };
    this.resizeInput = resizeInput;
    this.el('minimize').onclick = () => {
      const minimized = host.classList.toggle('minimized');
      this.el('minimize').textContent = minimized ? '+' : '−';
      this.el('minimize').setAttribute('aria-expanded', String(!minimized));
      this.el('minimize').title = minimized ? '展开对话' : '收起对话';
      this.el('minimize').setAttribute('aria-label', this.el('minimize').title);
      this.clampPosition();
    };
    this.el('maximize').onclick = () => {
      if (host.classList.contains('minimized')) this.el('minimize').click();
      const expanded = host.classList.toggle('expanded');
      this.el('maximize').innerHTML = expanded
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8V4h12v12h-4"/><rect x="4" y="8" width="12" height="12" rx="1"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1"/></svg>';
      this.el('maximize').setAttribute('aria-pressed', String(expanded));
      this.el('maximize').title = expanded ? '还原对话大小' : '放大对话';
      this.el('maximize').setAttribute('aria-label', this.el('maximize').title);
      this.clampPosition();
    };
    this.el('close').onclick = () => { host.hidden = true; if (this.launcher) this.launcher.hidden = false; };
    this.bindDragging(panel.querySelector('header'));
    this.el('refresh').onclick = () => this.refresh();
    this.el('model-select').onchange = async event => {
      if (!event.isTrusted || this.pending) return;
      await this.selectModel(event.target.value);
    };
    this.el('effort').onchange = event => {
      this.singleUseEffort = false;
      this.quickEffort = event.target.value;
      this.syncModelUI();
    };
    this.el('all').onchange = event => {
      this.selected = event.target.checked
        ? new Set(this.questions.map((_, index) => index)) : new Set();
      this.renderQuestions();
    };
    this.el('target').onchange = () => this.updateContextSummary();
    this.el('send').onclick = event => event.isTrusted && this.send();
    this.el('fill').onclick = event => event.isTrusted && this.applyCached();
    this.el('auto-apply').onchange = async event => {
      const checked = event.target.checked;
      try {
        await chrome.storage.local.set({ autoApplyAnswers: checked });
        this.autoApply = checked;
      } catch (error) {
        event.target.checked = this.autoApply;
        this.task(error.message, 'error');
      }
      this.updateActions();
    };
    this.el('input').oninput = () => { this.resizeInput?.(); this.updateActions(); };
    this.el('input').onkeydown = event => {
      if (event.isTrusted && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault(); this.send();
      }
    };
    this.el('regenerate').onclick = event => event.isTrusted && this.regenerate();
    this.el('clear-context').onclick = () => this.clearContext();
    this.el('preview').onclick = () => this.runTask(async controller => {
      const config = await AIApi.loadConfig();
      if (this.quickEffort !== null) config.reasoningEffort = this.quickEffort;
      const settings = await AIConfig.loadBatchSettings();
      const input = this.el('input').value.trim();
      const mode = this.currentMode(input);
      const request = await this.prepareRequest(mode, input);
      controller.signal.throwIfAborted();
      const preview = req => this.batchRequests(req, settings.batchSize)
        .map(batch => ({ questions: this.batchLabel(batch), messages: this.messages(config, batch) }));
      this.el('preview-text').textContent = JSON.stringify({ ...settings,
        operation: mode, discussionMode: this.isDiscussion(),
        localOnly: mode === 'chat' && !input && request.referenceKeys.length > 0,
        requests: mode === 'chat' && !input ? [] : preview(request),
        cachedAnswers: AIAnswerCache.count(this.snapshotId) }, null, 2);
      this.el('question-panel').open = true;
      this.el('preview-panel').open = true;
    });
    this.el('stop').onclick = () => {
      this.pending?.controller.abort();
      this.task('正在停止请求和后续填写。');
    };
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local' || !this.root) return;
      if (changes.autoApplyAnswers) {
        this.autoApply = changes.autoApplyAnswers.newValue !== false;
        this.el('auto-apply').checked = this.autoApply;
        this.updateActions();
      }
      if (changes.activeAiProfileId || changes.aiProfiles) {
        if (changes.aiProfiles) { this.lastUsage = null; this.contextError = null; }
        this.pending?.controller.abort();
        const pending = this.pendingModelEffort;
        this.pendingModelEffort = null;
        this.quickEffort = pending && pending.id === changes.activeAiProfileId?.newValue ? pending.effort : null;
        this.singleUseEffort = false;
        try { await this.loadModels(); } catch (error) { this.task(error.message, 'error'); }
      }
    });
  },
  async runTask(work) {
    if (this.pending || FK.ai.fill.main?.isProcessing) return;
    const controller = new AbortController();
    this.pending = { controller };
    this.setBusy(true);
    try { await work(controller); }
    catch (error) { this.task(controller.signal.aborted ? '已停止' : error.message, 'error'); }
    finally { this.pending = null; this.setBusy(false); }
  },
  refresh() {
    return this.runTask(async controller => {
      const stored = await chrome.storage.local.get('autoApplyAnswers');
      this.autoApply = stored.autoApplyAnswers !== false;
      this.el('auto-apply').checked = this.autoApply;
      await this.loadModels();
      await this.scanQuestions();
      controller.signal.throwIfAborted();
    });
  },
  async scanQuestions() {
    const first = !this.snapshotId;
    const keys = new Set(this.root ? this.chosen().map(q => this.questionKey(q)) : []);
    const target = this.el('target');
    const targetKey = target?.value && target.value !== 'all' ? this.questions[Number(target.value)]?.questionKey : null;
    const result = await QuestionCollector.collectLive();
    if (result.status !== 'stable') throw new Error(QuestionReport.message(result.diagnostics));
    this.pending?.controller.signal.throwIfAborted();
    const previous = this.snapshotId;
    this.snapshotId = result.snapshot.revision;
    this.questions = result.sections.flatMap(section => section.questions);
    this.questions.forEach((question, index) => {
      question.index = index + 1;
      question.questionKey ||= result.snapshot.items[index]?.questionKey;
      question.editorState ??= this.editorState(question);
    });
    AIAnswerCache.carry(previous, this.snapshotId, this.questions);
    if (!this.root) return;
    this.selected = new Set(this.questions.flatMap((q, index) => first || keys.has(this.questionKey(q)) ? [index] : []));
    this.el('all').checked = (first || this.el('all').checked) && this.selected.size === this.questions.length;
    this.renderQuestions();
    if (targetKey) {
      const index = this.questions.findIndex(question => question.questionKey === targetKey);
      target.value = index < 0 ? '' : String(index);
      if (index < 0) throw new Error('原作答目标已移除，请重新选择');
    }
  },
  async loadModels() {
    const revision = this.modelRevision = (this.modelRevision || 0) + 1;
    const data = await chrome.storage.local.get(['aiProfiles', 'activeAiProfileId', 'aiConfig']);
    if (revision !== this.modelRevision) return;
    const { valid: profiles } = AIConfig.storedProfiles(data.aiProfiles);
    this.profiles = profiles;
    const select = this.el('model-select');
    select.replaceChildren();
    for (const profile of profiles) {
      const label = `${profile.name || '未命名模型'}:${profile.model || '未配置 ID'}`;
      select.append(new Option(label, profile.id || 'default'));
    }
    let active;
    try {
      active = AIConfig.selected(data);
      if (active && !profiles.length) {
        this.profiles = [active];
        select.append(new Option(this.modelLabel(active), active.id || 'default'));
      }
      if (!active) select.append(new Option('未配置模型', ''));
    }
    catch (error) {
      select.prepend(new Option('请选择模型', ''));
      this.task(error.message, 'error');
    }
    this.el('effort').value = this.quickEffort ?? active?.reasoningEffort ?? '';
    select.value = active?.id || (active ? 'default' : '');
    select.title = active ? `${active.name || '未命名模型'}:${active.model || '未配置 ID'}` : '未配置模型';
    this.syncModelUI();
    this.loadContextInfo(active || null);
  },
  async selectModel(value, effortOverride = null) {
    if (this.pending) return;
    const select = this.el('model-select');
    const effort = this.el('effort');
    const sameModel = select && select.value === value;
    try {
      if (sameModel) {
        if (effortOverride !== null) {
          this.singleUseEffort = false;
          this.quickEffort = effortOverride;
          if (effort) effort.value = effortOverride;
        }
        this.syncModelUI();
        return;
      }
      this.pendingModelEffort = effortOverride !== null ? { id: value, effort: effortOverride } : null;
      await chrome.storage.local.set({ activeAiProfileId: value });
      if (select) select.value = value;
      if (effortOverride !== null) {
        this.singleUseEffort = false;
        this.quickEffort = effortOverride;
        if (effort) effort.value = effortOverride;
      }
      this.syncModelUI();
    } catch (error) {
      this.pendingModelEffort = null;
      if (select) select.value = this.currentConfig?.id || '';
      this.syncModelUI();
      this.task(error.message, 'error');
    }
  },
  setEffortValue(value) {
    if (this.pending) return;
    const effort = this.el('effort');
    this.singleUseEffort = false;
    this.quickEffort = value;
    if (effort) effort.value = value;
    this.syncModelUI();
  },
  effortLabel(value) {
    return ({ '': '默认', none: '即时', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' })[value] ?? value;
  },
  syncModelUI() {
    const select = this.el('model-select');
    const effort = this.el('effort');
    const list = this.el('model-list');
    const triggerName = this.el('model-trigger-name');
    const triggerEffort = this.el('model-trigger-effort');
    if (!select || !effort || !list) return;
    const selectedOption = select.selectedOptions?.[0] || Array.from(select.options).find(o => o.value === select.value);
    const fullLabel = selectedOption?.textContent || '未配置模型';
    const shortName = fullLabel.includes(':') ? fullLabel.split(':').slice(1).join(':') || fullLabel : fullLabel;
    const curEffort = effort.value || '';
    if (triggerName) triggerName.textContent = shortName;
    if (triggerEffort) triggerEffort.textContent = curEffort ? this.effortLabel(curEffort) : '';
    const trigger = this.el('model-trigger');
    if (trigger) {
      trigger.dataset.effort = curEffort;
      trigger.title = `${fullLabel} · 思考力度：${curEffort ? this.effortLabel(curEffort) : '模型默认'}`;
    }
    const titleEl = this.el('codex-effort-title');
    const switchName = this.el('codex-model-switch-name');
    const track = this.el('codex-track');
    const fill = this.el('codex-fill');
    const thumb = this.el('codex-thumb');
    if (titleEl) {
      titleEl.textContent = curEffort ? this.effortLabel(curEffort) : '模型默认';
      titleEl.dataset.muted = String(!curEffort || curEffort === 'none');
    }
    if (switchName) switchName.textContent = shortName;
    if (track && fill && thumb) {
      const steps = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
      const idx = steps.indexOf(curEffort);
      const ratio = idx < 0 ? 0 : idx / (steps.length - 1);
      const thumbSize = 26;
      const trackWidth = track.clientWidth || 242;
      const travel = Math.max(0, trackWidth - thumbSize - 4);
      const leftPx = 2 + Math.round(travel * ratio);
      thumb.style.left = `${leftPx}px`;
      fill.style.width = `${leftPx + thumbSize + 2}px`;
      fill.dataset.empty = String(idx <= 0);
      track.setAttribute('aria-valuenow', String(Math.max(0, idx)));
      track.setAttribute('aria-valuetext', curEffort ? this.effortLabel(curEffort) : '模型默认');
    }
    list.replaceChildren();
    for (const option of select.options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `model-option${option.value === select.value ? ' active' : ''}`;
      btn.disabled = !option.value;
      const text = document.createElement('span');
      text.className = 'model-option-text';
      text.textContent = option.textContent;
      text.title = option.textContent;
      btn.append(text);
      if (option.value === select.value) {
        const check = document.createElement('span');
        check.className = 'effort-option-check';
        check.textContent = '✓';
        btn.append(check);
      }
      btn.onclick = event => {
        if (!event.isTrusted || !option.value) return;
        this.selectModel(option.value);
        this.el('codex-models-view').hidden = true;
        this.el('codex-effort-view').hidden = false;
      };
      list.append(btn);
    }
  },
  modelLabel(config) {
    return `${config.name || '未命名模型'}:${config.model || '未配置 ID'}`;
  },
  renderQuestions() {
    const list = this.el('questions');
    const target = this.el('target');
    const previousTarget = target.value;
    list.replaceChildren();
    target.replaceChildren(new Option('所选全部题目', 'all'));
    this.questions.forEach((q, index) => {
      const row = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox'; check.value = index;
      check.checked = this.el('all').checked || this.selected.has(index);
      check.disabled = this.el('all').checked;
      check.onchange = () => {
        check.checked ? this.selected.add(index) : this.selected.delete(index);
        this.updateContextSummary();
      };
      const codeNote = q.type === 'programming' && q.codeStatus !== 'read' ? '（未读取到答题区代码）' : '';
      row.append(check, document.createTextNode(`${index + 1}. ${q.title}${codeNote}`));
      list.append(row);
      if (!this.isDiscussion() || this.contextQuestions.some(item => this.questionKey(item) === this.questionKey(q))) {
        target.append(new Option(`${index + 1}. ${q.title.slice(0, 28)}`, String(index)));
      }
    });
    if (Array.from(target.options).some(option => option.value === previousTarget)) target.value = previousTarget;
    this.syncTargetUI();
    this.el('context-note').textContent = `共 ${this.questions.length} 题 · 讨论保留已加入资料，程序题自动附带代码`;
    this.updateContextSummary();
  },
  syncTargetUI() {
    const target = this.el('target');
    const menu = this.el('target-menu');
    const label = this.el('target-trigger-label');
    if (!target || !menu || !label) return;
    const selectedOption = target.selectedOptions?.[0] || Array.from(target.options).find(o => o.value === target.value);
    label.textContent = selectedOption?.textContent || '所选全部题目';
    menu.replaceChildren();
    for (const option of target.options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      btn.className = `custom-select-option${option.value === target.value ? ' active' : ''}`;
      const text = document.createElement('span');
      text.textContent = option.textContent;
      btn.append(text);
      if (option.value === target.value) {
        const check = document.createElement('span');
        check.className = 'effort-option-check';
        check.textContent = '✓';
        btn.append(check);
      }
      btn.onclick = () => {
        target.value = option.value;
        menu.hidden = true;
        this.el('target-trigger')?.setAttribute('aria-expanded', 'false');
        this.syncTargetUI();
        this.updateContextSummary();
      };
      menu.append(btn);
    }
  },
  updateContextSummary() {
    const count = this.el('all').checked ? this.questions.length : this.selected.size;
    this.el('context-summary').textContent = count ? `已选 ${count} 题` : '引用题目';
    const badge = this.el('picker-count');
    if (badge) badge.textContent = `${count}/${this.questions.length}`;
    this.el('picker-toggle')?.classList.toggle('has-selection', count > 0);
    this.el('references').replaceChildren();
    const context = this.chosen().map(q => this.snapshot(q));
    if (context.length) {
      const pending = this.reference(context, [], true, 'selected');
      const summary = pending.querySelector('summary');
      const compact = context.length <= 4
        ? `待发送 · 第 ${context.map(q => q.index).join('、')} 题`
        : `待发送 · ${context.length} 题 (第 ${context[0].index}–${context.at(-1).index} 题)`;
      summary.textContent = compact;
      summary.title = `本轮待发送 · 第 ${context.map(q => q.index).join('、')} 题`;
      this.el('references').append(pending);
    }
    this.el('session-references').replaceChildren();
    if (this.contextQuestions.length) {
      const joined = this.reference(this.contextQuestions, [], false, 'selected');
      joined.querySelector('summary').textContent = `已加入对话 · ${this.contextQuestions.length} 题`;
      this.el('session-references').append(joined);
    }
    this.updateActions();
  },
  chosen() { return this.questions.filter((_, index) => this.el('all').checked || this.selected.has(index)); },
  targets(context) {
    const value = this.el('target').value;
    if (value === 'all') return context;
    const question = value && this.questions[Number(value)];
    return question && context.some(item => this.questionKey(item) === this.questionKey(question)) ? [question] : [];
  },
  snapshot(q) {
    return QuestionSnapshot.question(q);
  },
  editorState(q) {
    if (q.remote) return q.editorState;
    if (!q.container) return JSON.stringify(q.existingAnswer ?? null);
    // Compare answer content, not UEditor's asynchronously synchronized backing textarea.
    const current = AIAnswerCore.parseQuestionContainer(q.container, q.docRef, q.sectionHeader);
    return JSON.stringify(current?.existingAnswer ?? null);
  },
  async prepareRequest(mode, input, prior) {
    const selected = prior ? (mode === 'chat' ? [] : prior.context || []) : this.chosen();
    const targetAll = this.el('target').value === 'all';
    const targets = prior?.target || this.targets(selected);
    await this.scanQuestions();
    const fresh = new Map(this.questions.map(q => [this.questionKey(q), q]));
    const current = item => {
      const question = fresh.get(this.questionKey(item));
      if (!question) throw new Error(`第 ${item.index} 题已不在当前答题页面，请重新选择题目`);
      return this.snapshot(question);
    };
    // Never recover a disappeared selection from a saved request or conversation.
    const references = selected.map(current);
    const known = new Map(this.contextQuestions.map(q => [this.questionKey(q), q]));
    if (prior && mode === 'chat') {
      const scope = new Set(prior.contextKeys || prior.context?.map(q => this.questionKey(q)) || []);
      for (const key of known.keys()) if (!scope.has(key)) known.delete(key);
      if (scope.size !== known.size) throw new Error('原讨论题目已失效，请重新选择');
    }
    const addedKeys = [], updatedKeys = [];
    if (mode === 'chat') {
      for (const [key, previous] of known) {
        const question = current(previous);
        if (!QuestionSnapshot.same(previous, question)) updatedKeys.push(key);
        known.set(key, question);
      }
    }
    for (const q of references) {
      const key = this.questionKey(q), previous = known.get(key);
      if (!previous) addedKeys.push(key);
      else if (!QuestionSnapshot.same(previous, q) && !updatedKeys.includes(key)) updatedKeys.push(key);
      known.set(key, q);
    }
    const context = mode === 'chat' ? [...known.values()] : references;
    const target = mode === 'chat' ? [] : !prior && targetAll ? references : targets.map(current);
    for (const question of target) {
      if (['single_choice', 'multiple_choice'].includes(question.type) && !question.options?.length) {
        throw new Error(`第 ${question.index} 题未提取到选项，请确认答题区已加载后重试`);
      }
      if (question.type === 'fill_blank' && !(question.blankCount > 0)) {
        throw new Error(`第 ${question.index} 题未提取到填空答题区，请确认答题区已加载后重试`);
      }
    }
    const referenceKeys = prior?.referenceKeys || references.map(q => this.questionKey(q));
    return JSON.parse(JSON.stringify({ mode, input, context, target, referenceKeys, addedKeys, updatedKeys,
      focusKeys: referenceKeys.length ? referenceKeys : this.lastReferenceKeys,
      contextScope: 'selected', regenerate: Boolean(prior), protocolToken: AIAnswerEnvelope.token() }));
  },
  acceptRequest(request) {
    const known = new Map(this.contextQuestions.map(q => [this.questionKey(q), q]));
    for (const q of [...request.context, ...request.target]) known.set(this.questionKey(q), q);
    this.contextQuestions = [...known.values()];
    if (request.referenceKeys.length) this.lastReferenceKeys = request.referenceKeys;
    const stored = request.mode === 'chat' ? {
      mode: 'chat', input: request.input, contextKeys: request.context.map(q => this.questionKey(q)),
      referenceKeys: request.referenceKeys, focusKeys: request.focusKeys, addedKeys: request.addedKeys,
      updatedKeys: request.updatedKeys, configId: request.configId, localOnly: !request.input
    } : request;
    if (request.mode === 'chat') this.discussionMode = true;
    const text = request.input || (request.mode === 'chat' ? '加入题目资料，暂不解答' : '请解答所选题目并填入答案');
    this.history.push({ role: 'user', text, request: stored });
    this.addBubble('user', text, '', stored);
    this.el('input').value = '';
    this.resizeInput?.();
    if (request.mode === 'chat') {
      this.el('all').checked = false;
      this.selected.clear();
    }
    this.renderQuestions();
  },
  isDiscussion() {
    return this.discussionMode || this.history.some(item => item.role === 'user' &&
      (item.request?.mode === 'chat' || Boolean(item.request?.input?.trim())));
  },
  currentMode(input = this.el('input').value.trim()) { return this.isDiscussion() || input ? 'chat' : 'answer'; },
  clearContext() {
    if (this.pending) return;
    this.history = [];
    this.contextEndpoint = null;
    this.discussionMode = false;
    this.contextQuestions = []; this.lastReferenceKeys = []; this.lastUsage = null; this.contextError = null;
    this.el('preview-text').textContent = '';
    this.el('preview-panel').open = false;
    this.renderHistory();
    this.renderQuestions();
    this.task('上下文已清空，已保留题目引用。', 'success');
  },
  renderHistory() {
    const feed = this.el('feed'); feed.replaceChildren();
    this.history.forEach(item => {
      const bubble = this.addBubble(item.role, item.text, item.modelLabel, item.request);
      if (item.role === 'assistant' && (item.thought || item.thoughtStatus)) this.addThought(bubble,
        item.thought || this.thoughtNote(item.thoughtStatus), item);
    });
    if (!this.history.length) {
      /* Intentionally left blank for a clean minimalist canvas. */
    }
    this.updateActions();
  },
  reference(context, target = [], removable = false, scope) {
    const wrapper = document.createElement('div'); wrapper.className = 'reference';
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const indices = context.map(q => q.index).join('、');
    const all = scope ? scope === 'all' : this.el('all').checked;
    summary.textContent = `▤ ${all ? `全部题目 · ${context.length} 题` : `第 ${indices} 题 · ${context.length === 1 ? '单题' : `已选 ${context.length} 题`}`}`;
    const content = document.createElement('div'); content.className = 'reference-content';
    for (const q of context) {
      const line = document.createElement('p');
      line.textContent = `第 ${q.index} 题 · ${this.typeLabel(q.type)}\n${q.title}`;
      content.append(line);
    }
    if (target.length) {
      const hint = document.createElement('p');
      hint.textContent = `作答目标：第 ${target.map(q => q.index).join('、')} 题`;
      content.append(hint);
    }
    details.append(summary, content); wrapper.append(details);
    if (removable) {
      const remove = document.createElement('button'); remove.textContent = '×'; remove.setAttribute('aria-label', '移除题目引用');
      remove.onclick = () => { this.el('all').checked = false; this.selected.clear(); this.el('target').value = 'all'; this.renderQuestions(); };
      wrapper.append(remove);
    }
    return wrapper;
  },
  typeLabel(type) { return AIChatView.type(type); },
  thoughtNote(status) {
    return { encrypted: '接口仅返回了加密思考数据，无法展示文本。', hidden: '接口隐藏了本次思考内容。',
      failed: '请求失败，未能获取完整思考内容。', cancelled: '已停止，思考内容未接收完成。'
    }[status] || '接口未返回可展示的思考内容。';
  },
  addThought(bubble, text = '', metadata = {}) {
    const entry = document.createElement('details'); entry.className = 'thought-entry'; entry.open = false;
    const label = document.createElement('summary');
    label.title = '耗时从请求发出计至首次答案正文，包含连接和等待时间。';
    const state = document.createElement('span');
    const spinner = document.createElement('span'); spinner.className = 'thought-spinner'; spinner.hidden = true;
    spinner.setAttribute('aria-hidden', 'true');
    const elapsed = document.createElement('span'); elapsed.className = 'thought-elapsed';
    const duration = metadata.thoughtDurationMs;
    const hasDuration = Number.isFinite(duration) && duration >= 0;
    state.textContent = hasDuration ? '已思考' : '思考记录';
    elapsed.hidden = !hasDuration;
    if (hasDuration) elapsed.textContent = `${Math.floor(duration / 1000)} 秒`;
    label.append(state, ' ', spinner, ' ', elapsed);
    const body = document.createElement('pre'); body.textContent = text;
    entry.append(label, body); bubble.box.insertBefore(entry, bubble.body);
    let following = true, lastScrollTop = 0;
    const trackScroll = () => {
      if (!entry.open || body.scrollTop === lastScrollTop) return;
      if (body.scrollTop < lastScrollTop) following = false;
      else if (body.scrollHeight - body.clientHeight - body.scrollTop <= 2) following = true;
      lastScrollTop = body.scrollTop;
    };
    const scrollToLatest = () => {
      if (entry.open && following) body.scrollTop = body.scrollHeight;
      lastScrollTop = body.scrollTop;
    };
    body.addEventListener('scroll', trackScroll);
    entry.addEventListener('toggle', () => {
      if (!entry.open) return;
      following = true;
      scrollToLatest();
    });
    const setText = value => {
      // Capture manual movement even if its scroll event has not been dispatched yet.
      trackScroll();
      body.textContent = value;
      scrollToLatest();
    };
    return { body, entry, label, state, spinner, elapsed, setText };
  },
  addBubble(role, text, modelLabel = '', request) {
    this.el('feed').querySelector('.empty-state')?.remove();
    const box = document.createElement('article'); box.className = `message ${role}`;
    const name = document.createElement('b'); name.textContent = modelLabel || 'AI';
    const body = document.createElement('pre'); body.textContent = text || '';
    if (role === 'assistant') box.append(name);
    const references = request?.referenceKeys
      ? request.referenceKeys.map(key => this.contextQuestions.find(q => this.questionKey(q) === key)).filter(Boolean) : request?.context || [];
    if (role === 'user' && references.length) box.append(this.reference(references, request.mode !== 'chat' ? request.target : [], false, 'selected'));
    if (role === 'user' && (request?.addedKeys?.length || request?.updatedKeys?.length)) {
      const questions = [...this.contextQuestions, ...(request.context || []), ...(request.target || [])];
      const added = AIApi.questionIndices(request.addedKeys, questions).join('、');
      const updated = AIApi.questionIndices(request.updatedKeys, questions).join('、');
      const changes = document.createElement('p'); changes.className = 'reference-changes';
      changes.textContent = [
        added ? `加入第 ${added} 题资料` : '',
        updated ? `更新第 ${updated} 题资料` : ''
      ].filter(Boolean).join('；');
      if (changes.textContent) box.append(changes);
    }
    box.append(body); this.el('feed').append(box); box.scrollIntoView({ block: 'end' });
    return { box, body };
  },
  questionKey(question) { return question.questionKey || `${question.index}:${question.id}`; },
  batchRequests(request, batchSize) {
    return AIAnswerPlan.split(request, batchSize, question => this.questionKey(question));
  },
  batchLabel(request) {
    const questions = request.mode !== 'chat' ? request.target : request.context;
    return questions.length ? `第 ${questions[0].index}${questions.length > 1 ? `–${questions.at(-1).index}` : ''} 题` : '对话';
  },
  async retryRequest(work, maxRetries, job, label) {
    return AIAnswerRunner.retry(work, maxRetries, job.controller.signal,
      (error, attempt) => this.task(`${label}失败，准备第 ${attempt}/${maxRetries} 次重试：${error.message}`));
  },
  send(mode, prior) {
    return this.runTask(controller => this.sendPrepared(mode, prior, controller));
  },
  async sendPrepared(mode, prior, controller) {
    const input = prior?.input ?? this.el('input').value.trim();
    mode ??= this.currentMode(input);
    if (mode === 'answer' && this.isDiscussion()) return this.task('当前处于讨论模式，请先清空上下文再直接生成答案。', 'error');
    if (mode === 'chat' && !input && (prior || !this.chosen().length)) return;
    const request = await this.prepareRequest(mode, input, prior);
    controller.signal.throwIfAborted();
    if (mode !== 'chat' && !request.target.length) return this.task('请先选择作答目标', 'error');
    if (mode === 'chat' && !input) {
      this.acceptRequest(request);
      return this.task('题目资料已加入对话，可直接输入内容继续讨论。未调用模型。', 'success');
    }
    const config = await AIApi.loadConfig();
    const defaultEffort = config.reasoningEffort;
    if (this.quickEffort !== null) config.reasoningEffort = this.quickEffort;
    try { AIApi.validateConfig(config); } catch (error) { return this.task(error.message, 'error'); }
    const settings = await AIConfig.loadBatchSettings();
    controller.signal.throwIfAborted();
    if (this.currentConfig && AIConfig.contextIdentity(this.currentConfig) !== AIConfig.contextIdentity(config)) {
      throw new Error('模型设置已变化，请核对当前模型后重试');
    }
    if (this.contextEndpoint && this.contextEndpoint !== config.baseUrl) {
      throw new Error('接口地址已变化，请先清空上下文或切回原模型，避免发送之前的对话');
    }
    this.contextEndpoint = config.baseUrl;
    this.currentConfig = config;
    request.configId = config.id;
    const historyIndex = prior ? this.history.findLastIndex(item => item.role === 'user' && item.request === prior) : -1;
    const history = prior ? this.history.slice(0, historyIndex) : this.history.slice();
    const batches = this.batchRequests(request, settings.batchSize);
    const job = { controller, completed: 0, failures: [], failedQuestions: new Set(),
      unansweredQuestions: new Set(), offered: 0, written: 0, maxInputTokens: null,
      timeouts: settings, timeoutSeconds: settings.idleTimeoutSeconds, applyQueue: Promise.resolve(),
      autoApply: this.autoApply };
    this.lastUsage = null;
    this.pending = job;
    this.setBusy(true);
    try {
      if (!prior) this.acceptRequest(request);
      else {
        this.history = this.history.filter((item, index) => index <= historyIndex || item.request?.localOnly);
        AIAnswerCache.remove(this.snapshotId, AIAnswerPlan.questions(request));
        this.renderHistory();
      }
      this.task(`共 ${batches.length} 批，每批最多引用 ${settings.batchSize} 题，同时处理 ${Math.min(settings.concurrency, batches.length)} 批；首次响应 ${settings.firstByteTimeoutSeconds} 秒，流空闲 ${settings.idleTimeoutSeconds} 秒。`);
      let nextBatch = 0;
      const worker = async () => {
        while (nextBatch < batches.length && !job.controller.signal.aborted) {
          const batch = batches[nextBatch++];
          const label = this.batchLabel(batch);
          const modelLabel = this.modelLabel(config);
          const assistant = this.addBubble('assistant', '', batches.length > 1 ? `${modelLabel} · ${label}` : modelLabel);
          const thoughtView = this.addThought(assistant);
          try {
            let structuredOnly = false;
            // The same request generates the answer and its structure; validation runs locally.
            const done = await this.retryRequest(async () => {
              let reply;
              try {
                reply = await this.streamReply(config, { ...batch, structuredOnly }, history, job, assistant, thoughtView);
              } catch (error) {
                if (batch.mode === 'answer' && error.code === 'missing_answer_marker') structuredOnly = true;
                throw error;
              }
              job.controller.signal.throwIfAborted();
              const usage = AIConfig.normalizeUsage(reply.usage || {}, config.apiType);
              if (usage.inputTokens !== null && (job.maxInputTokens === null || usage.inputTokens > job.maxInputTokens)) {
                job.maxInputTokens = usage.inputTokens;
                this.lastUsage = { identity: AIConfig.contextIdentity(config), modelLabel, mode,
                  ...usage, measuredAt: Date.now() };
              }
              this.contextError = null;
              this.renderContextInfo();
              const entries = this.parseAnswerEntries(reply.envelope, batch);
              return { ...reply, entries };
            }, settings.maxRetries, job, `${label}生成`);
            this.history.push({ role: 'assistant', text: done.text, thought: done.thought, mode,
              thoughtBlocks: done.thoughtBlocks, thoughtStatus: done.thoughtStatus, usage: done.usage, protocolState: done.protocolState,
              thoughtDurationMs: done.thoughtDurationMs,
              modelLabel, reasoningEffort: config.reasoningEffort, questionKeys: batch.context.map(q => this.questionKey(q)),
              ...(mode === 'answer' ? { answerKeys: batch.target.map(q => this.questionKey(q)) } : {}) });
            if (done.entries?.length) {
              if (mode === 'chat') {
                this.cacheAnswers(done.entries, batch);
                job.offered += done.entries.length;
              } else {
                if (!job.autoApply) this.cacheAnswers(done.entries, batch);
                const offer = job.applyQueue.then(() => {
                  job.controller.signal.throwIfAborted();
                  return this.offerAnswers(done.entries, batch, job);
                });
                job.applyQueue = offer.catch(() => {});
                await offer;
              }
            }
            job.completed++;
            this.task(`已完成 ${job.completed}/${batches.length} 批${job.offered ? `，提供 ${job.offered} 道题答案，写入 ${job.written} 道题` : ''}。`);
          } catch (error) {
            if (job.controller.signal.aborted) break;
            if (error.contextLimit) {
              this.contextError = { identity: AIConfig.contextIdentity(config), mode };
              this.renderContextInfo();
            }
            job.failures.push(label);
            assistant.body.textContent += `\n\n${label}失败：${error.message}`;
          }
        }
      };
      await AIAnswerRunner.pool(Math.min(settings.concurrency, batches.length), worker, controller);
      this.task(`${job.controller.signal.aborted ? '已停止' : '处理结束'}：完成 ${job.completed}/${batches.length} 批` +
        `${job.offered ? `，提供 ${job.offered} 道题答案，写入 ${job.written} 道题` : ''}` +
        `${job.failures.length ? `；失败：${job.failures.join('、')}，可重新选择这些题目重试` : ''}` +
        `${job.unansweredQuestions.size ? `；第 ${[...job.unansweredQuestions].join('、')} 题在聊天中未确定答案，未填写` : ''}` +
        `${job.saved ? `，其中 ${job.saved} 题已填写并暂存` : ''}` +
        `${job.applyError ? `；已暂停后续填写：${job.applyError.message}` : ''}` +
        this.writeFailures(job),
        job.failures.length || job.failedQuestions.size ? 'error' : 'info');
    } catch (error) { this.task(error.message, 'error'); }
    finally {
      if (this.singleUseEffort) {
        this.quickEffort = null;
        this.singleUseEffort = false;
        this.el('effort').value = defaultEffort;
        this.syncModelUI();
      }
    }
  },
  streamReply(config, request, history, job, assistant, thoughtView) {
    const signal = job.controller.signal;
    signal.throwIfAborted();
    assistant.body.textContent = '';
    thoughtView.state.textContent = '思考中';
    thoughtView.spinner.hidden = false;
    thoughtView.elapsed.hidden = false;
    thoughtView.elapsed.textContent = '0 秒';
    thoughtView.setText(config.reasoningEffort === 'none'
      ? '当前选择不思考；若模型仍返回可展示内容，会实时显示在这里。' : '正在等待模型返回思考内容…');
    return new Promise((resolve, reject) => {
      const startedAt = performance.now();
      let port, finished = false, keepAliveTimer, thoughtTimer, thoughtDurationMs;
      let rawText = '', text = '', envelope, thought = '', thoughtStatus = 'not_returned', usage, protocolState;
      let thoughtBlocks = [], markerFound = false;
      const updateElapsed = () => {
        thoughtView.elapsed.textContent = `${Math.floor((thoughtDurationMs ?? performance.now() - startedAt) / 1000)} 秒`;
      };
      const stopThinking = error => {
        thoughtDurationMs ??= performance.now() - startedAt;
        clearInterval(thoughtTimer);
        thoughtView.spinner.hidden = true;
        thoughtView.state.textContent = error ? error.name === 'AbortError' ? '已停止 ·' : '请求失败 ·' : '已思考';
        updateElapsed();
      };
      const complete = error => {
        if (finished) return;
        finished = true;
        clearInterval(keepAliveTimer);
        signal.removeEventListener('abort', cancel);
        stopThinking(error);
        if (error) thoughtStatus = error.name === 'AbortError' ? 'cancelled' : 'failed';
        thoughtView.setText(thought ? thought + (error ? `\n\n${this.thoughtNote(thoughtStatus)}` : '') : this.thoughtNote(thoughtStatus));
        assistant.body.textContent = text;
        port?.disconnect();
        if (error) reject(error); else resolve({ text, envelope, thought, thoughtBlocks, thoughtStatus, usage, protocolState, thoughtDurationMs });
      };
      const cancel = () => {
        try { port.postMessage({ type: 'cancel' }); }
        catch (error) { /* The port may already be disconnected. */ }
        complete(signal.reason);
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        port = chrome.runtime.connect({ name: 'AI_CHAT_STREAM' });
        port.onMessage.addListener(message => {
          if (finished) return;
          if (message.type === 'delta') {
            if (message.delta?.trim() && thoughtDurationMs === undefined) stopThinking();
            const start = text.length;
            rawText += message.delta;
            if (!markerFound) {
              const chunk = rawText.slice(start);
              const visible = AIAnswerEnvelope.visible(chunk, request.protocolToken);
              markerFound = chunk.includes(AIAnswerEnvelope.markers(request.protocolToken).open);
              text += visible;
            }
            assistant.body.textContent = text;
            assistant.box.scrollIntoView({ block: 'end' });
          }
          if (message.type === 'thought') {
            if (message.blocks) thoughtBlocks = message.blocks;
            else {
              const id = message.blockId || 'legacy';
              let block = thoughtBlocks.find(item => item.id === id);
              if (!block) { block = { id, kind: message.kind || 'content', text: '' }; thoughtBlocks.push(block); }
              block.text += message.delta;
            }
            thought = thoughtBlocks.map(item => item.text).join('\n\n');
            thoughtStatus = 'visible';
            thoughtView.setText(thought);
          }
          if (message.type === 'done') {
            if (typeof message.text === 'string') rawText = message.text;
            if (message.thoughtBlocks) { thoughtBlocks = message.thoughtBlocks; thought = thoughtBlocks.map(item => item.text).join('\n\n'); }
            thoughtStatus = message.thoughtStatus || thoughtStatus;
            usage = message.usage; protocolState = message.protocolState;
            try {
              const parsed = AIAnswerEnvelope.parse(rawText, request.protocolToken);
              text = parsed.visible || (request.mode === 'answer' ? '结构化答案已生成。' : '');
              envelope = parsed.data;
              complete();
            } catch (error) { complete(error); }
          }
          if (message.type === 'error') complete(Object.assign(new Error(message.message), { retryable: message.retryable === true, contextLimit: message.contextLimit === true }));
          if (message.type === 'cancelled') complete(new DOMException('已停止生成', 'AbortError'));
        });
        port.onDisconnect.addListener(() => {
          if (!finished) complete(Object.assign(new Error(chrome.runtime.lastError?.message || '流式连接中断'), { retryable: true }));
        });
        thoughtTimer = setInterval(updateElapsed, 1000);
        keepAliveTimer = setInterval(() => {
          try { port.postMessage({ type: 'ping' }); }
          catch (error) { complete(Object.assign(error, { retryable: true })); }
        }, 20000);
        port.postMessage({ type: 'start', messages: this.messages(config, request, history),
          reasoningEffort: config.reasoningEffort, profileId: config.id, config, timeouts: job.timeouts });
      } catch (error) { complete(error); }
    });
  },
  historyMessages(request, history, config) {
    const keys = new Set(request.context.map(q => this.questionKey(q)));
    const recent = [];
    let includeReply = false, includeLegacyReply = false, previousRequest;
    for (const item of history) {
      if (item.role === 'user' && item.request) {
        previousRequest = item.request;
        const scope = item.request.contextKeys || (item.request.context || []).map(q => this.questionKey(q));
        includeReply = !scope.length || scope.some(key => keys.has(key));
        includeLegacyReply = scope.every(key => keys.has(key));
        if (includeReply && (item.request.mode === 'chat' || item.request.input?.trim())) {
          const select = values => (values || []).filter(key => keys.has(key));
          recent.push({ role: 'user', content: this.requestText({ ...item.request, mode: 'chat', context: [],
            referenceKeys: select(item.request.referenceKeys || scope), focusKeys: select(item.request.focusKeys),
            addedKeys: select(item.request.addedKeys), updatedKeys: select(item.request.updatedKeys) }, request.context) });
        }
      } else if (item.role === 'assistant') {
        const mode = item.mode || previousRequest?.mode;
        if (mode === 'answer') continue;
        const relevant = item.questionKeys
          ? !item.questionKeys.length || (mode === 'answer' ? item.questionKeys.every(key => keys.has(key)) : item.questionKeys.some(key => keys.has(key)))
          : includeReply && includeLegacyReply;
        if (!relevant) continue;
        const scope = '';
        const state = config && item.protocolState?.identity === AIConfig.protocolIdentity(config) ? item.protocolState : undefined;
        recent.push({ role: 'assistant', content: scope + item.text, ...(state ? { protocolState: state } : {}) });
      }
    }
    return recent;
  },
  messages(config, request, history = this.history) {
    return AIChatPrompt.messages(config, request, this.historyMessages(request, history, config));
  },
  requestText(request, questions) { return AIApi.requestText(request, questions); },
  async regenerate() {
    if (this.pending) return;
    const prior = [...this.history].reverse().find(item => item.role === 'user' && item.request && !item.request.localOnly)?.request;
    if (!prior) return this.task('没有可重新生成的请求', 'error');
    await this.send(prior.mode, prior);
  },
  parseAnswerEntries(envelope, request) {
    const questions = request.mode === 'answer' ? request.target : request.context;
    return AIAnswerValidate.entries(envelope, questions, { complete: request.mode === 'answer' });
  },
  cacheAnswers(entries, request) {
    const questions = request.mode === 'answer' ? request.target : request.context;
    entries.forEach(({ index, answer }) => AIAnswerCache.put(this.snapshotId, questions[index], answer));
    this.updateActions();
  },
  applyCached() {
    return this.runTask(async controller => {
      const selected = this.chosen();
      if (!selected.length) throw new Error('请先勾选需要填写的题目');
      await this.scanQuestions();
      const target = this.targets(this.chosen());
      const entries = AIAnswerCache.get(this.snapshotId, target);
      if (!entries.length) throw new Error('勾选的题目没有可填写的已校验答案。');
      const job = { controller, failedQuestions: new Set(), offered: 0, written: 0,
        timeoutSeconds: (await AIConfig.loadBatchSettings()).idleTimeoutSeconds };
      controller.signal.throwIfAborted();
      await this.offerAnswers(entries, { mode: 'answer', target, context: target }, job);
      if (job.applyError) return this.task(job.applyError.message, 'error');
      this.task(`已从本地答案缓存写入 ${job.written} 道题。` + this.writeFailures(job), job.failedQuestions.size ? 'error' : 'success');
    });
  },
  writeFailures(job) {
    const failed = [...job.failedQuestions].filter(index => !job.incomplete?.has(index));
    const details = Array.from(job.incomplete || [], ([index, message]) => `第 ${index} 题：${message}`);
    if (failed.length && !job.applyError) details.push(`第 ${failed.join('、')} 题写入失败，请刷新题目后重试`);
    return details.length ? ' ' + details.join('。') : '';
  },
  async offerAnswers(entries, request, job) {
    for (const { index, answer } of entries) {
      job.controller.signal.throwIfAborted();
      const snap = request.target[index];
      const q = this.questions.find(q => q.questionKey === snap.questionKey);
      if (!q || q.id !== snap.id || !QuestionSnapshot.same(q, snap)) {
        job.failedQuestions.add(snap.index);
        this.task(`题目 ${snap.index} 或答题区已变化，拒绝写入`, 'error'); continue;
      }
      const card = document.createElement('div'); card.className = 'candidate';
      const code = document.createElement('pre'); code.textContent = JSON.stringify(answer, null, 2);
      const apply = document.createElement('button'); apply.textContent = `写入题目 ${q.index}`;
      const revision = this.snapshotId;
      const write = async () => {
        apply.disabled = true;
        try {
          job.controller.signal.throwIfAborted();
          if (this.snapshotId !== revision || !this.questions.includes(q)) throw new Error('请根据最新题目重新生成答案');
          const options = { signal: job.controller.signal, timeoutSeconds: job.timeoutSeconds };
          const remoteResult = q.remote ? await this.applyRemote(q, snap, answer, options) : null;
          const applied = q.remote ? remoteResult : await AIAnswerCore.applyAnswerToQuestion(q, answer, options);
          job.controller.signal.throwIfAborted();
          if (applied?.status === 'partial' || applied?.status === 'incomplete') {
            apply.textContent = applied.message;
            job.failedQuestions.add(q.index);
            job.incomplete ??= new Map();
            job.incomplete.set(q.index, applied.message);
            this.task('题目 ' + q.index + '：' + applied.message, 'info');
            return;
          }
          if (!applied?.ok) throw new Error(applied?.message || applied?.status || '未找到可写入的编辑器或答案控件');
          if (q.remote) {
            if (remoteResult.question) Object.assign(q, remoteResult.question);
            q.editorState = remoteResult.editorState;
          } else {
            const updated = AIAnswerCore.parseQuestionContainer(q.container, q.docRef, q.sectionHeader);
            if (updated) Object.assign(q, updated);
            q.editorState = this.editorState(q);
          }
          apply.textContent = q.exam ? '已填写并暂存' : '已写入';
          if (q.exam) job.saved = (job.saved || 0) + 1;
          AIAnswerCache.remove(this.snapshotId, [q]);
          job.failedQuestions.delete(q.index);
          job.written++;
          this.task(`已写入 ${job.written} 道题${job.saved ? `，其中 ${job.saved} 题已填写并暂存` : ''}`, 'success');
        }
        catch (error) {
          job.failedQuestions.add(q.index);
          if (error.examSaveError) {
            apply.textContent = '暂存未确认';
            job.applyError = error;
            job.controller.abort();
          } else apply.disabled = false;
          this.task(`题目 ${q.index} 写入失败：${error.message}`, 'error');
        }
      };
      apply.onclick = event => {
        if (!event.isTrusted || !this.chosen().includes(q)) return this.task('请先勾选这道题', 'error');
        return this.runTask(controller => { job.controller = controller; return write(); });
      };
      card.append(code, apply); this.el('feed').append(card);
      job.offered++;
      if (job.autoApply !== false) await write();
    }
  },
  task(message, type = 'info') {
    if (!this.root) return;
    const status = this.el('status'); status.hidden = false; status.className = type; status.textContent = message;
  },
  loadContextInfo(config) {
    if (config && this.currentConfig && AIConfig.contextIdentity(config) === AIConfig.contextIdentity(this.currentConfig) &&
        config.apiKey === this.currentConfig.apiKey && (this.infoPort || this.contextInfo?.expiresAt > Date.now())) {
      this.currentConfig = config; this.renderContextInfo(); return;
    }
    const revision = ++this.infoRevision;
    this.infoPort?.disconnect(); this.infoPort = null;
    this.currentConfig = config; this.contextInfo = null;
    this.renderContextInfo();
    if (!config?.baseUrl || !config.apiKey || !config.model) return;
    try {
      const port = chrome.runtime.connect({ name: 'AI_MODEL_INFO' });
      this.infoPort = port;
      port.onMessage.addListener(message => {
        if (revision !== this.infoRevision || !['done', 'error'].includes(message.type)) return;
        this.contextInfo = { identity: AIConfig.contextIdentity(config), expiresAt: Date.now() + 60 * 60 * 1000, maxInputTokens:
          Number.isSafeInteger(message.maxInputTokens) && message.maxInputTokens > 0 ? message.maxInputTokens : null };
        this.infoPort = null; port.disconnect(); this.renderContextInfo();
      });
      port.onDisconnect.addListener(() => { if (this.infoPort === port) this.infoPort = null; });
      port.postMessage({ type: 'start', config });
    } catch (_) { /* Specifications are optional and never block a model request. */ }
  },
  formatTokenCount(value) {
    if (!Number.isSafeInteger(value) || value < 0) return '—';
    return value < 1000 ? String(value) : `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  },
  renderContextInfo() {
    if (!this.el('usage-summary')) return;
    const identity = this.currentConfig && AIConfig.contextIdentity(this.currentConfig);
    const usage = this.lastUsage?.identity === identity ? this.lastUsage : null;
    const limit = this.contextInfo?.identity === identity ? this.contextInfo.maxInputTokens : null;
    const input = usage?.inputTokens ?? null;
    const ratio = input !== null && limit ? input / limit : null;
    const error = this.contextError?.identity === identity ? this.contextError : null;
    const pct = ratio !== null ? Math.min(100, Math.max(0, Math.round(ratio * 100))) : null;
    const text = input !== null && limit
      ? `上下文：${this.formatTokenCount(input)} / ${this.formatTokenCount(limit)} (${pct}%)`
      : `上下文：${this.formatTokenCount(input)}`;
    this.el('usage-summary').textContent = text;
    const ring = this.el('context-ring');
    const fill = this.el('context-ring-fill');
    if (ring && fill) {
      const circumference = 2 * Math.PI * 7.5;
      const progress = error ? 1 : ratio !== null ? Math.min(1, Math.max(0.06, ratio)) : input ? 0.25 : 0;
      fill.setAttribute('stroke-dashoffset', (circumference * (1 - progress)).toFixed(2));
      ring.dataset.level = error || (ratio !== null && ratio >= 0.9) ? 'danger' : ratio !== null && ratio >= 0.7 ? 'warn' : 'normal';
      ring.setAttribute('aria-label', text);
    }
    const warning = this.el('context-warning');
    warning.hidden = !error && !(ratio >= 0.8);
    warning.textContent = error
      ? '接口报告上下文超限。请缩小题目范围或减小每批题目数后重试。'
      : ratio >= 0.8 ? '上下文接近上限，建议先填入已确定答案，再清空上下文，继续讨论剩余题目。' : '';
  },
  updateActions() {
    const busy = Boolean(this.pending);
    const input = this.el('input').value.trim();
    const selected = this.chosen();
    const hasTarget = this.targets(this.isDiscussion() ? this.contextQuestions : selected).length > 0;
    const chatting = this.currentMode(input) === 'chat';
    this.el('send').textContent = chatting ? '发送' : '生成答案';
    this.el('send').classList.toggle('is-chat', chatting);
    this.el('send').disabled = busy || (chatting ? !input && !selected.length : !hasTarget);
    this.el('input').placeholder = this.isDiscussion()
      ? '输入内容继续讨论；也可勾选新题后发送资料。确定答案后点击“填入答案”。'
      : this.autoApply ? '留空可直接生成并填写答案；发送内容后进入讨论模式…'
      : '留空可生成答案；确认后点击“填入答案”…';
    this.el('fill').disabled = busy || !AIAnswerCache.get(this.snapshotId, this.targets(selected)).length;
    this.el('regenerate').disabled = busy || !this.history.some(item => item.role === 'user' && item.request && !item.request.localOnly);
    this.el('clear-context').disabled = busy || (!this.history.length && !this.contextQuestions.length && !this.isDiscussion());
    this.renderContextInfo();
  },
  setBusy(value) {
    if (value) this.closePopovers?.();
    this.updateActions();
    for (const id of ['refresh', 'input', 'model-select', 'effort', 'target', 'target-trigger', 'all', 'preview', 'model-trigger', 'picker-toggle']) {
      const node = this.el(id);
      if (node) node.disabled = value;
    }
    this.el('questions').inert = value;
    this.el('references').inert = value;
    this.el('auto-apply').disabled = value;
    this.el('send').hidden = value;
    this.el('stop').hidden = !value;
  },
  async applyRemote(q, snap, answer, { signal, timeoutSeconds } = {}) {
    timeoutSeconds ??= (await AIConfig.loadBatchSettings()).timeoutSeconds;
    signal?.throwIfAborted();
    return QuestionFrame.apply(q.remote, { ...snap, editorState: q.editorState }, answer,
      { signal, timeoutSeconds });
  }
};

FK.ai.chat.main = AIChat;
