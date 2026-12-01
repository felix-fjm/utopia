// City-Tour: real-city worlds (synthetic geo-located tiles), gate fitting, ship / ICE interludes after "Weiter".
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const Q = 'quality=performance&fixedres&tilesdir=./tt-';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && !window.__challenge.busy, null, { timeout: 240000 });
const tap = (sel) => page.evaluate((sel) => document.querySelector(sel).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), sel);
const finishWorld = () => page.evaluate(async () => { const c = window.__challenge; c.begin(); c.skipCountdown(); while (!c.running) await new Promise((r) => requestAnimationFrame(r)); c.time = 120; for (let k = 0; k < 30; k++) c.pass(k); });

await page.goto(`${BASE}?mode=city&world=1&${Q}`);
await page.evaluate(() => localStorage.clear());
await page.reload(); await ready();
const w1 = await page.evaluate(() => { const c = window.__challenge, u = window.__utopia;
  const xs = c.gates.map((g) => g.x), zs = c.gates.map((g) => g.z);
  return { title: document.title, world: c.world, n: c.gates.length, tiles: !!u.tw, picker: document.querySelectorAll('#gworlds button').length, info: document.getElementById('gworldinfo').textContent,
    span: Math.round(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))), fire: !!c.fire, gw: c.gates[0].w }; });
check('City-Tour startet in Sydney auf 3D-Kacheln, 30 Tore, 14 Welten', /Sydney/.test(w1.title) && w1.world === 0 && w1.n === 30 && w1.tiles && w1.picker === 14 && !w1.fire && w1.gw === 44, JSON.stringify(w1));
check('Strecke über die Wahrzeichen (mehrere km)', w1.span > 2000 && w1.span < 9000, `${w1.span} m Ausdehnung`);
// gate fitting: move gate 1 over the highest roof of the test city and let it fit
const fit = await page.evaluate(() => {
  const c = window.__challenge, u = window.__utopia, t = u.tw;
  let best = { y: -1e9, x: 0, z: 0 };
  for (let x = -600; x <= 600; x += 25) for (let z = -600; z <= 600; z += 25) { const y = t.groundAt(x, z, 4000); if (y !== null && y > best.y) best = { y, x, z }; }
  const g = c.gates[0];
  g.bx = g.x = best.x; g.bz = g.z = best.z; g.by = g.y = best.y; g.fitAt = undefined; c.current = 0;
  c.fitGates(new u.THREE.Vector3(best.x, best.y, best.z + 200));
  return { roof: Math.round(best.y), y: Math.round(g.y), h: g.h };
});
check('Tor hebt sich automatisch über Dächer/Berge', fit.y >= fit.roof + fit.h + 9, JSON.stringify(fit));
await page.reload(); await ready();
// finish Sydney → ship to Auckland
await finishWorld();
const nx = await page.evaluate(() => ({ btn: document.getElementById('gnextbtn').textContent, info: document.getElementById('gnextinfo').textContent }));
check('Zeit wird angezeigt, „Weiter“ = Schiff nach Auckland', /Schiff nach Auckland/.test(nx.btn) && /Southern Cross/.test(nx.info) && /Tasmansee/.test(nx.info), nx.btn);
await Promise.all([page.waitForURL(/world=2/, { timeout: 30000 }), tap('#gnextbtn')]);
await page.waitForFunction(() => window.__sim && document.getElementById('sim'), null, { timeout: 60000 });
const sim = await page.evaluate(async () => { const s = window.__sim; const p0 = s.p; for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(r));
  return { url: location.search, title: document.querySelector('.sim-title').textContent, route: document.querySelector('.sim-route').textContent, moved: s.p > p0, loadingHidden: getComputedStyle(document.getElementById('loading')).visibility === 'hidden' }; });
check('Nach „Weiter“: Schifffahrt-Simulation Sydney → Auckland', /Southern Cross/.test(sim.title) && /Sydney.*Auckland/.test(sim.route) && sim.moved && sim.loadingHidden, JSON.stringify(sim));
check('Simulation wird nicht nochmal abgespielt beim Neuladen', !/voyage/.test(sim.url), sim.url);
await page.screenshot({ path: '/tmp/ct-ship.png' });
await tap('#sim-skip');
await page.waitForFunction(() => !document.getElementById('sim') && window.__challenge && window.__challenge.world === 1 && (window.__challenge.countdown > 0 || window.__challenge.running), null, { timeout: 240000 });
const ak = await page.evaluate(() => ({ title: document.title, start: document.getElementById('gstart').classList.contains('show'), fire: window.__challenge.fire?.balls.length ?? 0 }));
check('Danach Auckland: Countdown startet direkt, Feuerbälle aktiv', /Auckland/.test(ak.title) && !ak.start && ak.fire > 20, JSON.stringify(ak));
// settings: jump to Hamburg (no interlude)
await Promise.all([page.waitForURL(/world=13/, { timeout: 30000 }), tap('#setworlds button[data-w="12"]')]);
await ready();
const hh = await page.evaluate(() => ({ title: document.title, sim: !!document.getElementById('sim'), w: window.__challenge.world, mark: document.querySelector('#setworlds button[data-w="0"]').textContent }));
check('Einstellungen: Sprung nach Hamburg (ohne Reise), Sydney als geschafft gemerkt', /Hamburg/.test(hh.title) && !hh.sim && hh.w === 12 && /✓/.test(hh.mark), JSON.stringify(hh));
await finishWorld();
const ice = await page.evaluate(() => document.getElementById('gnextbtn').textContent);
check('Hamburg geschafft → „Weiter“ mit dem ICE nach Frankfurt', /ICE/.test(ice), ice);
await Promise.all([page.waitForURL(/world=14/, { timeout: 30000 }), tap('#gnextbtn')]);
await page.waitForFunction(() => window.__sim && document.getElementById('sim'), null, { timeout: 60000 });
const tr = await page.evaluate(async () => { const s = window.__sim; for (let i = 0; i < 120 && s.v < 20; i++) await new Promise((r) => requestAnimationFrame(r));
  return { title: document.querySelector('.sim-title').textContent, stats: document.getElementById('simstats').textContent, v: Math.round(s.v * 3.6) }; });
check('ICE-Simulation Hamburg Hbf → Frankfurt (Main) Hbf fährt los', /ICE 577/.test(tr.title) && tr.v > 20 && /km\/h/.test(tr.stats), `${tr.v} km/h · ${tr.stats}`);
// drive to the first stop quickly
await page.evaluate(() => { window.__sim.speed = 10; });
await page.waitForFunction(() => window.__sim.dwell > 0, null, { timeout: 120000 }).catch(() => {});
const stop = await page.evaluate(() => ({ dwell: window.__sim.dwell > 0, v: window.__sim.v, toast: document.getElementById('simtoast').textContent, plat: window.__sim.platform.visible }));
check('ICE hält in Hannover Hbf am Bahnsteig', stop.dwell && stop.v === 0 && /Hannover/.test(stop.toast) && stop.plat, JSON.stringify(stop));
await page.screenshot({ path: '/tmp/ct-ice.png' });
await tap('#sim-skip');
await page.waitForFunction(() => !document.getElementById('sim') && window.__challenge?.world === 13 && (window.__challenge.countdown > 0 || window.__challenge.running), null, { timeout: 240000 });
const ff = await page.evaluate(() => ({ title: document.title, hz: window.__challenge.fire?.turrets.length ?? 0 }));
check('Finale Frankfurt mit allen Gefahren', /Frankfurt/.test(ff.title) && ff.hz > 3, JSON.stringify(ff));
check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
