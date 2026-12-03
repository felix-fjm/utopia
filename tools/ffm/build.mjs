// Builds the Frankfurt "Kataster" city data (runs on GitHub Actions – needs open internet).
// Sources (open data):
//  - ALKIS vereinfacht, Hessen (HVBG), WFS: Flurstücke (parcels), GebäudeBauwerk (footprints,
//    function, number of storeys), Nutzung (actual land use) – Datenlizenz Deutschland Zero 2.0
//  - OpenStreetMap via Overpass: building heights / levels / names, trees (ODbL)
// Output: ffm-out/kataster.json – coordinates in decimetres relative to an origin in ETRS89/UTM32.
import fs from 'node:fs';

const OUT = 'ffm-out';
fs.mkdirSync(OUT, { recursive: true });
const ALKIS = 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs';
// area: Messe … EZB, Nordend … Sachsenhausen (ETRS89 / UTM 32N)
const X0 = 474300, X1 = 480300, Y0 = 5548300, Y1 = 5553300, TILE = 500;
const ORIGIN = [477300, 5550950]; // Römerberg
const log = (...a) => { console.log(...a); fs.appendFileSync(`${OUT}/log.txt`, a.join(' ') + '\n'); };

// ---------- UTM 32 (GRS80) forward projection for OSM lat/lon
function utm32(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const x = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  const y = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [x, y];
}
function utmInv(x, y) { // rough inverse by Newton iteration (for the Overpass bbox only)
  let lat = 50.11, lon = 8.68;
  for (let i = 0; i < 6; i++) { const [px, py] = utm32(lat, lon); lon += (x - px) / 71500; lat += (y - py) / 111200; }
  return [lat, lon];
}

// ---------- WFS
async function fetchText(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'utopia-ffm-build' } }); if (r.ok) return await r.text(); log('http', r.status, url.slice(0, 160)); } catch (e) { log('err', String(e).slice(0, 120)); }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return '';
}
function parseMembers(xml) {
  const out = [];
  for (const m of xml.split('<wfs:member>').slice(1)) {
    const oid = /<oid>([^<]+)<\/oid>/.exec(m)?.[1];
    if (!oid) continue;
    const polys = [];
    for (const pg of m.split('<gml:Polygon').slice(1)) {
      const rings = [...pg.matchAll(/<gml:posList[^>]*>([^<]+)<\/gml:posList>/g)].map((r) => { const v = r[1].trim().split(/\s+/).map(Number); const pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); return pts; });
      if (rings.length) polys.push(rings);
      const cut = pg.indexOf('</gml:Polygon>'); if (cut < 0) break;
    }
    const attr = (k) => new RegExp(`<${k}>([^<]*)</${k}>`).exec(m)?.[1];
    out.push({ oid, polys, nutzart: attr('nutzart'), funktion: attr('funktion'), anzahlgs: attr('anzahlgs'), name: attr('name'), gebnutzbez: attr('gebnutzbez') });
  }
  return out;
}
async function wfsAll(type) {
  const seen = new Map();
  const jobs = [];
  for (let x = X0; x < X1; x += TILE) for (let y = Y0; y < Y1; y += TILE) jobs.push([x, y]);
  let done = 0;
  const worker = async () => {
    while (jobs.length) {
      const [x, y] = jobs.shift();
      const url = `${ALKIS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${type}&COUNT=20000&BBOX=${x},${y},${x + TILE},${y + TILE},urn:ogc:def:crs:EPSG::25832&SRSNAME=urn:ogc:def:crs:EPSG::25832`;
      const xml = await fetchText(url);
      for (const f of parseMembers(xml)) if (!seen.has(f.oid)) seen.set(f.oid, f);
      if (++done % 20 === 0) log(type, done, 'tiles', seen.size, 'features');
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  log(type, 'total', seen.size);
  return [...seen.values()];
}

const parcels = await wfsAll('ave:Flurstueck');
const buildings = await wfsAll('ave:GebaeudeBauwerk');
const landuse = await wfsAll('ave:Nutzung');

// ---------- OSM: heights / levels / names + trees
const [la0, lo0] = utmInv(X0, Y0), [la1, lo1] = utmInv(X1, Y1);
const bbox = `${la0.toFixed(5)},${lo0.toFixed(5)},${la1.toFixed(5)},${lo1.toFixed(5)}`;
const q = `[out:json][timeout:300];(way["building"](${bbox});relation["building"](${bbox});way["building:part"](${bbox});node["natural"="tree"](${bbox}););out tags center;`;
let osm = [];
for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
  try { const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'utopia-ffm-build' } }); if (r.ok) { osm = (await r.json()).elements; break; } log('overpass', r.status); } catch (e) { log('overpass err', e); }
}
log('osm elements', osm.length);

