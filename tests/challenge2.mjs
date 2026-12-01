// Challenge+ controls: single stick, flight along the view vector (iPhone emulation, CDP multi-touch)
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function open(mode) {
  const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?mode=${mode}&quality=performance&fixedres&seed=1337`);
  await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge, null, { timeout: 240000 });
  await page.evaluate(() => { document.getElementById('gstartbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); window.__challenge.skipCountdown(); });
  await page.waitForFunction(() => window.__challenge.running, null, { timeout: 60000 });
  const cdp = await ctx.newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 5, radiusY: 5, force: 1 })) });
  return { ctx, page, errors, T };
}
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

// joystick response at given deflections (fraction of radius), for a mode
async function joyCurve(page, T) {
  const j = await page.$eval('#joy', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width * 0.42 }; });
  const out = [];
  for (const f of [0.15, 0.3, 0.5, 0.75, 1.0]) {
    await T('touchStart', [{ x: j.x, y: j.y, id: 1 }]);
    await T('touchMove', [{ x: j.x, y: j.y - f * j.R, id: 1 }]);
    out.push(await page.evaluate(() => window.__utopia.input.joyVec.y));
    await T('touchEnd', []);
  }
  return { curve: out, radius: j.R };
}

// ---- old Challenge stays exactly as it was
{
  const { ctx, page, errors, T } = await open('challenge');
  const old = await joyCurve(page, T);
  const ui = await page.evaluate(() => ({ native: getComputedStyle(document.querySelector('.slider-wrap')).display !== 'none', bar: !!document.getElementById('speedbar'), title: document.title }));
  check('Alte Challenge unverändert (normaler Slider, kein neuer Regler)', ui.native && !ui.bar && !/\+/.test(ui.title), JSON.stringify(ui));
  globalThis.__old = old;
  check('Alte Challenge: keine Fehler', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
// -// ---- Challenge+
{
  const { ctx, page, errors, T } = await open('challenge2');
  const vis = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0; }).catch(() => false);
  const only = { joy: await vis('#joy'), slider: await vis('.slider-wrap'), up: await vis('#b-up'), down: await vis('#b-down'), boost: await vis('#boost') };
  check('Challenge+: nur noch der Knüppel (kein Tempo-Regler, kein ▲/▼/Boost)', only.joy && !only.slider && !only.up && !only.down && !only.boost, JSON.stringify(only));
  const j = await page.$eval('#joy', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width * 0.42 }; });
  // fly with stick at angle a (0 = forward) and deflection f, for n frames, looking with pitch/yaw
  async function fly(pitch, a, f, n = 90) {
    await page.evaluate((p) => { const u = window.__utopia; u.flight.collisions = false; u.flight.setPose(0, 1500, 0, 0.4, p); }, pitch);
    const dx = Math.sin(a) * f * j.R, dy = -Math.cos(a) * f * j.R;
    await T('touchStart', [{ x: j.x, y: j.y, id: 1 }]);
    await T('touchMove', [{ x: j.x + dx, y: j.y + dy, id: 1 }]);
    await frames(page, n);
    const r = await page.evaluate(() => {
      const u = window.__utopia, v = u.flight.vel, d = new u.THREE.Vector3(); u.camera.getWorldDirection(d);
      const rt = new u.THREE.Vector3(1, 0, 0).applyQuaternion(u.camera.quaternion);
      return { spd: v.length(), cosF: v.clone().normalize().dot(d), cosR: v.clone().normalize().dot(rt), vy: v.y, thr: parseFloat(getComputedStyle(document.getElementById('joy')).getPropertyValue('--thr')) };
    });
    await T('touchEnd', []);
    return r;
  }
  const down = await fly(-0.6, 0, 1);
  check('Schräg nach unten schauen + Knüppel vor = Flug genau in Blickrichtung, Vollgas', down.cosF > 0.995 && down.vy < -50 && down.spd > 280, `Abweichung ${(Math.acos(Math.min(1, down.cosF)) * 57.3).toFixed(1)}°, ${down.spd.toFixed(0)} m/s, sinkt ${(-down.vy).toFixed(0)} m/s`);
  const up = await fly(0.5, 0, 1);
  check('Nach oben schauen + vor = steigen', up.cosF > 0.995 && up.vy > 50, `vy ${up.vy.toFixed(0)} m/s`);
  const back = await fly(-0.6, Math.PI, 1);
  check('Knüppel zurück = genau entgegen der Blickrichtung', back.cosF < -0.995, `cos ${back.cosF.toFixed(3)}`);
  const side = await fly(-0.6, Math.PI / 2, 1);
  check('Knüppel seitlich = seitwärts (Höhe bleibt)', side.cosR > 0.995 && Math.abs(side.vy) < 2, `cos ${side.cosR.toFixed(3)}, vy ${side.vy.toFixed(1)}`);
  const diag = await fly(0, Math.PI / 4, 1);
  check('Knüppel 45° = schräg vorne rechts', Math.abs(diag.cosF - Math.SQRT1_2) < 0.03 && Math.abs(diag.cosR - Math.SQRT1_2) < 0.03, `vor ${diag.cosF.toFixed(2)} / rechts ${diag.cosR.toFixed(2)}`);
  const sp = [];
  for (const f of [0.2, 0.4, 0.6, 0.8]) sp.push((await fly(0, 0, f, 120)).spd);
  check('Auslenkung = Tempo, fein dosierbar (wenig Weg = langsam)', sp[0] < 12 && sp[1] < 35 && sp[3] > 100 && sp.every((v, i) => !i || v > sp[i - 1] * 1.6),
    `20/40/60/80/100 %: ${[...sp, down.spd].map((v) => v.toFixed(0)).join(' / ')} m/s`);
  check('Tempo-Ring zeigt die Auslenkung', down.thr > 0.95, String(down.thr));
  await frames(page, 90);
  const stop = await page.evaluate(() => window.__utopia.flight.vel.length());
  check('Loslassen = abbremsen bis Stillstand', stop < 5, `${stop.toFixed(1)} m/s`);
  // stick + look at the same time: direction follows the view while flying
  await page.evaluate(() => { const u = window.__utopia; u.flight.setPose(0, 1500, 0, 0, 0); });
  const L = { x: 874 * 0.75, y: 200 };
  await T('touchStart', [{ x: j.x, y: j.y, id: 7 }]);
  await T('touchMove', [{ x: j.x, y: j.y - j.R, id: 7 }]);
  await T('touchStart', [{ x: j.x, y: j.y - j.R, id: 7 }, { x: L.x, y: L.y, id: 8 }]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [{ x: j.x, y: j.y - j.R, id: 7 }, { x: L.x, y: L.y + i * 12, id: 8 }]); await frames(page, 2); }
  await frames(page, 60);
  const both = await page.evaluate(() => { const u = window.__utopia, d = new u.THREE.Vector3(); u.camera.getWorldDirection(d); return { pitch: u.flight.pitch, cos: u.flight.vel.clone().normalize().dot(d), vy: u.flight.vel.y }; });
  await T('touchEnd', [{ x: j.x, y: j.y - j.R, id: 7 }]); await T('touchEnd', []);
  check('Gleichzeitig: Knüppel + nach unten blicken = Sinkflug in Blickrichtung', both.pitch < -0.2 && both.cos > 0.98 && both.vy < -30, JSON.stringify(both));
  await page.screenshot({ path: '/tmp/ch2.png' });
  check('Challenge+: keine Fehler', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
