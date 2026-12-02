// City-Tour XL: 10 far-apart, named gates per city; far visibility; tour continues with the XL route.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && !window.__challenge.busy, null, { timeout: 240000 });
await page.goto(`${BASE}?mode=city&tour=xl&world=1&quality=performance&fixedres&tilesdir=./tt-`);
await page.evaluate(() => localStorage.clear());
await page.reload(); await ready();
const s = await page.evaluate(() => { const c = window.__challenge; const d = []; for (let i = 1; i < c.gates.length; i++) d.push(Math.round(Math.hypot(c.gates[i].x - c.gates[i - 1].x, c.gates[i].z - c.gates[i - 1].z)));
  return { title: document.title, card: document.querySelector('#gstart .gtitle').textContent, n: c.gates.length, names: c.gates.map((g) => g.title), d, w: c.gates[0].w, max: window.__utopia.flight.maxSpeed }; });
check('XL: Sydney mit 10 benannten Toren', /XL/.test(s.title) && /CITY-TOUR XL/.test(s.card) && s.n === 10 && s.names[0] === 'Harbour Bridge' && /Manly/.test(s.names[1]) && /Heads/.test(s.names[2]) && /Bondi/.test(s.names[3]), s.names.join(' → '));
check('XL: Tore kilometerweit auseinander', Math.min(...s.d) > 1500 && s.d.reduce((a, b) => a + b, 0) > 30000, `Abstände ${s.d.map((x) => (x / 1000).toFixed(1)).join(' / ')} km`);
check('XL: größere Tore, Höchsttempo 500 m/s', s.w > 50 && s.max === 500, `Torbreite ${Math.round(s.w * 2)} m`);
await page.evaluate(async () => { const c = window.__challenge; c.begin(); c.skipCountdown(); while (!c.running) await new Promise((r) => requestAnimationFrame(r)); });
// look towards gate 2 from gate 1 area: far beacon is big enough, marker shows the name
const far = await page.evaluate(async () => { const c = window.__challenge, u = window.__utopia; const g = c.gates[0];
  c.pass(0);
  for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
  const a = c.gates[1]; const [core] = a.beam.children;
  const dist = Math.hypot(a.x - (u.camera.position.x + u.origin.x), a.z - (u.camera.position.z + u.origin.z));
  return { hud: document.getElementById('gnum').textContent, mark: document.getElementById('gmarkd').textContent, dist: Math.round(dist), beamR: core.scale.x, label: a.label.scale.y, signs: c.signs.length };
});
check('HUD „Tor 2 / 10“, Kompass zeigt Namen und km', /2 \/ 10/.test(far.hud) && /Manly/.test(far.mark) && /km/.test(far.mark), `${far.hud} · ${far.mark}`);
check('Ferne Lichtsäule und Torschild wachsen mit der Entfernung', far.beamR > 7 && far.label > 150, JSON.stringify(far));
check('Mehr Schilder auf langen Strecken', far.signs >= 3, `${far.signs} Schilder`);
await page.screenshot({ path: '/tmp/xl-far.png' });
// finish → next city keeps the XL route
await page.evaluate(() => { const c = window.__challenge; for (let k = c.current; k < c.gates.length; k++) c.pass(k); });
const picker = await page.evaluate(() => document.getElementById('gnextbtn').textContent);
await Promise.all([page.waitForURL(/world=2/, { timeout: 30000 }), page.evaluate(() => document.getElementById('gnextbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))]);
await page.waitForFunction(() => window.__sim, null, { timeout: 60000 });
check('Weiter mit Schiff-Simulation, XL bleibt erhalten', /Schiff/.test(picker) && /tour=xl/.test(page.url()) && !!(await page.$('#sim')), page.url().replace(/^.*\?/, '?'));
await page.evaluate(() => document.getElementById('sim-skip').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await page.waitForFunction(() => !document.getElementById('sim') && window.__challenge?.world === 1, null, { timeout: 240000 });
const ak = await page.evaluate(() => ({ n: window.__challenge.gates.length, first: window.__challenge.gates[0].title, last: window.__challenge.gates[9].title, sv: window.__challenge.progress.get(0).done }));
check('Auckland XL: Harbour Bridge … Viaduct Harbour; Sydney XL gespeichert', ak.n === 10 && ak.first === 'Harbour Bridge' && ak.last === 'Viaduct Harbour' && ak.sv === 1, JSON.stringify(ak));
// normal City-Tour keeps its own save game
await page.goto(`${BASE}?mode=city&world=1&quality=performance&fixedres&tilesdir=./tt-`); await ready();
const normal = await page.evaluate(() => ({ n: window.__challenge.gates.length, done: window.__challenge.progress.get(0).done }));
check('Normale City-Tour unverändert (30 Tore, eigener Spielstand)', normal.n === 30 && normal.done === 0, JSON.stringify(normal));
check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
