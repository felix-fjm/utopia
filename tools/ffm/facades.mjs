// Facade pilot, local stage: rectify Mapillary photos onto the LoD2 walls of the pilot area.
// usage: node tools/ffm/facades.mjs <mly dir with meta.json + jpgs> <out dir>
// Output: <out>/fac-<page>.jpg atlas pages (2048²) + facades.json { walls: { key: [page,u0,v0,u1,v1,valid,r,g,b] }, credits }
// Camera models after OpenSfM (perspective, fisheye, spherical); pose = Mapillary's SfM result (x_cam = R·(X_enu − C)).
import fs from 'node:fs';
import zlib from 'node:zlib';
import sharp from 'sharp';

const [dir, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const M = JSON.parse(fs.readFileSync(`${dir}/meta.json`, 'utf8'));
const imgs = new Map(M.images.map((i) => [i.id, i]));
const PXM = 8, MAXW = 512, MAXH = 384; // texels per metre, caps

function rod(r) { const th = Math.hypot(...r); if (th < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; const [x, y, z] = r.map((v) => v / th), c = Math.cos(th), s = Math.sin(th), v = 1 - c; return [[c + x * x * v, x * y * v - z * s, x * z * v + y * s], [y * x * v + z * s, c + y * y * v, y * z * v - x * s], [z * x * v - y * s, z * y * v + x * s, c + z * z * v]]; }
for (const im of M.images) { im.R = rod(im.rot); im.cz = im.alt != null && im.alt > 0.5 && im.alt < 6 ? im.alt : 2.2; }
/** world (x east, n north, up) → normalised image coords [0..1] or null */
function project(im, X, N, U) {
  const dx = X - im.x, dn = N - im.n, du = U - im.cz, R = im.R;
  const x = R[0][0] * dx + R[0][1] * dn + R[0][2] * du, y = R[1][0] * dx + R[1][1] * dn + R[1][2] * du, z = R[2][0] * dx + R[2][1] * dn + R[2][2] * du;
  if (im.cam === 'spherical' || im.cam === 'equirectangular') {
    const lon = Math.atan2(x, z), lat = Math.atan2(-y, Math.hypot(x, z));
    return [lon / (2 * Math.PI) + 0.5, 0.5 - lat / Math.PI];
  }
  if (z < 0.3) return null;
  const f = im.par?.[0] ?? 0.85, k1 = im.par?.[1] ?? 0, k2 = im.par?.[2] ?? 0, S = Math.max(im.w, im.h);
  let xn = x / z, yn = y / z;
  if (im.cam === 'fisheye') {
    const r = Math.hypot(xn, yn), th = Math.atan(r), d = 1 + k1 * th * th + k2 * th ** 4, s = r > 1e-9 ? (f * d * th) / r : f;
    xn *= s; yn *= s;
  } else {
    if (Math.abs(xn) > 2 || Math.abs(yn) > 2) return null;
    const r2 = xn * xn + yn * yn, d = 1 + k1 * r2 + k2 * r2 * r2;
    xn *= f * d; yn *= f * d;
  }
  return [(xn * S) / im.w + 0.5, (yn * S) / im.h + 0.5];
}

// ---------------------------------------------------------------- occluders: all walls' buildings as prisms (roof polygons)
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const buf = zlib.gunzipSync(fs.readFileSync('public/data/ffm/lod2r.bin.gz'));
const polys = []; // {b, r:[[x,n]..], top, bb}
{
  let o = 8; const n = buf.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ax = buf.readInt32LE(o + 4), ay = buf.readInt32LE(o + 8), nr = buf.readUInt16LE(o + 12); o += 14;
    const near = Math.abs(ax / 10) < 420 && Math.abs(ay / 10) < 420;
    for (let k = 0; k < nr; k++) {
      const nv = buf.readUInt16LE(o); o += 2; const r = []; let top = 0;
      for (let v = 0; v < nv; v++) { r.push([(ax + buf.readInt16LE(o)) / 10, (ay + buf.readInt16LE(o + 2)) / 10]); top = Math.max(top, buf.readInt16LE(o + 4) / 10); o += 6; }
      if (!near) continue;
      const bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of r) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
      polys.push({ b: i, r, top, bb });
    }
  }
}
const G = new Map(), C = 10; for (const [pi, p] of polys.entries()) for (let gx = Math.floor(p.bb[0] / C); gx <= Math.floor(p.bb[2] / C); gx++) for (let gy = Math.floor(p.bb[1] / C); gy <= Math.floor(p.bb[3] / C); gy++) { const k = gx * 100003 + gy; let l = G.get(k); if (!l) G.set(k, (l = [])); l.push(pi); }
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/** is the sight line camera → wall point blocked by another building? */
function blocked(im, X, N, U, ownB) {
  const dx = X - im.x, dn = N - im.n, L = Math.hypot(dx, dn), steps = Math.floor(L / 1.0);
  for (let s = 1; s < steps - 1; s++) {
    const t = s / steps, x = im.x + dx * t, n = im.n + dn * t, u = im.cz + (U - im.cz) * t;
    for (const pi of G.get(Math.floor(x / C) * 100003 + Math.floor(n / C)) ?? []) { const p = polys[pi]; if (p.b === ownB || u > p.top) continue; if (inR(x, n, p.r)) return true; }
  }
  return false;
}

