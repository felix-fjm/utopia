// Street-level photo coverage for the Frankfurt Innenstadt (Mapillary + Panoramax).
// Mapillary needs the repository secret MAPILLARY_TOKEN (never logged, never written to output).
import fs from 'node:fs';
fs.mkdirSync('ffm-out', { recursive: true });
const TOKEN = process.env.MAPILLARY_TOKEN || '';
const L = []; const log = (...a) => { const s = a.join(' '); console.log(s); L.push(s); };
// Innenstadt incl. Altstadt, Bankenviertel, Bahnhofsviertel, Sachsenhausen-Ufer
const BB = [8.655, 50.100, 8.700, 50.122];
const STEP = 0.004;
async function get(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'utopia-ffm (github.com/felix-fjm/utopia)' }, signal: AbortSignal.timeout(60000) }); if (r.ok) return await r.json(); log('http', r.status, url.replace(/access_token=[^&]+/, 'access_token=***').slice(0, 160)); if (r.status === 400 || r.status === 401 || r.status === 403) return null; } catch (e) { log('err', String(e).slice(0, 120)); }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return null;
}
const tiles = [];
for (let x = BB[0]; x < BB[2]; x += STEP) for (let y = BB[1]; y < BB[3]; y += STEP) tiles.push([x, y, Math.min(x + STEP, BB[2]), Math.min(y + STEP, BB[3])]);

// ---------------------------------------------------------------- Mapillary
const mly = new Map();
if (TOKEN) {
  const F = 'id,captured_at,compass_angle,computed_compass_angle,geometry,computed_geometry,is_pano,camera_type,sequence,width,height,creator';
  let done = 0;
  for (const t of tiles) {
    let url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(TOKEN)}&bbox=${t.map((v) => v.toFixed(5)).join(',')}&fields=${F}&limit=2000`;
    const j = await get(url);
    for (const im of j?.data ?? []) if (!mly.has(im.id)) {
      const g = im.computed_geometry ?? im.geometry;
      mly.set(im.id, { id: im.id, lon: g.coordinates[0], lat: g.coordinates[1], dir: im.computed_compass_angle ?? im.compass_angle, t: im.captured_at, pano: !!im.is_pano, cam: im.camera_type, seq: im.sequence, w: im.width, h: im.height, by: im.creator?.username ?? '' });
    }
    if ((j?.data?.length ?? 0) >= 2000) log('tile full (more images than listed)', t.map((v) => v.toFixed(3)).join(','));
    if (++done % 20 === 0) log(`mapillary tiles ${done}/${tiles.length}, images ${mly.size}`);
  }
} else log('MAPILLARY_TOKEN not set – Mapillary skipped');

// ---------------------------------------------------------------- Panoramax (federated catalogue, no key)
const pmx = new Map();
for (const t of tiles) {
  let url = `https://api.panoramax.xyz/api/search?bbox=${t.map((v) => v.toFixed(5)).join(',')}&limit=1000`;
  for (let page = 0; url && page < 20; page++) {
    const j = await get(url);
    for (const f of j?.features ?? []) if (!pmx.has(f.id)) {
      const p = f.properties ?? {};
      pmx.set(f.id, { id: f.id, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], dir: p['view:azimuth'], t: p.datetime, pano: (p['pers:interior_orientation']?.field_of_view ?? 0) >= 360, lic: p.license ?? '', by: (f.providers ?? [])[0]?.name ?? '', hd: f.assets?.hd?.href ?? '' });
    }
    url = (j?.links ?? []).find((l) => l.rel === 'next')?.href ?? null;
  }
}

// ---------------------------------------------------------------- summary
function stats(name, m) {
  const a = [...m.values()];
  if (!a.length) { log(`${name}: 0 images`); return; }
  const years = {}; for (const i of a) { const y = new Date(typeof i.t === 'number' ? i.t : Date.parse(i.t)).getUTCFullYear(); years[y] = (years[y] || 0) + 1; }
  const pano = a.filter((i) => i.pano).length;
  const cells = new Set(a.map((i) => `${Math.floor(i.lon / 0.0007)}_${Math.floor(i.lat / 0.00045)}`)); // ~50 m cells
  const by = {}; for (const i of a) by[i.by] = (by[i.by] || 0) + 1;
  log(`${name}: ${a.length} images, 360° ${pano}, 50 m cells covered ${cells.size}`);
  log(`  by year: ${Object.entries(years).sort().map(([y, n]) => `${y}:${n}`).join(' ')}`);
  log(`  top contributors: ${Object.entries(by).sort((p, q) => q[1] - p[1]).slice(0, 8).map(([u, n]) => `${u || '?'}:${n}`).join(' ')}`);
  if (name === 'Panoramax') { const lic = {}; for (const i of a) lic[i.lic] = (lic[i.lic] || 0) + 1; log(`  licences: ${JSON.stringify(lic)}`); }
}
const cellsTotal = Math.ceil((BB[2] - BB[0]) / 0.0007) * Math.ceil((BB[3] - BB[1]) / 0.00045);
log(`area ${BB.join(',')} (~3.2 × 2.4 km), ${tiles.length} tiles, ${cellsTotal} cells of ~50 m`);
stats('Mapillary', mly);
stats('Panoramax', pmx);
fs.writeFileSync('ffm-out/street-images.json', JSON.stringify({ bbox: BB, mapillary: [...mly.values()], panoramax: [...pmx.values()] }));
fs.writeFileSync('ffm-out/log.txt', L.join('\n') + '\n');
