// Phase 1 of the facade project (GitHub Actions): rectified street photos per facade face.
//  - facade faces = merged straight runs of each ALKIS footprint, without party walls, wall top from LoD2 eaves
//  - candidates: Mapillary (SfM pose, CC BY-SA 4.0) + Panoramax (GPS + azimuth, open licences)
//  - per face the best 2–4 photos (coverage, sharpness on the wall, frontality, no building in between, recent)
//  - each photo is resampled onto the wall plane: frontal, true aspect ratio, ~20 px per metre, max 512 px
// env: ERA_SHARD=k/n (parallel runs), FAC_SMOKE=1 (small area, all crops into the results branch)
// output: ffm-out/faces.json, ffm-out/crops.json, ffm-out/release/facphotos-<k>.tar (all crops), ffm-out/sample/*.jpg
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import sharp from 'sharp';

const OUT = 'ffm-out';
fs.mkdirSync(`${OUT}/crops`, { recursive: true });
fs.mkdirSync(`${OUT}/sample`, { recursive: true });
const log = (...a) => { const s = a.join(' '); console.log(s); fs.appendFileSync(`${OUT}/log.txt`, s + '\n'); };
const TOKEN = process.env.MAPILLARY_TOKEN ?? '';
const SMOKE = process.env.FAC_SMOKE === '1';
const [SH, NSH] = (process.env.ERA_SHARD ?? '0/1').split('/').map(Number);
const BB = SMOKE ? [8.6745, 50.1095, 8.6835, 50.1135] : [8.655, 50.100, 8.700, 50.122];
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const [OX, OY] = K.origin;
const t0 = Date.now();
const mins = () => ((Date.now() - t0) / 60000).toFixed(1);

// ---------------------------------------------------------------- geo
const A_ = 6378137, F_ = 1 / 298.257222101, E2 = F_ * (2 - F_);
function utm32(lat, lon) {
  const k0 = 0.9996, ep2 = E2 / (1 - E2), phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = A_ / Math.sqrt(1 - E2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = A_ * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}
const [E0, N0] = utm32(BB[1], BB[0]), [E1, N1] = utm32(BB[3], BB[2]);
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; };
const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };

// ---------------------------------------------------------------- LoD2 roofs: occluders + eave heights
const roofs = []; // {ai, r, zs, top, bb}
{
  const buf = zlib.gunzipSync(fs.readFileSync('public/data/ffm/lod2r.bin.gz'));
  let o = 8; const n = buf.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ai = buf.readInt32LE(o), ax = buf.readInt32LE(o + 4), ay = buf.readInt32LE(o + 8), nr = buf.readUInt16LE(o + 12); o += 14;
    for (let k = 0; k < nr; k++) {
      const nv = buf.readUInt16LE(o); o += 2; const r = [], zs = []; let top = 0;
      for (let v = 0; v < nv; v++) { r.push([(ax + buf.readInt16LE(o)) / 10, (ay + buf.readInt16LE(o + 2)) / 10]); const z = buf.readInt16LE(o + 4) / 10; zs.push(z); top = Math.max(top, z); o += 6; }
      const bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of r) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
      if (bb[2] + OX < E0 - 300 || bb[0] + OX > E1 + 300 || bb[3] + OY < N0 - 300 || bb[1] + OY > N1 + 300) continue;
      roofs.push({ ai, r, zs, top, bb });
    }
  }
}
const RG = new Map(), RC = 10;
for (const [pi, p] of roofs.entries()) for (let gx = Math.floor(p.bb[0] / RC); gx <= Math.floor(p.bb[2] / RC); gx++) for (let gy = Math.floor(p.bb[1] / RC); gy <= Math.floor(p.bb[3] / RC); gy++) { const k = gx * 100003 + gy; let l = RG.get(k); if (!l) RG.set(k, (l = [])); l.push(pi); }
const roofsOf = new Map(); roofs.forEach((p, pi) => { if (p.ai < 0) return; let l = roofsOf.get(p.ai); if (!l) roofsOf.set(p.ai, (l = [])); l.push(pi); });
/** sight line camera → wall point passes through another building below its roof? */
function blocked(cx, cy, cz, X, Y, Z, own) {
  const dx = X - cx, dy = Y - cy, L = Math.hypot(dx, dy), steps = Math.floor(L / 1.5);
  for (let s = 1; s < steps; s++) {
    const t = s / steps, x = cx + dx * t, y = cy + dy * t, z = cz + (Z - cz) * t;
    for (const pi of RG.get(Math.floor(x / RC) * 100003 + Math.floor(y / RC)) ?? []) { const p = roofs[pi]; if (p.ai === own || z > p.top || x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3]) continue; if (inR(x, y, p.r)) return true; }
  }
  return false;
}

