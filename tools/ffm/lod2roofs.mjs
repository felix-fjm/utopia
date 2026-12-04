// Kataster-Stadt, stage 3 (local): LoD2 becomes the building geometry.
//  input : full LoD2 binary from tools/ffm/lod2.mjs (roof + wall surfaces) and the ALKIS kataster.json of stage 1
//  output: lod2r.bin.gz (roof polygons only – walls are rebuilt in the client by extruding roof edges to the ground)
//          kataster.json with b[i][6] = 1 for ALKIS footprints that have no LoD2 building (underground / gone)
// usage: node tools/ffm/lod2roofs.mjs <lod2.bin.gz> <alkis kataster.json> <out dir>
import fs from 'node:fs';
import zlib from 'node:zlib';
const [binPath, katPath, outDir] = process.argv.slice(2);
const K = JSON.parse(fs.readFileSync(katPath, 'utf8'));
const b = zlib.gunzipSync(fs.readFileSync(binPath));
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; };
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s / 2); };

// ALKIS index
const G = 25;
const foot = K.b.map((q) => dec(q[5][0][0]));
const farea = foot.map(area);
const grid = new Map();
foot.forEach((r, i) => {
  let a = Infinity, c = Infinity, d = -Infinity, e = -Infinity;
  for (const [x, y] of r) { a = Math.min(a, x); c = Math.min(c, y); d = Math.max(d, x); e = Math.max(e, y); }
  for (let gx = Math.floor(a / G); gx <= Math.floor(d / G); gx++) for (let gy = Math.floor(c / G); gy <= Math.floor(e / G); gy++) { const k = gx * 100003 + gy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); }
});
const alkisAll = (x, y) => (grid.get(Math.floor(x / G) * 100003 + Math.floor(y / G)) ?? []).filter((i) => inR(x, y, foot[i]));

