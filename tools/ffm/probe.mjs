// Runs on GitHub Actions (open internet): explores the open data sources for the Frankfurt parcel city.
import fs from 'node:fs';
fs.mkdirSync('probe-out', { recursive: true });
const save = (n, t) => fs.writeFileSync(`probe-out/${n}`, t);
const log = [];
async function get(name, url, opts = {}) {
  try {
    const r = await fetch(url, { ...opts, headers: { Origin: 'https://felix-fjm.github.io', 'User-Agent': 'utopia-ffm-probe', ...(opts.headers || {}) } });
    const t = await r.text();
    log.push(`${name}: ${r.status} ${r.headers.get('content-type')} len=${t.length} CORS=${r.headers.get('access-control-allow-origin')}`);
    save(name, t.slice(0, 400000));
    return t;
  } catch (e) { log.push(`${name}: ERROR ${e}`); return ''; }
}
const ALKIS = 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs';
const cap = await get('alkis-vereinf-cap.xml', `${ALKIS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities`);
const types = [...cap.matchAll(/<(?:wfs:)?Name>([^<]+)<\/(?:wfs:)?Name>/g)].map((m) => m[1]);
log.push('types: ' + types.join(', '));
log.push('formats: ' + [...cap.matchAll(/<ows:Value>([^<]*(?:json|gml|xml)[^<]*)<\/ows:Value>/gi)].map((m) => m[1]).join(' | '));
await get('alkis-vereinf-describe.xml', `${ALKIS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=DescribeFeatureType`);
// Römer area, small bbox (EPSG:4326 lat/lon order for WFS 2.0 urn)
const bb = '50.1095,8.6800,50.1115,8.6840,urn:ogc:def:crs:EPSG::4326';
for (const t of types.slice(0, 12)) {
  const safe = t.replace(/[^a-z0-9]/gi, '_');
  await get(`gf-${safe}.xml`, `${ALKIS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(t)}&COUNT=3&BBOX=${bb}`);
  await get(`gf-${safe}.json`, `${ALKIS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(t)}&COUNT=3&BBOX=${bb}&OUTPUTFORMAT=${encodeURIComponent('application/geo+json')}`);
}
await get('alkis-sf-cap.xml', 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/sf/wfs?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities');
// OSM: buildings in the city centre, how many carry heights / levels
const q = '[out:json][timeout:120];(way["building"](50.100,8.660,50.120,8.700););out tags;';
const osm = await get('osm-buildings.json', 'https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
try {
  const els = JSON.parse(osm).elements;
  const h = els.filter((e) => e.tags?.height).length, l = els.filter((e) => e.tags?.['building:levels']).length;
  log.push(`osm buildings: ${els.length}, with height ${h}, with levels ${l}`);
} catch (e) { log.push('osm parse ' + e); }
// INSPIRE LoD2 Hessen ATOM feed
await get('lod2-registry.html', 'https://hvbg.hessen.de/registry/spatial/dataset/06184092-4b18-48e5-aa23-fb3a3ef572f7');
save('log.txt', log.join('\n'));
console.log(log.join('\n'));