// ---------------------------------------------------------------- facade faces
const foot = []; // all visible ALKIS footprints (for party walls)
K.b.forEach((b, i) => { if (b[6] === 1) return; const r = dec(b[5][0][0]); let bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of r) bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; foot.push({ i, r, bb, h: b[0] / 10, cls: b[1] }); });
const FG = new Map(), FC = 20;
for (const [k, f] of foot.entries()) for (let gx = Math.floor(f.bb[0] / FC); gx <= Math.floor(f.bb[2] / FC); gx++) for (let gy = Math.floor(f.bb[1] / FC); gy <= Math.floor(f.bb[3] / FC); gy++) { const key = gx * 100003 + gy; let l = FG.get(key); if (!l) FG.set(key, (l = [])); l.push(k); }
const insideOther = (x, y, own) => (FG.get(Math.floor(x / FC) * 100003 + Math.floor(y / FC)) ?? []).some((k) => foot[k].i !== own && inR(x, y, foot[k].r));

const faces = []; // {ai, f, ax, ay, bx, by, L, nx, ny, top, h}
for (const f of foot) {
  const cx = (f.bb[0] + f.bb[2]) / 2, cy = (f.bb[1] + f.bb[3]) / 2;
  if (cx + OX < E0 || cx + OX > E1 || cy + OY < N0 || cy + OY > N1) continue;
  if (f.i % NSH !== SH || f.h < 4) continue;
  let r = f.r.slice(); if (r.length > 2 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop();
  if (r.length < 3) continue;
  // merge almost collinear consecutive edges into straight runs
  const runs = []; let cur = [r[0]];
  for (let k = 1; k <= r.length; k++) {
    const p = r[k % r.length]; cur.push(p);
    const a = cur[0], b = p;
    const ok = cur.every((q) => segDist(q[0], q[1], a[0], a[1], b[0], b[1]) < 0.7);
    if (!ok) { cur.pop(); runs.push(cur); cur = [cur.at(-1), p]; }
  }
  runs.push(cur);
  // the last run may continue into the first
  if (runs.length > 1) { const a = runs.at(-1), b = runs[0], m = [...a, ...b.slice(1)]; if (m.every((q) => segDist(q[0], q[1], m[0][0], m[0][1], m.at(-1)[0], m.at(-1)[1]) < 0.7)) { runs[0] = m; runs.pop(); } }
  let fi = 0;
  for (const run of runs) {
    const [ax, ay] = run[0], [bx, by] = run.at(-1), L = Math.hypot(bx - ax, by - ay);
    if (L < 4) continue;
    let nx = (by - ay) / L, ny = -(bx - ax) / L;
    if (inR((ax + bx) / 2 + nx * 0.4, (ay + by) / 2 + ny * 0.4, f.r)) { nx = -nx; ny = -ny; }
    // party wall: the ground outside belongs to another building
    let party = 0; for (const t of [0.2, 0.5, 0.8]) if (insideOther(ax + (bx - ax) * t + nx * 0.7, ay + (by - ay) * t + ny * 0.7, f.i)) party++;
    if (party >= 2) continue;
    // wall top = eave: lowest roof vertex near this run (gables: the lower ends); fallback full height
    // roofs right behind this wall (any LoD2 part, the ALKIS link is not always there) → lowest vertex near the wall
    let eave = Infinity; const near = new Set();
    for (const t of [0.2, 0.5, 0.8]) { const x = ax + (bx - ax) * t - nx * 1.5, y = ay + (by - ay) * t - ny * 1.5; for (const pi of RG.get(Math.floor(x / RC) * 100003 + Math.floor(y / RC)) ?? []) if (inR(x, y, roofs[pi].r)) near.add(pi); }
    for (const pi of roofsOf.get(f.i) ?? []) near.add(pi);
    for (const pi of near) { const p = roofs[pi]; if (!p) continue; p.r.forEach(([x, y], v) => { if (segDist(x, y, ax, ay, bx, by) < 3) eave = Math.min(eave, p.zs[v]); }); }
    const top = Math.max(3, Math.min(f.h, Number.isFinite(eave) && eave > 2.5 ? eave : f.h));
    faces.push({ ai: f.i, f: fi++, ax, ay, bx, by, L, nx, ny, top, h: f.h });
  }
}
log(`shard ${SH}/${NSH}: facade faces ${faces.length} on ${new Set(faces.map((f) => f.ai)).size} buildings (${mins()} min)`);

// ---------------------------------------------------------------- photos: Mapillary
const get = async (url) => { for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(90000) }); if (r.ok) return r.json(); if ([400, 401, 403].includes(r.status)) { log('http', r.status); return null; } } catch { /* retry */ } await new Promise((s) => setTimeout(s, 2500 * (i + 1))); } return null; };
const imgs = [];
const FIELDS = 'id,captured_at,computed_geometry,computed_rotation,computed_altitude,camera_parameters,camera_type,width,height,is_pano,thumb_2048_url,sequence,creator';
async function mly(b, depth = 0) {
  const j = await get(`https://graph.mapillary.com/images?access_token=${encodeURIComponent(TOKEN)}&fields=${FIELDS}&bbox=${b.map((v) => v.toFixed(6)).join(',')}&limit=2000`);
  const d = j?.data ?? [];
  if (d.length >= 2000 && depth < 6) { const mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2; for (const q of [[b[0], b[1], mx, my], [mx, b[1], b[2], my], [b[0], my, mx, b[3]], [mx, my, b[2], b[3]]]) await mly(q, depth + 1); return; }
  for (const im of d) {
    if (!im.computed_geometry || !im.computed_rotation || !im.thumb_2048_url || !im.width) continue;
    const [e, n] = utm32(im.computed_geometry.coordinates[1], im.computed_geometry.coordinates[0]);
    const pano = !!im.is_pano || im.camera_type === 'spherical' || im.camera_type === 'equirectangular';
    imgs.push({ src: 'mly', id: im.id, x: e - OX, y: n - OY, z: im.computed_altitude > 0.5 && im.computed_altitude < 6 ? im.computed_altitude : 2.2, rot: im.computed_rotation, cam: pano ? 'pano' : im.camera_type === 'fisheye' ? 'fisheye' : 'persp', par: im.camera_parameters, ar: pano ? 2 : im.width / im.height, t: im.captured_at ?? 0, seq: im.sequence ?? '', by: im.creator?.username ?? '', url: im.thumb_2048_url, lic: 'CC BY-SA 4.0' });
  }
}
const S = 0.003;
if (TOKEN) for (let lon = BB[0]; lon < BB[2]; lon += S) for (let lat = BB[1]; lat < BB[3]; lat += S) await mly([lon - 0.0006, lat - 0.0004, Math.min(lon + S, BB[2]) + 0.0006, Math.min(lat + S, BB[3]) + 0.0004]);
{ const seen = new Set(); for (let k = imgs.length - 1; k >= 0; k--) { if (seen.has(imgs[k].id)) imgs.splice(k, 1); else seen.add(imgs[k].id); } }
log(`mapillary photos with pose: ${imgs.length} (${mins()} min)`);

