/**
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
  b: [number, number, number, number, number, Ring[][]][]; // h dm, class, levels, name, minH dm, polygons
  p: Ring[][]; // parcels: polygons (outer ring)
  n: [number, Ring[][]][]; // land use
  t: [number, number, number][]; // trees x dm, y dm, height m
  lod2?: { buildings: number; matched: number }; // LoD2 roofs + orthophotos available (stage 2)
}
/** LoD2 surface: local x / y (up) / z triplets */
interface Surf { type: number; p: Float32Array }
interface ChunkTex { cx: number; cz: number; mat: THREE.MeshStandardMaterial; ov: THREE.Texture; tex: THREE.Texture | null; loading: boolean }
interface Bld { h: number; min: number; cls: number; rings: Float32Array[]; bb: [number, number, number, number]; name: string | null }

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
const ROOF = ['#5d5f63', '#6a6c70', '#7a5246', '#8a4e3c', '#505357', '#76787c'].map((c) => new THREE.Color(c));

export const katUniforms = { uKatNight: sharedUniforms.uNight, uKatTime: sharedUniforms.uTime };

export class KatasterWorld {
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
  private lod2 = new Map<number, Surf[]>();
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
        fetch(this.base + 'lod2.bin.gz').then((x) => (x.ok ? x.arrayBuffer() : null)).catch(() => null),
        new THREE.TextureLoader().loadAsync(this.base + 'ortho/overview.jpg').catch(() => null),
      ]);
      if (buf) this.parseLod2(await gunzip(buf));
      if (ov) { ov.colorSpace = THREE.SRGBColorSpace; ov.anisotropy = 8; this.overview = ov; this.photo = true; }
    }
    // buildings → collision index
    let i = 0;
    for (const b of d.b) {
      const rings = b[5].map((pg) => dec(pg[0]));
      if (!rings.length || rings[0].length < 6) continue;
      const bb: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      const r0 = rings[0];
      for (let k = 0; k < r0.length; k += 2) { bb[0] = Math.min(bb[0], r0[k]); bb[1] = Math.min(bb[1], r0[k + 1]); bb[2] = Math.max(bb[2], r0[k]); bb[3] = Math.max(bb[3], r0[k + 1]); }
      const bi = this.blds.length;
      this.blds.push({ h: b[0] / 10, min: b[4] / 10, cls: b[1], rings: b[5].map((pg) => dec(pg[0])), bb, name: b[3] >= 0 ? d.names[b[3]] : null });
      for (let gx = Math.floor(bb[0] / CELL); gx <= Math.floor(bb[2] / CELL); gx++) for (let gz = Math.floor(bb[1] / CELL); gz <= Math.floor(bb[3] / CELL); gz++) {
        const k = gx * 100003 + gz; let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(bi);
      }
      if (++i % 8000 === 0) { onProgress?.(0.1 + 0.1 * (i / d.b.length), 'Gebäude einlesen'); await tick(); }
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

  private parseLod2(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    let o = 0;
    const n = dv.getUint32(o, true); o += 4;
    for (let i = 0; i < n; i++) {
      const ai = dv.getInt32(o, true), ax = dv.getInt32(o + 4, true), ay = dv.getInt32(o + 8, true), ns = dv.getUint16(o + 12, true); o += 14;
      const list: Surf[] = [];
      for (let k = 0; k < ns; k++) {
        const type = dv.getUint8(o), nv = dv.getUint16(o + 1, true); o += 3;
        const p = new Float32Array(nv * 3);
        for (let v = 0; v < nv; v++) { p[v * 3] = (ax + dv.getInt16(o, true)) / 10; p[v * 3 + 1] = dv.getInt16(o + 4, true) / 10; p[v * 3 + 2] = -(ay + dv.getInt16(o + 2, true)) / 10; o += 6; }
        list.push({ type, p });
      }
      if (ai < 0) continue;
      const prev = this.lod2.get(ai);
      if (prev) prev.push(...list); else this.lod2.set(ai, list);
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
    const chunks = new Map<string, { cx: number; cz: number; ids: number[] }>();
    const add = (cx: number, cz: number) => { const k = `${cx}_${cz}`; let c = chunks.get(k); if (!c) chunks.set(k, (c = { cx, cz, ids: [] })); return c; };
    this.blds.forEach((b, i) => add(Math.floor((b.bb[0] + b.bb[2]) / 2 / CHUNK), Math.floor((b.bb[1] + b.bb[3]) / 2 / CHUNK)).ids.push(i));
    if (this.photo) {
      // photo ground covers the whole data area, chunk by chunk
      const [X0, Y0, X1, Y1] = d.bbox, [OX, OY] = this.origin;
      for (let cx = Math.floor((X0 - OX) / CHUNK); cx * CHUNK < X1 - OX; cx++) for (let cz = Math.floor(-(Y1 - OY) / CHUNK); cz * CHUNK < -(Y0 - OY); cz++) add(cx, cz);
    }
    const wallMat = facadeMaterial(), roofMat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
    let done = 0;
    for (const ch of chunks.values()) {
      const W: Geo = newGeo(), R: Geo = newGeo();
      if (this.photo) {
        // ground quad (slightly below roofs of 0-height objects), photo-mapped
        const x0 = ch.cx * CHUNK, z0 = ch.cz * CHUNK;
        const o = R.P.length / 3;
        for (const [x, z] of [[x0, z0], [x0 + CHUNK, z0], [x0 + CHUNK, z0 + CHUNK], [x0, z0 + CHUNK]]) { R.P.push(x, 0, z); R.C.push(255, 255, 255); R.X.push(255); this.pushUv(R, ch.cx, ch.cz, x, z); }
        R.I.push(o, o + 2, o + 1, o, o + 3, o + 2);
      }
      for (const bi of ch.ids) this.emitBuilding(this.blds[bi], bi, W, R, ch.cx, ch.cz);
      if (W.I.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(W.P, 3));
        wg.setAttribute('wuv', new THREE.Float32BufferAttribute(W.UV, 2));
        wg.setAttribute('color', new THREE.Uint8BufferAttribute(W.C, 3, true));
        wg.setAttribute('fac', new THREE.Uint8BufferAttribute(W.F, 4, false));
        wg.setIndex(W.I);
        wg.computeBoundingSphere();
        const walls = new THREE.Mesh(wg, wallMat);
        walls.castShadow = walls.receiveShadow = true;
        this.group.add(walls);
      }
      if (R.I.length) {
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.Float32BufferAttribute(R.P, 3));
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
  }

  private pushUv(R: Geo, cx: number, cz: number, x: number, z: number) {
    R.UV.push((x - (cx * CHUNK - MARGIN)) / SPAN, ((cz + 1) * CHUNK + MARGIN - z) / SPAN);
  }

  private emitBuilding(b: Bld, bi: number, W: Geo, R: Geo, cx: number, cz: number) {
    const seed = hash01(bi * 0.61803);
    const pal = PAL[b.cls] ?? PAL[1];
    const col = new THREE.Color(pal[Math.floor(seed * pal.length) % pal.length]);
    // tall office / tower blocks get a glass facade, otherwise class style
    const type = b.cls === 5 ? 3 : b.cls === 4 ? 2 : b.cls === 2 && b.h > 22 ? 1 : b.h > 45 ? 1 : b.cls === 3 ? 2 : 0;
    const floorH = type === 1 ? 3.7 : type === 2 ? 4.6 : 3.2;
    const cr = Math.round(col.r * 255), cg = Math.round(col.g * 255), cb = Math.round(col.b * 255);
    const fy = Math.round(floorH * 10), sd = Math.floor(seed * 255);
    // roofs: photo (orthophoto) except on towers, where the photo is displaced by the lean of the building
    const roofPhoto = this.photo && b.h < 40;
    const rc = roofPhoto ? new THREE.Color(1, 1, 1) : b.cls === 1 && b.h < 20 ? ROOF[2 + Math.floor(seed * 4) % 4] : ROOF[Math.floor(seed * 2) % 2];
    const rr = Math.round(rc.r * 255), rg = Math.round(rc.g * 255), rb = Math.round(rc.b * 255), rx = roofPhoto ? 255 : 0;
    const pushRoofV = (x: number, y: number, z: number) => { R.P.push(x, y, z); R.C.push(rr, rg, rb); if (this.photo) { R.X.push(rx); this.pushUv(R, cx, cz, x, z); } };

    const lod = this.lod2.get(bi);
    if (lod && !isFlat(lod)) {
      for (const s of lod) {
        const p = s.p, n = p.length / 3;
        if (s.type === 0) {
          // wall: 2D frame (along the wall, up)
          let dx = 0, dz = 0, best = 0;
          for (let k = 1; k < n; k++) { const ex = p[k * 3] - p[0], ez = p[k * 3 + 2] - p[2], L = ex * ex + ez * ez; if (L > best) { best = L; dx = ex; dz = ez; } }
          const L = Math.sqrt(best); if (L < 0.05) continue; dx /= L; dz /= L;
          const pts: THREE.Vector2[] = [];
          for (let k = 0; k < n; k++) pts.push(new THREE.Vector2((p[k * 3] - p[0]) * dx + (p[k * 3 + 2] - p[2]) * dz, p[k * 3 + 1]));
          const tris = tri(pts); if (!tris) continue;
          const o = W.P.length / 3;
          const wl = Math.min(255, Math.round(L * 4));
          for (let k = 0; k < n; k++) { W.P.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]); W.UV.push(pts[k].x + seed * 7, pts[k].y); W.C.push(cr, cg, cb); W.F.push(type, fy, sd, wl); }
          for (const t of tris) W.I.push(o + t[0], o + t[1], o + t[2]);
        } else {
          const pts: THREE.Vector2[] = [];
          for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(p[k * 3], p[k * 3 + 2]));
          const tris = tri(pts); if (!tris) continue;
          const o = R.P.length / 3;
          for (let k = 0; k < n; k++) pushRoofV(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
          for (const t of tris) R.I.push(o + t[0], o + t[2], o + t[1]);
        }
      }
      return;
    }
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
        W.UV.push(u, y0, u + len, y0, u + len, y1, u, y1);
        for (let q = 0; q < 4; q++) { W.C.push(cr, cg, cb); W.F.push(type, fy, sd, Math.min(255, Math.round(len * 4))); }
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
  get photoStatus() { let sharp = 0; for (const c of this.chunkTex.values()) if (c.tex) sharp++; return { chunks: this.chunkTex.size, sharp, lod2: this.lod2.size }; }

  // ------------------------------------------------------------------ trees
  private buildTrees(d: Data) {
    const pts: [number, number, number][] = d.t.map(([x, y, h]) => [x / 10, -y / 10, h || 0]);
    // fill parks / cemeteries / woods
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
    const crown = new THREE.IcosahedronGeometry(1, 1);
    const trunk = new THREE.CylinderGeometry(0.18, 0.25, 1, 6).translate(0, 0.5, 0);
    const cm = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }));
    const tm = patchMaterial(new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 1 }));
    const ci = new THREE.InstancedMesh(crown, cm, pts.length), ti = new THREE.InstancedMesh(trunk, tm, pts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), c = new THREE.Color();
    pts.forEach(([x, z, h0], i) => {
      const r = hash01(x * 0.13 + z * 0.71);
      const h = h0 > 2 ? h0 : 8 + r * 9;
      const w = h * (0.32 + 0.12 * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * 6);
      ci.setMatrixAt(i, m.compose(pv.set(x, h - w * 0.8, z), q, sc.set(w, w * 0.9, w)));
      ti.setMatrixAt(i, m.compose(pv.set(x, 0, z), q, sc.set(1, h - w * 1.2, 1)));
      ci.setColorAt(i, c.setHSL(0.24 + r * 0.08, 0.38 + r * 0.15, 0.22 + r * 0.1));
    });
    ci.castShadow = true;
    this.group.add(ci, ti);
  }

  // ------------------------------------------------------------------ TilesWorld-compatible queries
  update() { this.streamPhotos(); }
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
    this.near(x, z, 0, (b) => { if (b.h > top && x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && b.rings.some((r) => inRing(x, z, r))) top = b.h; });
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
        if (inside) {
          // cheaper way out: sideways to the wall or up onto the roof
          const up = b.h + r - y;
          if (up < dist + r) { y = b.h + r; } else { const k = (dist + r) / Math.max(dist, 1e-4); x = x + (qx - x) * k; z = z + (qz - z) * k; }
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
      this.near(x, z, 0, (b) => { if (!hit && y < b.h && y > b.min && x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && b.rings.some((r) => inRing(x, z, r))) hit = true; });
      if (hit) return { point: new THREE.Vector3(x, y, z), distance: L * t } as THREE.Intersection;
    }
    return null;
  }

  /** named buildings (landmarks) for labels / tests */
  landmarks() { return this.blds.filter((b) => b.name && b.h > 60).map((b) => ({ name: b.name!, h: b.h, x: (b.bb[0] + b.bb[2]) / 2, z: (b.bb[1] + b.bb[3]) / 2 })); }
  get buildingCount() { return this.blds.length; }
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
interface Geo { P: number[]; UV: number[]; C: number[]; F: number[]; I: number[]; X: number[] }
const newGeo = (): Geo => ({ P: [], UV: [], C: [], F: [], I: [], X: [] });
function tri(pts: THREE.Vector2[]) { try { const t = THREE.ShapeUtils.triangulateShape(pts.slice(), []); return t.length ? t : null; } catch { return null; } }
function isFlat(list: Surf[]) {
  for (const s of list) if (s.type === 1) { let a = Infinity, b = -Infinity; for (let i = 1; i < s.p.length; i += 3) { a = Math.min(a, s.p[i]); b = Math.max(b, s.p[i]); } if (b - a > 0.4) return false; }
  return true;
}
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
  m.customProgramCacheKey = () => 'kataster-photo-1';
  return m;
}
function toV2(r: Float32Array) { const o: THREE.Vector2[] = []; for (let k = 0; k < r.length; k += 2) o.push(new THREE.Vector2(r[k], r[k + 1])); return o; }
function hash01(v: number) { const s = Math.sin(v * 12.9898) * 43758.5453; return s - Math.floor(s); }

