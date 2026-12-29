// Locate actual questions before parsing titles or answer controls.
const QuestionContainers = {
  find(doc = document) {
    const selector = '.singleQuesId, .TiMu, .questionLi, .reading_answer, .readCompreHensionItem';
    // The innermost container owns the controls. The outer passage provides context.
    return Array.from(doc.querySelectorAll(selector)).filter(node => !node.querySelector(selector));
  },

  extract(doc, withContainers, parser = (node, doc) => AIAnswerCore.parseQuestionContainer(node, doc, '')) {
    return this.find(doc).map(node => {
      const question = parser(node, doc);
      if (!question) return withContainers ? { title: '', container: node, docRef: doc } : { title: '' };
      return withContainers ? question : QuestionSnapshot.question(question);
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
      current = current.parentElement?.closest('.readComprehensionQues, .singleQuesId, .questionLi, .TiMu');
    }
    if (!node) return '';
    return 'passage:' + QuestionKey.identity(node);
  },

  subquestionId(container, parent, parentId, number) {
    const itemId = container.getAttribute('itemid');
    if (itemId || !this.isSubquestion(container)) return itemId || '';
    const direct = container.getAttribute('qid') || container.querySelector('[itemid]')?.getAttribute('itemid');
    if (direct) return direct;
    for (const field of container.querySelectorAll('input[type="hidden"]')) {
      const id = /^answer(\d+)$/.exec(field.name) || /^answer(\d+)$/.exec(field.id);
      if (id) return id[1];
    }
    const siblings = (parent || container.ownerDocument).querySelectorAll('.reading_answer, .readCompreHensionItem');
    const ordinal = Array.from(siblings).indexOf(container) + 1;
    return (parentId || 'document') + '#' + ((parent && number) || ordinal);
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
    return container.getAttribute('typename') || container.querySelector('.read_type, h3 .colorShallow, .newZy_TItle, .newZy_Title, .Zy_TItle, .Zy_Title')?.textContent || '';
  },

  stemRoot(container) {
    // Saved and live homework pages place rich question content beside the h3.
    // Keep the entire question region, excluding child questions and answer UI.
    const clone = container.cloneNode(true);
    clone.querySelectorAll('.readComprehensionQues, .reading_answer, .readCompreHensionItem, .stem_answer, .stem_answer2, .Answer, .Zy_ulTop, .Zy_ulTk, .blankItemDiv, .matching, .selectBox, .edui-editor, .InpDIV, input, textarea, iframe, button, script, style')
      .forEach(node => node.remove());
    this.optionNodes(clone).forEach(node => node.remove());
    clone.querySelectorAll('.lineCt, .firstUlList, .secondUlList, .thirdUlList').forEach(node => node.remove());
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
    const links = (Array.isArray(root) ? root : this.images(root)).filter(image => {
      if (seen.has(image.url) || text.includes(image.url)) return false;
      seen.add(image.url);
      return true;
    }).map(image => `![题目图片](<${image.url}>)`);
    return [text.trim(), ...links].filter(Boolean).join('\n');
  },

  stripTitleNumber(text) {
    // A bare number is a prefix only next to a type label. Keep IPs and decimals.
    return text.replace(/^(?:\d+[.、．](?!\d)|[（(]\d+[）)]|\d+\s*(?=[【[(（](?:单选|多选|判断|填空|简答|连线|排序|编程|阅读|计算|论述)))\s*/, '');
  },

  text(root, stripNumber = true) {
    if (!root) return '';
    const clone = root.cloneNode(true);
    clone.querySelectorAll('script, style, .read_type').forEach(node => node.remove());
    if (stripNumber) {
      const index = clone.querySelector('.index, .question-number, .question-num, .Zy_TItle > i.fl, .Zy_Title > i.fl');
      if (index && /^\d+[.、．]?$/.test(index.textContent.trim())) index.remove();
    }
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
    const text = (clone.textContent || '').replace(/[\t\r ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
      .trim();
    return stripNumber ? this.stripTitleNumber(text) : text;
  },

  describe(container) {
    const root = this.stemRoot(container);
    const parent = this.subquestionParent(container);
    const parentId = parent?.matches('.readComprehensionQues') && !parent.id && !parent.getAttribute('qid')
      ? `${this.stableId(parent)}/${QuestionKey.identity(parent)}` : this.stableId(parent);
    const parentRoot = parent ? this.stemRoot(parent) : null;
    const number = this.subquestionNumber(container);
    const optionRoots = [...this.optionNodes(container), ...container.querySelectorAll('.lineCt, .firstUlList > li:not(.groupTitile), .secondUlList > li:not(.groupTitile), .stem_answer > .clearfix')];
    const examContainer = container.closest('.singleQuesId[id^="sigleQuestionDiv_"]');
    return {
      title: this.text(root),
      parentTitle: parentRoot ? this.text(parentRoot) : '',
      parentId,
      subquestionId: this.subquestionId(container, parent, parentId, number),
      subquestionNumber: number,
      images: [...this.images(root), ...optionRoots.flatMap(node => this.images(node))],
      parentImages: this.images(parentRoot),
      examContainer,
      examContainerId: examContainer?.id || ''
    };
  },

  optionMarker(node) {
    return node.querySelector('.num_option, .num_option_dx, .option-letter, span[data]');
  },

  optionLetter(node, index) {
    const marker = this.optionMarker(node)?.textContent || '';
    return marker.trim().match(/^([A-Z])(?:[.、．\s]|$)/i)?.[1].toUpperCase() || String.fromCharCode(65 + index);
  },

  optionText(node, index) {
    const letter = this.optionLetter(node, index);
    const body = (node.querySelector('.answer_p') || node).cloneNode(true);
    const marker = this.optionMarker(body);
    if (marker && /^[A-Z][.、．]?$/i.test(marker.textContent.trim())) marker.remove();
    let text = this.text(body, false);
    // Some legacy rows use a plain standalone letter instead of a marker element.
    if (text[0]?.toUpperCase() === letter) text = text.replace(/^[A-Z](?:[.、．]|\n)\s*/i, '');
    const content = this.withImageLinks(text, node);
    return content ? `${letter}. ${content}` : '';
  },

  options(container) {
    return this.optionNodes(container).map((node, index) => this.optionText(node, index)).filter(Boolean);
  }
};
