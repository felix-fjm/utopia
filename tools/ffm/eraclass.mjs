// Offline step after era.mjs: facade family per ALKIS building from
//   (a) the building's street-photo crops (CLIP embeddings vs. the prompt bank, debiased per class),
//   (b) Zensus 2022 construction decades of its 100 m cell (residential buildings),
//   (c) geometry: LoD2 roof pitch, height, footprint length, ALKIS use.
// usage: node tools/ffm/eraclass.mjs <dir with era-data.json, text-*.json, img-*.bin> [model] [truth.json]
// writes <dir>/facade.json (consumed by KatasterWorld2) and prints accuracy against hand labels if given.
import fs from 'node:fs';
import zlib from 'node:zlib';

const DIR = process.argv[2] ?? 'ffm-out';
const D = JSON.parse(fs.readFileSync(`${DIR}/era-data.json`, 'utf8'));
const MODEL = (process.argv[3] ?? D.models.at(-1)).split('/').pop();
const TRUTH = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : null;
const T = JSON.parse(fs.readFileSync(`${DIR}/text-${MODEL}.json`, 'utf8'));
const IMG = new Float32Array(new Uint8Array(zlib.gunzipSync(fs.readFileSync(`${DIR}/img-${MODEL}.bin`))).buffer);
const PROMPTS = JSON.parse(fs.readFileSync(new URL('./era-prompts.json', import.meta.url), 'utf8'));
const FAMS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'K', 'X'];
const CL = [...FAMS, '-'];
const dim = T.dim;
const norm = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };

// class embeddings: mean of the normalised prompt embeddings per class
const cls = CL.map((c) => {
  const idx = []; let k = 0; for (const [cc, list] of PROMPTS) { for (const _ of list) { if (cc === c) idx.push(k); k++; } }
  const m = new Array(dim).fill(0);
  for (const i of idx) { const e = norm(T.e.slice(i * dim, (i + 1) * dim)); for (let d = 0; d < dim; d++) m[d] += e[d] / idx.length; }
  return norm(m);
});
const nC = D.crops.length;
const logits = [];
for (let n = 0; n < nC; n++) {
  const e = norm(Array.from(IMG.subarray(n * dim, (n + 1) * dim)));
  logits.push(cls.map((c) => 100 * c.reduce((a, v, d) => a + v * e[d], 0)));
}
// debias: CLIP prefers some words regardless of the picture ("brick"), so centre each class logit on its mean
const mean = CL.map((_, k) => logits.reduce((a, l) => a + l[k], 0) / nC);
const DEB = process.env.DEBIAS === '0' ? 0 : 1;
const probs = logits.map((l) => {
  const z = l.map((v, k) => v - DEB * mean[k] + (CL[k] === '-' ? 0 : 0));
  const m = Math.max(...z), ex = z.map((v) => Math.exp(v - m)), s = ex.reduce((a, v) => a + v, 0);
  return ex.map((v) => v / s);
});

