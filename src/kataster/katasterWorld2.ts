/** FRANKFURT 2 (Werkstatt): working copy of the Kataster-Stadt — all further changes go here; katasterWorld.ts stays frozen as version 1.
 *
 * Frankfurt "Kataster" city: built from the official cadastre instead of Google tiles.
 *  - ground: every Flurstück (parcel) triangulated, coloured by its actual land use (ALKIS Nutzung),
 *    with a slight per-parcel tint and fine parcel boundary lines
 *  - buildings: every ALKIS footprint extruded to its height (OSM height > ALKIS storeys > OSM levels
 *    > estimate), facades drawn by a shader per storey: punched windows (residential), glass grid
 *    (offices / towers), tall windows in sandstone (churches, public buildings); lit windows at night
 *  - trees: OSM street trees + trees in parks / cemeteries / woods
 * Exposes the same surface as TilesWorld so flight, collisions and start work unchanged.
 */
import * as THREE from 'three';
import { patchMaterial, sharedUniforms } from '../world/shared';

type Ring = number[]; // delta-encoded decimetres
interface Data {
  origin: [number, number]; bbox: [number, number, number, number]; attribution: string; names: string[];
  b: [number, number, number, number, number, Ring[][], number?][]; // h dm, class, levels, name, minH dm, polygons, 1 = no LoD2 (underground / gone)
  p: Ring[][]; // parcels: polygons (outer ring)
  n: [number, Ring[][]][]; // land use
  t: [number, number, number][]; // trees x dm, y dm, height m
  o?: [number, number, Ring, number][]; // OSM 3D parts for new buildings without LoD2: h dm, min dm, ring, class
  tp?: number; // number of trees read from the orthophotos (then no random park filling)
  lod2?: { buildings: number; roofs?: number; format?: string }; // LoD2 roofs + orthophotos available (stage 2/3)
}
/** LoD2 building: roof polygons as local x / y (up) / z triplets; walls are extruded from the roof edges */
interface LB { ai: number; roofs: Float32Array[]; cls: number; name: string | null; h: number; cx: number; cz: number }
interface ChunkTex { cx: number; cz: number; mat: THREE.MeshStandardMaterial; ov: THREE.Texture; tex: THREE.Texture | null; loading: boolean }
/** collision prism: footprint ring(s) from min to h; sloped LoD2 roofs carry their plane y = a·x + b·z + c */
interface Bld { ai?: number; h: number; min: number; cls: number; rings: Float32Array[]; bb: [number, number, number, number]; name: string | null; plane?: [number, number, number] }

const CELL = 25;
const CHUNK = 400, MARGIN = 40, SPAN = CHUNK + 2 * MARGIN;

function utm32(lat: number, lon: number): [number, number] {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180, lam0 = (9 * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  return [k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000,
    k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720))];
}

/** decode a delta ring (dm, x east / y north) into local x / z pairs (metres, z = -north) */
function dec(r: Ring): Float32Array {
  const out = new Float32Array(r.length);
  let x = 0, y = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; out[i] = x / 10; out[i + 1] = -y / 10; }
  // drop the closing point
  return out.length >= 4 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1] ? out.subarray(0, out.length - 2) : out;
}

// land-use colours (index = class from the build script)
const LAND: THREE.Color[] = ['#b9b2a5', '#2a5a6e', '#55585c', '#9a958c', '#7a6e62', '#6f9a52', '#3f6b3a', '#a7a873', '#a29b90'].map((c) => new THREE.Color(c));
// facade palettes per building class
const PAL: Record<number, string[]> = {
  1: ['#e9dfcc', '#f1e8d6', '#d9c9ad', '#ece3d3', '#e3cfb6', '#d6d0c4', '#f4efe5', '#c9b79c', '#e7d3c1', '#b9a78f'],
  2: ['#9fb1c2', '#8597a8', '#b4c1cc', '#7a8a99', '#c9d2d9', '#6f7f8f'],
  3: ['#d8cbb3', '#c7b79c', '#e2d8c6', '#bcae96'],
  4: ['#a3574a', '#9a4f44', '#b0624f'],
  5: ['#a8a39a', '#9c978f', '#b5afa5'],
};
const GLASS = ['#7f95a8', '#8d9aa3', '#6f8496', '#a3aeb5', '#7d8c84', '#8e8a80', '#5f7385'];
const WHITE = [255, 255, 255];
const ROOFB = ['#5d5f63', '#6a6c70'].map((h) => { const c = new THREE.Color(h); return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; });
const ROOF = ['#5d5f63', '#6a6c70', '#7a5246', '#8a4e3c', '#505357', '#76787c'].map((c) => new THREE.Color(c));

/** high-rise facades after their real look: [name pattern, shader type, colour, storey height]
 *  types: 1 glass curtain wall · 4 ribbon windows / bands · 5 stone grid with narrow windows */
const TOWER_STYLE: [RegExp, number, string, number][] = [
  [/^Commerzbank Tower/, 1, '#b4bfc6', 4.0], [/^Messeturm/, 5, '#8c4c40', 3.8], [/^Main Tower/, 1, '#58799a', 3.8],
  [/^Westend Tower$/, 5, '#d3ccbe', 3.8], [/^Silberturm/, 4, '#c4c9ce', 4.2], [/^Eurotower/, 4, '#d6d9dd', 3.6],
  [/^Tower 185/, 5, '#c9bea9', 3.7], [/^Omniturm/, 4, '#eceff2', 3.9], [/^Japan Center/, 5, '#8e9092', 3.7],
  [/^Marienturm/, 1, '#93a8b8', 3.8], [/^Grand Tower/, 4, '#ebeae5', 3.2], [/^Europäische Zentralbank/, 1, '#6c8999', 4.0],
  [/^WestendGate/, 4, '#4a555f', 3.4], [/^WestendDuo/, 1, '#9fb0bd', 3.7], [/^Opernturm/, 5, '#d9cfba', 3.9],
  [/^Taunusturm/, 1, '#7f97a8', 3.8], [/^Trianon/, 1, '#4f6a6f', 3.8], [/^Deutsche Bank/, 1, '#7690a7', 3.9],
  [/^Skyper/, 5, '#d6d2c8', 3.8], [/^Gallileo/, 1, '#88a0b4', 3.8], [/^Garden Tower/, 1, '#6d8ea3', 3.8],
  [/^Westhafen Tower/, 1, '#8da5b1', 3.6], [/^FOUR/, 1, '#a9b4bb', 3.6], [/^One Forty West|^ONE$/, 1, '#7e95a6', 3.6],
];

const katUniforms = { uKatNight: sharedUniforms.uNight, uKatTime: sharedUniforms.uTime };

