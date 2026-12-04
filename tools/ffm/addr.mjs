// Address points from OpenStreetMap (entrances / buildings with addr:*) + POIs, for precise coordinates.
import fs from 'node:fs';
fs.mkdirSync('ffm-out', { recursive: true });
const q = `[out:json][timeout:120];
area["name"="Frankfurt am Main"]["admin_level"="6"]->.f;
(
  nwr["addr:street"="Weißadlergasse"](area.f);
  nwr["addr:street"="Kornmarkt"](area.f);
  nwr["name"~"place to be|Tequila|MoMo|Momo|Super ?Kato|SuperKato",i](50.1105,8.6775,50.1125,8.6805);
);
out center tags;`;
let els = null;
for (let round = 0; round < 4 && !els; round++) for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']) {
  try { const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'utopia-ffm-build' } }); const t = await r.text(); if (r.ok && t.trim().startsWith('{')) { els = JSON.parse(t).elements; break; } console.log(ep, r.status, t.slice(0, 200)); } catch (e) { console.log(String(e)); }
  if (!els) await new Promise((r) => setTimeout(r, 20000));
}
const rows = (els ?? []).map((e) => ({ type: e.type, id: e.id, lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, street: e.tags?.['addr:street'] ?? '', no: e.tags?.['addr:housenumber'] ?? '', name: e.tags?.name ?? '', kind: e.tags?.amenity ?? e.tags?.shop ?? e.tags?.building ?? e.tags?.entrance ?? '' }));
fs.writeFileSync('ffm-out/addr.json', JSON.stringify(rows, null, 1));
fs.writeFileSync('ffm-out/log.txt', rows.map((r) => `${r.type}/${r.id} ${r.street} ${r.no} | ${r.name} | ${r.kind} | ${r.lat}, ${r.lon}`).join('\n') + '\n');
console.log(rows.length);
