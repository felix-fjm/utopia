// Runs on GitHub Actions: finds the download routes for Hessen LoD2 (CityGML) and DOP20 (orthophotos).
import fs from 'node:fs';
fs.mkdirSync('probe-out', { recursive: true });
const save = (n, t) => fs.writeFileSync(`probe-out/${n}`, t);
const log = [];
const seen = new Set();
let n = 0;
async function get(url, { bin = false, name } = {}) {
  if (seen.has(url) || n > 90) return null;
  seen.add(url); n++;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 utopia-ffm-probe' }, redirect: 'follow', signal: AbortSignal.timeout(40000) });
    const ct = r.headers.get('content-type') || '';
    if (bin || /image|zip|octet/.test(ct)) {
      const b = Buffer.from(await r.arrayBuffer());
      log.push(`${r.status} ${ct} bytes=${b.length} ${url}`);
      if (name) save(name, b);
      return { r, b, ct };
    }
    const t = await r.text();
    log.push(`${r.status} ${ct} len=${t.length} CORS=${r.headers.get('access-control-allow-origin')} ${url}`);
    save(name ?? `p${n}.txt`, `${url}\n\n${t.slice(0, 300000)}`);
    return { r, t, ct };
  } catch (e) { log.push(`ERR ${e} ${url}`); return null; }
}
const links = (t, base) => [...new Set([...t.matchAll(/(?:href|xlink:href|url)=["']([^"']+)["']|(https?:\/\/[^\s"'<>]+)/g)].map((m) => (m[1] || m[2]).replace(/&amp;/g, '&')))]
  .map((u) => { try { return new URL(u, base).toString(); } catch { return null; } }).filter(Boolean);

// ---- LoD2: INSPIRE ATOM feed + downloadcenter, crawl two levels
const KEY = /lod|3d|geb|bldg|building|atom|feed|download|frankfurt|citygml|\.zip|\.gml|\.xml/i;
const seeds = [
  'https://www.geoportal.hessen.de/mapbender/php/mod_inspireDownloadFeed.php?id=06184092-4b18-48e5-aa23-fb3a3ef572f7&type=SERVICE&generateFrom=wfs&wfsid=831',
  'https://www.geoportal.hessen.de/mapbender/php/mod_inspireDownloadFeed.php?id=06184092-4b18-48e5-aa23-fb3a3ef572f7&type=DATASET&generateFrom=wfs&wfsid=831',
  'https://gds.hessen.de/INTERSHOP/web/WFS/HLBG-Geodaten-Site/de_DE/-/EUR/ViewDownloadcenter-Start',
  'https://gds.hessen.de/',
  'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/lod2/wfs?SERVICE=WFS&REQUEST=GetCapabilities',
  'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/3d/wfs?SERVICE=WFS&REQUEST=GetCapabilities',
  'https://inspire-hessen.de/vector/bu3d/ows?SERVICE=WFS&REQUEST=GetCapabilities',
  'https://inspire-hessen.de/',
];
let frontier = seeds;
for (let depth = 0; depth < 3; depth++) {
  const next = [];
  for (const u of frontier) {
    const res = await get(u);
    if (!res?.t) continue;
    for (const l of links(res.t, u)) if (/hessen\.de|inspire-hessen/.test(l) && KEY.test(l) && !/\.(css|js|png|svg|ico|jpg)(\?|$)/i.test(l) && !seen.has(l)) next.push(l);
  }
  frontier = [...new Set(next)].slice(0, 25);
  log.push(`--- depth ${depth + 1}: ${frontier.length} links`);
}

// ---- DOP20 view / download services: capabilities + one test image over the Römer
const R = [477100, 5550750, 477500, 5551150]; // 400 m box, EPSG:25832
const caps = {
  'free-images': 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows?language=ger&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
  'wmts-dop': 'https://www.gds-srv.hessen.de/wmts-dop/wmts/1.0.0/WMTSCapabilities.xml',
  'hdop': 'https://www.gds-srv.hessen.de/cgi-bin/hdop/he-hdop.ows?language=ger&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
  'insp-wcs': 'https://inspire-hessen.de/raster/dop20/ows?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCapabilities',
  'insp-wms': 'https://inspire-hessen.de/raster/dop20/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
};
for (const [k, u] of Object.entries(caps)) {
  const res = await get(u, { name: `cap-${k}.xml` });
  if (!res?.t || !/WMS_Capabilities|WMT_MS/.test(res.t)) continue;
  const layers = [...res.t.matchAll(/<Layer[^>]*>\s*<Name>([^<]+)<\/Name>/g)].map((m) => m[1]);
  log.push(`${k} layers: ${layers.join(', ')}`);
  const base = u.split('?')[0] + (u.includes('language=') ? '?language=ger&' : '?');
  for (const L of layers.filter((l) => /dop|rgb|luft|ortho|image/i.test(l)).slice(0, 4)) {
    await get(`${base}SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${encodeURIComponent(L)}&STYLES=&CRS=EPSG:25832&BBOX=${R.join(',')}&WIDTH=2000&HEIGHT=2000&FORMAT=image/jpeg`, { bin: true, name: `img-${k}-${L.replace(/[^a-z0-9]/gi, '_')}.jpg` });
  }
}
// WCS coverage list
const wcs = fs.existsSync('probe-out/cap-insp-wcs.xml') ? fs.readFileSync('probe-out/cap-insp-wcs.xml', 'utf8') : '';
const cov = [...wcs.matchAll(/<wcs:CoverageId>([^<]+)<\/wcs:CoverageId>/g)].map((m) => m[1]);
log.push('wcs coverages: ' + cov.join(', '));
for (const c of cov.slice(0, 2)) {
  await get(`https://inspire-hessen.de/raster/dop20/ows?SERVICE=WCS&VERSION=2.0.1&REQUEST=DescribeCoverage&COVERAGEID=${c}`, { name: `wcs-describe-${c}.xml` });
}
save('log.txt', log.join('\n'));
console.log(log.join('\n'));
