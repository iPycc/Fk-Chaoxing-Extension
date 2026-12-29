// Local DOM regression for the reading-subquestion fixes.
// Usage: npm test  (or: node regress.mjs <projectDir>)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(process.argv[2] || '..');
const files = [
  'modules/app/ns.js',
  'modules/question/parse/dropdown.js',
  'modules/question/parse/locate.js',
  'modules/question/parse/homework.js',
  'modules/question/parse/exam.js',
  'modules/question/model/key.js',
  'modules/question/model/snapshot.js',
  'modules/ai/fill/choice.js',
  'modules/ai/fill/editor.js',
  'modules/ai/fill/verify.js',
  'modules/ai/answer/envelope.js',
  'modules/ai/fill/exam.js',
  'modules/ai/fill/main.js'
];
const source = files.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n')
  + '\nwindow.__t = { HomeworkExtractor, ExamExtractor, AIAnswerCore, QuestionKey, AIFillEditor, QuestionContainers, QuestionSnapshot };';

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) { failures += 1; console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`); }
  else console.log(`ok   ${name}`);
};

function boot(html) {
  const dom = new JSDOM(html, {
    url: 'https://mooc1.chaoxing.com/exam-ans/mooc2/exam/preview',
    runScripts: 'outside-only'
  });
  const { window } = dom;
  window.chrome = { runtime: { getManifest: () => ({ version: 'test' }) } };
  window.AIConfig = { normalizeTimeoutSeconds: value => Number(value) || 1, loadBatchSettings: async () => ({ timeoutSeconds: 1 }) };
  window.AINotify = { warning() {}, info() {}, show() {}, clear() {} };
  window.eval(source);
  return window;
}

const passage = (letter, image) => `
  <div class="readComprehensionQues">
    <div class="read_txt">阅读原文 ${letter} <img src="https://img.example.com/${image}.png"></div>
    <div class="readCompreHensionItem">
      <div class="clearfix">（1）子题 ${letter}1</div>
      <div class="stem_answer">
        <div class="hoverDiv"><span class="num_option">A</span><div class="answer_p">对</div></div>
        <div class="hoverDiv"><span class="num_option">B</span><div class="answer_p">错</div></div>
      </div>
      <input type="hidden" name="answer">
    </div>
    <div class="readCompreHensionItem">
      <div class="clearfix">（2）子题 ${letter}2</div>
      <div class="stem_answer">
        <div class="hoverDiv"><span class="num_option">A</span><div class="answer_p">对</div></div>
        <div class="hoverDiv"><span class="num_option">B</span><div class="answer_p">错</div></div>
      </div>
      <input type="hidden" name="answer">
    </div>
  </div>`;

async function suite(name, test) {
  try { await test(); }
  catch (error) {
    failures++;
    console.error(`FAIL ${name}`, error);
  }
}

await suite('阅读子题的题号和材料', async () => {
  const window = boot(`<body>
    <div class="singleQuesId" id="questionA">${passage('A', 'a')}</div>
    <div class="singleQuesId" id="questionB">${passage('B', 'b')}</div>
  </body>`);
  const { document } = window;
  const extracted = window.__t.HomeworkExtractor.extract(document, true);
  assert.equal(extracted.length, 4);
  const parsed = extracted.map(question => window.__t.AIAnswerCore.parseQuestionContainer(question.container, document, ''));
  const keys = parsed.map(question => window.__t.QuestionKey.from(question, { doc: document, header: '' }));
  check('keys stay unique across repeated local numbers', new Set(keys).size === keys.length, keys.join(', '));
  check('first passage keeps own parent text and image',
    parsed[0].parentTitle.includes('阅读原文 A') && !parsed[0].parentTitle.includes('子题 A1')
      && parsed[0].parentImages.length === 1,
    JSON.stringify({ title: parsed[0].parentTitle, images: parsed[0].parentImages }));
  check('second passage does not inherit first passage text',
    parsed[2].parentTitle.includes('阅读原文 B') && parsed[2].parentImages[0]?.url.includes('/b.png'),
    JSON.stringify({ title: parsed[2].parentTitle, images: parsed[2].parentImages }));
  window.close();
});

await suite('考试阅读题的暂存', async () => {
  const window = boot(`<body>
    <input id="answerMode" value="1">
    <div class="singleQuesId" id="sigleQuestionDiv_999">
      <div class="read_txt">考试阅读原文 <img src="https://img.example.com/exam.png"></div>
      <div class="reading_answer">
        <h3 class="mark_name colorDeep"><div style="overflow:auto">（1）考试子题</div></h3>
        <div class="stem_answer">
          <div class="hoverDiv"><span class="num_option">A</span><div class="answer_p">对</div></div>
          <div class="hoverDiv"><span class="num_option">B</span><div class="answer_p">错</div></div>
        </div>
        <input type="hidden" name="answer123">
      </div>
    </div>
  </body>`);
  const { document } = window;
  const sub = document.querySelector('.reading_answer');
  const outer = document.getElementById('sigleQuestionDiv_999');
  const question = window.__t.AIAnswerCore.parseQuestionContainer(sub, document, '');
  check('exam sub-question is classified as exam', question.exam === true && window.__t.AIAnswerCore.isExamQuestion(question) === true);
  check('exam sub-question keeps passage text and images',
    question.parentTitle.includes('考试阅读原文') && !question.parentTitle.includes('考试子题')
      && question.parentImages.length === 1 && question.subquestionId !== '',
    JSON.stringify({ title: question.parentTitle, images: question.parentImages, id: question.subquestionId }));
  check('exam sub-question keeps its own controls and the outer exam container',
    question.container === sub && question.examContainer === outer && question.examContainerId === 'sigleQuestionDiv_999');
  const snapshot = JSON.parse(JSON.stringify(window.__t.QuestionSnapshot.question(question)));
  check('snapshot survives structured serialization and keeps the exam identity',
    snapshot.examContainerId === 'sigleQuestionDiv_999' && !('examContainer' in snapshot)
      && window.__t.QuestionSnapshot.same({ ...question, questionKey: snapshot.questionKey }, snapshot));

  const bridgeTargets = [];
  let bridgeOk = true;
  window.chrome.runtime.sendMessage = async ({ request }) => {
    bridgeTargets.push(request.containerId);
    return { ok: bridgeOk, error: bridgeOk ? '' : '暂存失败' };
  };
  await window.__t.AIAnswerCore.saveExamAnswer(question, { timeoutSeconds: 1 });
  check('temp-save bridge receives the outer exam container', bridgeTargets.join() === 'sigleQuestionDiv_999', bridgeTargets.join());

  bridgeOk = true;
  bridgeTargets.length = 0;
  const applied = await window.__t.AIAnswerCore.applyAnswerToQuestion(question, { answer: 'A' }, { timeoutSeconds: 1 });
  check('exam sub-question is filled through the save queue', applied.ok === true && applied.status === 'saved' && bridgeTargets.length === 1,
    JSON.stringify({ status: applied.status, calls: bridgeTargets.length }));

  bridgeOk = false;
  let error = '';
  try { await window.__t.AIAnswerCore.saveExamAnswer(question, { timeoutSeconds: 1 }); }
  catch (err) { error = err.message; }
  check('bridge failure surfaces as an unconfirmed save', error.includes('暂存失败'), error);
  window.close();
});

await suite('部分填空', async () => {
  const window = boot('<body></body>');
  const core = window.__t.AIAnswerCore;
  window.document.body.innerHTML = '<div class="singleQuesId" typename="填空题"><h3>填空</h3><div class="Answer"><textarea></textarea></div><div class="Answer"><textarea>保留</textarea></div></div>';
  const question = core.parseQuestionContainer(window.document.querySelector('.singleQuesId'), window.document, '');
  const result = await core.applyAnswerToQuestion(question, { answers: ['甲', ''] });
  const fields = window.document.querySelectorAll('textarea');
  check('partial blank answer leaves other blanks untouched',
    result.status === 'partial' && fields[0]?.value === '甲' && fields[1]?.value === '保留');
  window.close();
});
await suite('答案校验和填写', () => import('./answer-regress.mjs'));
await suite('字体解析', () => import('./font-regress.mjs'));
await suite('本页题目提取和排版', () => import('./extraction-regress.mjs'));
await suite('采集和页面交互', () => import('./integration-regress.mjs'));
await suite('网络请求', async () => (await import('./net-regress.mjs')).testNet(root));
await suite('对话和作答范围', async () => (await import('./chat-regress.mjs')).chatRegress(root, check));
console.log(failures ? `\n${failures} failing` : '\nall passing');
process.exitCode = failures ? 1 : 0;
