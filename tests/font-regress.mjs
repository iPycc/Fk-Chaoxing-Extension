import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(process.argv[2] || '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const context = vm.createContext({ TextDecoder });
context.window = context;
const library = read('assets/TyprMd5.js').split(/\r?\n/);
for (const prefix of ['var Typr =', 'Typr.U =']) {
  vm.runInContext(library.find(line => line.startsWith(prefix)), context);
}
const reader = vm.runInContext(read('modules/FontReader.js') + '\nFontReader', context);
const { Typr } = context;

function fontBytes(tables) {
  const entries = Object.entries(tables);
  let start = 12 + entries.length * 16;
  const bytes = Buffer.alloc(start + entries.reduce((sum, [, data]) => sum + data.length, 0));
  bytes.writeUInt32BE(0x10000);
  bytes.writeUInt16BE(entries.length, 4);
  entries.forEach(([tag, data], i) => {
    const pos = 12 + i * 16;
    bytes.write(tag, pos);
    bytes.writeUInt32BE(start, pos + 8);
    bytes.writeUInt32BE(data.length, pos + 12);
    bytes.set(data, start);
    start += data.length;
  });
  return bytes;
}

// Format 0 maps A to a triangle and B to a self-referencing composite.
const cmap = Buffer.alloc(274);
cmap.set([0, 0, 0, 1, 0, 3, 0, 1, 0, 0, 0, 12, 0, 0, 1, 6]);
cmap.set([1, 2], 18 + 65);
const maxp = [0, 1, 0, 0, 0, 3];
const tables = {
  maxp, cmap, head: Buffer.alloc(54), loca: [0, 0, 0, 0, 0, 10, 0, 18],
  glyf: [
    0, 1, 0, 0, 0, 0, 0, 10, 0, 10, 0, 2, 0, 0, 49, 51, 39, 10, 10, 10,
    255, 255, 0, 0, 0, 0, 0, 10, 0, 10, 0, 2, 0, 2, 0, 0
  ]
};
const damaged = /字体数据损坏或超出解析限制/;
const bytes = fontBytes(tables);
assert.throws(() => reader.parse(bytes.subarray(0, 11)), damaged);
assert.throws(() => reader.parse(bytes.subarray(0, -1)), damaged);
assert.throws(() => reader.parse(fontBytes({ ...tables, cmap: [0, 0, 0, 0] })), damaged);

for (const format of [4, 12]) {
  const emptyMap = Buffer.from(cmap);
  emptyMap.writeUInt16BE(format, 12);
  if (format === 12) emptyMap.writeUInt32BE(16, 16);
  assert.throws(() => reader.parse(fontBytes({ ...tables, cmap: emptyMap })), damaged);
}
const cff = Typr.T.CFF;
const { readIndex, readDict, readCharset } = cff;
const truncated = fontBytes({ maxp, cmap, 'CFF ': [1, 0, 4, 1, 0, 1, 1, 1] });
assert.throws(() => reader.parse(truncated), damaged);
for (const [key, fn] of Object.entries({ readIndex, readDict, readCharset })) assert.equal(cff[key], fn);

const font = reader.parse(bytes);
assert.equal(Typr.U.codeToGlyph(font, 65), 1);
const { _drawGlyf, _drawCFF } = Typr.U;
assert.throws(() => reader.path(font, 2), damaged);
assert.equal(Typr.U._drawGlyf, _drawGlyf);
assert.equal(Typr.U._drawCFF, _drawCFF);
assert.equal(reader.path(font, 0).cmds.length, 0);
assert.equal(reader.path(font, 1).cmds.join(''), 'MLLLZ');