// ---------------------------------------------------------------- photos: Panoramax (position + azimuth only; level camera assumed)
{
  const n0 = imgs.length, ids = new Set(), PS = 0.003;
  for (let lon = BB[0]; lon < BB[2]; lon += PS) for (let lat = BB[1]; lat < BB[3]; lat += PS) {
    const bb = [lon, lat, Math.min(lon + PS, BB[2]), Math.min(lat + PS, BB[3])].map((v) => v.toFixed(5)).join(',');
    let url = `https://api.panoramax.xyz/api/search?bbox=${bb}&limit=500`, pages = 0;
    while (url && pages < 20) {
      const j = await get(url); if (!j) break;
      for (const f of j.features ?? []) {
        if (ids.has(f.id)) continue; ids.add(f.id);
        const [lo, la] = f.geometry?.coordinates ?? []; const p = f.properties ?? {};
        const az = p['view:azimuth'], fov = p['pers:interior_orientation']?.field_of_view ?? 0, href = f.assets?.hd?.href ?? f.assets?.sd?.href;
        if (la == null || az == null || !href || (fov < 360 && !(fov > 30 && fov < 140))) continue;
        const [e, n] = utm32(la, lo);
        imgs.push({ src: 'pnx', id: f.id, x: e - OX, y: n - OY, z: 2.2, yaw: (az * Math.PI) / 180, fov: (fov * Math.PI) / 180, cam: fov >= 360 ? 'pano' : 'level', ar: fov >= 360 ? 2 : 4 / 3, t: Date.parse(p.datetime ?? '') || 0, seq: f.collection ?? '', by: (p['geovisio:producer'] ?? '').toString(), url: href, lic: p.license ?? 'open' });
      }
      url = (j.links ?? []).find((l) => l.rel === 'next')?.href ?? null; pages++;
    }
  }
  log(`panoramax photos: ${imgs.length - n0} (${mins()} min)`);
}
function rod(r) { const th = Math.hypot(...r); if (th < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; const [x, y, z] = r.map((v) => v / th), c = Math.cos(th), s = Math.sin(th), v = 1 - c; return [[c + x * x * v, x * y * v - z * s, x * z * v + y * s], [y * x * v + z * s, c + y * y * v, y * z * v - x * s], [z * x * v - y * s, z * y * v + x * s, c + z * z * v]]; }
/** world point → normalised image coords [u, v] (0..1) or null; uses im.ar until the real size is known */
function project(im, X, Y, Z) {
  const dx = X - im.x, dy = Y - im.y, dz = Z - im.z;
  let x, y, z;
  if (im.src === 'mly') { im.R ??= rod(im.rot); const R = im.R; x = R[0][0] * dx + R[0][1] * dy + R[0][2] * dz; y = R[1][0] * dx + R[1][1] * dy + R[1][2] * dz; z = R[2][0] * dx + R[2][1] * dy + R[2][2] * dz; }
  else { const s = Math.sin(im.yaw), c = Math.cos(im.yaw); x = dx * c - dy * s; z = dx * s + dy * c; y = -dz; }
  if (im.cam === 'pano') { let u = Math.atan2(x, z) / (2 * Math.PI) + 0.5; return [u, 0.5 - Math.atan2(-y, Math.hypot(x, z)) / Math.PI]; }
  if (z < 0.5) return null;
  let xn = x / z, yn = y / z;
  if (im.src === 'pnx') { const f = 0.5 / Math.tan(im.fov / 2); return [0.5 + xn * f, 0.5 + yn * f * im.ar]; }
  const f = im.par?.[0] ?? 0.85, k1 = im.par?.[1] ?? 0, k2 = im.par?.[2] ?? 0;
  if (im.cam === 'fisheye') { const r = Math.hypot(xn, yn), th = Math.atan(r), d = 1 + k1 * th * th + k2 * th ** 4, s = r > 1e-9 ? (f * d * th) / r : f; xn *= s; yn *= s; }
  else { if (Math.abs(xn) > 2.5 || Math.abs(yn) > 2.5) return null; const r2 = xn * xn + yn * yn, d = 1 + k1 * r2 + k2 * r2 * r2; xn *= f * d; yn *= f * d; }
  const ar = im.ar; // OpenSfM normalises by max(w, h)
  return ar >= 1 ? [xn + 0.5, yn * ar + 0.5] : [xn / ar + 0.5, yn + 0.5];
}
// SfM poses can be wrong (upside-down or tilted cameras): keep cameras whose image 'down' points down in the world
{ const n0 = imgs.length; for (let k = imgs.length - 1; k >= 0; k--) { const im = imgs[k]; if (im.src !== 'mly') continue; im.R = rod(im.rot); if (im.R[1][2] > -0.85) imgs.splice(k, 1); } log(`dropped tilted/upside-down poses: ${n0 - imgs.length}`); }
const IG = new Map(), IC = 30;
for (const im of imgs) { const k = Math.floor(im.x / IC) * 100003 + Math.floor(im.y / IC); let l = IG.get(k); if (!l) IG.set(k, (l = [])); l.push(im); }

// ---------------------------------------------------------------- candidates per face
const MAXD = 60, CAP = 30; // max distance; rectify only the lowest 30 m of high-rises (features); landmarks get their own pass later
const TS = [0.12, 0.37, 0.63, 0.88], HS = [0.2, 0.5, 0.8];
const jobs = [];
const now = Date.now();
for (const fc of faces) {
  const mx = (fc.ax + fc.bx) / 2, my = (fc.ay + fc.by) / 2, H = Math.min(fc.top, CAP);
  const cands = [];
  const g = Math.ceil(MAXD / IC);
  for (let gx = -g; gx <= g; gx++) for (let gy = -g; gy <= g; gy++) for (const im of IG.get((Math.floor(mx / IC) + gx) * 100003 + Math.floor(my / IC) + gy) ?? []) {
    const dx = im.x - mx, dy = im.y - my, d = Math.hypot(dx, dy);
    if (d < 7 || d > MAXD) continue;
    const front = (dx * fc.nx + dy * fc.ny) / d; if (front < 0.55) continue;
    const NP = TS.length * HS.length, inFrame = [];
    for (const t of TS) for (const hh of HS) {
      const X = fc.ax + (fc.bx - fc.ax) * t + fc.nx * 0.1, Y = fc.ay + (fc.by - fc.ay) * t + fc.ny * 0.1, Z = hh * H;
      const uv = project(im, X, Y, Z);
      if (uv && uv[0] > 0.01 && uv[0] < 0.99 && uv[1] > 0.01 && uv[1] < 0.99) inFrame.push([X, Y, Z]);
    }
    if (inFrame.length < 0.4 * NP) continue;
    let ok = 0, miss = 0;
    for (const [X, Y, Z] of inFrame) { if (blocked(im.x, im.y, im.z, X + fc.nx * 0.3, Y + fc.ny * 0.3, Z, fc.ai)) { if (++miss > inFrame.length - 0.4 * NP) break; } else ok++; }
    const cov = ok / NP;
    if (cov < 0.4) continue;
    // sharpness on the wall: image pixels per metre along the face (2048 px wide thumbnails)
    const pa = project(im, fc.ax + (fc.bx - fc.ax) * 0.25, fc.ay + (fc.by - fc.ay) * 0.25, H * 0.4), pb = project(im, fc.ax + (fc.bx - fc.ax) * 0.75, fc.ay + (fc.by - fc.ay) * 0.75, H * 0.4);
    if (!pa || !pb) continue;
    let du = Math.abs(pb[0] - pa[0]); if (im.cam === 'pano' && du > 0.5) du = 1 - du;
    const ppm = (du * 2048) / (fc.L * 0.5);
    if (ppm < 9) continue;
    const age = (now - im.t) / 3.15e10;
    const score = cov * Math.min(1, ppm / 35) * Math.sqrt(front) * (1 / (1 + Math.max(0, age - 3) * 0.08)) * (im.src === 'pnx' ? 0.6 : 1) * (im.cam === 'pano' ? 0.85 : 1);
    cands.push({ im, cov, ppm, d, front, score });
  }
  cands.sort((a, b) => b.score - a.score);
  // diversity: other sequences / positions first
  const pick = [];
  for (const c of cands) { if (pick.length >= 6) break; if (pick.some((p) => p.im.seq === c.im.seq && Math.hypot(p.im.x - c.im.x, p.im.y - c.im.y) < 10)) continue; pick.push(c); }
  fc.best = pick[0]?.score ?? 0;
  fc.cands = pick;
}
// per building: main face 4 candidates, up to 2 more faces with 2 each (corner buildings, two street fronts)
const byB = new Map(); for (const fc of faces) { let l = byB.get(fc.ai); if (!l) byB.set(fc.ai, (l = [])); l.push(fc); }
for (const [, list] of byB) {
  const ranked = list.filter((f) => f.cands.length).sort((a, b) => b.best * Math.sqrt(b.L) - a.best * Math.sqrt(a.L));
  ranked.slice(0, 3).forEach((fc, r) => { fc.cands.slice(0, r === 0 ? 6 : 3).forEach((c, k) => jobs.push({ fc, ...c, k })); fc.used = true; });
}
log(`buildings with candidates: ${[...byB.values()].filter((l) => l.some((f) => f.used)).length}/${byB.size}, crops planned: ${jobs.length} (${mins()} min)`);

// ---------------------------------------------------------------- download, rectify, write
const byImg = new Map(); for (const j of jobs) { let l = byImg.get(j.im.id); if (!l) byImg.set(j.im.id, (l = [])); l.push(j); }
const crops = [];
const ids = [...byImg.keys()]; let qi = 0, done = 0, failed = 0;
const PXM = 20, MAXPX = 512;
async function worker() {
  while (qi < ids.length) {
    const list = byImg.get(ids[qi++]), im = list[0].im;
    let buf = null;
    for (let t = 0; t < 3 && !buf; t++) { try { const r = await fetch(im.url, { signal: AbortSignal.timeout(90000) }); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); } catch { /* retry */ } }
    if (!buf) { failed += list.length; continue; }
    let data, W, Hh;
    try { const o = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true }); data = o.data; W = o.info.width; Hh = o.info.height; } catch { failed += list.length; continue; }
    im.ar = W / Hh;
    for (const j of list) {
      const fc = j.fc, H = Math.min(fc.top, CAP);
      let sc = PXM; if (fc.L * sc > MAXPX) sc = MAXPX / fc.L; if (H * sc > MAXPX) sc = MAXPX / H;
      const tw = Math.max(16, Math.round(fc.L * sc)), th = Math.max(16, Math.round(H * sc));
      const outb = Buffer.alloc(tw * th * 3, 128);
      // coarse visibility (other buildings in front) on a 12 × 8 grid
      const GX = 12, GY = 8, vis = new Uint8Array(GX * GY);
      for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) { const t = (gx + 0.5) / GX, Z = (1 - (gy + 0.5) / GY) * H; const X = fc.ax + (fc.bx - fc.ax) * t, Y = fc.ay + (fc.by - fc.ay) * t; vis[gy * GX + gx] = blocked(im.x, im.y, im.z, X + fc.nx * 0.3, Y + fc.ny * 0.3, Z, fc.ai) ? 0 : 1; }
      let got = 0;
      for (let py = 0; py < th; py++) {
        const Z = (1 - (py + 0.5) / th) * H;
        for (let px = 0; px < tw; px++) {
          const t = (px + 0.5) / tw;
          if (!vis[Math.min(GY - 1, Math.floor((py / th) * GY)) * GX + Math.min(GX - 1, Math.floor((px / tw) * GX))]) continue;
          const uv = project(im, fc.ax + (fc.bx - fc.ax) * t + fc.nx * 0.05, fc.ay + (fc.by - fc.ay) * t + fc.ny * 0.05, Z);
          if (!uv) continue;
          let fx = uv[0] * W - 0.5; const fy = uv[1] * Hh - 0.5;
          if (im.cam === 'pano') fx = ((fx % W) + W) % W;
          if (fx < 0 || fy < 0 || fx >= W - 1 || fy >= Hh - 1) continue;
          const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, o = (py * tw + px) * 3;
          for (let q = 0; q < 3; q++) {
            const a = data[(y0 * W + x0) * 3 + q], b = data[(y0 * W + x0 + 1) * 3 + q], c = data[((y0 + 1) * W + x0) * 3 + q], d = data[((y0 + 1) * W + x0 + 1) * 3 + q];
            outb[o + q] = a * (1 - ax) * (1 - ay) + b * ax * (1 - ay) + c * (1 - ax) * ay + d * ax * ay;
          }
          got++;
        }
      }
      const valid = got / (tw * th);
      if (valid < 0.35) continue;
      // a correctly rectified facade has its edges horizontal/vertical; a wrong pose gives slanted, receding lines
      let strong = 0, axis = 0, sky = 0, topN = 0;
      const lum = (x, y) => { const o = (y * tw + x) * 3; return outb[o] * 0.3 + outb[o + 1] * 0.59 + outb[o + 2] * 0.11; };
      const fill = (x, y) => { const o = (y * tw + x) * 3; return outb[o] === 128 && outb[o + 1] === 128 && outb[o + 2] === 128; };
      for (let y = 1; y < th - 1; y += 2) for (let x = 1; x < tw - 1; x += 2) {
        if (fill(x, y) || fill(x - 1, y) || fill(x + 1, y) || fill(x, y - 1) || fill(x, y + 1)) continue;
        const gx = lum(x + 1, y) - lum(x - 1, y), gy = lum(x, y + 1) - lum(x, y - 1), m = Math.hypot(gx, gy);
        if (m < 40) continue;
        strong++; const a = Math.abs(Math.atan2(gy, gx)) % (Math.PI / 2); if (a < 0.14 || a > Math.PI / 2 - 0.14) axis++;
      }
      for (let y = 0; y < Math.max(2, th * 0.15); y++) for (let x = 0; x < tw; x += 2) { if (fill(x, y)) continue; topN++; const o = (y * tw + x) * 3; if (outb[o + 2] > 150 && outb[o + 2] >= outb[o] + 12 && outb[o + 2] >= outb[o + 1]) sky++; }
      const straight = strong > 30 ? axis / strong : 0, skyFrac = topN ? sky / topN : 0;
      if (straight < 0.32) { j.rej = 'slanted'; continue; }
      j.final = j.score * (0.4 + straight) * (1 - 0.7 * skyFrac) * (0.5 + valid);
      j.straight = straight; j.sky = skyFrac;
      const name = `${fc.ai}_${fc.f}_${j.k}.jpg`;
      await sharp(outb, { raw: { width: tw, height: th, channels: 3 } }).jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/crops/${name}`);
      crops.push({ straight: +j.straight.toFixed(2), sky: +j.sky.toFixed(2), final: +j.final.toFixed(3), name, ai: fc.ai, face: fc.f, k: j.k, src: im.src, id: im.id, date: im.t ? new Date(im.t).toISOString().slice(0, 10) : '', by: im.by, lic: im.lic, d: Math.round(j.d), front: +j.front.toFixed(2), ppm: Math.round(j.ppm), cov: +j.cov.toFixed(2), valid: +valid.toFixed(2), score: +j.score.toFixed(3), w: tw, h: th, mpp: +(1 / sc).toFixed(3) });
    }
    if (++done % 500 === 0) log(`photos ${done}/${ids.length}, crops ${crops.length}, ${mins()} min`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
const rej = jobs.filter((j) => j.rej).length;
{
  const byFace = new Map(); for (const c of crops) { const k = `${c.ai}_${c.face}`; let l = byFace.get(k); if (!l) byFace.set(k, (l = [])); l.push(c); }
  const keepSet = new Set();
  for (const [, l] of byFace) { l.sort((a, b) => b.final - a.final); const main = l[0].k !== undefined && faces.find((f) => f.ai === l[0].ai && f.f === l[0].face); l.slice(0, 4).forEach((c) => keepSet.add(c.name)); }
  for (let k = crops.length - 1; k >= 0; k--) if (!keepSet.has(crops[k].name)) { fs.rmSync(`${OUT}/crops/${crops[k].name}`); crops.splice(k, 1); }
}
log(`crops kept: ${crops.length}, rejected as slanted: ${rej}, failed: ${failed} (${mins()} min)`);

// ---------------------------------------------------------------- outputs
fs.writeFileSync(`${OUT}/faces.json`, JSON.stringify({ v: 1, fields: ['alkis', 'face', 'ax', 'ay', 'bx', 'by', 'top', 'nx', 'ny', 'used'], faces: faces.map((f) => [f.ai, f.f, +f.ax.toFixed(2), +f.ay.toFixed(2), +f.bx.toFixed(2), +f.by.toFixed(2), +f.top.toFixed(1), +f.nx.toFixed(3), +f.ny.toFixed(3), f.used ? 1 : 0]) }));
fs.writeFileSync(`${OUT}/crops.json`, JSON.stringify({ v: 1, shard: `${SH}/${NSH}`, licence: 'Mapillary contributors (CC BY-SA 4.0); Panoramax contributors (licence per photo)', crops }));
// every 40th crop (all in smoke runs) into the results branch for checking, the full set as a release asset
const keep = SMOKE ? crops : crops.filter((_, k) => k % 40 === 0);
for (const c of keep) fs.copyFileSync(`${OUT}/crops/${c.name}`, `${OUT}/sample/${c.name}`);
fs.mkdirSync(`${OUT}/release`, { recursive: true });
execSync(`tar -cf ${OUT}/release/facphotos-${SMOKE ? 'smoke' : SH}.tar -C ${OUT} crops crops.json faces.json`);
fs.rmSync(`${OUT}/crops`, { recursive: true });
log(`done (${mins()} min)`);
