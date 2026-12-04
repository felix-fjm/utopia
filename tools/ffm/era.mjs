// Frankfurt 2 – facade style per building from evidence instead of the part of town (GitHub Actions, ~1–2 h):
//  1. Zensus 2022: buildings with living space by construction decade in 100 m grid cells (prior per building)
//  2. Mapillary: best street photo(s) per ALKIS building (SfM pose → crop of exactly that building's front)
//  3. CLIP zero-shot (transformers.js, CPU): which style/era does the crop show?
//  4. combine with geometry (LoD2 roof pitch, height, function) → facade family + colour variant per building
// Output ffm-out/facade.json + log. Needs secret MAPILLARY_TOKEN. Zensus data: © Statistisches Bundesamt (Destatis), dl-de/by-2-0.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import sharp from 'sharp';
import { AutoTokenizer, AutoProcessor, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, RawImage } from '@huggingface/transformers';

const OUT = 'ffm-out';
fs.mkdirSync(`${OUT}/crops`, { recursive: true });
const log = (...a) => { const s = a.join(' '); console.log(s); fs.appendFileSync(`${OUT}/log.txt`, s + '\n'); };
const TOKEN = process.env.MAPILLARY_TOKEN ?? '';
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const [OX, OY] = K.origin;
const SMOKE = process.env.ERA_SMOKE === '1';
const BB = SMOKE ? [8.6745, 50.1095, 8.6835, 50.1135] : [8.655, 50.100, 8.700, 50.122]; // lon0, lat0, lon1, lat1 (Innenstadt, Altstadt, Bankenviertel, Westend-Süd, Bahnhofsviertel, Sachsenhausen-Nord)

// ---------------------------------------------------------------- projections
const A_ = 6378137, F_ = 1 / 298.257222101, E2 = F_ * (2 - F_);
function utm32(lat, lon) {
  const k0 = 0.9996, ep2 = E2 / (1 - E2), phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = A_ / Math.sqrt(1 - E2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = A_ * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}
function utmToLL(E, N) {
  const k0 = 0.9996, ep2 = E2 / (1 - E2), e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const x = E - 500000, mu = N / k0 / (A_ * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const p1 = mu + (1.5 * e1 - (27 / 32) * e1 ** 3) * Math.sin(2 * mu) + ((21 / 16) * e1 ** 2 - (55 / 32) * e1 ** 4) * Math.sin(4 * mu) + ((151 / 96) * e1 ** 3) * Math.sin(6 * mu);
  const N1 = A_ / Math.sqrt(1 - E2 * Math.sin(p1) ** 2), T1 = Math.tan(p1) ** 2, C1 = ep2 * Math.cos(p1) ** 2, R1 = (A_ * (1 - E2)) / (1 - E2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - ((N1 * Math.tan(p1)) / R1) * (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24);
  const lon = (D - ((1 + 2 * T1 + C1) * D ** 3) / 6) / Math.cos(p1);
  return [(lat * 180) / Math.PI, 9 + (lon * 180) / Math.PI];
}
/** ETRS89 lat/lon → EPSG:3035 (LAEA Europe) */
function laea(lat, lon) {
  const e = Math.sqrt(E2), r = Math.PI / 180, phi = lat * r, lam = lon * r, phi0 = 52 * r, lam0 = 10 * r;
  const q = (p) => (1 - E2) * (Math.sin(p) / (1 - E2 * Math.sin(p) ** 2) - (1 / (2 * e)) * Math.log((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))));
  const qP = q(Math.PI / 2), b = Math.asin(q(phi) / qP), b0 = Math.asin(q(phi0) / qP), Rq = A_ * Math.sqrt(qP / 2);
  const D = (A_ * Math.cos(phi0)) / Math.sqrt(1 - E2 * Math.sin(phi0) ** 2) / (Rq * Math.cos(b0));
  const B = Rq * Math.sqrt(2 / (1 + Math.sin(b0) * Math.sin(b) + Math.cos(b0) * Math.cos(b) * Math.cos(lam - lam0)));
  return [4321000 + B * D * Math.cos(b) * Math.sin(lam - lam0), 3210000 + (B / D) * (Math.cos(b0) * Math.sin(b) - Math.sin(b0) * Math.cos(b) * Math.cos(lam - lam0))];
}

// ---------------------------------------------------------------- buildings (ALKIS footprints, LoD2 roof pitch)
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; };
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const [E0, N0] = utm32(BB[1], BB[0]), [E1, N1] = utm32(BB[3], BB[2]);
const pitched = new Map(); // ai -> max roof slope height range
{
  const lb = zlib.gunzipSync(fs.readFileSync('public/data/ffm/lod2r.bin.gz'));
  let o = 8; const n = lb.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ai = lb.readInt32LE(o), nr = lb.readUInt16LE(o + 12); o += 14;
    let rng = 0;
    for (let k = 0; k < nr; k++) { const nv = lb.readUInt16LE(o); o += 2; let a = 1e9, b = -1e9; for (let v = 0; v < nv; v++) { const z = lb.readInt16LE(o + 4); a = Math.min(a, z); b = Math.max(b, z); o += 6; } rng = Math.max(rng, (b - a) / 10); }
    if (ai >= 0) pitched.set(ai, Math.max(pitched.get(ai) ?? 0, rng));
  }
}
const blds = [];
K.b.forEach((b, i) => {
  if (b[6] === 1 || b[0] < 40) return; // hidden or < 4 m
  const r = dec(b[5][0][0]);
  const cx = r.reduce((t, p) => t + p[0], 0) / r.length, cy = r.reduce((t, p) => t + p[1], 0) / r.length;
  if (cx + OX < E0 || cx + OX > E1 || cy + OY < N0 || cy + OY > N1) return;
  const [lat, lon] = utmToLL(cx + OX, cy + OY), [lx, ly] = laea(lat, lon);
  blds.push({ i, r, cx, cy, h: b[0] / 10, cls: b[1], lv: b[2], cell: `${Math.floor(lx / 100)}_${Math.floor(ly / 100)}`, pitch: pitched.get(i) ?? 0 });
});
log(`buildings in the area: ${blds.length}`);
const fg = new Map(); const GC = 20;
for (const [k, b] of blds.entries()) { let a = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of b.r) { a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; } for (let gx = Math.floor(a[0] / GC); gx <= Math.floor(a[2] / GC); gx++) for (let gy = Math.floor(a[1] / GC); gy <= Math.floor(a[3] / GC); gy++) { const key = gx * 100003 + gy; let l = fg.get(key); if (!l) fg.set(key, (l = [])); l.push(k); } }
/** does the sight line pass through another building's footprint (below its roof)? */
function blocked(ax, ay, az, bx, by, bz, own) {
  const L = Math.hypot(bx - ax, by - ay), n = Math.floor(L / 1.5);
  for (let s = 1; s < n - 1; s++) { const t = s / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t; for (const k of fg.get(Math.floor(x / GC) * 100003 + Math.floor(y / GC)) ?? []) { const b = blds[k]; if (b.i === own || z > b.h) continue; if (inR(x, y, b.r)) return true; } }
  return false;
}

