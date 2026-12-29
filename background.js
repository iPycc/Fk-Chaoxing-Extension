importScripts('modules/app/ns.js');
importScripts('modules/ai/config/profile.js');
importScripts('modules/ai/config/batch.js');
importScripts('modules/ai/net/protocol.js');
importScripts('modules/ai/net/image.js');
importScripts('modules/ai/net/model.js');
importScripts('modules/ai/net/stream.js');
importScripts('modules/ai/net/timeout.js');
importScripts('modules/ai/fill/exam.js');

// Background Service Worker - 处理 API 请求和后台任务

const BACKGROUND_PREFIX = '[Fk-Chaoxing] [Background]';

// 简单的日志封装
const log = {
  info: (msg) => console.log(`${BACKGROUND_PREFIX} ${msg}`),
  error: (msg) => console.error(`${BACKGROUND_PREFIX} ${msg}`)
};

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'update') return;
  try {
    const storage = chrome.storage.local;
    const keys = storage.getKeys ? await storage.getKeys() : Object.keys(await storage.get(null));
    const sessions = keys.filter(key => /^aiChat:https?:\/\//.test(key));
    if (sessions.length) await storage.remove(sessions);
  } catch (error) {
    log.error('清理旧版 AI 对话记录失败', error);
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !request) return;
  if (request.action === 'saveExam' || request.action === 'cancelExamSave') {
    if (!sender.tab?.id || !sender.documentId) return;
    const target = { tabId: sender.tab.id, documentIds: [sender.documentId] };
    const call = request.action === 'saveExam'
      ? { func: saveExamInPage, args: [request.request] }
      : { func: name => window.dispatchEvent(new Event(name)), args: [request.cancelEvent] };
    chrome.scripting.executeScript({ target, world: 'MAIN', ...call })
      .then(results => sendResponse(results[0]?.result), error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (['scanQuestionFrames', 'writeQuestion', 'cancelQuestionWrite', 'frameLog'].includes(request.action)) {
    if (!sender.tab?.id) return;
    const tabId = sender.tab.id;
    if (request.action === 'frameLog') {
      if (!sender.frameId) return;
      chrome.tabs.sendMessage(tabId, request, { frameId: 0 }).then(sendResponse, () => sendResponse({ success: false }));
      return true;
    }
    if (sender.frameId !== 0) return;
    const operation = request.action === 'scanQuestionFrames'
      ? chrome.scripting.executeScript({ target: { tabId, allFrames: true },
          func: () => globalThis.FK?.question.scan.frame?.exportFrame() ?? null })
          .then(frames => ({ frames: frames.filter(frame => frame.result?.path) }))
      : chrome.tabs.sendMessage(tabId, request, { documentId: request.remote.documentId });
    operation.then(sendResponse, error => sendResponse({ error: error.message }));
    return true;
  }
  if (request.type === 'CHECK_HOST_PERMISSION') {
    chrome.permissions.contains({ origins: [request.origin] })
      .then(granted => sendResponse({ granted }), () => sendResponse({ granted: false }));
    return true;
  }
  if (request.type === 'OPEN_AUTH_PAGE') {
    const url = chrome.runtime.getURL(`settings.html?authorize=${encodeURIComponent(request.origin || '')}`);
    chrome.tabs.create({ url }).then(() => sendResponse({ ok: true }), error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (request.type === 'AI_TEST_CONNECTION') {
    callAIAPI(request.data, false)
      .then(result => sendResponse({ success: true, data: result.text, details: result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  if (request.type === 'AI_API_REQUEST') {
    log.info('Received AI API request');
    const isExtensionPage = !sender.tab || Boolean(sender.url?.startsWith(chrome.runtime.getURL('')));
    callAIAPI(request.data, !isExtensionPage)
      .then(result => {
        log.info('AI API request successful');
        sendResponse({ success: true, data: result.text, details: result });
      })
      .catch(error => {
        log.error(`AI API request failed: ${error.message}`);
        sendResponse({ success: false, error: error.message, retryable: error.retryable === true, contextLimit: error.contextLimit === true });
      });
    return true; // 保持消息通道开放
  } else if (request.action === 'updateBadge') {
    // Only the top frame owns the tab badge. Child-frame partial counts must
    // never overwrite the stable page snapshot.
    if (!sender.tab?.id || sender.frameId !== 0) return;
    const tabId = sender.tab.id;
    Promise.all([
      chrome.action.setBadgeText({ tabId, text: Number.isInteger(request.count) && request.count > 0 ? String(request.count) : '' }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#f53f3f' })
    ]).then(() => sendResponse({ success: true }), () => sendResponse({ success: false }));
    return true;
  }
});

chrome.runtime.onConnect.addListener(port => {
  if (port.sender?.id !== chrome.runtime.id) return;
  if (['AI_MODEL_QUERY', 'AI_MODEL_INFO'].includes(port.name)) {
    let controller, finished = false;
    const complete = message => {
      if (finished) return;
      finished = true;
      try { port.postMessage(message); } catch (_) { /* The editor may have closed. */ }
    };
    port.onMessage.addListener(message => {
      if (message?.type === 'cancel') {
        controller?.abort();
        complete({ type: 'cancelled' });
      }
      if (message?.type !== 'start' || controller || finished) return;
      controller = new AbortController();
      const query = port.name === 'AI_MODEL_QUERY' ? queryModelList(message.config, controller)
        : queryModelInfo(message.config, controller);
      query.then(result => complete({ type: 'done', ...(port.name === 'AI_MODEL_QUERY' ? { models: result } : result) }))
        .catch(error => complete({ type: 'error', message: error.message }));
    });
    port.onDisconnect.addListener(() => { finished = true; controller?.abort(); });
    return;
  }
  if (!['AI_DIALOGUE_STREAM', 'AI_CHAT_STREAM'].includes(port.name)) return;
  let started = false;
  let finished = false;
  let controller;

  const complete = (message) => {
    if (finished) return;
    finished = true;
    try { port.postMessage(message); } catch (err) { /* The page may have closed. */ }
  };

  port.onMessage.addListener(message => {
    if (message?.type === 'ping') return;
    if (message?.type === 'cancel') {
      controller?.abort();
      complete({ type: 'cancelled' });
      return;
    }
    if (message?.type !== 'start' || started || finished) return;
    started = true;
    controller = new AbortController();
    streamDialogueReply(message.messages, message.reasoningEffort, controller, delta => {
      if (!finished) port.postMessage({ type: 'delta', delta });
    }, port.name === 'AI_CHAT_STREAM' ? (delta, metadata) => {
      if (!finished) port.postMessage({ type: 'thought', delta, ...metadata });
    } : undefined, port.name === 'AI_CHAT_STREAM' ? message.profileId : undefined,
      message.timeouts || { timeoutSeconds: message.timeoutSeconds }, message.config)
      .then(result => complete({ type: 'done', ...result }))
      .catch(error => {
        if (!finished) complete({ type: 'error', message: error.message, retryable: error.retryable === true, contextLimit: error.contextLimit === true });
      });
  });

  port.onDisconnect.addListener(() => {
    finished = true;
    controller?.abort();
  });
});

async function selectedProfile(expected, profileId) {
  const data = await chrome.storage.local.get(['aiProfiles', 'activeAiProfileId', 'aiConfig']);
  const active = AIConfig.selected(data);
  if (!active) throw new Error('请先在插件弹窗配置 AI 模型');
  const current = active;
  if ((profileId && current.id !== profileId) || (expected &&
      (AIConfig.contextIdentity(current) !== AIConfig.contextIdentity(AIConfig.normalize(expected)) ||
        current.apiKey !== expected.apiKey))) throw new Error('模型配置已变化，请重新选择模型');
  return current;
}

function safeError(error, config) {
  let message = String(error?.message || '模型请求失败');
  if (config.apiKey) message = message.replaceAll(config.apiKey, '[已隐藏]');
  return Object.assign(new Error(message.slice(0, 500)), {
    name: error?.name || 'Error', retryable: error?.retryable === true, contextLimit: error?.contextLimit === true
  });
}

async function streamDialogueReply(messages, reasoningEffort, controller, onDelta, onThought, profileId, timeoutSettings, requestConfig) {
  if (!Array.isArray(messages) || !messages.length ||
      messages.some(item => !['system', 'user', 'assistant'].includes(item?.role) || !validMessageContent(item))) {
    throw new Error('对话内容无效');
  }
  if (!AIConfig.efforts.includes(reasoningEffort)) throw new Error('不支持的思考等级');

  const active = await selectedProfile(requestConfig, profileId);
  const config = normalizeApiConfig({ ...active, reasoningEffort });
  if (!config.baseUrl || !config.apiKey || !config.model) throw new Error('当前 AI 模型配置不完整');
  const apiUrl = new URL(buildApiUrl(config, true));
  await AIProtocol.authorized(apiUrl, config);

  const settings = AIBatchConfig.normalize({ ...(await AIConfig.loadBatchSettings()), ...(timeoutSettings || {}) });
  controller.signal.throwIfAborted();
  const timeout = AIRequestTimeout.start(controller, settings);
  let preparedMessages;
  try {
    const maxOutputTokens = await AIModelQuery.prepare(config, controller.signal);
    preparedMessages = await AIImages.prepareMessages(config, messages, controller.signal);
    controller.signal.throwIfAborted();
    const response = await AIProtocol.request(apiUrl, config, {
      method: 'POST',
      body: JSON.stringify(buildRequestBody(config, preparedMessages, true, maxOutputTokens)),
      signal: controller.signal
    });
    if (!response.ok) {
      throw await apiResponseError(response);
    }
    timeout.activity();
    const result = response.headers?.get('content-type')?.includes('application/json')
      ? AIStream.parseResponse(await readJsonResponse(response), config.apiType, onDelta, onThought)
      : await AIStream.consumeResult(response.body, config.apiType, onDelta, onThought, () => timeout.activity());
    return responseDetails(config, result);
  } catch (err) {
    if (timeout.kind) throw timeout.error();
    if (err instanceof TypeError) err.retryable = true;
    throw safeError(err, config);
  } finally {
    preparedMessages = null;
    timeout.stop();
  }
}

function normalizeApiConfig(config = {}) {
  return AIConfig.normalize(config);
}

function buildApiUrl(config, stream = false) {
  return AIProtocol.url(config, stream);
}

async function callOpenAICompatibleAPI(data) {
  return (await callAIAPI(data)).text;
}

async function callAIAPI(data, fromPage = false) {
  const config = fromPage ? await selectedProfile(data.config) : normalizeApiConfig(data.config || data);
  const apiUrl = buildApiUrl(config);
  await AIProtocol.authorized(apiUrl, config);

  if (!config.baseUrl) {
    throw new Error('请先配置 AI API 地址');
  }
  if (!config.apiKey) {
    throw new Error('请先配置 AI API 密钥');
  }
  if (!config.model) {
    throw new Error('请先配置模型 ID');
  }

  const settings = AIBatchConfig.normalize({ ...(await AIConfig.loadBatchSettings()),
    ...(data.timeouts || {}), ...(data.timeoutSeconds === undefined ? {} : { timeoutSeconds: data.timeoutSeconds }) });
  const controller = new AbortController();
  const timeout = AIRequestTimeout.start(controller, settings);
  let response;
  let preparedMessages;
  try {
    const maxOutputTokens = await AIModelQuery.prepare(config, controller.signal);
    preparedMessages = await AIImages.prepareMessages(config, data.messages, controller.signal);
    controller.signal.throwIfAborted();
    response = await AIProtocol.request(apiUrl, config, {
      method: 'POST',
      body: JSON.stringify(buildRequestBody(config, preparedMessages, false, maxOutputTokens)),
      signal: controller.signal
    });

    if (!response.ok) {
      throw await apiResponseError(response);
    }
    timeout.activity();
    return responseDetails(config, AIStream.parseResponse(await readJsonResponse(response), config.apiType));
  } catch (err) {
    if (timeout.kind) throw timeout.error();
    if (err instanceof TypeError) err.retryable = true;
    throw safeError(err, config);
  } finally {
    preparedMessages = null;
    timeout.stop();
  }
}

async function apiResponseError(response) {
  const text = new TextDecoder().decode(await AIProtocol.bytes(response, 16384, true));
  let payload;
  try { payload = JSON.parse(text); } catch (_) { /* Plain-text relay errors are also supported. */ }
  const error = AIConfig.apiError(payload?.error || text, response.status);
  error.message = `AI API 请求失败（${response.status}）：${error.message.slice(0, 500)}`;
  return error;
}

async function readJsonResponse(response) {
  try { return JSON.parse(new TextDecoder().decode(await AIProtocol.bytes(response, 16 * 1024 * 1024))); }
  catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw retryableError('API 返回内容不是合法 JSON');
  }
}

function responseDetails(config, result) {
  const { protocolData, ...details } = result;
  return { ...details, protocolState: AIProtocol.state(config, result) };
}

function retryableError(message) {
  const error = new Error(message);
  error.retryable = true;
  return error;
}

function validMessageContent(message) {
  if (typeof message.content === 'string') return true;
  return message.role === 'user' && Array.isArray(message.content) && message.content.length > 0 && message.content.every(part =>
    (part?.type === 'text' && typeof part.text === 'string') ||
    (part?.type === 'image_url' && typeof part.image_url?.url === 'string' &&
      (/^https?:\/\//i.test(part.image_url.url) || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(part.image_url.url))));
}

function buildRequestBody(config, messages, stream = false, maxOutputTokens) {
  return AIProtocol.body(config, messages, stream, maxOutputTokens);
}

async function queryModelList(requestConfig, controller, infoOnly = false) {
  const config = normalizeApiConfig(requestConfig);
  if (!config.baseUrl || !config.apiKey) throw new Error('请填写 API 地址和密钥');
  const settings = await AIConfig.loadBatchSettings();
  controller.signal.throwIfAborted();
  const timeout = AIRequestTimeout.start(controller, settings);
  try { return await (infoOnly ? AIModelQuery.inputInfo(config, controller.signal) : AIModelQuery.list(config, controller.signal)); }
  catch (error) {
    if (timeout.kind) throw timeout.error();
    throw error;
  } finally { timeout.stop(); }
}

async function queryModelInfo(requestConfig, controller) {
  if (!requestConfig?.model) return { maxInputTokens: null };
  return queryModelList(await selectedProfile(requestConfig), controller, true);
}

function extractResponseText(result, apiType) {
  return AIStream.parseResponse(result, apiType).text;
}
