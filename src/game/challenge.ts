import * as THREE from 'three';
import { GateDef, GATE_COUNT, GATE_LABEL, RouteBuilder } from './route';
import { Fireballs } from './fireballs';
import { Plasma } from './plasma';
import { WorldDef } from './worlds';
import { Progress, freshSave } from './progress';
import type { RunState } from './hkFinale';
import { patchMaterial } from '../world/shared';

const START_BTNS = `<div class="gbest" id="gbest"></div><div class="gpreload" id="gpreload"></div>
        <div class="gbtns gstartrow"><button id="gstartbtn">Start</button><button id="gfresh" class="sec" style="display:none">Welt von vorn</button></div>`;

type GateState = 'idle' | 'next' | 'active' | 'passed';

interface Gate extends GateDef {
  group: THREE.Group;
  frame: THREE.Mesh;
  membrane: THREE.Mesh;
  label: THREE.Sprite;
  beam: THREE.Group;
  state: GateState;
  /** rest position (moving gates swing around it) */
  bx: number; by: number; bz: number;
  /** distance at which the gate was last fitted to the 3D tiles */
  fitAt?: number;
  split?: number;
}

const COLORS = { active: new THREE.Color('#ffd27a'), next: new THREE.Color('#7fe3ff'), idle: new THREE.Color('#5f7fa8'), passed: new THREE.Color('#6dffa8') };