export class KatasterWorld2 {
  readonly group = new THREE.Group();
  ready = false;
  error: string | null = null;
  bvhBudget = 0;
  detailRes: (() => [number, number]) | null = null;
  private blds: Bld[] = [];
  private data: Data | null = null;
  private grid = new Map<number, number[]>();
  private origin: [number, number] = [0, 0];
  private attribution = '';
  progress = 0;
  private lbs: LB[] = [];
  private extra: number[] = [];
  /** facade photos (Mapillary, rectified onto LoD2 walls): wall key → [page, u0, v0, u1, v1, valid, r, g, b, H] */
  private fac: Record<string, number[]> = {};
  private facMats: THREE.Material[] = [];
  private facMode = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('fassade')) || 'kachel';
  private tiles: THREE.DataArrayTexture | null = null;
  private tileFams = '';
  /** per ALKIS building: facade family + measured facade colour (from tools/ffm/era.mjs) */
  private facData = new Map<number, { fam: string; conf: number; photo: boolean; rgb: [number, number, number] | null }>();
  private tileCol: [number, number, number][] = []; // mean colour per tile layer
  facStats = { walls: 0, photoWalls: 0 };
  private anchors: { x: number; z: number; type: number; col: THREE.Color; fh: number; name: string }[] = [];
  private photo = false;
  private base = '';
  private overview: THREE.Texture | null = null;
  private chunkTex = new Map<string, ChunkTex>();
  private loads = 0;

  constructor(url: string, onProgress?: (f: number, msg: string) => void, private camera?: THREE.Camera) {
    this.group.name = 'kataster';
    this.base = url.replace(/[^/]*$/, '');
    void this.load(url, onProgress).catch((e) => { this.error = String(e?.message ?? e); });
  }

  private async load(url: string, onProgress?: (f: number, msg: string) => void) {
    onProgress?.(0.05, 'Kataster Frankfurt wird geladen');
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Daten nicht gefunden (${r.status})`);
    const d = (await r.json()) as Data;
    this.data = d;
    this.origin = d.origin; this.attribution = d.attribution;
    const tick = () => new Promise((res) => requestAnimationFrame(res));
    // stage 2: LoD2 roof shapes + orthophotos
    if (d.lod2) {
      onProgress?.(0.08, 'Dächer (LoD2) & Luftbilder laden');
      const [buf, ov] = await Promise.all([
        d.lod2.format === 'LR02' ? fetch(this.base + 'lod2r.bin.gz').then((x) => (x.ok ? x.arrayBuffer() : null)).catch(() => null) : null,
        new THREE.TextureLoader().loadAsync(this.base + 'ortho/overview.jpg').catch(() => null),
      ]);
      if (buf) this.parseLod2(await gunzip(buf), d);
      if (ov) { ov.colorSpace = THREE.SRGBColorSpace; ov.anisotropy = 8; this.overview = ov; this.photo = true; }
    }
    // Frankfurt 2: facade photos for the pilot area (own data folder, version 1 never reads it)
    // facade tile library (AI-generated sheets, cut into seamless 512² tiles): one array texture, layer = family·6 + panel
    if (this.facMode === 'kachel') {
      try {
        const tb = this.base.replace(/ffm\/$/, 'ffm2/') + 'tiles/';
        const [meta, img] = await Promise.all([fetch(tb + 'tiles.json').then((x) => x.json()), fetch(tb + 'atlas.jpg').then((x) => x.blob()).then((b) => createImageBitmap(b))]);
        const S = meta.tile, cols = meta.cols, rows = meta.families.length;
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const cx2 = cv.getContext('2d', { willReadFrequently: true })!; cx2.drawImage(img, 0, 0);
        const px = cx2.getImageData(0, 0, img.width, img.height).data;
        const data = new Uint8Array(S * S * 4 * cols * rows);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const L = r * cols + c;
          for (let y = 0; y < S; y++) data.set(px.subarray(((r * S + y) * img.width + c * S) * 4, ((r * S + y) * img.width + c * S + S) * 4), (L * S * S + y * S) * 4);
        }
        const t = new THREE.DataArrayTexture(data, S, S, cols * rows);
        t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
        t.needsUpdate = true;
        this.tiles = t; this.tileFams = meta.families.join('');
        // mean colour of each tile (centre area) to pick the variant closest to the photographed facade
        for (let L = 0; L < cols * rows; L++) { let r = 0, g = 0, b = 0, n = 0; for (let y = 64; y < S - 64; y += 16) for (let x = 64; x < S - 64; x += 16) { const k = (L * S * S + y * S + x) * 4; r += data[k]; g += data[k + 1]; b += data[k + 2]; n++; } this.tileCol.push([r / n, g / n, b / n]); }
        const fj = await fetch(this.base.replace(/ffm\/$/, 'ffm2/') + 'facade.json').then((x) => (x.ok ? x.json() : null)).catch(() => null);
        for (const [ai, fam, conf, ph, r, g, b] of fj?.b ?? []) this.facData.set(ai, { fam, conf, photo: ph === 1, rgb: r >= 0 ? [r, g, b] : null });
        if (fj) this.attribution += ' · Baustil je Gebäude: Zensus 2022 (Destatis, dl-de/by-2-0), Mapillary (CC BY-SA 4.0)';
        this.attribution += ' · Fassadenkacheln: KI-generiert (ChatGPT)';
      } catch (e) { console.warn('facade tiles', e); }
    }
    if (this.facMode === 'foto' || this.facMode === 'farbe') {
      const fb = this.base.replace(/ffm\/$/, 'ffm2/') + 'facades/';
      const fj = await fetch(fb + 'facades.json').then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (fj?.walls) {
        this.fac = fj.walls;
        if (this.facMode === 'foto') {
          const n = 1 + Math.max(...Object.values(this.fac).map((w) => w[0]));
          const tl = new THREE.TextureLoader();
          for (let i = 0; i < n; i++) {
            const [map, mask] = await Promise.all([tl.loadAsync(`${fb}fac-${i}.jpg`), tl.loadAsync(`${fb}fac-${i}-m.png`)]);
            map.flipY = mask.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
            this.facMats.push(facadeMaterial({ map, mask }));
          }
        }
        this.attribution += ` · Fassadenfotos: Mapillary-Mitwirkende (CC BY-SA 4.0)${fj.credits?.length ? ': ' + fj.credits.join(', ') : ''}`;
      }
    }
    // named high-rises → facade styles (anchored at their ALKIS footprint)
    for (const b of d.b) {
      if (b[3] < 0) continue;
      const nm = d.names[b[3]], st = TOWER_STYLE.find(([re]) => re.test(nm));
      if (!st) continue;
      const r = dec(b[5][0][0]); let x = 0, z = 0; for (let k = 0; k < r.length; k += 2) { x += r[k]; z += r[k + 1]; }
      this.anchors.push({ x: x / (r.length / 2), z: z / (r.length / 2), type: st[1], col: new THREE.Color(st[2]), fh: st[3], name: nm });
    }
    // buildings → collision index (LoD2 roofs as prisms; without LoD2 the ALKIS footprints)
    let i = 0;
    if (this.lbs.length) {
      for (const lb of this.lbs) {
        for (const r of lb.roofs) {
          const ring = new Float32Array((r.length / 3) * 2);
          let ymax = 0;
          for (let k = 0; k < r.length / 3; k++) { ring[k * 2] = r[k * 3]; ring[k * 2 + 1] = r[k * 3 + 2]; ymax = Math.max(ymax, r[k * 3 + 1]); }
          this.addBld({ h: ymax, min: 0, cls: lb.cls, rings: [ring], bb: [0, 0, 0, 0], name: lb.name, plane: roofPlane(r) });
        }
        if (++i % 8000 === 0) { onProgress?.(0.1 + 0.1 * (i / this.lbs.length), 'Gebäude einlesen'); await tick(); }
      }
      // new buildings the LoD2 model does not know yet (FOUR, campus Westend …): OSM 3D parts
      for (const [h, mn, ring, cls] of d.o ?? []) {
        const r = dec(ring);
        if (r.length < 6) continue;
        this.extra.push(this.blds.length);
        this.addBld({ h: h / 10, min: mn / 10, cls, rings: [r], bb: [0, 0, 0, 0], name: null });
      }
    } else {
      for (const [ai, b] of d.b.entries()) {
        const rings = b[5].map((pg) => dec(pg[0]));
        if (!rings.length || rings[0].length < 6) continue;
        this.addBld({ ai, h: b[0] / 10, min: b[4] / 10, cls: b[1], rings, bb: [0, 0, 0, 0], name: b[3] >= 0 ? d.names[b[3]] : null });
        if (++i % 8000 === 0) { onProgress?.(0.1 + 0.1 * (i / d.b.length), 'Gebäude einlesen'); await tick(); }
      }
    }
    // ground: parcels coloured by land use
    onProgress?.(0.22, 'Flurstücke & Nutzung');
    await this.buildGround(d, onProgress, tick);
    // buildings, chunk by chunk
    await this.buildBuildings(d, onProgress, tick);
    onProgress?.(0.92, 'Bäume pflanzen');
    this.buildTrees(d);
    this.ready = true;
    onProgress?.(1, 'Frankfurt (Kataster) bereit');
  }

  private addBld(b: Bld) {
    const bb = b.bb; bb[0] = bb[1] = Infinity; bb[2] = bb[3] = -Infinity;
    const r0 = b.rings[0];
    for (let k = 0; k < r0.length; k += 2) { bb[0] = Math.min(bb[0], r0[k]); bb[1] = Math.min(bb[1], r0[k + 1]); bb[2] = Math.max(bb[2], r0[k]); bb[3] = Math.max(bb[3], r0[k + 1]); }
    const bi = this.blds.length;
    this.blds.push(b);
    for (let gx = Math.floor(bb[0] / CELL); gx <= Math.floor(bb[2] / CELL); gx++) for (let gz = Math.floor(bb[1] / CELL); gz <= Math.floor(bb[3] / CELL); gz++) {
      const k = gx * 100003 + gz; let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(bi);
    }
  }

  /** LR02: per building i32 alkis, i32 ax, i32 ay (dm, east/north), u16 roofs; per roof u16 n, n × (i16 dx, dy, z) dm */
  private parseLod2(buf: ArrayBuffer, d: Data) {
    const dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'LR02') return;
    let o = 4;
    const n = dv.getUint32(o, true); o += 4;
    for (let i = 0; i < n; i++) {
      const ai = dv.getInt32(o, true), ax = dv.getInt32(o + 4, true), ay = dv.getInt32(o + 8, true), nr = dv.getUint16(o + 12, true); o += 14;
      const roofs: Float32Array[] = [];
      let h = 0, top = -1, sx = 0, sz = 0;
      for (let k = 0; k < nr; k++) {
        const nv = dv.getUint16(o, true); o += 2;
        const p = new Float32Array(nv * 3);
        for (let v = 0; v < nv; v++) { p[v * 3] = (ax + dv.getInt16(o, true)) / 10; p[v * 3 + 1] = dv.getInt16(o + 4, true) / 10; p[v * 3 + 2] = -(ay + dv.getInt16(o + 2, true)) / 10; o += 6; }
        roofs.push(p);
        for (let v = 0; v < nv; v++) if (p[v * 3 + 1] > h) { h = p[v * 3 + 1]; top = k; }
      }
      if (!roofs.length) continue;
      const t = roofs[Math.max(0, top)];
      for (let v = 0; v < t.length; v += 3) { sx += t[v]; sz += t[v + 2]; }
      const a = ai >= 0 ? d.b[ai] : null;
      this.lbs.push({ ai, roofs, cls: a ? a[1] : 1, name: a && a[3] >= 0 ? d.names[a[3]] : null, h, cx: sx / (t.length / 3), cz: sz / (t.length / 3) });
    }
  }

  /** photo material of one 400 m chunk: overview crop until the sharp chunk photo is streamed in */
  private chunkMat(cx: number, cz: number) {
    const key = `${cx}_${cz}`;
    let c = this.chunkTex.get(key);
    if (c) return c.mat;
    const [X0, Y0, X1, Y1] = this.data!.bbox, [OX, OY] = this.origin;
    const ov = this.overview!.clone();
    ov.repeat.set(SPAN / (X1 - X0), SPAN / (Y1 - Y0));
    ov.offset.set((OX + cx * CHUNK - MARGIN - X0) / (X1 - X0), (OY - ((cz + 1) * CHUNK + MARGIN) - Y0) / (Y1 - Y0));
    const mat = photoMaterial(ov);
    c = { cx, cz, mat, ov, tex: null, loading: false };
    this.chunkTex.set(key, c);
    return mat;
  }

  // ------------------------------------------------------------------ ground
  private async buildGround(d: Data, onProgress: ((f: number, m: string) => void) | undefined, tick: () => Promise<unknown>) {
    // ground colour = actual land use (ALKIS tatsächliche Nutzung tiles the whole area), holes included
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const wpos: number[] = [], widx: number[] = [];
    const c = new THREE.Color();
    this.parks = [];
    let n = 0;
    for (const [cls, polys] of d.n) {
      for (const pg of polys) {
        const rings = pg.map(dec).filter((r) => r.length >= 6);
        if (!rings.length) continue;
        const outer = toV2(rings[0]), holes = rings.slice(1).map(toV2);
        let tris: number[][];
        try { tris = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { continue; }
        const all = outer.concat(...holes);
        if (cls === 1) {
          const o = wpos.length / 3;
          for (const p of all) wpos.push(p.x, 0, p.y);
          for (const t of tris) widx.push(o + t[0], o + t[2], o + t[1]);
          continue;
        }
        const o = pos.length / 3;
        c.copy(LAND[cls] ?? LAND[0]).multiplyScalar(0.94 + 0.12 * hash01(rings[0][0] * 0.37 + rings[0][1] * 1.7));
        for (const p of all) { pos.push(p.x, 0, p.y); col.push(c.r, c.g, c.b); }
        for (const t of tris) idx.push(o + t[0], o + t[2], o + t[1]);
        if (cls === 5 || cls === 6) this.parks.push({ r: rings[0], cls });
      }
      if (++n % 2000 === 0) { onProgress?.(0.22 + 0.12 * (n / d.n.length), 'Nutzung'); await tick(); }
    }
    // parcels (Flurstücke): boundary lines + a faint per-parcel tint so every plot reads on its own
    const lines: number[] = [], tpos: number[] = [], tcol: number[] = [], tidx: number[] = [];
    n = 0;
    for (const pg of d.p) {
      const r = dec(pg[0]);
      if (r.length < 6) continue;
      for (let k = 0; k < r.length; k += 2) { const k2 = (k + 2) % r.length; lines.push(r[k], 0.07, r[k + 1], r[k2], 0.07, r[k2 + 1]); }
      const v = hash01(r[0] * 0.913 + r[1] * 0.271), pts = toV2(r);
      let tris: number[][];
      try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch { continue; }
      const o = tpos.length / 3, sh = v < 0.5 ? 0 : 1;
      for (const p of pts) { tpos.push(p.x, 0.03, p.y); tcol.push(sh, sh, sh); }
      for (const t of tris) tidx.push(o + t[0], o + t[2], o + t[1]);
      if (++n % 5000 === 0) { onProgress?.(0.34 + 0.1 * (n / d.p.length), 'Flurstücke'); await tick(); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const ground = new THREE.Mesh(g, patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })));
    ground.visible = !this.photo; // with orthophotos the photo is the ground
    ground.receiveShadow = true;
    ground.name = 'kataster-ground';
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(tpos, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(tcol, 3));
    tg.setIndex(tidx);
    // multiply-style tint: white parcels a touch lighter, black ones a touch darker
    const tint = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.05, depthWrite: false, fog: true }));
    tint.name = 'parcel-tint';
    tint.renderOrder = 1;
    tint.visible = !this.photo;
    const [X0, Y0, X1, Y1] = d.bbox, [OX, OY] = this.origin;
    const base = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), patchMaterial(new THREE.MeshStandardMaterial({ color: '#8c8f7a', roughness: 1 })));
    base.position.set((X0 + X1) / 2 - OX, -0.6, -((Y0 + Y1) / 2 - OY));
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    wg.setIndex(widx); wg.computeVertexNormals();
    const water = new THREE.Mesh(wg, waterMaterial());
    water.name = 'water';
    water.position.y = this.photo ? 0.15 : -0.25;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const parcelLines = new THREE.LineSegments(lg, patchMaterial(new THREE.LineBasicMaterial({ color: this.photo ? '#f2ead8' : '#34312c', transparent: true, opacity: this.photo ? 0.28 : 0.45 })));
    if (this.photo) parcelLines.position.y = 0.2;
    parcelLines.name = 'parcel-lines';
    parcelLines.renderOrder = 2;
    this.group.add(base, ground, water, tint, parcelLines);
  }
  private parks: { r: Float32Array; cls: number }[] = [];

  // ------------------------------------------------------------------ buildings
  private async buildBuildings(d: Data, onProgress: ((f: number, m: string) => void) | undefined, tick: () => Promise<unknown>) {
    const chunks = new Map<string, { cx: number; cz: number; ids: number[]; lbs: number[] }>();
    const add = (cx: number, cz: number) => { const k = `${cx}_${cz}`; let c = chunks.get(k); if (!c) chunks.set(k, (c = { cx, cz, ids: [], lbs: [] })); return c; };
    if (this.lbs.length) {
      this.lbs.forEach((lb, i) => add(Math.floor(lb.cx / CHUNK), Math.floor(lb.cz / CHUNK)).lbs.push(i));
      for (const i of this.extra) { const b = this.blds[i]; add(Math.floor((b.bb[0] + b.bb[2]) / 2 / CHUNK), Math.floor((b.bb[1] + b.bb[3]) / 2 / CHUNK)).ids.push(i); }
    }
    else this.blds.forEach((b, i) => add(Math.floor((b.bb[0] + b.bb[2]) / 2 / CHUNK), Math.floor((b.bb[1] + b.bb[3]) / 2 / CHUNK)).ids.push(i));
    if (this.photo) {
      // photo ground covers the whole data area, chunk by chunk
      const [X0, Y0, X1, Y1] = d.bbox, [OX, OY] = this.origin;
      for (let cx = Math.floor((X0 - OX) / CHUNK); cx * CHUNK < X1 - OX; cx++) for (let cz = Math.floor(-(Y1 - OY) / CHUNK); cz * CHUNK < -(Y0 - OY); cz++) add(cx, cz);
    }
    const wallMat = facadeMaterial(undefined, this.tiles), roofMat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
    let done = 0;
    for (const ch of chunks.values()) {
      const W: Geo = newGeo(), R: Geo = newGeo(), WP: Geo[] = this.facMats.map(() => newGeo());
      if (this.photo) {
        // ground quad (slightly below roofs of 0-height objects), photo-mapped
        const x0 = ch.cx * CHUNK, z0 = ch.cz * CHUNK;
        const o = R.P.length / 3;
        for (const [x, z] of [[x0, z0], [x0 + CHUNK, z0], [x0 + CHUNK, z0 + CHUNK], [x0, z0 + CHUNK]]) { R.P.push(x, 0, z); R.N.push(0, 1, 0); R.C.push(255, 255, 255); R.X.push(255); this.pushUv(R, ch.cx, ch.cz, x, z); }
        R.I.push(o, o + 2, o + 1, o, o + 3, o + 2);
      }
      for (const bi of ch.ids) this.emitBuilding(this.blds[bi], bi, W, R, ch.cx, ch.cz);
      for (const li of ch.lbs) this.emitLod2(this.lbs[li], li, W, R, ch.cx, ch.cz, WP);
      WP.forEach((G, pg) => {
        if (!G.I.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(G.P, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(G.N, 3));
        g.setAttribute('wuv', new THREE.Float32BufferAttribute(G.UV, 2));
        g.setAttribute('fuv', new THREE.Float32BufferAttribute(G.X, 2));
        g.setAttribute('color', new THREE.Uint8BufferAttribute(G.C, 3, true));
        g.setAttribute('fac', new THREE.Uint8BufferAttribute(G.F, 4, false));
        g.setAttribute('tl', new THREE.Uint8BufferAttribute(G.T, 4, false));
        g.setIndex(G.I);
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, this.facMats[pg]);
        m.castShadow = m.receiveShadow = true;
        m.name = 'photo-facades';
        this.group.add(m);
      });
      if (W.I.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(W.P, 3));
        wg.setAttribute('normal', new THREE.Float32BufferAttribute(W.N, 3));
        wg.setAttribute('wuv', new THREE.Float32BufferAttribute(W.UV, 2));
        wg.setAttribute('color', new THREE.Uint8BufferAttribute(W.C, 3, true));
        wg.setAttribute('fac', new THREE.Uint8BufferAttribute(W.F, 4, false));
        wg.setAttribute('tl', new THREE.Uint8BufferAttribute(W.T, 4, false));
        wg.setIndex(W.I);
        wg.computeBoundingSphere();
        const walls = new THREE.Mesh(wg, wallMat);
        walls.castShadow = walls.receiveShadow = true;
        this.group.add(walls);
      }
      if (R.I.length) {
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.Float32BufferAttribute(R.P, 3));
        rg.setAttribute('normal', new THREE.Float32BufferAttribute(R.N, 3));
        rg.setAttribute('color', new THREE.Uint8BufferAttribute(R.C, 3, true));
        if (this.photo) {
          rg.setAttribute('uv', new THREE.Float32BufferAttribute(R.UV, 2));
          rg.setAttribute('photo', new THREE.Uint8BufferAttribute(R.X, 1, true));
        }
        rg.setIndex(R.I);
        rg.computeBoundingSphere();
        const roofs = new THREE.Mesh(rg, this.photo ? this.chunkMat(ch.cx, ch.cz) : roofMat);
        roofs.castShadow = roofs.receiveShadow = true;
        roofs.name = 'photo-chunk';
        this.group.add(roofs);
      }
      if (++done % 8 === 0) { onProgress?.(0.45 + 0.45 * (done / chunks.size), 'Häuser auf die Parzellen stellen'); await tick(); }
    }
    this.addSpires(d);
  }

  /** LoD2 ends flat at the top of church towers: put the real pointed tops back on */
  private addSpires(d: Data) {
    const SP: [RegExp, number, string][] = [[/^Kaiserdom/, 8.5, '#94493f']];
    for (const [re, hgt, colr] of SP) {
      const b = d.b.find((q) => q[3] >= 0 && re.test(d.names[q[3]]));
      if (!b || !this.lbs.length) continue;
      const r0 = dec(b[5][0][0]); let x = 0, z = 0; for (let k = 0; k < r0.length; k += 2) { x += r0[k]; z += r0[k + 1]; } x /= r0.length / 2; z /= r0.length / 2;
      let top: Float32Array | null = null, ty = 0;
      for (const lb of this.lbs) {
        if ((lb.cx - x) ** 2 + (lb.cz - z) ** 2 > 60 * 60) continue;
        for (const r of lb.roofs) { let y = 0; for (let k = 1; k < r.length; k += 3) y = Math.max(y, r[k]); if (y > ty) { ty = y; top = r; } }
      }
      if (!top) continue;
      let cx = 0, cz = 0, a = Infinity, c = Infinity, e = -Infinity, f = -Infinity; const n = top.length / 3;
      for (let k = 0; k < n; k++) { cx += top[k * 3] / n; cz += top[k * 3 + 2] / n; a = Math.min(a, top[k * 3]); c = Math.min(c, top[k * 3 + 2]); e = Math.max(e, top[k * 3]); f = Math.max(f, top[k * 3 + 2]); }
      const rad = Math.min(e - a, f - c) * 0.47;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(rad, hgt, 8).translate(0, hgt / 2, 0), patchMaterial(new THREE.MeshStandardMaterial({ color: colr, roughness: 0.85, flatShading: true })));
      spire.position.set(cx, ty, cz);
      spire.castShadow = true;
      spire.name = 'spire';
      this.group.add(spire);
      // a small lantern + cross finial
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 3, 6).translate(0, 1.5, 0), spire.material);
      fin.position.set(cx, ty + hgt, cz);
      this.group.add(fin);
    }
  }

  private pushUv(R: Geo, cx: number, cz: number, x: number, z: number) {
    R.UV.push((x - (cx * CHUNK - MARGIN)) / SPAN, ((cz + 1) * CHUNK + MARGIN - z) / SPAN);
  }

  private emitBuilding(b: Bld, bi: number, W: Geo, R: Geo, cx: number, cz: number) {
    const seed = hash01(bi * 0.61803);
    const [type, floorH, col] = this.towerStyle((b.bb[0] + b.bb[2]) / 2, (b.bb[1] + b.bb[3]) / 2, b.h, this.style(b.cls, b.h, seed));
    const tl = this.tileFor(b.cls, b.h, (b.bb[0] + b.bb[2]) / 2, (b.bb[1] + b.bb[3]) / 2, seed, type, Math.max(b.bb[2] - b.bb[0], b.bb[3] - b.bb[1]), b.ai ?? -1);
    const cr = Math.round(col.r * 255), cg = Math.round(col.g * 255), cb = Math.round(col.b * 255);
    const fy = Math.round(floorH * 10), sd = Math.floor(seed * 255);
    // roofs: photo (orthophoto) except on towers, where the photo is displaced by the lean of the building
    const roofPhoto = this.photo && b.h < 40;
    const rc = roofPhoto ? new THREE.Color(1, 1, 1) : b.cls === 1 && b.h < 20 ? ROOF[2 + Math.floor(seed * 4) % 4] : ROOF[Math.floor(seed * 2) % 2];
    const rr = Math.round(rc.r * 255), rg = Math.round(rc.g * 255), rb = Math.round(rc.b * 255), rx = roofPhoto ? 255 : 0;
    const pushRoofV = (x: number, y: number, z: number) => { R.P.push(x, y, z); R.N.push(0, 1, 0); R.C.push(rr, rg, rb); if (this.photo) { R.X.push(rx); this.pushUv(R, cx, cz, x, z); } };

    const y0 = b.min, y1 = Math.max(b.h, y0 + 2.5);
    for (const r of b.rings) {
      let u = 0;
      const n = r.length / 2;
      // orientation: make walls face outward (ALKIS rings are counter-clockwise in E/N → clockwise in x/z)
      const cw = signedArea(r) > 0;
      for (let k = 0; k < n; k++) {
        const a = cw ? k : (k + 1) % n, c2 = cw ? (k + 1) % n : k;
        const ax = r[a * 2], az = r[a * 2 + 1], bx = r[c2 * 2], bz = r[c2 * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const o = W.P.length / 3;
        W.P.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
        { const [nx, nz] = outward(r, 2, ax, az, bx, bz); for (let q = 0; q < 4; q++) W.N.push(nx, 0, nz); }
        W.UV.push(u, y0, u + len, y0, u + len, y1, u, y1);
        for (let q = 0; q < 4; q++) { W.C.push(cr, cg, cb); W.F.push(type, fy, sd, Math.min(255, Math.round(len * 4))); W.T.push(...tl); }
        W.I.push(o, o + 1, o + 2, o, o + 2, o + 3);
        u += len;
      }
    }
    // flat roof (outer ring; holes ignored)
    const r0 = b.rings[0], pts: THREE.Vector2[] = [];
    for (let k = 0; k < r0.length; k += 2) pts.push(new THREE.Vector2(r0[k], r0[k + 1]));
    const tris = tri(pts) ?? [];
    const o = R.P.length / 3;
    for (const p of pts) pushRoofV(p.x, y1, p.y);
    for (const t of tris) R.I.push(o + t[0], o + t[2], o + t[1]);
  }

  /** facade tile per building: [upper-floor layer, ground-floor layer (255 = none), tile width dm, storey height dm]
   *  The family comes from tools/ffm/era.mjs per ALKIS building (Zensus 2022 construction decades in the 100 m cell,
   *  the building's own street photo classified by CLIP, LoD2 roof shape, height and use). Only buildings that file
   *  does not know fall back to the old part-of-town guess. Families still missing from the atlas use the nearest tile. */
  private tileFor(cls: number, h: number, x: number, z: number, seed: number, towerType: number, span = 0, ai = -1): [number, number, number, number] {
    const NONE: [number, number, number, number] = [255, 255, 0, 0];
    if (!this.tiles) return NONE;
    const has = (c: string) => this.tileFams.includes(c);
    const n = -z; // north
    const r = hash01(seed * 7.31 + 0.2);
    const ring = Math.hypot(x + 300, n - 250) < 650 && n > -60; // inside the old ramparts (Anlagenring)
    const altstadt = x > -80 && x < 240 && n > -30 && n < 120;
    const altSachs = x > 330 && x < 760 && n > -430 && n < -240;
    const bhf = x > -1450 && x < -780 && n > -120 && n < 320;
    if (cls === 5 && h < 14) return NONE;
    if (cls === 4) return [this.tileFams.indexOf('X') * 6 + 5, 255, 90, 45]; // churches: gothic sandstone
    const fd = this.facData.get(ai);
    let fam: string;
    if (fd) fam = fd.fam;
    else if (h > 40) fam = towerType === 5 ? 'F' : 'G';
    else if (cls === 2 && h >= 18) fam = r < 0.6 ? 'F' : 'G';
    else if (cls === 3) fam = r < 0.5 ? 'X' : 'B';
    else if (altstadt) fam = span < 26 ? 'C' : 'D';
    else if (altSachs) fam = span < 26 ? (r < 0.5 ? 'C' : 'A') : 'D';
    else if (bhf) fam = r < 0.5 ? 'B' : r < 0.8 ? 'A' : 'F';
    else if (ring) fam = r < 0.75 ? 'D' : r < 0.9 ? 'A' : 'B';
    else fam = r < 0.5 ? 'A' : r < 0.8 ? 'B' : 'D';
    if (h > 40 && !'FGE'.includes(fam)) fam = towerType === 5 ? 'F' : 'G'; // no Gründerzeit high-rises
    if ((fam === 'A' || fam === 'B' || fam === 'C') && span > 70) fam = has('E') ? 'E' : 'D'; // no 70 m long old houses
    // shop / lobby ground floor on streets with shops
    const eg = (cls === 1 || cls === 2) && h >= 9 && fam !== 'H' && (ring || altstadt || bhf || altSachs || cls === 2 || r < 0.25);
    // tile = 3 window axes × 2 storeys: width / storey height per family (metres)
    const dims: Record<string, [number, number]> = { A: [9.0, 3.8], B: [9.0, 3.8], C: [6.6, 2.9], D: [8.4, 3.0], E: [8.1, 3.1], F: [8.4, 3.6], G: [8.1, 3.6], H: [9.0, 3.0], K: [8.4, 3.4], X: [9.0, 4.5] };
    const [tw, sh] = dims[fam] ?? dims.D;
    return this.tilePick(fam, eg ? 5 : -1, seed, fd?.rgb ?? null, Math.round(tw * 10), Math.round(sh * 10));
  }

  /** layer of a family's facade tile: colour variant closest to the photographed colour, else by seed.
   *  Families not (yet) in the atlas use the most similar existing tiles. */
  private tilePick(fam: string, ground: number, seed: number, rgb: [number, number, number] | null, tw: number, sh: number): [number, number, number, number] {
    const F = (c: string) => this.tileFams.indexOf(c);
    const SUB: Record<string, [string, number][]> = {
      E: [['F', 1], ['F', 4], ['F', 0]],      // 60s/70s grid → grey / dark stone-grid offices
      H: [['F', 3], ['F', 0], ['D', 3]],      // modern residential → light, calm punched facade
      K: [['X', 4], ['A', 0]],                // brick → red brick / red sandstone historicism
    };
    let opts: [string, number][] = F(fam) >= 0 ? [0, 1, 2, 3, 4].map((v) => [fam, v] as [string, number]) : SUB[fam] ?? [['D', 0], ['D', 1], ['D', 2]];
    if (fam === 'X') opts = [[fam, 0], [fam, 1], [fam, 2], [fam, 3], [fam, 4]];
    opts = opts.filter(([f]) => F(f) >= 0);
    if (!opts.length) return [255, 255, 0, 0];
    let pick = opts[Math.floor(Math.max(0, seed) * 997) % opts.length];
    if (rgb && this.tileCol.length) {
      let best = Infinity;
      for (const o of opts) { const c = this.tileCol[F(o[0]) * 6 + o[1]]; const d = (c[0] - rgb[0]) ** 2 * 0.3 + (c[1] - rgb[1]) ** 2 * 0.59 + (c[2] - rgb[2]) ** 2 * 0.11; if (d < best) { best = d; pick = o; } }
    }
    const L = F(pick[0]) * 6 + pick[1];
    const G = ground >= 0 ? F(pick[0]) * 6 + 5 : 255;
    return [L, G, tw, sh];
  }

  /** named high-rise nearby? → its own facade */
  private towerStyle(x: number, z: number, h: number, def: [number, number, THREE.Color]): [number, number, THREE.Color] {
    if (h <= 45) return def;
    let best = 70 * 70, out = def;
    for (const a of this.anchors) { const d2 = (a.x - x) ** 2 + (a.z - z) ** 2; if (d2 < best) { best = d2; out = [a.type, a.fh, a.col]; } }
    return out;
  }

  /** facade style of a building: [type, floor height, colour] – glass only for real high-rises */
  private style(cls: number, h: number, seed: number): [number, number, THREE.Color] {
    const pal = PAL[cls] ?? PAL[1];
    const type = h > 45 ? 1 : cls === 5 && h < 14 ? 3 : cls === 4 ? 2 : cls === 3 ? 2 : 0;
    const col = new THREE.Color(type === 1 ? GLASS[Math.floor(seed * GLASS.length) % GLASS.length] : pal[Math.floor(seed * pal.length) % pal.length]);
    return [type, type === 1 ? 3.7 : type === 2 ? 4.6 : cls === 2 ? 3.6 : 3.2, col];
  }

  /** LoD2 building: roofs as measured, walls extruded from every outer roof edge down to the ground */
  private emitLod2(lb: LB, li: number, W: Geo, R: Geo, cx: number, cz: number, WP: Geo[] = []) {
    const seed = hash01(li * 0.61803 + 0.3);
    const [type, floorH, col] = this.towerStyle(lb.cx, lb.cz, lb.h, this.style(lb.cls, lb.h, seed));
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const r of lb.roofs) for (let k = 0; k < r.length; k += 3) { a0 = Math.min(a0, r[k]); a1 = Math.max(a1, r[k]); b0 = Math.min(b0, r[k + 2]); b1 = Math.max(b1, r[k + 2]); }
    // all LoD2 parts of one ALKIS building share its facade (same seed → same variant)
    const tl = this.tileFor(lb.cls, lb.h, lb.cx, lb.cz, lb.ai >= 0 ? hash01(lb.ai * 0.61803) : seed, type, Math.max(a1 - a0, b1 - b0), lb.ai);
    const cr = Math.round(col.r * 255), cg = Math.round(col.g * 255), cb = Math.round(col.b * 255);
    const fy = Math.round(floorH * 10), sd = Math.floor(seed * 255);
    // edges shared by two roof faces at the same height (ridges, hips, joins) get no wall
    const ek = (ax: number, az: number, bx: number, bz: number) => { const a = `${Math.round(ax * 10)},${Math.round(az * 10)}`, b = `${Math.round(bx * 10)},${Math.round(bz * 10)}`; return a < b ? a + '|' + b : b + '|' + a; };
    const edges = new Map<string, number[]>();
    for (const r of lb.roofs) {
      const n = r.length / 3;
      for (let k = 0; k < n; k++) { const q = (k + 1) % n; const key = ek(r[k * 3], r[k * 3 + 2], r[q * 3], r[q * 3 + 2]); const e = edges.get(key); const ym = r[k * 3 + 1] + r[q * 3 + 1]; if (e) e.push(ym); else edges.set(key, [ym]); }
    }
    for (const r of lb.roofs) {
      const n = r.length / 3;
      // roof: photo unless it is a high-rise (lean of the building shifts the roof in the aerial photo)
      let ymax = 0; for (let k = 0; k < n; k++) ymax = Math.max(ymax, r[k * 3 + 1]);
      const photo = this.photo && ymax < 40;
      const rc = photo ? WHITE : ROOFB[Math.floor(seed * 2) % 2];
      const pts: THREE.Vector2[] = [];
      for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(r[k * 3], r[k * 3 + 2]));
      const tris = tri(pts);
      if (tris) {
        const o = R.P.length / 3;
        const [ux, uy, uz] = upNormal(r);
        for (let k = 0; k < n; k++) {
          R.P.push(r[k * 3], r[k * 3 + 1], r[k * 3 + 2]); R.N.push(ux, uy, uz); R.C.push(rc[0], rc[1], rc[2]);
          if (this.photo) { R.X.push(photo ? 255 : 0); this.pushUv(R, cx, cz, r[k * 3], r[k * 3 + 2]); }
        }
        for (const t of tris) R.I.push(o + t[0], o + t[2], o + t[1]);
      }
      // walls
      let u = seed * 7;
      for (let k = 0; k < n; k++) {
        const q = (k + 1) % n;
        const ax = r[k * 3], ay = r[k * 3 + 1], az = r[k * 3 + 2], bx = r[q * 3], by = r[q * 3 + 1], bz = r[q * 3 + 2];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.15) continue;
        const sh = edges.get(ek(ax, az, bx, bz))!;
        const ym = ay + by;
        if (sh.length > 1 && sh.some((v) => v !== ym && Math.abs(v - ym) < 0.6) ) continue; // inner edge
        if (sh.length > 1 && sh.filter((v) => Math.abs(v - ym) < 0.01).length > 1) continue; // duplicate face
        if (sh.length > 1 && sh.some((v) => v > ym + 0.6)) continue; // a higher face continues above: its wall covers this one
        // a photo of this wall? (key = edge in decimetres, east / north, in ring order)
        const fw = this.fac[`${Math.round(ax * 10)},${Math.round(-az * 10)},${Math.round(bx * 10)},${Math.round(-bz * 10)}`];
        this.facStats.walls++;
        const G = fw && this.facMode === 'foto' ? WP[fw[0]] : W;
        let wr = cr, wg = cg, wb = cb;
        if (fw && this.facMode === 'farbe') { wr = fw[6]; wg = fw[7]; wb = fw[8]; }
        const o = G.P.length / 3;
        G.P.push(ax, 0, az, bx, 0, bz, bx, by, bz, ax, ay, az);
        { const [nx, nz] = outward(r, 3, ax, az, bx, bz); for (let v = 0; v < 4; v++) G.N.push(nx, 0, nz); }
        G.UV.push(u, 0, u + len, 0, u + len, by, u, ay);
        if (G !== W) {
          // atlas rectangle: u along the wall (a → b), v from the top (y = H) to the ground
          const [, u0, v0, u1, v1, , , , , H] = fw;
          const vy = (y: number) => v1 - (Math.min(y, H) / H) * (v1 - v0);
          G.X.push(u0, vy(0), u1, vy(0), u1, vy(by), u0, vy(ay));
          this.facStats.photoWalls++;
        }
        const wl = Math.min(255, Math.round(len * 4));
        for (let v = 0; v < 4; v++) { G.C.push(wr, wg, wb); G.F.push(type, fy, sd, wl); G.T.push(...tl); }
        G.I.push(o, o + 1, o + 2, o, o + 2, o + 3);
        u += len;
      }
    }
  }

  /** stream sharp orthophotos for the chunks around the camera, release far ones */
  private streamPhotos() {
    const cam = this.camera;
    if (!cam || !this.photo) return;
    const p = cam.position, h = Math.max(0, p.y);
    const near = 520 + h * 1.2, far = near + 450;
    const want: ChunkTex[] = [];
    for (const c of this.chunkTex.values()) {
      const mx = (c.cx + 0.5) * CHUNK, mz = (c.cz + 0.5) * CHUNK;
      const dist = Math.hypot(Math.max(0, Math.abs(p.x - mx) - CHUNK / 2), Math.max(0, Math.abs(p.z - mz) - CHUNK / 2), h * 0.6);
      if (dist < near && !c.tex && !c.loading) want.push(c);
      else if (dist > far && c.tex) { c.mat.map = c.ov; c.tex.dispose(); c.tex = null; }
    }
    // at most 24 sharp photos in memory (phone GPU): drop the farthest first
    const loaded = [...this.chunkTex.values()].filter((c) => c.tex);
    if (loaded.length > 24) {
      loaded.sort((a, b) => Math.hypot((b.cx + 0.5) * CHUNK - p.x, (b.cz + 0.5) * CHUNK - p.z) - Math.hypot((a.cx + 0.5) * CHUNK - p.x, (a.cz + 0.5) * CHUNK - p.z));
      for (const c of loaded.slice(0, loaded.length - 24)) { c.mat.map = c.ov; c.tex!.dispose(); c.tex = null; }
    }
    want.sort((a, b) => Math.hypot((a.cx + 0.5) * CHUNK - p.x, (a.cz + 0.5) * CHUNK - p.z) - Math.hypot((b.cx + 0.5) * CHUNK - p.x, (b.cz + 0.5) * CHUNK - p.z));
    for (const c of want) {
      if (this.loads >= 3 || Math.min(loaded.length, 24) + this.loads >= 27) break;
      this.loads++; c.loading = true;
      new THREE.TextureLoader().loadAsync(`${this.base}ortho/c${c.cx}_${c.cz}.jpg`).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        c.tex = t; c.mat.map = t;
      }).catch(() => { /* keep the overview */ }).finally(() => { this.loads--; c.loading = false; });
    }
  }
  /** orthophoto chunks currently shown sharp (tests) */
  get photoStatus() { let sharp = 0; for (const c of this.chunkTex.values()) if (c.tex) sharp++; return { chunks: this.chunkTex.size, sharp, lod2: this.lbs.length }; }

  // ------------------------------------------------------------------ trees
  private buildTrees(d: Data) {
    const pts: [number, number, number][] = d.t.map(([x, y, h]) => [x / 10, -y / 10, h || 0]);
    // without trees read from the orthophotos: fill parks / cemeteries / woods
    if (!d.tp) {
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (const p of this.parks) {
        const r = p.r;
        let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity;
        for (let k = 0; k < r.length; k += 2) { a = Math.min(a, r[k]); b = Math.min(b, r[k + 1]); c = Math.max(c, r[k]); e = Math.max(e, r[k + 1]); }
        const areaM = Math.abs(signedArea(r));
        const n = Math.min(400, Math.floor(areaM / (p.cls === 6 ? 45 : 140)));
        for (let i = 0; i < n * 2 && pts.length < 26000; i++) {
          const x = a + rnd() * (c - a), z = b + rnd() * (e - b);
          if (inRing(x, z, r) && this.groundAt(x, z, 999) === 0) pts.push([x, z, 0]);
        }
      }
    }
    // one instanced batch per 400 m chunk: culled by the frustum and hidden in the distance
    const byChunk = new Map<string, [number, number, number][]>();
    for (const p of pts) { const k = `${Math.floor(p[0] / CHUNK)}_${Math.floor(p[1] / CHUNK)}`; let l = byChunk.get(k); if (!l) byChunk.set(k, (l = [])); l.push(p); }
    const crown = new THREE.IcosahedronGeometry(1, 0);
    const trunk = new THREE.CylinderGeometry(0.18, 0.25, 1, 5).translate(0, 0.5, 0);
    const cm = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }));
    const tm = patchMaterial(new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 1 }));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), c = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);
    for (const [k, list] of byChunk) {
      const ci = new THREE.InstancedMesh(crown, cm, list.length), ti = new THREE.InstancedMesh(trunk, tm, list.length);
      list.forEach(([x, z, h0], i) => {
        const r = hash01(x * 0.13 + z * 0.71);
        const h = h0 > 2 ? h0 : 8 + r * 9;
        const w = h * (0.36 + 0.14 * r);
        q.setFromAxisAngle(Y, r * 6);
        ci.setMatrixAt(i, m.compose(pv.set(x, h - w * 0.85, z), q, sc.set(w, w * 0.85, w)));
        ti.setMatrixAt(i, m.compose(pv.set(x, 0, z), q, sc.set(1, Math.max(1, h - w * 1.3), 1)));
        ci.setColorAt(i, c.setHSL(0.2 + r * 0.08, 0.26 + r * 0.14, 0.13 + r * 0.08));
      });
      ci.computeBoundingSphere(); ti.computeBoundingSphere();
      ci.castShadow = true;
      const [cx, cz] = k.split('_').map(Number);
      this.treeChunks.push({ cx, cz, meshes: [ci, ti] });
      this.group.add(ci, ti);
    }
    this.treeCount = pts.length;
  }
  private treeChunks: { cx: number; cz: number; meshes: THREE.Object3D[] }[] = [];
  treeCount = 0;
  /** trees beyond ~1.6 km are hidden (fog covers them anyway) */
  private cullTrees() {
    const p = this.camera?.position;
    if (!p) return;
    const lim = 1600 + Math.max(0, p.y) * 2;
    for (const t of this.treeChunks) {
      const vis = Math.hypot((t.cx + 0.5) * CHUNK - p.x, (t.cz + 0.5) * CHUNK - p.z) < lim;
      if (t.meshes[0].visible !== vis) for (const o of t.meshes) o.visible = vis;
    }
  }

  // ------------------------------------------------------------------ TilesWorld-compatible queries
  update() { this.streamPhotos(); this.cullTrees(); this.tuneNear(); }
  /** depth precision: push the near plane out a bit when flying high (less z-fighting in the distance) */
  private tuneNear() {
    const c = this.camera as THREE.PerspectiveCamera | undefined;
    if (!c?.isPerspectiveCamera) return;
    const want = THREE.MathUtils.clamp(c.position.y / 90, 1, 3);
    if (Math.abs(want - c.near) / c.near > 0.12) { c.near = want; c.updateProjectionMatrix(); }
  }
  setScouts() { /* no streaming */ }
  setErrorTarget(_e: number) { /* fixed geometry */ }
  setTint(_c: THREE.Color) { /* own materials follow the lighting */ }
  attributions() { return this.attribution; }
  layerStatus() { return [{ label: 'Kataster', ready: this.ready, error: this.error, fallback: false }]; }
  memoryUse() { return 0; }
  loadStats() { return { loaded: this.blds.length, bytes: 0, busy: 0 }; }
  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); }); }

  toLocal(lat: number, lon: number, out = new THREE.Vector3()) {
    const [e, n] = utm32(lat, lon);
    return out.set(e - this.origin[0], 0, -(n - this.origin[1]));
  }

  private near(x: number, z: number, r: number, fn: (b: Bld) => void) {
    const seen = new Set<number>();
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
      for (const i of this.grid.get(gx * 100003 + gz) ?? []) if (!seen.has(i)) { seen.add(i); fn(this.blds[i]); }
    }
  }

  /** roof height (or 0 = street level) under a point */
  groundAt(x: number, z: number, _maxY: number): number | null {
    let top = 0;
    this.near(x, z, 0, (b) => { if (b.h > top && x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && b.rings.some((r) => inRing(x, z, r))) top = Math.max(top, topAt(b, x, z)); });
    return this.ready ? top : null;
  }
  surfaceAt(x: number, z: number, maxY: number) { return this.groundAt(x, z, maxY) ?? 0; }

  /** push a sphere out of buildings / the ground */
  collideSphere(x: number, y: number, z: number, r: number): [number, number, number, boolean] {
    let hit = false;
    this.near(x, z, r, (b) => {
      if (y - r > b.h || y + r < b.min || x < b.bb[0] - r || x > b.bb[2] + r || z < b.bb[1] - r || z > b.bb[3] + r) return;
      for (const ring of b.rings) {
        const inside = inRing(x, z, ring);
        const [qx, qz, dist] = closestOnRing(x, z, ring);
        const t = inside ? topAt(b, x, z) : topAt(b, qx, qz);
        if (y - r > t) continue;
        if (inside) {
          // cheaper way out: sideways to the wall or up onto the roof
          const up = t + r - y;
          if (up < dist + r) { y = t + r; } else { const k = (dist + r) / Math.max(dist, 1e-4); x = x + (qx - x) * k; z = z + (qz - z) * k; }
          hit = true;
        } else if (dist < r) {
          const k = r / Math.max(dist, 1e-4); x = qx + (x - qx) * k; z = qz + (z - qz) * k; hit = true;
        }
      }
    });
    if (y < r) { y = r; hit = true; }
    return [x, y, z, hit];
  }
  wallCollide(x: number, _gy: number, z: number, r: number): [number, number, boolean] { const c = this.collideSphere(x, 1.5, z, r); return [c[0], c[2], c[3]]; }
  roadAt(_x: number, _z: number, _y: number): number | null { return 0; }

  /** first point of a segment that enters a building (stepped) */
  sweep(ax: number, ay: number, az: number, bx: number, by: number, bz: number): THREE.Intersection | null {
    const L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(1, Math.ceil(L / 2));
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
      if (y < 0.3) return { point: new THREE.Vector3(x, 0.3, z), distance: L * t } as THREE.Intersection;
      let hit = false;
      this.near(x, z, 0, (b) => { if (!hit && y < b.h && y > b.min && x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && b.rings.some((r) => inRing(x, z, r)) && y < topAt(b, x, z)) hit = true; });
      if (hit) return { point: new THREE.Vector3(x, y, z), distance: L * t } as THREE.Intersection;
    }
    return null;
  }

  /** named buildings (landmarks) for labels / tests */
  landmarks() {
    if (!this.lbs.length) return this.blds.filter((b) => b.name && b.h > 60).map((b) => ({ name: b.name!, h: b.h, x: (b.bb[0] + b.bb[2]) / 2, z: (b.bb[1] + b.bb[3]) / 2 }));
    // named footprints (ALKIS / OSM names) → tallest LoD2 part within 45 m (towers are split into several parts)
    const d = this.data!, out = new Map<string, { name: string; h: number; x: number; z: number }>();
    for (const b of d.b) {
      if (b[3] < 0 || b[0] < 450) continue;
      const nm = d.names[b[3]], r = dec(b[5][0][0]);
      let x = 0, z = 0; for (let k = 0; k < r.length; k += 2) { x += r[k]; z += r[k + 1]; } x /= r.length / 2; z /= r.length / 2;
      let h = 0, bx = x, bz = z;
      for (const lb of this.lbs) if ((lb.cx - x) ** 2 + (lb.cz - z) ** 2 < 45 * 45 && lb.h > h) { h = lb.h; bx = lb.cx; bz = lb.cz; }
      if (h > 60 && (out.get(nm)?.h ?? 0) < h) out.set(nm, { name: nm, h, x: bx, z: bz });
    }
    return [...out.values()];
  }
  get buildingCount() { return this.lbs.length || this.blds.length; }
}

// ------------------------------------------------------------------ helpers
function inRing(x: number, z: number, r: Float32Array) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function closestOnRing(x: number, z: number, r: Float32Array): [number, number, number] {
  let bx = r[0], bz = r[1], bd = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j], az = r[j + 1], cx = r[i], cz = r[i + 1];
    const dx = cx - ax, dz = cz - az, L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; bx = px; bz = pz; }
  }
  return [bx, bz, bd];
}
function signedArea(r: Float32Array) { let s = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]); return s / 2; }
interface Geo { P: number[]; N: number[]; UV: number[]; C: number[]; F: number[]; I: number[]; X: number[]; T: number[] }
const newGeo = (): Geo => ({ P: [], N: [], UV: [], C: [], F: [], I: [], X: [], T: [] });
/** outward horizontal normal of edge a→b of a ring (x/z pairs, stride st) */
function outward(r: Float32Array, st: number, ax: number, az: number, bx: number, bz: number): [number, number] {
  const L = Math.hypot(bx - ax, bz - az) || 1;
  let nx = (bz - az) / L, nz = -(bx - ax) / L;
  const mx = (ax + bx) / 2 + nx * 0.05, mz = (az + bz) / 2 + nz * 0.05;
  let c = false;
  for (let i = 0, j = r.length - st; i < r.length; j = i, i += st) { const xi = r[i], zi = r[i + st - 1], xj = r[j], zj = r[j + st - 1]; if (zi > mz !== zj > mz && mx < ((xj - xi) * (mz - zi)) / (zj - zi) + xi) c = !c; }
  if (c) { nx = -nx; nz = -nz; }
  return [nx, nz];
}
/** upward unit normal of a 3D polygon (x, y up, z) */
function upNormal(r: Float32Array): [number, number, number] {
  let nx = 0, ny = 0, nz = 0; const n = r.length / 3;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; nx += (r[i * 3 + 1] - r[j * 3 + 1]) * (r[i * 3 + 2] + r[j * 3 + 2]); ny += (r[i * 3 + 2] - r[j * 3 + 2]) * (r[i * 3] + r[j * 3]); nz += (r[i * 3] - r[j * 3]) * (r[i * 3 + 1] + r[j * 3 + 1]); }
  const L = Math.hypot(nx, ny, nz) || 1, sg = ny < 0 ? -1 : 1;
  return [(nx / L) * sg, (ny / L) * sg, (nz / L) * sg];
}
function tri(pts: THREE.Vector2[]) { try { const t = THREE.ShapeUtils.triangulateShape(pts.slice(), []); return t.length ? t : null; } catch { return null; } }
async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const u = new Uint8Array(buf);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return buf; // served already decompressed
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/** ground + roofs: orthophoto (per chunk); per-vertex 'photo' 0 → plain roof colour */
function photoMaterial(map: THREE.Texture) {
  const m = patchMaterial(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true, side: THREE.DoubleSide }));
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.vertexShader = 'attribute float photo; varying float vPhoto;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPhoto = photo;');
    sh.fragmentShader = 'varying float vPhoto;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  diffuseColor *= mix( vec4( 1.0 ), vec4( min( sampledDiffuseColor.rgb * 1.18, vec3( 1.0 ) ), 1.0 ), vPhoto );
#endif`);
  };
  m.customProgramCacheKey = () => 'k2-photo-1';
  return m;
}
/** plane of a roof polygon (x, y up, z) as y = a·x + b·z + c; undefined for (near) vertical faces */
function roofPlane(r: Float32Array): [number, number, number] | undefined {
  let nx = 0, ny = 0, nz = 0;
  const n = r.length / 3;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = r[i * 3], y1 = r[i * 3 + 1], z1 = r[i * 3 + 2], x2 = r[j * 3], y2 = r[j * 3 + 1], z2 = r[j * 3 + 2];
    nx += (y1 - y2) * (z1 + z2); ny += (z1 - z2) * (x1 + x2); nz += (x1 - x2) * (y1 + y2);
  }
  if (Math.abs(ny) < 1e-6 * (Math.abs(nx) + Math.abs(nz) + 1e-9) || Math.abs(ny) < 1e-3) return undefined;
  const a = -nx / ny, b = -nz / ny, c = r[1] - a * r[0] - b * r[2];
  if (Math.abs(a) < 1e-4 && Math.abs(b) < 1e-4) return undefined; // flat: h is exact
  return [a, b, c];
}
/** top of a collision prism at x/z */
function topAt(b: { h: number; plane?: [number, number, number] }, x: number, z: number) {
  return b.plane ? Math.min(b.h, Math.max(0, b.plane[0] * x + b.plane[1] * z + b.plane[2])) : b.h;
}
function toV2(r: Float32Array) { const o: THREE.Vector2[] = []; for (let k = 0; k < r.length; k += 2) o.push(new THREE.Vector2(r[k], r[k + 1])); return o; }
function hash01(v: number) { const s = Math.sin(v * 12.9898) * 43758.5453; return s - Math.floor(s); }