// ---------------------------------------------------------------- hand-label check (crop index → family or '-')
if (TRUTH) {
  let ok = 0, n = 0, junkOK = 0, junkN = 0; const conf = {};
  for (const [ci, want] of Object.entries(TRUTH)) {
    const p = probs[+ci]; if (!p) continue;
    const got = CL[p.indexOf(Math.max(...p))];
    if (want === '-') { junkN++; if (got === '-') junkOK++; continue; }
    // facade class among facade classes only
    const fp = p.slice(0, FAMS.length); const gf = FAMS[fp.indexOf(Math.max(...fp))];
    n++; if (gf === want) ok++; conf[`${want}→${gf}`] = (conf[`${want}→${gf}`] ?? 0) + 1;
  }
  console.log(`model ${MODEL} debias ${DEB}: facade accuracy ${ok}/${n} = ${((100 * ok) / n).toFixed(0)} %, junk recall ${junkOK}/${junkN}`);
  console.log(Object.entries(conf).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '));
}

// ---------------------------------------------------------------- per building
const photo = new Map();
D.crops.forEach(([bi, score, r, g, b], n) => {
  const p = probs[n]; const junk = p[FAMS.length];
  if (junk > 0.5) return;
  const e = photo.get(bi) ?? { p: new Array(FAMS.length).fill(0), w: 0, col: [0, 0, 0] };
  const w = score * (1 - junk);
  const fs_ = p.slice(0, FAMS.length), s = fs_.reduce((a, v) => a + v, 0);
  fs_.forEach((v, k) => { e.p[k] += (w * v) / s; });
  e.col = e.col.map((v, q) => v + [r, g, b][q] * w); e.w += w;
  photo.set(bi, e);
});
// Zensus era → facade families (era: before 1919, 1919–48, 1949–59, 1960–79, 1980–99, 2000+)
const ERA2FAM = [
  { A: 0.5, B: 0.3, C: 0.1, K: 0.1 },
  { A: 0.25, B: 0.15, D: 0.35, K: 0.25 },
  { D: 0.9, K: 0.05, A: 0.05 },
  { E: 0.6, D: 0.25, F: 0.15 },
  { H: 0.45, F: 0.35, E: 0.1, G: 0.1 },
  { H: 0.6, G: 0.2, F: 0.2 },
];
const out = [], stats = {};
for (const [ai, h, c, lv, pitch, span, , , cell] of D.buildings) {
  const pr = Object.fromEntries(FAMS.map((f) => [f, 0.03]));
  const z = D.cells[cell];
  const add = (o, w = 1) => { for (const [f, v] of Object.entries(o)) pr[f] += v * w; };
  if (z) { const tot = z.reduce((a, v) => a + v, 0); if (tot > 0) z.forEach((n, e) => add(ERA2FAM[e], ((c === 1 ? 1 : 0.5) * n) / tot)); }
  if (c === 2) add({ F: 0.3, E: 0.25, G: 0.15, D: 0.2, B: 0.1 });
  else if (c === 3) add({ X: 0.2, B: 0.2, F: 0.2, E: 0.2, D: 0.2 });
  else if (c === 4) add({ X: 1 });
  else if (c !== 1) add({ D: 0.3, E: 0.2, F: 0.2, A: 0.1, H: 0.2 });
  // geometry
  if (pitch > 3) { for (const f of 'ABC') pr[f] *= 2; pr.D *= 1.3; for (const f of 'EFGH') pr[f] *= 0.35; }
  else if (pitch < 0.6) { for (const f of 'ABC') pr[f] *= 0.55; }
  if (h > 40) { for (const f of FAMS) pr[f] *= f === 'G' ? 4 : f === 'F' ? 2.5 : f === 'E' ? 1 : 0.05; }
  else if (h > 25) { for (const f of 'ABCK') pr[f] *= 0.3; }
  if (span > 70) { for (const f of 'ABC') pr[f] *= 0.25; }
  if (h > 14) pr.C *= 0.2;
  const ps = FAMS.reduce((a, f) => a + pr[f], 0);
  const ph = photo.get(ai);
  const post = {};
  for (const [k, f] of FAMS.entries()) post[f] = pr[f] / ps * (ph ? Math.pow(ph.p[k] / ph.w + 0.02, 1.0) : 1);
  const tot = FAMS.reduce((a, f) => a + post[f], 0);
  const best = FAMS.reduce((a, f) => (post[f] > post[a] ? f : a), 'A');
  const col = ph ? ph.col.map((v) => Math.round(v / ph.w)) : [-1, -1, -1];
  out.push([ai, best, Math.round((100 * post[best]) / tot), ph ? 1 : 0, ...col]);
  const key = `${best}${ph ? '' : '?'}`; stats[key] = (stats[key] ?? 0) + 1;
}
fs.writeFileSync(`${DIR}/facade.json`, JSON.stringify({ v: 2, fields: ['alkis', 'family', 'confidence%', 'fromPhoto', 'r', 'g', 'b'], families: { A: 'Gründerzeit, Putz mit Stuck', B: 'Gründerzeit/Historismus, Sandstein', C: 'Altstadt, Fachwerk/Schiefer', D: '1950er Wiederaufbau', E: '1960er/70er Raster', F: 'modernes Büro, Naturstein', G: 'Glas', H: 'modernes Wohnen', K: 'Backstein', X: 'Kirche/Monument' }, source: D.source + ' · CLIP ' + MODEL, b: out }));
console.log('families (? = no photo):', JSON.stringify(Object.fromEntries(Object.entries(stats).sort())));
