/**
 * ICE ride Hamburg Hbf → Frankfurt (Main) Hbf: an ICE 4 on ballasted track with catenary, a
 * scrolling landscape (field patchwork, forests, villages, hills), tunnels on the high-speed line,
 * stops at the real intermediate stations with platform and station sign, cab view, speedometer.
 */
import * as THREE from 'three';
import type { Leg } from '../city/tour';
import { Interlude, canvasTex, fmtDE } from './interlude';
import { skyAt, skyVert, skyFrag } from './voyage';
import { patchMaterial, sharedUniforms } from '../world/shared';

const groundVert = /* glsl */ `
uniform float uTravel;
varying vec3 vPos; varying vec2 vW; varying float vH;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 p = position;
  vec2 w = vec2(p.x, p.z - uTravel);
  float hills = (vn(w * 0.0018) * 0.65 + vn(w * 0.005) * 0.35) * 170.0 - 40.0;
  p.y = max(0.0, hills) * smoothstep(110.0, 700.0, abs(p.x));
  vW = w; vH = p.y;
  vec4 wp = modelMatrix * vec4(p, 1.0); vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const groundFrag = /* glsl */ `
uniform vec3 uFog, uSun; uniform float uFogFar, uLight;
varying vec3 vPos; varying vec2 vW; varying float vH;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  // field patchwork: crop per parcel, rows, forest patches
  vec2 cell = floor(vW / vec2(90.0, 140.0));
  float r = h(cell);
  vec3 col = r < 0.3 ? vec3(0.36, 0.5, 0.2) : r < 0.5 ? vec3(0.72, 0.62, 0.3) : r < 0.62 ? vec3(0.48, 0.38, 0.24) : r < 0.8 ? vec3(0.45, 0.58, 0.24) : vec3(0.62, 0.66, 0.28);
  col *= 0.85 + 0.15 * sin(vW.y * 1.4 + r * 20.0);
  float forest = smoothstep(0.62, 0.7, vn(vW * 0.004));
  col = mix(col, vec3(0.13, 0.24, 0.12), forest);
  col = mix(col, vec3(0.2, 0.32, 0.16), smoothstep(10.0, 90.0, vH));
  col *= 0.8 + 0.4 * vn(vW * 0.05);
  // embankment next to the track
  float ax = abs(vPos.x);
  col = mix(vec3(0.33, 0.42, 0.22), col, smoothstep(9.0, 16.0, ax));
  col *= uLight;
  float d = length(vPos.xz - cameraPosition.xz);
  col = mix(col, uFog, smoothstep(uFogFar * 0.2, uFogFar, d));
  gl_FragColor = vec4(col, 1.0);
}`;
const bedFrag = /* glsl */ `
uniform float uTravel, uLight; varying vec2 vUv; varying vec3 vPos;
void main(){
  float z = vPos.z - uTravel;
  float sleeper = step(0.62, fract(z / 0.6));
  float x = abs(vPos.x);
  vec3 ballast = vec3(0.46, 0.44, 0.42) * (0.8 + 0.2 * fract(sin(dot(floor(vPos.xz * 6.0 + vec2(0.0, -uTravel * 6.0)), vec2(12.9, 78.2))) * 43758.5));
  vec3 col = mix(ballast, vec3(0.38, 0.36, 0.34), sleeper * step(x, 1.4));
  gl_FragColor = vec4(col * uLight, 1.0);
}`;

interface Stop { name: string; p: number; halt: boolean }

export class TrainRide extends Interlude {
  private travel = 0;
  private v = 0;
  private vmax = 83;
  private train = new THREE.Group();
  private gu: Record<string, THREE.IUniform>;
  private bu: Record<string, THREE.IUniform>;
  private su: Record<string, THREE.IUniform>;
  private sun = new THREE.DirectionalLight(0xffffff, 2.4);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.7);
  private masts: THREE.InstancedMesh;
  private trees: THREE.InstancedMesh;
  private houses: THREE.InstancedMesh;
  private roofs: THREE.InstancedMesh;
  private pool: { trees: THREE.Vector3[]; houses: THREE.Vector3[] } = { trees: [], houses: [] };
  private tunnel = new THREE.Group();
  private tunnelLights: THREE.InstancedMesh;
  private inTunnel = 0;
  private stops: Stop[];
  private stopIdx = 1;
  private dwell = 0;
  private platform = new THREE.Group();
  private platformZ = 0;
  private platformT0 = 0;
  private sign: THREE.Mesh;
  private signTex: THREE.CanvasTexture | null = null;
  private tunnels: [number, number][];
  private trainLen = 7 * 29;
  private rumble: GainNode | null = null;
  private rumbleF: BiquadFilterNode | null = null;
  private passed = new Set<string>();

  constructor(renderer: THREE.WebGLRenderer, leg: Leg) {
    super(renderer, leg, `ICE-FAHRT · ${leg.water}`, '🚄');
    this.duration = 46;
    this.autoProgress = false;
    const total = leg.dist;
    const st = leg.stations ?? [];
    this.stops = st.map(([name, km]) => ({ name, p: km / total, halt: !/Harburg|Hanau/.test(name) }));
    // tunnels on the high-speed line Hannover – Fulda (km along the trip)
    this.tunnels = ([[214, 218], [246, 251], [268, 271], [300, 306], [352, 357], [380, 386], [398, 402]] as [number, number][]).map(([a, b]) => [a / total, b / total]);
    // ---- sky
    this.su = { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
      uNight: { value: 0 }, uCloud: { value: 0.42 }, uTime: { value: 0 }, uFlash: { value: 0 } };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 32, 16), new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: this.su, side: THREE.BackSide, depthWrite: false }));
    sky.renderOrder = -1;
    sky.onBeforeRender = (_r, _s, cam) => sky.position.copy(cam.position);
    // ---- ground with hills + track bed
    const g = new THREE.PlaneGeometry(2, 2, 160, 200).rotateX(-Math.PI / 2);
    const pa = g.attributes.position as THREE.BufferAttribute;
    const warp = (u: number, s: number) => Math.sign(u) * (0.02 * Math.abs(u) + 0.98 * Math.pow(Math.abs(u), 2.2)) * s;
    for (let i = 0; i < pa.count; i++) pa.setXYZ(i, warp(pa.getX(i), 5000), 0, warp(pa.getZ(i), 6000) - 1500);
    this.gu = { uTravel: { value: 0 }, uFog: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uFogFar: { value: 6000 }, uLight: { value: 1 } };
    const ground = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: groundVert, fragmentShader: groundFrag, uniforms: this.gu }));
    ground.frustumCulled = false;
    ground.position.y = -0.6;
    this.bu = { uTravel: this.gu.uTravel, uLight: this.gu.uLight };
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(9, 9000).rotateX(-Math.PI / 2).translate(0, -0.3, -2500),
      new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; varying vec3 vPos; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: bedFrag, uniforms: this.bu }));
    const steel = patchMaterial(new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.9, roughness: 0.3 }));
    for (const x of [-0.72, 0.72]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 9000), steel); r.position.set(x, -0.1, -2500); this.scene.add(r); }
    // ---- catenary: masts every 65 m + contact / messenger wire
    const mastG = new THREE.BoxGeometry(0.3, 7.6, 0.3).translate(-3.6, 3.6, 0);
    const armG = new THREE.BoxGeometry(3.8, 0.12, 0.12).translate(-1.7, 6.6, 0);
    const mastGeo = mergeBoxes([mastG, armG]);
    this.masts = new THREE.InstancedMesh(mastGeo, patchMaterial(new THREE.MeshStandardMaterial({ color: '#7d8a8f', metalness: 0.6, roughness: 0.5 })), 90);
    this.masts.frustumCulled = false;
    for (const y of [5.6, 6.9]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 9000), new THREE.MeshBasicMaterial({ color: '#2a2e32' })); w.position.set(0, y, -2500); this.scene.add(w); }
    // ---- trees and villages (pools that wrap around)
    this.trees = new THREE.InstancedMesh(new THREE.ConeGeometry(3.2, 13, 7).translate(0, 6.5, 0), patchMaterial(new THREE.MeshStandardMaterial({ color: '#2d4a26', roughness: 1 })), 700);
    this.houses = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 6, 12).translate(0, 3, 0), patchMaterial(new THREE.MeshStandardMaterial({ color: '#e8e0d0', roughness: 0.9 })), 120);
    this.roofs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.01, 6.6, 4, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.4).translate(0, 8, 0), patchMaterial(new THREE.MeshStandardMaterial({ color: '#9a3b2a', roughness: 0.8 })), 120);
    for (const im of [this.trees, this.houses, this.roofs]) im.frustumCulled = false;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 700; i++) {
      const side = rnd() < 0.5 ? -1 : 1, cluster = Math.floor(i / 25);
      const cz = -cluster * 230 + 400, cx = side * (25 + rnd() * 90);
      this.pool.trees.push(new THREE.Vector3(cx + (rnd() - 0.5) * 40, 0.7 + rnd() * 0.6, cz + (rnd() - 0.5) * 120));
    }
    for (let i = 0; i < 120; i++) {
      const v = Math.floor(i / 12), side = v % 2 ? 1 : -1;
      this.pool.houses.push(new THREE.Vector3(side * (60 + rnd() * 140), rnd() * Math.PI, -v * 560 + 200 + (rnd() - 0.5) * 180));
    }
    // ---- tunnel shell + lights
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 4000, 24, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 1, -1000),
      patchMaterial(new THREE.MeshStandardMaterial({ color: '#3a3a3c', roughness: 1, side: THREE.BackSide })));
    this.tunnelLights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.25, 1.4), new THREE.MeshBasicMaterial({ color: '#ffe0a0' }), 80);
    this.tunnelLights.frustumCulled = false;
    this.tunnel.add(shell, this.tunnelLights);
    this.tunnel.visible = false;
    // ---- platform with roof and station sign
    const plat = new THREE.Mesh(new THREE.BoxGeometry(6, 0.9, 420), patchMaterial(new THREE.MeshStandardMaterial({ color: '#9b9b98', roughness: 0.9 })));
    plat.position.set(5.2, 0.45, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(8, 0.3, 300), patchMaterial(new THREE.MeshStandardMaterial({ color: '#cfd4d8', metalness: 0.4, roughness: 0.5 })));
    roof.position.set(7.6, 5.4, 0);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 4.6, 0.25), patchMaterial(new THREE.MeshStandardMaterial({ color: '#4a5056' })), 16);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 16; i++) { m4.makeTranslation(7.8, 3.2, -140 + i * 19); posts.setMatrixAt(i, m4); }
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.2), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.sign.position.set(4.9, 3.6, 0); this.sign.rotation.y = -Math.PI / 2;
    const sign2 = this.sign.clone(); sign2.position.z = -90; const sign3 = this.sign.clone(); sign3.position.z = 90;
    this.platform.add(plat, roof, posts, this.sign, sign2, sign3);
    this.platform.visible = false;
    // ---- the ICE
    this.buildTrain();
    this.scene.add(sky, ground, bed, this.masts, this.trees, this.houses, this.roofs, this.tunnel, this.platform, this.train, this.sun, this.sun.target, this.hemi);
    (this.scene.fog as THREE.Fog).near = 600; (this.scene.fog as THREE.Fog).far = 6500;
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const TL = this.trainLen;
    this.shots = [
      { name: 'Verfolger', pos: (t) => at(16 + Math.sin(t * 0.1) * 6, 11, -TL * 0.15 + 30), look: () => at(0, 2, -TL * 0.55) },
      { name: 'Führerstand', pos: () => at(0.35, 3.05, -TL - 0.4), look: () => at(0, 2.4, -TL - 300) },
      { name: 'Seite', pos: () => at(-14, 3.2, -TL + 20), look: () => at(0, 2, -TL + 30) },
      { name: 'Drohne', pos: (t) => at(Math.sin(t * 0.07) * 90, 60, -TL - 60 + Math.cos(t * 0.07) * 60), look: () => at(0, 0, -TL * 0.6) },
      { name: 'Streckenrand', pos: (t) => at(9, 1.6, -TL - 260 + ((this.travel * 1 + t * 0) % 520)), look: () => at(0, 2, -TL * 0.5) },
    ];
    this.applySky(14);
    this.toast(`<b>Zurückbleiben bitte!</b> ICE nach Frankfurt (Main) Hbf, Abfahrt 14:01 Uhr`, 3500);
  }

  private buildTrain() {
    // cross-section with vertices at the colour band edges (red stripe, window band)
    const W = 1.46, ys = [0.55, 0.62, 0.95, 1.6, 2.45, 3.15];
    const sh = new THREE.Shape();
    sh.moveTo(-W * 0.92, ys[0]);
    sh.lineTo(W * 0.92, ys[0]);
    for (const y of ys.slice(1)) sh.lineTo(W, y);
    sh.quadraticCurveTo(W * 0.95, 3.9, 0, 3.98);
    sh.quadraticCurveTo(-W * 0.95, 3.9, -W, ys[5]);
    for (const y of ys.slice(1).reverse()) sh.lineTo(-W, y);
    sh.lineTo(-W * 0.92, ys[0]);
    const white = new THREE.Color('#f3f4f5'), red = new THREE.Color('#d0141e'), dark = new THREE.Color('#1c2228'), grey = new THREE.Color('#5a6066');
    const carLen = 28;
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 }));
    const bogie = new THREE.BoxGeometry(2.4, 0.9, 3.2);
    const bogMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.8 }));
    for (let c = 0; c < 7; c++) {
      const geo = new THREE.ExtrudeGeometry(sh, { depth: carLen, bevelEnabled: false, steps: 14, curveSegments: 6 });
      geo.translate(0, 0, -carLen);
      const p = geo.attributes.position as THREE.BufferAttribute;
      const cols: number[] = [];
      const head = c === 0, tail = c === 6;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        // aerodynamic nose on both end cars (front of car 0 at z=-carLen, rear of car 6 at z=0)
        const nz = head ? (z + carLen) : tail ? -z : 99;
        let nose = false;
        if (nz < 9) {
          const f = 1 - nz / 9; // 1 at the tip
          nose = true;
          const k = 1 - 0.55 * f * f;
          x *= k;
          y = 0.55 + (y - 0.55) * (1 - 0.62 * Math.pow(f, 1.6));
          if (head) z = -carLen + nz * (1 - 0.18 * f); else z = -(nz * (1 - 0.18 * f));
        }
        p.setXYZ(i, x, y, z);
        const yy = p.getY(i);
        let col = white;
        if (yy < 0.7) col = grey; else if (yy >= 0.62 && yy < 0.95 && !nose) col = red;
        else if (yy >= 1.6 && yy < 2.45) col = dark;
        if (nose && yy > 1.25) col = dark; // windscreen
        if (nose && yy >= 0.62 && yy < 1.0) col = red;
        cols.push(col.r, col.g, col.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      const car = new THREE.Mesh(geo, mat);
      car.position.z = -c * (carLen + 1);
      this.train.add(car);
      for (const bz of [-4, -carLen + 4]) { const b = new THREE.Mesh(bogie, bogMat); b.position.set(0, 0.35, car.position.z + bz); this.train.add(b); }
      if (c === 1 || c === 5) {
        const pan = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 0.1).rotateX(0.5), patchMaterial(new THREE.MeshStandardMaterial({ color: '#3a3e42' })));
        pan.position.set(0, 4.6, car.position.z - 12);
        this.train.add(pan);
      }
    }
    // the group's z = 0 is the rear; the nose sits at -trainLen
    this.train.position.z = 0;
    this.trainLen = 7 * 29;
  }

  private applySky(hour: number) {
    const k = skyAt(hour, false);
    const az = 2.2 + (hour / 24) * Math.PI;
    const el = THREE.MathUtils.degToRad(k.elev);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    (this.su.uSunDir.value as THREE.Vector3).copy(dir);
    (this.su.uZen.value as THREE.Color).copy(k.zen); (this.su.uHor.value as THREE.Color).copy(k.hor);
    (this.su.uSunCol.value as THREE.Color).copy(k.sun); (this.su.uFog.value as THREE.Color).copy(k.fog);
    (this.gu.uFog.value as THREE.Color).copy(k.fog);
    (this.scene.fog as THREE.Fog).color.copy(k.fog);
    this.sun.position.copy(dir).multiplyScalar(400); this.sun.color.copy(k.sun); this.sun.intensity = k.sunI;
    this.hemi.color.copy(k.zen.clone().lerp(new THREE.Color('#ffffff'), 0.5)); this.hemi.intensity = k.hemi;
    sharedUniforms.uSunDir.value.copy(dir); sharedUniforms.uSunFogColor.value.copy(k.fog);
  }

  protected onAudio(ac: AudioContext, out: GainNode) {
    const n = this.noise(ac, true);
    this.rumbleF = ac.createBiquadFilter(); this.rumbleF.type = 'lowpass'; this.rumbleF.frequency.value = 200;
    this.rumble = ac.createGain(); this.rumble.gain.value = 0;
    n.connect(this.rumbleF); this.rumbleF.connect(this.rumble); this.rumble.connect(out); n.start();
  }

  private gong() {
    const ac = this.audio, out = this.master;
    if (!ac || !out) return;
    [659, 523, 392].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.45;
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.7);
    });
  }

  private setSign(name: string) {
    this.signTex?.dispose();
    this.signTex = canvasTex(512, 102, (g) => {
      g.fillStyle = '#0a3c8c'; g.fillRect(0, 0, 512, 102);
      g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(6, 6, 500, 90);
      g.fillStyle = '#ffffff'; g.font = '600 46px -apple-system, Helvetica, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(name, 256, 54, 480);
    });
    this.platform.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry instanceof THREE.PlaneGeometry) { const mat = m.material as THREE.MeshBasicMaterial; mat.map = this.signTex; mat.needsUpdate = true; } });
  }

  /** overrides the linear progress: the train's own speed drives the trip (stops take time) */
  protected update(sdt: number) {
    const stop = this.stops[this.stopIdx];
    // speed profile: brake into stopping stations, accelerate out
    let target = this.vmax;
    if (stop) {
      const dp = stop.p - this.p;
      if (stop.halt) target = Math.min(target, this.vmax * THREE.MathUtils.smoothstep(dp, 0, 0.05) + 3 * Math.sign(dp));
      else target = Math.min(target, this.vmax * 0.55 + this.vmax * 0.45 * THREE.MathUtils.smoothstep(Math.abs(dp), 0.0, 0.03));
    }
    if (this.dwell > 0) { this.dwell -= sdt; target = 0; if (this.dwell <= 0) { this.stopIdx++; this.toast('Türen schließen – Weiterfahrt'); } }
    this.v += THREE.MathUtils.clamp(target - this.v, -9 * sdt, 3.2 * sdt);
    if (this.v < 0) this.v = 0;
    this.travel += this.v * sdt;
    // trip progress follows the speed (minimum crawl so it never stalls)
    const rate = Math.max(this.v / this.vmax, this.dwell > 0 ? 0 : 0.05) / this.duration;
    this.p = Math.min(1, this.p + rate * sdt);
    // reached a station
    if (stop && this.p >= stop.p && this.dwell <= 0) {
      if (stop.halt && this.stopIdx < this.stops.length - 1) {
        this.p = stop.p; this.v = 0; this.dwell = 2.2; this.gong();
        this.toast(`<b>${stop.name}</b> – Halt`, 2600);
        this.platform.visible = true; this.setSign(stop.name); this.platformZ = -this.trainLen * 0.5; this.platformT0 = this.travel;
      } else if (!stop.halt) {
        if (!this.passed.has(stop.name)) { this.passed.add(stop.name); this.toast(`Durchfahrt ${stop.name}`); this.platform.visible = true; this.setSign(stop.name); this.platformZ = -this.trainLen - 220; this.platformT0 = this.travel; }
        this.stopIdx++;
      } else if (this.stopIdx === this.stops.length - 1) {
        this.p = 1; this.v = 0;
        this.platform.visible = true; this.setSign(stop.name); this.platformZ = -this.trainLen * 0.5; this.platformT0 = this.travel;
      }
    }
    // platform rolls past with the landscape
    if (this.platform.visible) {
      this.platform.position.z = this.platformZ + (this.travel - this.platformT0);
      if (this.platform.position.z > 700) this.platform.visible = false;
    }
    // approaching a halt: platform appears ahead so the train stops alongside it
    if (stop?.halt && this.dwell <= 0 && stop.p - this.p < 0.05 && stop.p > this.p && !this.platform.visible) {
      // remaining distance under the braking profile (numerical look-ahead)
      let pp = this.p, vv = this.v, d = 0;
      for (let i = 0; i < 4000 && pp < stop.p; i++) {
        const dp = stop.p - pp, tg = Math.min(this.vmax, this.vmax * THREE.MathUtils.smoothstep(dp, 0, 0.05) + 3);
        vv += THREE.MathUtils.clamp(tg - vv, -9 * 0.05, 3.2 * 0.05); d += vv * 0.05; pp += (Math.max(vv / this.vmax, 0.05) / this.duration) * 0.05;
      }
      this.platform.visible = true; this.setSign(stop.name);
      this.platformZ = -this.trainLen * 0.5 - d; this.platformT0 = this.travel;
    }
    // tunnels
    const tun = this.tunnels.some(([a, b]) => this.p >= a && this.p <= b);
    this.inTunnel += ((tun ? 1 : 0) - this.inTunnel) * Math.min(1, sdt * 4);
    this.tunnel.visible = this.inTunnel > 0.05;
    const light = 1 - 0.82 * this.inTunnel;
    this.gu.uLight.value = light;
    this.sun.intensity *= light; this.hemi.intensity = 0.15 + this.hemi.intensity * light;
    // scrolling: masts, trees, houses, tunnel lights
    const m = new THREE.Matrix4();
    for (let i = 0; i < 90; i++) { const z = ((i * 65 + this.travel) % (90 * 65)) - 90 * 65 + 700; m.makeTranslation(0, 0, z); this.masts.setMatrixAt(i, m); }
    this.masts.instanceMatrix.needsUpdate = true;
    const span = 700 / 25 * 230;
    this.pool.trees.forEach((t, i) => { const z = ((t.z + this.travel) % span + span) % span - span + 600; m.makeScale(t.y, t.y, t.y).setPosition(t.x, 0, z); this.trees.setMatrixAt(i, m); });
    this.trees.instanceMatrix.needsUpdate = true;
    const hspan = 10 * 560;
    this.pool.houses.forEach((h, i) => { const z = ((h.z + this.travel) % hspan + hspan) % hspan - hspan + 600; m.makeRotationY(h.y).setPosition(h.x, 0, z); this.houses.setMatrixAt(i, m); this.roofs.setMatrixAt(i, m); });
    this.houses.instanceMatrix.needsUpdate = true; this.roofs.instanceMatrix.needsUpdate = true;
    if (this.tunnel.visible) { for (let i = 0; i < 80; i++) { const z = ((i * 25 + this.travel) % 2000) - 1800; m.makeTranslation(i % 2 ? 6.2 : -6.2, 4.2, z); this.tunnelLights.setMatrixAt(i, m); } this.tunnelLights.instanceMatrix.needsUpdate = true; }
    this.gu.uTravel.value = this.travel;
    this.su.uTime.value = this.t;
    // trip clock 14:01 → 17:41, sun lowers towards evening
    const hour = 14 + 1 / 60 + this.p * this.leg.hours;
    this.applySky(hour);
    // a little sway
    this.train.position.x = Math.sin(this.travel * 0.013) * 0.04;
    // sound
    if (this.rumble && this.rumbleF) { this.rumble.gain.value = 0.05 + (this.v / this.vmax) * 0.35 * (1 + this.inTunnel); this.rumbleF.frequency.value = 120 + this.v * 4; }
    // HUD
    const next = this.stops.slice(this.stopIdx).find((s) => s.halt) ?? this.stops[this.stops.length - 1];
    const hh = Math.floor(hour), mm = Math.floor((hour * 60) % 60);
    this.dom.simstats.innerHTML = `<b>${fmtDE(this.v * 3.6)} km/h</b> · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} Uhr · ${fmtDE(this.p * this.leg.dist)} / ${fmtDE(this.leg.dist)} km · ${this.dwell > 0 ? 'Halt' : `Nächster Halt: ${next.name}`}${this.inTunnel > 0.5 ? ' · Tunnel' : ''}`;
    if (this.p >= 1 && this.v === 0 && !this.dom.simbig.classList.contains('show')) { this.big('Frankfurt (Main) Hbf<small>Endstation – bitte alle aussteigen</small>'); this.gong(); window.setTimeout(() => this.finish(), 2600); }
  }

  protected onFinish() { this.big('Frankfurt (Main) Hbf<small>Willkommen zum Finale</small>'); }
}

/** merge a few non-indexed box geometries into one */
function mergeBoxes(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
