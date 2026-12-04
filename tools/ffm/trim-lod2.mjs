// keeps only LoD2 buildings with pitched roofs (flat ones are drawn as blocks with the LoD2 height)
import fs from 'node:fs';
import zlib from 'node:zlib';
const [inp, out] = process.argv.slice(2);
const b = zlib.gunzipSync(fs.readFileSync(inp));
let o = 4; const n = b.readUInt32LE(0); const keep = []; let kept = 0, verts = 0;
for (let i = 0; i < n; i++) {
  const s0 = o, ns = b.readUInt16LE(o + 12); o += 14;
  let flat = true, v = 0;
  for (let k = 0; k < ns; k++) {
    const type = b.readUInt8(o), nv = b.readUInt16LE(o + 1); o += 3;
    let a = Infinity, c = -Infinity;
    for (let q = 0; q < nv; q++) { const z = b.readInt16LE(o + 4); a = Math.min(a, z); c = Math.max(c, z); o += 6; }
    if (type === 1 && c - a > 4) flat = false;
    v += nv;
  }
  if (!flat && b.readInt32LE(s0) >= 0) { keep.push(b.subarray(s0, o)); kept++; verts += v; }
}
const hdr = Buffer.alloc(4); hdr.writeUInt32LE(kept);
const gz = zlib.gzipSync(Buffer.concat([hdr, ...keep]), { level: 9 });
fs.writeFileSync(out, gz);
console.log(`kept ${kept}/${n} pitched-roof buildings, ${verts} vertices, ${(gz.length / 1e6).toFixed(2)} MB`);
