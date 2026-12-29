import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export async function testNet(root) {
  const profile = { id: 'a', baseUrl: 'https://model.test/v1', apiKey: 'fake-secret-12345', model: 'demo' };
  const storage = { aiProfiles: [profile], activeAiProfileId: 'a' };
  const messages = [{ role: 'user', content: '你好' }];
  const event = { addListener() {} };
  let allowed = true;
  const calls = [];
  let response;
  const context = vm.createContext({
    URL, TextDecoder, AbortController, setTimeout, clearTimeout, btoa,
    chrome: {
      runtime: { getManifest: () => ({ version: '1' }), onInstalled: event, onMessage: event, onConnect: event },
      storage: { local: { get: async () => structuredClone(storage) } },
      permissions: { contains: async () => allowed }
    },
    async fetch(url, options) {
      calls.push({ url, options });
      return response;
    },
    importScripts(...files) {
      for (const filename of files) {
        vm.runInContext(fs.readFileSync(path.join(root, filename), 'utf8'), context, { filename });
      }
    }
  });
  context.importScripts('background.js', 'modules/ai/net/client.js');
  const { AIApi, AIImages, AIStream, callAIAPI, streamDialogueReply } = vm.runInContext(
    '({ AIApi, AIImages, AIStream, callAIAPI, streamDialogueReply })', context);
  const { AIConfig, AIBatchConfig, AIProtocol } = vm.runInContext('({ AIConfig, AIBatchConfig, AIProtocol })', context);
  for (const invalid of [null, [], { apiKey: 2 }, { baseUrl: [] }, { temperature: [] },
    { temperature: false }, { claudeFallbackMaxTokens: [] }, { model: {} }]) {
    assert.throws(() => AIConfig.normalize(invalid));
  }
  for (const value of [[], false, null, 0, 1.5]) assert.throws(() => AIBatchConfig.normalize({ batchSize: value }));
  const bad = [null, { id: 'b', temperature: false }, { ...profile, id: 'c' }, { ...profile, id: 'c' }];
  const { valid, invalid } = AIConfig.storedProfiles([profile, ...bad]);
  assert.equal(valid.length, 1);
  assert.equal(invalid.length, bad.length);
  assert.throws(() => AIConfig.selected({ aiProfiles: bad, activeAiProfileId: 'c', aiConfig: profile }), /失效/);
  await assert.rejects(callAIAPI({ config: { ...profile, baseUrl: 'https://other.test' }, messages }, true), /变化/);
  await assert.rejects(callAIAPI({ config: { ...profile, apiKey: 'replaced' }, messages }, true), /变化/);
  const stream = () => streamDialogueReply(messages, '', new AbortController(), () => {}, () => {});
  const request = config => callAIAPI({ config, messages });

  assert.equal((await AIApi.loadConfig()).model, profile.model);
  storage.activeAiProfileId = 'deleted';
  await assert.rejects(AIApi.loadConfig(), /删除|失效|不存在/);
  await assert.rejects(stream(), /删除|失效|不存在/);
  storage.activeAiProfileId = profile.id;
  storage.aiProfiles = [{ id: profile.id, model: profile.model, apiKey: profile.apiKey }];
  const incomplete = await AIApi.loadConfig();
  assert.throws(() => AIApi.validateConfig(incomplete), /地址/);
  await assert.rejects(stream(), /地址|不完整/);
  storage.aiProfiles = [profile];
  allowed = false;
  await assert.rejects(request(profile), /授权|权限/);
  await assert.rejects(stream(), /授权|权限/);
  await assert.rejects(AIImages.read('https://image.test/a', new AbortController().signal), /授权/);
  allowed = true;
  let checks = 0;
  context.chrome.permissions.contains = async () => ++checks === 1;
  await assert.rejects(request(profile), /授权/);
  context.chrome.permissions.contains = async () => allowed;
  assert.equal(checks, 2);
  await assert.rejects(request({ ...profile, baseUrl: 'http://model.test' }), /HTTPS/i);
  await assert.rejects(AIImages.read('https://*.example.org/x.png', new AbortController().signal), /地址|通配/);
  await assert.rejects(AIImages.read('https://%2A.example.org/x.png', new AbortController().signal), /地址|通配/);
  assert.equal(calls.length, 0);

  response = Response.json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] });
  assert.equal((await request({ ...profile, baseUrl: 'http://127.0.0.1:8080/v1' })).text, 'ok');
  assert.equal(calls[0].options.redirect, 'error');
  response = Response.json({ error: { code: 'insufficient_quota', message: 'quota ' + profile.apiKey } }, { status: 429 });
  await assert.rejects(stream(), error => {
    assert.match(error.message, /429/);
    assert.ok(!error.message.includes(profile.apiKey));
    assert.notEqual(error.retryable, true);
    return true;
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.redirect, 'error');

  assert.equal(calls[1].options.credentials, 'omit');
  response = new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]));
  const image = await AIImages.read('https://images.test/q.png', new AbortController().signal);
  assert.match(image, /^data:image\/png;base64,/);
  assert.equal(calls.at(-1).options.headers, undefined);
  assert.equal(calls.at(-1).options.redirect, 'error');
  assert.equal(calls.at(-1).options.credentials, 'include');
  await assert.rejects(AIProtocol.bytes(new Response('longer than limit'), 3), /大小/);
  assert.equal((await AIProtocol.bytes(new Response('longer than limit'), 3, true)).length, 3);
  assert.equal(AIConfig.apiError('rate limit', 429).retryable, true);
  assert.equal(AIConfig.apiError('insufficient quota', 429).retryable, false);
  assert.throws(() => AIStream.parseResponse({ choices: [{ message: { content: '截断' } }] }, 'chat_completions'), /结束原因/);

  for (const [apiType, data] of [
    ['chat_completions', null],
    ['responses', { output: [] }],
    ['anthropic_messages', { content: [{ type: 'text', text: '截断' }] }],
    ['gemini_generate_content', { candidates: [{ content: { parts: [{ text: '截断' }] } }] }]
  ]) assert.throws(() => AIStream.parseResponse(data, apiType), { retryable: true });
  for (const [apiType, data] of [
    ['responses', { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }] }],
    ['anthropic_messages', { stop_reason: 'end_turn', content: [{ type: 'text', text: '完成' }] }],
    ['gemini_generate_content', { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '完成' }] } }] }]
  ]) assert.equal(AIStream.parseResponse(data, apiType).text, '完成');
  const frame = reason => 'data: ' + JSON.stringify({
    choices: [{ delta: { content: '完成' }, finish_reason: reason }]
  }) + '\n\ndata: [DONE]\n\n';
  // 服务端发送 DONE 后保持连接，继续读取就会触发测试失败。
  let cancelled = false;
  let reads = 0;
  const body = new ReadableStream({
    pull(controller) {
      assert.equal(++reads, 1);
      controller.enqueue(new TextEncoder().encode(frame('stop')));
    },
    cancel() { cancelled = true; }
  }, { highWaterMark: 0 });
  assert.equal(await AIStream.consume(body, 'chat_completions', () => {}), '完成');
  assert.equal(cancelled, true);
  await assert.rejects(AIStream.consume(new Response(frame()).body, 'chat_completions', () => {}), /未正常完成/);
}
