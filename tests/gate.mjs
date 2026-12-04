// Access gate: wrong / valid / expired keys; Frankfurt 2 loads. Keys come from env (never committed):
// UTOPIA_KEY_PERM=<persistent key> UTOPIA_KEY_WEEK=<one of the weekly keys> node tests/gate.mjs
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const PERM = process.env.UTOPIA_KEY_PERM, WEEK = process.env.UTOPIA_KEY_WEEK;
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const gateUp = (p) => p.evaluate(() => !!document.getElementById('ugate') && document.documentElement.classList.contains('gated'));
const started = (p) => p.evaluate(() => !!window.__utopia);
{
  const p = await browser.newPage();
  await p.goto(`${BASE}?key=FALSCH-123`); await p.waitForTimeout(1500);
  check('Falscher Key: Sperrbildschirm, Spiel startet nicht', (await gateUp(p)) && !(await started(p)), 'URL ohne key: ' + !p.url().includes('key='));
  await p.fill('#ugate input', 'NOCH-FALSCH'); await p.click('#ugate button'); await p.waitForTimeout(400);
  check('Falsche Eingabe → Hinweis', /Unbekannter Key/.test(await p.textContent('#ugate .e')));
  await p.fill('#ugate input', PERM.toLowerCase()); await p.click('#ugate button');
  await p.waitForFunction(() => !!window.__utopia, null, { timeout: 60000 }).catch(() => {});
  check('Dauer-Key (auch klein geschrieben) öffnet Utopia', !(await gateUp(p)) && (await started(p)));
  await p.goto(`${BASE}?key=x`); await p.waitForTimeout(800);
  check('Gespeicherter Key: nach Neuladen nur bei falschem URL-Key gesperrt', await gateUp(p));
  await p.close();
}
{
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(`${BASE}?key=${WEEK}&city=frankfurt&source=kataster2&quality=performance&fixedres`);
  await p.waitForFunction(() => document.getElementById('loading')?.classList.contains('done'), null, { timeout: 300000 }).catch(() => {});
  const st = await p.evaluate(() => ({ title: document.title, n: window.__utopia?.tw?.buildingCount ?? 0, gated: document.documentElement.classList.contains('gated') }));
  check('Wochen-Key öffnet Frankfurt 2 (Werkstatt)', !st.gated && /Frankfurt 2/.test(st.title) && st.n > 50000, JSON.stringify(st));
  await ctx.close();
}
{
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.clock.install({ time: new Date('2026-12-11T16:00:01+01:00') });
  await p.goto(`${BASE}?key=${WEEK}`); await p.waitForTimeout(1200);
  check('Wochen-Key nach Ablauf (11.12. 16:00) gesperrt', (await gateUp(p)) && /abgelaufen/.test(await p.textContent('#ugate .e')));
  await p.fill('#ugate input', PERM); await p.click('#ugate button'); await p.waitForTimeout(1500);
  check('Dauer-Key gilt auch dann', !(await gateUp(p)));
  await ctx.close();
}
console.log(`${res.filter(Boolean).length}/${res.length} bestanden`);
await browser.close();
process.exit(res.every(Boolean) ? 0 : 1);
