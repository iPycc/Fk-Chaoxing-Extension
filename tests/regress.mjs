// Local DOM regression for the reading-subquestion fixes.
// Usage: npm test  (or: node regress.mjs <projectDir>)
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

// P2/P3: repeated local numbers across two passages must keep all questions and
// carry each owning passage text and images.
{
  const window = boot(`<body>
    <div class="singleQuesId" id="questionA">${passage('A', 'a')}</div>
    <div class="singleQuesId" id="questionB">${passage('B', 'b')}</div>
  </body>`);
  const { document } = window;
  const extracted = window.__t.HomeworkExtractor.extract(document, true);
  check('two passages produce four sub-questions', extracted.length === 4, `got ${extracted.length}`);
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
}

// P1: exam reading sub-questions must resolve the outer exam container, enter
// the temp-save queue and honour bridge results.
{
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
  const snapshot = window.__t.QuestionSnapshot.question(question);
  check('snapshot survives structured serialization and keeps the exam identity',
    snapshot.examContainerId === 'sigleQuestionDiv_999' && !('examContainer' in snapshot)
      && window.__t.QuestionContainers.sameContext(question, snapshot));

  const bridgeTargets = [];
  let bridgeOk = true;
  document.addEventListener('CX_EXAM_TEMP_SAVE', event => {
    const container = event.target;
    const request = JSON.parse(container.dataset.cxExamSaveRequest);
    bridgeTargets.push(container.id);
    container.dataset.cxExamSaveAccepted = request.id;
    container.dataset.cxExamSaveResult = JSON.stringify({ id: request.id, ok: bridgeOk, error: bridgeOk ? '' : '暂存失败' });
    container.dispatchEvent(new window.Event('CX_EXAM_TEMP_SAVE_RESULT', { bubbles: true }));
  });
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
}

// Keep reviewed behaviours: partial blanks write only answered slots, plain
// textareas receive raw text.
{
  const window = boot('<body></body>');
  const core = window.__t.AIAnswerCore;
  const targets = [{ id: 1 }, { id: 2 }];
  const question = { fillTargets: targets, container: null, type: 'fill_blank' };
  const writes = [];
  window.__t.AIFillEditor.matches = (target, value) => writes.find(item => item.target === target)?.value === value;
  core.writeEditorContent = (target, value) => { writes.push({ target, value }); return true; };
  const ok = await core.applyFillBlankAnswer(question, { answers: ['甲', ''] });
  check('partial blank answer leaves other blanks untouched',
    ok === true && writes.length === 1 && writes[0].target === targets[0] && writes[0].value === '甲',
    JSON.stringify(writes));
}

console.log(failures ? `\n${failures} failing` : '\nall passing');
process.exit(failures ? 1 : 0);
