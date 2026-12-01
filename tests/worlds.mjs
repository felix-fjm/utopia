// Challenge+ campaign: 10 worlds, gates ×4 area, hazards per world, lives + penalty minute, shooting.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const load = async (q) => {
  await page.goto(`${BASE}?quality=performance&fixedres&seed=1337&${q}`);
  await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge, null, { timeout: 240000 });
};
const run = () => page.evaluate(async () => { const c = window.__challenge; c.begin(); c.skipCountdown(); while (!c.running) await new Promise((r) => requestAnimationFrame(r)); });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// park the pilot near gate k (world coords), hazards around gate k become live
const park = (k, back = 250, up = 0) => page.evaluate(({ k, back, up }) => {
  const c = window.__challenge, u = window.__utopia, g = c.gates[k];
  u.flight.collisions = false; c.current = k; c.activate(k);
  u.origin.x = g.x - g.nx * back; u.origin.z = g.z - g.nz * back; u.flight.setPose(0, g.y + up, 0, Math.atan2(g.nx, g.nz), 0);
}, { k, back, up });

// ---- classic gate size for comparison
await load('mode=challenge');
const classic = await page.evaluate(() => window.__challenge.gates.slice(0, 6).map((g) => [g.type, g.w, g.h]));
// ---- world 1
await page.evaluate(() => localStorage.removeItem('utopia-ch2-unlocked'));
await load('mode=challenge2');
const w1 = await page.evaluate(() => { const c = window.__challenge; return { world: c.world, gates: c.gates.slice(0, 6).map((g) => [g.type, g.w, g.h]), fire: !!c.fire, picker: [...document.querySelectorAll('#gworlds button')].map((b) => b.className.includes('lock') ? 'L' : 'o').join(''), info: document.getElementById('gworldinfo').textContent }; });
const ratios = w1.gates.map((g) => { const c = classic.find((x) => x[0] === g[0]); return c ? (g[1] * g[2]) / (c[1] * c[2]) : null; }).filter((r) => r);
check('Tore viermal so groß (Breite und Höhe je doppelt)', ratios.length > 0 && ratios.every((r) => r > 3.4 && r < 4.1), `Flächenfaktor ${ratios.map((r) => r.toFixed(2)).join(' / ')}`);
check('Welt 1 ohne Gefahren, Weltwahl 1–10 (2–10 gesperrt)', w1.world === 0 && !w1.fire && w1.picker === 'oLLLLLLLLL', `${w1.picker} · ${w1.info}`);
await run();
const seedW1 = await page.evaluate(() => window.__utopia.seed);
await page.evaluate(() => { const c = window.__challenge; c.time = 95; for (let k = 0; k < 30; k++) c.pass(k); });
const done = await page.evaluate(() => ({ show: document.getElementById('gnext').classList.contains('show'), t: document.getElementById('gnexttitle').textContent, unl: localStorage.getItem('utopia-ch2-unlocked') }));
check('Nach 30 Toren: Welt geschafft, Welt 2 freigeschaltet', done.show && /WELT 1/.test(done.t) && done.unl === '2', JSON.stringify(done));
await page.evaluate(() => window.__challenge.nextWorld());
await page.waitForFunction(() => window.__challenge.world === 1 && window.__challenge.countdown > 0, null, { timeout: 120000 });
const w2 = await page.evaluate(() => { const c = window.__challenge, u = window.__utopia; return { seed: u.seed, look: u.env.cur.label, fire: c.fire?.balls.length ?? 0, lives: c.lives, time: c.time, hud: document.getElementById('glives').children.length, g0: [c.gates[0].x, c.gates[0].z].map(Math.round) }; });
check('Welt 2: andere Stadt, anderes Licht („Glutabend“), Feuerbälle, 10 Leben', w2.seed !== seedW1 && w2.look === 'Glutabend' && w2.fire > 40 && w2.lives === 10 && w2.hud === 10, JSON.stringify(w2));
check('Uhr läuft über die Welten weiter', w2.time >= 95, `${w2.time.toFixed(1)} s`);
await page.evaluate(() => window.__challenge.skipCountdown());
await page.waitForFunction(() => window.__challenge.running);
// ---- fireball hit → life lost; 10 hits → penalty minute, lives refilled
const hits = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia;
  u.flight.collisions = false;
  const out = [];
  for (let i = 0; i < 10; i++) {
    c.invuln = 0;
    const k = 3 + (i % 20); c.current = k; c.activate(k);
    const b = c.fire.near(k).find((b) => b.kind === 'patrol');
    // put the pilot right on the ball
    u.origin.x = b.pos.x; u.origin.z = b.pos.z; u.flight.setPose(0, b.pos.y, 0, 0, 0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => requestAnimationFrame(r));
    out.push(c.lives);
  }
  return { lives: out, pen: c.penalty, pm: c.penaltyMinutes, hits: c.hits };
});
check('Feuerball-Treffer kostet ein Leben', hits.lives[0] === 9 && hits.lives[4] === 5, hits.lives.join(','));
check('10 Leben weg → Strafminute (+60 s), Leben wieder voll', hits.pm === 1 && hits.pen >= 60 && hits.lives[9] === 10, JSON.stringify({ pen: hits.pen, pm: hits.pm, hits: hits.hits }));
// ---- shooting destroys a fireball
const shot = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia;
  c.invuln = 99; const k = 8; c.current = k; c.activate(k);
  const b = c.fire.near(k).find((b) => b.kind === 'patrol');
  // stand 150 m away and look at it
  const p = b.pos.clone(); u.origin.x = p.x; u.origin.z = p.z + 150; u.flight.setPose(0, p.y, 0, 0, 0);
  await new Promise((r) => requestAnimationFrame(r));
  const before = c.fire.near(k).length;
  // aim exactly at the ball: yaw 0 looks along -z
  b.w = 0; b.a = 0; b.b = 0; b.d = 0; b.c.copy(p);
  const ok = c.shoot();
  for (let i = 0; i < 40 && b.down === 0; i++) await new Promise((r) => requestAnimationFrame(r));
  return { ok, popped: b.down > 0, before, after: c.fire.near(k).length };
});
check('Tippen schießt Plasma – Feuerball wird zerstört', shot.ok && shot.popped && shot.after === shot.before - 1, JSON.stringify(shot));
// tap on the right side fires too (real touch)
const nb = await page.evaluate(() => window.__challenge.plasma.bolts.length);
await page.evaluate(() => { window.__challenge.shotCd = 0; });
// (CDP needs a whole emulator frame per event, so a quick tap is dispatched in-page)
await page.evaluate(() => { const t = document.getElementById('touch'); const o = { bubbles: true, pointerId: 77, pointerType: 'touch', clientX: 700, clientY: 200, isPrimary: true };
  t.dispatchEvent(new PointerEvent('pointerdown', o)); t.dispatchEvent(new PointerEvent('pointerup', o)); });
