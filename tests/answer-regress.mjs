import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const root = path.resolve(process.argv[2] || '..');
const dom = new JSDOM('', { runScripts: 'outside-only', url: 'https://mooc1.chaoxing.com/' });
const { window } = dom;
const { document } = window;
window.chrome = { runtime: { getManifest: () => ({ version: 'test' }) } };
window.AIConfig = { normalizeTimeoutSeconds: Number };
const files = [
  'app/ns', 'question/parse/dropdown', 'question/parse/locate', 'question/model/key', 'question/model/snapshot',
  'ai/answer/envelope', 'ai/answer/plan', 'ai/answer/validate', 'ai/net/client',
  'ai/fill/choice', 'ai/fill/editor', 'ai/fill/verify', 'ai/fill/exam', 'ai/fill/main'
];
window.eval(files.map(file => fs.readFileSync(path.join(root, 'modules', file + '.js'), 'utf8')).join('\n'));
const { net: { client }, answer: { validate, plan }, fill: { main: core } } = window.FK.ai;

function question(id, controls = `<textarea name="answer${id}"></textarea>`) {
  const container = document.createElement('div');
  container.className = 'singleQuesId';
  container.id = 'sigleQuestionDiv_' + id;
  container.innerHTML = `<h3>第 ${id} 题</h3><div class="stem_answer">${controls}</div>`;
  document.body.append(container);
  return { ...core.parseQuestionContainer(container, document, ''), questionKey: 'q' + id, index: id };
}

const questions = [question(1), question(2)];
const answers = client.parseAnswers(JSON.stringify({ version: 1, answers: [
  { questionIndex: 2, questionKey: 'q2', type: 'short_answer', answer: '乙' },
  { questionIndex: 1, questionKey: 'q1', type: 'short_answer', answer: '甲' }
] }), questions);
for (const [index, item] of questions.entries()) {
  assert.equal((await core.applyAnswerToQuestion(item, answers[index])).ok, true);
}
assert.deepEqual(questions.map(item => item.container.querySelector('textarea').value), ['甲', '乙']);

for (const [type, fields] of [
  ['short_answer', { answer: { text: '甲' } }],
  ['programming', { answer: 42 }],
  ['fill_blank', { answers: [true] }],
  ['fill_blank', { answers: ['甲', '乙'] }],
  ['single_choice', { answer: 'AB' }],
  ['single_choice', { answer: 'Z' }],
  ['multiple_choice', { answers: ['A', 'A'] }],
  ['multiple_choice', { answers: ['A', 'Z'] }],
  ['short_answer', { questionIndex: '1', answer: '甲' }]
]) {
  const item = { type, questionKey: 'q1', options: ['A.甲', 'B.乙'], blankCount: 1 };
  const entry = { type, questionKey: 'q1', questionIndex: 1, ...fields };
  assert.throws(() => validate.entries({ version: 1, answers: [entry] }, [item]),
    { retryable: true }, JSON.stringify(entry));
}

window.request = { mode: 'answer', target: questions, context: questions };
assert.equal(plan.split(window.request, 1).length, 2);
// 限制同步执行时间，避免步长检查失效时无限循环。
for (const size of [0, -1, 1.5, NaN, Infinity, '2']) {
  window.batchSize = size;
  assert.throws(() => vm.runInContext('FK.ai.answer.plan.split(request, batchSize)',
    dom.getInternalVMContext(), { timeout: 300 }), error => error.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT', String(size));
}

{
  const item = question(3, '<div class="CodeMirror"></div>');
  let writes = 0;
  item.container.addEventListener('CX_CODE_EDITOR_WRITE', () => writes++);
  const result = await core.applyAnswerToQuestion(item, { answer: 'print(1)' });
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, false);
  assert.equal(writes, 0);
}

{
  const item = question(8);
  const field = item.container.querySelector('textarea');
  field.value = '保留原文';
  item.container.querySelector('h3').remove();
  const result = await core.applyAnswerToQuestion(item, { answer: '新答案' });
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, false);
  assert.equal(field.value, '保留原文');
}

{
  const item = question(4);
  const field = item.container.querySelector('textarea');
  field.value = '手动修改';
  let inputs = 0;
  field.addEventListener('input', () => inputs++);
  const result = await core.applyAnswerToQuestion(item, { answer: '新答案' });
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, false);
  assert.equal(inputs, 0);
  assert.equal(field.value, '手动修改');
}

{
  const html = '<p><strong>原文</strong><br>第二行</p>';
  const item = question(5, `
    <div class="Answer"><textarea id="answerEditor5">${html}</textarea></div>
    <div class="Answer"><textarea>原值</textarea></div>`);
  const [first, second] = item.container.querySelectorAll('textarea');
  let changed = false;
  second.addEventListener('input', () => {
    changed = first.value !== html;
    second.value = '页面拒绝写入';
  }, { once: true });
  const result = await core.applyAnswerToQuestion(item, { answers: ['甲', '乙'] });
  assert.equal(changed, true);
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, true);
  assert.equal(first.value, html);
  assert.equal(second.value, '原值');
}

{
  document.body.insertAdjacentHTML('beforeend', '<input id="answerMode" value="1">');
  const items = [question(6), question(7)];
  const events = [];
  window.chrome.runtime.sendMessage = async ({ request }) => {
    const value = request.fields[0].value;
    events.push('开始' + value);
    await new Promise(resolve => window.setTimeout(resolve, 0));
    events.push('完成' + value);
    return { ok: true };
  };
  const results = await Promise.all(items.map(item =>
    core.applyAnswerToQuestion(item, { answer: String(item.index) }, { timeoutSeconds: 1 })));
  assert.deepEqual(results.map(result => result.status), ['saved', 'saved']);
  assert.deepEqual(events, ['开始6', '完成6', '开始7', '完成7']);
}

window.close();
console.log('ok   答案顺序、输入校验、写入保护、回滚和考试暂存队列');
