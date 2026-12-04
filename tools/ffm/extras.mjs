// Kataster-Stadt stage 4 (local): trees read from the orthophotos + OSM 3D parts for new buildings without LoD2.
// usage: node tools/ffm/extras.mjs <dir with lod2r.bin.gz + kataster.json> <ortho dir> <osm-parts.json|-> <out dir>
import fs from 'node:fs';
import zlib from 'node:zlib';
import sharp from 'sharp';

const [inDir, orthoDir, osmFile, outDir] = process.argv.slice(2);
const K = JSON.parse(fs.readFileSync(`${inDir}/kataster.json`, 'utf8'));
const log = (...a) => console.log(...a);
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; };
const enc = (r) => { const o = []; let px = 0, py = 0; for (const [x, y] of r) { const X = Math.round(x * 10), Y = Math.round(y * 10); o.push(X - px, Y - py); px = X; py = Y; } return o; };
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s / 2); };
class Grid { constructor(c) { this.c = c; this.m = new Map(); } add(bb, v) { for (let x = Math.floor(bb[0] / this.c); x <= Math.floor(bb[2] / this.c); x++) for (let y = Math.floor(bb[1] / this.c); y <= Math.floor(bb[3] / this.c); y++) { const k = x * 100003 + y; let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(v); } } at(x, y) { return this.m.get(Math.floor(x / this.c) * 100003 + Math.floor(y / this.c)) ?? []; } }
const bbOf = (r) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };

// LoD2 roofs (LR02) → "under a roof" index
const buf = zlib.gunzipSync(fs.readFileSync(`${inDir}/lod2r.bin.gz`));
const rg = new Grid(25);
{
  let o = 8; const n = buf.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ax = buf.readInt32LE(o + 4), ay = buf.readInt32LE(o + 8), nr = buf.readUInt16LE(o + 12); o += 14;
    for (let k = 0; k < nr; k++) {
      const nv = buf.readUInt16LE(o); o += 2; const r = [];
      for (let v = 0; v < nv; v++) { r.push([(ax + buf.readInt16LE(o)) / 10, (ay + buf.readInt16LE(o + 2)) / 10]); o += 6; }
      rg.add(bbOf(r), r);
    }
  }
}
const underRoof = (x, y) => rg.at(x, y).some((r) => inR(x, y, r));

// ---------------------------------------------------------------- OSM parts for new buildings
K.o = [];
if (osmFile !== '-' && fs.existsSync(osmFile)) {
  const parts = JSON.parse(fs.readFileSync(osmFile, 'utf8'));
  const foot = K.b.map((b) => dec(b[5][0][0]));
  const ag = new Grid(25); foot.forEach((r, i) => ag.add(bbOf(r), i));
  let used = 0; const names = new Set();
  // prefer building:part (3D detail); a whole building only when it has no parts inside
  const partsOnly = parts.filter((p) => p.part);
  const partIdx = new Grid(25); partsOnly.forEach((p) => partIdx.add(bbOf(p.ring), p));
  for (const p of parts) {
    const r = p.ring; if (r.length < 4) continue;
    const cx = r.reduce((t, q) => t + q[0], 0) / r.length, cy = r.reduce((t, q) => t + q[1], 0) / r.length;
    // only where LoD2 has nothing: inside a hidden ALKIS footprint, or not under any LoD2 roof at all
    if (underRoof(cx, cy)) continue;
    const ai = ag.at(cx, cy).find((i) => inR(cx, cy, foot[i]));
    if (ai === undefined || K.b[ai][6] !== 1) continue;
    if (!p.part && partIdx.at(cx, cy).some((q) => inR(q.ring[0][0], q.ring[0][1], r) || inR(cx, cy, q.ring))) continue;
    if (p.h < 2.5 || area(r) < 4) continue;
    K.o.push([Math.round(p.h * 10), Math.round(p.min * 10), enc(r), K.b[ai][1]]);
    used++; if (p.name) names.add(p.name);
  }
  log(`OSM parts used for buildings without LoD2: ${used} (${[...names].slice(0, 12).join(', ')})`);
}

