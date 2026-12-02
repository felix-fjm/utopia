/**
 * Challenge+ campaign: 10 worlds, each with its own city layout (seed), its own look and a rising
 * set of hazards. World 10 is the finale over Victoria Harbour in Hong Kong (real 3D tiles when a
 * Cesium/Google key is stored on the device, otherwise a procedural neon harbour stand-in).
 */
import { PRESETS, Preset } from '../world/environment';

export interface Hazards {
  /** patrolling fireballs per stretch (0 = none) */
  fire: number;
  /** speed multiplier of the patrols */
  speed: number;
  /** homing fireballs per stretch (from gate 5) */
  hunters: number;
  /** turrets on the way that shoot fireballs at the pilot */
  turrets: number;
  /** fireballs falling from the sky ahead of the pilot (per second) */
  rain: number;
  /** side wind gusts, m/s peak */
  wind: number;
  /** gates slide sideways / up and down (amplitude in gate widths) */
  moving: number;
  /** lightning flashes (visual + thunder) */
  storm: boolean;
}

export interface WorldDef {
  n: number;
  /** gates per world (default 30) */
  gates?: number;
  name: string;
  /** short line for the world intro */
  intro: string;
  look: Preset;
  /** gate size factor for width and height (2 = four times the area of the classic gates) */
  gateScale: number;
  hz: Hazards;
  /** real-city finale */
  city?: 'hongkong';
}

const H0: Hazards = { fire: 0, speed: 1, hunters: 0, turrets: 0, rain: 0, wind: 0, moving: 0, storm: false };
const look = (base: Preset, o: Partial<Preset>): Preset => ({ ...base, ...o });