await frames(2);
check('Kurz rechts tippen = schießen', (await page.evaluate(() => window.__challenge.plasma.bolts.length)) > nb || (await page.evaluate(() => window.__challenge.shotCd > 0)));

// ---- world 4: hunters chase you
await load('mode=challenge2&world=4'); await run();
const hk = await page.evaluate(() => window.__challenge.fire.balls.find((b) => b.kind === 'hunter').seg);
await park(hk, 330);
const hunt = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia; c.invuln = 999;
  const me = () => new u.THREE.Vector3(u.camera.position.x + u.origin.x, u.camera.position.y, u.camera.position.z + u.origin.z);
  const h = c.fire.balls.filter((b) => b.kind === 'hunter' && b.seg === c.current);
  const d0 = Math.min(...h.map((b) => b.pos.distanceTo(me())));
  for (let i = 0; i < 120; i++) await new Promise((r) => requestAnimationFrame(r));
  return { n: h.length, awake: h.some((b) => b.awake), d0: Math.round(d0), d1: Math.round(Math.min(...h.map((b) => b.pos.distanceTo(me())))) };
});
check('Welt 4: Jäger-Feuerbälle wachen auf und kommen näher', hunt.n > 0 && hunt.awake && hunt.d1 < hunt.d0 - 30, JSON.stringify(hunt));
// ---- world 5: wind pushes you
await load('mode=challenge2&world=5'); await run();
await park(4, 300, 60);
const wind = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia; c.invuln = 999;
  const p0 = { x: u.camera.position.x + u.origin.x, z: u.camera.position.z + u.origin.z };
  let seen = false;
  for (let i = 0; i < 400; i++) { await new Promise((r) => requestAnimationFrame(r)); if (document.getElementById('gwind').classList.contains('on')) seen = true; }
  return { drift: Math.round(Math.hypot(u.camera.position.x + u.origin.x - p0.x, u.camera.position.z + u.origin.z - p0.z)), seen };
});
check('Welt 5: Seitenwind-Böen versetzen dich (mit Anzeige)', wind.drift > 15 && wind.seen, JSON.stringify(wind));
// ---- world 6: moving gates
await load('mode=challenge2&world=6'); await run();
const mv = await page.evaluate(async () => { const g = window.__challenge.gates[6]; const a = [g.x, g.y, g.z]; for (let i = 0; i < 60; i++) await new Promise((r) => requestAnimationFrame(r)); return Math.round(Math.hypot(g.x - a[0], g.y - a[1], g.z - a[2]) * 10) / 10; });
check('Welt 6: Tore wandern', mv > 2, `${mv} m in ~1 s`);
// ---- world 7: turrets fire at you
await load('mode=challenge2&world=7'); await run();
const tu = await page.evaluate(async () => {
  const c = window.__challenge, u = window.__utopia; c.invuln = 999; u.flight.collisions = false;
  const t = c.fire.turrets[2]; c.current = t.seg; c.activate(t.seg);
  u.origin.x = t.pos.x + 200; u.origin.z = t.pos.z; u.flight.setPose(0, t.pos.y, 0, 0, 0);
  for (let i = 0; i < 260; i++) await new Promise((r) => requestAnimationFrame(r));
  return { turrets: c.fire.turrets.length, shots: c.fire.balls.filter((b) => b.kind === 'shot').length };
});
check('Welt 7: Geschütz-Drohnen feuern auf dich', tu.turrets > 3 && tu.shots > 0, JSON.stringify(tu));
// ---- world 8: fire rain + lightning
await load('mode=challenge2&world=8'); await run();
await park(5, 300, 40);
const rain = await page.evaluate(async () => {
  const c = window.__challenge; c.invuln = 999; let flash = false;
  for (let i = 0; i < 420; i++) { await new Promise((r) => requestAnimationFrame(r)); if (document.getElementById('gstorm').classList.contains('on')) flash = true; }
  const falling = c.fire.balls.filter((b) => b.kind === 'shot' && b.vel.y < -40).length;
  return { falling, flash, gateW: c.gates[0].w };
});
check('Welt 8: Feuerregen, Blitze, kleinere Tore', rain.falling > 0 && rain.flash && rain.gateW < 44, JSON.stringify(rain));
await page.screenshot({ path: '/tmp/w8.png' });
// ---- world 10 without a key → procedural neon harbour stand-in
await load('mode=challenge2&world=10');
const w10 = await page.evaluate(() => ({ world: window.__challenge.world, url: location.search, look: window.__utopia.env.cur.label, n: window.__challenge.gates.length }));
check('Welt 10 ohne Schlüssel: Ersatz-Finale „Neon-Hafen“ (kein Seitenwechsel)', w10.world === 9 && !/city=/.test(w10.url) && w10.look === 'Neon-Hafen' && w10.n === 30, JSON.stringify(w10));
check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
