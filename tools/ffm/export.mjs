// Export the Frankfurt Kataster city as a self-contained package (GeoJSON + raw data + docs).
// usage: node tools/ffm/export.mjs <out dir>
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const OUT = process.argv[2];
const SRC = 'public/data/ffm';
fs.mkdirSync(`${OUT}/geojson`, { recursive: true });
fs.mkdirSync(`${OUT}/raw/ortho`, { recursive: true });
const K = JSON.parse(fs.readFileSync(`${SRC}/kataster.json`, 'utf8'));
const [OX, OY] = K.origin;

// ETRS89 / UTM 32N (EPSG:25832) → WGS84 lon/lat (GRS80 ≈ WGS84 at this scale)
function utmToLL(E, N) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const x = E - 500000, M = N / k0, mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const p1 = mu + (1.5 * e1 - (27 / 32) * e1 ** 3) * Math.sin(2 * mu) + ((21 / 16) * e1 ** 2 - (55 / 32) * e1 ** 4) * Math.sin(4 * mu) + ((151 / 96) * e1 ** 3) * Math.sin(6 * mu) + ((1097 / 512) * e1 ** 4) * Math.sin(8 * mu);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), T1 = Math.tan(p1) ** 2, C1 = ep2 * Math.cos(p1) ** 2, R1 = (a * (1 - e2)) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - ((N1 * Math.tan(p1)) / R1) * (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon = (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / Math.cos(p1);
  return [+(9 + (lon * 180) / Math.PI).toFixed(7), +((lat * 180) / Math.PI).toFixed(7)];
}
const ll = (ex, ny) => utmToLL(OX + ex, OY + ny); // local metres east / north → lon, lat
const dec = (r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; };
const ring = (r) => { const c = dec(r).map(([x, y]) => ll(x, y)); if (c.length && (c[0][0] !== c.at(-1)[0] || c[0][1] !== c.at(-1)[1])) c.push(c[0]); return c; };
const poly = (rings) => rings.map(ring);
const CLS = { 1: 'residential/mixed', 2: 'office/commerce', 3: 'public', 4: 'church', 5: 'garage/shed/ancillary' };
const LAND = ['built-up', 'water', 'road/path/parking', 'square', 'railway', 'green/sport/cemetery', 'forest', 'agriculture', 'industry'];
const write = (name, features) => { fs.writeFileSync(`${OUT}/geojson/${name}`, JSON.stringify({ type: 'FeatureCollection', crs_note: 'WGS84 lon/lat (EPSG:4326)', features })); return features.length; };

const stats = {};
stats.buildings = write('buildings.geojson', K.b.map((b, i) => ({
  type: 'Feature',
  properties: { id: i, height_m: b[0] / 10, class: CLS[b[1]] ?? b[1], levels: b[2] || null, name: b[3] >= 0 ? K.names[b[3]] : null, no_lod2_above: b[6] === 1 },
  geometry: { type: 'MultiPolygon', coordinates: b[5].map(poly) },
})));
stats.parcels = write('parcels.geojson', K.p.map((pg, i) => ({ type: 'Feature', properties: { id: i }, geometry: { type: 'Polygon', coordinates: poly(pg) } })));
stats.landuse = write('landuse.geojson', K.n.map(([c, polys], i) => ({ type: 'Feature', properties: { id: i, class: LAND[c] ?? c }, geometry: { type: 'MultiPolygon', coordinates: polys.map(poly) } })));
stats.trees = write('trees.geojson', K.t.map(([x, y, h], i) => ({ type: 'Feature', properties: { height_m: h || null, source: i >= K.t.length - (K.tp ?? 0) ? 'orthophoto' : 'osm' }, geometry: { type: 'Point', coordinates: ll(x / 10, y / 10) } })));
stats.osm_parts = write('new_buildings_osm.geojson', (K.o ?? []).map(([h, mn, r, cls]) => ({ type: 'Feature', properties: { height_m: h / 10, min_height_m: mn / 10, class: CLS[cls] ?? cls }, geometry: { type: 'Polygon', coordinates: [ring(r)] } })));

// LoD2 roofs (3D): one feature per building part, MultiPolygon with z = metres above that part's lowest ground point
const lb = zlib.gunzipSync(fs.readFileSync(`${SRC}/lod2r.bin.gz`));
const roofs = [];
{
  let o = 8; const n = lb.readUInt32LE(4);
  for (let i = 0; i < n; i++) {
    const ai = lb.readInt32LE(o), ax = lb.readInt32LE(o + 4), ay = lb.readInt32LE(o + 8), nr = lb.readUInt16LE(o + 12); o += 14;
    const polys = []; let top = 0;
    for (let k = 0; k < nr; k++) {
      const nv = lb.readUInt16LE(o); o += 2; const r = [];
      for (let v = 0; v < nv; v++) { const z = lb.readInt16LE(o + 4) / 10; top = Math.max(top, z); r.push([...ll((ax + lb.readInt16LE(o)) / 10, (ay + lb.readInt16LE(o + 2)) / 10), z]); o += 6; }
      r.push(r[0]); polys.push([r]);
    }
    roofs.push({ type: 'Feature', properties: { part: i, building_id: ai >= 0 ? ai : null, top_m: top }, geometry: { type: 'MultiPolygon', coordinates: polys } });
  }
}
stats.lod2_parts = write('lod2_roofs_3d.geojson', roofs);

// raw files (compact formats used by the game) + orthophotos
fs.copyFileSync(`${SRC}/kataster.json`, `${OUT}/raw/kataster.json`);
fs.copyFileSync(`${SRC}/lod2r.bin.gz`, `${OUT}/raw/lod2r.bin.gz`);
for (const f of fs.readdirSync(`${SRC}/ortho`)) fs.copyFileSync(`${SRC}/ortho/${f}`, `${OUT}/raw/ortho/${f}`);
const [X0, Y0, X1, Y1] = K.bbox;
stats.bbox_wgs84 = [...utmToLL(X0, Y0), ...utmToLL(X1, Y1)];
stats.origin_wgs84 = utmToLL(OX, OY);
fs.writeFileSync(`${OUT}/stats.json`, JSON.stringify(stats, null, 1));
console.log(stats);