// parse full LoD2
let o = 4;
const n = b.readUInt32LE(0);
const out = [];
let ceilings = 0, roofsN = 0, roofV = 0, dupes = 0, tiny = 0;
const seenFace = new Set();
const covered = new Uint8Array(K.b.length);
for (let i = 0; i < n; i++) {
  const ax = b.readInt32LE(o + 4), ay = b.readInt32LE(o + 8), ns = b.readUInt16LE(o + 12); o += 14;
  const roofs = [];
  for (let k = 0; k < ns; k++) {
    const t = b.readUInt8(o), nv = b.readUInt16LE(o + 1); o += 3;
    const pts = [];
    for (let q = 0; q < nv; q++) { pts.push([b.readInt16LE(o), b.readInt16LE(o + 2), b.readInt16LE(o + 4)]); o += 6; }
    if (t !== 1) continue;
    // Newell normal (x east, y north, z up): drop downward-facing surfaces (ceilings of passages / overhangs)
    let nz = 0;
    for (let q = 0; q < nv; q++) { const p = pts[q], r = pts[(q + 1) % nv]; nz += (p[0] - r[0]) * (p[1] + r[1]); }
    if (nz < 0) { ceilings++; continue; }
    // the same face often comes twice (building + building part): coplanar twins flicker → keep one
    const key = pts.map((p) => `${Math.round((ax + p[0]) / 2)},${Math.round((ay + p[1]) / 2)},${Math.round(p[2] / 2)}`).sort().join(';');
    if (seenFace.has(key)) { dupes++; continue; }
    seenFace.add(key);
    if (area(pts.map((p) => [p[0] / 10, p[1] / 10])) < 0.3) continue;
    roofs.push(pts);
  }
  if (!roofs.length) continue;
  // ramps, low walls, kerbs: not worth a building (and they flicker against the ground)
  if (Math.max(...roofs.flatMap((r) => r.map((p) => p[2]))) < 22) { tiny++; continue; }
  // main ALKIS footprint: area-weighted roof centroid, largest containing footprint
  let sx = 0, sy = 0, sw = 0, zmax = 0;
  for (const r of roofs) {
    const xy = r.map((p) => [p[0], p[1]]), w = Math.max(area(xy), 0.01);
    sx += (xy.reduce((t, p) => t + p[0], 0) / xy.length) * w; sy += (xy.reduce((t, p) => t + p[1], 0) / xy.length) * w; sw += w;
    for (const p of r) zmax = Math.max(zmax, p[2]);
  }
  const cx = (ax + sx / sw) / 10, cy = (ay + sy / sw) / 10;
  const hits = alkisAll(cx, cy).sort((p, q) => farea[q] - farea[p]);
  const ai = hits.length ? hits[0] : -1;
  // every ALKIS footprint whose centroid lies under one of the roofs is "covered" (above ground)
  for (const r of roofs) {
    const xy = r.map((p) => [(ax + p[0]) / 10, (ay + p[1]) / 10]);
    let a = Infinity, c = Infinity, d = -Infinity, e = -Infinity;
    for (const [x, y] of xy) { a = Math.min(a, x); c = Math.min(c, y); d = Math.max(d, x); e = Math.max(e, y); }
    for (let gx = Math.floor(a / G); gx <= Math.floor(d / G); gx++) for (let gy = Math.floor(c / G); gy <= Math.floor(e / G); gy++) for (const fi of grid.get(gx * 100003 + gy) ?? []) {
      if (covered[fi]) continue;
      const f = foot[fi];
      // centroid or any vertex nudged inwards under this roof
      let fx = 0, fy = 0; for (const p of f) { fx += p[0]; fy += p[1]; } fx /= f.length; fy /= f.length;
      if (inR(fx, fy, xy) || f.some((p) => inR(p[0] * 0.9 + fx * 0.1, p[1] * 0.9 + fy * 0.1, xy))) covered[fi] = 1;
    }
  }
  out.push({ ai, ax, ay, roofs, zmax: zmax / 10 });
  roofsN += roofs.length; roofV += roofs.reduce((t, r) => t + r.length, 0);
}
// heights of ALKIS footprints = tallest LoD2 building assigned to them (for labels); hide uncovered ones
const hidden = { n: 0, byCls: {} };
const best = new Map();
for (const e of out) if (e.ai >= 0) best.set(e.ai, Math.max(best.get(e.ai) ?? 0, e.zmax));
K.b.forEach((q, i) => {
  if (best.has(i)) q[0] = Math.round(best.get(i) * 10);
  q[4] = 0; // OSM min heights joined onto whole footprints made towers float
  q[6] = covered[i] ? 0 : 1;
  if (!covered[i]) { hidden.n++; hidden.byCls[q[1]] = (hidden.byCls[q[1]] ?? 0) + 1; }
});
// binary v2: [u32 'LR02'][u32 count] per building: i32 ai, i32 ax, i32 ay, u16 nRoof; per roof: u16 nv, nv × (i16 dx, i16 dy, i16 z) dm
let size = 8;
for (const e of out) { size += 14; for (const r of e.roofs) size += 2 + r.length * 6; }
const buf = Buffer.alloc(size);
let w = 0;
buf.write('LR02', 0, 'ascii'); w = 4;
buf.writeUInt32LE(out.length, w); w += 4;
for (const e of out) {
  buf.writeInt32LE(e.ai, w); buf.writeInt32LE(e.ax, w + 4); buf.writeInt32LE(e.ay, w + 8); buf.writeUInt16LE(e.roofs.length, w + 12); w += 14;
  for (const r of e.roofs) { buf.writeUInt16LE(r.length, w); w += 2; for (const p of r) { buf.writeInt16LE(p[0], w); buf.writeInt16LE(p[1], w + 2); buf.writeInt16LE(p[2], w + 4); w += 6; } }
}
const gz = zlib.gzipSync(buf, { level: 9 });
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(`${outDir}/lod2r.bin.gz`, gz);
K.lod2 = { buildings: out.length, roofs: roofsN, format: 'LR02' };
K.attribution = 'Geobasisdaten © Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), dl-de/zero-2-0: ALKIS, 3D-Gebäudemodell LoD2, Digitale Orthophotos · © OpenStreetMap-Mitwirkende (ODbL)';
fs.writeFileSync(`${outDir}/kataster.json`, JSON.stringify(K));
console.log(`LoD2 buildings ${out.length}, roofs ${roofsN} (${roofV} vertices), ceilings dropped ${ceilings}, duplicate faces ${dupes}, tiny ${tiny}, ${(gz.length / 1e6).toFixed(2)} MB`);
console.log(`ALKIS footprints without LoD2 (hidden): ${hidden.n}`, JSON.stringify(hidden.byCls));
