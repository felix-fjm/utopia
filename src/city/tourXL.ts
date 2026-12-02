/**
 * City-Tour XL: the same 14 cities, but big tours – 10 gates per city, each kilometres apart at a
 * named destination (Sydney: Harbour Bridge → halfway to Manly → harbour entrance → Bondi …).
 * [lat, lon, m above sea, name]
 */
import { TOUR, TourWorld } from './tour';

type G = [number, number, number, string];

const XL: G[][] = [
  // Sydney
  [[-33.8523, 151.2108, 190, 'Harbour Bridge'], [-33.8400, 151.2550, 90, 'Halber Weg nach Manly'], [-33.8290, 151.2890, 130, 'Hafeneinfahrt · The Heads'],
   [-33.8915, 151.2767, 70, 'Bondi Beach'], [-33.9205, 151.2590, 70, 'Coogee'], [-34.0000, 151.2050, 90, 'Botany Bay'],
   [-33.8705, 151.2089, 380, 'Sydney Tower'], [-33.8480, 151.1720, 70, 'Cockatoo Island'], [-33.8470, 151.0690, 110, 'Olympic Park'], [-33.8568, 151.2153, 130, 'Opernhaus']],
  // Auckland
  [[-36.8290, 174.7460, 110, 'Harbour Bridge'], [-36.8270, 174.8130, 120, 'Devonport · North Head'], [-36.7860, 174.8600, 330, 'Rangitoto'],
   [-36.8480, 174.8330, 70, 'Mission Bay'], [-36.8770, 174.7640, 270, 'Mount Eden'], [-36.9000, 174.7830, 250, 'One Tree Hill'],
   [-36.9480, 174.7300, 80, 'Manukau Harbour'], [-36.9370, 174.6550, 450, 'Titirangi'], [-36.8484, 174.7622, 390, 'Sky Tower'], [-36.8420, 174.7580, 80, 'Viaduct Harbour']],
  // Honolulu
  [[21.2760, -157.8270, 80, 'Waikiki'], [21.2620, -157.8060, 330, 'Diamond Head'], [21.2690, -157.6940, 90, 'Hanauma Bay'],
   [21.2810, -157.6800, 420, 'Koko Crater'], [21.3100, -157.6500, 260, 'Makapuʻu Point'], [21.3400, -157.6950, 70, 'Waimānalo Bay'],
   [21.3670, -157.7930, 650, 'Nuʻuanu Pali'], [21.3650, -157.9500, 90, 'Pearl Harbor'], [21.3060, -157.8800, 90, 'Hafen Honolulu'], [21.3070, -157.8660, 160, 'Aloha Tower']],
  // Tokio
  [[35.6365, 139.7633, 170, 'Rainbow Bridge'], [35.6586, 139.7454, 380, 'Tokyo Tower'], [35.6595, 139.7005, 260, 'Shibuya'],
   [35.6900, 139.6920, 330, 'Shinjuku'], [35.6852, 139.7528, 130, 'Kaiserpalast'], [35.7148, 139.7740, 130, 'Ueno-Park'],
   [35.7101, 139.8107, 690, 'Tokyo Skytree'], [35.6450, 139.7900, 90, 'Toyosu'], [35.6400, 139.8620, 90, 'Kasai-Rinkai-Park'], [35.6270, 139.7750, 110, 'Odaiba']],
  // Taipeh
  [[25.0336, 121.5648, 570, 'Taipei 101'], [25.0270, 121.5760, 360, 'Elephant Mountain'], [25.0760, 121.5450, 90, 'Keelung-Fluss'],
   [25.1700, 121.5500, 1250, 'Qixing-Berg · Yangmingshan'], [25.1370, 121.5060, 220, 'Beitou'], [25.1700, 121.4400, 90, 'Tamsui'],
   [25.1180, 121.4650, 90, 'Guandu'], [25.0600, 121.5080, 90, 'Dadaocheng'], [25.0350, 121.5200, 160, 'Chiang-Kai-shek-Gedenkhalle'], [25.0400, 121.5650, 260, 'Xinyi']],
  // Hongkong
  [[22.2900, 114.1650, 90, 'Victoria Harbour'], [22.2710, 114.1500, 650, 'Victoria Peak'], [22.2480, 114.1530, 90, 'Aberdeen'],
   [22.2360, 114.1970, 90, 'Repulse Bay'], [22.2190, 114.2110, 90, 'Stanley'], [22.2830, 114.2370, 90, 'Lei Yue Mun'],
   [22.3060, 114.2150, 90, 'Kai Tak'], [22.3520, 114.1870, 620, 'Lion Rock'], [22.3500, 114.0740, 260, 'Tsing-Ma-Brücke'], [22.3035, 114.1601, 560, 'ICC']],
  // Singapur
  [[1.2834, 103.8607, 280, 'Marina Bay Sands'], [1.2893, 103.8631, 210, 'Singapore Flyer'], [1.3000, 103.9100, 70, 'East Coast Park'],
   [1.3900, 103.9900, 90, 'Changi Beach'], [1.4100, 103.9600, 90, 'Pulau Ubin'], [1.3540, 103.7760, 260, 'Bukit Timah'],
   [1.3400, 103.7250, 90, 'Jurong Lake'], [1.2490, 103.8300, 130, 'Sentosa'], [1.2650, 103.8200, 90, 'HarbourFront'], [1.2790, 103.8510, 340, 'Central Business District']],
  // Kapstadt
  [[-33.9036, 18.4207, 90, 'V&A Waterfront'], [-33.8070, 18.3660, 90, 'Robben Island'], [-33.9350, 18.3890, 740, 'Lion’s Head'],
   [-33.9500, 18.3770, 90, 'Camps Bay'], [-34.0000, 18.3400, 130, 'Llandudno'], [-34.0450, 18.3550, 90, 'Hout Bay'],
   [-34.0130, 18.4100, 460, 'Constantia Nek'], [-33.9880, 18.4320, 260, 'Kirstenbosch'], [-33.9628, 18.4098, 1190, 'Tafelberg'], [-33.9250, 18.4200, 260, 'City Bowl']],
  // Rio
  [[-22.9492, -43.1545, 450, 'Zuckerhut'], [-22.9077, -43.1257, 90, 'Niterói · MAC'], [-22.8700, -43.1700, 130, 'Rio-Niterói-Brücke'],
   [-22.9122, -43.2302, 130, 'Maracanã'], [-22.9519, -43.2105, 820, 'Christusstatue'], [-22.9730, -43.2100, 90, 'Lagoa'],
   [-22.9870, -43.2420, 620, 'Dois Irmãos'], [-22.9980, -43.2840, 920, 'Pedra da Gávea'], [-22.9711, -43.1822, 90, 'Copacabana'], [-22.9450, -43.1800, 110, 'Botafogo']],
  // New York
  [[40.6892, -74.0445, 150, 'Freiheitsstatue'], [40.6066, -74.0447, 260, 'Verrazzano Bridge'], [40.5740, -73.9850, 90, 'Coney Island'],
   [40.7061, -73.9969, 150, 'Brooklyn Bridge'], [40.7620, -73.9500, 90, 'Roosevelt Island'], [40.7850, -73.9620, 110, 'Central Park'],
   [40.8517, -73.9527, 230, 'George Washington Bridge'], [40.7700, -74.0000, 90, 'Hudson'], [40.7484, -73.9857, 500, 'Empire State Building'], [40.7127, -74.0134, 600, 'One World Trade Center']],
  // London
  [[51.5055, -0.0754, 130, 'Tower Bridge'], [51.5050, -0.0200, 300, 'Canary Wharf'], [51.4970, 0.0370, 90, 'Thames Barrier'],
   [51.4769, -0.0005, 130, 'Greenwich'], [51.4200, -0.0730, 340, 'Crystal Palace'], [51.4340, -0.2140, 130, 'Wimbledon'],
   [51.4430, -0.2750, 130, 'Richmond Park'], [51.4787, -0.2956, 90, 'Kew Gardens'], [51.5073, -0.1657, 110, 'Hyde Park'], [51.5033, -0.1196, 180, 'London Eye']],
  // Amsterdam
  [[52.3800, 4.9000, 90, 'Centraal Station · IJ'], [52.4740, 4.8170, 90, 'Zaanse Schans'], [52.4630, 4.5700, 90, 'IJmuiden'],
   [52.3810, 4.6370, 130, 'Haarlem'], [52.3300, 4.8400, 90, 'Amsterdamse Bos'], [52.3600, 4.8852, 110, 'Rijksmuseum'],
   [52.3450, 4.9100, 70, 'Amstel'], [52.3330, 5.0700, 90, 'Muiderslot'], [52.3810, 4.9900, 70, 'Durgerdam'], [52.3843, 4.9022, 160, 'A’DAM Toren']],
  // Hamburg
  [[53.5413, 9.9841, 170, 'Elbphilharmonie'], [53.5300, 9.9300, 190, 'Köhlbrandbrücke'], [53.5580, 9.8100, 90, 'Blankenese'],
   [53.5360, 9.8380, 90, 'Finkenwerder'], [53.5000, 10.0100, 90, 'Wilhelmsburg'], [53.5650, 10.0050, 70, 'Außenalster'],
   [53.5960, 10.0100, 130, 'Stadtpark'], [53.5630, 9.9760, 330, 'Fernsehturm'], [53.5484, 9.9790, 190, 'Michel'], [53.5435, 9.9930, 90, 'Speicherstadt']],
  // Frankfurt
  [[50.1080, 8.6800, 130, 'Mainufer · Skyline'], [50.1123, 8.6527, 310, 'Messeturm'], [50.0830, 8.7020, 130, 'Goetheturm · Stadtwald'],
   [50.1050, 8.7600, 90, 'Offenbach'], [50.1580, 8.7650, 210, 'Berger Rücken'], [50.2320, 8.4570, 960, 'Großer Feldberg'],
   [50.1010, 8.5450, 110, 'Höchst'], [50.1370, 8.6510, 380, 'Europaturm'], [50.1095, 8.7030, 240, 'EZB'], [50.1110, 8.6735, 340, 'Bankentürme · Finale']],
];

export const TOUR_XL: TourWorld[] = TOUR.map((w, i) => ({
  ...w,
  path: XL[i].map(([la, lo, h]) => [la, lo, h] as [number, number, number]),
  names: XL[i].map((g) => g[3]),
  exact: true,
  gates: XL[i].length,
  gateScale: Math.max(2.4, w.gateScale + 0.9),
  intro: `Große Tour: ${XL[i].map((g) => g[3]).join(' → ')}.`,
  name: w.name,
}));

export const TOUR_XL_SEED = 880099;
