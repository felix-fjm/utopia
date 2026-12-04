// Street-level photo coverage for the Kataster-Stadt (runs on GitHub Actions).
// Panoramax: open, no key. Mapillary: needs the repository secret MAPILLARY_TOKEN (client token, read only).
// Output: ffm-out/streetimg.json (image positions, headings, dates) + log.txt with coverage numbers.
import fs from 'node:fs';
fs.mkdirSync('ffm-out', { recursive: true });
const log = (...a) => { console.log(...a); fs.appendFileSync('ffm-out/log.txt', a.join(' ') + '\n'); };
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
// Innenstadt + Altstadt + Bankenviertel + Sachsenhausen-Nord (the pilot area)
const BB = [8.655, 50.100, 8.700, 50.122]; // lon0, lat0, lon1, lat1
const get = async (url, opt = {}) => { for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(60000) }); if (r.ok) return r.json(); log('http', r.status, url.replace(/access_token=[^&]+/, 'access_token=***').slice(0, 160), (await r.text()).slice(0, 200)); if (r.status === 401 || r.status === 403 || r.status === 400) return null; } catch (e) { log('err', String(e).slice(0, 120)); } await new Promise((r) => setTimeout(r, 2000 * (i + 1))); } return null; };
const images = [];
const add = (src, id, lat, lon, heading, date, pano, extra = {}) => { const [e, n] = utm32(lat, lon); images.push({ src, id, x: Math.round((e - OX) * 10) / 10, z: Math.round(-(n - OY) * 10) / 10, h: heading ?? null, date: date ?? null, pano: !!pano, ...extra }); };

// ---------------------------------------------------------------- Panoramax (federated catalogue)
{
  // the catalogue answers at most a few hundred items per query → small cells, de-duplicated
  const n0 = images.length, ids = new Set(), S = 0.003;
  let capped = 0;
  for (let lon = BB[0]; lon < BB[2]; lon += S) for (let lat = BB[1]; lat < BB[3]; lat += S) {
    const bb = [lon, lat, Math.min(lon + S, BB[2]), Math.min(lat + S, BB[3])].map((v) => v.toFixed(5)).join(',');
    let url = `https://api.panoramax.xyz/api/search?bbox=${bb}&limit=500`, pages = 0;
    while (url && pages < 20) {
      const j = await get(url);
      if (!j) break;
      const fs_ = j.features ?? [];
      for (const f of fs_) {
        if (ids.has(f.id)) continue; ids.add(f.id);
        const [lon2, lat2] = f.geometry?.coordinates ?? [];
        if (lat2 == null) continue;
        const p = f.properties ?? {};
        add('panoramax', f.id, lat2, lon2, p['view:azimuth'], p.datetime?.slice(0, 10), (p['pers:interior_orientation']?.field_of_view ?? 0) >= 360, { lic: p.license ?? '', hd: f.assets?.hd?.href ?? '' });
      }
      const next = (j.links ?? []).find((l) => l.rel === 'next')?.href ?? null;
      if (!next && fs_.length >= 500) capped++;
      url = next; pages++;
    }
  }
  log(`Panoramax: ${images.length - n0} photos in the pilot area${capped ? ` (${capped} cells hit the 500 limit)` : ''}`);
}

