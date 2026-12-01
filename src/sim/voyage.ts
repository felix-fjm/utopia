/**
 * Ship voyage between two tour cities: Gerstner-wave ocean (shader + matching JS heave for the
 * ship's pitch and roll), container ship / cruise ship / ferry, compressed day–night cycle, sea
 * state per leg (storm with rain and lightning), the departure city sinking behind the horizon and
 * the destination rising ahead, funnel smoke, wake, horn.
 */
import * as THREE from 'three';
import type { Leg } from '../city/tour';
import { Interlude, canvasTex, fmtDE } from './interlude';
import { patchMaterial, sharedUniforms } from '../world/shared';

const WAVES: [number, number, number, number][] = [
  // dir x, dir z, wavelength (m), steepness
  [0.25, 1, 140, 0.22], [-0.45, 1, 66, 0.2], [0.8, 0.6, 33, 0.18], [-0.2, -1, 17, 0.14],
];

const oceanVert = /* glsl */ `
uniform float uTime, uTravel, uAmp;
uniform vec4 uW[4];
varying vec3 vPos; varying vec3 vN; varying float vCrest; varying vec2 vRel;
void main(){
  vec3 p = position;
  vec2 q = vec2(p.x, p.z - uTravel);
  vec3 o = vec3(0.0); vec3 tx = vec3(1.0, 0.0, 0.0), tz = vec3(0.0, 0.0, 1.0);
  float crest = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 w = uW[i];
    vec2 d = normalize(w.xy);
    float k = 6.28318 / w.z, c = sqrt(9.8 / k), s = min(w.w * uAmp, 0.3);
    float f = k * (dot(d, q) - c * uTime), a = s / k;
    o += vec3(d.x * a * cos(f), a * sin(f), d.y * a * cos(f));
    tx += vec3(-d.x * d.x * s * sin(f), d.x * s * cos(f), -d.x * d.y * s * sin(f));
    tz += vec3(-d.x * d.y * s * sin(f), d.y * s * cos(f), -d.y * d.y * s * sin(f));
    crest += s * sin(f);
  }
  // waves calm down far away (no aliasing at the horizon)
  float fade = 1.0 - smoothstep(900.0, 3200.0, length(p.xz));
  p += o * fade;
  vN = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(tz, tx)), fade));
  vCrest = crest * fade;
  vRel = position.xz;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const oceanFrag = /* glsl */ `
