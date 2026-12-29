// HomeworkExtractor - Extracts questions from homework pages
const HomeworkExtractor = {
  // Check if current page is supported
  canHandle(url) {
    return ['/mycourse/studentstudy', '/work/dowork', '/work/mooc/', '/work/doHomeWorkNew', 'knowledge/cards']
      .some(path => url.includes(path));
  },

  normalizeText(value = '') {
    return value.replace(/\s+/g, ' ').trim();
  },

  parseQuizQuestion(container) {
    // Rich text can sit beside the question-name paragraph after HTML parsing.
    const stem = container.cloneNode(true);
    stem.querySelectorAll('.option-list, script, style').forEach(node => node.remove());
    const title = QuestionContainers.text(stem);
    if (!title) return null;

    const options = Array.from(container.querySelectorAll('.option-list > li'),
      (row, index) => QuestionContainers.optionText(row, index)).filter(Boolean);
    const label = container.querySelector('.question-name .grey-text')?.textContent || '';
    const type = label.includes('多选') || container.classList.contains('multiple-choice') ? 'multiple_choice' :
      /单选|判断/.test(label) || container.classList.contains('single-choice') ? 'single_choice' : 'other';
    const questionKey = QuestionKey.from({ container, docRef: container.ownerDocument });
    return { title, options, type, questionKey, images: QuestionContainers.images(container) };
  },

  extract(doc = document, withContainers = false, parser) {
    const questions = Array.from(doc.querySelectorAll('.left-question-list .question-item'),
      node => this.parseQuizQuestion(node) || { title: '' });
    questions.push(...QuestionContainers.extract(doc, withContainers, parser));
    if (questions.length) return questions;
    return this.extractTitlesFallback(doc).map(title => ({ title, options: [], type: 'other' }));
  },

  // Legacy fallback
  extractTitlesFallback(doc) {
    const primary = ['.Zy_TItle .fontLabel', '.Zy_Title .fontLabel', '.newZy_TItle .fontLabel', '.newZy_Title .fontLabel',
      '.TiMu .Zy_TItle .fontLabel', '.TiMu .Zy_Title .fontLabel'];
    const fallback = ['.Zy_TItle', '.Zy_Title', '.newZy_TItle', '.newZy_Title', '.TiMu .Zy_TItle', '.TiMu .Zy_Title'];
    const set = new Set();

    primary.forEach(sel => doc.querySelectorAll(sel).forEach(n => {
      const text = QuestionContainers.text(n);
      if (text) set.add(text);
    }));

    if (set.size === 0) {
      fallback.forEach(sel => doc.querySelectorAll(sel).forEach(n => {
        const text = QuestionContainers.text(n);
        if (text) set.add(text);
      }));
    }

    return Array.from(set);
  }
};
