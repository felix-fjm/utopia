// shared reader for the full lod2.bin(.gz) written by lod2.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
export function readLod2(file) {
  let b = fs.readFileSync(file); if (b[0] === 0x1f) b = zlib.gunzipSync(b);
  let o = 4; const n = b.readUInt32LE(0); const out = [];
  for (let i = 0; i < n; i++) {
    const ai = b.readInt32LE(o), ax = b.readInt32LE(o + 4), ay = b.readInt32LE(o + 8), ns = b.readUInt16LE(o + 12); o += 14;
    const surf = [];
    for (let k = 0; k < ns; k++) {
      const type = b.readUInt8(o), nv = b.readUInt16LE(o + 1); o += 3;
      const p = [];
      for (let q = 0; q < nv; q++) { p.push([(ax + b.readInt16LE(o)) / 10, (ay + b.readInt16LE(o + 2)) / 10, b.readInt16LE(o + 4) / 10]); o += 6; }
      surf.push({ type, p });
    }
    out.push({ ai, cx: ax / 10, cy: ay / 10, surf });
  }
  return out;
}