// ---------------------------------------------------------------- Mapillary
const TOKEN = process.env.MAPILLARY_TOKEN ?? '';
if (!/^MLY\|\d+\|[0-9a-f]{20,}$/i.test(TOKEN)) log(`Mapillary: no usable token (secret MAPILLARY_TOKEN ${TOKEN ? 'has an unexpected format' : 'is not set'})`);
else {
  const n0 = images.length, S = 0.0025; let fail = 0;
  for (let lon = BB[0]; lon < BB[2]; lon += S) for (let lat = BB[1]; lat < BB[3]; lat += S) {
    const bb = [lon, lat, Math.min(lon + S, BB[2]), Math.min(lat + S, BB[3])].map((v) => v.toFixed(5)).join(',');
    const j = await get(`https://graph.mapillary.com/images?access_token=${encodeURIComponent(TOKEN)}&fields=id,captured_at,compass_angle,computed_compass_angle,computed_geometry,geometry,is_pano,camera_type,sequence&bbox=${bb}&limit=2000`);
    if (!j) { if (++fail > 3) break; continue; }
    for (const im of j.data ?? []) {
      const g = im.computed_geometry ?? im.geometry; if (!g) continue;
      add('mapillary', im.id, g.coordinates[1], g.coordinates[0], im.computed_compass_angle ?? im.compass_angle, im.captured_at ? new Date(im.captured_at).toISOString().slice(0, 10) : null, im.is_pano, { seq: im.sequence ?? '' });
    }
  }
  log(`Mapillary: ${images.length - n0} photos in the pilot area${fail > 3 ? ' (stopped: API refused – token?)' : ''}`);
}

// ---------------------------------------------------------------- coverage: buildings with a photo looking at them from ≤ 35 m
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, -y / 10]); } return o; };
const [e0, n0] = utm32(BB[1], BB[0]), [e1, n1] = utm32(BB[3], BB[2]);
const inBox = (x, z) => x > e0 - OX && x < e1 - OX && -z > n0 - OY && -z < n1 - OY;
const G = new Map(); const key = (x, z) => Math.floor(x / 40) * 100003 + Math.floor(z / 40);
for (const im of images) { const k = key(im.x, im.z); let l = G.get(k); if (!l) G.set(k, (l = [])); l.push(im); }
let nb = 0, seen = 0, seenPano = 0, seenRecent = 0;
const bySrc = { mapillary: 0, panoramax: 0 };
for (const b of K.b) {
  if (b[6] === 1) continue; // hidden (no LoD2)
  const r = dec(b[5][0][0]); const cx = r.reduce((t, p) => t + p[0], 0) / r.length, cz = r.reduce((t, p) => t + p[1], 0) / r.length;
  if (!inBox(cx, cz)) continue;
  nb++;
  let hit = null;
  for (let gx = -1; gx <= 1 && !hit; gx++) for (let gz = -1; gz <= 1 && !hit; gz++) for (const im of G.get(key(cx + gx * 40, cz + gz * 40)) ?? []) {
    // nearest wall point within 35 m, and the camera looks roughly at it (or is a 360° photo)
    let best = Infinity, px = 0, pz = 0;
    for (let i = 0; i < r.length; i++) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length]; const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((im.x - ax) * dx + (im.z - az) * dz) / L2)); const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(im.x - qx, im.z - qz); if (d < best) { best = d; px = qx; pz = qz; } }
    if (best > 35) continue;
    if (!im.pano && im.h != null) { const az = (Math.atan2(px - im.x, -(pz - im.z)) * 180) / Math.PI; const dh = Math.abs((((az - im.h) % 360) + 540) % 360 - 180); if (dh > 50) continue; }
    hit = im;
  }
  if (hit) { seen++; bySrc[hit.src]++; if (hit.pano) seenPano++; if ((hit.date ?? '') >= '2020') seenRecent++; }
}
log(`buildings in the pilot area: ${nb}; with a photo facing them (≤35 m): ${seen} (${Math.round((100 * seen) / Math.max(1, nb))} %), via Mapillary ${bySrc.mapillary}, Panoramax ${bySrc.panoramax}; 360°: ${seenPano}; from 2020 on: ${seenRecent}`);
const years = {}; for (const im of images) { const y = (im.date ?? '????').slice(0, 4); years[`${im.src} ${y}`] = (years[`${im.src} ${y}`] ?? 0) + 1; }
log('photos per source/year:', JSON.stringify(years));
fs.writeFileSync('ffm-out/streetimg.json', JSON.stringify(images));