export const WORLDS: WorldDef[] = [
  { n: 1, name: 'Goldene Stadt', intro: 'Zum Warmwerden: 30 große Tore, keine Gefahren.', gateScale: 2, hz: { ...H0 }, look: PRESETS.golden },
  { n: 2, name: 'Glutabend', intro: 'Feuerbälle kreuzen die Strecke und bewachen die Tore.', gateScale: 2, hz: { ...H0, fire: 1 },
    look: look(PRESETS.golden, { label: 'Glutabend', sunElev: 3, sunColor: '#ff6a3a', sunIntensity: 3.0, zenith: '#3a1d3f', horizon: '#ff6b3d', fog: '#a8503a', sunFog: '#ff8a50', haze: 1.25,
      hemiSky: '#c08a8a', hemiGround: '#4a2a22', clouds: 0.62, cloudLit: '#ff9a6a', cloudShade: '#5a2c3a', windows: 0.45, strips: 1.2, night: 0.35, exposure: 1.0 }) },
  { n: 3, name: 'Smaragdnebel', intro: 'Dichter grüner Nebel – mehr und schnellere Feuerbälle.', gateScale: 2, hz: { ...H0, fire: 1.4, speed: 1.3 },
    look: look(PRESETS.day, { label: 'Smaragdnebel', sunElev: 24, sunColor: '#e0ffd8', sunIntensity: 2.6, zenith: '#1f5a52', horizon: '#9fd8b8', ground: '#3f5a4c', fog: '#7fae98', sunFog: '#d4f2dc', haze: 1.75,
      hemiSky: '#a8d8c0', hemiGround: '#40584a', clouds: 0.6, cloudLit: '#e8fff0', cloudShade: '#6a8c80', windows: 0.25, strips: 0.8, exposure: 0.92 }) },
  { n: 4, name: 'Mitternacht', intro: 'Nacht. Neu: Jäger-Feuerbälle, die dich verfolgen.', gateScale: 2, hz: { ...H0, fire: 1.2, speed: 1.2, hunters: 1 },
    look: look(PRESETS.night, { label: 'Mitternacht', strips: 2.0, windows: 1.15, zenith: '#03051a', horizon: '#1c2450' }) },
  { n: 5, name: 'Sandsturm', intro: 'Seitenwind-Böen drücken dich vom Kurs, dazu Feuerbälle und Jäger.', gateScale: 2, hz: { ...H0, fire: 1.2, speed: 1.2, hunters: 1, wind: 22 },
    look: look(PRESETS.day, { label: 'Sandsturm', sunElev: 30, sunColor: '#ffd9a0', sunIntensity: 3.0, zenith: '#a07a4a', horizon: '#e0b070', ground: '#6a5236', fog: '#c89a62', sunFog: '#f0c890', haze: 2.0,
      hemiSky: '#e0c090', hemiGround: '#5a4430', clouds: 0.12, cloudLit: '#f0d0a0', cloudShade: '#a07a50', windows: 0.05, strips: 0.4, exposure: 0.88 }) },
  { n: 6, name: 'Eispalast', intro: 'Die Tore bewegen sich! Dazu Feuerbälle und Jäger.', gateScale: 2, hz: { ...H0, fire: 1.3, speed: 1.3, hunters: 1, moving: 0.9 },
    look: look(PRESETS.day, { label: 'Eispalast', sunElev: 16, sunColor: '#e8f4ff', sunIntensity: 3.4, zenith: '#4c84d8', horizon: '#e8f2ff', ground: '#8a98a8', fog: '#d4e4f4', sunFog: '#ffffff', haze: 1.0,
      hemiSky: '#dfefff', hemiGround: '#8fa4bc', hemiIntensity: 1.2, clouds: 0.55, cloudLit: '#ffffff', cloudShade: '#a8bcd8', windows: 0.1, strips: 0.6, exposure: 0.8 }) },
  { n: 7, name: 'Violette Stunde', intro: 'Geschütze auf den Dächern feuern auf dich.', gateScale: 1.8, hz: { ...H0, fire: 1.2, speed: 1.3, hunters: 1, turrets: 1, moving: 0.5 },
    look: look(PRESETS.blue, { label: 'Violette Stunde', zenith: '#2a0d46', horizon: '#e070c0', fog: '#6a3d8c', sunFog: '#d07ac0', sunColor: '#c07ad8', hemiSky: '#8a60b0', windows: 0.95, strips: 1.7, cloudLit: '#e08ac8', cloudShade: '#3a2052' }) },
  { n: 8, name: 'Gewitter', intro: 'Blitze und Feuerregen vom Himmel – und die Tore werden kleiner.', gateScale: 1.6, hz: { ...H0, fire: 1.2, speed: 1.4, hunters: 1, turrets: 1, rain: 1.4, wind: 14, storm: true },
    look: look(PRESETS.day, { label: 'Gewitter', sunElev: 22, sunColor: '#a8b4c8', sunIntensity: 0.9, zenith: '#1a1f2a', horizon: '#4a5260', ground: '#2a2e34', fog: '#3a414e', sunFog: '#5a6474', haze: 1.4,
      hemiSky: '#5a6474', hemiGround: '#1a1c20', hemiIntensity: 0.8, clouds: 0.95, cloudLit: '#5a6270', cloudShade: '#20242c', windows: 0.65, strips: 1.2, night: 0.6, exposure: 1.1, sunDisc: 0 }) },
  { n: 9, name: 'Inferno', intro: 'Alles auf einmal: Jäger, Geschütze, Feuerregen, Wind, wandernde Tore.', gateScale: 1.5, hz: { ...H0, fire: 1.6, speed: 1.5, hunters: 2, turrets: 1.5, rain: 1.8, wind: 18, moving: 0.8, storm: true },
    look: look(PRESETS.night, { label: 'Inferno', zenith: '#1a0205', horizon: '#7a1a08', ground: '#1a0806', fog: '#4a1208', sunFog: '#c03a10', sunColor: '#ff4a1a', sunIntensity: 0.8, hemiSky: '#6a2010', hemiGround: '#140604',
      windows: 0.9, strips: 1.4, stars: 0.3, cloudLit: '#a02a10', cloudShade: '#2a0804', clouds: 0.5, night: 0.85 }) },
  { n: 10, name: 'Finale Hongkong', intro: 'Das Finale über dem Victoria Harbour bei Nacht – mit allem, was du bisher kennst.', gateScale: 1.6, city: 'hongkong',
    hz: { ...H0, fire: 1.4, speed: 1.4, hunters: 2, turrets: 1, rain: 1, moving: 0.5 },
    look: look(PRESETS.night, { label: 'Neon-Hafen', zenith: '#050818', horizon: '#3a1a5a', fog: '#1a1838', sunFog: '#5a2a7a', strips: 2.2, windows: 1.2, hemiSky: '#2a2a60' }) },
];

/** city layout per world (world 1 keeps the classic course of the given seed) */
export const worldSeed = (base: number, w: number) => (w === 0 ? base : (base + w * 7919 + w * w * 104729) >>> 0);

/** unlocked worlds (stored on the device) */
export function unlockedWorlds(): number {
  try { return Math.max(1, Math.min(WORLDS.length, parseInt(localStorage.getItem('utopia-ch2-unlocked') || '1', 10) || 1)); } catch { return 1; }
}
export function unlockWorld(n: number) {
  try { if (n > unlockedWorlds()) localStorage.setItem('utopia-ch2-unlocked', String(Math.min(WORLDS.length, n))); } catch { /* private mode */ }
}