// ---------- spatial index of footprints
const G = 50;
const grid = new Map();
const key = (gx, gy) => gx * 100000 + gy;
const bbOf = (ring) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of ring) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
buildings.forEach((b, i) => {
  if (!b.polys.length) return;
  const [a, bb, c, d] = bbOf(b.polys[0][0]);
  b.bb = [a, bb, c, d];
  for (let gx = Math.floor(a / G); gx <= Math.floor(c / G); gx++) for (let gy = Math.floor(bb / G); gy <= Math.floor(d / G); gy++) { const k = key(gx, gy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
});
const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const findBuilding = (x, y) => { for (const i of grid.get(key(Math.floor(x / G), Math.floor(y / G))) ?? []) { const b = buildings[i]; if (b.polys.some((p) => inRing(x, y, p[0]))) return b; } return null; };
const num = (v) => { if (v == null) return NaN; const m = String(v).replace(',', '.').match(/[\d.]+/); return m ? parseFloat(m[0]) : NaN; };
const trees = [];
let joined = 0;
for (const e of osm) {
  const c = e.center ?? (e.lat ? { lat: e.lat, lon: e.lon } : null);
  if (!c) continue;
  const [x, y] = utm32(c.lat, c.lon);
  if (e.tags?.natural === 'tree') { if (x > X0 && x < X1 && y > Y0 && y < Y1) trees.push([x, y, num(e.tags.height)]); continue; }
  const b = findBuilding(x, y);
  if (!b) continue;
  const h = num(e.tags?.height), l = num(e.tags?.['building:levels']), mh = num(e.tags?.['min_height']);
  const part = !!e.tags?.['building:part'];
  // the tallest information wins (towers are often building:parts of a podium building)
  if (Number.isFinite(h) && (!b.osmH || h > b.osmH)) b.osmH = h;
  if (Number.isFinite(l) && (!b.osmL || l > b.osmL)) b.osmL = l;
  if (!part && e.tags?.name && !b.osmName) b.osmName = e.tags.name;
  if (e.tags?.['roof:shape'] && !b.roof) b.roof = e.tags['roof:shape'];
  if (Number.isFinite(mh)) b.minH = mh;
  joined++;
}
log('osm joined', joined, 'trees', trees.length);

// ---------- heights + classes
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };
function bclass(f = '') {
  if (/Kirche|Kapelle|Dom|Synagoge|Moschee/i.test(f)) return 4;
  if (/Garage|Carport|Schuppen|Nebengebäude|Gartenhaus|Überdachung|Tank|Trafo|Pumpe/i.test(f)) return 5;
  if (/Büro|Bank|Handel|Geschäft|Hotel|Verwaltung|Versicherung|Kaufhaus|Messe|Gewerbe|Industrie|Betrieb/i.test(f)) return 2;
  if (/öffentlich|Schule|Hochschule|Universität|Museum|Theater|Oper|Rathaus|Krankenhaus|Kultur|Bibliothek|Bahnhof|Gericht|Polizei/i.test(f)) return 3;
  return 1; // residential / mixed
}
const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s / 2); };
let src = { osmH: 0, gs: 0, osmL: 0, est: 0 };
for (const b of buildings) {
  if (!b.polys.length) continue;
  const cls = bclass(b.funktion), A = area(b.polys[0][0]), fh = cls === 2 ? 3.7 : 3.2;
  const gs = num(b.anzahlgs);
  let h;
  if (b.osmH > 2) { h = b.osmH; src.osmH++; }
  else if (gs > 0) { h = gs * fh + (cls === 4 ? 8 : 1.5); src.gs++; }
  else if (b.osmL > 0) { h = b.osmL * fh + 1.5; src.osmL++; }
  else {
    src.est++;
    const r = hash(b.oid);
    h = cls === 5 ? 3 + r * 1.5 : A < 40 ? 3.5 + r * 2 : cls === 4 ? 18 + r * 10 : cls === 2 ? 14 + r * 12 + Math.min(20, A / 150) : cls === 3 ? 12 + r * 8 : 11 + r * 8;
  }
  b.h = Math.round(h * 10) / 10; b.cls = cls; b.levels = gs > 0 ? gs : b.osmL || Math.max(1, Math.round((h - 1.5) / fh));
}
log('height sources', JSON.stringify(src));

