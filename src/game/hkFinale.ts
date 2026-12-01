/**
 * World 10 finale on Google/Cesium photorealistic Hong Kong: 30 gates over the water of Victoria
 * Harbour (a loop Central → western harbour → Tsim Sha Tsui → North Point → climb above the skyline).
 * All gates sit over open water, so the course is safe without knowing the buildings in advance.
 */
import type { GateDef } from './route';

/** [lat, lon, metres above the water] */
export const HK_GATES: [number, number, number][] = [
  [22.2915, 114.1680, 160], [22.2905, 114.1640, 100], [22.2898, 114.1600, 60], [22.2898, 114.1560, 40], [22.2900, 114.1520, 35],
  [22.2905, 114.1480, 55], [22.2910, 114.1440, 90], [22.2925, 114.1405, 130], [22.2945, 114.1395, 160], [22.2960, 114.1425, 120],
  [22.2960, 114.1465, 80], [22.2955, 114.1505, 50], [22.2945, 114.1545, 40], [22.2932, 114.1585, 60], [22.2922, 114.1625, 100],
  [22.2918, 114.1665, 75], [22.2918, 114.1705, 45], [22.2918, 114.1745, 35], [22.2922, 114.1785, 55], [22.2930, 114.1825, 90],
  [22.2940, 114.1860, 130], [22.2935, 114.1900, 170], [22.2915, 114.1915, 150], [22.2898, 114.1885, 110], [22.2893, 114.1845, 70],
  [22.2893, 114.1805, 45], [22.2895, 114.1765, 60], [22.2900, 114.1725, 120], [22.2905, 114.1690, 220], [22.2900, 114.1650, 300],
];

/** a reference point in the middle of the harbour (water level probe) */
export const HK_WATER: [number, number] = [22.2905, 114.1640];

export function hkGates(toLocal: (lat: number, lon: number) => { x: number; z: number }, water: number, scale: number, groundAt?: (x: number, z: number) => number | null): GateDef[] {
  const pts = HK_GATES.map(([la, lo, alt]) => { const p = toLocal(la, lo); return { x: p.x, z: p.z, alt }; });
  const w = 22 * scale, h = 24 * scale;
  return pts.map((p, i) => {
    // gate faces along the course (from the previous to the next gate)
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nx = b.x - a.x, nz = b.z - a.z;
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    const g = groundAt?.(p.x, p.z);
    const y = Math.max(water + p.alt + h * 0.5, (g ?? -1e9) + h + 12);
    return { i: i + 1, x: p.x, y, z: p.z, nx, nz, w, h, type: 'sky' } as GateDef;
  });
}

const RUN_KEY = 'utopia-ch2-run';
export interface RunState { time: number; penalty: number; hits: number; penaltyMinutes: number; stretchTimes: { world: number; t: number }[]; startWorld: number; worldT0: number; baseSeed: number; ghost: boolean }
export function saveRun(s: RunState) { try { sessionStorage.setItem(RUN_KEY, JSON.stringify(s)); } catch { /* */ } }
export function takeRun(): RunState | null {
  try { const s = sessionStorage.getItem(RUN_KEY); sessionStorage.removeItem(RUN_KEY); return s ? JSON.parse(s) as RunState : null; } catch { return null; }
}
