/**
 * Hazards for Challenge+ worlds 2–10 (all fireballs, all instanced):
 *  - patrols swing across the flight line between two gates and sweep across gate openings
 *  - hunters wake up when you reach their stretch and chase you (slower than full speed)
 *  - turret drones next to the course fire aimed fireballs at you
 *  - fire rain falls from the sky ahead of you
 * Touching any of them costs a life. Your own plasma shots (tap) destroy them.
 */
import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { GateDef } from './route';
import type { Hazards } from './worlds';
import { patchMaterial } from '../world/shared';

type Kind = 'patrol' | 'hunter' | 'shot';
export interface Ball {
  kind: Kind;
  seg: number;                     // index of the gate this ball guards the approach to
  c: THREE.Vector3;                // centre of motion (world)
  u: THREE.Vector3;                // horizontal swing axis (across the flight line)
  f: THREE.Vector3;                // along the flight line
  a: number; b: number; d: number; // swing amplitudes: across, vertical, along
  w: number; ph: number; ph2: number;
  r: number;                       // radius
  pos: THREE.Vector3;
  hist: THREE.Vector3[];
  down: number;                    // seconds until it reappears after a hit (0 = alive)
  vel?: THREE.Vector3;             // hunters / shots
  life?: number;                   // shots: seconds left
  awake?: boolean;                 // hunters
}
interface Turret { seg: number; pos: THREE.Vector3; cd: number; ph: number }

