import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(process.argv[2] || '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const scripts = JSON.parse(read('manifest.json')).content_scripts[0].js
  .filter(file => file === 'modules/app/ns.js' || file.startsWith('modules/question/') || file === 'modules/ai/fill/main.js');
const { window } = new JSDOM('<iframe></iframe>', {
  runScripts: 'outside-only', url: 'https://mooc1.chaoxing.com/mycourse/studentstudy'
});
try {
  window.chrome = { runtime: { getManifest: () => ({ version: 'test' }) } };
  window.eval(scripts.map(read).join('\n') + '\nwindow.test = { QuestionCollector, QuestionStable };');
  const { QuestionCollector: collector, QuestionStable: stable } = window.test;
  Object.assign(stable, { samples: 2, intervalMs: 5, quietMs: 5, maxMs: 1000 });
  const outer = window.document.querySelector('iframe').contentDocument;
  outer.body.innerHTML = '<iframe></iframe>';
  const doc = outer.querySelector('iframe').contentDocument;
  doc.body.innerHTML = `<h2 class="mark_title">章节练习</h2>
    <div class="TiMu">
      <div class="newZy_TItle"><div><p>1</p></div><div>【判断题】配置 NAT Server 后能否访问？</div></div>
      <ul class="Zy_ulTop">
        <li><div><span data="true">A</span></div><p>对</p></li>
        <li><div><span data="false">B</span></div><p>错</p></li>
      </ul>
    </div>
    <div class="singleQuesId" typename="单选题">
      <h3><span class="index">2</span><span class="colorShallow">(单选题)</span>192.168.1.1 属于哪一类？</h3>
      <div class="stem_answer">
        <div class="answerBg"><span class="num_option">A</span><p>A 类</p></div>
        <div class="answerBg"><span class="num_option">B</span><p>B 类</p></div>
        <div class="answerBg"><span class="num_option">C</span><p>C 类</p></div>
        <div class="answerBg"><span class="num_option">D</span><p>D 类</p></div>
      </div>
    </div>
    <div class="singleQuesId" typename="多选题"><h3>3. 选择协议</h3>
      <div class="stem_answer">
        <div class="hoverDiv"><span class="num_option_dx">B</span><div class="answer_p"><p>TCP</p><p>协议</p></div></div>
        <div class="hoverDiv"><span class="num_option_dx">A</span><div class="answer_p">UDP</div></div>
      </div>
    </div>
    <div class="singleQuesId" typename="填空题"><h3>4、两个端口为 ____ 和 ____。</h3>
      <div class="Answer"><textarea>草稿</textarea></div><div class="Answer"><textarea></textarea></div>
    </div>
    <div class="singleQuesId" typename="连线题"><h3>5. 匹配协议</h3>
      <div class="matching"><ul class="firstUlList"><li><i>1</i>HTTP</li><li><i>2</i>HTTPS</li></ul>
        <ul class="secondUlList"><li><i>A</i>80</li><li><i>B</i>443</li></ul></div>
    </div>
    <div class="singleQuesId" typename="简答题"><h3>6. 解释 NAT 的作用。</h3>
      <div class="stem_answer"><textarea>我的回答</textarea></div>
    </div>`;
  const before = doc.body.innerHTML;
  const result = await collector.collectForExtraction();
  assert.equal(result.count, 6);
  assert.equal(result.content.trim(), `# 章节练习

1. 【判断题】配置 NAT Server 后能否访问？
A. 对
B. 错

2. 192.168.1.1 属于哪一类？
A. A 类
B. B 类
C. C 类
D. D 类

3. 选择协议
B. TCP 协议
A. UDP

4. 两个端口为 ____ 和 ____。

5. 匹配协议
第1组：
1. HTTP
2. HTTPS
第2组：
A. 80
B. 443

6. 解释 NAT 的作用。`);
  assert.equal(doc.body.innerHTML, before);
  assert.equal(result.sections[0].questions[3].blankCount, 2);
  assert.equal(result.sections[0].questions.map(q => q.type).join(','),
    'single_choice,single_choice,multiple_choice,fill_blank,matching,short_answer');
  console.log('ok   两层 iframe、六种题型、独立题号和选项、保留 IP 与乱序选项');

  doc.body.innerHTML = `<div class="TiMu newTiMu">
    <div class="Zy_TItle clearfix">
      <i class="fl">1</i>
      <div class="clearfix fontLabel"><span class="newZy_TItle">【判断题】</span>是否启用 NAT？</div>
    </div>
    <div class="clearfix"><ul class="Zy_ulTop w-top fl">
      <li><label class="fl before"><span class="num_option" data="true">A</span></label>
        <a class="fl after">对</a><div class="clear"></div></li>
      <li><label class="fl before"><span class="num_option" data="false">B</span></label>
        <a class="fl after">错</a><div class="clear"></div></li>
    </ul></div>
  </div>`;
  const extract = async () => (await collector.collectForExtraction()).content.trim();
  assert.equal(await extract(), '1. 【判断题】是否启用 NAT？\nA. 对\nB. 错');
  doc.querySelector('.newZy_TItle').remove();
  assert.equal(await extract(), '1. 是否启用 NAT？\nA. 对\nB. 错');
  console.log('ok   章节测验有无题型标签均只显示一次题号，每个选项独占一行');

  const copied = collector.formatSections([{ questions: [
    { title: '1\n\n【判断题】是否启用 NAT？', options: ['A. A\n\n对', 'B. B\n\n错'] },
    { title: '2\n\n【单选题】选出地址。', options: ['A. A\n\n192.168.1.1', 'B. B 类', 'C. C', 'D. DNS'] }
  ] }]);
  assert.equal(copied.trim(), [
    '1. 【判断题】是否启用 NAT？', 'A. 对', 'B. 错', '',
    '2. 【单选题】选出地址。', 'A. 192.168.1.1', 'B. B 类', 'C. C', 'D. DNS'
  ].join('\n'));
  console.log('ok   去除分行的重复编号，保留正文中的字母和 IP 地址');
} finally {
  window.close();
}