uniform vec3 uDeep, uHor, uZen, uSunDir, uSunCol, uFog;
uniform float uNight, uFogFar, uTime, uWake, uBeam;
varying vec3 vPos; varying vec3 vN; varying float vCrest; varying vec2 vRel;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 V = normalize(cameraPosition - vPos);
  vec3 N = normalize(vN);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHor, uZen, pow(clamp(R.y, 0.0, 1.0), 0.5));
  vec3 col = mix(uDeep, sky, 0.12 + 0.75 * fres);
  // subsurface tint on wave fronts
  col += vec3(0.0, 0.08, 0.07) * smoothstep(0.0, 0.6, vCrest) * (1.0 - uNight);
  // sun glitter
  float spec = pow(max(dot(R, uSunDir), 0.0), 220.0);
  col += uSunCol * spec * 3.0 * step(0.0, uSunDir.y);
  // foam: crests + wake behind the ship + bow wave
  float n = vn(vPos.xz * 0.08 + uTime * 0.2) * 0.6 + vn(vPos.xz * 0.31) * 0.4;
  float foam = smoothstep(0.55, 0.95, vCrest + n * 0.35);
  float z = vRel.y;
  float wakeW = 6.0 + max(z, 0.0) * 0.085;
  float wake = (1.0 - smoothstep(wakeW * 0.6, wakeW, abs(vRel.x))) * step(-uWake * 0.5, z) * (1.0 - smoothstep(0.0, 900.0, z));
  float vwake = (1.0 - smoothstep(0.0, 6.0, abs(abs(vRel.x) - (wakeW + z * 0.25)))) * step(0.0, z) * (1.0 - smoothstep(0.0, 700.0, z));
  foam = max(foam, (wake * 0.85 + vwake * 0.6) * smoothstep(0.25, 0.75, n));
  col = mix(col, vec3(0.92, 0.95, 0.97) * mix(1.0, 0.25, uNight), foam * 0.85);
  // ship light on the water at night
  col += vec3(1.0, 0.85, 0.6) * uBeam * uNight * exp(-length(vRel) * 0.012) * 0.6;
  float d = length(vPos.xz - cameraPosition.xz);
  col = mix(col, uFog, smoothstep(uFogFar * 0.25, uFogFar, d));
  gl_FragColor = vec4(col, 1.0);
}`;
export const skyVert = /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
export const skyFrag = /* glsl */ `
uniform vec3 uZen, uHor, uSunDir, uSunCol, uFog; uniform float uNight, uCloud, uTime, uFlash;
varying vec3 vDir;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return 0.5 * vn(p) + 0.25 * vn(p * 2.1) + 0.125 * vn(p * 4.3) + 0.0625 * vn(p * 8.7); }
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.5));
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (0.3 * pow(mu, 8.0) + 0.6 * pow(mu, 64.0));
  col += uSunCol * smoothstep(0.9994, 0.9998, mu) * 12.0 * step(-0.05, uSunDir.y);
  // stars
  if (uNight > 0.0 && y > 0.0) { vec2 g = floor(d.xz / (y + 0.2) * 220.0); float s = step(0.996, h(g)); col += vec3(s) * uNight * (0.6 + 0.4 * sin(uTime * 3.0 + h(g + 1.0) * 30.0)); }
  // clouds
  vec2 uv = d.xz / (y + 0.15) * 1.4 + vec2(uTime * 0.01, 0.0);
  float c = smoothstep(1.0 - uCloud, 1.05 - uCloud * 0.6, fbm(uv)) * smoothstep(0.0, 0.2, y);
  vec3 cc = mix(mix(uHor, vec3(1.0), 0.35) * (1.0 - uNight * 0.8), uSunCol, pow(mu, 6.0) * 0.5);
  col = mix(col, cc, c * 0.85);
  col = mix(col, uFog, 1.0 - smoothstep(-0.02, 0.12, y));
  col += vec3(0.8, 0.85, 1.0) * uFlash;
  gl_FragColor = vec4(col, 1.0);
}`;

const C = (h: string) => new THREE.Color(h);
const mixC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, THREE.MathUtils.clamp(t, 0, 1));

/** lighting for a given hour (sun elevation from a simple day curve) */
export function skyAt(hour: number, grey: boolean) {
  const elev = Math.sin(((hour - 6) / 24) * Math.PI * 2) * 62;
  const day = THREE.MathUtils.smoothstep(elev, -4, 14);
  const night = 1 - THREE.MathUtils.smoothstep(elev, -14, -2);
  const twi = Math.max(0, 1 - Math.abs(elev) / 14);
  let zen = mixC(C('#050a1c'), C('#2a68bd'), day); zen = mixC(zen, C('#3a3f78'), twi * 0.6);
  let hor = mixC(C('#141c36'), C('#cfe0f0'), day); hor = mixC(hor, C('#f2a070'), twi * 0.85);
  let deep = mixC(C('#030c18'), C('#0d3756'), day);
  const sun = mixC(C('#ffb06a'), C('#fff4e0'), THREE.MathUtils.smoothstep(elev, 4, 30));
  if (grey) {
    zen = mixC(zen, mixC(C('#101418'), C('#7d8893'), day), 0.85);
    hor = mixC(hor, mixC(C('#161a20'), C('#aab3bb'), day), 0.85);
    deep = mixC(deep, C('#1c2c34'), 0.6 * day);
  }
  const fog = hor.clone();
  return { elev, day, night, zen, hor, deep, sun, fog, sunI: (grey ? 0.9 : 2.6) * day + 0.06, hemi: 0.25 + 0.75 * day };
}

const START_HOUR: Record<string, number> = { golden: 16.5, day: 10, blue: 19, night: 22.5, grey: 11 };

export class Voyage extends Interlude {
  private ocean: THREE.Mesh;
  private sky: THREE.Mesh;
  private ship = new THREE.Group();
  private hull = new THREE.Group();
  private lightsMats: THREE.MeshStandardMaterial[] = [];
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 0.6);
  private ou: Record<string, THREE.IUniform>;
  private su: Record<string, THREE.IUniform>;
  private travel = 0;
  private L: number;
  private funnel = new THREE.Vector3();
  private smoke: THREE.Sprite[] = [];
  private smokeT = 0;
  private rain: THREE.InstancedMesh | null = null;
  private flash = 0;
  private nextFlash = 5;
  private dep = new THREE.Group();
  private arr = new THREE.Group();
  private amp: number;
  private grey: boolean;
  private hour0: number;
  private seaGain: GainNode | null = null;
  private said = { mid: false, land: false };
  private knots: number;

  constructor(renderer: THREE.WebGLRenderer, leg: Leg) {
    super(renderer, leg, `SCHIFFFAHRT · ${leg.shipName ?? ''}`, '⚓︎');
    this.duration = THREE.MathUtils.clamp(26 + Math.sqrt(leg.dist) * 0.35, 30, 52);
    this.amp = 0.45 + leg.sea * 1.5;
    this.grey = leg.sky === 'grey';
    this.hour0 = START_HOUR[leg.sky] ?? 12;
    this.knots = leg.dist / leg.hours;
    // ocean (dense near the ship, coarse towards the horizon)
    const g = new THREE.PlaneGeometry(2, 2, 220, 220).rotateX(-Math.PI / 2);
    const pa = g.attributes.position as THREE.BufferAttribute;
    const warp = (u: number) => Math.sign(u) * (0.05 * Math.abs(u) + 0.95 * Math.pow(Math.abs(u), 2.4)) * 4500;
    for (let i = 0; i < pa.count; i++) pa.setXYZ(i, warp(pa.getX(i)), 0, warp(pa.getZ(i)));
    g.computeBoundingSphere();
    this.ou = { uTime: { value: 0 }, uTravel: { value: 0 }, uAmp: { value: this.amp }, uW: { value: WAVES.map((w) => new THREE.Vector4(...w)) },
      uDeep: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() },
      uFog: { value: new THREE.Color() }, uNight: { value: 0 }, uFogFar: { value: 7000 }, uWake: { value: 0 }, uBeam: { value: 1 } };
    this.ocean = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: oceanVert, fragmentShader: oceanFrag, uniforms: this.ou }));
    this.ocean.frustumCulled = false;
    this.su = { uZen: this.ou.uZen, uHor: this.ou.uHor, uSunDir: this.ou.uSunDir, uSunCol: this.ou.uSunCol, uFog: this.ou.uFog, uNight: this.ou.uNight, uCloud: { value: this.grey ? 0.85 : 0.3 + leg.sea * 0.35 }, uTime: this.ou.uTime, uFlash: { value: 0 } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 32, 16), new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: this.su, side: THREE.BackSide, depthWrite: false }));
    this.sky.renderOrder = -1;
    this.scene.add(this.sky, this.ocean, this.sun, this.sun.target, this.hemi, this.ship, this.dep, this.arr);
    this.ship.add(this.hull);
    this.L = this.buildShip(leg.ship ?? 'container');
    this.buildLand(this.dep, 'city', 1);
    this.buildLand(this.arr, leg.land, 2);
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SMOKE(), color: 0x666666, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; this.scene.add(s); this.smoke.push(s);
    }
    if (leg.sea > 0.65) {
      this.rain = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 3.2, 0.06), new THREE.MeshBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.45, fog: false }), 700);
      const m = new THREE.Matrix4();
      for (let i = 0; i < 700; i++) { m.makeRotationX(0.25).setPosition((Math.random() - 0.5) * 160, Math.random() * 90, (Math.random() - 0.5) * 160); this.rain.setMatrixAt(i, m); }
      this.rain.frustumCulled = false;
      this.scene.add(this.rain);
    }
    const L = this.L;
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    this.shots = [
      { name: 'Verfolger', pos: (t) => at(Math.sin(t * 0.05) * 60 + 90, 55, L * 0.95), look: () => at(0, 14, -L * 0.1) },
      { name: 'Seite', pos: (t) => at(L * 0.75, 9, -L * 0.15 + Math.sin(t * 0.08) * 30), look: () => at(0, 12, -L * 0.1) },
      { name: 'Luftbild', pos: (t) => at(Math.sin(t * 0.06) * L * 1.4, L * 0.95, Math.cos(t * 0.06) * L * 1.4), look: () => at(0, 0, 0) },
      { name: 'Brücke', pos: () => at(0, this.bridgeY + 3, this.bridgeZ - 4), look: () => at(0, this.bridgeY - 6, -L) },
      { name: 'Bug', pos: () => at(-14, 22, -L * 0.62), look: () => at(4, 10, L * 0.2) },
      { name: 'Weit', pos: (t) => at(-L * 2.2, 30, -L * 1.2 + Math.sin(t * 0.03) * 80), look: () => at(0, 10, 0) },
    ];
    this.extraButton('📯 Horn', () => this.horn());
    this.camera.far = 30000; this.camera.updateProjectionMatrix();
    this.applySky(this.hour0);
    this.toast(`<b>Leinen los!</b> ${leg.from} → ${leg.to} · ${fmtDE(leg.dist)} sm über ${leg.water}`, 3800);
  }

  private bridgeY = 30;
  private bridgeZ = 80;

  private buildShip(kind: 'container' | 'cruise' | 'ferry'): number {
    const L = kind === 'container' ? 230 : kind === 'cruise' ? 250 : 170;
    const B = kind === 'container' ? 32 : kind === 'cruise' ? 32 : 26;
    const H = kind === 'container' ? 20 : 15;
    const draft = 9;
    // hull: plan with a pointed bow, extruded upward, sides slanted inwards at the keel
    const sh = new THREE.Shape();
    const hb = B / 2;
    sh.moveTo(-hb, L / 2); sh.lineTo(hb, L / 2);
    sh.lineTo(hb, -L * 0.28); sh.quadraticCurveTo(hb * 0.95, -L * 0.45, 0, -L / 2);
    sh.quadraticCurveTo(-hb * 0.95, -L * 0.45, -hb, -L * 0.28); sh.lineTo(-hb, L / 2);
    const hg = new THREE.ExtrudeGeometry(sh, { depth: H + draft, bevelEnabled: false, curveSegments: 14 }).rotateX(Math.PI / 2).translate(0, H, 0);
    const p = hg.attributes.position as THREE.BufferAttribute;
    const cols: number[] = [];
    const hullCol = kind === 'container' ? C('#1d2f4a') : C('#f4f6f8');
    const stripe = kind === 'cruise' ? C('#1f4fa0') : kind === 'ferry' ? C('#c0262d') : C('#e8eaec');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < -draft + 0.1) p.setX(i, p.getX(i) * 0.72);
      // bow rake: bottom of the bow pulled back
      if (p.getZ(i) < -L * 0.4 && y < 0) p.setZ(i, p.getZ(i) * 0.93);
      const c = y < 0.5 ? C('#8e2a24') : y > H - 2.2 && y < H - 0.8 ? stripe : hullCol;
      cols.push(c.r, c.g, c.b);
    }
    hg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    hg.computeVertexNormals();
    const hm = new THREE.Mesh(hg, patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 })));
    this.hull.add(hm);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(B * 0.98, 0.6, L * 0.8), patchMaterial(new THREE.MeshStandardMaterial({ color: kind === 'container' ? '#6b4a3a' : '#b89870', roughness: 0.9 })));
    deck.position.set(0, H, L * 0.05);
    this.hull.add(deck);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); this.hull.add(m); return m; };
    const white = patchMaterial(new THREE.MeshStandardMaterial({ color: '#eef1f3', roughness: 0.6 }));
    const winTex = canvasTex(256, 64, (g) => {
      g.fillStyle = '#eef1f3'; g.fillRect(0, 0, 256, 64);
      for (let r = 0; r < 2; r++) for (let x = 4; x < 256; x += 12) { g.fillStyle = '#1a2430'; g.fillRect(x, 12 + r * 28, 8, 12); }
    }, [1, 1]);
    const winEm = canvasTex(256, 64, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 256, 64);
      for (let r = 0; r < 2; r++) for (let x = 4; x < 256; x += 12) if (Math.random() < 0.7) { g.fillStyle = '#ffd89a'; g.fillRect(x, 12 + r * 28, 8, 12); }
    }, [1, 1]);
    const winMat = (rx: number, ry: number) => {
      const map = winTex.clone(); map.repeat.set(rx, ry); map.needsUpdate = true;
      const em = winEm.clone(); em.repeat.set(rx, ry); em.needsUpdate = true;
      const m = patchMaterial(new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0, roughness: 0.5 }));
      this.lightsMats.push(m);
      return m;
    };
    if (kind === 'container') {
      // bridge house at the stern, funnel behind it
      const bz = L * 0.36;
      box(B * 0.92, 24, 14, 0, H, bz, winMat(2, 3));
      box(B * 1.02, 2.4, 9, 0, H + 24, bz - 1, white); // bridge wings
      box(5, 13, 6, 0, H + 13, bz + 10, patchMaterial(new THREE.MeshStandardMaterial({ color: '#c0262d' })));
      this.funnel.set(0, H + 27, bz + 10);
      this.bridgeY = H + 27; this.bridgeZ = bz - 4;
      // containers
      const cg = new THREE.BoxGeometry(2.4, 2.55, 12);
      const palette = ['#c0392b', '#2f6db0', '#1f8a5b', '#e7e7e2', '#d9822b', '#7a7f86', '#4ab0c8', '#7b3f9a', '#b5a12b', '#0b3d7a'].map((h) => new THREE.Color(h));
      const bays = Math.floor((L * 0.68) / 13);
      const rows = Math.floor(B / 2.55);
      const count = bays * rows * 7;
      const im = new THREE.InstancedMesh(cg, patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.15 })), count);
      const m = new THREE.Matrix4();
      let n = 0;
      for (let b = 0; b < bays; b++) {
        const z = -L * 0.38 + b * 13 + 6;
        const taper = z < -L * 0.28 ? Math.max(0.3, 1 - (-L * 0.28 - z) / (L * 0.2)) : 1;
        const nr = Math.floor(rows * taper);
        for (let r = 0; r < nr; r++) {
          const tiers = 3 + Math.floor(Math.random() * 4);
          for (let t = 0; t < tiers; t++) {
            if (n >= count) break;
            m.makeTranslation((r - (nr - 1) / 2) * 2.55, H + 1.6 + t * 2.6, z);
            im.setMatrixAt(n, m);
            im.setColorAt(n, palette[(Math.random() * palette.length) | 0]);
            n++;
          }
        }
      }
      im.count = n;
      this.hull.add(im);
    } else {
      // cruise ship / ferry: stacked white decks with windows, funnel, lifeboats
      const decks = kind === 'cruise' ? 8 : 5;
      for (let d = 0; d < decks; d++) {
        const len = L * (0.78 - d * 0.045), w = B * (0.96 - d * 0.02);
        box(w, 3.1, len, 0, H + d * 3.1, L * 0.04 + d * 2, winMat(len / 20, 1));
      }
      const top = H + decks * 3.1;
      box(B * 0.5, 4, L * 0.12, 0, top, -L * 0.18, white);
      box(8, 12, 14, 0, top, L * 0.22, patchMaterial(new THREE.MeshStandardMaterial({ color: kind === 'cruise' ? '#1f4fa0' : '#c0262d' })));
      this.funnel.set(0, top + 12, L * 0.22);
      this.bridgeY = top + 4; this.bridgeZ = -L * 0.2;
      const lb = patchMaterial(new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.6 }));
      for (const side of [-1, 1]) for (let k = 0; k < (kind === 'cruise' ? 9 : 5); k++) {
        const m = new THREE.Mesh(new THREE.CapsuleGeometry(1.4, 7, 4, 8).rotateX(Math.PI / 2), lb);
        m.position.set(side * (B * 0.5 + 0.8), H + 5, -L * 0.25 + k * 11);
        this.hull.add(m);
      }
    }
    // navigation lights
    for (const [x, c] of [[-B / 2, '#ff2a2a'], [B / 2, '#2aff6a']] as const) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ color: c, fog: false }));
      l.position.set(x, this.bridgeY - 2, this.bridgeZ);
      this.hull.add(l);
    }
    const mast = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
    mast.position.set(0, this.bridgeY + 6, this.bridgeZ);
    this.hull.add(mast);
    return L;
  }

  /** silhouette of a coast on the horizon */
  private buildLand(g: THREE.Group, kind: Leg['land'], seed: number) {
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#3a4450', roughness: 1 }));
    const win = new THREE.MeshBasicMaterial({ color: '#ffd28a' });
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    // a low coast strip
    add(new THREE.BoxGeometry(5200, 18, 260), 0, 0, 0);
    if (kind === 'city' || kind === 'flat') {
      const n = kind === 'city' ? 70 : 26;
      for (let i = 0; i < n; i++) {
        const h = kind === 'city' ? 30 + Math.pow(rnd(), 2.2) * 300 : 15 + rnd() * 45;
        const w = 18 + rnd() * 30, x = (rnd() - 0.5) * (kind === 'city' ? 1800 : 3600);
        add(new THREE.BoxGeometry(w, h, w), x, h / 2, (rnd() - 0.5) * 160);
        if (h > 60) { const l = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, h * 0.8, 1), win); l.position.set(x, h * 0.45, w / 2 + 81); l.userData.night = true; g.add(l); }
      }
      if (kind === 'flat') for (let i = 0; i < 6; i++) { const x = -1200 + i * 420; add(new THREE.BoxGeometry(6, 70, 6), x, 35, 60); add(new THREE.BoxGeometry(60, 5, 6), x + 18, 68, 60); }
    } else if (kind === 'peaks' || kind === 'volcano') {
      for (let i = 0; i < (kind === 'peaks' ? 7 : 3); i++) {
        const h = kind === 'volcano' ? 160 + rnd() * 120 : 200 + rnd() * 380;
        const r = kind === 'volcano' ? h * 2.4 : h * (1.1 + rnd());
        const cone = new THREE.CylinderGeometry(kind === 'volcano' ? r * 0.25 : r * 0.03, r, h, 18, 1);
        add(cone, (rnd() - 0.5) * 3200, h / 2, (rnd() - 0.5) * 400 - 200);
      }
      for (let i = 0; i < 25; i++) { const h = 20 + rnd() * 90; add(new THREE.BoxGeometry(20, h, 20), (rnd() - 0.5) * 1200, h / 2, 60); }
    } else if (kind === 'table') {
      // Table Mountain: long flat top with steep faces, Lion's Head beside it
      const tg = new THREE.CylinderGeometry(1, 1.35, 1, 4, 1).rotateY(Math.PI / 4).scale(1700, 1000, 520);
      add(tg, 300, 500, -300);
      add(new THREE.CylinderGeometry(20, 320, 640, 16), -1200, 320, -100);
      for (let i = 0; i < 30; i++) { const h = 20 + rnd() * 110; add(new THREE.BoxGeometry(22, h, 22), (rnd() - 0.5) * 1400 + 300, h / 2, 90); }
    }
  }

  protected onAudio(ac: AudioContext, out: GainNode) {
    const n = this.noise(ac, true);
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
    this.seaGain = ac.createGain(); this.seaGain.gain.value = 0.22 + this.leg.sea * 0.3;
    n.connect(f); f.connect(this.seaGain); this.seaGain.connect(out); n.start();
    this.horn();
  }

  private horn() {
    const ac = this.audio, out = this.master;
    if (!ac || !out) return;
    const g = ac.createGain(); g.gain.value = 0;
    const t = ac.currentTime;
    g.gain.linearRampToValueAtTime(0.22, t + 0.15); g.gain.setValueAtTime(0.22, t + 1.8); g.gain.linearRampToValueAtTime(0, t + 2.4);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    for (const fr of [98, 147, 196.5]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(lp); o.start(t); o.stop(t + 2.5); }
    lp.connect(g); g.connect(out);
  }

  private heightAt(x: number, z: number) {
    let y = 0;
    const q = z - this.travel;
    for (const [dx, dz, wl, st] of WAVES) {
      const L = Math.hypot(dx, dz), d0 = dx / L, d1 = dz / L;
      const k = (Math.PI * 2) / wl, c = Math.sqrt(9.8 / k), s = Math.min(st * this.amp, 0.3);
      y += (s / k) * Math.sin(k * (d0 * x + d1 * q - c * this.t));
    }
    return y * (1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 900, 3200));
  }

  private applySky(hour: number) {
    const k = skyAt(hour, this.grey);
    const az = 0.8 + (hour / 24) * Math.PI * 2;
    const el = THREE.MathUtils.degToRad(k.elev);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    (this.ou.uSunDir.value as THREE.Vector3).copy(dir);
    (this.ou.uZen.value as THREE.Color).copy(k.zen);
    (this.ou.uHor.value as THREE.Color).copy(k.hor);
    (this.ou.uDeep.value as THREE.Color).copy(k.deep);
    (this.ou.uSunCol.value as THREE.Color).copy(k.sun);
    (this.ou.uFog.value as THREE.Color).copy(k.fog);
    this.ou.uNight.value = k.night;
    const moon = k.elev < 0;
    this.sun.position.copy(moon ? dir.clone().negate().setY(0.6) : dir).multiplyScalar(500);
    this.sun.color.copy(moon ? C('#8fa4d8') : k.sun);
    this.sun.intensity = moon ? 0.8 : k.sunI;
    this.hemi.color.copy(k.zen.clone().lerp(C('#ffffff'), 0.4));
    this.hemi.groundColor.copy(k.deep);
    this.hemi.intensity = Math.max(k.hemi, 0.55);
    (this.scene.fog as THREE.Fog).color.copy(k.fog);
    (this.scene.fog as THREE.Fog).near = this.grey ? 300 : 800;
    (this.scene.fog as THREE.Fog).far = this.grey ? 4500 : 9000;
    this.ou.uFogFar.value = this.grey ? 4200 : 7000;
    sharedUniforms.uSunDir.value.copy(dir);
    sharedUniforms.uSunFogColor.value.copy(k.fog);
    for (const m of this.lightsMats) m.emissiveIntensity = 1.4 * k.night;
    this.arr.traverse((o) => { if (o.userData.night) o.visible = k.night > 0.3; });
    this.dep.traverse((o) => { if (o.userData.night) o.visible = k.night > 0.3; });
    return k;
  }

  protected update(sdt: number) {
    const leg = this.leg, p = this.p;
    // visual speed: the ship really moves on (wake, waves stream past)
    const v = 9 + 3 * Math.sin(this.t * 0.07);
    this.travel += v * sdt;
    this.ou.uTime.value = this.t;
    this.ou.uTravel.value = this.travel;
    this.ou.uWake.value = this.L;
    // compressed day: at most ~1.2 visible day cycles, clock shows the real trip time
    const visHours = Math.min(leg.hours, 28);
    const k = this.applySky(this.hour0 + p * visHours);
    // ship motion from the waves under bow, stern and both sides
    const L = this.L;
    const yb = this.heightAt(0, -L * 0.42), ys = this.heightAt(0, L * 0.42), yp = this.heightAt(-14, 0), yst = this.heightAt(14, 0);
    const heave = (yb + ys + yp + yst) / 4;
    const pitch = Math.atan2(yb - ys, L * 0.84);
    const roll = Math.atan2(yst - yp, 28);
    const kk = 1 - Math.exp(-2.5 * sdt);
    this.ship.position.y += (heave * 0.75 - this.ship.position.y) * kk;
    this.ship.rotation.x += (pitch * 0.85 - this.ship.rotation.x) * kk;
    this.ship.rotation.z += (roll * 0.7 - this.ship.rotation.z) * kk;
    // smoke
    this.smokeT += sdt;
    if (this.smokeT > 0.12) {
      this.smokeT = 0;
      const s = this.smoke.find((x) => !x.visible);
      if (s) { s.visible = true; s.position.copy(this.funnel).applyMatrix4(this.ship.matrixWorld); s.userData.age = 0; s.scale.setScalar(6); (s.material as THREE.SpriteMaterial).color.copy(k.night > 0.5 ? C('#202428') : C('#6f747a')); }
    }
    for (const s of this.smoke) {
      if (!s.visible) continue;
      s.userData.age += sdt;
      const a = s.userData.age;
      s.position.y += sdt * 5; s.position.z += sdt * (v + 6); s.position.x += sdt * 2;
      s.scale.setScalar(6 + a * 9);
      (s.material as THREE.SpriteMaterial).opacity = Math.max(0, 0.55 - a * 0.13);
      if (a > 4.2) s.visible = false;
    }
    // coasts: departure city sinks away behind, destination rises ahead
    this.dep.position.set(-400, 0, 1400 + Math.pow(p, 0.7) * 9000);
    this.dep.visible = p < 0.25;
    const pa = THREE.MathUtils.smoothstep(p, 0.7, 1);
    this.arr.position.set(500, 0, -(7200 - pa * 5400));
    this.arr.visible = p > 0.68;
    // storm: rain + lightning
    if (this.rain) {
      this.rain.position.set(this.camera.position.x, this.camera.position.y - 60 + ((this.t * 40) % 30), this.camera.position.z);
      this.nextFlash -= sdt;
      if (this.nextFlash < 0) { this.nextFlash = 3 + Math.random() * 6; this.flash = 1; if (this.audio && this.master) this.thunder(); }
    }
    this.flash = Math.max(0, this.flash - sdt * 2.5);
    this.su.uFlash.value = this.flash * (Math.random() < 0.5 ? 0.3 : 0.6);
    this.sky.position.copy(this.camera.position);
    // HUD
    // clock follows the sky (compressed day); the day count follows the real trip length
    const hrs = p * leg.hours, vis = this.hour0 + p * visHours;
    const day = Math.floor((this.hour0 + hrs) / 24) + 1, hh = Math.floor(vis % 24), mm = Math.floor((vis * 60) % 60);
    const bft = Math.round(2 + leg.sea * 7 + Math.sin(this.t * 0.2) * 0.5);
    this.dom.simstats.innerHTML = `Tag ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} Uhr · <b>${fmtDE(this.knots + Math.sin(this.t * 0.1) * 0.6, 1)} kn</b> · ${fmtDE(p * leg.dist)} / ${fmtDE(leg.dist)} sm · ${leg.water} · Wind ${bft} Bft`;
    if (!this.said.mid && p > 0.45) { this.said.mid = true; this.toast(k.night > 0.5 ? `🌙 Nachtfahrt über ${leg.water}` : `Halbzeit – noch ${fmtDE(leg.dist / 2)} sm bis ${leg.to}`); }
    if (!this.said.land && p > 0.82) { this.said.land = true; this.big(`Land in Sicht!<small>${leg.to}</small>`); this.horn(); window.setTimeout(() => this.big(''), 3500); }
  }

  private thunder() {
    const ac = this.audio!, n = this.noise(ac, true), g = ac.createGain(), t = ac.currentTime + 0.4 + Math.random() * 0.8;
    g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t + 2.5);
    n.connect(g); g.connect(this.master!); n.start(t); n.stop(t + 2.6);
  }

  protected onFinish() { this.big(`Willkommen in<small>${this.leg.to}</small>`); }
}

let smokeTex: THREE.Texture | null = null;
function SMOKE() {
  if (smokeTex) return smokeTex;
  smokeTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  return smokeTex;
}
