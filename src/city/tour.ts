/**
 * City-Tour: Challenge+ around the world on Google Photorealistic 3D Tiles.
 * Sydney → Auckland → Honolulu → Tokio → Taipeh → Hongkong → Singapur → Kapstadt → Rio → New York →
 * London → Amsterdam → Hamburg → Finale Frankfurt. Between two cities: a ship voyage
 * (Hamburg → Frankfurt: ICE ride), started with "Weiter" after the world's time is shown.
 *
 * Each course runs through waypoints over landmarks: [lat, lon, metres above sea level].
 * The gates are sampled along a closed spline through them; in the game every gate is lifted
 * above roofs / hills found in the 3D tiles as you approach (see Challenge.fit).
 */
import { PRESETS, PresetName } from '../world/environment';
import type { Hazards, WorldDef } from '../game/worlds';
import type { CityId } from '../real/cities';

export interface TourWorld extends WorldDef {
  cityId: CityId;
  preset: PresetName;
  /** waypoints [lat, lon, m above sea] – or explicit gates for Hong Kong */
  path: [number, number, number][];
  /** path is already the 30 gates (no spline) */
  exact?: boolean;
  /** gate names (XL) */
  names?: string[];
}

export type SeaKind = 'container' | 'cruise' | 'ferry';
export interface Leg {
  kind: 'ship' | 'train';
  from: string; to: string;
  /** nautical miles (ship) or km (train) */
  dist: number;
  /** trip duration in hours (real world) */
  hours: number;
  ship?: SeaKind;
  shipName?: string;
  /** 0 calm … 1 storm */
  sea: number;
  sky: PresetName | 'grey';
  water: string;
  /** shape of the destination on the horizon */
  land: 'city' | 'peaks' | 'table' | 'volcano' | 'flat';
  stations?: [string, number][]; // train: name, km
}

const H0: Hazards = { fire: 0, speed: 1, hunters: 0, turrets: 0, rain: 0, wind: 0, moving: 0, storm: false };
const W = (n: number, cityId: CityId, name: string, preset: PresetName, gateScale: number, hz: Partial<Hazards>, intro: string, path: [number, number, number][], exact = false): TourWorld =>
  ({ n, cityId, name, preset, look: PRESETS[preset], gateScale, hz: { ...H0, ...hz }, intro, path, exact });

import { HK_GATES } from '../game/hkFinale';