const coreVert = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying float vSeed;
void main(){
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  vSeed = instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.017;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const coreFrag = /* glsl */ `
uniform float uTime, uGlow; varying vec3 vN; varying vec3 vV; varying float vSeed;
void main(){
  float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  float flick = 0.85 + 0.15 * sin(uTime * 23.0 + vSeed * 40.0) * sin(uTime * 9.0 + vSeed * 11.0);
  vec3 hot = vec3(1.0, 0.95, 0.75), mid = vec3(1.0, 0.55, 0.12), rim = vec3(0.9, 0.12, 0.02);
  vec3 col = uGlow > 0.5 ? mix(rim, mid, pow(f, 1.5)) : mix(mix(rim, mid, smoothstep(0.0, 0.5, f)), hot, smoothstep(0.55, 1.0, f));
  float a = uGlow > 0.5 ? pow(f, 2.2) * 0.75 : 1.0;
  gl_FragColor = vec4(col * flick * (uGlow > 0.5 ? 1.3 : 1.6), a);
}`;

export class Fireballs {
  readonly group = new THREE.Group();
  balls: Ball[] = [];
  turrets: Turret[] = [];
  private core: THREE.InstancedMesh;
  private glow: THREE.InstancedMesh;
  private trail: THREE.InstancedMesh;
  private tBody: THREE.InstancedMesh | null = null;
  private tEye: THREE.InstancedMesh | null = null;
  private pops: { mesh: THREE.Mesh; t: number }[] = [];
  private t = 0;
  private rainAcc = 0;
  private rng: Rng;
  private m = new THREE.Matrix4();
  private q = new THREE.Vector3();
  private v = new THREE.Vector3();
  /** set by the owner each frame: pilot position (world) and velocity */
  readonly pilot = new THREE.Vector3();
  readonly pilotVel = new THREE.Vector3();
  current = 0;
  static readonly TRAIL = 7;
  static readonly MAX_SHOTS = 90;

  constructor(gates: GateDef[], start: { x: number; y: number; z: number }, seed: number, private hz: Hazards = { fire: 1, speed: 1, hunters: 0, turrets: 0, rain: 0, wind: 0, moving: 0, storm: false }) {
    const rng = (this.rng = new Rng(seed * 31 + 7));
    let prev = new THREE.Vector3(start.x, start.y, start.z);
    let turretAcc = 0, hunterAcc = 0;
    gates.forEach((g, k) => {
      const gp = new THREE.Vector3(g.x, g.y, g.z);
      const f = gp.clone().sub(prev); f.y = 0;
      const len = f.length();
      f.normalize();
      const u = new THREE.Vector3(-f.z, 0, f.x);
      const sp = hz.speed;
      // patrols: difficulty ramps up along the course
      // long stretches (City-Tour XL) get proportionally more
      const n = Math.round((k < 4 ? 1 : k < 15 ? 2 : 3) * hz.fire * Math.min(5, Math.max(1, len / 700)));
      for (let i = 0; i < n; i++) {
        const t = 0.22 + (0.55 * (i + rng.next())) / n;
        const c = prev.clone().lerp(gp, t);
        c.y = Math.max(c.y, 25);
        this.add('patrol', k, c, u, f, 45 + rng.next() * 55, 10 + rng.next() * 25, Math.min(40, len * 0.06), (0.55 + rng.next() * 0.55) * sp, rng, 5.5 + rng.next() * 2.5);
      }
      // a gate guard that sweeps across the opening (from gate 3 on)
      if (k >= 2 && hz.fire > 0) {
        const gn = new THREE.Vector3(g.nx, 0, g.nz);
        const gu = new THREE.Vector3(-g.nz, 0, g.nx);
        const c = gp.clone().addScaledVector(gn, -28 - rng.next() * 20);
        this.add('patrol', k, c, gu, gn, g.w * 1.25, g.h * 0.45, 4, (0.7 + rng.next() * 0.5) * sp, rng, 6.5);
      }
      // hunters wait halfway along the stretch (from gate 5 on)
      if (k >= 4 && hz.hunters > 0) {
        hunterAcc += hz.hunters * 0.5;
        while (hunterAcc >= 1) {
          hunterAcc -= 1;
          const c = prev.clone().lerp(gp, 0.45 + rng.next() * 0.3).addScaledVector(u, (rng.next() - 0.5) * 160);
          c.y = Math.max(c.y + 30 + rng.next() * 40, 40);
          this.add('hunter', k, c, u, f, 0, 0, 0, 0, rng, 6.5);
        }
      }
      // turret drones beside the stretch (from gate 4 on)
      if (k >= 3 && hz.turrets > 0) {
        turretAcc += hz.turrets * 0.4;
        while (turretAcc >= 1) {
          turretAcc -= 1;
          const side = rng.next() < 0.5 ? -1 : 1;
          const pos = prev.clone().lerp(gp, 0.55 + rng.next() * 0.3).addScaledVector(u, side * (70 + rng.next() * 50));
          pos.y = Math.max(pos.y + 25 + rng.next() * 30, 40);
          this.turrets.push({ seg: k, pos, cd: 1 + rng.next() * 2, ph: rng.next() * 6 });
        }
      }
      prev = gp;
    });
    const N = this.balls.length + Fireballs.MAX_SHOTS;
    const sphere = new THREE.SphereGeometry(1, 18, 12);
    const mat = (glow: boolean) => new THREE.ShaderMaterial({ vertexShader: coreVert, fragmentShader: coreFrag, transparent: glow, depthWrite: !glow, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uGlow: { value: glow ? 1 : 0 } } });
    this.core = new THREE.InstancedMesh(sphere, mat(false), N);
    this.glow = new THREE.InstancedMesh(sphere, mat(true), N);
    this.trail = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff6a1a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), N * Fireballs.TRAIL);
    for (const im of [this.core, this.glow, this.trail]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(im); }
    if (this.turrets.length) {
      const body = new THREE.OctahedronGeometry(1, 0).scale(7, 4.5, 7);
      this.tBody = new THREE.InstancedMesh(body, patchMaterial(new THREE.MeshStandardMaterial({ color: '#20242c', metalness: 0.85, roughness: 0.35, emissive: '#3a0a04', emissiveIntensity: 1 })), this.turrets.length);
      this.tEye = new THREE.InstancedMesh(new THREE.TorusGeometry(5.2, 0.9, 8, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff3a1a', fog: false, toneMapped: false }), this.turrets.length);
      for (const im of [this.tBody, this.tEye]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(im); }
    }
    this.group.name = 'fireballs';
    this.step(0);
  }

  private add(kind: Kind, seg: number, c: THREE.Vector3, u: THREE.Vector3, f: THREE.Vector3, a: number, b: number, d: number, w: number, rng: Rng, r: number) {
    this.balls.push({ kind, seg, c, u: u.clone(), f: f.clone(), a, b, d, w, ph: rng.next() * Math.PI * 2, ph2: rng.next() * Math.PI * 2, r, pos: c.clone(), hist: [], down: 0,
      vel: kind === 'patrol' ? undefined : new THREE.Vector3(), awake: false });
  }

  private place(b: Ball, t: number) {
    const s = Math.sin(t * b.w + b.ph);
    b.pos.copy(b.c)
      .addScaledVector(b.u, b.a * s)
      .addScaledVector(b.f, b.d * Math.sin(t * b.w * 0.5 + b.ph2))
      .setY(Math.max(4 + b.r, b.c.y + b.b * Math.sin(t * b.w * 1.3 + b.ph2)));
  }

  private spawnShot(pos: THREE.Vector3, vel: THREE.Vector3, r: number, life: number) {
    if (this.balls.filter((b) => b.kind === 'shot').length >= Fireballs.MAX_SHOTS) return;
    this.balls.push({ kind: 'shot', seg: -1, c: pos.clone(), u: new THREE.Vector3(), f: new THREE.Vector3(), a: 0, b: 0, d: 0, w: 0, ph: this.rng.next() * 6, ph2: 0, r, pos: pos.clone(), hist: [], down: 0, vel: vel.clone(), life });
  }

  /** advance the simulation (only while the run is live) */
  step(dt: number) {
    this.t += dt;
    const P = this.pilot, cur = this.current, sp = this.hz.speed;
    for (const b of this.balls) {
      if (b.kind === 'patrol') {
        if (b.down > 0) b.down = Math.max(0, b.down - dt);
        this.place(b, this.t);
      } else if (b.kind === 'hunter') {
        if (b.down > 0) { b.down = Math.max(0, b.down - dt); if (b.down === 0) { b.pos.copy(b.c); b.awake = false; b.vel!.set(0, 0, 0); } }
        const inRange = b.seg === cur && b.pos.distanceToSquared(P) < 650 * 650;
        if (b.seg < cur && b.awake) { b.awake = false; b.down = 0.01; }
        if (inRange) b.awake = true;
        if (b.awake && b.down === 0) {
          // steer toward the pilot; top speed depends on the world (you can outrun them at full throttle)
          const want = this.v.copy(P).sub(b.pos).normalize().multiplyScalar(42 * sp);
          b.vel!.lerp(want, 1 - Math.exp(-1.6 * dt));
          b.pos.addScaledVector(b.vel!, dt);
        } else if (b.down === 0) {
          b.pos.copy(b.c); b.pos.y += Math.sin(this.t * 1.7 + b.ph) * 4;
        }
      } else {
        b.life! -= dt;
        b.pos.addScaledVector(b.vel!, dt);
        if (b.pos.y < 2) b.life = 0;
      }
      if (dt > 0) { b.hist.unshift(b.pos.clone()); if (b.hist.length > Fireballs.TRAIL * 2) b.hist.length = Fireballs.TRAIL * 2; }
    }
    if (dt > 0) this.balls = this.balls.filter((b) => b.kind !== 'shot' || b.life! > 0);
    if (dt <= 0) return;
    // turrets fire aimed shots at the predicted pilot position
    for (const tu of this.turrets) {
      if (tu.seg < cur - 1 || tu.seg > cur + 1) continue;
      const dist = tu.pos.distanceTo(P);
      if (dist > 480) continue;
      tu.cd -= dt;
      if (tu.cd > 0) continue;
      tu.cd = (2.4 / Math.max(0.5, this.hz.turrets)) * (0.8 + this.rng.next() * 0.4);
      const speed = 115 * Math.min(1.3, sp);
      const lead = this.v.copy(P).addScaledVector(this.pilotVel, (dist / speed) * 0.85);
      const dir = lead.sub(tu.pos).normalize();
      this.spawnShot(tu.pos.clone().addScaledVector(dir, 8), dir.multiplyScalar(speed), 4.2, 6);
    }
    // fire rain ahead of the pilot
    if (this.hz.rain > 0 && this.t > 2) {
      this.rainAcc += dt * this.hz.rain;
      while (this.rainAcc >= 1) {
        this.rainAcc -= 1;
        const fwd = this.v.copy(this.pilotVel).setY(0);
        if (fwd.lengthSq() < 4) fwd.set(Math.sin(this.t), 0, Math.cos(this.t));
        fwd.normalize();
        const ahead = 120 + this.rng.next() * 260, side = (this.rng.next() - 0.5) * 260;
        const pos = new THREE.Vector3(P.x + fwd.x * ahead - fwd.z * side, P.y + 240 + this.rng.next() * 80, P.z + fwd.z * ahead + fwd.x * side);
        this.spawnShot(pos, new THREE.Vector3((this.rng.next() - 0.5) * 8, -62 * Math.min(1.3, sp), (this.rng.next() - 0.5) * 8), 5.5, 8);
      }
    }
  }

  private live(b: Ball) {
    if (b.down > 0) return false;
    if (b.kind === 'patrol') return b.seg >= this.current - 1 && b.seg <= this.current + 1;
    if (b.kind === 'hunter') return !!b.awake || (b.seg >= this.current - 1 && b.seg <= this.current + 1);
    return true;
  }

  /**
   * Swept hit test of a path p0→p1 (world coords) against live balls.
   * Returns the ball that was hit, or null.
   */
  hit(p0: THREE.Vector3, p1: THREE.Vector3, current: number, pilotR = 2.5): Ball | null {
    this.current = current;
    const d = this.q.copy(p1).sub(p0);
    const L2 = d.lengthSq();
    for (const b of this.balls) {
      if (!this.live(b)) continue;
      let t = L2 > 1e-9 ? ((b.pos.x - p0.x) * d.x + (b.pos.y - p0.y) * d.y + (b.pos.z - p0.z) * d.z) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      const dx = p0.x + d.x * t - b.pos.x, dy = p0.y + d.y * t - b.pos.y, dz = p0.z + d.z * t - b.pos.z;
      if (dx * dx + dy * dy + dz * dz < (b.r + pilotR) ** 2) return b;
    }
    return null;
  }

  /** ball explodes; patrols and hunters come back a few seconds later, shots are gone */
  pop(b: Ball) {
    if (b.kind === 'shot') b.life = 0; else b.down = 4;
    if (b.kind === 'hunter') b.awake = false;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    m.position.copy(b.pos);
    m.scale.setScalar(b.r);
    this.group.add(m);
    this.pops.push({ mesh: m, t: 0 });
  }

  /** destroy every live ball touched by a plasma bolt path; returns how many */
  shootAlong(p0: THREE.Vector3, p1: THREE.Vector3, r = 3): number {
    let n = 0;
    for (let i = 0; i < 4; i++) { const b = this.hit(p0, p1, this.current, r); if (!b) break; this.pop(b); n++; }
    return n;
  }

  /** a gate was lifted (real cities): its stretch moves up with it */
  shiftSeg(seg: number, dy: number) {
    for (const b of this.balls) if (b.seg === seg) { b.c.y += dy; if (b.kind === 'hunter') b.pos.y += dy; }
    for (const t of this.turrets) if (t.seg === seg) t.pos.y += dy;
  }

  /** visible/near balls for the active gate (used by tests and the HUD) */
  near(current: number) { this.current = current; return this.balls.filter((b) => this.live(b)); }

  render(dt: number, simTime: number, current: number) {
    this.current = current;
    (this.core.material as THREE.ShaderMaterial).uniforms.uTime.value = simTime;
    (this.glow.material as THREE.ShaderMaterial).uniforms.uTime.value = simTime;
    let n = 0, nt = 0;
    const cap = this.core.instanceMatrix.count;
    for (const b of this.balls) {
      if (n >= cap) break;
      // only the stretch around the active gate is populated (keeps the sky readable)
      if (b.down > 0) continue;
      if (b.kind === 'patrol' && (b.seg < current - 1 || b.seg > current + 3)) continue;
      if (b.kind === 'hunter' && !b.awake && (b.seg < current || b.seg > current + 2)) continue;
      const pulse = 1 + 0.06 * Math.sin(simTime * 17 + b.ph);
      this.m.makeScale(b.r * pulse, b.r * pulse, b.r * pulse).setPosition(b.pos);
      this.core.setMatrixAt(n, this.m);
      const gs = b.kind === 'hunter' ? 2.9 : 2.3;
      this.m.makeScale(b.r * gs, b.r * gs, b.r * gs).setPosition(b.pos);
      this.glow.setMatrixAt(n, this.m);
      n++;
      for (let i = 1; i < b.hist.length && i <= Fireballs.TRAIL * 2 && nt < this.trail.instanceMatrix.count; i += 2) {
        const s = b.r * 0.85 * (1 - i / (Fireballs.TRAIL * 2 + 1));
        this.m.makeScale(s, s, s).setPosition(b.hist[i]);
        this.trail.setMatrixAt(nt++, this.m);
      }
    }
    this.core.count = n; this.glow.count = n; this.trail.count = nt;
    this.core.instanceMatrix.needsUpdate = true; this.glow.instanceMatrix.needsUpdate = true; this.trail.instanceMatrix.needsUpdate = true;
    if (this.tBody && this.tEye) {
      let k = 0;
      for (const tu of this.turrets) {
        if (tu.seg < current - 1 || tu.seg > current + 3) continue;
        const bob = Math.sin(simTime * 1.3 + tu.ph) * 2;
        this.m.makeRotationY(simTime * 0.6 + tu.ph).setPosition(tu.pos.x, tu.pos.y + bob, tu.pos.z);
        this.tBody.setMatrixAt(k, this.m);
        const pulse = 1 + 0.15 * Math.max(0, 1 - tu.cd) * Math.sin(simTime * 30);
        this.m.makeScale(pulse, 1, pulse).setPosition(tu.pos.x, tu.pos.y + bob, tu.pos.z);
        this.tEye.setMatrixAt(k, this.m);
        k++;
      }
      this.tBody.count = k; this.tEye.count = k;
      this.tBody.instanceMatrix.needsUpdate = true; this.tEye.instanceMatrix.needsUpdate = true;
    }
    this.pops = this.pops.filter((p) => {
      p.t += dt;
      p.mesh.scale.multiplyScalar(1 + dt * 5);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - p.t * 1.6);
      if (p.t > 0.6) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); (p.mesh.material as THREE.Material).dispose(); return false; }
      return true;
    });
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
  }
}
