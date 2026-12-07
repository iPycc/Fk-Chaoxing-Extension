// Locate actual questions before parsing titles or answer controls.
const QuestionContainers = {
  find(doc = document) {
    const candidates = Array.from(doc.querySelectorAll('.singleQuesId, .TiMu, .questionLi, .reading_answer, .readCompreHensionItem'));
    return candidates.filter(container => {
      if (!container.isConnected) return false;
      // A combined question contributes context; only its leaf questions own answers.
      if (Array.from(container.querySelectorAll('.singleQuesId, .TiMu, .questionLi, .reading_answer, .readCompreHensionItem'))
        .some(child => this.hasTitle(child))) return false;
      return this.hasTitle(container);
    });
  },

  isSubquestion(container) {
    return Boolean(container?.classList?.contains('reading_answer') || container?.classList?.contains('readCompreHensionItem'));
  },

  subquestionParent(container) {
    if (!this.isSubquestion(container)) return null;
    // Prefer the passage wrapper so its shared text survives; fall back to the
    // owning question when the page nests sub-questions directly.
    return container.parentElement?.closest('.readComprehensionQues, .singleQuesId, .questionLi, .TiMu') || null;
  },

  // Identity of the owning big question, independent of transient answer state.
  stableId(node) {
    let current = node;
    while (current) {
      const direct = current.id || current.getAttribute?.('itemid') || current.getAttribute?.('qid');
      if (direct) return direct;
      // TiMu[data] is a type on .TiMu but an ID on .singleQuesId.
      if (current.classList?.contains('singleQuesId') && current.getAttribute('data')) return current.getAttribute('data');
      const hidden = current.querySelector?.('input[type="hidden"][name^="answer"], input[type="hidden"][id^="answer"]');
      const platform = (hidden?.name || hidden?.id || '').replace(/^answer/, '');
      if (platform) return platform;
      current = current.parentElement?.closest('.readComprehensionQues, .singleQuesId, .questionLi, .TiMu');
    }
    return '';
  },

  hash(value = '') {
    let hash = 2166136261;
    for (const char of String(value)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0).toString(36);
  },

  subquestionNumber(container) {
    if (!this.isSubquestion(container)) return '';
    return (container.querySelector('.index, .reader_answer_tit')?.textContent || '').trim().match(/^[（(]?(\d+)/)?.[1] || '';
  },

  titleRoot(container) {
    const selectors = '.reader_answer_tit, .Zy_TItle, .Zy_Title, .newZy_TItle, .newZy_Title, h3.mark_name, h3, .clearfix';
    // A title belongs to this container only; a parent passage title must not
    // leak into a sub-question.
    return Array.from(container.querySelectorAll(selectors))
      .find(node => node.closest('.reading_answer, .readCompreHensionItem, .singleQuesId, .questionLi, .TiMu') === container) || null;
  },

  typeLabel(container) {
    return container.getAttribute('typename') || container.querySelector('.read_type, h3 .colorShallow, .newZy_TItle, .newZy_Title')?.textContent || '';
  },

  stemRoot(container) {
    // Saved and live homework pages place rich question content beside the h3.
    // Keep the entire question region, excluding child questions and answer UI.
    const clone = container.cloneNode(true);
    clone.querySelectorAll('.readComprehensionQues, .reading_answer, .readCompreHensionItem, .stem_answer, .stem_answer2, .Answer, .Zy_ulTop, .Zy_ulTk, .blankItemDiv, .matching, .selectBox, .edui-editor, .InpDIV, input, textarea, iframe, button, script, style')
      .forEach(node => node.remove());
    this.optionNodes(clone).forEach(node => node.remove());
    return clone;
  },

  optionNodes(container) {
    // Single-choice rows can omit answerBg/hoverDiv or sit outside stem_answer.
    // Use the actual choice marker to find its row before falling back to layout.
    const markers = Array.from(container.querySelectorAll('.num_option, .num_option_dx'));
    const rows = markers.map(marker => {
      // The marker itself can carry qid; start from its parent to keep the answer text.
      const row = marker.parentElement?.closest('.answerBg, .hoverDiv, [qid], li, .clearfix') || marker.parentElement;
      return row !== container && container.contains(row) &&
        row.closest('.reading_answer, .readCompreHensionItem, .singleQuesId, .questionLi, .TiMu') === container ? row : null;
    }).filter(Boolean);
    if (rows.length) return [...new Set(rows)];
    return Array.from(container.querySelectorAll('.stem_answer .answerBg, .stem_answer2 .answerBg, .stem_answer .hoverDiv, .stem_answer2 .hoverDiv, ul.Zy_ulTop li, .stem_answer li'))
      .filter(node => !node.parentElement?.closest('.answerBg, .hoverDiv, ul.Zy_ulTop li, .stem_answer li'));
  },

  imageUrl(image) {
    const source = image.getAttribute('data-original') || image.getAttribute('data-src') || image.getAttribute('src');
    if (!source) return '';
    try {
      const url = new URL(source, image.ownerDocument.baseURI);
      return ['http:', 'https:'].includes(url.protocol) || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(source) ? url.href : '';
    } catch (_) { return ''; }
  },

  images(root) {
    return root ? Array.from(root.querySelectorAll('img')).map(image => ({
      url: this.imageUrl(image), alt: image.getAttribute('alt') || '题目图片'
    })).filter(image => image.url) : [];
  },

  withImageLinks(text = '', root) {
    const seen = new Set();
    const links = this.images(root).filter(image => {
      if (seen.has(image.url) || text.includes(image.url)) return false;
      seen.add(image.url);
      return true;
    }).map(image => `![题目图片](<${image.url}>)`);
    return [text.trim(), ...links].filter(Boolean).join('\n');
  },

  text(root) {
    if (!root) return '';
    const clone = root.cloneNode(true);
    clone.querySelectorAll('script, style, .read_type').forEach(node => node.remove());
    clone.querySelectorAll('.colorShallow').forEach(node => {
      if (/^[（(]?(?:单选题|多选题|判断题|填空题|简答题|排序题|连线题)[）)]?$/.test(node.textContent.trim())) node.remove();
    });
    const originalImages = Array.from(root.querySelectorAll('img'));
    clone.querySelectorAll('img').forEach((image, index) => {
      const url = this.imageUrl(originalImages[index]);
      image.replaceWith(clone.ownerDocument.createTextNode(url ? `\n![题目图片](<${url}>)\n` : '\n[题目图片地址不可用]\n'));
    });
    clone.querySelectorAll('br').forEach(node => node.replaceWith(clone.ownerDocument.createTextNode('\n')));
    clone.querySelectorAll('td, th').forEach(node => node.append(clone.ownerDocument.createTextNode(' | ')));
    clone.querySelectorAll('p, div, li, pre, tr').forEach(node => node.append(clone.ownerDocument.createTextNode('\n')));
    return (clone.textContent || '').replace(/[\t\r ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
      .trim().replace(/^(?:\d+[.、．]|[（(]\d+[）)])\s*/, '');
  },

  describe(container) {
    const root = this.stemRoot(container);
    const isSub = this.isSubquestion(container);
    const parent = this.subquestionParent(container);
    const parentRoot = parent ? this.stemRoot(parent) : null;
    const number = this.subquestionNumber(container);
    const parentKey = isSub ? this.stableId(parent) || (function () {
      const text = QuestionContainers.text(parentRoot);
      const images = JSON.stringify(QuestionContainers.images(parentRoot));
      const documentRoot = parent?.ownerDocument;
      const ordinal = documentRoot
        ? Array.from(documentRoot.querySelectorAll('.readComprehensionQues, .singleQuesId, .questionLi, .TiMu')).indexOf(parent) + 1
        : 0;
      return `p${QuestionContainers.hash(`${text}\n${images}`)}#${ordinal}`;
    })() : '';
    const optionRoots = [...this.optionNodes(container), ...container.querySelectorAll('.lineCt, .firstUlList > li:not(.groupTitile), .secondUlList > li:not(.groupTitile), .stem_answer > .clearfix')];
    const examContainer = container.closest('.singleQuesId[id^="sigleQuestionDiv_"]');
    return {
      title: this.text(root),
      parentTitle: parentRoot ? this.text(parentRoot) : '',
      parentId: parent ? this.stableId(parent) : '',
      // Reading sub-questions have no itemid/qid; judge sub-questions even have
      // an empty hidden answer name. Fall back through itemid, hidden field and
      // a parent-scoped number so repeats across passages stay unique.
      subquestionId: (function () {
        const direct = container.getAttribute('itemid')
          || container.querySelector('[itemid]')?.getAttribute('itemid') || '';
        if (direct) return direct;
        if (!isSub) return '';
        const hidden = container.querySelector('input[type="hidden"][name^="answer"], input[type="hidden"][id^="answer"]');
        const platform = (hidden?.name || hidden?.id || '').replace(/^answer/, '');
        if (platform) return platform;
        const ordinal = Array.from(parent.querySelectorAll('.reading_answer, .readCompreHensionItem')).indexOf(container) + 1;
        return `${parentKey}#${number || ordinal}`;
      })(),
      subquestionNumber: number,
      images: [...this.images(root), ...optionRoots.flatMap(node => this.images(node))],
      parentImages: this.images(parentRoot),
      examContainer,
      examContainerId: examContainer?.id || ''
    };
  },

  sameContext(left, right) {
    return ['parentTitle', 'parentId', 'subquestionId', 'images', 'parentImages', 'examContainerId']
      .every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
  },

  options(container) {
    return this.optionNodes(container)
      .map((node, index) => {
        const marker = node.querySelector('.num_option, .num_option_dx, :scope > span[data]')?.textContent || '';
        const letter = marker.match(/[A-Z]/i)?.[0]?.toUpperCase() || String.fromCharCode(65 + index);
        const text = this.text(node.querySelector('.answer_p') || node).replace(/^[A-Z][.、．]\s*/i, '');
        return text ? `${letter}. ${text}` : '';
      }).filter(Boolean);
  },

  hasTitle(container) {
    const title = this.titleRoot(container);
    return Boolean(title && (title.textContent?.trim() || title.querySelector('img')));
  }
};
