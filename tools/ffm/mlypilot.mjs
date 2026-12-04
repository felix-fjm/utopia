// Facade pilot (GitHub Actions, needs secret MAPILLARY_TOKEN): Römerberg / Paulskirche / Dom area.
// 1. LoD2 walls of the pilot area (from public/data/ffm/lod2r.bin.gz)
// 2. Mapillary images around it with their SfM pose (computed position, rotation, camera model)
// 3. per wall the best ≤3 candidate photos (frontal, close, recent) → download those images (2048 px)
// Output ffm-out/mly/{meta.json, <id>.jpg}. Images: Mapillary contributors, CC BY-SA 4.0.
import fs from 'node:fs';
import zlib from 'node:zlib';
const OUT = 'ffm-out/mly';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => { console.log(...a); fs.appendFileSync('ffm-out/log.txt', a.join(' ') + '\n'); };
const TOKEN = process.env.MAPILLARY_TOKEN ?? '';
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const [OX, OY] = K.origin;
function utm32(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}
// pilot area in local metres (x east, n north)
const PX0 = -220, PX1 = 260, PN0 = -170, PN1 = 220, MG = 70;

// ---------------------------------------------------------------- walls (roof edges, local x / n, heights)
const buf = zlib.gunzipSync(fs.readFileSync('public/data/ffm/lod2r.bin.gz'));
const walls = [];
{
  let o = 8; const n = buf.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ax = buf.readInt32LE(o + 4), ay = buf.readInt32LE(o + 8), nr = buf.readUInt16LE(o + 12); o += 14;
    const roofs = [];
    for (let k = 0; k < nr; k++) { const nv = buf.readUInt16LE(o); o += 2; const r = []; for (let v = 0; v < nv; v++) { r.push([(ax + buf.readInt16LE(o)) / 10, (ay + buf.readInt16LE(o + 2)) / 10, buf.readInt16LE(o + 4) / 10]); o += 6; } roofs.push(r); }
    const cx = ax / 10, cn = ay / 10;
    if (cx < PX0 || cx > PX1 || cn < PN0 || cn > PN1) continue;
    const ek = (p, q) => `${Math.round(p[0] * 5)},${Math.round(p[1] * 5)},${Math.round(p[2] * 5)}|${Math.round(q[0] * 5)},${Math.round(q[1] * 5)},${Math.round(q[2] * 5)}`;
    const cnt = new Map();
    for (const r of roofs) for (let k = 0; k < r.length; k++) { const p = r[k], q = r[(k + 1) % r.length]; for (const kk of [ek(p, q), ek(q, p)]) cnt.set(kk, (cnt.get(kk) ?? 0) + 1); }
    roofs.forEach((r, ri) => {
      for (let k = 0; k < r.length; k++) {
        const p = r[k], q = r[(k + 1) % r.length];
        if ((cnt.get(ek(p, q)) ?? 0) > 1) continue; // ridge / valley shared by two roof faces
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (L < 3 || Math.max(p[2], q[2]) < 4) continue;
        // outward normal (in x / n): test a point just beside the edge against the roof ring
        let nx = (q[1] - p[1]) / L, nn = -(q[0] - p[0]) / L;
        const mx = (p[0] + q[0]) / 2 + nx * 0.05, mn = (p[1] + q[1]) / 2 + nn * 0.05;
        let c = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [xa, na] = r[a], [xb, nb] = r[b]; if ((na > mn) !== (nb > mn) && mx < ((xb - xa) * (mn - na)) / (nb - na) + xa) c = !c; }
        if (c) { nx = -nx; nn = -nn; }
        walls.push({ b: i, r: ri, e: k, p: p, q: q, nx, nn, L });
      }
    });
  }
}
log(`pilot walls: ${walls.length}`);

