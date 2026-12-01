/**
 * Shared frame for the City-Tour interludes (ship voyage, ICE ride): own scene and camera drawn
 * with the game's renderer, a HUD with the route, drag-to-look camera with cinematic shots when
 * idle, time-lapse, skip, and a little WebAudio.
 */
import * as THREE from 'three';
import type { Leg } from '../city/tour';

export interface Shot { name: string; pos(t: number): THREE.Vector3; look(t: number): THREE.Vector3 }

export abstract class Interlude {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.5, 20000);
  /** 0 … 1 along the trip */
  p = 0;
  speed = 1;
  done = false;
  protected t = 0;
  protected el: HTMLDivElement;
  protected dom: Record<string, HTMLElement> = {};
  protected audio: AudioContext | null = null;
  protected master: GainNode | null = null;
  protected shots: Shot[] = [];
  private shot = 0;
  private shotT = 0;
  private manual = { yaw: 0, pitch: 0.25, dist: 1, idle: 99, on: false };
  private drag: { id: number; x: number; y: number } | null = null;
  private resolve: (() => void) | null = null;
  private last = 0;
  private finishing = 0;
  /** base length of the interlude (s at speed 1) */
  protected duration = 42;
  /** false: the subclass advances p itself (train: speed-driven) */
  protected autoProgress = true;

  constructor(protected renderer: THREE.WebGLRenderer, protected leg: Leg, title: string, icon: string) {
    const el = document.createElement('div');
    el.id = 'sim';
    el.innerHTML = `
      <div class="sim-top glass">
        <div class="sim-title"><span class="sim-ico">${icon}</span>${title}</div>
        <div class="sim-route"><span>${leg.from}</span><div class="sim-bar"><i></i><b></b></div><span>${leg.to}</span></div>
        <div class="sim-stats" id="simstats"></div>
      </div>
      <div class="sim-big" id="simbig"></div>
      <div class="sim-toast" id="simtoast"></div>
      <div class="sim-btns">
        <button id="sim-cam" class="glass">🎥</button>
        <button id="sim-ff" class="glass">⏩ ×1</button>
        <button id="sim-extra" class="glass" style="display:none"></button>
        <button id="sim-skip" class="glass">Überspringen ›</button>
      </div>
      <div class="sim-hint" id="simhint">Ziehen = umschauen</div>
      <div class="sim-fade" id="simfade"></div>`;
    document.body.appendChild(el);
    this.el = el;
    for (const id of ['simstats', 'simbig', 'simtoast', 'sim-cam', 'sim-ff', 'sim-extra', 'sim-skip', 'simfade', 'simhint']) this.dom[id] = document.getElementById(id)!;
    const tap = (id: string, fn: () => void) => this.dom[id].addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.unlockAudio(); fn(); });
    tap('sim-cam', () => { this.manual.on = false; this.shot = (this.shot + 1) % this.shots.length; this.shotT = 0; this.toast(`Kamera: ${this.shots[this.shot].name}`); });
    tap('sim-ff', () => { this.speed = this.speed === 1 ? 4 : this.speed === 4 ? 10 : 1; this.dom['sim-ff'].textContent = `⏩ ×${this.speed}`; });
    tap('sim-skip', () => this.finish());
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    this.scene.fog = new THREE.Fog(0x8899aa, 500, 9000);
  }

  protected extraButton(label: string, fn: () => void) {
    const b = this.dom['sim-extra'];
    b.style.display = ''; b.textContent = label;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.unlockAudio(); fn(); });
  }

  private down = (e: PointerEvent) => { this.unlockAudio(); if (this.drag) return; this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.dom.simhint.style.opacity = '0'; };
  private move = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    if (!this.manual.on) { this.manual.on = true; const s = this.shots[this.shot]; const d = s.pos(this.t).sub(s.look(this.t)); this.manual.yaw = Math.atan2(d.x, d.z); this.manual.pitch = Math.asin(THREE.MathUtils.clamp(d.y / d.length(), -0.2, 1.2)); this.manual.dist = d.length(); }
    this.manual.yaw -= (e.clientX - this.drag.x) * 0.006;
    this.manual.pitch = THREE.MathUtils.clamp(this.manual.pitch + (e.clientY - this.drag.y) * 0.004, -0.05, 1.3);
    this.drag.x = e.clientX; this.drag.y = e.clientY;
    this.manual.idle = 0;
  };
  private up = (e: PointerEvent) => { if (this.drag?.id === e.pointerId) this.drag = null; };

  protected unlockAudio() {
    if (this.audio) { void this.audio.resume(); return; }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audio = new AC();
      this.master = this.audio.createGain(); this.master.gain.value = 0.9; this.master.connect(this.audio.destination);
      this.onAudio(this.audio, this.master);
    } catch { /* no audio */ }
  }
  /** start ambient sound (sea / rails) */
  protected onAudio(_ac: AudioContext, _out: GainNode) { /* */ }

  protected noise(ac: AudioContext, brown = true) {
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = brown ? (last + 0.02 * w) / 1.02 : w; d[i] = brown ? last * 3.5 : w; }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; return src;
  }

  protected toast(html: string, ms = 2200) {
    const t = this.dom.simtoast;
    t.innerHTML = html; t.classList.add('show');
    clearTimeout((t as unknown as { _h: number })._h);
    (t as unknown as { _h: number })._h = window.setTimeout(() => t.classList.remove('show'), ms);
  }

  /** big centre text (arrival etc.) */
  protected big(html: string) { this.dom.simbig.innerHTML = html; this.dom.simbig.classList.toggle('show', !!html); }

  play(): Promise<void> {
    return new Promise((res) => {
      this.resolve = res;
      this.last = performance.now();
      const loop = (now: number) => {
        if (this.done) return;
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.frame(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
  }

  finish() {
    if (this.finishing) return;
    this.finishing = performance.now();
    this.dom.simfade.classList.add('on');
    this.onFinish();
    window.setTimeout(() => this.close(), 700);
  }
  protected onFinish() { /* */ }

  private close() {
    this.done = true;
    try { void this.audio?.close(); } catch { /* */ }
    this.el.remove();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }); });
    this.resolve?.();
  }

  private frame(dt: number) {
    const sdt = dt * this.speed;
    this.t += sdt;
    if (this.autoProgress) {
      if (!this.finishing) this.p = Math.min(1, this.p + sdt / this.duration);
      if (this.p >= 1 && !this.finishing) this.finish();
    }
    this.update(sdt, dt);
    // camera: user orbit or cinematic shot
    const s = this.shots[this.shot];
    this.manual.idle += dt;
    if (this.manual.on && this.manual.idle > 6) { this.manual.on = false; this.shotT = 0; }
    if (!this.manual.on) {
      this.shotT += dt;
      if (this.shotT > 8) { this.shot = (this.shot + 1) % this.shots.length; this.shotT = 0; }
      this.camera.position.copy(s.pos(this.t));
      this.camera.lookAt(s.look(this.t));
    } else {
      const c = s.look(this.t), m = this.manual;
      this.camera.position.set(c.x + Math.sin(m.yaw) * Math.cos(m.pitch) * m.dist, c.y + Math.sin(m.pitch) * m.dist, c.z + Math.cos(m.yaw) * Math.cos(m.pitch) * m.dist);
      this.camera.lookAt(c);
    }
    this.afterCamera();
    const w = window.innerWidth, h = window.innerHeight;
    if (this.camera.aspect !== w / h) { this.camera.aspect = w / h; this.camera.fov = w > h ? 50 : 68; this.camera.updateProjectionMatrix(); }
    this.renderer.render(this.scene, this.camera);
    (this.el.querySelector('.sim-bar i') as HTMLElement).style.width = `${(this.p * 100).toFixed(2)}%`;
    (this.el.querySelector('.sim-bar b') as HTMLElement).style.left = `${(this.p * 100).toFixed(2)}%`;
  }

  /** simulation step; sdt = scaled (time-lapse) seconds */
  protected abstract update(sdt: number, dt: number): void;
  protected afterCamera() { /* */ }
}

export const fmtDE = (n: number, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

/** canvas texture helper */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return t;
}
