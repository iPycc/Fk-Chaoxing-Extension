import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(process.argv[2] || '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const files = manifest.content_scripts[0].js.filter(file => !file.startsWith('assets/') &&
  !['modules/app/main.js', 'modules/app/message.js'].includes(file));
const source = files.map(read).join('\n');
const event = { addListener() {} };
const page = html => {
  const { window } = new JSDOM(html, { url: 'https://mooc1.chaoxing.com/work/dowork', runScripts: 'outside-only' });
  installModules(window);
  return window;
};
const installModules = window => {
  window.chrome = {
    runtime: { id: 'test', getManifest: () => manifest, getURL: file => file, onMessage: event, sendMessage: async () => ({}) },
    storage: { local: { get: async () => ({}) }, onChanged: event }
  };
  window.eval(source + '\nwindow.testModules = { QuestionCollector, QuestionStable, QuestionFrame, QuestionSnapshot, AIAnswerCore, AIAnswerCache, AIChat, CopyEnabler, PasteEnabler, GlobalLogger, CXModal };');
};

{
  const win = page('<iframe></iframe>');
  try {
    const frame = win.document.querySelector('iframe');
    const child = frame.contentWindow;
    child.document.body.innerHTML = `<div class="singleQuesId" id="question42" typename="简答题">
      <h3>写出答案</h3><div class="stem_answer"><textarea name="answer42"></textarea></div>
    </div>`;
    installModules(child);
    const local = child.testModules.QuestionFrame;
    const topFrame = win.testModules.QuestionFrame;
    local.install();
    assert.equal(await local.exportFrame(), null);
    // jsdom 允许子页面读取父文档，模拟浏览器的跨域访问限制。
    const parent = {
      0: child, length: 1,
      get top() { return this; },
      get document() { throw new child.DOMException('跨域访问', 'SecurityError'); }
    };
    Object.defineProperty(child, 'parent', { value: parent, configurable: true });
    const result = JSON.parse(JSON.stringify(await local.exportFrame()));
    assert.equal(result.path, '0');
    const [question] = result.sections[0].questions;
    assert.ok(!('container' in question || 'docRef' in question));
    win.chrome.runtime.sendMessage = async message => {
      assert.equal(message.action, 'scanQuestionFrames');
      return { frames: [{ documentId: 'child', result }] };
    };
    const key = question.questionKey;
    const [scanned] = await topFrame.scan([frame]);
    const [snap] = scanned.sections[0].questions;
    assert.equal(snap.questionKey, `child/${key}`);
    const request = { snap, remote: snap.remote, answer: { answer: '已填写' } };
    const field = child.document.querySelector('textarea');
    await assert.rejects(local.applyLocal({ ...request, remote: { key, documentId: 'other' } }), /题目已变化/);
    assert.equal(field.value, '');
    const written = await local.applyLocal(request);
    assert.equal(written.ok, true);
    assert.equal(field.value, '已填写');
    assert.equal(written.question.questionKey, snap.questionKey);
    child.document.querySelector('h3').textContent = '另一道题';
    const outdated = { ...request, answer: { answer: '过期' } };
    const stale = await local.applyLocal({ ...outdated, snap: written.question });
    assert.equal(stale.ok, false);
    assert.equal(stale.status, 'stale');
    await assert.rejects(local.applyLocal(outdated), /题目已变化/);
    assert.equal(field.value, '已填写');
  } finally { win.close(); }
}