/** facade shader: storeys and window patterns from world-space wall coordinates */
function facadeMaterial() {
  const m = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uKatNight = katUniforms.uKatNight;
    sh.vertexShader = 'attribute vec2 wuv; attribute vec4 fac; varying vec2 vWuv; varying vec4 vFac;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWuv = wuv; vFac = fac;');
    sh.fragmentShader = 'uniform float uKatNight; varying vec2 vWuv; varying vec4 vFac; float kh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat katGlass = 0.0; float katLit = 0.0;\n' +
      sh.fragmentShader
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  {
    float type = vFac.x, fh = vFac.y / 10.0, seed = vFac.z / 255.0;
    float floorI = floor(vWuv.y / fh), fy = fract(vWuv.y / fh);
    vec3 base = diffuseColor.rgb;
    // contact shade at the foot of the wall, slight darkening of the top edge (parapet)
    float foot = smoothstep(0.0, 2.2, vWuv.y);
    if (type < 0.5) {
      // punched windows, ground floor with larger shop windows
      float sp = 3.1 + seed * 0.6;
      float fx = fract(vWuv.x / sp);
      float gf = step(floorI, 0.5);
      float wx = gf > 0.5 ? step(0.08, fx) * step(fx, 0.92) : step(0.3, fx) * step(fx, 0.7);
      float wy = gf > 0.5 ? step(0.12, fy) * step(fy, 0.8) : step(0.28, fy) * step(fy, 0.82);
      float win = wx * wy;
      float sill = step(0.24, fy) * step(fy, 0.28) * step(0.27, fx) * step(fx, 0.73) * (1.0 - gf);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      katLit = win * step(0.55, kh(cell + seed));
      katGlass = win;
      diffuseColor.rgb = mix(base, vec3(0.1, 0.12, 0.14) + 0.06 * kh(cell), win);
      diffuseColor.rgb = mix(diffuseColor.rgb, base * 1.12, sill);
    } else if (type < 1.5) {
      // curtain wall: glass with mullions and spandrels
      float fx = fract(vWuv.x / 1.6);
      float mull = 1.0 - step(0.06, fx) * step(fx, 0.94);
      float span = 1.0 - step(0.16, fy);
      vec2 cell = vec2(floor(vWuv.x / 1.6), floorI);
      vec3 glass = mix(vec3(0.16, 0.24, 0.32), base * 0.55, 0.35) + 0.05 * kh(vec2(cell.y, seed));
      diffuseColor.rgb = mix(glass, base * 0.85, max(mull, span) * 0.85);
      katGlass = 1.0 - max(mull, span);
      katLit = katGlass * step(0.6, kh(cell + seed * 3.0));
    } else if (type < 2.5) {
      // sandstone with tall windows
      float sp = 4.2;
      float fx = fract(vWuv.x / sp);
      float win = step(0.36, fx) * step(fx, 0.64) * step(0.18, fy) * step(fy, 0.86);
      vec2 cell = vec2(floor(vWuv.x / sp), floorI);
      diffuseColor.rgb = mix(base, vec3(0.13, 0.13, 0.15), win);
      // ashlar joints
      diffuseColor.rgb *= 0.94 + 0.06 * step(0.08, fract(vWuv.y / 0.55)) * step(0.04, fract(vWuv.x / 1.1 + floor(vWuv.y / 0.55) * 0.5));
      katGlass = win; katLit = win * step(0.7, kh(cell + seed));
    }
    diffuseColor.rgb *= mix(0.72, 1.0, foot);
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.12, katGlass);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 0.55, katGlass);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.78, 0.48) * katLit * uKatNight * 1.6;');
  };
  m.customProgramCacheKey = () => 'kataster-facade-1';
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
  m.customProgramCacheKey = () => 'kataster-water-1';
  return m;
}