export const TOUR: TourWorld[] = [
  W(1, 'sydney', 'Sydney', 'golden', 2, {}, 'Opernhaus, Harbour Bridge und Darling Harbour – zum Warmwerden ohne Gefahren.', [
    [-33.8555, 151.2160, 70], [-33.8492, 151.2080, 175], [-33.8560, 151.1985, 80], [-33.8700, 151.1990, 70], [-33.8685, 151.2060, 340],
    [-33.8730, 151.2115, 120], [-33.8640, 151.2165, 90], [-33.8600, 151.2195, 50], [-33.8545, 151.2300, 60], [-33.8515, 151.2190, 120]]),
  W(2, 'auckland', 'Auckland', 'day', 2, { fire: 1 }, 'Waitematā-Hafen, Sky Tower und Mount Eden – erste Feuerbälle.', [
    [-36.8415, 174.7580, 60], [-36.8320, 174.7480, 95], [-36.8370, 174.7650, 60], [-36.8310, 174.7930, 90], [-36.8410, 174.7800, 60],
    [-36.8505, 174.7690, 140], [-36.8470, 174.7655, 370], [-36.8600, 174.7620, 220], [-36.8765, 174.7640, 270], [-36.8560, 174.7560, 180]]),
  W(3, 'honolulu', 'Honolulu', 'golden', 2, { fire: 1.2, speed: 1.2 }, 'Waikiki, der Diamond-Head-Krater und Downtown Honolulu.', [
    [21.2720, -157.8260, 50], [21.2640, -157.8120, 190], [21.2610, -157.8060, 300], [21.2690, -157.8200, 80], [21.2790, -157.8300, 180],
    [21.2860, -157.8270, 60], [21.2900, -157.8480, 60], [21.3050, -157.8600, 190], [21.3030, -157.8680, 60], [21.2850, -157.8550, 60]]),
  W(4, 'tokyog', 'Tokio', 'night', 2, { fire: 1.2, speed: 1.2, hunters: 1 }, 'Rainbow Bridge, Tokyo Tower und Ginza bei Nacht – Jäger-Feuerbälle.', [
    [35.6290, 139.7740, 80], [35.6400, 139.7620, 160], [35.6520, 139.7600, 130], [35.6575, 139.7480, 360], [35.6605, 139.7300, 300],
    [35.6830, 139.7530, 110], [35.6800, 139.7700, 220], [35.6700, 139.7650, 190], [35.6600, 139.7750, 60], [35.6480, 139.7800, 80]]),
  W(5, 'taipei', 'Taipeh', 'blue', 2, { fire: 1.2, speed: 1.2, hunters: 1, wind: 18 }, 'Rund um Taipei 101 und über den Tamsui-Fluss – mit Seitenwind.', [
    [25.0360, 121.5600, 250], [25.0335, 121.5690, 560], [25.0400, 121.5600, 130], [25.0300, 121.5350, 110], [25.0350, 121.5200, 130],
    [25.0420, 121.5080, 160], [25.0500, 121.5020, 60], [25.0600, 121.5080, 70], [25.0720, 121.5400, 60], [25.0550, 121.5600, 160], [25.0270, 121.5760, 320]]),
  W(6, 'hongkong', 'Hongkong', 'night', 2, { fire: 1.3, speed: 1.3, hunters: 1, moving: 0.6 }, 'Victoria Harbour bei Nacht – die Tore wandern.', HK_GATES, true),
  W(7, 'singapore', 'Singapur', 'blue', 1.8, { fire: 1.2, speed: 1.3, hunters: 1, turrets: 1 }, 'Marina Bay Sands, Gardens by the Bay und die Türme der City – Geschütz-Drohnen.', [
    [1.2860, 103.8580, 50], [1.2900, 103.8560, 80], [1.2900, 103.8640, 200], [1.2815, 103.8640, 90], [1.2834, 103.8607, 270],
    [1.2760, 103.8600, 60], [1.2790, 103.8510, 330], [1.2895, 103.8465, 60], [1.2945, 103.8460, 120], [1.2850, 103.8560, 60]]),
  W(8, 'capetown', 'Kapstadt', 'day', 1.8, { fire: 1.2, speed: 1.3, hunters: 1, turrets: 1, wind: 24 }, 'Vom Hafen über Signal Hill und Lion’s Head hinauf zum Tafelberg – starker Wind.', [
    [-33.9030, 18.4200, 60], [-33.9030, 18.4110, 110], [-33.9100, 18.3950, 70], [-33.9150, 18.4010, 430], [-33.9320, 18.3960, 730],
    [-33.9400, 18.4040, 620], [-33.9560, 18.4040, 1160], [-33.9620, 18.4100, 1160], [-33.9300, 18.4150, 260], [-33.9220, 18.4230, 190], [-33.9080, 18.4350, 60]]),
  W(9, 'rio', 'Rio de Janeiro', 'golden', 1.7, { fire: 1.3, speed: 1.4, hunters: 1, turrets: 1, rain: 1, storm: true }, 'Zuckerhut, Copacabana, Ipanema und hinauf zur Christusstatue – Gewitter und Feuerregen.', [
    [-22.9400, -43.1680, 60], [-22.9460, -43.1560, 440], [-22.9600, -43.1600, 80], [-22.9700, -43.1780, 60], [-22.9860, -43.2000, 60],
    [-22.9720, -43.2080, 60], [-22.9500, -43.2080, 830], [-22.9500, -43.1850, 260], [-22.9300, -43.1720, 80]]),
  W(10, 'nyc', 'New York', 'blue', 1.7, { fire: 1.4, speed: 1.4, hunters: 2, turrets: 1.2, moving: 0.5 }, 'Freiheitsstatue, One World Trade Center, Empire State und Central Park.', [
    [40.6905, -74.0425, 140], [40.7000, -74.0200, 60], [40.7040, -73.9960, 140], [40.7130, -74.0110, 600], [40.7300, -74.0150, 80],
    [40.7550, -74.0050, 260], [40.7470, -73.9870, 500], [40.7600, -73.9800, 390], [40.7700, -73.9750, 160], [40.7850, -73.9620, 80], [40.7400, -74.0120, 80]]),
  W(11, 'london', 'London', 'day', 1.6, { fire: 1.4, speed: 1.4, hunters: 1, turrets: 1.2, rain: 1.4, wind: 14, storm: true }, 'Die Themse entlang: Big Ben, London Eye, St Paul’s, The Shard, Tower Bridge, Canary Wharf.', [
    [51.5010, -0.1215, 60], [51.5050, -0.1180, 170], [51.5085, -0.1160, 50], [51.5095, -0.1040, 50], [51.5138, -0.0984, 170],
    [51.5140, -0.0830, 330], [51.5045, -0.0865, 360], [51.5050, -0.0720, 100], [51.5070, -0.0500, 60], [51.5050, -0.0200, 290], [51.4830, -0.0080, 80]]),
  W(12, 'amsterdam', 'Amsterdam', 'golden', 1.6, { fire: 1.5, speed: 1.5, hunters: 2, turrets: 1, moving: 0.9 }, 'Tief über Grachten, IJ und Rijksmuseum – die Tore wandern stark.', [
    [52.3820, 4.9050, 40], [52.3845, 4.9000, 120], [52.3850, 4.8850, 40], [52.3745, 4.8840, 140], [52.3731, 4.8926, 80], [52.3660, 4.8900, 60],
    [52.3600, 4.8852, 90], [52.3580, 4.8700, 50], [52.3620, 4.9020, 50], [52.3741, 4.9123, 80], [52.3760, 4.9100, 40]]),
  W(13, 'hamburg', 'Hamburg', 'blue', 1.5, { fire: 1.6, speed: 1.5, hunters: 2, turrets: 1.5, rain: 1.4, wind: 16, storm: true }, 'Elbphilharmonie, Speicherstadt, Alster und Michel – alles auf einmal.', [
    [53.5460, 9.9680, 70], [53.5430, 9.9700, 50], [53.5413, 9.9841, 160], [53.5435, 9.9930, 60], [53.5400, 10.0000, 80], [53.5540, 9.9930, 50],
    [53.5650, 10.0050, 50], [53.5590, 9.9990, 60], [53.5503, 9.9925, 130], [53.5484, 9.9790, 180], [53.5440, 9.9500, 50]]),
  W(14, 'frankfurt', 'Finale Frankfurt', 'night', 1.5, { fire: 1.6, speed: 1.5, hunters: 2, turrets: 1.5, rain: 1.8, wind: 18, moving: 0.8, storm: true }, 'Das große Finale: Main, Römer, EZB und mitten durch die Bankentürme.', [
    [50.1065, 8.6650, 50], [50.1080, 8.6810, 60], [50.1106, 8.6820, 90], [50.1095, 8.7030, 230], [50.1050, 8.6950, 50],
    [50.1110, 8.6735, 290], [50.1123, 8.6527, 310], [50.1225, 8.6570, 80], [50.1159, 8.6719, 100], [50.1110, 8.6760, 400]]),
];

