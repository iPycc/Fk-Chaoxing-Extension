# Fk-Chaoxing 学习通助手 - Chrome 插件

Chrome 扩展，为超星学习通提供一键复制、字体解密、AI 自动答题等能力。基于 Manifest V3，全部逻辑在内容脚本中运行，零后端依赖。

好好学习天天向上！本插件仅供学习交流，使用者所产生的一切后果由使用者自行承担，与开发者无关。

<p align="center">
  <img src="screenshots/popup.png" alt="扩展弹窗界面" width="320">
  <img src="screenshots/ai-chat.png" alt="页面内 AI 对话与自动作答" width="680"><br><br>

</p>

## 贡献
<p align="center">
  <a href="https://github.com/leoravyn"><img src="https://avatars.githubusercontent.com/u/81819833?v=4" width="48" height="48" alt="leoravyn" title="leoravyn"></a>
  <a href="https://github.com/Sukaetha"><img src="https://avatars.githubusercontent.com/u/188673093?v=4" width="48" height="48" alt="Sukaetha" title="Sukaetha"></a>
  <a href="https://github.com/Acidthing"><img src="https://avatars.githubusercontent.com/u/217921316?v=4" width="48" height="48" alt="Acidthing" title="Acidthing"></a>
  <a href="https://github.com/Flock-YT"><img src="https://avatars.githubusercontent.com/u/109157284?v=4" width="48" height="48" alt="Flock-YT" title="Flock-YT"></a>
  <a href="https://github.com/LLLeadstars"><img src="https://avatars.githubusercontent.com/u/238437846?v=4" width="48" height="48" alt="LLLeadstars" title="LLLeadstars"></a>
  <a href="https://github.com/iPycc"><img src="https://avatars.githubusercontent.com/u/110518724?v=4" width="48" height="48" alt="iPycc" title="iPycc"></a>
  <a href="https://github.com/jiuyuecat"><img src="https://avatars.githubusercontent.com/u/198922010?v=4" width="48" height="48" alt="jiuyuecat" title="jiuyuecat"></a>
  <a href="https://github.com/zbc123852"><img src="https://avatars.githubusercontent.com/u/252767281?v=4" width="48" height="48" alt="zbc123852" title="zbc123852"></a>
</p>

## 核心功能

- **字体解密与限制解除**：自动还原 `font-cxsecret` 加密字体，解除复制、粘贴、选中和右键限制，UEditor 答题框可直接粘贴。
- **提取所有题目**：穿透多层 iframe，等页面稳定后提取单选、多选、判断、填空、简答、排序、连线、程序题及组合题子题，保留图片，可一键复制，扩展图标显示题目数。
- **页面内 AI 对话窗**：可勾选整页或部分题目，支持流式回复、思考过程展示、思考等级调节和上下文占用显示；可直接生成答案，也可先讨论再填入，填入时直接用本次回复的答案，不会再请求一次模型。
- **自动填写与校验**：答案经本地校验后写入页面，用户手动改过的不会覆盖，写入失败会恢复原答案；程序题保留原有代码骨架和注释；考试页逐题暂存，**绝不自动交卷**。
- **AI 情景对话辅助**：在情景对话页（`situationalDialogue`）一键生成可直接发送的回复草稿。
- **多协议模型配置**：支持 OpenAI（Chat Completions / Responses）、Claude Messages、Gemini GenerateContent，可管理多个模型、拉取模型列表、编辑提示词，并设置分批题数、并发数、重试次数和超时。


## 安装方法

1. Release下载最新版或克隆本仓库代码到本地
2. 打开 Chrome 浏览器，访问 `chrome://extensions/`
3. 开启右上角的 **开发者模式**
4. 点击 **加载已解压的扩展程序**，选择本项目文件夹即可

## 配置与使用

### 1. 配置 AI 模型

打开任意超星学习通页面，点击插件图标 → **打开作答页面**（或直接点页面右下角悬浮按钮），点击对话窗顶栏的配置图标即可进入「模型管理」添加模型：

- 填写 **显示名称**、**API 地址**、**API 密钥** 和 **模型 ID**（支持点击「拉取模型列表」自动获取，也可点击「测试连接」验证）。
- 首次使用新域名时，浏览器会提示授权访问对应接口地址，确认即可。

常用厂商接口参考：

| 厂商 | API 地址示例 | 接口协议 |
|------|-------------|----------|
| OpenAI | `https://api.openai.com/v1` | Responses |
| DeepSeek | `https://api.deepseek.com` | Chat Completions |
| Claude | `https://api.anthropic.com/v1` | Claude Messages |
| Gemini | `https://generativelanguage.googleapis.com/v1beta` | Gemini GenerateContent |
| Grok | `https://api.x.ai/v1` | Responses |
| Kimi | `https://api.moonshot.cn/v1` | Chat Completions |
| GLM | `https://open.bigmodel.cn/api/paas/v4` | Chat Completions |
| Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | Chat Completions |

### 2. 开始答题

- **直接生成并填写**：勾选要做的题目（默认全选），输入框留空，点击 **生成答案** 即可自动生成并写入页面；关闭「自动写入」时，可先看结果再点 **填入答案**。
- **先讨论再填入**：在输入框输入问题并发送，AI 会结合已选题目和你讨论解题思路；确认答案后点击 **填入答案**，直接使用本次回复的本地缓存，不会二次扣费。
- **调节思考强度**：点击输入框右下角的模型胶囊，拖动或滚轮调节思考等级（即时 / Low / Medium / High / XHigh / Max）。
- **大题库分批**：默认每批 50 题、并发 4 批，可在「答题与权限」中按需调整。

## 支持的页面

| 页面类型 | URL 特征 | 说明 |
|----------|----------|------|
| 章节学习 | `/mycourse/studentstudy` | 完全支持 |
| 作业作答（旧版 / 新版） | `/work/doHomeWorkNew`、`/mooc-ans/mooc2/work/dowork` | 完全支持 |
| 考试页面 | `/exam-ans/mooc2/exam/preview` | 完全支持（支持原生暂存） |
| 知识点 | `/knowledge/cards` | 完全支持 |
| 随堂练习 | `/page/quiz/stu/answerQuestion2` | 支持提取单选、多选、判断题 |

## 更新日志与反馈

- 版本记录见 [CHANGELOG.md](CHANGELOG.md)
- 如遇到未适配的新页面或题型（例如提示写入 0 题），欢迎附带页面 HTML 片段提交 Issue 或 PR