/** facade shader: storeys and window patterns from world-space wall coordinates */
function facadeMaterial(photo?: { map: THREE.Texture; mask: THREE.Texture }, tiles?: THREE.DataArrayTexture | null) {
  const m = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uKatNight = katUniforms.uKatNight;
    if (tiles) {
      sh.uniforms.uTiles = { value: tiles };
      sh.vertexShader = 'attribute vec4 tl; varying vec4 vTl;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTl = tl;');
    }
    if (photo) {
      sh.uniforms.uFac = { value: photo.map }; sh.uniforms.uFacMask = { value: photo.mask };
      sh.vertexShader = 'attribute vec2 fuv; varying vec2 vFuv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFuv = fuv;');
    }
    sh.vertexShader = 'attribute vec2 wuv; attribute vec4 fac; varying vec2 vWuv; varying vec4 vFac;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWuv = wuv; vFac = fac;');
    sh.fragmentShader = (tiles ? '#define KAT_TILES\nuniform highp sampler2DArray uTiles; varying vec4 vTl;\n' : '') + (photo ? '#define KAT_PHOTO\nuniform sampler2D uFac; uniform sampler2D uFacMask; varying vec2 vFuv;\n' : '') + 'uniform float uKatNight; varying vec2 vWuv; varying vec4 vFac; float kh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat katGlass = 0.0; float katLit = 0.0;\n' +
      sh.fragmentShader
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  {
    float type = vFac.x, fh = vFac.y / 10.0, seed = vFac.z / 255.0;
    float floorI = floor(vWuv.y / fh), fy = fract(vWuv.y / fh);
    vec3 base = diffuseColor.rgb, col = base, avg = base;
    float glassF = 0.0, litF = 0.0, avgGlass = 0.0, sp = 3.0;
    // per storey row: is this height inside the window band, how much of the width is window, window colour
    float rowWin = 0.0, rowFrac = 0.0; vec3 winC = vec3(0.1, 0.12, 0.14);
    vec3 dark = vec3(0.09, 0.11, 0.13);
    if (type < 0.5) {
      // punched windows, ground floor with larger shop windows
      sp = 3.1 + seed * 0.6;
      float fx = fract(vWuv.x / sp);
      float gf = step(floorI, 0.5);
      float wx = gf > 0.5 ? step(0.08, fx) * step(fx, 0.92) : step(0.3, fx) * step(fx, 0.7);
      float wy = gf > 0.5 ? step(0.12, fy) * step(fy, 0.8) : step(0.28, fy) * step(fy, 0.82);
      float win = wx * wy;
      float sill = step(0.24, fy) * step(fy, 0.28) * step(0.27, fx) * step(fx, 0.73) * (1.0 - gf);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      litF = win * step(0.55, kh(cell + seed)); glassF = win;
      col = mix(base, dark + 0.06 * kh(cell), win);
      col = mix(col, base * 1.12, sill);
      avg = mix(base, dark, 0.22); avgGlass = 0.22;
      rowWin = step(0.28, fy) * step(fy, 0.82); rowFrac = 0.4; winC = dark;
    } else if (type < 1.5) {
      // curtain wall: glass with mullions and spandrels
      sp = 1.6;
      float fx = fract(vWuv.x / sp);
      float mull = 1.0 - step(0.06, fx) * step(fx, 0.94);
      float span = 1.0 - step(0.16, fy);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      vec3 glass = mix(vec3(0.16, 0.24, 0.32), base * 0.62, 0.45) + 0.05 * kh(vec2(cell.y, seed));
      col = mix(glass, base * 0.88, max(mull, span) * 0.85);
      glassF = 1.0 - max(mull, span); litF = glassF * step(0.6, kh(cell + seed * 3.0));
      avg = mix(mix(vec3(0.16, 0.24, 0.32), base * 0.62, 0.45), base * 0.88, 0.25); avgGlass = 0.74;
      rowWin = step(0.16, fy); rowFrac = 0.88; winC = mix(vec3(0.16, 0.24, 0.32), base * 0.62, 0.45); avg = mix(avg, base * 0.88, 0.0);
      base = base * 0.88;
    } else if (type < 2.5) {
      // sandstone with tall windows
      sp = 4.2;
      float fx = fract(vWuv.x / sp);
      float win = step(0.36, fx) * step(fx, 0.64) * step(0.18, fy) * step(fy, 0.86);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      col = mix(base, vec3(0.13, 0.13, 0.15), win);
      col *= 0.94 + 0.06 * step(0.08, fract(vWuv.y / 0.55)) * step(0.04, fract(vWuv.x / 1.1 + floor(vWuv.y / 0.55) * 0.5));
      glassF = win; litF = win * step(0.7, kh(cell + seed));
      avg = mix(base * 0.97, vec3(0.13), 0.19); avgGlass = 0.19;
      rowWin = step(0.18, fy) * step(fy, 0.86); rowFrac = 0.28; winC = vec3(0.13);
    } else if (type < 3.5) {
      // plain (garages, sheds)
      sp = 6.0;
    } else if (type < 4.5) {
      // ribbon windows: continuous dark glass bands between light spandrel bands (Silberturm, Eurotower, Omniturm …)
      sp = 1.5;
      float fx = fract(vWuv.x / sp);
      float band = step(0.3, fy) * step(fy, 0.93);
      float mull = 1.0 - step(0.04, fx) * step(fx, 0.96);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      vec3 glass = vec3(0.12, 0.16, 0.2) + 0.08 * base + 0.04 * kh(vec2(cell.y, seed));
      col = mix(base, mix(glass, base * 0.8, mull * 0.8), band);
      glassF = band * (1.0 - mull); litF = glassF * step(0.62, kh(cell + seed));
      avg = mix(base, vec3(0.12, 0.16, 0.2) + 0.08 * base, 0.6); avgGlass = 0.6;
      rowWin = band; rowFrac = 0.92; winC = vec3(0.12, 0.16, 0.2) + 0.08 * base;
    } else {
      // natural stone grid with narrow vertical windows (Messeturm, Tower 185, Westend Tower …)
      sp = 1.7;
      float fx = fract(vWuv.x / sp);
      float win = step(0.3, fx) * step(fx, 0.7) * step(0.12, fy) * step(fy, 0.88);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      col = mix(base, vec3(0.1, 0.12, 0.15) + 0.05 * kh(cell), win);
      col *= 0.96 + 0.04 * step(0.5, fract(vWuv.x / (sp * 2.0)));
      glassF = win; litF = win * step(0.6, kh(cell + seed));
      avg = mix(base, vec3(0.1, 0.12, 0.15), 0.3); avgGlass = 0.3;
      rowWin = step(0.12, fy) * step(fy, 0.88); rowFrac = 0.4; winC = vec3(0.1, 0.12, 0.15);
    }
    // anti-aliasing: when a window module shrinks below a few pixels the pattern turns into its average colour,
    // so distant facades do not shimmer while flying
    // two steps: first the columns blur into storey bands, then the storeys into one tone
    vec2 dw = fwidth(vWuv);
    float aaX = smoothstep(0.18, 0.45, dw.x / sp), aaY = smoothstep(0.16, 0.42, dw.y / fh);
    vec3 rowC = mix(base, winC, rowWin * rowFrac);
    diffuseColor.rgb = mix(mix(col, rowC, aaX), avg, aaY);
    katGlass = mix(mix(glassF, rowWin * rowFrac, aaX), avgGlass, aaY);
    katLit = mix(litF, avgGlass * 0.4, max(aaX, aaY));
#ifdef KAT_TILES
    if (vTl.x < 254.5) {
      // AI facade tile: 3 axes × 2 storeys, repeated along the wall; ground floor from its own tile (shops, doors)
      float tw = vTl.z / 10.0, shh = vTl.w / 10.0;
      float gH = vTl.y < 254.5 ? max(3.6, shh * 1.15) : 0.0;
      bool gf = vWuv.y < gH;
      vec2 st = gf ? vec2(vWuv.x / tw, vWuv.y / gH) : vec2(vWuv.x / tw, (vWuv.y - gH) / (2.0 * shh));
      vec3 tc = texture(uTiles, vec3(st.x, -st.y, gf ? vTl.y : vTl.x)).rgb;
      float lum = dot(tc, vec3(0.299, 0.587, 0.114));
      float win = smoothstep(0.09, 0.03, lum);
      vec2 cell = vec2(floor(st.x * 3.0), floor(st.y * 2.0) + (gf ? 50.0 : 0.0));
      diffuseColor.rgb = tc;
      katGlass = win * 0.8;
      katLit = win * step(0.58, kh(cell + seed * 5.0));
    }
#endif
    diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 2.2, vWuv.y));
