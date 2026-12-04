// screenshots of known Frankfurt spots in the Kataster-Stadt (visual check)
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?city=frankfurt&source=${process.env.SRC || "kataster"}&quality=performance&fixedres&preset=day${process.env.EXTRA || ""}`);
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done'), null, { timeout: 300000 });
const E = (fn, a) => page.evaluate(fn, a);
const frames = (n) => E((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// [name, eye x, y, z, target x, y, z]  (local metres: x east, z = -north)
const views = (process.env.VIEWS ? JSON.parse(process.env.VIEWS) : [
  ['commerzbank', -380, 210, 120, -600, 120, -85],
  ['skyline', -200, 250, 700, -650, 80, -100],
  ['hauptwache', -150, 110, -150, -260, 0, -320],
  ['dom', 330, 90, 120, 190, 50, -30],
  ['taunusanlage', -700, 120, 50, -880, 0, -230],
  ['zoo', 2100, 160, -1200, 2500, 0, -1650],
]);
for (const [n, ex, ey, ez, tx, ty, tz] of views) {
  await E(([ex, ey, ez, tx, ty, tz]) => { const dx = tx - ex, dy = ty - ey, dz = tz - ez; const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__utopia.flight.setPose(ex, ey, ez, yaw, pitch); }, [ex, ey, ez, tx, ty, tz]);
  await frames(8);
  await new Promise((r) => setTimeout(r, 2500));
  await frames(8);
  await page.screenshot({ path: `/tmp/ks-${process.env.TAG || ""}${n}.png` });
}
console.log('errors', errors.length, errors.slice(0, 3));
await browser.close();