// ---------------------------------------------------------------- pass 1: per wall, coverage of each candidate on a coarse grid
const SG = 8;
const plan = [];
let t0 = Date.now();
for (const w of M.walls) {
  if (!w.c.length) continue;
  const L = Math.hypot(w.q[0] - w.p[0], w.q[1] - w.p[1]), H = Math.max(w.p[2], w.q[2]);
  const top = (t) => w.p[2] + (w.q[2] - w.p[2]) * t;
  const cov = [];
  for (const [id, score] of w.c) {
    const im = imgs.get(id); if (!im) continue;
    const mask = new Uint8Array(SG * SG); let ok = 0, tot = 0;
    for (let j = 0; j < SG; j++) for (let i = 0; i < SG; i++) {
      const t = (i + 0.5) / SG, h = ((j + 0.5) / SG) * H;
      if (h > top(t)) continue; // above a gable edge: not part of the wall
      tot++;
      const X = w.p[0] + (w.q[0] - w.p[0]) * t, N = w.p[1] + (w.q[1] - w.p[1]) * t;
      // seen frontally enough and not from too close (people, cars, parked bikes fill close-ups)
      const vx = im.x - X, vn = im.n - N, vu = im.cz - h, vd = Math.hypot(vx, vn, vu);
      if (vd < 8 || (vx * w.nx + vn * w.nn) / vd < 0.55) continue;
      const uv = project(im, X + w.nx * 0.05, N + w.nn * 0.05, h);
      if (!uv || uv[0] < 0.01 || uv[0] > 0.99 || uv[1] < 0.01 || uv[1] > 0.99) continue;
      if (blocked(im, X + w.nx * 0.3, N + w.nn * 0.3, h, w.b)) continue;
      mask[j * SG + i] = 1; ok++;
    }
    if (tot) cov.push({ id, frac: ok / tot, score, mask });
  }
  cov.sort((a, b) => b.frac * (0.4 + b.score) - a.frac * (0.4 + a.score));
  if (!cov.length || cov[0].frac < 0.25) continue;
  const tw = Math.max(8, Math.min(MAXW, Math.round(L * PXM))), th = Math.max(8, Math.min(MAXH, Math.round(H * PXM)));
  plan.push({ w, L, H, tw, th, cov: cov.filter((c) => c.frac > 0.15).slice(0, 3), px: new Uint8Array(tw * th * 3), got: new Uint8Array(tw * th) });
}
console.log(`walls planned: ${plan.length}/${M.walls.length} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// ---------------------------------------------------------------- pass 2: decode each photo once, paint all walls using it
const users = new Map();
for (const [pi, p] of plan.entries()) p.cov.forEach((c, rank) => { let l = users.get(c.id); if (!l) users.set(c.id, (l = [])); l.push([pi, rank]); });
// paint in rank order: primary photos first, fills afterwards. A candidate is rejected when what it shows of the wall
// is mostly dark (night, tunnel shots) or mostly foliage (a tree in front of the facade) – then the next one is tried.
let rejected = 0;
for (const rank of [0, 1, 2]) {
  for (const [id, list] of users) {
    const mine = list.filter((l) => l[1] === rank); if (!mine.length) continue;
    const im = imgs.get(id);
    const { data, info } = await sharp(`${dir}/${id}.jpg`).raw().toBuffer({ resolveWithObject: true });
    const W = info.width, Hh = info.height, ch = info.channels;
    for (const [pi] of mine) {
      const p = plan[pi], w = p.w, c = p.cov[rank];
      const tmp = [];
      let lum = 0, green = 0;
      for (let j = 0; j < p.th; j++) for (let i = 0; i < p.tw; i++) {
        const k = j * p.tw + i; if (p.got[k]) continue;
        const t = (i + 0.5) / p.tw, h = (1 - (j + 0.5) / p.th) * p.H;
        if (h > w.p[2] + (w.q[2] - w.p[2]) * t) continue;
        const mi = Math.min(SG - 1, Math.floor(t * SG)), mj = Math.min(SG - 1, Math.floor((h / p.H) * SG));
        if (!c.mask[mj * SG + mi]) continue;
        const uv = project(im, w.p[0] + (w.q[0] - w.p[0]) * t + w.nx * 0.05, w.p[1] + (w.q[1] - w.p[1]) * t + w.nn * 0.05, h);
        if (!uv) continue;
        const fx = uv[0] * W - 0.5, fy = uv[1] * Hh - 0.5;
        if (fx < 0 || fy < 0 || fx >= W - 1 || fy >= Hh - 1) continue;
        const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
        const px = [0, 0, 0];
        for (let q = 0; q < 3; q++) {
          const a = data[(y0 * W + x0) * ch + q], b = data[(y0 * W + x0 + 1) * ch + q], cc = data[((y0 + 1) * W + x0) * ch + q], d = data[((y0 + 1) * W + x0 + 1) * ch + q];
          px[q] = Math.round(a * (1 - ax) * (1 - ay) + b * ax * (1 - ay) + cc * (1 - ax) * ay + d * ax * ay);
        }
        tmp.push(k, px[0], px[1], px[2]);
        lum += (px[0] + px[1] + px[2]) / 3;
        if (px[1] > px[0] * 1.12 && px[1] > px[2] * 1.05) green++;
      }
      const n = tmp.length / 4;
      if (!n) continue;
      if (lum / n < 48 || green / n > 0.3) { rejected++; continue; }
      for (let m = 0; m < tmp.length; m += 4) { const k = tmp[m]; p.px[k * 3] = tmp[m + 1]; p.px[k * 3 + 1] = tmp[m + 2]; p.px[k * 3 + 2] = tmp[m + 3]; p.got[k] = rank + 1; }
    }
  }
}
console.log(`candidates rejected (dark / foliage): ${rejected}`);

// ---------------------------------------------------------------- fill gaps, colour, pack into atlas pages
const PAGE = 2048, pages = [];
let page = null, sx = 0, sy = 0, rowH = 0;
const masks = []; let mpage = null;
const newPage = () => { page = Buffer.alloc(PAGE * PAGE * 3, 128); pages.push(page); mpage = Buffer.alloc(PAGE * PAGE, 0); masks.push(mpage); sx = 0; sy = 0; rowH = 0; };
newPage();
const index = {};
const credits = new Map();
plan.sort((a, b) => b.th - a.th);
for (const p of plan) {
  let n = 0; const cols = [];
  for (let k = 0; k < p.got.length; k++) if (p.got[k]) { n++; if (k % 3 === 0) cols.push([p.px[k * 3], p.px[k * 3 + 1], p.px[k * 3 + 2]]); }
  const inWall = (() => { let s = 0; for (let j = 0; j < p.th; j++) for (let i = 0; i < p.tw; i++) { const t = (i + 0.5) / p.tw, h = (1 - (j + 0.5) / p.th) * p.H; if (h <= p.w.p[2] + (p.w.q[2] - p.w.p[2]) * t) s++; } return s; })();
  const valid = n / Math.max(1, inWall);
  if (valid < 0.3) continue;
  // facade tone: median of the brighter 60 % (windows and shadows are darker)
  cols.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const br = cols.slice(Math.floor(cols.length * 0.4));
  const med = (q) => { const v = br.map((c) => c[q]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] ?? 128; };
  const tone = [med(0), med(1), med(2)];
  // gaps: tone (the client blends them with the drawn facade)
  for (let k = 0; k < p.got.length; k++) if (!p.got[k]) { p.px[k * 3] = tone[0]; p.px[k * 3 + 1] = tone[1]; p.px[k * 3 + 2] = tone[2]; }
  if (sx + p.tw + 2 > PAGE) { sx = 0; sy += rowH + 2; rowH = 0; }
  if (sy + p.th + 2 > PAGE) newPage();
  for (let j = 0; j < p.th; j++) page.set(p.px.subarray(j * p.tw * 3, (j + 1) * p.tw * 3), ((sy + j) * PAGE + sx) * 3);
  // mask: 255 where the photo shows the wall, 0 in gaps (the client draws its own facade there)
  for (let j = 0; j < p.th; j++) for (let i = 0; i < p.tw; i++) mpage[(sy + j) * PAGE + sx + i] = p.got[j * p.tw + i] ? 255 : 0;
  const key = `${Math.round(p.w.p[0] * 10)},${Math.round(p.w.p[1] * 10)},${Math.round(p.w.q[0] * 10)},${Math.round(p.w.q[1] * 10)}`;
  index[key] = [pages.length - 1, sx / PAGE, sy / PAGE, (sx + p.tw) / PAGE, (sy + p.th) / PAGE, Math.round(valid * 100) / 100, ...tone, Math.round(p.H * 10) / 10];
  for (const c of p.cov) { const im = imgs.get(c.id); if (im?.by) credits.set(im.by, (credits.get(im.by) ?? 0) + 1); }
  sx += p.tw + 2; rowH = Math.max(rowH, p.th);
}
for (const [i, pg] of pages.entries()) {
  await sharp(pg, { raw: { width: PAGE, height: PAGE, channels: 3 } }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/fac-${i}.jpg`);
  // soft edges: blur the mask a little, store at half resolution
  await sharp(masks[i], { raw: { width: PAGE, height: PAGE, channels: 1 } }).blur(1.5).resize(PAGE / 2, PAGE / 2).png({ compressionLevel: 9 }).toFile(`${out}/fac-${i}-m.png`);
}
fs.writeFileSync(`${out}/facades.json`, JSON.stringify({ license: 'Fotos: Mapillary-Mitwirkende, CC BY-SA 4.0', credits: [...credits.keys()], walls: index }));
console.log(`facade walls: ${Object.keys(index).length}, atlas pages: ${pages.length}, contributors: ${credits.size}`);
