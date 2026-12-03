// Synthetic but photo-textured 3D Tiles scene for testing the photoreal edition: a harbour (water at
// sea level), a lawn foreshore, photogrammetry-like tree blobs, brick apartment blocks with tiled
// roofs and a white tower – textures are crops of a real Google Photorealistic 3D capture of Sydney
// (tools/photo-crops). Same ECEF/ENU framing as Google's tiles. Never shipped.
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('--out', 'public/ttp-sydney');
const LAT0 = parseFloat(arg('--lat', '-33.86')), LON0 = parseFloat(arg('--lon', '151.21'));
const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), D2R = Math.PI / 180;
const phi = LAT0 * D2R, lam = LON0 * D2R;
const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
const ecef = [N * Math.cos(phi) * Math.cos(lam), N * Math.cos(phi) * Math.sin(lam), N * (1 - e2) * Math.sin(phi)];
const E = [-Math.sin(lam), Math.cos(lam), 0], Nn = [-Math.sin(phi) * Math.cos(lam), -Math.sin(phi) * Math.sin(lam), Math.cos(phi)], U = [Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi)];
const transform = [...E, 0, ...Nn, 0, ...U, 0, ...ecef, 1];

const doc = new Document();
const unlit = doc.createExtension(KHRMaterialsUnlit);
const buf = doc.createBuffer();
const tex = (name) => doc.createTexture(name).setImage(fs.readFileSync(`tools/photo-crops/${name}.png`)).setMimeType('image/png');
const mat = (name) => doc.createMaterial(name).setBaseColorTexture(tex(name)).setExtension('KHR_materials_unlit', unlit.createUnlit());
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

class Geo {
  p = []; uv = []; i = [];
  quad(p0, p1, p2, p3, uvs) { const o = this.p.length / 3; for (const p of [p0, p1, p2, p3]) this.p.push(...p); this.uv.push(...uvs); this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  prim(m) {
    const acc = (t, arr) => doc.createAccessor().setType(t).setArray(arr).setBuffer(buf);
    return doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(this.p))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(this.uv))).setIndices(acc('SCALAR', new Uint32Array(this.i))).setMaterial(m);
  }
}
// flat textured area (world-scaled UVs)
function plane(g, x0, z0, x1, z1, y, rep, n = 12) {
  const sx = (x1 - x0) / n, sz = (z1 - z0) / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a0 = x0 + i * sx, b0 = z0 + j * sz, a1 = a0 + sx, b1 = b0 + sz;
    g.quad([a0, y, b0], [a0, y, b1], [a1, y, b1], [a1, y, b0], [a0 / rep, b0 / rep, a0 / rep, b1 / rep, a1 / rep, b1 / rep, a1 / rep, b0 / rep]);
  }
}
const water = new Geo(), shallow = new Geo(), lawn = new Geo(), trees = new Geo(), brick = new Geo(), roof = new Geo(), tower = new Geo();
plane(water, -900, -900, 900, -90, 0, 90, 18);
plane(shallow, -900, -90, 900, -30, 0.1, 40, 18);
plane(lawn, -900, -30, 900, 700, 2.2, 45, 18);
// tree blobs: displaced octahedral spheres (photogrammetry look), spherical UVs
function blob(cx, cy, cz, r) {
  const seg = 8;
  const pt = (u, v) => { const th = u * Math.PI * 2, ph = v * Math.PI; const d = r * (0.75 + 0.5 * Math.sin(th * 3 + cx) * Math.sin(ph * 2 + cz) * 0.5 + 0.25 * rnd()); return [cx + Math.cos(th) * Math.sin(ph) * d, cy + Math.cos(ph) * d * 0.8, cz + Math.sin(th) * Math.sin(ph) * d]; };
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg * 2; i++) {
    const u0 = i / (seg * 2), u1 = (i + 1) / (seg * 2), v0 = j / seg, v1 = (j + 1) / seg;
    trees.quad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), [u0 * 2, v0, u1 * 2, v0, u1 * 2, v1, u0 * 2, v1]);
  }
}
for (let k = 0; k < 90; k++) { const r = 5 + rnd() * 7; blob(-420 + rnd() * 840, 2.2 + r * 0.7, -20 + rnd() * 170, r); }
// buildings: brick facades, tiled roofs; one white tower
function house(g, rg, cx, cz, w, d, h, rep) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y0 = 2.2, t = y0 + h;
  const side = (p0, p1, len) => g.quad([...p0.slice(0, 1), y0, p0[1]], [...p1.slice(0, 1), y0, p1[1]], [...p1.slice(0, 1), t, p1[1]], [...p0.slice(0, 1), t, p0[1]], [0, 0, len / rep, 0, len / rep, h / rep, 0, h / rep]);
  side([x0, z1], [x1, z1], w); side([x1, z0], [x0, z0], w); side([x1, z1], [x1, z0], d); side([x0, z0], [x0, z1], d);
  // pitched-ish roof: four sloped quads up to a ridge
  const rh = Math.min(w, d) * 0.3;
  rg.quad([x0, t, z0], [x0, t, z1], [cx, t + rh, z1 - d * 0.3], [cx, t + rh, z0 + d * 0.3], [0, 0, 0, 1, 1, 1, 1, 0]);
  rg.quad([x1, t, z1], [x1, t, z0], [cx, t + rh, z0 + d * 0.3], [cx, t + rh, z1 - d * 0.3], [0, 0, 0, 1, 1, 1, 1, 0]);
  rg.quad([x0, t, z1], [x1, t, z1], [cx, t + rh, z1 - d * 0.3], [cx, t + rh, z1 - d * 0.3], [0, 0, 1, 0, 0.5, 1, 0.5, 1]);
  rg.quad([x1, t, z0], [x0, t, z0], [cx, t + rh, z0 + d * 0.3], [cx, t + rh, z0 + d * 0.3], [0, 0, 1, 0, 0.5, 1, 0.5, 1]);
}
for (let k = 0; k < 14; k++) house(brick, roof, -380 + k * 58 + rnd() * 10, 170 + rnd() * 90, 26 + rnd() * 12, 20 + rnd() * 10, 13 + rnd() * 12, 22);
house(tower, roof, 120, 300, 30, 22, 62, 40);

const mesh = doc.createMesh('scene');
mesh.addPrimitive(water.prim(mat('water'))).addPrimitive(shallow.prim(mat('shallow'))).addPrimitive(lawn.prim(mat('lawn')))
  .addPrimitive(trees.prim(mat('trees'))).addPrimitive(brick.prim(mat('brick'))).addPrimitive(roof.prim(mat('roof'))).addPrimitive(tower.prim(mat('tower')));
doc.createScene().addChild(doc.createNode('scene').setMesh(mesh));
fs.mkdirSync(OUT, { recursive: true });
await new NodeIO().registerExtensions([KHRMaterialsUnlit]).write(`${OUT}/scene.glb`, doc);
fs.writeFileSync(`${OUT}/tileset.json`, JSON.stringify({ asset: { version: '1.0' }, geometricError: 2000,
  root: { transform, boundingVolume: { box: [0, 0, 60, 900, 0, 0, 0, 900, 0, 0, 0, 120] }, geometricError: 0, refine: 'REPLACE', content: { uri: 'scene.glb' } } }));
fs.writeFileSync(`${OUT}/osm.json`, JSON.stringify({ elements: [] }));
console.log(`[photo-tiles] -> ${OUT}`);
