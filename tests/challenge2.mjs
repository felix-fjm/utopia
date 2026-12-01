// Challenge+ controls: big relative-drag speed bar and finer joystick (iPhone emulation, CDP multi-touch)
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
// ---- Challenge+
{
  const { ctx, page, errors, T } = await open('challenge2');
  const ui = await page.evaluate(() => {
    const b = document.getElementById('speedbar').getBoundingClientRect(), n = document.querySelector('.slider-wrap');
    const t = document.querySelector('#speedbar .sb-thumb').getBoundingClientRect();
    return { native: getComputedStyle(n).display, w: b.width, h: b.height, bottom: innerHeight - b.bottom, thumb: t.width, title: document.title };
  });
  check('Challenge+: großer Tempo-Regler statt Mini-Slider', ui.native === 'none' && ui.h >= 56 && ui.w >= 400 && ui.thumb >= 36, JSON.stringify(ui));
  check('Challenge+: Regler unten gut erreichbar', ui.bottom < 40, `${Math.round(ui.bottom)} px über dem unteren Rand`);

  const bar = await page.$eval('#speedbar', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
  const tw = await page.$eval('#speedbar .sb-track', (e) => e.getBoundingClientRect().width);
  const state = () => page.evaluate(() => ({ v: parseFloat(document.getElementById('speed').value), spd: window.__utopia.flight.speed, yaw: window.__utopia.flight.yawT, label: document.querySelector('#speedbar .sb-label').textContent }));
  const s0 = await state();
  // drag that starts at the LEFT end of the bar (not on the thumb): relative, no jump
  await T('touchStart', [{ x: bar.x + 30, y: bar.y, id: 3 }]);
  const sTap = await state();
  for (let i = 1; i <= 12; i++) await T('touchMove', [{ x: bar.x + 30 + i * (tw * 0.3) / 12, y: bar.y, id: 3 }]);
  await T('touchEnd', []);
  const s1 = await state();
  check('Regler: Antippen springt nicht', Math.abs(sTap.v - s0.v) < 1e-6, `${s0.v.toFixed(3)} → ${sTap.v.toFixed(3)}`);
  check('Regler: nach rechts ziehen erhöht das Tempo (relativ, ~30 %)', Math.abs((s1.v - s0.v) - 0.3) < 0.03 && s1.spd > s0.spd, `${s0.v.toFixed(2)} → ${s1.v.toFixed(2)}, ${s0.label} → ${s1.label}`);
  check('Regler: Blickrichtung bleibt beim Ziehen unverändert', Math.abs(s1.yaw - s0.yaw) < 1e-6);
  await T('touchStart', [{ x: bar.x + bar.w - 30, y: bar.y, id: 4 }]);
  for (let i = 1; i <= 12; i++) await T('touchMove', [{ x: bar.x + bar.w - 30 - i * (tw * 0.5) / 12, y: bar.y, id: 4 }]);
  await T('touchEnd', []);
  const s2 = await state();
  check('Regler: nach links ziehen senkt das Tempo', Math.abs((s1.v - s2.v) - 0.5) < 0.03, `${s1.v.toFixed(2)} → ${s2.v.toFixed(2)}`);
  // fine mode: finger moved up away from the bar -> slower change
  await T('touchStart', [{ x: bar.x + bar.w / 2, y: bar.y, id: 5 }]);
  await T('touchMove', [{ x: bar.x + bar.w / 2, y: bar.y - 190, id: 5 }]);
  for (let i = 1; i <= 10; i++) await T('touchMove', [{ x: bar.x + bar.w / 2 + i * (tw * 0.3) / 10, y: bar.y - 190, id: 5 }]);
  const fineOn = await page.evaluate(() => document.querySelector('#speedbar .sb-fine').classList.contains('on'));
  await T('touchEnd', []);
  const s3 = await state();
  check('Regler: Feinmodus (Finger nach oben wegziehen)', fineOn && s3.v - s2.v > 0.02 && s3.v - s2.v < 0.08, `+${(s3.v - s2.v).toFixed(3)} statt +0.30`);

  // joystick: finer at small deflection, still full at max
  const neu = await joyCurve(page, T);
  const o = globalThis.__old.curve, n = neu.curve;
  check('Joystick größer', neu.radius > globalThis.__old.radius * 1.15, `${globalThis.__old.radius.toFixed(0)} → ${neu.radius.toFixed(0)} px Weg`);
  check('Joystick feinfühliger bei kleinen Auslenkungen, voll bei Anschlag', n[1] < o[1] * 0.6 && n[2] < o[2] * 0.75 && n[4] > 0.99 && n.every((v, i) => !i || v > n[i - 1]),
    `bei 15/30/50/75/100 %: alt ${o.map((v) => v.toFixed(2)).join(' / ')} → neu ${n.map((v) => v.toFixed(2)).join(' / ')}`);
  const gauge = await page.evaluate(() => getComputedStyle(document.getElementById('joy')).getPropertyValue('--thr').trim());
  check('Tempo-Ring am Joystick zurückgesetzt nach Loslassen', gauge === '0', gauge);

  // both thumbs: fly with the joystick while changing speed on the bar
  const j = await page.$eval('#joy', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width * 0.42 }; });
  await page.evaluate(() => { const u = window.__utopia; u.flight.collisions = false; u.flight.setPose(0, 600, 0, 0, 0); });
  await T('touchStart', [{ x: j.x, y: j.y, id: 7 }]);
  await T('touchMove', [{ x: j.x, y: j.y - j.R, id: 7 }]);
  await T('touchStart', [{ x: j.x, y: j.y - j.R, id: 7 }, { x: bar.x + bar.w / 2, y: bar.y, id: 8 }]);
  for (let i = 1; i <= 8; i++) { await T('touchMove', [{ x: j.x, y: j.y - j.R, id: 7 }, { x: bar.x + bar.w / 2 + i * 12, y: bar.y, id: 8 }]); await frames(page, 2); }
  const both = await page.evaluate(() => ({ joy: window.__utopia.input.joyVec.y, v: parseFloat(document.getElementById('speed').value), vel: window.__utopia.flight.vel.length() }));
  await T('touchEnd', [{ x: j.x, y: j.y - j.R, id: 7 }]); await T('touchEnd', []);
  check('Gleichzeitig: Joystick fliegen + Tempo ziehen', both.joy > 0.99 && both.v > s3.v + 0.1 && both.vel > 1, JSON.stringify(both));
  await page.screenshot({ path: '/tmp/ch2.png' });
  check('Challenge+: keine Fehler', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
