// LoD2 WFS: which CRS returns 3D coordinates? (Römer, small box)
import fs from 'node:fs';
fs.mkdirSync('probe-out', { recursive: true });
const W = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs';
const log = [];
async function get(name, url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const t = await r.text();
    const pl = t.match(/<gml:posList[^>]*>([^<]{0,200})/);
    log.push(`${name}: ${r.status} len=${t.length} CORS=${r.headers.get('access-control-allow-origin')} first posList: ${pl ? pl[0].slice(0, 260) : '-'}`);
    fs.writeFileSync(`probe-out/${name}`, t.slice(0, 400000));
  } catch (e) { log.push(`${name}: ERR ${e}`); }
}
await get('cap.xml', `${W}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities`);
const bb4326 = '50.1100,8.6810,50.1112,8.6830';
const bb25832 = '477200,5550900,477400,5551050';
for (const [n, srs, bb] of [
  ['g-default', '', bb4326],
  ['g-25832', 'http://www.opengis.net/def/crs/EPSG/0/25832', `${bb25832},http://www.opengis.net/def/crs/EPSG/0/25832`],
  ['g-urn25832', 'urn:ogc:def:crs:EPSG::25832', `${bb25832},urn:ogc:def:crs:EPSG::25832`],
  ['g-4979', 'http://www.opengis.net/def/crs/EPSG/0/4979', bb4326],
  ['g-4937', 'http://www.opengis.net/def/crs/EPSG/0/4937', bb4326],
  ['g-3044', 'http://www.opengis.net/def/crs/EPSG/0/3044', bb4326],
]) {
  await get(`${n}.xml`, `${W}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=bu-core3d:Building&COUNT=20&BBOX=${bb}${srs ? `&SRSNAME=${encodeURIComponent(srs)}` : ''}`);
}
const cap = fs.existsSync('probe-out/cap.xml') ? fs.readFileSync('probe-out/cap.xml', 'utf8') : '';
log.push('CRS: ' + [...cap.matchAll(/<(?:wfs:)?(?:Default|Other)CRS>([^<]+)/g)].map((m) => m[1]).join(' | '));
log.push('formats: ' + [...cap.matchAll(/<ows:Value>([^<]*(?:gml|json|xml)[^<]*)/gi)].map((m) => m[1]).join(' | '));
fs.writeFileSync('probe-out/log.txt', log.join('\n'));
console.log(log.join('\n'));
