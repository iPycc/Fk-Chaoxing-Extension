// HomeworkExtractor - Extracts questions from homework pages
const HomeworkExtractor = {
  // Check if current page is supported
  canHandle(url) {
    return url.includes('/mycourse/studentstudy') ||
           url.includes('/mooc-ans/mooc2/work/dowork') ||
           url.includes('/work/dowork') ||
           (url.includes('chaoxing.com') && !url.includes('/exam/'));
  },

  normalizeText(value = '') {
    return value.replace(/\s+/g, ' ').trim();
  },

  getTypeLabel(container) {
    const rawType = this.normalizeText(
      container.getAttribute('typename') ||
      container.querySelector('h3 .colorShallow')?.textContent ||
      ''
    ).replace(/[()（）]/g, '');

    return rawType ? `(${rawType})` : '';
  },

  detectType(container, options = []) {
    const dropdownType = DropdownQuestions.detectType(container);
    if (dropdownType) return dropdownType;
    const rawType = this.getTypeLabel(container);

    if (rawType.includes('填空')) return 'fill_blank';
    if (rawType.includes('简答')) return 'short_answer';
    if (rawType.includes('多选')) return 'multi';
    if (rawType.includes('单选') || rawType.includes('判断')) return 'single';
    if (options.length === 4) return 'single';
    if (options.length >= 5) return 'multi';
    return 'other';
  },

  sortOptions(options = []) {
    return [...options].sort((a, b) => {
      const left = a.match(/^([A-Z])/i)?.[1] || '';
      const right = b.match(/^([A-Z])/i)?.[1] || '';
      return left.localeCompare(right);
    });
  },

  getOptionLetter(index) {
    return String.fromCharCode(65 + index);
  },

  parseModernQuestion(container) {
    // Sub-questions of reading/listening tasks have no h3; their stem is in
    // .reader_answer_tit / .clearfix.
    const titleEl = container.querySelector('h3.mark_name, h3, .reader_answer_tit, .clearfix');
    const typeLabel = this.getTypeLabel(container) || QuestionContainers.typeLabel(container);
    const stem = this.normalizeText(titleEl?.textContent
      || QuestionContainers.text(QuestionContainers.stemRoot(container)))
      .replace(/^\d+\.\s*/, '')
      .replace(/^\(\d+\)\s*/, '')
      .replace(/^\((?:单选题|多选题|判断题|填空题|简答题|排序题|连线题)\)\s*/, '')
      .replace(/^\[(?:单选题|多选题|判断题|填空题|简答题)\]\s*/, '');
    const title = QuestionContainers.withImageLinks(this.normalizeText(`${typeLabel} ${stem}`), QuestionContainers.stemRoot(container));

    if (!title) return null;
    const dropdown = DropdownQuestions.extract(container);
    if (dropdown) return { title, ...dropdown };

    let options = this.sortOptions(Array.from(container.querySelectorAll('.stem_answer .answerBg')).map((el, idx) => {
      const letter = this.getOptionLetter(idx);
      const content = QuestionContainers.withImageLinks(this.normalizeText(el.querySelector('.answer_p')?.textContent || el.textContent || ''), el);
      return letter && content ? `${letter}. ${content}` : '';
    }).filter(Boolean));
    // Homework sub-question options are li[qid][onclick*=addChoice] / .hoverDiv.
    if (!options.length) options = this.sortOptions(QuestionContainers.options(container));

    return {
      title,
      options,
      type: this.detectType(container, options)
    };
  },

  parseQuizQuestion(container) {
    // Rich text can sit beside the question-name paragraph after HTML parsing.
    const stem = container.cloneNode(true);
    stem.querySelectorAll('.option-list, script, style').forEach(node => node.remove());
    const title = QuestionContainers.withImageLinks(
      this.normalizeText(stem.textContent || '').replace(/^\d+[.、．]\s*/, ''), stem);
    if (!title) return null;

    const options = Array.from(container.querySelectorAll('.option-list > li')).map((row, index) => {
      const letter = row.querySelector('.option-letter')?.textContent?.match(/[A-Z]/i)?.[0]?.toUpperCase()
        || this.getOptionLetter(index);
      const content = row.cloneNode(true);
      content.querySelectorAll('.option-letter, script, style').forEach(node => node.remove());
      const text = QuestionContainers.withImageLinks(this.normalizeText(content.textContent || ''), content);
      return text ? `${letter}. ${text}` : '';
    }).filter(Boolean);
    const label = container.querySelector('.question-name .grey-text')?.textContent || '';
    const type = label.includes('多选') || container.classList.contains('multiple-choice') ? 'multi' :
      /单选|判断/.test(label) || container.classList.contains('single-choice') ? 'single' : 'other';
    return { title, options, type };
  },

  // Main extraction method
  extract(doc = document, withContainers = false) {
    const questions = Array.from(doc.querySelectorAll('.left-question-list .question-item'))
      .map(container => this.parseQuizQuestion(container)).filter(Boolean);
    const modernQuestionSelector = '.questionLi.singleQuesId, .singleQuesId[id^="question"], .singleQuesId[typename]';

    // Expand reading/listening sub-questions; otherwise one big question with
    // 20 options is sent to the model and the whole question fails to write.
    const subSelector = '.readComprehensionQues .readCompreHensionItem, .reading_answer';
    const addSubQuestions = (box) => {
      const subs = Array.from(box.querySelectorAll(subSelector));
      if (!subs.length) return false;
      subs.forEach(sub => {
        const question = this.parseModernQuestion(sub);
        if (question) questions.push(withContainers ? { ...question, container: sub, docRef: doc } : question);
      });
      return true;
    };

    // Helper to find title
    const getTitleFrom = (root) => {
      const node = root.querySelector('.Zy_TItle .fontLabel, .Zy_Title .fontLabel, .newZy_TItle .fontLabel, .newZy_Title .fontLabel')
        || root.querySelector('.Zy_TItle, .Zy_Title, .newZy_TItle, .newZy_Title');
      return QuestionContainers.withImageLinks(this.normalizeText(node?.textContent || ''), QuestionContainers.stemRoot(root));
    };

    // Some saved homework pages use one outer .TiMu around several modern
    // .singleQuesId questions. That wrapper is a page section, not a question.
    const containers = Array.from(doc.querySelectorAll('.TiMu')).filter(box =>
      !box.matches(modernQuestionSelector) && !box.querySelector(modernQuestionSelector));
    if (containers.length > 0) {
      containers.forEach(box => {
        if (addSubQuestions(box)) return;
        const title = getTitleFrom(box);
        if (!title) return;

        const ul = box.querySelector('ul.Zy_ulTop.w-top.fl');
        const lis = ul ? Array.from(ul.querySelectorAll(':scope > li')) : [];

        const options = lis.map((li, idx) => {
          const p = li.querySelector('p') || li.querySelector('a') || li;
          const text = QuestionContainers.withImageLinks(this.normalizeText(p?.textContent || ''), li);
          return `${String.fromCharCode(65 + idx)}. ${text}`;
        }).filter(Boolean);

        questions.push({ title, options: this.sortOptions(options), type: this.detectType(box, options),
          ...(withContainers ? { container: box, docRef: doc } : {}) });
      });
    }

    const modernContainers = Array.from(doc.querySelectorAll(modernQuestionSelector));
    modernContainers.forEach(container => {
      if (addSubQuestions(container)) return;
      // Legacy wrappers were already read through their inner TiMu. Adding
      // image-only titles must not count the enclosing wrapper a second time.
      if (container.querySelector('.TiMu')) return;
      const question = this.parseModernQuestion(container);
      if (question) questions.push(withContainers ? { ...question, container, docRef: doc } : question);
    });

    // Fallback if no containers found
    if (questions.length === 0) {
      this.extractTitlesFallback(doc).forEach(t => questions.push({ title: t, options: [], type: 'other' }));
    }

    return questions;
  },

  // Legacy fallback
  extractTitlesFallback(doc) {
    const primary = ['.Zy_TItle .fontLabel', '.Zy_Title .fontLabel', '.newZy_TItle .fontLabel', '.newZy_Title .fontLabel',
      '.TiMu .Zy_TItle .fontLabel', '.TiMu .Zy_Title .fontLabel'];
    const fallback = ['.Zy_TItle', '.Zy_Title', '.newZy_TItle', '.newZy_Title', '.TiMu .Zy_TItle', '.TiMu .Zy_Title'];
    const set = new Set();

    primary.forEach(sel => doc.querySelectorAll(sel).forEach(n => {
      const text = QuestionContainers.withImageLinks(this.normalizeText(n.textContent || ''), n);
      if (text) set.add(text);
    }));

    if (set.size === 0) {
      fallback.forEach(sel => doc.querySelectorAll(sel).forEach(n => {
        const text = QuestionContainers.withImageLinks(this.normalizeText(n.textContent || ''), n);
        if (text) set.add(text);
      }));
    }

    return Array.from(set);
  }
};
