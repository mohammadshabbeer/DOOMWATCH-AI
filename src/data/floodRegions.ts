import {
  ElevationContext,
  FloodHistoricalSeries,
  FloodImpactAssessment,
  FloodRegionPreset,
  RainfallReport,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';

export const FLOOD_MONITORING_REGIONS: FloodRegionPreset[] = [
  {
    code: 'ASSAM_BRAHMAPUTRA',
    name: 'Assam — Brahmaputra Floodplain',
    country: 'India',
    stateDistrict: 'Assam / Kamrup & Kaziranga',
    cityVillage: 'Guwahati',
    lat: 26.1445,
    lon: 91.7362,
    upstreamLat: 26.7509,
    upstreamLon: 94.2037,
    bbox: [91.45, 25.95, 92.05, 26.35],
    riverBasin: 'Brahmaputra Basin',
    riverProximityKm: 1.8,
    landCoverType: 'Alluvial floodplain & wetlands',
    historicalFloodCount: 5,
  },
  {
    code: 'SYLHET_MEGHNA',
    name: 'Sylhet — Surma–Meghna Basin',
    country: 'Bangladesh',
    stateDistrict: 'Sylhet Division',
    cityVillage: 'Sylhet',
    lat: 24.8949,
    lon: 91.8687,
    upstreamLat: 25.18,
    upstreamLon: 92.05,
    bbox: [91.55, 24.68, 92.18, 25.12],
    riverBasin: 'Surma–Meghna Basin',
    riverProximityKm: 1.2,
    landCoverType: 'Low-lying haor wetlands & delta',
    historicalFloodCount: 5,
  },
  {
    code: 'KERALA_PERIYAR',
    name: 'Kerala — Periyar & Kochi Basin',
    country: 'India',
    stateDistrict: 'Kerala / Ernakulam',
    cityVillage: 'Aluva',
    lat: 10.1076,
    lon: 76.3516,
    upstreamLat: 10.18,
    upstreamLon: 76.72,
    bbox: [76.16, 9.92, 76.58, 10.28],
    riverBasin: 'Periyar Basin',
    riverProximityKm: 1.5,
    landCoverType: 'Coastal backwaters & peri-urban',
    historicalFloodCount: 4,
  },
  {
    code: 'BIHAR_KOSI',
    name: 'Bihar — Kosi & Ganga Floodplain',
    country: 'India',
    stateDistrict: 'Bihar / Saharsa & Supaul',
    cityVillage: 'Saharsa',
    lat: 25.88,
    lon: 86.59,
    upstreamLat: 26.52,
    upstreamLon: 86.93,
    bbox: [86.32, 25.66, 86.88, 26.12],
    riverBasin: 'Kosi–Ganga Basin',
    riverProximityKm: 2.1,
    landCoverType: 'Braided alluvial plain & agriculture',
    historicalFloodCount: 5,
  },
  {
    code: 'VALENCIA_TURIA',
    name: 'Valencia — Turia & Albufera Plain',
    country: 'Spain',
    stateDistrict: 'Valencian Community',
    cityVillage: 'Valencia',
    lat: 39.42,
    lon: -0.376,
    upstreamLat: 39.56,
    upstreamLon: -0.72,
    bbox: [-0.62, 39.24, -0.22, 39.58],
    riverBasin: 'Turia–Júcar Coastal Basin',
    riverProximityKm: 2.4,
    landCoverType: 'Mediterranean coastal plain & urban',
    historicalFloodCount: 3,
  },
  {
    code: 'SINDH_INDUS',
    name: 'Sindh — Lower Indus Plain',
    country: 'Pakistan',
    stateDistrict: 'Sindh / Dadu & Larkana',
    cityVillage: 'Dadu',
    lat: 26.7319,
    lon: 67.7769,
    upstreamLat: 27.69,
    upstreamLon: 68.85,
    bbox: [67.45, 26.48, 68.12, 27.02],
    riverBasin: 'Lower Indus Basin',
    riverProximityKm: 3.0,
    landCoverType: 'Flat alluvial basin & irrigated cropland',
    historicalFloodCount: 4,
  },
];

export const REGION_RIVER_CORRIDORS: Record<
  string,
  { riverName: string; coordinates: [number, number][] }
> = {
  ASSAM_BRAHMAPUTRA: {
    riverName: 'Brahmaputra River',
    coordinates: [
      [92.04, 26.27],
      [91.91, 26.22],
      [91.78, 26.19],
      [91.68, 26.17],
      [91.56, 26.14],
      [91.45, 26.11],
    ],
  },
  SYLHET_MEGHNA: {
    riverName: 'Surma–Meghna River',
    coordinates: [
      [92.14, 24.98],
      [92.01, 24.93],
      [91.87, 24.89],
      [91.74, 24.86],
      [91.58, 24.82],
    ],
  },
  KERALA_PERIYAR: {
    riverName: 'Periyar River',
    coordinates: [
      [76.56, 10.18],
      [76.45, 10.14],
      [76.35, 10.11],
      [76.26, 10.06],
      [76.19, 10.01],
    ],
  },
  BIHAR_KOSI: {
    riverName: 'Kosi River',
    coordinates: [
      [86.78, 26.11],
      [86.69, 25.98],
      [86.61, 25.88],
      [86.54, 25.78],
      [86.44, 25.68],
    ],
  },
  VALENCIA_TURIA: {
    riverName: 'Turia & Rambla del Poyo',
    coordinates: [
      [-0.6, 39.52],
      [-0.5, 39.48],
      [-0.41, 39.44],
      [-0.34, 39.41],
      [-0.29, 39.38],
    ],
  },
  SINDH_INDUS: {
    riverName: 'Indus River',
    coordinates: [
      [68.08, 26.98],
      [67.96, 26.86],
      [67.85, 26.74],
      [67.74, 26.62],
      [67.62, 26.5],
    ],
  },
};

export interface HistoricalBenchmarkSample {
  id: string;
  eventLabel: string;
  basin: string;
  date: string;
  forecastRain24hMm: number;
  recentRain24hMm: number;
  upstreamRain24hMm: number;
  riverDischargeRatio: number;
  riverRisePct: number;
  elevationM: number;
  slopePct: number;
  soilMoisture: number;
  historicalCount: number;
  floodOccurred: 0 | 1;
}

export const HISTORICAL_FLOOD_BENCHMARKS: HistoricalBenchmarkSample[] = [
  { id: 'HB-01', eventLabel: 'Assam Monsoon Surge 2022', basin: 'Brahmaputra', date: '2022-06-18', forecastRain24hMm: 112, recentRain24hMm: 96, upstreamRain24hMm: 134, riverDischargeRatio: 1.72, riverRisePct: 28, elevationM: 49, slopePct: 0.4, soilMoisture: 0.46, historicalCount: 5, floodOccurred: 1 },
  { id: 'HB-02', eventLabel: 'Sylhet Flash Inundation 2022', basin: 'Surma–Meghna', date: '2022-06-16', forecastRain24hMm: 148, recentRain24hMm: 121, upstreamRain24hMm: 185, riverDischargeRatio: 1.88, riverRisePct: 34, elevationM: 18, slopePct: 0.2, soilMoisture: 0.48, historicalCount: 5, floodOccurred: 1 },
  { id: 'HB-03', eventLabel: 'Kerala Periyar Extreme Rain 2018', basin: 'Periyar', date: '2018-08-15', forecastRain24hMm: 136, recentRain24hMm: 109, upstreamRain24hMm: 162, riverDischargeRatio: 1.94, riverRisePct: 39, elevationM: 14, slopePct: 0.6, soilMoisture: 0.47, historicalCount: 4, floodOccurred: 1 },
  { id: 'HB-04', eventLabel: 'Kosi Embankment Spill 2023', basin: 'Kosi–Ganga', date: '2023-08-14', forecastRain24hMm: 94, recentRain24hMm: 82, upstreamRain24hMm: 128, riverDischargeRatio: 1.65, riverRisePct: 24, elevationM: 41, slopePct: 0.3, soilMoisture: 0.44, historicalCount: 5, floodOccurred: 1 },
  { id: 'HB-05', eventLabel: 'Valencia DANA Flash Flood 2024', basin: 'Turia–Júcar', date: '2024-10-29', forecastRain24hMm: 164, recentRain24hMm: 92, upstreamRain24hMm: 190, riverDischargeRatio: 1.85, riverRisePct: 45, elevationM: 16, slopePct: 0.5, soilMoisture: 0.41, historicalCount: 3, floodOccurred: 1 },
  { id: 'HB-06', eventLabel: 'Sindh Super-Monsoon 2022', basin: 'Lower Indus', date: '2022-08-25', forecastRain24hMm: 108, recentRain24hMm: 118, upstreamRain24hMm: 142, riverDischargeRatio: 1.79, riverRisePct: 31, elevationM: 32, slopePct: 0.15, soilMoisture: 0.49, historicalCount: 4, floodOccurred: 1 },
  { id: 'HB-07', eventLabel: 'Assam Late Monsoon Peak 2024', basin: 'Brahmaputra', date: '2024-07-04', forecastRain24hMm: 88, recentRain24hMm: 79, upstreamRain24hMm: 110, riverDischargeRatio: 1.54, riverRisePct: 19, elevationM: 52, slopePct: 0.4, soilMoisture: 0.43, historicalCount: 5, floodOccurred: 1 },
  { id: 'HB-08', eventLabel: 'Sylhet Pre-Monsoon Overbank 2024', basin: 'Surma–Meghna', date: '2024-05-30', forecastRain24hMm: 96, recentRain24hMm: 84, upstreamRain24hMm: 124, riverDischargeRatio: 1.61, riverRisePct: 22, elevationM: 20, slopePct: 0.25, soilMoisture: 0.45, historicalCount: 5, floodOccurred: 1 },
  { id: 'HB-09', eventLabel: 'Assam Dry Winter Baseline 2024', basin: 'Brahmaputra', date: '2024-01-18', forecastRain24hMm: 2, recentRain24hMm: 0, upstreamRain24hMm: 4, riverDischargeRatio: 0.42, riverRisePct: -2, elevationM: 52, slopePct: 0.4, soilMoisture: 0.18, historicalCount: 5, floodOccurred: 0 },
  { id: 'HB-10', eventLabel: 'Sylhet Post-Monsoon Clear 2023', basin: 'Surma–Meghna', date: '2023-11-12', forecastRain24hMm: 6, recentRain24hMm: 4, upstreamRain24hMm: 8, riverDischargeRatio: 0.58, riverRisePct: -4, elevationM: 19, slopePct: 0.2, soilMoisture: 0.24, historicalCount: 5, floodOccurred: 0 },
  { id: 'HB-11', eventLabel: 'Kerala Moderate Shower 2023', basin: 'Periyar', date: '2023-06-22', forecastRain24hMm: 34, recentRain24hMm: 28, upstreamRain24hMm: 41, riverDischargeRatio: 0.88, riverRisePct: 5, elevationM: 22, slopePct: 0.9, soilMoisture: 0.31, historicalCount: 4, floodOccurred: 0 },
  { id: 'HB-12', eventLabel: 'Bihar Dry Spring 2024', basin: 'Kosi–Ganga', date: '2024-04-09', forecastRain24hMm: 1, recentRain24hMm: 0, upstreamRain24hMm: 3, riverDischargeRatio: 0.36, riverRisePct: -1, elevationM: 43, slopePct: 0.3, soilMoisture: 0.14, historicalCount: 5, floodOccurred: 0 },
  { id: 'HB-13', eventLabel: 'Valencia Summer Dry 2024', basin: 'Turia–Júcar', date: '2024-07-19', forecastRain24hMm: 0, recentRain24hMm: 0, upstreamRain24hMm: 0, riverDischargeRatio: 0.28, riverRisePct: 0, elevationM: 28, slopePct: 1.1, soilMoisture: 0.12, historicalCount: 3, floodOccurred: 0 },
  { id: 'HB-14', eventLabel: 'Sindh Normal Irrigation Flow 2023', basin: 'Lower Indus', date: '2023-03-14', forecastRain24hMm: 4, recentRain24hMm: 2, upstreamRain24hMm: 5, riverDischargeRatio: 0.62, riverRisePct: 2, elevationM: 35, slopePct: 0.2, soilMoisture: 0.2, historicalCount: 4, floodOccurred: 0 },
  { id: 'HB-15', eventLabel: 'Assam Brief Squall No Flood 2024', basin: 'Brahmaputra', date: '2024-04-28', forecastRain24hMm: 42, recentRain24hMm: 19, upstreamRain24hMm: 38, riverDischargeRatio: 0.91, riverRisePct: 6, elevationM: 54, slopePct: 0.5, soilMoisture: 0.29, historicalCount: 5, floodOccurred: 0 },
  { id: 'HB-16', eventLabel: 'Valencia Autumn Shower No Flood 2023', basin: 'Turia–Júcar', date: '2023-09-21', forecastRain24hMm: 29, recentRain24hMm: 15, upstreamRain24hMm: 32, riverDischargeRatio: 0.74, riverRisePct: 4, elevationM: 26, slopePct: 1.0, soilMoisture: 0.23, historicalCount: 3, floodOccurred: 0 },
];

function createDemoSvgDataUrl(kind: 'before' | 'after'): string {
  const waterColor = kind === 'before' ? '#122633' : '#081b29';
  const landColor = kind === 'before' ? '#2c4234' : '#24372c';
  const floodPath =
    kind === 'after'
      ? `<path d="M0 115 Q160 85 320 135 T640 120 L640 275 Q480 315 310 265 T0 285 Z" fill="#071926" opacity="0.92"/>
         <ellipse cx="215" cy="195" rx="95" ry="42" fill="#061622" opacity="0.94"/>
         <ellipse cx="470" cy="215" rx="110" ry="48" fill="#061622" opacity="0.94"/>`
      : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
    <rect width="640" height="420" fill="${landColor}"/>
    <path d="M0 40 L640 20 L640 420 L0 420 Z" fill="#324b3a" opacity="0.45"/>
    <path d="M0 175 Q170 155 325 190 T640 182 L640 218 Q470 226 320 220 T0 206 Z" fill="${waterColor}"/>
    ${floodPath}
    <g stroke="#526b5c" stroke-width="1" opacity="0.35">
      <line x1="90" y1="0" x2="120" y2="420"/>
      <line x1="340" y1="0" x2="310" y2="420"/>
      <line x1="0" y1="320" x2="640" y2="305"/>
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const DEMO_FLOOD_CASE_STUDY = {
  title: 'Meghna–Surma Basin Monsoon Flood Verification (Demonstration Study)',
  summary:
    'Isolated demonstration dataset contrasting a dry-season baseline with peak monsoon overbank inundation.',
  region: FLOOD_MONITORING_REGIONS[1],
  beforeDate: '2026-01-18',
  afterDate: '2026-06-24',
  sensorSource: 'Demonstration Sentinel-1 SAR Case Study (Isolated)',
  resolutionMetersPerPixel: 10,
  beforeUrl: createDemoSvgDataUrl('before'),
  afterUrl: createDemoSvgDataUrl('after'),
};

export const DEMO_WEATHER_REPORT: WeatherForecastReport = {
  regionName: FLOOD_MONITORING_REGIONS[0].name,
  lat: FLOOD_MONITORING_REGIONS[0].lat,
  lon: FLOOD_MONITORING_REGIONS[0].lon,
  source: 'Demonstration Weather Scenario (Simulated)',
  upstreamSource: 'Demonstration Upstream Catchment',
  spatialResolution: '~11 km demo grid',
  observationTimestamp: new Date().toISOString(),
  retrievedAt: new Date().toISOString(),
  mode: 'demo',
  current: {
    temperatureC: 27.4,
    humidityPct: 91,
    weatherCode: 65,
    weatherCondition: 'Heavy monsoon rain (Demo)',
    windSpeedKmh: 24.5,
    soilMoistureM3M3: 0.44,
  },
  observedRainfall: {
    last24hMm: 86.4,
    last7dMm: 294.2,
    upstream24hMm: 118.5,
  },
  forecastRainfall: {
    next24hMm: 98.2,
    next48hMm: 164.0,
    next72hMm: 212.6,
    upstreamNext24hMm: 132.0,
    peakHourlyMm: 14.8,
  },
  supportedHorizons: [24, 48, 72],
  hourlySeries: Array.from({ length: 24 }, (_, idx) => {
    const dt = new Date(Date.now() + (idx - 8) * 3600000);
    const rain = idx >= 6 && idx <= 18 ? Number((4.5 + Math.sin(idx * 0.45) * 3.8 + 2.5).toFixed(1)) : 1.4;
    return {
      timestamp: dt.toISOString(),
      label: dt.toISOString().slice(11, 16),
      precipitationMm: rain,
      cumulativeMm: Number(((idx + 1) * 4.2).toFixed(1)),
      soilMoisture: 0.42 + idx * 0.002,
      temperatureC: 27,
      humidityPct: 90,
      isForecast: idx >= 8,
    };
  }),
  caveat: 'Demonstration mode uses an illustrative monsoon scenario isolated from live API telemetry.',
};

export const DEMO_RIVER_REPORT: RiverMonitoringReport = {
  regionCode: FLOOD_MONITORING_REGIONS[0].code,
  regionName: FLOOD_MONITORING_REGIONS[0].name,
  riverBasin: FLOOD_MONITORING_REGIONS[0].riverBasin,
  lat: FLOOD_MONITORING_REGIONS[0].lat,
  lon: FLOOD_MONITORING_REGIONS[0].lon,
  mode: 'demo',
  glofas: {
    available: true,
    source: 'Demonstration River Discharge Scenario (Isolated)',
    retrievedAt: new Date().toISOString(),
    observationDate: new Date().toISOString().slice(0, 10),
    currentDischargeM3s: 14820,
    previousDischargeM3s: 12150,
    changePct: 22.0,
    forecastPeakM3s: 17450,
    historicalMeanM3s: 8900,
    historicalP75M3s: 11600,
    trend: 'rising',
    series: Array.from({ length: 10 }, (_, idx) => {
      const dt = new Date(Date.now() + (idx - 4) * 86400000).toISOString().slice(0, 10);
      return {
        date: dt,
        label: dt.slice(5),
        dischargeM3s: Math.round(10400 + idx * 920),
        meanM3s: 8900,
        p75M3s: 11600,
        isForecast: idx > 4,
      };
    }),
    caveat: 'Demonstration river hydrograph isolated from live Copernicus GloFAS telemetry.',
  },
  manualGauges: [],
  officialGaugeIntegrationNote: 'Demonstration mode active; switch to Live Mode for real GloFAS telemetry.',
};

export const DEMO_ELEVATION_CONTEXT: ElevationContext = {
  lat: FLOOD_MONITORING_REGIONS[0].lat,
  lon: FLOOD_MONITORING_REGIONS[0].lon,
  elevationMeters: 48,
  slopePercent: 0.42,
  drainageSusceptibility: 'High (Low-Lying Flat)',
  source: 'Demonstration Terrain Context',
  retrievedAt: new Date().toISOString(),
};

export const DEMO_FLOOD_RAINFALL: RainfallReport = {
  regionName: FLOOD_MONITORING_REGIONS[1].name,
  lat: FLOOD_MONITORING_REGIONS[1].lat,
  lon: FLOOD_MONITORING_REGIONS[1].lon,
  window: '24h',
  source: 'Demonstration Precipitation Series',
  measurementType: 'Simulated Monsoon Rainfall',
  observationTimestamp: new Date().toISOString(),
  retrievedAt: new Date().toISOString(),
  spatialResolution: '~10 km',
  latestMm: 11.2,
  accumulatedMm: 94.6,
  peakMm: 15.4,
  trend: 'increasing',
  units: 'mm',
  mode: 'demo',
  series: Array.from({ length: 12 }, (_, idx) => ({
    timestamp: new Date(Date.now() - (11 - idx) * 7200000).toISOString(),
    label: `${String(idx * 2).padStart(2, '0')}:00`,
    precipitationMm: Number((4.5 + (idx % 5) * 2.4).toFixed(1)),
    cumulativeMm: Number(((idx + 1) * 7.8).toFixed(1)),
  })),
  caveat: 'Illustrative rainfall scenario for Demonstration Mode only.',
};

export const DEMO_FLOOD_IMPACT_FALLBACK: FloodImpactAssessment = {
  regionName: FLOOD_MONITORING_REGIONS[1].name,
  dataSource: 'Demonstration Infrastructure Reference (Isolated)',
  retrievedAt: new Date().toISOString(),
  mode: 'demo',
  exposureType: 'observed_flood_impact',
  bbox: FLOOD_MONITORING_REGIONS[1].bbox,
  counts: {
    buildingsTotal: 420,
    buildingsIntersecting: 128,
    roadsTotal: 64,
    roadsIntersecting: 19,
    bridgesIntersecting: 4,
    hospitalsTotal: 5,
    hospitalsIntersecting: 1,
    schoolsIntersecting: 6,
    sheltersAvailable: 8,
    settlementsIntersecting: 11,
    agriculturalAreasIntersecting: 24,
  },
  affectedLandAreaKm2: 18.4,
  exposedPopulationNote:
    'Demonstration exposure counts reflect intersecting map features only; verified population counts require local census integration.',
  affectedSettlements: [
    { id: 'demo-s1', name: 'Lowland River Ward A', type: 'settlement', lat: 24.89, lon: 91.86, intersectsFlood: true, exposureBasis: 'observed_satellite' },
    { id: 'demo-s2', name: 'Haor Embankment Village', type: 'settlement', lat: 24.91, lon: 91.91, intersectsFlood: true, exposureBasis: 'observed_satellite' },
  ],
  affectedRoads: [
    { id: 'demo-r1', name: 'Basin Trunk Corridor N2', type: 'road', lat: 24.88, lon: 91.84, intersectsFlood: true, exposureBasis: 'observed_satellite' },
  ],
  nearbyHospitalsAndShelters: [
    { id: 'demo-h1', name: 'District General Hospital (Higher Ground)', type: 'hospital', lat: 24.92, lon: 91.85, intersectsFlood: false },
    { id: 'demo-sh1', name: 'Regional Flood Relief Shelter', type: 'shelter', lat: 24.93, lon: 91.88, intersectsFlood: false },
  ],
  criticalInfrastructure: [
    { id: 'demo-b1', name: 'Surma River Bridge Crossing', type: 'bridge', lat: 24.895, lon: 91.87, intersectsFlood: true, exposureBasis: 'observed_satellite' },
  ],
  allFeatures: [
    { id: 'demo-s1', name: 'Lowland River Ward A', type: 'settlement', lat: 24.89, lon: 91.86, intersectsFlood: true, exposureBasis: 'observed_satellite' },
    { id: 'demo-r1', name: 'Basin Trunk Corridor N2', type: 'road', lat: 24.88, lon: 91.84, intersectsFlood: true, exposureBasis: 'observed_satellite' },
    { id: 'demo-h1', name: 'District General Hospital (Higher Ground)', type: 'hospital', lat: 24.92, lon: 91.85, intersectsFlood: false },
    { id: 'demo-sh1', name: 'Regional Flood Relief Shelter', type: 'shelter', lat: 24.93, lon: 91.88, intersectsFlood: false },
  ],
  disclaimer: 'Demonstration impact profile isolated from live OpenStreetMap Overpass queries.',
};

export const DEMO_FLOOD_HISTORY_SERIES: FloodHistoricalSeries[] = [
  {
    id: 'HIST-MEGHNA-DEMO',
    title: 'Surma–Meghna Seasonal Flood Progression (Reference Timeline)',
    mode: 'demo',
    regionName: FLOOD_MONITORING_REGIONS[1].name,
    riverBasin: FLOOD_MONITORING_REGIONS[1].riverBasin,
    lat: FLOOD_MONITORING_REGIONS[1].lat,
    lon: FLOOD_MONITORING_REGIONS[1].lon,
    bbox: FLOOD_MONITORING_REGIONS[1].bbox,
    repeatedlyAffectedZones: ['Central Haor Lowlands', 'Surma South Bank', 'Eastern Floodplain Corridor'],
    observations: [
      {
        id: 'obs-1',
        date: '2026-01-18',
        label: 'Dry-Season Baseline',
        sensor: 'Sentinel-1 SAR GRD',
        imageUrl: DEMO_FLOOD_CASE_STUDY.beforeUrl,
        floodedAreaKm2: 1.2,
        floodedPct: 1.4,
        rainfall24hMm: 3.0,
        riverDischargeM3s: 3400,
        notes: 'Normal dry-season river channel confined within permanent banks.',
      },
      {
        id: 'obs-2',
        date: '2026-05-29',
        label: 'Early Monsoon Rise',
        sensor: 'Sentinel-1 SAR GRD',
        imageUrl: DEMO_FLOOD_CASE_STUDY.afterUrl,
        floodedAreaKm2: 9.8,
        floodedPct: 11.6,
        rainfall24hMm: 62.4,
        riverDischargeM3s: 9850,
        notes: 'Initial overbank inundation along low-lying agricultural haor basins.',
      },
      {
        id: 'obs-3',
        date: '2026-06-24',
        label: 'Peak Monsoon Extent',
        sensor: 'Sentinel-1 SAR GRD',
        imageUrl: DEMO_FLOOD_CASE_STUDY.afterUrl,
        floodedAreaKm2: 18.4,
        floodedPct: 21.8,
        rainfall24hMm: 94.6,
        riverDischargeM3s: 14820,
        notes: 'Peak floodplain water expansion observed under dense storm cloud cover.',
      },
    ],
  },
];