export const LEGS: Leg[] = [
  { kind: 'ship', from: 'Sydney', to: 'Auckland', dist: 1166, hours: 62, ship: 'container', shipName: 'MV Southern Cross', sea: 0.7, sky: 'golden', water: 'Tasmansee', land: 'volcano' },
  { kind: 'ship', from: 'Auckland', to: 'Honolulu', dist: 3820, hours: 200, ship: 'cruise', shipName: 'MS Pacific Utopia', sea: 0.3, sky: 'day', water: 'Südpazifik · Äquator', land: 'volcano' },
  { kind: 'ship', from: 'Honolulu', to: 'Tokio', dist: 3350, hours: 180, ship: 'container', shipName: 'MV Kaimana', sea: 0.5, sky: 'night', water: 'Nordpazifik · Datumsgrenze', land: 'city' },
  { kind: 'ship', from: 'Tokio', to: 'Taipeh', dist: 1130, hours: 60, ship: 'ferry', shipName: 'MS Sakura Maru', sea: 0.4, sky: 'golden', water: 'Ostchinesisches Meer', land: 'peaks' },
  { kind: 'ship', from: 'Taipeh', to: 'Hongkong', dist: 440, hours: 24, ship: 'container', shipName: 'MV Formosa Star', sea: 0.35, sky: 'blue', water: 'Taiwanstraße', land: 'peaks' },
  { kind: 'ship', from: 'Hongkong', to: 'Singapur', dist: 1400, hours: 75, ship: 'container', shipName: 'MV Pearl River', sea: 0.4, sky: 'day', water: 'Südchinesisches Meer', land: 'city' },
  { kind: 'ship', from: 'Singapur', to: 'Kapstadt', dist: 5600, hours: 300, ship: 'container', shipName: 'MV Lion City', sea: 0.6, sky: 'golden', water: 'Indischer Ozean', land: 'table' },
  { kind: 'ship', from: 'Kapstadt', to: 'Rio de Janeiro', dist: 3280, hours: 175, ship: 'container', shipName: 'MV Cape Horizon', sea: 0.85, sky: 'grey', water: 'Südatlantik', land: 'peaks' },
  { kind: 'ship', from: 'Rio de Janeiro', to: 'New York', dist: 4160, hours: 220, ship: 'cruise', shipName: 'MS Copacabana', sea: 0.4, sky: 'day', water: 'Äquator · Karibik', land: 'city' },
  { kind: 'ship', from: 'New York', to: 'London', dist: 3150, hours: 168, ship: 'cruise', shipName: 'RMS Atlantic Queen', sea: 0.75, sky: 'grey', water: 'Nordatlantik', land: 'city' },
  { kind: 'ship', from: 'London', to: 'Amsterdam', dist: 200, hours: 12, ship: 'ferry', shipName: 'MS Nordzee', sea: 0.5, sky: 'night', water: 'Nordsee', land: 'flat' },
  { kind: 'ship', from: 'Amsterdam', to: 'Hamburg', dist: 280, hours: 26, ship: 'container', shipName: 'MV Elbe Express', sea: 0.55, sky: 'grey', water: 'Nordsee · Elbe', land: 'flat' },
  { kind: 'train', from: 'Hamburg Hbf', to: 'Frankfurt (Main) Hbf', dist: 525, hours: 3.67, sea: 0, sky: 'day', water: 'ICE 577', land: 'city',
    stations: [['Hamburg Hbf', 0], ['Hamburg-Harburg', 12], ['Hannover Hbf', 178], ['Göttingen', 287], ['Kassel-Wilhelmshöhe', 332], ['Fulda', 422], ['Hanau Hbf', 500], ['Frankfurt (Main) Hbf', 525]] },
];

/** per-device save game namespace for the tour (keeps it apart from Challenge+) */
export const TOUR_SEED = 880088;