// ------------------------------------------------------------------ shaders
const membraneVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const membraneFrag = /* glsl */ `
uniform vec3 uColor; uniform float uTime, uOpacity;
varying vec2 vUv;
void main(){
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = pow(1.0 - clamp(min(e.x, e.y) * 6.0, 0.0, 1.0), 3.0);
  float scan = 0.5 + 0.5 * sin(vUv.y * 70.0 - uTime * 7.0);
  float sweep = smoothstep(0.0, 0.04, 0.04 - abs(fract(vUv.y * 0.5 - uTime * 0.35) - 0.5) + 0.0);
  float a = (0.07 + 0.05 * scan + 0.6 * edge + 0.25 * sweep) * uOpacity;
  gl_FragColor = vec4(uColor * (1.2 + edge), a);
}`;
const beamVert = /* glsl */ `varying float vY; varying vec3 vN; varying vec3 vV;
void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const beamFrag = /* glsl */ `uniform vec3 uColor; uniform float uOpacity, uTime; varying float vY; varying vec3 vN; varying vec3 vV;
void main(){
  float f = pow(abs(dot(vN, vV)), 1.6);
  float fade = pow(1.0 - clamp(vY, 0.0, 1.0), 1.3);
  float pulse = 0.75 + 0.25 * sin(uTime * 3.0 - vY * 30.0);
  gl_FragColor = vec4(uColor * 1.6, f * fade * pulse * uOpacity);
}`;

function roundedRectCurve(w: number, h: number, r: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const cs: [number, number, number][] = [[w - r, h - r, 0], [-w + r, h - r, Math.PI / 2], [-w + r, -h + r, Math.PI], [w - r, -h + r, Math.PI * 1.5]];
  for (const [cx, cy, a0] of cs) for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * Math.PI / 2; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0)); }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

function labelTexture(n: number, title?: string): THREE.CanvasTexture {
  if (title) {
    // round badge + name banner underneath
    const c = document.createElement('canvas'); c.width = 512; c.height = 384;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(8,14,26,0.6)'; g.beginPath(); g.arc(256, 128, 112, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 34px -apple-system, Helvetica, Arial, sans-serif'; g.fillText('TOR', 256, 72);
    g.font = '700 112px -apple-system, Helvetica, Arial, sans-serif'; g.fillText(String(n), 256, 148);
    g.font = '700 46px -apple-system, Helvetica, Arial, sans-serif';
    const w = Math.min(500, g.measureText(title).width + 44);
    g.fillStyle = 'rgba(8,14,26,0.72)'; g.fillRect(256 - w / 2, 270, w, 70);
    g.fillStyle = '#ffffff'; g.fillText(title, 256, 307, 470);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(8,14,26,0.55)';
  g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.fill();
  g.lineWidth = 10; g.strokeStyle = '#ffffff'; g.stroke();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 34px -apple-system, Helvetica, Arial, sans-serif';
  g.fillText('TOR', 128, 72);
  g.font = '700 112px -apple-system, Helvetica, Arial, sans-serif';
  g.fillText(String(n), 128, 148);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function signTexture(n: number, angle: number, dist: number, dy: number, title?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(10,30,52,0.88)'); grd.addColorStop(1, 'rgba(6,16,30,0.88)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = '#7fe3ff'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 244);
  for (let y = 14; y < 250; y += 6) { g.fillStyle = 'rgba(127,227,255,0.05)'; g.fillRect(8, y, 496, 2); }
  // arrow (up = straight ahead, like a road sign)
  g.save(); g.translate(128, 128); g.rotate(angle);
  g.fillStyle = '#ffd27a';
  g.beginPath(); g.moveTo(0, -86); g.lineTo(62, -18); g.lineTo(22, -18); g.lineTo(22, 78); g.lineTo(-22, 78); g.lineTo(-22, -18); g.lineTo(-62, -18); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.font = '600 40px -apple-system, Helvetica, Arial, sans-serif'; g.fillText('TOR', 262, 92);
  g.font = '800 92px -apple-system, Helvetica, Arial, sans-serif'; if (!title) g.fillText(String(n), 340, 112); else { g.font = '800 46px -apple-system, Helvetica, Arial, sans-serif'; g.fillText(String(n), 350, 92); }
  g.font = '500 44px -apple-system, Helvetica, Arial, sans-serif'; g.fillStyle = '#bfefff';
  g.fillText(dist >= 1000 ? `${(dist / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(dist)} m`, 262, 178);
  if (title) { g.fillStyle = '#ffffff'; g.font = '700 30px -apple-system, Helvetica, Arial, sans-serif'; g.fillText(title, 262, 132, 236); }
  if (Math.abs(dy) > 35) { g.fillStyle = '#ffd27a'; g.font = '600 30px -apple-system, Helvetica, Arial, sans-serif'; g.fillText(dy > 0 ? '▲ STEIGEN' : '▼ SINKEN', 262, 226); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ audio
class Sfx {
  private ctx: AudioContext | null = null;
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(); } catch { this.ctx = null; }
  }
  tone(freq: number, t0: number, dur: number, gain = 0.12, type: OscillatorType = 'sine') {
    const c = this.ctx; if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, c.currentTime + t0);
    g.gain.linearRampToValueAtTime(gain, c.currentTime + t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
  }
  gate(n: number) { const base = 440 * Math.pow(2, (n % 12) / 24); [0, 4, 7].forEach((s, k) => this.tone(base * Math.pow(2, s / 12), k * 0.07, 0.5, 0.1)); }
  checkpoint() { [0, 4, 7, 12].forEach((s, k) => this.tone(523 * Math.pow(2, s / 12), k * 0.09, 0.7, 0.11, 'triangle')); }
  win() { [0, 4, 7, 12, 16, 19, 24].forEach((s, k) => this.tone(392 * Math.pow(2, s / 12), k * 0.11, 1.3, 0.1, 'triangle')); }
  wrong() { this.tone(180, 0, 0.25, 0.08, 'sawtooth'); }
  count(final: boolean) { this.tone(final ? 880 : 520, 0, 0.25, 0.1); }
  shot() { this.tone(1250, 0, 0.09, 0.05, 'square'); this.tone(620, 0.02, 0.14, 0.05, 'sawtooth'); }
  pop() { this.tone(240, 0, 0.18, 0.09, 'triangle'); this.tone(900, 0.03, 0.12, 0.05, 'sine'); }
  thunder() { [55, 49, 41].forEach((f, k) => this.tone(f, k * 0.09, 1.4, 0.13, 'sawtooth')); }
  hit() { this.tone(150, 0, 0.4, 0.16, 'sawtooth'); this.tone(75, 0.04, 0.55, 0.16, 'square'); this.tone(420, 0, 0.12, 0.06, 'triangle'); }
  penaltyMin() { [0, -3, -6, -12].forEach((s, k) => this.tone(330 * Math.pow(2, s / 12), k * 0.16, 0.5, 0.11, 'sawtooth')); }
}

export interface WorldPrep { gates: GateDef[]; start: { x: number; y: number; z: number; yaw: number }; route: RouteBuilder | null }
/** Challenge+ options: 10 worlds in a row, hazards from world 2, lives + penalty minute */
export interface ChallengePlus {
  worlds: WorldDef[];
  lives: number;
  startWorld: number;
  /** builds city + route of a world (async: loading) */
  prepare(w: number, carry: boolean): Promise<WorldPrep>;
  /** wind: move the pilot (world metres) */
  drift(x: number, y: number, z: number): void;
  /** real cities: surface height (roof / terrain) under a point, null while unknown */
  ground?(x: number, z: number): number | null;
  /** City-Tour: button text and note for leaving world w (ship / ICE to the next city) */
  leaveLabel?(w: number): string;
  leaveNote?(w: number): string;
}
/** events for the duel layer */
export type ChallengeEvent = { type: 'start' } | { type: 'gate'; k: number; world: number } | { type: 'world'; world: number } | { type: 'finish'; total: number } | { type: 'shot'; pos: THREE.Vector3; vel: THREE.Vector3; id: number } | { type: 'hit'; lives: number };

export interface ChallengeHooks {
  setPaused(p: boolean): void;
  teleport(wx: number, y: number, wz: number, yaw: number, pitch: number): void;
  collisionsOn(): boolean;
  newRoute(): void;
  freeFly(): void;
}

export class Challenge {
  readonly group = new THREE.Group();
  gates: Gate[] = [];
  current = 0;                     // index of active gate (0-based)
  running = false;
  finished = false;
  time = 0;
  penalty = 0;
  ghostUsed = false;
  trailOn = true;
  private startPos: { x: number; y: number; z: number; yaw: number };
  private sfx = new Sfx();
  private signs: THREE.Mesh[] = [];
  private trail: THREE.InstancedMesh;
  private trailPts: THREE.Vector3[] = [];
  private bursts: { mesh: THREE.Mesh; t: number }[] = [];
  private frameGeoCache = new Map<string, THREE.TubeGeometry>();
  private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0);
  private dom: Record<string, HTMLElement> = {};
  private tmp = new THREE.Vector3();
  private seedKey: string;
  private countdown = -1;
  // ---- Challenge+ state
  readonly plus: ChallengePlus | null;
  world = 0;
  lives = 10;
  hits = 0;
  penaltyMinutes = 0;
  worldTimes: number[] = [];
  fire: Fireballs | null = null;
  private invuln = 0;
  private seed: number;
  startWorld = 0;
  plasma: Plasma | null = null;
  /** duel running: shooting always allowed, events go to the duel layer */
  duel = false;
  /** sideways start offset in metres (duel: the two pilots start side by side) */
  startSide = 0;
  /** start button override (duel lobby); return true when handled */
  onStartTap: (() => boolean) | null = null;
  onEvent: ((e: ChallengeEvent) => void) | null = null;
  busy = false;
  /** per-device save game (Challenge+) */
  progress: Progress | null = null;
  private saveAcc = 0;
  private fitAcc = 0;
  private shotCd = 0;
  private gust = new THREE.Vector3();
  private stormT = 6;
  private velW = new THREE.Vector3();
  private stretchTimes: { world: number; t: number }[] = [];
  private worldT0 = 0;

  constructor(private camera: THREE.PerspectiveCamera, public route: RouteBuilder | null, defs: GateDef[], start: { x: number; y: number; z: number; yaw: number }, seed: number, private hooks: ChallengeHooks, plus?: ChallengePlus) {
    this.plus = plus ?? null;
    this.seed = seed;
    this.startPos = start;
    this.seedKey = (this.plus ? 'utopia-challenge2-best-' : 'utopia-challenge-best-') + seed;
    this.group.name = 'challenge';
    if (this.plus) {
      this.lives = this.plus.lives;
      this.world = this.startWorld = this.plus.startWorld;
      this.plasma = new Plasma();
      this.group.add(this.plasma.group);
      this.progress = new Progress(seed, this.plus.lives);
      const save = () => this.save();
      window.addEventListener('pagehide', save);
      document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
    } else for (const d of defs) this.gates.push(this.buildGate(d));
    const orb = new THREE.SphereGeometry(1, 10, 8);
    this.trail = new THREE.InstancedMesh(orb, new THREE.MeshBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 120);
    this.trail.frustumCulled = false;
    this.trail.count = 0;
    this.group.add(this.trail);
    this.buildDom();
    if (this.plus) this.loadWorld(this.world, { gates: defs, start, route });
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    window.addEventListener('keydown', () => this.sfx.unlock(), { capture: true });
    this.reset();
  }

  // ---------------------------------------------------------------- construction
  private frameGeo(w: number, h: number): THREE.TubeGeometry {
    const k = w.toFixed(1) + 'x' + h.toFixed(1);
    let g = this.frameGeoCache.get(k);
    if (!g) { g = new THREE.TubeGeometry(roundedRectCurve(w, h, Math.min(w, h) * 0.35), 96, Math.max(0.9, w * 0.07), 10, true); this.frameGeoCache.set(k, g); }
    return g;
  }

  private buildGate(d: GateDef): Gate {
    const group = new THREE.Group();
    const fm = patchMaterial(new THREE.MeshStandardMaterial({ color: '#1a2330', metalness: 0.8, roughness: 0.3, emissive: COLORS.idle.clone(), emissiveIntensity: 1.2 }));
    const frame = new THREE.Mesh(this.frameGeo(d.w, d.h), fm);
    const mm = new THREE.ShaderMaterial({ vertexShader: membraneVert, fragmentShader: membraneFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: COLORS.idle.clone() }, uTime: { value: 0 }, uOpacity: { value: 0.5 } } });
    const membrane = new THREE.Mesh(new THREE.PlaneGeometry(d.w * 2 - 1, d.h * 2 - 1), mm);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(d.i, d.title), transparent: true, depthWrite: false, fog: false, color: COLORS.idle.clone() }));
    const ls = Math.max(14, d.w * 0.9);
    label.scale.set(d.title ? ls * 1.33 : ls, ls, 1);
    label.userData.base = ls;
    label.position.set(0, d.h + ls * 0.62, 0);
    const beam = new THREE.Group();
    const bm = (op: number) => new THREE.ShaderMaterial({ vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
      uniforms: { uColor: { value: COLORS.active.clone() }, uOpacity: { value: op }, uTime: { value: 0 } } });
    const core = new THREE.Mesh(this.beamGeo, bm(0.9)); core.scale.set(2.2, 2200, 2.2);
    const halo = new THREE.Mesh(this.beamGeo, bm(0.35)); halo.scale.set(9, 1500, 9);
    beam.add(core, halo);
    beam.position.y = d.h;
    // little corner beacons
    const lampGeo = new THREE.SphereGeometry(Math.max(0.8, d.w * 0.05), 8, 6);
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const lamp = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
      lamp.position.set(sx * d.w * 1.04, sy * d.h * 1.04, 0);
      group.add(lamp);
    }
    group.add(frame, membrane, label, beam);
    group.rotation.y = Math.atan2(d.nx, d.nz);
    group.userData.world = new THREE.Vector3(d.x, d.y, d.z);
    this.group.add(group);
    return { ...d, group, frame, membrane, label, beam, state: 'idle', bx: d.x, by: d.y, bz: d.z };
  }

  private setState(g: Gate, s: GateState) {
    g.state = s;
    const col = COLORS[s];
    const fm = g.frame.material as THREE.MeshStandardMaterial;
    fm.emissive.copy(col);
    fm.emissiveIntensity = s === 'active' ? 2.2 : s === 'next' ? 1.4 : s === 'passed' ? 0.6 : 0.8;
    const mm = g.membrane.material as THREE.ShaderMaterial;
    mm.uniforms.uColor.value.copy(col);
    mm.uniforms.uOpacity.value = s === 'active' ? 1 : s === 'next' ? 0.45 : s === 'passed' ? 0 : 0.18;
    g.membrane.visible = s !== 'passed';
    (g.label.material as THREE.SpriteMaterial).color.copy(col);
    g.label.visible = s !== 'passed';
    g.beam.visible = s === 'active' || s === 'next';
    for (const b of g.beam.children as THREE.Mesh[]) {
      const u = (b.material as THREE.ShaderMaterial).uniforms;
      u.uColor.value.copy(s === 'active' ? COLORS.active : COLORS.next);
    }
    g.beam.scale.setScalar(s === 'active' ? 1 : 0.55);
  }

  // ---------------------------------------------------------------- DOM
  private buildDom() {
    const ui = document.getElementById('ui')!;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div id="ghud" class="glass"><div id="gnum">TOR 1</div><div id="gtime">00:00.0</div><div id="glives"></div></div>
      <div id="ghit"></div>
      <div id="gwind"><span class="a">➜</span> BÖE</div>
      <div id="gstorm"></div>
      <div id="gbar"><i></i></div>
      <div id="gmark"><div class="ring"><span id="gmarkn">1</span></div><div class="arrow"></div><div id="gmarkd"></div></div>
      <div id="gtoast"></div>
      <div id="gflash"></div>
      <div id="gcount"></div>
      <div id="gstart" class="goverlay scroll-ok"><div class="gcard glass">
        <div class="gtitle">UTOPIA <b>${this.plus && this.plus.worlds.length > 10 ? `CITY-TOUR${this.plus.worlds[0].gates ? ' XL' : ''}` : `CHALLENGE${this.plus ? '+' : ''}`}</b></div>
        ${this.plus && this.plus.worlds.length > 10 ? `<p><b>City-Tour${this.plus.worlds[0].gates ? ' XL' : ''}</b>: 14 echte Städte um die Welt, ${this.plus.worlds[0].gates ? `je <b>${this.plus.worlds[0].gates} weit entfernte Tore</b> – große Touren quer durch Stadt und Umland` : `je <b>${GATE_COUNT} Tore</b> über Wahrzeichen`} – von Sydney bis zum <b>Finale in Frankfurt</b>. Dazwischen Schifffahrt über die Ozeane und am Ende ICE. Gefahren steigern sich von Stadt zu Stadt; jeder Treffer kostet eines von <b>${this.plus.lives} Leben</b>, sind alle weg, gibt es eine <b class="pen">Strafminute</b>.</p>
        <p class="dim">${document.getElementById('ui')?.classList.contains('desk') ? '<b>W A S D</b> = Richtung (halten = schneller, ⇧ = fein) · <b>↑ ↓</b> = nach vorne / hinten kippen · <b>← →</b> = drehen · <b>Leertaste</b> = Plasma' : 'Knüppel links = Richtung und Tempo · rechts wischen = Blick · rechts tippen = Plasma schießen'} · Einstellungen: Stadt wechseln, Spielstand bleibt</p>
        <div id="gworlds"></div><p id="gworldinfo" class="dim"></p>${START_BTNS}<div id="gduel"></div>` : this.plus ? `<p><b>10 Welten</b> mit je <b>${GATE_COUNT} großen Toren</b>, jede mit eigener Stadt – und jede gefährlicher: <b class="fire">Feuerbälle</b>, Jäger, Geschütz-Drohnen, Wind, wandernde Tore, Gewitter. Finale über Hongkong. Jeder Treffer kostet eines von <b>${this.plus.lives} Leben</b>; sind alle weg, gibt es eine <b class="pen">Strafminute</b>.</p>
        <p class="dim">Knüppel links = Richtung und Tempo · rechts wischen = Blick (du fliegst dorthin, wohin du schaust) · rechts tippen = Plasma schießen</p>
        <div id="gworlds"></div><p id="gworldinfo" class="dim"></p>${START_BTNS}<div id="gduel"></div>`
          : `<p>Fliege durch alle <b>${GATE_COUNT} Tore</b> – in der richtigen Reihenfolge. Die Strecke führt über die Skyline, zwischen Türmen hindurch, tief in Straßenschluchten und knapp über Parks.</p>`}
        <ul>
          <li><i class="d gold"></i>Goldene Lichtsäule = aktuelles Tor, blaue = das danach</li>
          <li><i class="d cyan"></i>Leuchtspur und Hologramm-Schilder zeigen den Weg</li>
          <li><i class="d white"></i>Kompass am Bildrand zeigt Richtung, Distanz und Höhe</li>
          <li><i class="d red"></i>Verflogen? ↺ bringt dich zum letzten Tor (+5 s)</li>
        </ul>
        ${this.plus ? '' : START_BTNS}
      </div></div>
      <div id="gnext" class="goverlay scroll-ok"><div class="gcard glass">
        <div class="gtitle" id="gnexttitle"></div>
        <div class="gbig" id="gnexttime"></div>
        <p id="gnextinfo"></p>
        <div class="gbtns"><button id="gnextbtn"></button></div>
      </div></div>
      <div id="gwin" class="goverlay scroll-ok"><div class="gcard glass">
        <div class="gtitle">GESCHAFFT</div>
        <div class="gbig" id="gwintime"></div>
        <div id="gwininfo"></div>
        <div class="gsplits" id="gsplits"></div>
        <div class="gbtns"><button id="gagain">Nochmal</button><button id="gnew">Neue Strecke</button><button id="gfree" class="sec">Frei fliegen</button></div>
      </div></div>`;
    ui.appendChild(wrap);
    for (const id of ['ghud', 'gnum', 'gtime', 'gbar', 'gmark', 'gmarkn', 'gmarkd', 'gtoast', 'gflash', 'gcount', 'gstart', 'gbest', 'gwin', 'gwintime', 'gwininfo', 'gsplits', 'glives', 'ghit', 'gnext', 'gnexttitle', 'gnexttime', 'gnextinfo', 'gnextbtn', 'gstartbtn', 'gwind', 'gstorm', 'gworlds', 'gworldinfo', 'gduel', 'gfresh']) this.dom[id] = document.getElementById(id)!;
    const tap = (id: string, fn: () => void) => document.getElementById(id)!.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.sfx.unlock(); fn(); });
    tap('gstartbtn', () => { if (this.onStartTap?.()) return; if (!this.busy) this.begin(); });
    tap('gnextbtn', () => this.nextWorld());
    tap('gfresh', () => { if (!this.busy) void this.restart(); });
    tap('gagain', () => { void this.restart(); });
    document.getElementById('gworlds')?.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return;
      e.preventDefault(); e.stopPropagation(); this.sfx.unlock();
      void this.jumpTo(parseInt(b.dataset.w!, 10));
    });
    tap('gnew', () => this.hooks.newRoute());
    tap('gfree', () => { this.dom.gwin.classList.remove('show'); this.hooks.setPaused(false); });
  }

  private fmt(t: number) {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
  }

  private toast(html: string, ms = 1600) {
    const t = this.dom.gtoast;
    t.innerHTML = html;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout((t as unknown as { _h: number })._h);
    (t as unknown as { _h: number })._h = window.setTimeout(() => t.classList.remove('show'), ms);
  }

  // ---------------------------------------------------------------- worlds (Challenge+)
  get worldDef(): WorldDef | null { return this.plus ? this.plus.worlds[this.world] : null; }
  /** hazards present in this world → lives HUD and shooting */
  get armed() { const h = this.worldDef?.hz; return this.duel || !!h && (h.fire > 0 || h.hunters > 0 || h.turrets > 0 || h.rain > 0); }

  private loadWorld(w: number, prep: WorldPrep) {
    for (const g of this.gates) {
      this.group.remove(g.group);
      g.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && m.geometry !== this.beamGeo && !(m.geometry instanceof THREE.TubeGeometry)) m.geometry.dispose(); const mat = m.material as THREE.Material | undefined; if (mat) { (mat as THREE.SpriteMaterial).map?.dispose(); mat.dispose(); } });
    }
    this.world = w;
    this.route = prep.route;
    this.gates = prep.gates.map((d) => this.buildGate(d));
    this.startPos = prep.start;
    this.fire?.dispose();
    this.fire = null;
    const hz = this.plus!.worlds[w].hz;
    if (hz.fire > 0 || hz.hunters > 0 || hz.turrets > 0 || hz.rain > 0) { this.fire = new Fireballs(this.gates, prep.start, this.seed + w * 101, hz); this.group.add(this.fire.group); }
    this.plasma?.clear();
    this.gust.set(0, 0, 0);
    this.dom.ghud.classList.toggle('w2', this.armed);
    this.dom.gwind?.classList.remove('on');
  }

  private async goWorld(w: number, carry = false) {
    this.busy = true;
    try { this.loadWorld(w, await this.plus!.prepare(w, carry)); } finally { this.busy = false; }
  }

  /** campaign state to carry across a page switch (Hong Kong finale) */
  exportRun(baseSeed: number): RunState {
    return { time: this.time, penalty: this.penalty, hits: this.hits, penaltyMinutes: this.penaltyMinutes, stretchTimes: this.stretchTimes, startWorld: this.startWorld, worldT0: this.time + this.penalty, baseSeed, ghost: this.ghostUsed };
  }

  /** continue a carried campaign: straight into the countdown of this world */
  importRun(_s: RunState) {
    // the world's own save game was restored by reset(); arriving from world 9 starts right away
    this.begin();
  }


  /** pick the world to start from (start screen) */
  async selectWorld(w: number) {
    if (!this.plus || this.busy || this.running) return;
    await this.jumpTo(w, true);
  }

  refreshWorlds() { this.renderWorldPicker(); }

  private renderWorldPicker() {
    if (!this.plus) return;
    const html = this.plus.worlds.map((d, i) => {
      const sv = this.progress?.get(i);
      const st = sv && sv.gate > 0 ? `<small>${sv.gate}/${d.gates ?? GATE_COUNT}</small>` : sv && sv.done ? '<small>✓</small>' : '';
      return `<button data-w="${i}" class="${i === this.world ? 'sel' : ''}${sv?.done ? ' done' : ''}" title="${d.name}">${i + 1}${st}</button>`;
    }).join('');
    this.dom.gworlds.innerHTML = html;
    this.dom.gworlds.style.gridTemplateColumns = `repeat(${this.plus.worlds.length > 10 ? 7 : 10}, 1fr)`;
    const set = document.getElementById('setworlds');
    if (set) set.innerHTML = html;
    const d = this.plus.worlds[this.world];
    this.dom.gworldinfo.innerHTML = `<b>Welt ${this.world + 1} · ${d.name}</b> – ${d.intro}`;
  }

  /** teleport to the start, facing gate 1 (duel: shifted sideways) */
  private toStart() {
    const s = this.startPos, g1 = this.gates[0];
    const hd = Math.hypot(g1.x - s.x, g1.z - s.z);
    const yaw = Math.atan2(-(g1.x - s.x), -(g1.z - s.z));
    const rx = Math.cos(yaw) * this.startSide, rz = -Math.sin(yaw) * this.startSide;
    this.hooks.teleport(s.x + rx, s.y, s.z + rz, yaw, Math.max(-0.5, Math.min(0.5, Math.atan2(g1.y - s.y, hd))));
  }

  private worldDone() {
    const P = this.plus!;
    this.running = false;
    this.finished = true;
    this.hooks.setPaused(true);
    this.sfx.win();
    const total = this.time + this.penalty;
    const rec = this.recordDone(total);
    const nd = P.worlds[this.world + 1];
    this.dom.gnexttitle.innerHTML = `WELT ${this.world + 1} <b>GESCHAFFT</b>`;
    this.dom.gnexttime.textContent = this.fmt(total);
    const note = P.leaveNote?.(this.world);
    this.dom.gnextinfo.innerHTML = `${rec}<br>${note ? note + '<br>' : ''}Weiter in <b>Welt ${nd.n} · ${nd.name}</b>: ${nd.intro}<br>` +
      `Jeder Treffer kostet ein Leben. Du hast <b>${P.lives} Leben</b>; sind alle weg, gibt es eine <b class="pen">Strafminute (+60 s)</b> und die Leben füllen sich wieder auf.<br>` +
      `<span class="dim">Rechts tippen = Plasma schießen. In den Einstellungen kannst du jederzeit zwischen den Welten springen – der Spielstand bleibt erhalten.</span>`;
    this.dom.gnextbtn.textContent = P.leaveLabel?.(this.world) || `Weiter zu Welt ${nd.n}`;
    this.dom.gnext.classList.add('show');
    this.trail.count = 0;
    for (const s of this.signs) s.visible = false;
    this.onEvent?.({ type: 'world', world: this.world + 1 });
  }

  /** world completed: count it, keep the best time, and start the next visit of this world fresh */
  private recordDone(total: number): string {
    if (!this.progress || this.duel) return '';
    const sv = this.progress.get(this.world);
    const valid = !this.ghostUsed;
    const record = valid && (sv.best === null || total < sv.best);
    this.progress.set(this.world, { ...freshSave(this.plus!.lives), done: sv.done + 1, best: record ? total : sv.best, last: total });
    this.renderWorldPicker();
    const sum = this.campaignSum();
    return (!valid ? 'Ghost-Modus genutzt – keine Bestzeit-Wertung' : record ? '<b class="rec">Neue Bestzeit für diese Welt!</b>' : `Bestzeit dieser Welt: ${this.fmt(sv.best!)}`) +
      ` · <span class="dim">${sum.n} von 10 Welten geschafft${sum.n ? `, Summe der Bestzeiten ${this.fmt(sum.t)}` : ''}</span>`;
  }

  private campaignSum() {
    let n = 0, t = 0;
    for (let w = 0; w < this.plus!.worlds.length; w++) { const b = this.progress!.get(w).best; if (b !== null) { n++; t += b; } }
    return { n, t };
  }

  /** store the state of the current world (no saving in duels) */
  save() {
    if (!this.progress || this.duel || this.finished) return;
    const sv = this.progress.get(this.world);
    if (this.current === 0 && this.time === 0 && sv.gate === 0) return;
    this.progress.set(this.world, { ...sv, gate: this.current, time: this.time, penalty: this.penalty, lives: this.lives, hits: this.hits, pm: this.penaltyMinutes });
  }

  /** settings: jump to any world; the current one is saved and the other resumes where you left it */
  async jumpTo(w: number, force = false) {
    if (!this.plus || this.busy || (this.duel && !force)) return;
    this.save();
    this.running = false; this.countdown = -1;
    this.hooks.setPaused(true);
    this.dom.gcount.classList.remove('show');
    this.dom.gnext.classList.remove('show');
    this.dom.gwin.classList.remove('show');
    this.startWorld = w;
    this.renderWorldPicker();
    this.dom.gstartbtn.textContent = 'Welt wird gebaut …';
    this.dom.gstart.classList.add('show');
    await this.goWorld(w);
    this.reset();
  }

  /** go on to the next world (button / test hook) */
  async nextWorld() {
    if (!this.plus || this.busy || this.world + 1 >= this.plus.worlds.length) return;
    this.dom.gnextbtn.textContent = 'Welt wird gebaut …';
    await this.goWorld(this.world + 1, true);
    this.dom.gnext.classList.remove('show');
    this.startWorld = this.world;
    this.reset();
    this.begin();
  }

  /** lose a life (fireball, enemy bolt); returns false while invulnerable */
  damage(msg = 'Getroffen!'): boolean {
    if (!this.plus || this.invuln > 0 || !this.running) return false;
    this.hits++;
    this.lives--;
    this.invuln = 1.2;
    this.sfx.hit();
    this.dom.ghit.classList.remove('on'); void this.dom.ghit.offsetWidth; this.dom.ghit.classList.add('on');
    if (this.lives <= 0) {
      this.penalty += 60;
      this.penaltyMinutes++;
      this.lives = this.plus.lives;
      this.sfx.penaltyMin();
      this.toast('<span class="pen">🔥 Alle Leben weg – STRAFMINUTE +60 s</span>', 2800);
    } else this.toast(`<span class="pen">🔥 ${msg}</span> Noch <b>${this.lives}</b> Leben`);
    this.onEvent?.({ type: 'hit', lives: this.lives });
    this.save();
    return true;
  }

  private onHit(b: Parameters<Fireballs['pop']>[0]) {
    if (this.invuln > 0) return;
    this.fire!.pop(b);
    this.damage();
  }

  /** tap: fire a plasma bolt along the view direction */
  shoot(): boolean {
    if (!this.plasma || !this.running || !this.armed || this.shotCd > 0) return false;
    this.shotCd = 0.32;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const pos = new THREE.Vector3(this.camera.position.x + this.group.position.x * -1, this.camera.position.y, this.camera.position.z + this.group.position.z * -1).addScaledVector(dir, 6);
    const b = this.plasma.fire(pos, dir, true, this.velW.clone().multiplyScalar(0.6));
    this.sfx.shot();
    this.onEvent?.({ type: 'shot', pos: b.pos.clone(), vel: b.vel.clone(), id: b.id });
    return true;
  }

  // ---------------------------------------------------------------- flow
  /** run again from the chosen start world */
  async restart() {
    if (this.progress && !this.duel) { const sv = this.progress.get(this.world); this.progress.set(this.world, { ...freshSave(this.plus!.lives), done: sv.done, best: sv.best, last: sv.last }); }
    this.reset();
    if (!this.duel) this.begin();
  }

  reset() {
    if (this.plus) {
      this.lives = this.plus.lives; this.hits = 0; this.penaltyMinutes = 0; this.worldTimes = []; this.invuln = 0;
      this.stretchTimes = []; this.worldT0 = 0;
      this.dom.gnext.classList.remove('show');
      this.dom.gstartbtn.textContent = 'Start';
      this.plasma?.clear();
      this.renderWorldPicker();
    }
    this.current = 0; this.time = 0; this.penalty = 0; this.running = false; this.finished = false; this.ghostUsed = false; this.countdown = -1;
    for (const g of this.gates) { g.split = undefined; this.setState(g, 'idle'); }
    const sv = this.progress && !this.duel ? this.progress.get(this.world) : null;
    if (sv && sv.gate > 0 && sv.gate < this.gates.length) {
      // resume: earlier gates count as passed, stand at the last passed gate facing the next one
      this.time = sv.time; this.penalty = sv.penalty; this.lives = sv.lives; this.hits = sv.hits; this.penaltyMinutes = sv.pm;
      for (let i = 0; i < sv.gate; i++) { this.gates[i].split = this.time + this.penalty; this.setState(this.gates[i], 'passed'); }
      this.activate(sv.gate);
      const p = this.prevPoint(), g = this.gates[sv.gate];
      const yaw = Math.atan2(-(g.x - p.x), -(g.z - p.z));
      this.hooks.teleport(p.x + Math.sin(yaw) * 30, p.y, p.z + Math.cos(yaw) * 30, yaw, Math.max(-0.6, Math.min(0.6, Math.atan2(g.y - p.y, Math.hypot(g.x - p.x, g.z - p.z)))));
      this.dom.gstartbtn.textContent = `Weiter ab Tor ${sv.gate + 1}`;
    } else {
      this.activate(0);
      this.toStart();
    }
    this.hooks.setPaused(true);
    this.dom.gwin.classList.remove('show');
    this.dom.gstart.classList.add('show');
    let best: string | null = null;
    try { best = localStorage.getItem(this.seedKey); } catch { /* private mode */ }
    if (this.plus) { const b = this.progress?.get(this.world).best; best = b != null && !this.duel ? String(b) : null; }
    this.dom.gbest.textContent = best ? `Bestzeit ${this.plus ? 'in dieser Welt' : 'auf dieser Strecke'}: ${this.fmt(parseFloat(best))}` : '';
    if (this.plus && !this.duel) this.dom.gfresh.style.display = sv && sv.gate > 0 ? '' : 'none';
    this.updateHud();
  }

  /** test hook */
  skipCountdown() { this.countdown = 0.001; }

  begin() {
    this.dom.gstart.classList.remove('show');
    this.dom.gwin.classList.remove('show');
    this.countdown = 3.0;
    this.sfx.count(false);
  }

  private activate(k: number) {
    this.current = k;
    this.gates.forEach((g, i) => { if (g.state !== 'passed') this.setState(g, i === k ? 'active' : i === k + 1 ? 'next' : 'idle'); });
    this.buildSigns();
    this.buildTrail();
  }

  private prevPoint(): THREE.Vector3 {
    const p = this.current > 0 ? this.gates[this.current - 1] : null;
    return p ? new THREE.Vector3(p.x, p.y, p.z) : new THREE.Vector3(this.startPos.x, this.startPos.y, this.startPos.z);
  }

  private buildSigns() {
    for (const s of this.signs) { this.group.remove(s); (s.material as THREE.MeshBasicMaterial).map?.dispose(); (s.material as THREE.Material).dispose(); }
    this.signs = [];
    const g = this.gates[this.current];
    if (!g) return;
    const a = this.prevPoint(), b = new THREE.Vector3(g.x, g.y, g.z);
    const dir = b.clone().sub(a); dir.y = 0;
    const len = dir.length();
    if (len < 200) return;
    dir.normalize();
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const nSigns = Math.max(2, Math.min(7, Math.floor(len / 900)));
    for (const t of Array.from({ length: nSigns }, (_, i) => 0.18 + (0.7 * i) / Math.max(1, nSigns - 1))) {
      const base = a.clone().lerp(b, t);
      for (const side of [1, -1]) {
        const p = base.clone().addScaledVector(right, side * 34);
        p.y = Math.max(p.y, 14) + 6;
        if (this.route && !this.route.clear(p.x, p.y, p.z, 14, 8, 3)) continue;
        const to = b.clone().sub(p);
        const ang = Math.atan2(to.dot(right), to.clone().setY(0).dot(dir));
        const tex = signTexture(g.i, ang, to.length(), b.y - p.y, g.title);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 13), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }));
        m.position.copy(p);
        m.rotation.y = Math.atan2(-dir.x, -dir.z); // faces the arriving pilot
        m.userData.world = p.clone();
        this.group.add(m);
        this.signs.push(m);
        break;
      }
    }
  }

  private buildTrail() {
    this.trailPts = [];
    const g = this.gates[this.current];
    if (!g) { this.trail.count = 0; return; }
    const a = this.prevPoint(), b = new THREE.Vector3(g.x, g.y, g.z);
    const len = a.distanceTo(b);
    const n = Math.min(119, Math.floor(len / 20));
    for (let k = 1; k < n; k++) {
      const p = a.clone().lerp(b, k / n);
      if (this.route && !this.route.clear(p.x, p.y, p.z, 1, 1, 2)) continue;
      this.trailPts.push(p);
    }
  }

  respawn() {
    if (!this.running) return;
    const p = this.prevPoint();
    const g = this.gates[this.current];
    const yaw = Math.atan2(-(g.x - p.x), -(g.z - p.z));
    const pitch = Math.atan2(g.y - p.y, Math.hypot(g.x - p.x, g.z - p.z));
    // stand a little behind the last gate
    const back = this.current > 0 ? 30 : 0;
    this.hooks.teleport(p.x + Math.sin(yaw) * back, p.y, p.z + Math.cos(yaw) * back, yaw, Math.max(-0.6, Math.min(0.6, pitch)));
    this.penalty += 5;
    this.toast('↺ Zurück zum letzten Tor <span class="pen">+5 s</span>');
  }

  private pass(k: number) {
    const g = this.gates[k];
    g.split = this.time + this.penalty;
    this.setState(g, 'passed');
    this.burst(g);
    this.dom.gflash.classList.remove('on'); void this.dom.gflash.offsetWidth; this.dom.gflash.classList.add('on');
    this.onEvent?.({ type: 'gate', k, world: this.world });
    if (k === this.gates.length - 1) { if (this.plus && !this.duel && this.world + 1 < this.plus.worlds.length) this.worldDone(); else this.finish(); return; }
    const prevSplit = k ? this.gates[k - 1].split! : this.worldT0;
    if ((k + 1) % Math.max(3, Math.round(this.gates.length / 3)) === 0) { this.sfx.checkpoint(); this.toast(`<b>Checkpoint ${k + 1}/${this.gates.length}</b> · ${this.fmt(g.split)}`, 2200); }
    else { this.sfx.gate(k); this.toast(`<b>Tor ${g.i}</b> ✓ <span class="split">+${(g.split - prevSplit).toFixed(1)} s</span> · nächstes: ${this.gates[k + 1].title ?? GATE_LABEL[this.gates[k + 1].type]}`); }
    this.activate(k + 1);
    this.save();
  }

  private burst(g: Gate) {
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.passed, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const m = new THREE.Mesh(g.frame.geometry, mat);
    m.position.set(g.x, g.y, g.z);
    m.rotation.y = g.group.rotation.y;
    m.userData.world = new THREE.Vector3(g.x, g.y, g.z);
    this.group.add(m);
    this.bursts.push({ mesh: m, t: 0 });
  }

  private finish() {
    this.running = false; this.finished = true;
    this.sfx.win();
    const total = this.time + this.penalty;
    this.hooks.setPaused(true);
    let best = Infinity;
    try { best = parseFloat(localStorage.getItem(this.seedKey) ?? 'Infinity'); } catch { /* */ }
    const valid = !this.ghostUsed && !this.plus;
    const record = valid && total < best;
    if (record) { try { localStorage.setItem(this.seedKey, String(total)); } catch { /* */ } }
    this.dom.gwintime.textContent = this.fmt(total);
    const recLine = this.plus ? this.recordDone(total) : '';
    const wl = this.plus ? (this.duel ? '' : this.plus.worlds.map((d, i) => { const b = this.progress!.get(i).best; return `W${i + 1}: ${b === null ? '–' : this.fmt(b)}`; }).join(' · ') + '<br>') +
      `Treffer: ${this.hits}${this.penaltyMinutes ? ` · <span class="pen">${this.penaltyMinutes} Strafminute${this.penaltyMinutes > 1 ? 'n' : ''}</span>` : ''}<br>${recLine ? recLine + '<br>' : ''}` : '';
    this.onEvent?.({ type: 'finish', total });
    this.dom.gwininfo.innerHTML = wl + `Alle ${this.gates.length} Tore${this.penalty ? ` · inkl. ${this.penalty} s Strafzeit` : ''}` +
      (this.plus ? '' : '<br>' + (!valid ? 'Ghost-Modus genutzt – keine Bestzeit-Wertung' : record ? '<b class="rec">Neue Bestzeit!</b>' : isFinite(best) ? `Bestzeit: ${this.fmt(best)}` : ''));
    this.dom.gsplits.innerHTML = this.gates.map((g, i) => `<span><em>${i + 1}</em>${this.fmt(g.split!)}</span>`).join('');
    this.dom.gwin.classList.add('show');
    this.trail.count = 0;
    for (const s of this.signs) s.visible = false;
  }

  private updateHud() {
    const k = Math.min(this.current + 1, this.gates.length), N = this.gates.length;
    this.dom.gnum.innerHTML = (this.plus ? `<span class="gw">WELT ${this.world + 1}</span>` : '') + (this.finished ? `<b>${N}</b> / ${N} ✓` : `TOR <b>${k}</b> / ${N}`);
    if (this.plus && this.world >= 1) {
      const L = this.plus.lives, h = `${'<i></i>'.repeat(Math.max(0, this.lives))}${'<i class="x"></i>'.repeat(Math.max(0, L - this.lives))}`;
      if (this.dom.glives.dataset.h !== h) { this.dom.glives.innerHTML = h; this.dom.glives.dataset.h = h; }
    }
    this.dom.gtime.textContent = this.fmt(this.time + this.penalty);
    (this.dom.gbar.firstElementChild as HTMLElement).style.width = `${(this.gates.filter((g) => g.state === 'passed').length / this.gates.length) * 100}%`;
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, simTime: number, p0: THREE.Vector3, p1: THREE.Vector3, ox: number, oz: number, paused: boolean) {
    this.group.position.set(-ox, 0, -oz);
    // children use world coordinates; the group's offset makes them render-space
    const hz = this.worldDef?.hz;
    if (hz && hz.moving > 0) {
      // wandering gates (from gate 3 on): sideways and up/down around the rest position
      this.gates.forEach((g, i) => {
        if (i < 2 || g.state === 'passed') return;
        const a = hz.moving * g.w * Math.sin(simTime * 0.55 + i * 1.9), v = hz.moving * g.h * 0.6 * Math.sin(simTime * 0.42 + i * 2.7);
        g.x = g.bx + g.nz * a; g.z = g.bz - g.nx * a; g.y = Math.max(g.h + 4, g.by + v);
      });
    }
    for (const g of this.gates) {
      g.group.position.set(g.x, g.y, g.z);
      (g.membrane.material as ShaderMaterialU).uniforms.uTime.value = simTime;
      if (g.state === 'active' || g.state === 'next') {
        // far away gates stay visible: beam and badge keep a minimum size on screen
        const cx = this.camera.position.x - this.group.position.x, cz = this.camera.position.z - this.group.position.z;
        const dist = Math.hypot(g.x - cx, g.z - cz);
        const [core, halo] = g.beam.children as THREE.Mesh[];
        const cr = Math.max(2.2, dist * 0.0024), hr = Math.max(9, dist * 0.0075);
        core.scale.set(cr, 2200, cr); halo.scale.set(hr, 1500, hr);
        const base = g.label.userData.base as number, ls = Math.max(base, dist * (g.state === 'active' ? 0.05 : 0.03));
        g.label.scale.set(g.title ? ls * 1.33 : ls, ls, 1);
        g.label.position.y = g.h + ls * 0.62;
      }
      if (g.beam.visible) for (const b of g.beam.children as THREE.Mesh[]) (b.material as ShaderMaterialU).uniforms.uTime.value = simTime;
    }
    // countdown
    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      this.dom.gcount.textContent = this.countdown > 0 ? String(after) : 'LOS!';
      this.dom.gcount.classList.add('show');
      if (after !== before && this.countdown > 0) this.sfx.count(false);
      if (this.countdown <= 0) {
        this.sfx.count(true);
        this.running = true;
        this.hooks.setPaused(false);
        this.onEvent?.({ type: 'start' });
        setTimeout(() => this.dom.gcount.classList.remove('show'), 700);
      }
    }
    if (this.running && !paused) {
      this.time += dt;
      if (!this.hooks.collisionsOn()) this.ghostUsed = true;
      // gate crossing test against the active gate (segment vs. door rectangle)
      const k = this.current;
      const crossed = (g: Gate) => {
        const s0 = (p0.x - g.x) * g.nx + (p0.z - g.z) * g.nz;
        const s1 = (p1.x - g.x) * g.nx + (p1.z - g.z) * g.nz;
        if (s0 === s1 || s0 * s1 > 0) return false;
        const t = s0 / (s0 - s1);
        const ix = p0.x + (p1.x - p0.x) * t, iy = p0.y + (p1.y - p0.y) * t, iz = p0.z + (p1.z - p0.z) * t;
        const lx = (ix - g.x) * g.nz - (iz - g.z) * g.nx;
        return Math.abs(lx) < g.w && Math.abs(iy - g.y) < g.h;
      };
      if (dt > 0) this.velW.copy(p1).sub(p0).divideScalar(dt);
      this.fitAcc += dt;
      if (this.plus?.ground && this.fitAcc > 0.4) { this.fitAcc = 0; this.fitGates(p1); }
      this.saveAcc += dt;
      if (this.saveAcc > 3) { this.saveAcc = 0; this.save(); }
      this.shotCd = Math.max(0, this.shotCd - dt);
      if (hz && hz.wind > 0) this.updateWind(dt, simTime, hz.wind);
      if (hz?.storm) this.updateStorm(dt);
      if (this.plasma) {
        for (const b of this.plasma.step(dt)) if (b.mine && this.fire) { const n = this.fire.shootAlong(b.prev, b.pos, 3.5); if (n) { b.dead = true; this.sfx.pop(); this.toast(`💥 Feuerball zerstört${n > 1 ? ` ×${n}` : ''}`, 900); } }
      }
      if (this.fire) {
        this.fire.pilot.copy(p1);
        if (p0.distanceToSquared(p1) < 400 * 400) this.fire.pilotVel.copy(this.velW);
        this.fire.current = k;
        this.fire.step(dt);
        this.invuln = Math.max(0, this.invuln - dt);
        // no hit test across teleports (respawn / world change)
        if (this.invuln === 0 && p0.distanceToSquared(p1) < 400 * 400) { const b = this.fire.hit(p0, p1, k); if (b) this.onHit(b); }
      }
      if (k < this.gates.length && crossed(this.gates[k])) this.pass(k);
      else for (let j = k + 1; j < this.gates.length; j++) if (crossed(this.gates[j])) { this.sfx.wrong(); this.toast(`Falsche Reihenfolge – erst <b>Tor ${k + 1}</b>!`); break; }
    }
    this.fire?.render(dt, simTime, this.current);
    this.plasma?.render();
    // pulse the active gate
    const act = this.gates[this.current];
    if (act && act.state === 'active') {
      const s = 1 + 0.035 * Math.sin(simTime * 4);
      act.frame.scale.set(s, s, 1);
    }
    // bursts
    this.bursts = this.bursts.filter((b) => {
      b.t += dt;
      const s = 1 + b.t * 2.2;
      b.mesh.scale.set(s, s, 1);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - b.t * 1.2);
      if (b.t > 0.8) { this.group.remove(b.mesh); (b.mesh.material as THREE.Material).dispose(); return false; }
      return true;
    });
    // trail: pulses that travel toward the gate
    const pts = this.trailOn && !this.finished ? this.trailPts : [];
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < pts.length && n < 120; i++) {
      const w = Math.max(0, Math.sin(i * 0.45 - simTime * 5));
      const s = 1.6 + 2.6 * Math.pow(w, 5);
      m.makeScale(s, s, s).setPosition(pts[i]);
      this.trail.setMatrixAt(n++, m);
    }
    this.trail.count = n;
    this.trail.instanceMatrix.needsUpdate = true;
    this.updateMarker(p1, ox, oz);
    this.updateHud();
  }

  /**
   * Real cities: lift the next gates above whatever the 3D tiles show under and beside them
   * (roofs, towers, hills). Re-checked as you get closer and finer tiles stream in; only ever up.
   */
  fitGates(p: THREE.Vector3) {
    const ground = this.plus!.ground!;
    for (let k = this.current; k < Math.min(this.gates.length, this.current + 4); k++) {
      const g = this.gates[k];
      const d = Math.hypot(g.bx - p.x, g.bz - p.z);
      if (d > 3000 || (g.fitAt !== undefined && d > g.fitAt * 0.6)) continue;
      g.fitAt = d;
      const ux = g.nz, uz = -g.nx;
      let top = -Infinity;
      for (const [a, b] of [[0, 0], [0.9, 0], [-0.9, 0], [0.45, 0], [-0.45, 0], [0, 25], [0, -25]]) {
        const y = ground(g.bx + ux * g.w * a + g.nx * b, g.bz + uz * g.w * a + g.nz * b);
        if (y !== null && y > top) top = y;
      }
      if (!isFinite(top)) continue;
      const need = top + g.h + 10;
      if (need <= g.by) continue;
      const dy = need - g.by;
      g.by += dy; g.y += dy;
      this.fire?.shiftSeg(k, dy);
      if (k === this.current) { this.buildTrail(); this.buildSigns(); }
    }
  }

  private updateWind(dt: number, t: number, peak: number) {
    // gusts come and go (~every 9 s) from a slowly turning direction
    const s = Math.max(0, Math.sin(t * 0.7) * 1.3 - 0.3) * Math.max(0, Math.sin(t * 0.23 + 1));
    const ang = t * 0.11 + Math.sin(t * 0.05) * 2;
    this.gust.set(Math.cos(ang) * peak * s, 0, Math.sin(ang) * peak * s);
    this.plus!.drift(this.gust.x * dt, 0, this.gust.z * dt);
    const on = s > 0.35;
    this.dom.gwind.classList.toggle('on', on);
    if (on) {
      const cam = this.gust.clone().normalize().transformDirection(this.camera.matrixWorldInverse);
      (this.dom.gwind.firstElementChild as HTMLElement).style.transform = `rotate(${Math.atan2(cam.z, cam.x)}rad)`;
    }
  }

  private updateStorm(dt: number) {
    this.stormT -= dt;
    if (this.stormT > 0) return;
    this.stormT = 4 + Math.random() * 7;
    const f = this.dom.gstorm;
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    setTimeout(() => this.sfx.thunder(), 250 + Math.random() * 900);
  }

  private updateMarker(p: THREE.Vector3, ox: number, oz: number) {
    const mk = this.dom.gmark;
    const g = this.gates[this.current];
    if (!g || this.finished || this.dom.gstart.classList.contains('show')) { mk.style.display = 'none'; return; }
    mk.style.display = '';
    const rel = this.tmp.set(g.x - ox, g.y, g.z - oz);
    const camSpace = rel.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const ndc = rel.clone().project(this.camera);
    const W = window.innerWidth, H = window.innerHeight;
    const dist = Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z);
    const dy = g.y - p.y;
    this.dom.gmarkn.textContent = String(g.i);
    this.dom.gmarkd.innerHTML = (g.title ? `<b>${g.title}</b><br>` : '') + `${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}${Math.abs(dy) > 25 ? ` <span>${dy > 0 ? '▲' : '▼'} ${Math.round(Math.abs(dy))}</span>` : ''}`;
    const inFront = camSpace.z < 0;
    const onScreen = inFront && Math.abs(ndc.x) < 0.9 && Math.abs(ndc.y) < 0.82;
    let x: number, y: number;
    if (onScreen) {
      x = (ndc.x * 0.5 + 0.5) * W; y = (-ndc.y * 0.5 + 0.5) * H;
      mk.classList.remove('edge');
    } else {
      let ax = camSpace.x, ay = camSpace.y;
      if (!inFront && Math.hypot(ax, ay) < 1e-3) ay = -1;
      const ang = Math.atan2(-ay, ax);
      const rx = W * 0.42, ry = H * 0.38;
      x = W / 2 + Math.cos(ang) * rx; y = H / 2 + Math.sin(ang) * ry;
      mk.classList.add('edge');
      (mk.querySelector('.arrow') as HTMLElement).style.transform = `rotate(${ang}rad)`;
    }
    mk.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && m.geometry !== this.beamGeo) m.geometry.dispose(); const mat = m.material as THREE.Material | undefined; if (mat) { (mat as THREE.SpriteMaterial).map?.dispose(); mat.dispose(); } });
    this.beamGeo.dispose();
    this.fire = null;
    document.getElementById('ghud')?.parentElement?.remove();
  }
}

type ShaderMaterialU = THREE.ShaderMaterial;
