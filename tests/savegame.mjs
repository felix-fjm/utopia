// Challenge+ save game per device: jump between worlds in the settings, resume where you left off.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && !window.__challenge.busy, null, { timeout: 240000 });
const tap = (sel) => page.evaluate((sel) => document.querySelector(sel).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), sel);
const st = () => page.evaluate(() => { const c = window.__challenge, u = window.__utopia;
  return { world: c.world, cur: c.current, time: Math.round(c.time), lives: c.lives, hits: c.hits, btn: document.getElementById('gstartbtn').textContent, passed: c.gates.filter((g) => g.state === 'passed').length,
    start: document.getElementById('gstart').classList.contains('show'), look: u.env.cur.label, fresh: getComputedStyle(document.getElementById('gfresh')).display,
    marks: [...document.querySelectorAll('#setworlds button')].map((b) => b.textContent).join(' ') }; });
const play = () => page.evaluate(async () => { const c = window.__challenge; c.begin(); c.skipCountdown(); while (!c.running) await new Promise((r) => requestAnimationFrame(r)); });

await page.goto(`${BASE}?mode=challenge2&quality=performance&fixedres&seed=1337`);
await page.evaluate(() => localStorage.clear());
await page.reload(); await ready();
const dev = await page.evaluate(() => ({ id: localStorage.getItem('utopia-device-id'), shown: document.getElementById('devid').textContent, n: document.querySelectorAll('#setworlds button').length }));
check('Geräte-ID erzeugt, Einstellungen zeigen 10 Weltknöpfe', !!dev.id && dev.id.startsWith(dev.shown) && dev.n === 10, `${dev.shown}… · ${dev.n} Knöpfe`);
// play world 1 up to gate 6, with time and two hits
await play();
await page.evaluate(() => { const c = window.__challenge; c.time = 40; for (let k = 0; k < 5; k++) c.pass(k); c.lives = 8; c.hits = 2; c.save(); });
// settings: jump to world 3
await page.evaluate(() => document.getElementById('b-set').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await tap('#setworlds button[data-w="2"]');
await page.waitForFunction(() => window.__challenge.world === 2 && !window.__challenge.busy, null, { timeout: 120000 });
const w3 = await st();
check('Sprung zu Welt 3 über die Einstellungen (eigene Stadt, frischer Start)', w3.world === 2 && w3.cur === 0 && w3.time === 0 && w3.look === 'Smaragdnebel' && w3.start && w3.btn === 'Start', JSON.stringify(w3));
check('Welt 1 zeigt Fortschritt 5/30 in der Weltwahl', /^1 ?5\/30/.test(w3.marks), w3.marks);
await play();
await page.evaluate(() => { const c = window.__challenge; c.time = 12; for (let k = 0; k < 3; k++) c.pass(k); });
// back to world 1 → resumes
await tap('#setworlds button[data-w="0"]');
await page.waitForFunction(() => window.__challenge.world === 0 && !window.__challenge.busy, null, { timeout: 120000 });
const back = await st();
check('Zurück zu Welt 1: geht bei Tor 6 weiter, Zeit/Leben/Treffer erhalten', back.cur === 5 && back.passed === 5 && back.time === 40 && back.lives === 8 && back.hits === 2 && back.btn === 'Weiter ab Tor 6' && back.fresh !== 'none', JSON.stringify(back));
// position: just behind gate 5, facing gate 6
const pos = await page.evaluate(() => { const c = window.__challenge, u = window.__utopia, g = c.gates[4]; return Math.round(Math.hypot(u.camera.position.x + u.origin.x - g.x, u.camera.position.z + u.origin.z - g.z)); });
check('Startpunkt beim letzten geschafften Tor', pos < 60, `${pos} m von Tor 5`);
// reload the page → same device, same save game
await page.reload(); await ready();
const rl = await st();
check('Nach Neuladen: Spielstand bleibt (Welt 1 ab Tor 6, Welt 3 bei 3/30)', rl.cur === 5 && rl.time === 40 && /3 ?3\/30/.test(rl.marks), JSON.stringify({ cur: rl.cur, time: rl.time, marks: rl.marks }));
// resume and finish world 1
await page.evaluate(() => document.getElementById('gstartbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await page.evaluate(() => window.__challenge.skipCountdown());
await page.waitForFunction(() => window.__challenge.running);
const t0 = await page.evaluate(() => window.__challenge.time);
await page.evaluate(() => { const c = window.__challenge; for (let k = c.current; k < 30; k++) c.pass(k); });
const fin = await page.evaluate(() => ({ sv: window.__challenge.progress.get(0), info: document.getElementById('gnextinfo').textContent, marks: [...document.querySelectorAll('#setworlds button')].map((b) => b.textContent).join(' ') }));
check('Weiterspielen zählt ab gespeicherter Zeit; Welt 1 geschafft ✓ mit Bestzeit', t0 >= 40 && fin.sv.done === 1 && fin.sv.best >= 40 && fin.sv.gate === 0 && /^1✓/.test(fin.marks) && /1 von 10 Welten/.test(fin.info), JSON.stringify({ t0, best: fin.sv.best, marks: fin.marks }));
// "Welt von vorn" in world 3
await tap('#setworlds button[data-w="2"]');
await page.waitForFunction(() => window.__challenge.world === 2 && !window.__challenge.busy, null, { timeout: 120000 });
const w3b = await st();
await tap('#gfresh');
await page.waitForFunction(() => window.__challenge.countdown > 0 || window.__challenge.running);
const w3c = await st();
check('Welt 3 wieder bei Tor 4 → „Welt von vorn“ startet neu', w3b.cur === 3 && w3c.cur === 0 && w3c.time === 0, `${w3b.btn} → Tor ${w3c.cur + 1}`);
// wipe
await page.evaluate(() => { const w = document.getElementById('b-wipe'); w.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); w.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
const wiped = await page.evaluate(() => ({ b: window.__challenge.progress.get(0).best, marks: [...document.querySelectorAll('#setworlds button')].map((b) => b.textContent).join(' ') }));
check('Spielstand löschen (mit Rückfrage)', wiped.b === null && wiped.marks === '1 2 3 4 5 6 7 8 9 10', wiped.marks);
check('Keine Fehler', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