// ---------------------------------------------------------------- trees from the orthophotos
const water = K.n.filter(([cls]) => cls === 1).map(([, polys]) => dec(polys[0][0]));
const wg = new Grid(100); water.forEach((r, i) => wg.add(bbOf(r), i));
const isWater = (x, y) => wg.at(x, y).some((i) => inR(x, y, water[i]));
const CH = 400, MG = 40, SP = 480, NPX = 10;
const cells = [];
for (const f of fs.readdirSync(orthoDir).filter((f) => /^c-?\d+_-?\d+\.jpg$/.test(f))) {
  const [cx, cz] = f.slice(1, -4).split('_').map(Number);
  const { data, info } = await sharp(`${orthoDir}/${f}`).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, S = SP / W, C = info.channels, G = Math.floor(W / NPX);
  const gr = new Float32Array(G * G), lu = new Float32Array(G * G), sdv = new Float32Array(G * G);
  let mg = 0, ml = 0;
  for (let cy = 0; cy < G; cy++) for (let cxx = 0; cxx < G; cxx++) {
    let r = 0, g = 0, b = 0, l2 = 0;
    for (let py = cy * NPX; py < cy * NPX + NPX; py++) for (let px = cxx * NPX; px < cxx * NPX + NPX; px++) { const k = (py * W + px) * C; r += data[k]; g += data[k + 1]; b += data[k + 2]; const L = (data[k] + data[k + 1] + data[k + 2]) / 3; l2 += L * L; }
    const c = NPX * NPX; r /= c; g /= c; b /= c;
    const lum = (r + g + b) / 3, i = cy * G + cxx;
    gr[i] = (g - r) / (lum + 8); lu[i] = lum; sdv[i] = Math.sqrt(Math.max(0, l2 / c - lum * lum));
    mg += gr[i]; ml += lum;
  }
  mg /= G * G; ml /= G * G;
  // the photos have a blue cast: compare greenness with the chunk mean; canopies are textured and not bright
  const isT = (i) => gr[i] - mg > 0.025 && sdv[i] > 8 && lu[i] < ml * 1.1 && lu[i] > 12;
  for (let cy = 1; cy < G - 1; cy++) for (let cxx = 1; cxx < G - 1; cxx++) {
    const i = cy * G + cxx;
    if (!isT(i)) continue;
    let nb = 0; for (const d of [-1, 1, -G, G]) if (isT(i + d)) nb++;
    if (nb < 2) continue;
    const x = cx * CH - MG + (cxx + 0.5) * NPX * S, z = cz * CH - MG + (cy + 0.5) * NPX * S;
    if (x < cx * CH || x >= (cx + 1) * CH || z < cz * CH || z >= (cz + 1) * CH) continue;
    const wx = x, wy = -z;
    if (underRoof(wx, wy) || isWater(wx, wy)) continue;
    cells.push([wx, wy, Math.min(1, (gr[i] - mg) * 10)]);
  }
}
const og = new Grid(8); K.t.forEach(([x, y]) => og.add([x / 10, y / 10, x / 10, y / 10], [x / 10, y / 10]));
const tg = new Grid(9);
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let added = 0;
for (const [x, y, k] of cells) {
  const jx = x + (rnd() - 0.5) * 3, jy = y + (rnd() - 0.5) * 3;
  if (og.at(jx, jy).some(([a, b]) => Math.hypot(a - jx, b - jy) < 5)) continue;
  if (tg.at(jx, jy).some(([a, b]) => Math.hypot(a - jx, b - jy) < 8.5)) continue;
  tg.add([jx, jy, jx, jy], [jx, jy]);
  K.t.push([Math.round(jx * 10), Math.round(jy * 10), Math.round(7 + k * 10 + rnd() * 5)]);
  added++;
}
K.tp = added;
log(`trees: ${cells.length} canopy cells → ${added} trees from the photos (+ ${K.t.length - added} OSM)`);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(`${outDir}/kataster.json`, JSON.stringify(K));
if (inDir !== outDir) fs.copyFileSync(`${inDir}/lod2r.bin.gz`, `${outDir}/lod2r.bin.gz`);
log('kataster.json', (fs.statSync(`${outDir}/kataster.json`).size / 1e6).toFixed(1), 'MB');
