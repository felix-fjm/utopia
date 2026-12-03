// Frankfurt Kataster-Stadt, stage 2 (runs on GitHub Actions – needs open internet):
//  1. LoD2 3D building models Hessen (INSPIRE WFS bu-core3d, EPSG:4979 = lat/lon + ellipsoidal height):
//     real roof shapes and measured heights → ffm-out/lod2.bin.gz, heights merged into kataster.json
//  2. Digital orthophotos DOP20 (WMS) → one overview image + a 1024² photo per 400 m chunk
// Both: © HVBG, Datenlizenz Deutschland – Zero – 2.0.
import fs from 'node:fs';
import zlib from 'node:zlib';
import sharp from 'sharp';

const OUT = 'ffm-out';
fs.mkdirSync(`${OUT}/ortho`, { recursive: true });
const log = (...a) => { console.log(...a); fs.appendFileSync(`${OUT}/log.txt`, a.join(' ') + '\n'); };
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const [OX, OY] = K.origin, [X0, Y0, X1, Y1] = K.bbox;
const CHUNK = 400, MARGIN = 40;

function utm32(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}
function utmInv(x, y) { let lat = 50.11, lon = 8.68; for (let i = 0; i < 8; i++) { const [px, py] = utm32(lat, lon); lon += (x - px) / 71500; lat += (y - py) / 111200; } return [lat, lon]; }
async function fetchRetry(url, kind = 'text', tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'utopia-ffm-build' }, signal: AbortSignal.timeout(180000) });
      if (r.ok) return kind === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
      log('http', r.status, url.slice(0, 180));
    } catch (e) { log('err', String(e).slice(0, 140)); }
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  return null;
}
async function pool(jobs, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const j = jobs[i++]; await fn(j); } })); }

// ------------------------------------------------------------------ ALKIS footprints (for the join)
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; }; // local E/N metres
const inR = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const G = 25, grid = new Map();
const foot = K.b.map((b, i) => {
  const r = dec(b[5][0][0]);
  let a = Infinity, c = Infinity, d = -Infinity, e = -Infinity;
  for (const [x, y] of r) { a = Math.min(a, x); c = Math.min(c, y); d = Math.max(d, x); e = Math.max(e, y); }
  for (let gx = Math.floor(a / G); gx <= Math.floor(d / G); gx++) for (let gy = Math.floor(c / G); gy <= Math.floor(e / G); gy++) { const k = gx * 100003 + gy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); }
  return r;
});
const alkisAt = (x, y) => { for (const i of grid.get(Math.floor(x / G) * 100003 + Math.floor(y / G)) ?? []) if (inR(x, y, foot[i])) return i; return -1; };

// ------------------------------------------------------------------ 1. LoD2
const W = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs';
const T = 400;
const jobs = [];
for (let x = X0; x < X1; x += T) for (let y = Y0; y < Y1; y += T) jobs.push([x, y]);
const blds = new Map(); // id -> { surf: [[x,y,z]...][], hag }
let got = 0;
await pool(jobs, 4, async ([x, y]) => {
  const [la0, lo0] = utmInv(x - 5, y - 5), [la1, lo1] = utmInv(x + T + 5, y + T + 5);
  const url = `${W}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=bu-core3d:Building&COUNT=20000&SRSNAME=${encodeURIComponent('http://www.opengis.net/def/crs/EPSG/0/4979')}&BBOX=${la0.toFixed(6)},${lo0.toFixed(6)},${la1.toFixed(6)},${lo1.toFixed(6)}`;
  const xml = await fetchRetry(url);
  if (!xml) { log('LoD2 tile failed', x, y); return; }
  for (const m of xml.split('<wfs:member>').slice(1)) {
    const id = /<gco:CharacterString>(DE[^<]+)<\/gco:CharacterString>/.exec(m)?.[1] ?? /gml:id="Building_([^"]+)"/.exec(m)?.[1];
    if (!id || blds.has(id)) continue;
    const surf = [];
    for (const pg of m.split('<gml:Polygon').slice(1)) {
      const pl = /<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)<\/gml:posList>/.exec(pg);
      if (!pl) continue;
      const v = pl[1].trim().split(/\s+/).map(Number), pts = [];
      for (let i = 0; i + 2 < v.length; i += 3) { const [e, n] = utm32(v[i], v[i + 1]); pts.push([e - OX, n - OY, v[i + 2]]); }
      // drop closing point + consecutive duplicates
      const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) > 0.02);
      if (clean.length > 1 && Math.hypot(...clean[0].map((c, k) => c - clean[clean.length - 1][k])) < 0.02) clean.pop();
      if (clean.length >= 3) surf.push(clean);
    }
    const hag = [...m.matchAll(/<bu-base:value uom="m">([\d.]+)<\/bu-base:value>/g)].map((r) => +r[1]);
    if (surf.length) blds.set(id, { surf, hag: hag.length ? Math.max(...hag) : 0 });
  }
  if (++got % 20 === 0) log(`LoD2 tiles ${got}/${jobs.length}, buildings ${blds.size}`);
});
log('LoD2 buildings', blds.size);