{
  const win = page(`<span id="timer"></span><iframe></iframe><iframe></iframe>
    <div class="singleQuesId" id="question7" typename="单选题">
      <h3>圆周率接近哪个值</h3>
      <div class="stem_answer"><div class="answerBg"><span class="num_option">B</span><div class="answer_p">3.14</div></div>
      <div class="answerBg"><span class="num_option">A</span><div class="answer_p">1.41</div></div></div>
    </div>`);
  try {
    const { QuestionCollector: collector, QuestionStable: stable, QuestionSnapshot: snapshot, AIAnswerCache: cache } = win.testModules;
    const { document } = win;
    for (const frame of document.querySelectorAll('iframe')) {
      frame.contentDocument.body.innerHTML = '<div class="left-question-list"><div class="question-item"><p>相同题干</p></div></div>';
    }
    stable.intervalMs = 5;
    stable.quietMs = 10;
    stable.maxMs = 500;
    const timer = win.setInterval(() => { document.getElementById('timer').textContent = String(Date.now()); }, 2);
    const extracted = await collector.collectForExtraction();
    win.clearInterval(timer);
    assert.equal(extracted.count, 3);
    assert.match(extracted.content, /B\. 3\.14\nA\. 1\.41/);
    const saved = collector.snapshot;
    assert.equal(new Set(saved.items.map(q => q.questionKey)).size, 3);
    const pending = await stable.wait(async () => ({ sections: extracted.sections, pendingFrames: 1 }), document, { maxMs: 15 });
    assert.equal(pending.status, 'partial');
    const locked = document.createElement('div');
    locked.className = 'font-cxsecret';
    document.body.append(locked);
    await assert.rejects(collector.collectLive(), /字体/);
    assert.equal(collector.snapshot, saved);
    locked.remove();
    const waiting = document.createElement('div');
    waiting.className = 'singleQuesId';
    waiting.innerHTML = '<h3>选项尚未加载</h3>';
    waiting.setAttribute('typename', '单选题');
    document.body.append(waiting);
    const partial = await collector.collectStable({ maxMs: 45 });
    assert.equal(partial.status, 'partial');
    assert.equal(collector.snapshot, saved);
    waiting.remove();
    const [q1, q2] = saved.items;
    for (const change of [{ parentTitle: '新材料' }, { images: [{ url: 'https://img.test/a' }] },
      { matchingGroups: { left: [] } }, { blankCount: 3 }, { editorHtml: ['<img>'] }]) {
      const updated = { ...q1, ...change };
      assert.equal(snapshot.same(q1, updated), false);
      assert.notEqual(snapshot.create([updated]).revision, snapshot.create([q1]).revision);
    }
    cache.put('first', q1, 'A');
    cache.put('first', q2, 'B');
    cache.carry('first', 'second', [{ ...q1, existingAnswer: ['A'] }, q2]);
    assert.equal(cache.get('second', [q1, q2]).length, 1);
    assert.equal(cache.get('second', [q1, q2])[0].answer, 'B');
    cache.remove('second', [q2]);
    assert.equal(cache.get('second', [q2]).length, 0);
  } finally { win.close(); }
}

{
  const win = page('<div class="font-cxsecret">甲乙<button data-name="甲">甲</button></div><textarea disabled readonly onkeydown="return false"></textarea>');
  try {
    const { CopyEnabler, PasteEnabler, AIChat, GlobalLogger, CXModal, QuestionCollector } = win.testModules;
    const button = win.document.querySelector('button');
    CopyEnabler.replaceEncryptedText({ 甲: '乙', 乙: '丙' });
    assert.equal(win.document.querySelector('div').textContent, '乙丙乙');
    assert.equal(button.dataset.name, '甲');
    assert.ok(button.isConnected);
    PasteEnabler.init();
    const field = win.document.querySelector('textarea');
    assert.ok(field.disabled && field.readOnly && field.hasAttribute('onkeydown'));
    QuestionCollector.init();
    const forged = new win.MessageEvent('message', { data: { type: 'CX_LOG_SYNC', logEntry: { message: 'test' } } });
    win.dispatchEvent(forged);
    assert.equal(GlobalLogger.logs.length, 0);
    AIChat.mount();
    assert.equal(AIChat.root.host.shadowRoot, null);
    AIChat.el('send').click();
    assert.equal(AIChat.pending, null);
    CXModal.show('测试内容');
    assert.equal(CXModal.root.host.shadowRoot, null);
    let copies = 0;
    win.document.execCommand = () => ++copies;
    CXModal.root.getElementById('cx-copy-modal-copy').click();
    assert.equal(copies, 0);
    assert.equal(CXModal.root.activeElement.tagName, 'TEXTAREA');
    CXModal.root.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(CXModal.root.getElementById(CXModal.id).style.display, 'none');
  } finally { win.close(); }
}

{
  const win = page(`<input id="answerMode" value="1"><span id="answerSheet42" class="active"></span>
    <div class="singleQuesId" id="sigleQuestionDiv_42" typename="简答题">
      <h3>写出答案</h3><div class="stem_answer"><textarea name="answer42"></textarea></div>
    </div>`);
  try {
    const core = win.testModules.AIAnswerCore;
    const container = win.document.querySelector('.singleQuesId');
    const values = [];
    win.$ = element => element;
    win.setStuAnswerOfSomeQues = element => { assert.equal(element, container); };
    let confirmed = false;
    win.submitForm = (temporary, element, callback) => {
      assert.equal(temporary, true);
      values.push(element.querySelector('textarea').value);
      callback(confirmed ? { success: true } : undefined);
    };
    win.chrome.runtime.sendMessage = async message => {
      assert.equal(message.action, 'saveExam');
      return win.saveExamInPage(JSON.parse(JSON.stringify(message.request)));
    };
    const parse = () => core.parseQuestionContainer(container, win.document, '');
    await assert.rejects(core.applyAnswerToQuestion(parse(), { answer: '甲 < 乙' }, { timeoutSeconds: 1 }), /暂存未确认/);
    confirmed = true;
    const result = await core.applyAnswerToQuestion(parse(), { answer: '原样保留 <b>内容</b>' }, { timeoutSeconds: 1 });
    assert.equal(result.status, 'saved');
    assert.deepEqual(values, ['甲 < 乙', '原样保留 <b>内容</b>']);
    assert.equal(container.dataset.cxExamSaveRequest, undefined);
    win.submitForm = undefined;
    await assert.rejects(core.applyAnswerToQuestion(parse(), { answer: '尚未发出请求' }, { timeoutSeconds: 1 }), /已恢复原答案/);
    assert.equal(container.querySelector('textarea').value, '原样保留 <b>内容</b>');
  } finally { win.close(); }
}

