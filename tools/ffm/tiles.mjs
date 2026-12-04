// Facade tile library (Frankfurt 2): cut the ChatGPT sheets (3×2 panels, black gutters) into seamless 512² tiles
// and pack them into one atlas: row = family, column = panel (1..5 upper floors, 6 = ground floor / extra variant).
// usage: node tools/ffm/tiles.mjs <out dir> F=<sheet> X=<sheet> D=<sheet> C=<sheet> B=<sheet> A=<sheet> G=<sheet>
import fs from 'node:fs';
import sharp from 'sharp';

const [out, ...pairs] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const S = 512, M = 28; // tile size, cross-fade margin (px, before resize)
const sheets = pairs.map((p) => p.split('='));
const PX = [6, 518, 1030], PY = [6, 518], PW = 497;

/** cross-fade the last M columns/rows into the first ones → tile wraps without a seam */
function seamless(buf, w, h) {
  const W2 = w - M, H2 = h - M, o = Buffer.alloc(W2 * H2 * 3);
  const px = (x, y, c) => buf[(y * w + x) * 3 + c];
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) for (let c = 0; c < 3; c++) {
    const ax = x < M ? x / M : 1, ay = y < M ? y / M : 1;
    const v00 = px(x, y, c), v10 = x < M ? px(W2 + x, y, c) : v00, v01 = y < M ? px(x, H2 + y, c) : v00, v11 = x < M && y < M ? px(W2 + x, H2 + y, c) : v00;
    o[(y * W2 + x) * 3 + c] = Math.round(v00 * ax * ay + v10 * (1 - ax) * ay + v01 * ax * (1 - ay) + v11 * (1 - ax) * (1 - ay));
  }
  return { buf: o, w: W2, h: H2 };
}

const comp = [], meta = { tile: S, cols: 6, families: [] };
for (const [r, [fam, file]] of sheets.entries()) {
  const img = sharp(file).removeAlpha();
  meta.families.push(fam);
  for (let k = 0; k < 6; k++) {
    const left = PX[k % 3], top = PY[Math.floor(k / 3)];
    const { data, info } = await img.clone().extract({ left, top, width: PW, height: PW }).raw().toBuffer({ resolveWithObject: true });
    const sm = seamless(data, info.width, info.height);
    const t = await sharp(sm.buf, { raw: { width: sm.w, height: sm.h, channels: 3 } }).resize(S, S, { kernel: 'lanczos3' }).png().toBuffer();
    comp.push({ input: t, left: k * S, top: r * S });
  }
}
await sharp({ create: { width: 6 * S, height: sheets.length * S, channels: 3, background: '#808080' } }).composite(comp).jpeg({ quality: 86, mozjpeg: true }).toFile(`${out}/atlas.jpg`);
fs.writeFileSync(`${out}/tiles.json`, JSON.stringify(meta));
console.log('atlas', 6 * S, 'x', sheets.length * S, (fs.statSync(`${out}/atlas.jpg`).size / 1e6).toFixed(2), 'MB', meta.families.join(''));
