export type CityId = 'frankfurt' | 'sydney' | 'hongkong' | 'tokyo'
  // City-Tour (all Google Photorealistic 3D Tiles)
  | 'auckland' | 'honolulu' | 'tokyog' | 'taipei' | 'singapore' | 'capetown' | 'rio' | 'nyc' | 'london' | 'amsterdam' | 'hamburg';

export interface CityDef {
  id: CityId;
  name: string;
  /** origin of the local frame (degrees) */
  lat: number; lon: number;
  /** start position and the landmark to look at (degrees) */
  start: [number, number]; look: [number, number];
  startAlt: number; // metres above ground
  leftHandTraffic: boolean;
  /** google = Photorealistic 3D Tiles; plateau = PLATEAU buildings (Japan MLIT) + terrain, neon style */
  kind: 'google' | 'plateau';
  /** PLATEAU ward codes to stream */
  wards?: string[];
  preset?: 'golden' | 'day' | 'blue' | 'night';
  /** >1 = coarser tiles (dense cities like Hong Kong would otherwise exhaust the tile memory) */
  detailScale?: number;
}

export const CITIES: Record<CityId, CityDef> = {
  frankfurt: { id: 'frankfurt', name: 'Frankfurt am Main', lat: 50.1109, lon: 8.6721, start: [50.1028, 8.6745], look: [50.1125, 8.6722], startAlt: 220, leftHandTraffic: false, kind: 'google' },
  sydney: { id: 'sydney', name: 'Sydney', lat: -33.8610, lon: 151.2108, start: [-33.8520, 151.2235], look: [-33.8568, 151.2153], startAlt: 180, leftHandTraffic: true, kind: 'google' },
  hongkong: { id: 'hongkong', name: 'Hongkong', lat: 22.2830, lon: 114.1590, start: [22.2938, 114.1712], look: [22.2853, 114.1589], startAlt: 260, leftHandTraffic: true, kind: 'google', detailScale: 1.35 },
  auckland: { id: 'auckland', name: 'Auckland', lat: -36.8460, lon: 174.7640, start: [-36.8330, 174.7700], look: [-36.8484, 174.7622], startAlt: 200, leftHandTraffic: true, kind: 'google' },
  honolulu: { id: 'honolulu', name: 'Honolulu · Hawaii', lat: 21.2800, lon: -157.8300, start: [21.2660, -157.8330], look: [21.2620, -157.8060], startAlt: 160, leftHandTraffic: false, kind: 'google' },
  tokyog: { id: 'tokyog', name: 'Tokio', lat: 35.6600, lon: 139.7600, start: [35.6250, 139.7700], look: [35.6365, 139.7633], startAlt: 240, leftHandTraffic: true, kind: 'google', detailScale: 1.3 },
  taipei: { id: 'taipei', name: 'Taipeh', lat: 25.0400, lon: 121.5400, start: [25.0200, 121.5500], look: [25.0336, 121.5648], startAlt: 320, leftHandTraffic: false, kind: 'google', detailScale: 1.2 },
  singapore: { id: 'singapore', name: 'Singapur', lat: 1.2850, lon: 103.8550, start: [1.2750, 103.8700], look: [1.2834, 103.8607], startAlt: 200, leftHandTraffic: true, kind: 'google', detailScale: 1.2 },
  capetown: { id: 'capetown', name: 'Kapstadt', lat: -33.9250, lon: 18.4150, start: [-33.8950, 18.4300], look: [-33.9628, 18.4098], startAlt: 250, leftHandTraffic: true, kind: 'google' },
  rio: { id: 'rio', name: 'Rio de Janeiro', lat: -22.9500, lon: -43.1800, start: [-22.9300, -43.1550], look: [-22.9492, -43.1545], startAlt: 250, leftHandTraffic: false, kind: 'google' },
  nyc: { id: 'nyc', name: 'New York', lat: 40.7300, lon: -74.0000, start: [40.6800, -74.0300], look: [40.6892, -74.0445], startAlt: 250, leftHandTraffic: false, kind: 'google', detailScale: 1.3 },
  london: { id: 'london', name: 'London', lat: 51.5070, lon: -0.0900, start: [51.5000, -0.1400], look: [51.5007, -0.1246], startAlt: 200, leftHandTraffic: true, kind: 'google', detailScale: 1.2 },
  amsterdam: { id: 'amsterdam', name: 'Amsterdam', lat: 52.3700, lon: 4.8950, start: [52.3880, 4.9200], look: [52.3791, 4.9003], startAlt: 180, leftHandTraffic: false, kind: 'google' },
  hamburg: { id: 'hamburg', name: 'Hamburg', lat: 53.5470, lon: 9.9850, start: [53.5390, 9.9600], look: [53.5413, 9.9841], startAlt: 200, leftHandTraffic: false, kind: 'google' },
  // Shinjuku: west skyscraper district seen from above Kabukichō / Shinjuku station
  tokyo: { id: 'tokyo', name: 'Neo Tokio', lat: 35.6905, lon: 139.7000, start: [35.6935, 139.7080], look: [35.6895, 139.6925], startAlt: 140, leftHandTraffic: true, kind: 'plateau',
    wards: ['13104', '13113', '13103', '13101', '13102'], preset: 'night' },
};

export function cityFromEnv(param: string | null): CityDef | null {
  const id = (param || (import.meta.env.VITE_CITY as string | undefined) || '').toLowerCase().replace(/[^a-z]/g, '');
  const alias: Record<string, CityId> = { frankfurt: 'frankfurt', ffm: 'frankfurt', sydney: 'sydney', hongkong: 'hongkong', hk: 'hongkong', tokyo: 'tokyo', tokio: 'tokyo', neotokyo: 'tokyo', neotokio: 'tokyo', plateau: 'tokyo',
    auckland: 'auckland', honolulu: 'honolulu', hawaii: 'honolulu', tokyog: 'tokyog', taipei: 'taipei', taipeh: 'taipei', singapore: 'singapore', singapur: 'singapore',
    capetown: 'capetown', kapstadt: 'capetown', rio: 'rio', riodejaneiro: 'rio', nyc: 'nyc', newyork: 'nyc', london: 'london', amsterdam: 'amsterdam', hamburg: 'hamburg' };
  return alias[id] ? CITIES[alias[id]] : null;
}
