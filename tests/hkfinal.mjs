// Challenge+ world 10: Hong Kong finale on (synthetic, geo-located) 3D tiles; campaign carry-over.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const TILES = 'tileset=./test-tiles-hk/tileset.json';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge, null, { timeout: 240000 });

// 1) finish world 9 on the procedural page → "Weiter" → page switches to real Hong Kong with the run carried over
await page.goto(`${BASE}?mode=challenge2&world=9&quality=performance&fixedres&seed=1337&${TILES}`);
await ready();
await page.evaluate(() => { const c = window.__challenge; c.begin(); c.skipCountdown(); });
await page.waitForFunction(() => window.__challenge.running);
await page.evaluate(() => { const c = window.__challenge; c.time = 600; c.penalty = 60; c.hits = 7; c.penaltyMinutes = 1; for (let k = 0; k < 30; k++) c.pass(k); });
const nxt = await page.evaluate(() => ({ show: document.getElementById('gnext').classList.contains('show'), btn: document.getElementById('gnextbtn').textContent, info: document.getElementById('gnextinfo').textContent }));
check('Welt 9 geschafft → Weiter zum Finale Hongkong', nxt.show && /Welt 10/.test(nxt.btn) && /Hongkong/.test(nxt.info), nxt.btn);
await Promise.all([page.waitForURL(/city=hongkong/, { timeout: 30000 }), page.evaluate(() => document.getElementById('gnextbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))]);
check('Seitenwechsel zu echten Hongkong-Kacheln', /city=hongkong/.test(page.url()) && /world=10/.test(page.url()), page.url().replace(/^.*\?/, '?'));
await ready();
const hk = await page.evaluate(() => {
  const c = window.__challenge, u = window.__utopia;
  return { world: c.world, n: c.gates.length, time: c.time, pen: c.penalty, hits: c.hits, start: document.getElementById('gstart').classList.contains('show'), cd: c.countdown > 0 || c.running,
    tiles: !!u.tw, fire: c.fire ? c.fire.balls.length : 0, turrets: c.fire ? c.fire.turrets.length : 0, gw: c.gates[0].w,
    ys: c.gates.map((g) => Math.round(g.y)), spread: Math.round(Math.hypot(c.gates[7].x - c.gates[21].x, c.gates[7].z - c.gates[21].z)) };
});
check('Finale = Welt 10 auf echten Kacheln, 30 Tore', hk.world === 9 && hk.n === 30 && hk.tiles, JSON.stringify({ world: hk.world, n: hk.n }));
check('Zeit, Strafminuten und Treffer werden mitgenommen, Countdown läuft direkt', hk.time >= 600 && hk.pen === 60 && hk.hits === 7 && !hk.start && hk.cd, JSON.stringify({ t: hk.time, pen: hk.pen, hits: hk.hits }));
check('Tore über dem Hafen (Schleife West ↔ Ost ≈ 5 km), Höhen 35–300 m', hk.spread > 4000 && Math.min(...hk.ys) >= 30 && Math.max(...hk.ys) < 380, `Spannweite ${hk.spread} m, Höhen ${Math.min(...hk.ys)}–${Math.max(...hk.ys)} m`);
check('Alle Gefahren im Finale aktiv', hk.fire > 60 && hk.turrets > 3, `${hk.fire} Feuerbälle, ${hk.turrets} Geschütze`);
await page.evaluate(() => window.__challenge.skipCountdown());
await page.waitForFunction(() => window.__challenge.running, null, { timeout: 30000 });
// fly through gate 1 for real
const passed = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia, g = c.gates[0];
  u.flight.collisions = false; c.invuln = 999;
  u.flight.setPose(g.x - g.nx * 60, g.y, g.z - g.nz * 60, Math.atan2(-g.nx, -g.nz), 0);
  const t0 = performance.now();
  while (c.current === 0 && performance.now() - t0 < 20000) { u.input.joyVec = { x: 0, y: 0.85 }; await new Promise((r) => requestAnimationFrame(r)); }
  return c.current;
});
check('Durchflug durch Tor 1 über dem Hafen wird gezählt', passed === 1, `aktuelles Tor ${passed + 1}`);
await page.screenshot({ path: '/tmp/hk-final.png' });
// finish the campaign
await page.evaluate(() => { const c = window.__challenge; for (let k = c.current; k < 30; k++) c.pass(k); });
const win = await page.evaluate(() => ({ show: document.getElementById('gwin').classList.contains('show'), info: document.getElementById('gwininfo').textContent }));
check('Kampagne geschafft: Zusammenfassung mit Welt 9 + 10', win.show && /Welt 9/.test(win.info) && /Welt 10/.test(win.info), win.info.slice(0, 120));
// "Nochmal" goes back to the start world on the procedural page
await Promise.all([page.waitForURL((u) => !/city=hongkong/.test(u.toString()), { timeout: 30000 }), page.evaluate(() => document.getElementById('gagain').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))]);
check('„Nochmal“ führt zurück zur Startwelt', /world=9/.test(page.url()) && !/city=/.test(page.url()), page.url().replace(/^.*\?/, '?'));
check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