// ---------------------------------------------------------------- 1. Zensus 2022 decades per 100 m cell
const ERA = ['pre1919', '1919-48', '1949-59', '1960-79', '1980-99', '2000+'];
const cells = new Map();
try {
  execSync('curl -sSL -o /tmp/zbj.zip https://www.destatis.de/static/DE/zensus/gitterdaten/Gebaeude_nach_Baujahr_Jahrzehnte.zip && rm -rf /tmp/zbj && mkdir -p /tmp/zbj && unzip -q -o /tmp/zbj.zip -d /tmp/zbj', { stdio: 'inherit' });
  const files = execSync('find /tmp/zbj -iname "*100m*.csv"').toString().trim().split('\n').filter(Boolean);
  log('zensus files:', files.join(' '));
  const text = fs.readFileSync(files[0], 'latin1');
  const lines = text.split(/\r?\n/);
  const sep = lines[0].includes(';') ? ';' : ',';
  const head = lines[0].split(sep).map((h) => h.replace(/"/g, '').trim());
  log('zensus header:', head.join(' | '));
  const ix = head.findIndex((h) => /^x_mp/i.test(h)), iy = head.findIndex((h) => /^y_mp/i.test(h));
  // decade columns: first 4-digit year in the name ("vor" / "bis" before the first year → before that year)
  const cols = [];
  head.forEach((h, k) => {
    const yrs = (h.match(/(1[89]\d\d|20\d\d)/g) ?? []).map(Number); if (!yrs.length || k === ix || k === iy) return;
    const y = /vor/i.test(h) || /^bis/i.test(h.replace(/[^a-z0-9]/gi, '')) ? yrs[0] - 1 : yrs[0];
    const e = y < 1919 ? 0 : y < 1949 ? 1 : y < 1960 ? 2 : y < 1980 ? 3 : y < 2000 ? 4 : 5;
    cols.push([k, e]);
  });
  log('zensus columns → era:', cols.map(([k, e]) => `${head[k]}→${ERA[e]}`).join(', '));
  const lx0 = laea(BB[1], BB[0]), lx1 = laea(BB[3], BB[2]);
  for (const ln of lines.slice(1)) {
    const f = ln.split(sep); if (f.length < head.length) continue;
    const x = +f[ix], y = +f[iy]; if (!(x >= lx0[0] - 200 && x <= lx1[0] + 200 && y >= lx0[1] - 200 && y <= lx1[1] + 200)) continue;
    const v = new Array(6).fill(0);
    for (const [k, e] of cols) { const n = parseFloat(String(f[k]).replace(',', '.')); if (n > 0) v[e] += n; }
    cells.set(`${Math.floor(x / 100)}_${Math.floor(y / 100)}`, v);
  }
  log(`zensus cells in the area: ${cells.size}`);
} catch (e) { log('zensus failed', String(e).slice(0, 200)); }

// ---------------------------------------------------------------- 2. Mapillary images with pose
const FIELDS = 'id,captured_at,computed_geometry,computed_compass_angle,computed_rotation,computed_altitude,camera_parameters,camera_type,width,height,is_pano,thumb_1024_url';
const imgs = [];
async function query(b, depth = 0) {
  const url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(TOKEN)}&fields=${FIELDS}&bbox=${b.map((v) => v.toFixed(6)).join(',')}&limit=2000`;
  let j = null;
  for (let t = 0; t < 4 && !j; t++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(90000) }); if (r.ok) j = await r.json(); else { log('http', r.status); await new Promise((s) => setTimeout(s, 3000)); } } catch { await new Promise((s) => setTimeout(s, 3000)); } }
  const d = j?.data ?? [];
  if (d.length >= 2000 && depth < 5) { const mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2; for (const q of [[b[0], b[1], mx, my], [mx, b[1], b[2], my], [b[0], my, mx, b[3]], [mx, my, b[2], b[3]]]) await query(q, depth + 1); return; }
  for (const im of d) {
    if (!im.computed_geometry || !im.computed_rotation || !im.thumb_1024_url) continue;
    const [e, n] = utm32(im.computed_geometry.coordinates[1], im.computed_geometry.coordinates[0]);
    imgs.push({ id: im.id, x: e - OX, y: n - OY, rot: im.computed_rotation, cam: im.camera_type, par: im.camera_parameters, w: im.width, h: im.height, pano: !!im.is_pano, cz: im.computed_altitude > 0.5 && im.computed_altitude < 6 ? im.computed_altitude : 2.2, yaw: im.computed_compass_angle ?? 0, t: im.captured_at ?? 0, url: im.thumb_1024_url });
  }
}
const S = 0.004;
for (let lon = BB[0]; lon < BB[2]; lon += S) for (let lat = BB[1]; lat < BB[3]; lat += S) await query([lon, lat, Math.min(lon + S, BB[2]), Math.min(lat + S, BB[3])]);
log(`mapillary images with pose: ${imgs.length}`);
function rod(r) { const th = Math.hypot(...r); if (th < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; const [x, y, z] = r.map((v) => v / th), c = Math.cos(th), s = Math.sin(th), v = 1 - c; return [[c + x * x * v, x * y * v - z * s, x * z * v + y * s], [y * x * v + z * s, c + y * y * v, y * z * v - x * s], [z * x * v - y * s, z * y * v + x * s, c + z * z * v]]; }
function project(im, X, Y, U) {
  im.R ??= rod(im.rot);
  const dx = X - im.x, dy = Y - im.y, du = U - im.cz, R = im.R;
  const x = R[0][0] * dx + R[0][1] * dy + R[0][2] * du, y = R[1][0] * dx + R[1][1] * dy + R[1][2] * du, z = R[2][0] * dx + R[2][1] * dy + R[2][2] * du;
  if (im.pano || im.cam === 'spherical' || im.cam === 'equirectangular') return [Math.atan2(x, z) / (2 * Math.PI) + 0.5, 0.5 - Math.atan2(-y, Math.hypot(x, z)) / Math.PI];
  if (z < 0.5) return null;
  const f = im.par?.[0] ?? 0.85, k1 = im.par?.[1] ?? 0, k2 = im.par?.[2] ?? 0, Sm = Math.max(im.w, im.h);
  let xn = x / z, yn = y / z;
  if (im.cam === 'fisheye') { const r = Math.hypot(xn, yn), th = Math.atan(r), d = 1 + k1 * th * th + k2 * th ** 4, s = r > 1e-9 ? (f * d * th) / r : f; xn *= s; yn *= s; }
  else { const r2 = xn * xn + yn * yn, d = 1 + k1 * r2 + k2 * r2 * r2; xn *= f * d; yn *= f * d; }
  return [(xn * Sm) / im.w + 0.5, (yn * Sm) / im.h + 0.5];
}
const ig = new Map(); const IC = 30;
for (const im of imgs) { const k = Math.floor(im.x / IC) * 100003 + Math.floor(im.y / IC); let l = ig.get(k); if (!l) ig.set(k, (l = [])); l.push(im); }

// ---------------------------------------------------------------- per building: best crops
const jobs = []; // {b, im, box:[u0,v0,u1,v1], score}
for (const b of blds) {
  const cands = [];
  for (let k = 0; k < b.r.length - 1; k++) {
    const [ax, ay] = b.r[k], [bx, by] = b.r[k + 1], L = Math.hypot(bx - ax, by - ay);
    if (L < 4) continue;
    let nx = (by - ay) / L, ny = -(bx - ax) / L;
    if (inR((ax + bx) / 2 + nx * 0.3, (ay + by) / 2 + ny * 0.3, b.r)) { nx = -nx; ny = -ny; }
    const mx = (ax + bx) / 2, my = (ay + by) / 2, top = Math.min(b.h, 22);
    for (let gx = -2; gx <= 2; gx++) for (let gy = -2; gy <= 2; gy++) for (const im of ig.get((Math.floor(mx / IC) + gx) * 100003 + Math.floor(my / IC) + gy) ?? []) {
      const dx = im.x - mx, dy = im.y - my, d = Math.hypot(dx, dy);
      if (d < 6 || d > 45) continue;
      const front = (dx * nx + dy * ny) / d; if (front < 0.5) continue;
      const pts = [[ax, ay, 1], [bx, by, 1], [bx, by, top], [ax, ay, top]].map(([x, y, z]) => project(im, x + nx * 0.2, y + ny * 0.2, z));
      if (pts.some((p) => !p)) continue;
      let u0 = Math.min(...pts.map((p) => p[0])), u1 = Math.max(...pts.map((p) => p[0])), v0 = Math.min(...pts.map((p) => p[1])), v1 = Math.max(...pts.map((p) => p[1]));
      if (u1 - u0 > 0.6) continue; // wraps around a panorama / degenerate
      const full = (u1 - u0) * (v1 - v0);
      const cu0 = Math.max(0, u0), cu1 = Math.min(1, u1), cv0 = Math.max(0, v0), cv1 = Math.min(1, v1);
      if (cu1 <= cu0 || cv1 <= cv0) continue;
      const inside = ((cu1 - cu0) * (cv1 - cv0)) / full;
      const pxW = (cu1 - cu0) * 1024, pxH = (cv1 - cv0) * 1024 * (im.h / im.w);
      if (inside < 0.55 || pxW < 70 || pxH < 70) continue;
      if (blocked(im.x, im.y, im.cz, mx + nx * 0.3, my + ny * 0.3, Math.min(6, top), b.i)) continue;
      const age = (Date.now() - im.t) / 3.15e10;
      const score = front * front * inside * Math.min(1, pxW / 250) * (1 / (1 + (d / 25) ** 2)) * (1 / (1 + Math.max(0, age - 2) * 0.1)) * (im.pano ? 0.8 : 1);
      cands.push({ im, box: [cu0, cv0, cu1, cv1], score });
    }
  }
  cands.sort((p, q) => q.score - p.score);
  const used = new Set();
  for (const c of cands) { if (used.has(c.im.id)) continue; used.add(c.im.id); jobs.push({ b, ...c }); if (used.size >= 2) break; }
}
const withPhoto = new Set(jobs.map((j) => j.b.i)).size;
log(`buildings with a usable photo crop: ${withPhoto}/${blds.length}; crops: ${jobs.length}`);

// ---------------------------------------------------------------- 3. download + crop + CLIP
const LABELS = [
  ['A', 'an ornate nineteenth century apartment building facade with plaster and stucco decorations around the windows'],
  ['B', 'a nineteenth century building with a carved red or yellow sandstone facade'],
  ['C', 'a half-timbered medieval house or an old town house covered with slate shingles'],
  ['D', 'a plain 1950s post-war apartment building with a simple flat plaster facade and small regular windows'],
  ['E', 'a 1960s or 1970s concrete grid building with long horizontal ribbon windows'],
  ['F', 'a modern office building with a smooth stone panel facade and a regular grid of windows'],
  ['G', 'a modern office tower with a glass curtain wall facade'],
  ['H', 'a modern apartment building with white walls, large windows and glass balconies'],
  ['K', 'a building with a brick facade'],
  ['X', 'a church or a monumental historic public building'],
  ['-', 'a street with parked cars'], ['-', 'trees and bushes'], ['-', 'a construction site with scaffolding'], ['-', 'a shop window with advertising'],
];
const FAMS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'K', 'X'];
const MID = 'Xenova/clip-vit-base-patch16';
const tok = await AutoTokenizer.from_pretrained(MID), proc = await AutoProcessor.from_pretrained(MID);
const tm = await CLIPTextModelWithProjection.from_pretrained(MID), vm = await CLIPVisionModelWithProjection.from_pretrained(MID);
const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const TE = []; // text embeddings, computed once
{ const { text_embeds } = await tm(tok(LABELS.map((l) => 'a photo of ' + l[1]), { padding: true, truncation: true })); const d = text_embeds.dims[1]; for (let k = 0; k < LABELS.length; k++) TE.push(norm(Array.from(text_embeds.data.slice(k * d, (k + 1) * d)))); }
async function clf(img) {
  const { image_embeds } = await vm(await proc(img)); const e = norm(Array.from(image_embeds.data));
  const lg = TE.map((t) => 100 * t.reduce((a, v, k) => a + v * e[k], 0)), m = Math.max(...lg), ex = lg.map((v) => Math.exp(v - m)), s = ex.reduce((a, v) => a + v, 0);
  return LABELS.map((l, k) => ({ fam: l[0], score: ex[k] / s }));
}
const byImg = new Map(); for (const j of jobs) { let l = byImg.get(j.im.id); if (!l) byImg.set(j.im.id, (l = [])); l.push(j); }
const photo = new Map(); // building -> {p:{fam:prob}, n, col:[r,g,b]}
let done = 0, failed = 0; const ids = [...byImg.keys()];
const t0 = Date.now();
let qi = 0;
async function worker() {
  while (qi < ids.length) {
    const id = ids[qi++], list = byImg.get(id), im = list[0].im;
    let buf = null;
    for (let t = 0; t < 3 && !buf; t++) { try { const r = await fetch(im.url, { signal: AbortSignal.timeout(60000) }); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); } catch { /* retry */ } }
    if (!buf) { failed++; continue; }
    const meta = await sharp(buf).metadata();
    for (const j of list) {
      const [u0, v0, u1, v1] = j.box;
      const left = Math.floor(u0 * meta.width), top = Math.floor(v0 * meta.height), width = Math.max(8, Math.floor((u1 - u0) * meta.width)), height = Math.max(8, Math.floor((v1 - v0) * meta.height));
      try {
        const crop = sharp(buf).extract({ left, top, width: Math.min(width, meta.width - left), height: Math.min(height, meta.height - top) });
        const { data, info } = await crop.clone().resize(224, 224, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const img = new RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
        const res = await clf(img);
        const p = {}; let junk = 0;
        for (const r of res) { const fam = r.fam; if (fam === '-') junk += r.score; else p[fam] = (p[fam] ?? 0) + r.score; }
        // facade colour: median of the brighter 60 % of the crop's inner part
        const px = []; for (let y = 40; y < 184; y += 4) for (let x = 40; x < 184; x += 4) { const k = (y * 224 + x) * 3; px.push([data[k], data[k + 1], data[k + 2]]); }
        px.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])); const br = px.slice(Math.floor(px.length * 0.4));
        const med = (q) => br.map((c) => c[q]).sort((a, b) => a - b)[Math.floor(br.length / 2)];
        const e = photo.get(j.b.i) ?? { p: {}, n: 0, junk: 0, col: [0, 0, 0], w: 0 };
        const w = j.score;
        for (const f of FAMS) e.p[f] = (e.p[f] ?? 0) + (p[f] ?? 0) * w;
        e.junk += junk * w; e.w += w; e.n++;
        const c = [med(0), med(1), med(2)]; e.col = e.col.map((v, q) => v + c[q] * w);
        photo.set(j.b.i, e);
        if ((SMOKE ? photo.size <= 150 : photo.size % 400 === 0) && e.n === 1) { await crop.resize(256).jpeg({ quality: 70 }).toFile(`${OUT}/crops/${j.b.i}.jpg`); const top3 = res.filter((r) => r.fam !== '-').sort((a, b) => b.score - a.score).slice(0, 3).map((r) => `${r.fam}${Math.round(r.score * 100)}`).join(' '); fs.appendFileSync(`${OUT}/crops/labels.txt`, `${j.b.i} junk${Math.round(junk * 100)} ${top3}\n`); } // a few samples for checking
      } catch { failed++; }
    }
    if (++done % 500 === 0) log(`photos ${done}/${ids.length}, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
log(`classified buildings: ${photo.size}, failed downloads/crops: ${failed}`);

// ---------------------------------------------------------------- 4. combine
// Zensus era → family weights (buildings with living space only); geometry adds roof pitch, height, use
const ERA2FAM = [
  { A: 0.45, B: 0.3, C: 0.15, K: 0.1 },            // before 1919
  { A: 0.3, B: 0.2, D: 0.3, K: 0.2 },              // 1919–48
  { D: 0.85, K: 0.1, A: 0.05 },                    // 1949–59
  { E: 0.55, D: 0.25, F: 0.2 },                    // 1960–79
  { H: 0.4, F: 0.35, E: 0.15, G: 0.1 },            // 1980–99
  { H: 0.55, G: 0.25, F: 0.2 },                    // 2000+
];
const out = [];
const stats = {};
for (const b of blds) {
  const prior = Object.fromEntries(FAMS.map((f) => [f, 0.04]));
  const z = cells.get(b.cell);
  if (z && b.cls === 1) { const tot = z.reduce((a, c) => a + c, 0) || 1; z.forEach((n, e) => { for (const [f, w] of Object.entries(ERA2FAM[e])) prior[f] += (n / tot) * w; }); }
  else if (b.cls === 2) { prior.F += 0.3; prior.G += 0.25; prior.E += 0.2; prior.D += 0.15; }
  else if (b.cls === 3) { prior.X += 0.25; prior.B += 0.15; prior.F += 0.15; prior.E += 0.1; prior.D += 0.1; }
  else if (b.cls === 4) { prior.X += 0.9; }
  else { prior.D += 0.2; prior.A += 0.1; prior.F += 0.1; }
  // geometry: steep roofs belong to old houses, flat roofs to post-war / modern; towers are glass or stone
  if (b.pitch > 3) { for (const f of ['A', 'B', 'C']) prior[f] *= 1.8; prior.D *= 1.2; for (const f of ['E', 'F', 'G', 'H']) prior[f] *= 0.4; }
  else { for (const f of ['A', 'B', 'C']) prior[f] *= 0.6; }
  if (b.h > 40) { for (const f of FAMS) prior[f] *= f === 'G' ? 3 : f === 'F' ? 2 : f === 'E' ? 1 : 0.1; }
  const ph = photo.get(b.i);
  const sc = {}; let src = 'prior';
  const reliable = ph && ph.junk / ph.w < 0.55;
  for (const f of FAMS) sc[f] = prior[f] * (reliable ? 0.15 + ph.p[f] / ph.w : 1);
  if (reliable) src = 'photo';
  const best = FAMS.reduce((a, f) => (sc[f] > sc[a] ? f : a), 'A');
  const tot = FAMS.reduce((a, f) => a + sc[f], 0);
  const col = reliable ? ph.col.map((v) => Math.round(v / ph.w)) : null;
  out.push([b.i, best, Math.round((100 * sc[best]) / tot), src === 'photo' ? 1 : 0, ...(col ?? [-1, -1, -1])]);
  stats[`${best}/${src}`] = (stats[`${best}/${src}`] ?? 0) + 1;
}
fs.writeFileSync(`${OUT}/facade.json`, JSON.stringify({ v: 1, fields: ['alkis', 'family', 'confidence%', 'fromPhoto', 'r', 'g', 'b'], source: 'Zensus 2022 (Destatis, dl-de/by-2-0) · Mapillary (CC BY-SA 4.0) · CLIP', b: out }));
log('result:', JSON.stringify(stats));
