/**
 * Plasma bolts: what you shoot with a tap (Challenge+ from world 2, and in duels). Own bolts are
 * cyan, the opponent's are magenta. Bolts live in world coordinates; the owner tests their path
 * each frame (against hazards, or against yourself for incoming duel bolts).
 */
import * as THREE from 'three';

export interface Bolt { id: number; pos: THREE.Vector3; prev: THREE.Vector3; vel: THREE.Vector3; life: number; mine: boolean; dead?: boolean }

export class Plasma {
  readonly group = new THREE.Group();
  bolts: Bolt[] = [];
  private mesh: Record<'mine' | 'foe', { core: THREE.InstancedMesh; glow: THREE.InstancedMesh }>;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private nextId = 1;
  static readonly SPEED = 430;
  static readonly LIFE = 2.2;
  static readonly MAX = 64;

  constructor() {
    const geo = new THREE.CapsuleGeometry(1, 6, 4, 10);
    const mk = (core: string, glow: string) => {
      const c = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: core, fog: false, toneMapped: false }), Plasma.MAX);
      const g = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), Plasma.MAX);
      for (const im of [c, g]) { im.frustumCulled = false; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(im); }
      return { core: c, glow: g };
    };
    this.mesh = { mine: mk('#e8fdff', '#38d8ff'), foe: mk('#ffe8fb', '#ff3ad0') };
    this.group.name = 'plasma';
  }

  fire(pos: THREE.Vector3, dir: THREE.Vector3, mine: boolean, carry?: THREE.Vector3, id?: number): Bolt {
    const vel = dir.clone().normalize().multiplyScalar(Plasma.SPEED);
    if (carry) vel.add(carry);
    const b: Bolt = { id: id ?? this.nextId++, pos: pos.clone(), prev: pos.clone(), vel, life: Plasma.LIFE, mine };
    this.bolts.push(b);
    if (this.bolts.length > Plasma.MAX * 2) this.bolts.shift();
    return b;
  }

  /** move bolts; returns them for path tests (prev → pos) */
  step(dt: number) {
    for (const b of this.bolts) { b.prev.copy(b.pos); b.pos.addScaledVector(b.vel, dt); b.life -= dt; if (b.pos.y < 0) b.life = 0; }
    this.bolts = this.bolts.filter((b) => b.life > 0 && !b.dead);
    return this.bolts;
  }

  render() {
    let nm = 0, nf = 0;
    for (const b of this.bolts) {
      const set = b.mine ? this.mesh.mine : this.mesh.foe;
      const i = b.mine ? nm++ : nf++;
      if (i >= Plasma.MAX) continue;
      this.q.setFromUnitVectors(this.up, b.vel.clone().normalize());
      this.m.compose(b.pos, this.q, new THREE.Vector3(1.1, 1, 1.1));
      set.core.setMatrixAt(i, this.m);
      this.m.compose(b.pos, this.q, new THREE.Vector3(3.2, 1.5, 3.2));
      set.glow.setMatrixAt(i, this.m);
    }
    for (const [set, n] of [[this.mesh.mine, nm], [this.mesh.foe, nf]] as const) {
      set.core.count = set.glow.count = Math.min(n, Plasma.MAX);
      set.core.instanceMatrix.needsUpdate = set.glow.instanceMatrix.needsUpdate = true;
    }
  }

  clear() { this.bolts = []; this.render(); }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
  }
}

/** shortest distance between segment a0→a1 and point p, squared */
export function segPointDist2(a0: THREE.Vector3, a1: THREE.Vector3, p: THREE.Vector3) {
  const dx = a1.x - a0.x, dy = a1.y - a0.y, dz = a1.z - a0.z;
  const L2 = dx * dx + dy * dy + dz * dz;
  let t = L2 > 1e-9 ? ((p.x - a0.x) * dx + (p.y - a0.y) * dy + (p.z - a0.z) * dz) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const ex = a0.x + dx * t - p.x, ey = a0.y + dy * t - p.y, ez = a0.z + dz * t - p.z;
  return ex * ex + ey * ey + ez * ez;
}