// ---------- land-use classes
function lclass(n = '') {
  if (/Fließgewässer|Stehendes Gewässer|Hafenbecken|Gewässer/i.test(n)) return 1;
  if (/Straßenverkehr|Weg\b|Parkplatz/i.test(n)) return 2;
  if (/Platz/i.test(n)) return 3;
  if (/Bahnverkehr/i.test(n)) return 4;
  if (/Grünanlage|Sport|Freizeit|Erholung|Friedhof|Park/i.test(n)) return 5;
  if (/Wald|Gehölz/i.test(n)) return 6;
  if (/Landwirtschaft|Heide|Unland|Vegetation/i.test(n)) return 7;
  if (/Industrie|Gewerbe/i.test(n)) return 8;
  return 0; // Wohnbau / gemischt / sonstige bebaute Fläche
}
const lcount = {};
for (const l of landuse) lcount[l.nutzart] = (lcount[l.nutzart] || 0) + 1;
log('nutzart', JSON.stringify(lcount));

// ---------- trees in parks (procedural fill where OSM has none mapped)
// ---------- encode
const [OX, OY] = ORIGIN;
const enc = (ring) => { const out = []; let px = 0, py = 0; for (const [x, y] of ring) { const qx = Math.round((x - OX) * 10), qy = Math.round((y - OY) * 10); out.push(qx - px, qy - py); px = qx; py = qy; } return out; };
const names = [];
const nameIdx = (n) => { if (!n) return -1; let i = names.indexOf(n); if (i < 0) { names.push(n); i = names.length - 1; } return i; };
const data = {
  v: 1, crs: 'EPSG:25832', origin: ORIGIN, bbox: [X0, Y0, X1, Y1],
  attribution: 'Geobasisdaten © Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), dl-de/zero-2-0 · Gebäudehöhen © OpenStreetMap-Mitwirkende (ODbL)',
  names,
  // buildings: [height dm, class, levels, nameIdx, minHeight dm, rings...]
  b: buildings.filter((b) => b.polys.length && b.h).map((b) => [Math.round(b.h * 10), b.cls, b.levels, nameIdx(b.osmName ?? (b.name ? b.name.replace(/;/g, ' ') : null)), Math.round((b.minH || 0) * 10), b.polys.map((p) => p.map(enc))]),
  // parcels: rings only (outlines)
  p: parcels.filter((p) => p.polys.length).map((p) => p.polys.map((pg) => enc(pg[0]))),
  // land use: [class, polygons]
  n: landuse.filter((l) => l.polys.length).map((l) => [lclass(l.nutzart), l.polys.map((p) => p.map(enc))]),
  t: trees.map(([x, y, h]) => [Math.round((x - OX) * 10), Math.round((y - OY) * 10), Number.isFinite(h) ? Math.round(h) : 0]),
};
const json = JSON.stringify(data);
fs.writeFileSync(`${OUT}/kataster.json`, json);
log('buildings', data.b.length, 'parcels', data.p.length, 'landuse', data.n.length, 'trees', data.t.length, 'bytes', json.length);