{
  const win = page([1, 2].map(i => `<div class="singleQuesId" id="question${i}" typename="简答题">
    <h3>问题${i}</h3><div class="stem_answer"><textarea name="answer${i}"></textarea></div></div>`).join(''));
  try {
    const { AIChat: chat, QuestionStable } = win.testModules;
    win.HTMLElement.prototype.scrollIntoView = () => {};
    Object.assign(QuestionStable, { samples: 2, intervalMs: 4, quietMs: 4 });
    const profile = { id: 'test', model: 'demo', baseUrl: 'https://model.test/v1', apiKey: 'test-key' };
    win.chrome.storage.local.get = async () => ({
      activeAiProfileId: profile.id, aiProfiles: [profile], aiBatchSettings: { maxRetries: 0 }
    });
    let requests = 0, effort;
    win.chrome.runtime.connect = ({ name }) => {
      let reply;
      return {
        onMessage: { addListener(fn) { reply = fn; } }, onDisconnect: event, disconnect() {},
        postMessage(message) {
          if (message.type !== 'start') return;
          if (name === 'AI_MODEL_INFO') return reply({ type: 'done' });
          requests++;
          effort = message.reasoningEffort;
          const marker = message.messages[0].content.match(/<fk_answers_[0-9a-f]+>/)[0];
          const answers = chat.questions.map((q, i) => ({
            type: q.type, questionIndex: i + 1, questionKey: q.questionKey, answer: `答案${i + 1}`
          })).reverse();
          const text = '生成完成' + marker + JSON.stringify({ version: 1, related: true, answers }) + marker.replace('<', '</');
          queueMicrotask(() => {
            for (const delta of [text.slice(0, 9), text.slice(9)]) reply({ type: 'delta', delta });
            reply({ type: 'done', text });
          });
        }
      };
    };
    chat.mount();
    await chat.refresh();
    chat.singleUseEffort = true;
    chat.quickEffort = 'high';
    await chat.send('answer');
    assert.equal(effort, 'high');
    assert.equal(chat.quickEffort, null);
    assert.equal(chat.el('effort').value, '');
    assert.equal(requests, 1, chat.el('feed').textContent);
    assert.deepEqual(Array.from(win.document.querySelectorAll('textarea'), node => node.value),
      ['答案1', '答案2'], chat.el('feed').textContent + chat.el('status').textContent);
    assert.equal(chat.el('feed').textContent.includes('<fk_answers_'), false);
    profile.baseUrl = 'https://another-model.test';
    await chat.loadModels();
    await chat.regenerate();
    assert.equal(requests, 1);
    assert.match(chat.el('status').textContent, /接口地址已变化/);
  } finally { win.close(); }
}
{
  const win = page(`<div class="singleQuesId" id="question8" typename="排序题">
    <h3>按顺序排列</h3><div class="stem_answer">
      <div class="clearfix"><span>A</span>甲</div><div class="clearfix"><span>B</span>乙</div>
      ${['A', 'B'].map(value => `<div class="selectBox order_box"><p><span class="sortSelect8" value="${value}">${value}</span></p>
        <ul class="options"><li qid="8" qtype="13" data="A"><a>A</a></li><li qid="8" qtype="13" data="B"><a>B</a></li></ul></div>`).join('')}
      <input type="hidden" id="answer8" value="AB">
    </div></div>
    <div class="singleQuesId" id="question9" typename="连线题">
      <h3>找出对应选项</h3><div class="matching">
        <ul class="firstUlList"><li><i>1</i>甲</li></ul><ul class="secondUlList"><li><i>A</i>乙</li><li><i>B</i>丙</li></ul>
        <ul class="thirdUlList"><li class="lineOption" index="1"><span class="matchNum">1</span>
          <select><option>A</option><option>B</option></select></li></ul>
        <input type="hidden" id="answer9" value="原始值"><input type="hidden" id="answertype9">
      </div></div>`);
  try {
    const { AIAnswerCore: core } = win.testModules;
    const doc = win.document;
    const parse = id => core.parseQuestionContainer(doc.getElementById('question' + id), doc, '');
    const boxes = doc.querySelectorAll('.order_box');
    boxes[0].querySelector('[data="B"]').onclick = () => {
      const span = boxes[0].querySelector('span');
      span.setAttribute('value', 'B');
      span.textContent = 'B';
      doc.getElementById('answer8').value = 'BB';
    };
    const sorting = await core.applyAnswerToQuestion(parse(8), { answers: ['B', 'A'] });
    assert.equal(sorting.rolledBack, true, sorting.message);
    assert.equal(boxes[0].querySelector('span').textContent, 'A');
    assert.equal(boxes[0].querySelector('span').getAttribute('value'), 'A');
    assert.equal(doc.getElementById('answer8').value, 'AB');
    const hidden = doc.getElementById('answer9');
    hidden.addEventListener('input', () => { hidden.value = '不同步'; }, { once: true });
    const matching = await core.applyAnswerToQuestion(parse(9), { pairs: [{ left: '1', right: 'B' }] });
    assert.equal(matching.rolledBack, true, matching.message);
    assert.equal(doc.querySelector('select').value, 'A');
    assert.equal(doc.querySelector('select').hasAttribute('value'), false);
    assert.equal(hidden.value, '原始值');
    assert.equal(doc.getElementById('answertype9').value, '');
  } finally { win.close(); }
}
{
  const { window: win } = new JSDOM(read('popup.html'), { runScripts: 'outside-only', url: 'https://popup.test/' });
  const { window: settings } = new JSDOM(read('settings.html'), { runScripts: 'outside-only' });
  try {
    const saved = { id: 'one', name: '已保存模型', apiKey: 'example-only', model: 'demo',
      baseUrl: 'https://model.test/v1', reasoningEffort: 'high' };
    const storage = { aiProfiles: [saved], activeAiProfileId: saved.id };
    const opened = [];
    let sent = 0;
    win.chrome = {
      storage: { local: { get: async () => structuredClone(storage), set: async () => { throw new Error('保存失败'); } },
        onChanged: event },
      runtime: { getManifest: () => manifest, onMessage: event, sendMessage: async () => { sent++; } },
      permissions: { contains: async () => true },
      tabs: {
        query: async () => [{ id: 1, url: 'https://mooc1.chaoxing.com/work/dowork' }],
        sendMessage: async (_, message) => {
          if (message.action === 'openAiChat') opened.push({ ...message });
          return { success: true, protocol: 2, logs: [], count: 2 };
        }
      },
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} }
    };
    win.eval(Array.from(win.document.scripts, script => read(script.getAttribute('src'))).join('\n'));
    settings.chrome = win.chrome;
    settings.eval(Array.from(settings.document.scripts, script => read(script.getAttribute('src'))).join('\n'));
    const el = id => settings.document.getElementById(id);
    const popup = id => win.document.getElementById(id);
    const tick = () => new Promise(resolve => win.setTimeout(resolve, 0));
    await tick();
    popup('btn-ai-answer').click();
    await tick();
    assert.deepEqual(opened, [{ action: 'openAiChat' }]);
    popup('plugin-toggle').click();
    await tick();
    assert.equal(popup('plugin-toggle').checked, true);
    const edit = () => settings.document.querySelector('button[title^="编辑 "]').click();
    edit();
    assert.equal(el('ai-reasoning-effort').value, 'high');
    const base = el('ai-base-url'), key = el('ai-api-key');
    assert.equal(key.value, saved.apiKey);
    base.value = 'https://other.test/v1';
    base.dispatchEvent(new settings.Event('input', { bubbles: true }));
    assert.equal(key.value, '');
    el('btn-ai-config-test').click();
    await tick();
    assert.match(el('model-editor-error').textContent, /填写 API 密钥/);
    assert.equal(sent, 0);
    key.value = 'replacement';
    key.dispatchEvent(new settings.Event('input', { bubbles: true }));
    el('btn-ai-config-save').click();
    await tick();
    assert.match(el('model-editor-error').textContent, /保存失败/);
    settings.confirm = () => true;
    el('btn-back-chat').click();
    edit();
    assert.equal(base.value, saved.baseUrl);
    assert.equal(key.value, saved.apiKey);
  } finally { settings.close(); win.close(); }
}
console.log('ok   采集稳定性、快照变更、缓存范围、页面隔离和实际暂存桥接');
