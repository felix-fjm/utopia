// OSM 3D parts (building / building:part with height) as polygons in local E/N metres – for new buildings that the
// LoD2 model does not have yet (FOUR, DB Brick, …). © OpenStreetMap contributors, ODbL.
import fs from 'node:fs';
fs.mkdirSync('ffm-out', { recursive: true });
const K = JSON.parse(fs.readFileSync('public/data/ffm/kataster.json', 'utf8'));
const [OX, OY] = K.origin, [X0, Y0, X1, Y1] = K.bbox;
function utm32(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}
function utmInv(x, y) { let lat = 50.11, lon = 8.68; for (let i = 0; i < 8; i++) { const [px, py] = utm32(lat, lon); lon += (x - px) / 71500; lat += (y - py) / 111200; } return [lat, lon]; }
const [la0, lo0] = utmInv(X0, Y0), [la1, lo1] = utmInv(X1, Y1);
const bb = `${la0.toFixed(5)},${lo0.toFixed(5)},${la1.toFixed(5)},${lo1.toFixed(5)}`;
const q = `[out:json][timeout:300];(way["building:part"](${bb});way["building"]["height"](${bb});way["building"]["building:levels"](${bb}););out tags geom;`;
let els = [];
outer: for (let round = 0; round < 5; round++) {
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'utopia-ffm-build (github.com/felix-fjm/utopia)' } });
      const t = await r.text();
      if (r.ok && t.trim().startsWith('{')) { els = JSON.parse(t).elements; break outer; }
      console.log('overpass', ep, r.status, t.slice(0, 300).replace(/\s+/g, ' '));
    } catch (e) { console.log('overpass err', ep, String(e)); }
  }
  await new Promise((r) => setTimeout(r, 30000));
}
const num = (v) => { const m = /-?[\d.]+/.exec(String(v ?? '')); return m ? +m[0] : NaN; };
const out = [];
for (const e of els) {
  if (!e.geometry || e.geometry.length < 4) continue;
  const t = e.tags ?? {};
  let h = num(t.height); const lv = num(t['building:levels']);
  if (!(h > 0)) h = lv > 0 ? lv * 3.3 + 1 : NaN;
  if (!(h > 0)) continue;
  let min = num(t.min_height); const ml = num(t['building:min_level']);
  if (!(min >= 0)) min = ml > 0 ? ml * 3.3 : 0;
  const ring = e.geometry.map((p) => { const [x, y] = utm32(p.lat, p.lon); return [Math.round((x - OX) * 10) / 10, Math.round((y - OY) * 10) / 10]; });
  out.push({ part: !!t['building:part'], h: Math.round(h * 10) / 10, min: Math.round(min * 10) / 10, roof: t['roof:shape'] ?? '', name: t.name ?? '', ring });
}
fs.writeFileSync('ffm-out/osm-parts.json', JSON.stringify(out));
fs.writeFileSync('ffm-out/log.txt', `elements ${els.length}, parts with height ${out.length}\n`);
console.log(`elements ${els.length}, kept ${out.length}`);