// ---------------------------------------------------------------- Mapillary images with SfM pose
const toLL = (x, n) => { let lat = 50.11, lon = 8.68; for (let i = 0; i < 8; i++) { const [e, nn] = utm32(lat, lon); lon += (x + OX - e) / 71500; lat += (n + OY - nn) / 111200; } return [lat, lon]; };
const FIELDS = 'id,captured_at,computed_geometry,computed_compass_angle,computed_rotation,computed_altitude,altitude,camera_parameters,camera_type,width,height,is_pano,thumb_2048_url,creator,sequence';
const imgs = new Map();
const S = 120;
for (let x = PX0 - MG; x < PX1 + MG; x += S) for (let n = PN0 - MG; n < PN1 + MG; n += S) {
  const [la0, lo0] = toLL(x, n), [la1, lo1] = toLL(x + S, n + S);
  const url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(TOKEN)}&fields=${FIELDS}&bbox=${lo0.toFixed(6)},${la0.toFixed(6)},${lo1.toFixed(6)},${la1.toFixed(6)}&limit=2000`;
  let j = null;
  for (let t = 0; t < 4 && !j; t++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(90000) }); if (r.ok) j = await r.json(); else { log('http', r.status, (await r.text()).slice(0, 200)); await new Promise((s) => setTimeout(s, 3000)); } } catch (e) { log('err', String(e).slice(0, 100)); } }
  for (const im of j?.data ?? []) {
    if (!im.computed_geometry || !im.computed_rotation || !im.thumb_2048_url) continue;
    const [e, nn] = utm32(im.computed_geometry.coordinates[1], im.computed_geometry.coordinates[0]);
    imgs.set(im.id, { ...im, x: e - OX, n: nn - OY });
  }
}
log(`images with SfM pose: ${imgs.size}`);

// ---------------------------------------------------------------- candidates per wall
const list = [...imgs.values()];
const chosen = new Map(); // id -> count
const wallCands = [];
for (const w of walls) {
  const mx = (w.p[0] + w.q[0]) / 2, mn = (w.p[1] + w.q[1]) / 2;
  const cands = [];
  for (const im of list) {
    const dx = im.x - mx, dn = im.n - mn, d = Math.hypot(dx, dn);
    if (d < 4 || d > 70) continue;
    const front = (dx * w.nx + dn * w.nn) / d; // cos between wall normal and direction to camera
    if (front < 0.45) continue;
    const pano = im.is_pano || im.camera_type === 'spherical' || im.camera_type === 'equirectangular';
    if (!pano) {
      const f = im.camera_parameters?.[0] ?? 0.85;
      const half = Math.atan(0.5 / f) * 180 / Math.PI; // horizontal half field of view (approx.)
      const az = (Math.atan2(-dx, -dn) * 180) / Math.PI; // bearing camera → wall centre
      const dh = Math.abs((((az - (im.computed_compass_angle ?? 0)) % 360) + 540) % 360 - 180);
      if (dh > half - 4) continue;
    }
    const age = (Date.now() - (im.captured_at ?? 0)) / 3.15e10; // years
    const score = front * front * (1 / (1 + (d / 25) ** 2)) * (1 / (1 + Math.max(0, age - 1) * 0.12)) * (pano ? 0.75 : 1);
    cands.push([score, im.id]);
  }
  cands.sort((a, b) => b[0] - a[0]);
  const top = cands.slice(0, 3);
  wallCands.push({ b: w.b, r: w.r, e: w.e, p: w.p, q: w.q, nx: w.nx, nn: w.nn, c: top.map((t) => [t[1], Math.round(t[0] * 1000) / 1000]) });
  for (const [, id] of top) chosen.set(id, (chosen.get(id) ?? 0) + 1);
}
const withPhoto = wallCands.filter((w) => w.c.length).length;
log(`walls with ≥1 candidate photo: ${withPhoto}/${walls.length}; images to fetch: ${chosen.size}`);

// ---------------------------------------------------------------- download (2048 px thumbnails)
const ids = [...chosen.keys()].sort((a, b) => chosen.get(b) - chosen.get(a)).slice(0, 900);
let got = 0, bytes = 0, idx = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (idx < ids.length) {
    const id = ids[idx++], im = imgs.get(id);
    for (let t = 0; t < 3; t++) {
      try { const r = await fetch(im.thumb_2048_url, { signal: AbortSignal.timeout(60000) }); if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(`${OUT}/${id}.jpg`, b); got++; bytes += b.length; break; } } catch { /* retry */ }
    }
  }
}));
log(`downloaded ${got}/${ids.length} images, ${(bytes / 1e6).toFixed(1)} MB`);
const meta = ids.filter((id) => fs.existsSync(`${OUT}/${id}.jpg`)).map((id) => { const im = imgs.get(id); return { id, x: im.x, n: im.n, alt: im.computed_altitude ?? null, alt0: im.altitude ?? null, rot: im.computed_rotation, yaw: im.computed_compass_angle, cam: im.camera_type, par: im.camera_parameters, w: im.width, h: im.height, pano: !!im.is_pano, date: im.captured_at ? new Date(im.captured_at).toISOString().slice(0, 10) : null, by: im.creator?.username ?? '', seq: im.sequence ?? '' }; });
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({ origin: K.origin, walls: wallCands, images: meta }));
