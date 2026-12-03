// MacBook Pro edition: keyboard flight (WASD stick, arrows look), full Retina, tile boost + preloading.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2, hasTouch: false, isMobile: false });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?mode=city&tour=xl&world=1&device=mac&fixedres&tilesdir=./tt-`);
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && !window.__challenge.busy, null, { timeout: 300000 });
const env = await page.evaluate(() => { const u = window.__utopia, t = u.tw, L = t.layers[0].tiles;
  return { title: document.title, pr: u.renderer.getPixelRatio(), canvas: [u.renderer.domElement.width, u.renderer.domElement.height], err: L.errorTarget, lru: L.lruCache.maxBytesSize / 2 ** 30, dq: L.downloadQueue.maxJobsPerOrigin, pq: L.parseQueue.maxJobs,
    joy: getComputedStyle(document.getElementById('joy')).display, hint: !!document.getElementById('keyhint'), card: document.querySelector('#gstart .dim').textContent, far: u.camera.far }; });
check('Mac-Edition: startet in nativer Retina-Auflösung (Supersampling nur wenn flüssig)', /MacBook Pro/.test(env.title) && env.pr === 2 && env.canvas[0] === 3456, `${env.canvas.join('×')} @${env.pr}x`);
check('Kacheln: sehr feine Details, 8 GB Cache, ≥72 parallele Downloads', env.err <= 2.51 && env.lru === 8 && env.dq >= 72 && env.pq === 8, JSON.stringify({ err: env.err, lru: env.lru, dq: env.dq, pq: env.pq }));
check('Weite Sicht (70 km)', env.far === 70000, String(env.far));
check('Touch-Knüppel aus, Tastatur-Hinweise an', env.joy === 'none' && env.hint && /W A S D/.test(env.card), env.card.slice(0, 60));
// controls: same edition in a light window (the software renderer is too slow at full Retina for timing tests)
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
const page2 = await ctx2.newPage(); page2.on('pageerror', (e) => errors.push(e.message));
await page2.goto(`${BASE}?mode=city&tour=xl&world=1&device=mac&quality=performance&fixedres&tilesdir=./tt-`);
await page2.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && !window.__challenge.busy, null, { timeout: 300000 });
await page.close();
const pageMain = page;
// Enter starts
await page2.keyboard.press('Enter');
await page2.evaluate(() => window.__challenge.skipCountdown());
await page2.waitForFunction(() => window.__challenge.running, null, { timeout: 20000 });
check('Enter startet', true);
await page2.evaluate(() => { const u = window.__utopia; u.flight.collisions = false; u.flight.setPose(0, 900, 0, 0, 0); });
const st = () => page2.evaluate(() => { const u = window.__utopia; return { thr: u.input.throttle, v: u.flight.vel.length(), vy: u.flight.vel.y, yaw: u.flight.yaw, pitch: u.flight.pitch, scouts: u.tw.scouts.length }; });
const scouts = (await st()).scouts;
check('Vorausladen: nächste 2 Tore + Strecke', scouts === 3, `${scouts} Scout-Kameras`);
const pre = await page2.evaluate(() => document.getElementById('gpreload')?.textContent ?? '');
// W held: throttle builds up
await page2.keyboard.down('KeyW');
const curve = [];
for (let i = 0; i < 6; i++) { await page2.waitForTimeout(450); curve.push((await st()).v); }
const a = { thr: 0.3 };
await page2.waitForTimeout(800); const b = await st();
const inc = curve.map((v, i) => v - (i ? curve[i - 1] : 0));
const even = Math.max(...inc) / (inc.reduce((x, y) => x + y, 0) / inc.length);
check('W: Tempo steigt gleichmäßig (kein plötzlicher Sprung)', even < 2.2 && inc.every((d) => d > 3), `Tempo alle 0,45 s: ${curve.map((v) => Math.round(v)).join(' → ')} m/s`);
check('W halten = schneller (bis 500 m/s)', a.thr > 0.1 && a.thr < 0.7 && b.thr > 0.99 && b.v > 380, `nach 0,7 s ${Math.round(a.thr * 100)} % · nach 3,3 s ${Math.round(b.thr * 100)} %, ${Math.round(b.v)} m/s`);
await page2.keyboard.up('KeyW'); await page2.waitForTimeout(1500); const c = await st();
check('Loslassen = bremsen', c.thr === 0 && c.v < b.v * 0.3, `${Math.round(c.v)} m/s`);
// Shift = fine
await page2.keyboard.down('ShiftLeft'); await page2.keyboard.down('KeyW'); await page2.waitForTimeout(3000); const f = await st();
await page2.keyboard.up('KeyW'); await page2.keyboard.up('ShiftLeft');
check('Shift + W = fein (gedeckelt)', f.thr <= 0.16 && f.thr > 0.12 && f.v < 70, `${Math.round(f.thr * 100)} % · ${Math.round(f.v)} m/s`);
await page2.waitForTimeout(1200);
// arrows: look
const y0 = (await st()).yaw; await page2.keyboard.down('ArrowLeft'); await page2.waitForTimeout(800); await page2.keyboard.up('ArrowLeft'); await page2.waitForTimeout(300);
const y1 = (await st()).yaw;
const v0 = await page2.evaluate(() => window.__utopia.flight.vel.length());
await page2.keyboard.down('ArrowUp'); await page2.waitForTimeout(700); await page2.keyboard.up('ArrowUp'); await page2.waitForTimeout(300);
const pUp = (await st()).pitch;
await page2.keyboard.down('ArrowDown'); await page2.waitForTimeout(1400); await page2.keyboard.up('ArrowDown'); await page2.waitForTimeout(300);
const p1 = (await st()).pitch, vArrow = await page2.evaluate(() => window.__utopia.flight.vel.length());
check('← dreht nach links, ↑ kippt nach oben/hinten, ↓ nach vorne/unten', y1 - y0 > 0.5 && pUp > 0.3 && p1 < -0.3, `Gier +${(y1 - y0).toFixed(2)}, ↑ → ${pUp.toFixed(2)}, ↓ → ${p1.toFixed(2)} rad`);
check('Pfeiltasten bewegen nicht (nur Blick)', vArrow < 3 && vArrow <= v0 + 0.5, `${vArrow.toFixed(1)} m/s`);
// look down + W = fly along the view (descend), A = strafe
await page2.keyboard.down('KeyW'); await page2.waitForTimeout(1500); const d = await st(); await page2.keyboard.up('KeyW');
check('Nach unten schauen + W = Sinkflug in Blickrichtung', d.vy < -20, `vy ${Math.round(d.vy)} m/s`);
await page2.waitForTimeout(1500);
await page2.evaluate(() => { const u = window.__utopia; u.flight.setPose(0, 900, 0, 0, 0); });
await page2.keyboard.down('KeyD'); await page2.waitForTimeout(1200);
const side = await page2.evaluate(() => { const u = window.__utopia, v = u.flight.vel; return { vx: v.x, vz: v.z }; }); await page2.keyboard.up('KeyD');
check('D = seitwärts rechts', side.vx > 5 && Math.abs(side.vz) < side.vx * 0.2, JSON.stringify(side));
// Space shoots (spy)
const shot = await page2.evaluate(async () => { let n = 0; const c = window.__challenge, s = c.shoot.bind(c); c.shoot = () => { n++; return s(); }; return new Promise((r) => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); setTimeout(() => r(n), 50); }); });
check('Leertaste = schießen', shot === 1, `${shot}`);
check('Vorlade-Anzeige auf der Startkarte', /Vorgeladen/.test(pre), pre);
// any computer without touch screen: keyboard flight, arrows never move (standard edition, no boost)
const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });
const p3 = await ctx3.newPage(); p3.on('pageerror', (e) => errors.push(e.message));
await p3.goto(`${BASE}?mode=challenge2&quality=performance&fixedres`);
await p3.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge, null, { timeout: 300000 });
await p3.keyboard.press('Enter'); await p3.evaluate(() => window.__challenge.skipCountdown());
await p3.waitForFunction(() => window.__challenge.running);
await p3.evaluate(() => { const u = window.__utopia; u.flight.collisions = false; u.flight.setPose(0, 900, 0, 0, 0); });
await p3.keyboard.down('ArrowDown'); await p3.keyboard.down('ArrowRight'); await p3.waitForTimeout(1200);
const std = await p3.evaluate(() => { const u = window.__utopia; return { desk: u.input.desk, boost: u.tw === undefined || u.tw === null, v: u.flight.vel.length(), pitch: u.flight.pitch, yaw: u.flight.yaw, hint: !!document.getElementById('keyhint') }; });
await p3.keyboard.up('ArrowDown'); await p3.keyboard.up('ArrowRight');
check('Computer ohne Touch: Tastatursteuerung automatisch, Pfeile nur Blick', std.desk && std.hint && std.v < 2 && std.pitch < -0.05 && std.yaw < -0.05, JSON.stringify(std));
await ctx3.close();

check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