#ifdef KAT_PHOTO
    // the rectified street photo where it shows the wall, the drawn facade in the gaps
    vec3 ph = texture2D(uFac, vFuv).rgb;
    float mk = smoothstep(0.25, 0.85, texture2D(uFacMask, vFuv).r);
    diffuseColor.rgb = mix(diffuseColor.rgb, ph, mk);
    katGlass *= 1.0 - mk; katLit *= 1.0 - mk;
#endif
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.12, katGlass);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 0.55, katGlass);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.78, 0.48) * katLit * uKatNight * 1.6;');
  };
  m.customProgramCacheKey = () => (photo ? 'k2-facade-photo-1' : tiles ? 'k2-facade-tiles-1' : 'k2-facade-3');
  return m;
}

function waterMaterial() {
  const m = patchMaterial(new THREE.MeshStandardMaterial({ color: '#24505c', roughness: 0.12, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uKatTime = katUniforms.uKatTime;
    sh.vertexShader = 'varying vec3 vKw;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vKw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uKatTime; varying vec3 vKw;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
  {
    vec2 p = vKw.xz; float t = uKatTime;
    vec3 wn = normalize(vec3(sin(p.x * 0.35 + t * 1.3) * 0.07 + sin(p.x * 1.1 + p.y * 0.7 + t * 2.1) * 0.04, 1.0, sin(p.y * 0.31 - t * 1.1) * 0.07 + sin(p.y * 0.9 - p.x * 0.5 + t * 1.7) * 0.04));
    normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
  }`);
  };
  m.customProgramCacheKey = () => 'k2-water-1';
  return m;
}
