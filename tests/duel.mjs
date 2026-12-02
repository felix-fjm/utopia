// Duel: host creates a key, guest joins via link, both race the same world, see each other, shoot.
import { chromium } from 'playwright-core';
import { createServer } from 'aedes-server-factory';
import Aedes from 'aedes';
// local MQTT broker over WebSocket (the game uses public brokers in production)
const aedes = await Aedes.createBroker ? await Aedes.createBroker() : new Aedes();
const server = createServer(aedes, { ws: true });
await new Promise((r) => server.listen(9001, '127.0.0.1', r));
const MQ = 'mqtt=' + encodeURIComponent('ws://127.0.0.1:9001');
const BASE = process.argv[2] || 'http://localhost:4173/';
const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ] });
async function open(extra) {
  const ctx = await browser.newContext({ viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?mode=challenge2&quality=performance&fixedres&${MQ}${extra}`);
  await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.__duel, null, { timeout: 240000 });
  return { ctx, page, errors };
}
const tapId = (page, id) => page.evaluate((id) => document.getElementById(id).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), id);
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

const H = await open('&seed=4242&world=2');
await tapId(H.page, 'dl-host');
await H.page.waitForFunction(() => window.__duel.key.length === 5 && document.querySelector('.dl-key b'), null, { timeout: 30000 });
// host's connection drops (share sheet / WhatsApp) right after creating the key
await H.page.waitForTimeout(1500);
for (const c of Object.values(aedes.clients)) c.close();
check('Gastgeber verliert kurz die Verbindung (Teilen-Menü)', true);
const key = await H.page.evaluate(() => window.__duel.key);
check('Gastgeber erzeugt Spielschlüssel', /^[A-Z2-9]{5}$/.test(key), key);
const G = await open(`&seed=1`); // guest has a different city on purpose
// guest types the key and taps "Beitreten"
await G.page.evaluate((k) => { document.getElementById('dl-key').value = k; document.getElementById('dl-join').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }, key.toLowerCase());
await H.page.waitForFunction(() => window.__duel.connected && window.__duel.readyGuest, null, { timeout: 120000 });
const same = await Promise.all([H, G].map((x) => x.page.evaluate(() => ({ w: window.__challenge.world, g: window.__challenge.gates.slice(0, 3).map((g) => [Math.round(g.x), Math.round(g.y), Math.round(g.z)]) }))));
check('Gast tritt per Schlüssel bei, lädt dieselbe Welt + Strecke', JSON.stringify(same[0]) === JSON.stringify(same[1]) && same[0].w === 1, JSON.stringify(same[0]));
const btn = await H.page.evaluate(() => document.getElementById('gstartbtn').textContent);
check('Gastgeber kann Duell starten', btn === 'Duell starten', btn);
await tapId(H.page, 'gstartbtn');
await Promise.all([H, G].map((x) => x.page.evaluate(() => window.__challenge.skipCountdown())));
await Promise.all([H, G].map((x) => x.page.waitForFunction(() => window.__challenge.running, null, { timeout: 30000 })));
check('Beide starten gleichzeitig', true);
// place guest 70 m in front of the host, host looks at it
await H.page.evaluate(() => { const u = window.__utopia; u.flight.collisions = false; u.origin.x = 0; u.origin.z = 0; u.flight.setPose(0, 400, 0, 0, 0); });
await G.page.evaluate(() => { const u = window.__utopia; u.flight.collisions = false; u.origin.x = 0; u.origin.z = 0; u.flight.setPose(0, 400, -70, Math.PI, 0); });
await frames(H.page, 30); await frames(G.page, 30);
const seen = await H.page.evaluate(() => { const s = window.__challenge.group.getObjectByName('opponent'); return { vis: s.visible, p: s.position.toArray().map(Math.round), mark: document.getElementById('gopp').className, txt: document.querySelector('#gopp span').textContent }; });
check('Gastgeber sieht den Gegner an der richtigen Stelle', seen.vis && Math.abs(seen.p[2] + 70) < 6 && Math.abs(seen.p[1] - 400) < 6 && seen.mark.includes('on'), JSON.stringify(seen));
const shot = await H.page.evaluate(() => window.__challenge.shoot());
await G.page.waitForFunction(() => window.__challenge.lives === 9, null, { timeout: 20000 }).catch(() => {});
await H.page.waitForFunction(() => window.__duel.scored === 1, null, { timeout: 20000 }).catch(() => {});
const after = { gLives: await G.page.evaluate(() => window.__challenge.lives), hScored: await H.page.evaluate(() => window.__duel.scored), gTaken: await G.page.evaluate(() => window.__duel.taken) };
check('Feuer auf den Gegner: Treffer kostet ihm ein Leben, Schütze bekommt Meldung', shot && after.gLives === 9 && after.hScored === 1 && after.gTaken === 1, JSON.stringify(after));
await H.page.screenshot({ path: '/tmp/duel-host.png' });
// race end: host finishes first, then guest
await H.page.evaluate(() => { const c = window.__challenge; for (let k = c.current; k < 30; k++) c.pass(k); });
await H.page.waitForFunction(() => document.getElementById('gduelres'), null, { timeout: 10000 });
const mid = await H.page.evaluate(() => document.getElementById('gduelres').textContent);
check('Ziel: wartet auf Gegner', /unterwegs/.test(mid), mid);
await G.page.evaluate(() => { const c = window.__challenge; c.time += 30; for (let k = c.current; k < 30; k++) c.pass(k); });
await H.page.waitForFunction(() => /GEWONNEN/.test(document.getElementById('gduelres')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
await G.page.waitForFunction(() => /schneller/.test(document.getElementById('gduelres')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
const fin = await Promise.all([H, G].map((x) => x.page.evaluate(() => document.getElementById('gduelres')?.textContent)));
check('Siegerehrung auf beiden Handys', /GEWONNEN/.test(fin[0]) && /schneller/.test(fin[1]), fin.join(' | '));
await H.page.screenshot({ path: '/tmp/duel-win.png' });
check('Keine Fehler', H.errors.length === 0 && G.errors.length === 0, [...H.errors, ...G.errors].join(' | '));
// disconnect
await G.ctx.close();
await H.page.waitForFunction(() => !window.__duel.connected, null, { timeout: 30000 }).catch(() => {});
check('Gegner weg → Verbindungsverlust erkannt', !(await H.page.evaluate(() => window.__duel.connected)));
// a new guest via the shared link: host is back in the lobby and can start again
const link = await H.page.evaluate(() => { const u = new URL(location.href); u.searchParams.set('duel', window.__duel.key); return u.search; });
const G2 = await open(link.replace(/^\?/, '&').replace(/&quality=[^&]*|&fixedres=?|&mqtt=[^&]*/g, ''));
await H.page.waitForFunction(() => window.__duel.connected && window.__duel.readyGuest, null, { timeout: 120000 }).catch(() => {});
await H.page.evaluate(() => window.__challenge.reset());
const again = await H.page.evaluate(() => ({ c: window.__duel.connected, r: window.__duel.readyGuest, btn: document.getElementById('gstartbtn').textContent }));
check('Neuer Mitspieler per Link → wieder startklar', again.c && again.r, JSON.stringify(again));
await G2.ctx.close();
await browser.close();
server.close(); aedes.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} bestanden`);
process.exit(res.every(Boolean) ? 0 : 1);
