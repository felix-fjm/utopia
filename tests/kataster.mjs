// Frankfurt "Kataster-Stadt": city built from ALKIS parcels + building heights (no Google)
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text()); });
const t0 = Date.now();
await page.goto(`${BASE}?city=frankfurt&source=kataster&osm=./test-tiles/osm.json&quality=performance&fixedres&preset=day`);
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done'), null, { timeout: 300000 });
const loadS = (Date.now() - t0) / 1000;
const E = (fn, a) => page.evaluate(fn, a);
const frames = (n) => E((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
await frames(20);
await page.screenshot({ path: '/tmp/kat-start.png' });
const st = await E(() => {
  const u = window.__utopia, tw = u.tw;
  const r = tw.toLocal(50.11063, 8.68209); // Römerberg
  const lm = tw.landmarks().sort((a, b) => b.h - a.h).slice(0, 6);
  let parcels = 0, lines = 0; tw.group.traverse((o) => { if (o.name === 'parcel-lines') lines = o.geometry.attributes.position.count / 2; });
  return { n: tw.buildingCount, r: [r.x, r.z], lm, lines, badge: document.body.innerText.includes('Kataster'), attr: document.getElementById('attr').textContent, title: document.title, google: performance.getEntriesByType('resource').filter((e) => /google|cesium/i.test(e.name)).length };
});
check('Kataster geladen (Gebäude auf den Flurstücken)', st.n > 50000, `${st.n} Gebäude, ${Math.round(st.lines)} Parzellenkanten, Ladezeit ${loadS.toFixed(1)} s (SwiftShader)`);
check('Koordinaten: Römerberg liegt am Ursprung (UTM32)', Math.hypot(...st.r) < 60, st.r.map((v) => v.toFixed(1)).join(', '));
check('Hochhäuser mit echten Höhen (Main Tower, Commerzbank …)', st.lm.length >= 3 && st.lm[0].h > 150, st.lm.map((l) => `${l.name} ${Math.round(l.h)} m`).join(' · '));
check('Keine Google-/Cesium-Anfragen', st.google === 0);
check('Quellenangabe HVBG sichtbar', /HVBG|Hessen|Bodenmanagement/i.test(st.attr), st.attr.slice(0, 90));
// collision: fly straight into the tallest tower
const col = await E(async () => {
  const u = window.__utopia, tw = u.tw;
  const t = tw.landmarks().sort((a, b) => b.h - a.h)[0];
  const y = t.h * 0.5;
  const c = tw.collideSphere(t.x, y, t.z, 2);
  const sw = tw.sweep(t.x - 300, y, t.z, t.x + 300, y, t.z);
  return { pushed: Math.hypot(c[0] - t.x, c[2] - t.z) > 1 || c[1] > t.h, hit: c[3], sweep: !!sw, g: tw.groundAt(t.x, t.z, 999), h: t.h };
});
check('Kollision: Kugel wird aus dem Turm gedrückt, Strahl trifft die Fassade', col.hit && col.pushed && col.sweep, JSON.stringify(col));
check('Dach unter dem Turm (LoD2-Dachfläche)', col.g > col.h * 0.8 && col.g <= col.h + 0.01, `${col.g} / ${col.h}`);
// fly a bit with the stick
await E(() => { const u = window.__utopia; u.flight.setPose(0, 90, 600, 0, -0.15); });
const p0 = await E(() => window.__utopia.camera.position.toArray());
await page.keyboard.down('KeyW'); await frames(60); await page.keyboard.up('KeyW');
const fps = await E(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n >= 30 ? r(30000 / (performance.now() - t)) : requestAnimationFrame(f)); requestAnimationFrame(f); }));
const p1 = await E(() => window.__utopia.camera.position.toArray());
const water = await E(() => { let n = 0; window.__utopia.tw.group.traverse((o) => { if (o.name === 'water') n = o.geometry.index.count / 3; }); return n; });
check('Main & Gewässer als Wasserfläche', water > 100, `${water} Dreiecke`);
check('Flug läuft (Kamera bewegt sich)', Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 1, `${Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(1)} m, ${fps.toFixed(1)} fps (Software-Rendering)`);
for (const [n, pose] of [['roemer', [60, 70, 260, 0.2, -0.25]], ['skyline', [-700, 160, 900, -0.65, -0.12]], ['top', [0, 900, 400, 0, -1.0]]]) {
  await E((p) => window.__utopia.flight.setPose(...p), pose);
  await frames(12);
  await page.screenshot({ path: `/tmp/kat-${n}.png` });
}
await E(() => { window.__utopia.applyPreset('night'); });
await E((p) => window.__utopia.flight.setPose(...p), [-700, 160, 900, -0.65, -0.12]); await frames(12);
await page.screenshot({ path: '/tmp/kat-night.png' });
const ui = await E(() => { const v = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; }; return { v2: document.querySelector('.v2') !== null, speedbar: v('speed'), up: v('b-up'), boost: v('boost'), vv: window.__utopia.flight.viewVector, morph: !!window.__morph }; });
const ph = await E(async () => { await new Promise((r) => setTimeout(r, 4000)); return window.__utopia.tw.photoStatus; });
check('LoD2-Dächer & Luftbilder geladen (scharfe Fotos rund um die Kamera)', ph.lod2 > 15000 && ph.sharp >= 2, JSON.stringify(ph));
check('Neue Steuerung: ein Knüppel, Flug entlang der Blickrichtung, keine Leiste/▲▼/Boost, keine Verwandlung', ui.v2 && ui.vv && !ui.speedbar && !ui.up && !ui.boost && !ui.morph, JSON.stringify(ui));
check('Keine JS-Fehler', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`${res.filter(Boolean).length}/${res.length} bestanden`);
await browser.close();
process.exit(res.every(Boolean) ? 0 : 1);
