// CopyEnabler - Font decryption module

const CopyEnabler = {
  readyPromise: null,

  ready() {
    if (!document.querySelector('.font-cxsecret')) return Promise.resolve();
    if (!this.readyPromise) this.readyPromise = this.run().finally(() => { this.readyPromise = null; });
    return this.readyPromise;
  },

  decrypt() { return this.ready(); },

  async run() {
    const style = this.findStyleContaining('font-cxsecret');
    const encoded = style?.textContent.match(/base64,([a-zA-Z0-9+/=\s]+)/)?.[1];
    if (!encoded) throw new Error('未找到加密字体数据');
    const font = FontReader.parse(this.base64ToUint8Array(encoded));
    const response = await fetch(chrome.runtime.getURL('assets/table.json'));
    if (!response.ok) throw new Error('字体映射表加载失败');
    const table = await response.json();
    const chars = new Set();
    for (const element of document.querySelectorAll('.font-cxsecret')) {
      for (const char of element.textContent) if (/[\u4e00-\u9fa5]/.test(char)) chars.add(char.charCodeAt(0));
    }
    const charMap = this.createCharMap(font, table, chars);
    if (chars.size && !Object.keys(charMap).length) throw new Error('无法识别加密字体');
    const count = this.replaceEncryptedText(charMap);
    if (count) GlobalLogger.success(`已解密 ${count} 处文本`);
  },

  // Find style element containing text
  findStyleContaining(text) {
    return Array.from(document.querySelectorAll('style')).find(s => s.textContent.includes(text)) || null;
  },

  // Convert base64 to Uint8Array
  base64ToUint8Array(base64) {
    if (base64.length > Math.ceil(FontReader.maxBytes / 3) * 4) throw new Error('字体文件过大');
    return Uint8Array.from(window.atob(base64), char => char.charCodeAt(0));
  },

  // Create char mapping from font and table
  createCharMap(font, table, chars) {
    const charMap = {};
    let remaining = 2000000;
    for (const i of chars) {
      const glyph = Typr.U.codeToGlyph(font, i);
      if (!glyph) continue;
      const path = FontReader.path(font, glyph);
      remaining -= path.crds.length + path.cmds.length;
      if (remaining < 0) throw new Error('字体轮廓过于复杂');
      const pathHash = md5(JSON.stringify(path)).slice(24);
      if (table[pathHash]) {
        charMap[String.fromCharCode(i)] = String.fromCharCode(table[pathHash]);
      } else {
        throw new Error('字体映射不完整，无法读取全部题目');
      }
    }
    return charMap;
  },

  // Replace encrypted text in elements
  replaceEncryptedText(charMap) {
    const elements = document.querySelectorAll('.font-cxsecret');
    let count = 0;
    for (const element of elements) {
      if (!element.parentElement?.closest('.font-cxsecret')) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode());) {
          if (node.parentElement.closest('script, style, textarea')) continue;
          node.data = node.data.replace(/[\u4e00-\u9fa5]/g, char => charMap[char] || char);
        }
        count++;
      }
    }
    for (const element of elements) element.classList.remove('font-cxsecret');
    return count;
  }
};
