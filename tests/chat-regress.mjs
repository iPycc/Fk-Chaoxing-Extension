import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

export async function chatRegress(root, check) {
  const { window } = new JSDOM('', { runScripts: 'outside-only' });
  const files = ['app/ns', 'question/model/key', 'question/model/snapshot', 'ai/answer/cache', 'ai/answer/runner',
    'ai/chat/view', 'ai/chat/main'];
  const source = files.map(file => fs.readFileSync(path.join(root, 'modules', file + '.js'), 'utf8')).join('\n');
  window.chrome = {
    runtime: { getManifest: () => ({ version: 'test' }), getURL: file => file },
    storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } }
  };
  window.AIApi = { loadConfig: async () => ({}) };
  window.AIConfig = { loadBatchSettings: async () => ({ idleTimeoutSeconds: 1 }) };
  window.AIAnswerEnvelope = { token: () => 'test' };
  window.eval(source);
  const chat = window.FK.ai.chat.main;
  const { cache, runner } = window.FK.ai.answer;
  const question = key => ({ questionKey: key, title: key, type: 'short_answer' });
  let page = ['甲', '乙'];
  const collect = () => ({
    status: 'stable', snapshot: { revision: 'page', items: page.map(question) },
    sections: [{ questions: page.map(question) }]
  });
  window.QuestionCollector = { collectLive: collect };
  chat.loadModels = async () => {};
  chat.renderContextInfo = () => {};
  chat.mount();
  const keys = questions => questions.map(q => q.questionKey).join(',');
  try {
    await chat.refresh();
    chat.el('all').checked = false;
    chat.selected = new Set([1]);
    chat.renderQuestions();
    page = ['乙', '甲', '丙'];
    await chat.refresh();
    check('刷新后按题目标识保留勾选', keys(chat.chosen()) === '乙');
    const prior = await chat.prepareRequest('answer', '');
    check('仅向模型发送勾选题目', keys(prior.context) === '乙' && keys(prior.target) === '乙');
    chat.el('all').checked = true;
    const retry = await chat.prepareRequest('answer', '', prior);
    check('重新生成保留原请求范围', keys(retry.target) === '乙' && keys(retry.context) === '乙');

    chat.el('all').checked = false;
    chat.selected = new Set([1]);
    chat.renderQuestions();
    for (const q of chat.questions) cache.put(chat.snapshotId, q, q.title);
    const offered = [];
    chat.offerAnswers = async (entries, request) => {
      for (const entry of entries) offered.push(request.target[entry.index].questionKey);
    };
    await chat.applyCached();
    check('缓存填写只处理勾选题目', offered.join(',') === '甲');

    let finish;
    window.QuestionCollector.collectLive = () => new Promise(resolve => { finish = resolve; });
    const sending = chat.send('chat');
    chat.el('stop').click();
    finish(collect());
    await sending;
    check('准备时停止不会加入对话且可以再次发送',
      !chat.contextQuestions.length && !chat.history.length && !chat.el('send').disabled);

    let started = 0, completed = false;
    const failure = new Error('worker failed');
    const error = await runner.pool(2, async () => {
      if (++started === 1) throw failure;
      await new Promise(resolve => setTimeout(resolve, 0));
      completed = true;
    }).catch(reason => reason);
    check('并发任务失败后等待其他任务结束并报告原错误', completed && error === failure);
  } finally {
    window.close();
  }
}
