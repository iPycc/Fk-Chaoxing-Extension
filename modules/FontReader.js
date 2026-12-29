// Only decode the tables used for glyph lookup. Keep the bundled library unchanged.
const FontReader = {
  maxBytes: 8 * 1024 * 1024,
  check(valid) {
    if (!valid) throw new Error('字体数据损坏或超出解析限制');
  },
  parse(bytes) {
    this.check(bytes.length >= 12 && bytes.length <= this.maxBytes);
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const collection = data.getUint32(0) === 0x74746366;
    if (collection) {
      const count = data.getUint32(8);
      this.check(count > 0 && count <= 64 && 12 + count * 4 <= bytes.length);
    }
    // Only the first font of a collection is used by the page.
    const offset = collection ? data.getUint32(12) : 0;
    const count = data.getUint16(offset + 4);
    this.check(count > 0 && count <= 128 && offset + 12 + 16 * count <= bytes.length);
    const tables = new Map();
    for (let i = 0; i < count; i++) {
      const pos = offset + 12 + i * 16;
      const tag = String.fromCharCode(...bytes.subarray(pos, pos + 4));
      const start = data.getUint32(pos + 8), length = data.getUint32(pos + 12);
      this.check(!tables.has(tag) && start + length <= bytes.length);
      tables.set(tag, new DataView(bytes.buffer, bytes.byteOffset + start, length));
    }
    const cmap = tables.get('cmap'), maxp = tables.get('maxp');
    this.check(cmap && maxp);
    const numGlyphs = maxp.getUint16(4);
    this.check(numGlyphs > 0);
    this.checkMap(cmap);
    const font = { _data: bytes, _offset: offset, maxp: { numGlyphs },
      cmap: Typr.T.cmap.parseTab(bytes, cmap.byteOffset, cmap.byteLength) };
    const cff = tables.get('CFF ');
    if (cff) {
      font['CFF '] = this.parseCff(bytes, cff);
      this.check(font['CFF '].CharStrings?.length === numGlyphs);
    } else {
      const head = tables.get('head'), loca = tables.get('loca'), glyf = tables.get('glyf');
      this.check(head && loca && glyf);
      const format = head.getInt16(50);
      this.check((format === 0 || format === 1) && (numGlyphs + 1) * (format ? 4 : 2) <= loca.byteLength);
      font.head = { indexToLocFormat: format };
      font.loca = Typr.T.loca.parseTab(bytes, loca.byteOffset - bytes.byteOffset, loca.byteLength, font);
      this.check(font.loca.every((value, i) => value <= glyf.byteLength && (!i || value >= font.loca[i - 1])));
      font.glyf = new Array(numGlyphs);
      font.glyphData = glyf;
    }
    return font;
  },
  checkMap(view) {
    const count = view.getUint16(2);
    this.check(count > 0 && count <= 64 && 4 + count * 8 <= view.byteLength);
    let total = 0;
    const offsets = new Set();
    for (let i = 0; i < count; i++) {
      const pos = view.getUint32(8 + i * 8);
      if (offsets.has(pos)) continue;
      offsets.add(pos);
      const format = view.getUint16(pos);
      if (![0, 4, 6, 12].includes(format)) continue;
      const length = format === 12 ? view.getUint32(pos + 4) : view.getUint16(pos + 2);
      total += length;
      this.check(pos + length <= view.byteLength && total <= this.maxBytes);
      if (format === 12) {
        const groups = view.getUint32(pos + 12);
        this.check(groups > 0 && groups <= 65536 && 16 + groups * 12 <= length);
      } else if (format === 4) {
        const segments = view.getUint16(pos + 6);
        this.check(segments > 0 && segments % 2 === 0 && 16 + segments * 4 <= length);
      } else if (format === 6) this.check(10 + 2 * view.getUint16(pos + 8) <= length);
      else this.check(length >= 262);
    }
  },
  parseCff(bytes, view) {
    const lib = Typr.T.CFF;
    const { readIndex, readDict, readCharset } = lib;
    let remaining = 262144;
    // The library invokes these readers synchronously via Typr.T.CFF.
    try {
      lib.readIndex = (data, pos, offsets) => {
        this.check(Number.isInteger(pos) && pos >= 0 && pos + 2 <= data.length);
        const count = Typr.B.readUshort(data, pos);
        if (count === 0) { offsets.push(1); return pos + 1; }
        const width = data[pos + 2];
        remaining -= count;
        this.check(remaining >= 0 && width >= 1 && width <= 4 && pos + 3 + (count + 1) * width <= data.length);
        const start = readIndex(data, pos, offsets);
        this.check(offsets[0] === 1 && offsets.every((offset, i) =>
          start + offset <= data.length && (!i || offset >= offsets[i - 1])));
        return start;
      };
      lib.readDict = (data, start, end) => {
        this.check(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start &&
          end <= data.length && end - start <= 65536);
        remaining -= end - start;
        this.check(remaining >= 0);
        for (let i = start; i < end;) {
          const op = data[i++];
          if (op === 30) {
            let digits = 0;
            do { this.check(i < end && ++digits <= 64); } while ((data[i++] & 15) !== 15);
          } else if (op === 28) i += 2;
          else if (op === 29 || op === 255) i += 4;
          else if (op === 12 || op >= 247) i++;
          this.check(i <= end);
        }
        return readDict(data, start, end);
      };
      lib.readCharset = (data, pos, count) => {
        this.check(Number.isInteger(pos) && pos >= 0 && pos < data.length && count > 0 && count <= 65535);
        const format = data[pos++], names = ['.notdef'];
        this.check(format <= 2);
        while (names.length < count) {
          this.check(pos + 2 + format <= data.length);
          const first = Typr.B.readUshort(data, pos);
          pos += 2;
          const extra = format === 0 ? 0 : format === 1 ? data[pos] : Typr.B.readUshort(data, pos);
          pos += format;
          this.check(names.length + extra < count);
          for (let i = 0; i <= extra; i++) names.push(first + i);
        }
        return names;
      };
      return lib.parseTab(bytes, view.byteOffset, view.byteLength);
    } finally { Object.assign(lib, { readIndex, readDict, readCharset }); }
  },
  checkGlyph(font, id) {
    this.check(Number.isInteger(id) && id >= 0 && id < font.maxp.numGlyphs);
    const start = font.loca[id], size = font.loca[id + 1] - start;
    if (!size) return 0;
    const data = new DataView(font.glyphData.buffer, font.glyphData.byteOffset + start, size);
    const contours = data.getInt16(0);
    let pos = 10;
    if (contours > 0) {
      this.check(contours <= 2048);
      let points = 0;
      for (let i = 0; i < contours; i++, pos += 2) {
        const next = data.getUint16(pos) + 1;
        this.check(next > points && next <= 16384);
        points = next;
      }
      pos += 2 + data.getUint16(pos);
      let coords = 0;
      for (let i = 0; i < points;) {
        const flags = data.getUint8(pos++);
        const repeat = flags & 8 ? 1 + data.getUint8(pos++) : 1;
        i += repeat;
        this.check(i <= points);
        coords += repeat * ((flags & 2 ? 1 : flags & 16 ? 0 : 2) + (flags & 4 ? 1 : flags & 32 ? 0 : 2));
      }
      this.check(pos + coords <= size);
      return points;
    }
    if (!contours) return 0;
    let flags, parts = 0;
    do {
      flags = data.getUint16(pos);
      this.check(++parts <= 256 && data.getUint16(pos + 2) < font.maxp.numGlyphs);
      pos += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0);
    } while (flags & 32);
    if (flags & 256) pos += 2 + data.getUint16(pos);
    this.check(pos <= size);
    return parts;
  },
  path(font, id) {
    const lib = Typr.U, { _drawGlyf, _drawCFF } = lib;
    let depth = 0, budget = 32768;
    const enter = cost => {
      budget -= cost + 1;
      this.check(++depth <= 24 && budget >= 0);
    };
    try {
      lib._drawGlyf = (index, source, output) => {
        const cost = this.checkGlyph(source, index);
        if (!cost) return;
        enter(cost);
        _drawGlyf(index, source, output);
        depth--;
      };
      lib._drawCFF = (code, ...args) => {
        this.check(code);
        enter(code.length);
        _drawCFF(code, ...args);
        depth--;
      };
      return lib.glyphToPath(font, id);
    } finally { Object.assign(lib, { _drawGlyf, _drawCFF }); }
  }
};
