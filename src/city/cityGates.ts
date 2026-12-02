/**
 * City-Tour courses: 30 gates along a closed Catmull-Rom spline through landmark waypoints.
 * Heights are given above sea level; `datum` is the local y of the sea/ground at the start.
 */
import type { GateDef } from '../game/route';
import { GATE_COUNT } from '../game/route';

type LL = [number, number, number];

export function tourGates(path: LL[], exact: boolean, toLocal: (lat: number, lon: number) => { x: number; z: number }, datum: number, scale: number, names?: string[]): GateDef[] {
  const w = 22 * scale, h = 24 * scale;
  const P = path.map(([la, lo, alt]) => { const p = toLocal(la, lo); return { x: p.x, y: datum + alt, z: p.z }; });
  let pts: { x: number; y: number; z: number }[];
  if (exact) pts = P;
  else {
    // dense closed spline, then 30 points evenly by arc length
    const dense: { x: number; y: number; z: number }[] = [];
    const n = P.length;
    for (let i = 0; i < n; i++) {
      const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      for (let k = 0; k < 40; k++) {
        const t = k / 40, t2 = t * t, t3 = t2 * t;
        const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        dense.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y), z: cr(p0.z, p1.z, p2.z, p3.z) });
      }
    }
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) { const a = dense[i - 1], b = dense[i % dense.length]; cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z)); }
    const L = cum[cum.length - 1];
    pts = [];
    let j = 0;
    // first gate a bit along the path (not on top of the start)
    for (let g = 0; g < GATE_COUNT; g++) {
      const s = ((g + 0.5) / GATE_COUNT) * L;
      while (cum[j + 1] < s) j++;
      const a = dense[j], b = dense[(j + 1) % dense.length], f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      pts.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
    }
  }
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nx = b.x - a.x, nz = b.z - a.z;
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    return { i: i + 1, x: p.x, y: Math.max(p.y, datum + h + 8), z: p.z, nx, nz, w, h, type: 'sky', title: names?.[i] } as GateDef;
  });
}