// classify + join + binary
const chunks = [];
let matched = 0, flat = 0, nSurf = 0, nVert = 0;
const parts = [];
for (const [id, b] of blds) {
  let zmin = Infinity, zmax = -Infinity, cx = 0, cy = 0, n = 0;
  for (const s of b.surf) for (const p of s) { zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); cx += p[0]; cy += p[1]; n++; }
  cx /= n; cy /= n;
  if (cx + OX < X0 || cx + OX > X1 || cy + OY < Y0 || cy + OY > Y1) continue;
  // footprint centroid from the lowest (ground) surfaces when possible
  const ai = alkisAt(cx, cy);
  const keep = [];
  for (const s of b.surf) {
    // Newell normal
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < s.length; i++) { const p = s[i], q = s[(i + 1) % s.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]); }
    const L = Math.hypot(nx, ny, nz); if (L < 1e-6) continue;
    const up = nz / L;
    const avgZ = s.reduce((t, p) => t + p[2], 0) / s.length;
    if (Math.abs(up) > 0.98 && avgZ - zmin < 0.3) continue; // ground surface
    keep.push({ type: Math.abs(up) < 0.15 ? 0 : 1, s });
  }
  if (!keep.length) continue;
  const roofs = keep.filter((k) => k.type === 1);
  const isFlat = roofs.every((k) => { const zs = k.s.map((p) => p[2]); return Math.max(...zs) - Math.min(...zs) < 0.4; });
  if (isFlat) flat++;
  if (ai >= 0) { matched++; K.b[ai][0] = Math.round((zmax - zmin) * 10); }
  parts.push({ ai, zmin, keep, cx, cy, h: zmax - zmin });
  nSurf += keep.length; nVert += keep.reduce((t, k) => t + k.s.length, 0);
}
log(`LoD2 in area ${parts.length}, matched to ALKIS ${matched}, flat roofs ${flat}, surfaces ${nSurf}, vertices ${nVert}`);
// binary: [u32 count] then per building: i32 alkisIdx, i32 ax(dm), i32 ay(dm north), u16 nSurf; per surface: u8 type, u16 nVert, nVert × (i16 dx dm, i16 dy dm, i16 z dm above base)
let size = 4;
for (const p of parts) { size += 14; for (const k of p.keep) size += 3 + k.s.length * 6; }
const buf = Buffer.alloc(size);
let o = 0;
buf.writeUInt32LE(parts.length, o); o += 4;
for (const p of parts) {
  const ax = Math.round(p.cx * 10), ay = Math.round(p.cy * 10);
  buf.writeInt32LE(p.ai, o); buf.writeInt32LE(ax, o + 4); buf.writeInt32LE(ay, o + 8); buf.writeUInt16LE(p.keep.length, o + 12); o += 14;
  for (const k of p.keep) {
    buf.writeUInt8(k.type, o); buf.writeUInt16LE(k.s.length, o + 1); o += 3;
    for (const [x, y, z] of k.s) { buf.writeInt16LE(Math.round(x * 10) - ax, o); buf.writeInt16LE(Math.round(y * 10) - ay, o + 2); buf.writeInt16LE(Math.max(0, Math.round((z - p.zmin) * 10)), o + 4); o += 6; }
  }
}
const gz = zlib.gzipSync(buf, { level: 9 });
fs.writeFileSync(`${OUT}/lod2.bin.gz`, gz);
log(`lod2.bin ${(size / 1e6).toFixed(1)} MB, gzip ${(gz.length / 1e6).toFixed(1)} MB`);
K.lod2 = { buildings: parts.length, matched };
K.attribution = 'Geobasisdaten © Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), dl-de/zero-2-0: ALKIS, 3D-Gebäudemodell LoD2, Digitale Orthophotos · © OpenStreetMap-Mitwirkende (ODbL)';
fs.writeFileSync(`${OUT}/kataster.json`, JSON.stringify(K));

