// Start cards on a small portrait phone: start button reachable, card scrolls with a finger swipe.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const [label, q] of [['City-Tour', 'mode=city&world=1&tilesdir=./tt-'], ['Challenge+', 'mode=challenge2'], ['Challenge', 'mode=challenge']]) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 660 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}?${q}&quality=performance&fixedres&seed=1337`);
  await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__challenge && document.getElementById('gstart').classList.contains('show'), null, { timeout: 240000 });
  if (label !== 'Challenge') await page.evaluate(() => document.getElementById('dl-host')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await page.waitForTimeout(800);
  const m = await page.evaluate(() => { const o = document.getElementById('gstart'), c = o.querySelector('.gcard').getBoundingClientRect(), b = document.getElementById('gstartbtn').getBoundingClientRect();
    return { cardTop: Math.round(c.top), cardH: Math.round(c.height), btnBottom: Math.round(b.bottom), vh: innerHeight, title: o.querySelector('.gtitle').textContent, scrollH: o.scrollHeight, clientH: o.clientHeight }; });
  if (label !== 'Challenge') check(`${label}: Start-Knopf ohne Scrollen sichtbar`, m.btnBottom < m.vh, JSON.stringify(m));
  check(`${label}: Karte oben nicht abgeschnitten`, m.cardTop >= 0, `oben ${m.cardTop}px, Höhe ${m.cardH}/${m.vh}`);
  // finger swipe up on the card
  const cdp = await ctx.newCDPSession(page);
  const T = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y, id: 1 }] });
  await T('touchStart', 560); for (let y = 540; y >= 160; y -= 20) await T('touchMove', y); await T('touchEnd');
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => { const o = document.getElementById('gstart'); return { top: o.scrollTop, max: o.scrollHeight - o.clientHeight, btn: Math.round(document.getElementById('gstartbtn').getBoundingClientRect().bottom) }; });
  check(`${label}: Karte lässt sich mit dem Finger scrollen`, after.max <= 0 || after.top > 50, JSON.stringify(after));
  if (label === 'Challenge') check('Challenge: Start nach dem Scrollen erreichbar', after.btn < 660, `${after.btn}px`);
  if (label === 'City-Tour') { check('City-Tour: Titel „CITY-TOUR“', /CITY-TOUR/.test(m.title), m.title); await page.screenshot({ path: '/tmp/card-city.png' }); }
  await ctx.close();
}
await browser.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