// ------------------------------------------------------------------ 2. Orthophotos
const WMS = 'https://inspire-hessen.de/raster/dop20/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=he_dop20&STYLES=&CRS=EPSG:25832&FORMAT=image/jpeg';
const getMap = (e0, n0, e1, n1, w, h) => fetchRetry(`${WMS}&BBOX=${e0},${n0},${e1},${n1}&WIDTH=${w}&HEIGHT=${h}`, 'bin');
// overview: 2 m/px, fetched in 4×4 pieces and stitched
const OW = (X1 - X0) / 2, OH = (Y1 - Y0) / 2, PX = 4, PY = 4;
const pieces = [];
for (let i = 0; i < PX; i++) for (let j = 0; j < PY; j++) {
  const e0 = X0 + ((X1 - X0) * i) / PX, e1 = X0 + ((X1 - X0) * (i + 1)) / PX, n1 = Y1 - ((Y1 - Y0) * j) / PY, n0 = Y1 - ((Y1 - Y0) * (j + 1)) / PY;
  const img = await getMap(e0, n0, e1, n1, OW / PX, OH / PY);
  if (img) pieces.push({ input: img, left: (OW / PX) * i, top: (OH / PY) * j });
}
await sharp({ create: { width: OW, height: OH, channels: 3, background: '#808070' } }).composite(pieces).jpeg({ quality: 78, mozjpeg: true }).toFile(`${OUT}/ortho/overview.jpg`);
log('overview', OW, OH, fs.statSync(`${OUT}/ortho/overview.jpg`).size);
// chunks: 400 m + 40 m margin each side → 1024²
const cjobs = [];
for (let cx = Math.floor((X0 - OX) / CHUNK); cx * CHUNK < X1 - OX; cx++) for (let cz = Math.floor(-(Y1 - OY) / CHUNK); cz * CHUNK < -(Y0 - OY); cz++) cjobs.push([cx, cz]);
let bytes = 0;
await pool(cjobs, 4, async ([cx, cz]) => {
  const e0 = OX + cx * CHUNK - MARGIN, e1 = OX + (cx + 1) * CHUNK + MARGIN;
  const n1 = OY - (cz * CHUNK - MARGIN), n0 = OY - ((cz + 1) * CHUNK + MARGIN);
  const img = await getMap(e0, n0, e1, n1, 1024, 1024);
  if (!img) { log('chunk failed', cx, cz); return; }
  const out = await sharp(img).jpeg({ quality: 72, mozjpeg: true }).toBuffer();
  fs.writeFileSync(`${OUT}/ortho/c${cx}_${cz}.jpg`, out);
  bytes += out.length;
});
log(`ortho chunks ${cjobs.length}, ${(bytes / 1e6).toFixed(1)} MB`);
