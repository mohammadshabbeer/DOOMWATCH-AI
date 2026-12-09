import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AuthRequest, optionalAuth, requireAuth } from './src/middleware/auth.ts';
import {
  createStandaloneFloodAlert,
  deleteFloodAnalysisById,
  getFloodAnalysisById,
  listCustomRegions,
  listFloodAlerts,
  listFloodAnalyses,
  listFloodPredictions,
  listGeneratedReports,
  listManualRiverGauges,
  logGeneratedReport,
  recordRainfallLog,
  recordSatelliteSearchCache,
  saveCustomRegion,
  saveFloodAnalysisRecord,
  saveFloodPrediction,
  saveManualRiverGauge,
  updateFloodAlertStatus,
  updateFloodAnalysisExplanation,
} from './src/db/repository.ts';
import {
  FloodAlertRecord,
  FloodAlertStatus,
  FloodAnalysisRecord,
  FloodDetectionMethod,
  FloodPredictionRecord,
  FloodRegionPreset,
  MappedGeoFeature,
  SceneFloodAnalysisResult,
} from './src/types/flood.ts';
import {
  fetchVerifiedScenePreview,
  getInitialSatelliteTestCases,
  processSentinel1SceneForAoi,
  runSatelliteValidationTestCase,
  searchVerifiedSatelliteScenes,
  validateAoiBbox,
} from './src/server/sarProcessor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Confined local file storage for uploaded satellite rasters & generated flood masks
const UPLOADS_DIR = path.resolve(__dirname, 'data', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
};
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function persistDataUrlIfNeeded(maybeDataUrl: unknown, prefix: string): string {
  if (typeof maybeDataUrl !== 'string' || !maybeDataUrl) return '';
  if (maybeDataUrl.startsWith('/api/uploads/') || maybeDataUrl.startsWith('/src/assets/')) {
    return maybeDataUrl;
  }

  const match = maybeDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Unsupported image encoding. Only PNG, JPEG, or WebP rendered imagery can be saved.');
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIMES[mime];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Uploaded image exceeds the 12 MB server storage limit.');
  }

  const safeName = `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, safeName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid file storage path.');
  }

  fs.writeFileSync(targetPath, buffer);
  return `/api/uploads/${safeName}`;
}

function safeDeleteUploadedFile(urlPath: unknown): void {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/api/uploads/')) return;
  const filename = urlPath.replace('/api/uploads/', '');
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/.test(filename)) return;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup failures
    }
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Point-in-polygon helper for GeoJSON flood extent polygon intersection
function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function decodeWmoWeather(code: number | null): string {
  if (code === null || !Number.isFinite(code)) return 'Unavailable';
  if (code === 0) return 'Clear sky';
  if (code <= 3) return 'Partly cloudy / overcast';
  if (code === 45 || code === 48) return 'Fog / mist';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 63) return 'Light to moderate rain';
  if (code >= 65 && code <= 67) return 'Heavy rain';
  if (code >= 71 && code <= 77) return 'Snow / sleet';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 95) return 'Thunderstorm / convective rainfall';
  return `Weather code ${code}`;
}

function pointIntersectsFloodGeoJson(
  lon: number,
  lat: number,
  extentGeoJson: any,
  fallbackBbox: [number, number, number, number]
): boolean {
  if (extentGeoJson && Array.isArray(extentGeoJson.features) && extentGeoJson.features.length > 0) {
    for (const f of extentGeoJson.features) {
      const layer = f?.properties?.layer;
      if (layer !== 'flood_extent' && layer !== 'predicted_risk_zone') continue;
      const ring = f?.geometry?.coordinates?.[0];
      if (Array.isArray(ring) && pointInRing(lon, lat, ring)) {
        return true;
      }
    }
    return false;
  }
  const [minLon, minLat, maxLon, maxLat] = fallbackBbox;
  const padLon = (maxLon - minLon) * 0.22;
  const padLat = (maxLat - minLat) * 0.22;
  return (
    lon >= minLon + padLon &&
    lon <= maxLon - padLon &&
    lat >= minLat + padLat &&
    lat <= maxLat - padLat
  );
}

function buildFloodAssistantContext(params: {
  analysis?: any;
  prediction?: any;
  weather?: any;
  river?: any;
  elevation?: any;
  rainfall?: any;
  impact?: any;
  region?: any;
}): string {
  const { analysis, prediction, weather, river, elevation, rainfall, impact, region } = params;
  const rec = analysis || null;
  const pred = prediction || null;
  const loc = rec?.location || region || {};
  const m = rec?.metrics || null;
  const imp = impact || rec?.impact || null;
  const rain = rainfall || rec?.rainfall || null;

  return JSON.stringify(
    {
      selected_region: {
        name: loc.name || 'Unspecified',
        country: loc.country || 'Unspecified',
        river_basin: loc.riverBasin || 'Unspecified',
        lat: loc.lat ?? 'Unavailable',
        lon: loc.lon ?? 'Unavailable',
      },
      predictive_flood_risk_model: pred
        ? {
            prediction_id: pred.id,
            data_mode: pred.mode === 'demo' ? 'DEMONSTRATION CASE STUDY (SAMPLE)' : 'LIVE MODEL ASSESSMENT',
            model_type: pred.modelLabel,
            is_preliminary_baseline: pred.isPreliminaryBaseline,
            forecast_horizon_hours: pred.horizonHours,
            risk_category: pred.riskCategory,
            risk_score_0_to_100: pred.riskScore,
            calibrated_probability: pred.calibratedProbability ?? 'Not calibrated (preliminary rule baseline)',
            data_completeness_pct: pred.dataCompletenessPct,
            uncertainty: pred.uncertaintyLabel,
            main_contributing_factors: pred.mainContributingFactors,
            plain_explanation: pred.plainExplanation,
            suggested_preparedness_actions: pred.suggestedPreparednessActions,
          }
        : 'Unavailable — run Flood Prediction Engine first',
      weather_and_forecast: weather
        ? {
            source: weather.source,
            mode: weather.mode,
            observation_timestamp: weather.observationTimestamp,
            current_weather: weather.current,
            observed_rainfall_mm: weather.observedRainfall,
            forecast_rainfall_mm: weather.forecastRainfall,
          }
        : 'Unavailable',
      river_monitoring: river
        ? {
            glofas_available: river.glofas?.available,
            glofas_source: river.glofas?.source,
            current_discharge_m3s: river.glofas?.currentDischargeM3s ?? 'Unavailable',
            previous_discharge_m3s: river.glofas?.previousDischargeM3s ?? 'Unavailable',
            change_pct: river.glofas?.changePct ?? 'Unavailable',
            forecast_peak_m3s: river.glofas?.forecastPeakM3s ?? 'Unavailable',
            historical_p75_m3s: river.glofas?.historicalP75M3s ?? 'Unavailable',
            trend: river.glofas?.trend,
            manual_authorized_gauges: (river.manualGauges || []).slice(0, 3),
          }
        : 'Unavailable',
      terrain_elevation: elevation
        ? {
            elevation_meters: elevation.elevationMeters ?? 'Unavailable',
            slope_percent: elevation.slopePercent ?? 'Unavailable',
            drainage_susceptibility: elevation.drainageSusceptibility ?? 'Unavailable',
            source: elevation.source,
          }
        : 'Unavailable',
      satellite_flood_verification: rec
        ? {
            analysis_id: rec.id,
            data_mode: rec.mode === 'demo' ? 'DEMONSTRATION CASE STUDY (SAMPLE)' : 'LIVE SATELLITE VERIFICATION',
            sensor_source: rec.sensorSource,
            dates: { before: rec.beforeDate, after: rec.afterDate },
            method: m?.detectionMethodLabel,
            flooded_area_pct: m?.floodedAreaPct,
            flooded_area_km2: m?.floodedAreaKm2 ?? 'Unavailable (no CRS/scale)',
            permanent_water_pct: m?.permanentWaterPct,
            limitations: m?.limitations || [],
          }
        : 'No satellite verification run yet (optional for pre-flood prediction)',
      rainfall_gpm_archive: rain
        ? {
            source: rain.source,
            window: rain.window,
            accumulated_mm: rain.accumulatedMm,
            trend: rain.trend,
          }
        : 'Not loaded',
      geospatial_impact_osm: imp
        ? {
            exposure_type: imp.exposureType || 'observed_flood_impact',
            data_source: imp.dataSource,
            buildings_intersecting: imp.counts?.buildingsIntersecting,
            roads_intersecting: imp.counts?.roadsIntersecting,
            bridges_intersecting: imp.counts?.bridgesIntersecting,
            settlements_intersecting: imp.affectedSettlements?.map((s: any) => s.name) || [],
            affected_roads: imp.affectedRoads?.slice(0, 10).map((rd: any) => rd.name) || [],
            nearby_hospitals_and_shelters:
              imp.nearbyHospitalsAndShelters?.slice(0, 8).map((h: any) => `${h.name} (${h.type}, intersects=${h.intersectsFlood})`) || [],
            exposed_population_note: imp.exposedPopulationNote,
          }
        : 'Unavailable — run Impact Assessment first',
    },
    null,
    2
  );
}

const FLOOD_ASSISTANT_SYSTEM_PROMPT = `You are the DOOMWATCH AI Predictive Flood Intelligence & Early Warning Assistant supporting citizens, hydrologists, and disaster-management authorities.

STRICT GROUNDING & SCIENTIFIC HONESTY RULES:
1. Answer strictly using the provided JSON context (predictive flood model, Open-Meteo weather forecast, GloFAS river discharge / manual river gauges, Copernicus DEM terrain, satellite flood verification, and OpenStreetMap infrastructure exposure).
2. NEVER invent missing river gauge levels, rainfall amounts, flood area km², population counts, village names, or road names. If a field is "Unavailable", say so plainly.
3. Explicitly label the evidence basis for every key claim in your response using clear tags:
   - [Observation] (recent rainfall, river discharge/manual gauges, satellite flood detection)
   - [Forecast] (Open-Meteo precipitation forecast, GloFAS forecast peak)
   - [Model Prediction] (DOOMWATCH preliminary baseline / Logistic Regression / Decision-Tree Ensemble risk assessment)
   - [Historical Data] (past basin flood susceptibility)
4. Clearly distinguish predicted flood risk zones from confirmed satellite-detected flood extent, and predicted infrastructure exposure from verified ground damage.
5. Never claim a road or evacuation route is "safe" without verified ground road accessibility.
6. If any record is in DEMONSTRATION CASE STUDY mode, explicitly state that those figures are from the demonstration case study.
7. Keep responses structured, clear, concise (4–7 bullet points or short paragraphs), understandable to ordinary users and actionable for authorities, noting that human authorization is required before official public warnings.`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '36mb' }));

  // 1. Service Capabilities & External Connector Readiness (no internal DB credentials exposed)
  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({
      service: 'DOOMWATCH AI Predictive Flood Intelligence & Early Warning System',
      retrievedAt: new Date().toISOString(),
      connectors: {
        openMeteoWeather: true,
        glofasRiverFlood: true,
        sentinelStac: true,
        rainfallSatellite: true,
        osmOverpass: true,
        elevationApi: true,
        geminiAssistant: Boolean(getGeminiClient()),
        copernicusDirectOAuth: Boolean(
          process.env.COPERNICUS_CLIENT_ID && process.env.COPERNICUS_CLIENT_SECRET
        ),
        nasaEarthdataToken: Boolean(process.env.NASA_EARTHDATA_TOKEN),
        indiaWrisDirectApi: Boolean(process.env.INDIA_WRIS_API_KEY),
      },
    });
  });

  // 1B. Custom Monitored Regions CRUD
  app.get('/api/regions', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const list = await listCustomRegions(req.user?.uid);
      res.json(list);
    } catch {
      res.status(500).json({ error: 'Unable to load saved monitoring regions.' });
    }
  });

  app.post('/api/regions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as Partial<FloodRegionPreset>;
      const lat = Number(body?.lat);
      const lon = Number(body?.lon);
      if (
        !body?.name ||
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lon) ||
        lon < -180 ||
        lon > 180
      ) {
        res.status(400).json({ error: 'Valid region name, latitude, and longitude are required.' });
        return;
      }
      const bbox: [number, number, number, number] =
        Array.isArray(body.bbox) && body.bbox.length === 4 && body.bbox.every((n) => Number.isFinite(Number(n)))
          ? (body.bbox.map(Number) as [number, number, number, number])
          : [lon - 0.08, lat - 0.07, lon + 0.08, lat + 0.07];

      const code =
        typeof body.code === 'string' && /^[A-Z0-9_-]{3,32}$/.test(body.code)
          ? body.code
          : `CUSTOM-${Date.now().toString(36).toUpperCase()}`;

      const saved = await saveCustomRegion(
        {
          code,
          name: String(body.name).trim().slice(0, 120),
          country: String(body.country || 'Custom Area').trim().slice(0, 80),
          stateDistrict: String(body.stateDistrict || 'Custom Selection').trim().slice(0, 120),
          cityVillage: body.cityVillage ? String(body.cityVillage).trim().slice(0, 100) : undefined,
          lat,
          lon,
          upstreamLat: Number.isFinite(Number(body.upstreamLat)) ? Number(body.upstreamLat) : lat + 0.2,
          upstreamLon: Number.isFinite(Number(body.upstreamLon)) ? Number(body.upstreamLon) : lon + 0.15,
          bbox,
          riverBasin: String(body.riverBasin || 'Selected Catchment').trim().slice(0, 120),
          riverProximityKm: 2.0,
          landCoverType: String(body.landCoverType || 'Mixed watershed').slice(0, 120),
          historicalFloodCount: Math.max(0, Math.min(10, Number(body.historicalFloodCount) || 2)),
          isCustom: true,
        },
        req.user!.uid
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to save custom region.' });
    }
  });

  // 1C. Live Weather Forecast & Upstream Basin Rainfall (Open-Meteo Weather API)
  app.post('/api/weather', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.body?.lat);
      const lon = Number(req.body?.lon);
      const upstreamLat = Number.isFinite(Number(req.body?.upstreamLat)) ? Number(req.body.upstreamLat) : lat + 0.22;
      const upstreamLon = Number.isFinite(Number(req.body?.upstreamLon)) ? Number(req.body.upstreamLon) : lon + 0.18;
      const regionName = String(req.body?.regionName || `${lat.toFixed(3)}, ${lon.toFixed(3)}`).slice(0, 140);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
        return;
      }

      const mainUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
        4
      )}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,precipitation&hourly=precipitation,temperature_2m,relative_humidity_2m,soil_moisture_0_to_7cm&past_days=7&forecast_days=4&timezone=GMT`;

      const upUrl = `https://api.open-meteo.com/v1/forecast?latitude=${Math.max(-85, Math.min(85, upstreamLat)).toFixed(
        4
      )}&longitude=${Math.max(-180, Math.min(180, upstreamLon)).toFixed(
        4
      )}&hourly=precipitation&past_days=1&forecast_days=2&timezone=GMT`;

      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 9000);
      const [mainRes, upRes] = await Promise.all([
        fetch(mainUrl, { signal: ctrl.signal }),
        fetch(upUrl, { signal: ctrl.signal }).catch(() => null),
      ]);
      clearTimeout(timeout);

      if (!mainRes.ok) {
        res.status(502).json({ error: `Open-Meteo weather forecast API returned HTTP ${mainRes.status}.` });
        return;
      }

      const mainJson: any = await mainRes.json();
      const upJson: any = upRes && upRes.ok ? await upRes.json().catch(() => null) : null;

      const retrievedAt = new Date().toISOString();
      const nowMs = Date.now();

      const hTimes: string[] = Array.isArray(mainJson?.hourly?.time) ? mainJson.hourly.time : [];
      const hPrecip: number[] = Array.isArray(mainJson?.hourly?.precipitation) ? mainJson.hourly.precipitation : [];
      const hTemp: number[] = Array.isArray(mainJson?.hourly?.temperature_2m) ? mainJson.hourly.temperature_2m : [];
      const hHum: number[] = Array.isArray(mainJson?.hourly?.relative_humidity_2m)
        ? mainJson.hourly.relative_humidity_2m
        : [];
      const hSoil: number[] = Array.isArray(mainJson?.hourly?.soil_moisture_0_to_7cm)
        ? mainJson.hourly.soil_moisture_0_to_7cm
        : [];

      let last24hMm = 0;
      let last7dMm = 0;
      let next24hMm = 0;
      let next48hMm = 0;
      let next72hMm = 0;
      let peakHourlyMm = 0;
      let latestSoil: number | null = null;
      let runningCum = 0;

      const hourlySeries: Array<any> = [];

      for (let i = 0; i < hTimes.length; i++) {
        const tsIso = `${hTimes[i]}Z`;
        const ms = Date.parse(tsIso);
        if (!Number.isFinite(ms)) continue;
        const p = Number(hPrecip[i]) || 0;
        const diffHours = (ms - nowMs) / 3600000;

        if (diffHours <= 0 && diffHours >= -168) {
          last7dMm += p;
          if (diffHours >= -24) last24hMm += p;
          if (typeof hSoil[i] === 'number' && Number.isFinite(hSoil[i])) {
            latestSoil = Math.round(hSoil[i] * 1000) / 1000;
          }
        } else if (diffHours > 0 && diffHours <= 72) {
          if (diffHours <= 24) next24hMm += p;
          if (diffHours <= 48) next48hMm += p;
          next72hMm += p;
          if (p > peakHourlyMm) peakHourlyMm = p;
        }

        // Keep compact window: past 24h + next 72h (sampled every 3 hours for clean charting)
        if (diffHours >= -24 && diffHours <= 72 && i % 3 === 0) {
          runningCum = Math.round((runningCum + p) * 100) / 100;
          const relH = Math.round(diffHours);
          hourlySeries.push({
            timestamp: tsIso,
            label: relH === 0 ? 'Now' : relH > 0 ? `+${relH}h` : `${relH}h`,
            precipitationMm: Math.round(p * 100) / 100,
            cumulativeMm: runningCum,
            soilMoisture: typeof hSoil[i] === 'number' ? Math.round(hSoil[i] * 1000) / 1000 : null,
            temperatureC: typeof hTemp[i] === 'number' ? Math.round(hTemp[i] * 10) / 10 : null,
            humidityPct: typeof hHum[i] === 'number' ? Math.round(hHum[i]) : null,
            isForecast: diffHours > 0,
          });
        }
      }

      // Compute upstream 24h observed & forecast rainfall
      let upstream24hMm: number | null = null;
      let upstreamNext24hMm: number | null = null;
      if (upJson && Array.isArray(upJson?.hourly?.time)) {
        const uTimes: string[] = upJson.hourly.time;
        const uPrecip: number[] = Array.isArray(upJson.hourly.precipitation) ? upJson.hourly.precipitation : [];
        let uPast = 0;
        let uNext = 0;
        for (let i = 0; i < uTimes.length; i++) {
          const ms = Date.parse(`${uTimes[i]}Z`);
          if (!Number.isFinite(ms)) continue;
          const dh = (ms - nowMs) / 3600000;
          const val = Number(uPrecip[i]) || 0;
          if (dh <= 0 && dh >= -24) uPast += val;
          if (dh > 0 && dh <= 24) uNext += val;
        }
        upstream24hMm = Math.round(uPast * 10) / 10;
        upstreamNext24hMm = Math.round(uNext * 10) / 10;
      }

      const cur = mainJson?.current || {};
      const weatherCode = typeof cur.weather_code === 'number' ? cur.weather_code : null;

      res.json({
        regionName,
        lat,
        lon,
        source: 'Open-Meteo Operational Weather & Precipitation Forecast API',
        upstreamSource: `Open-Meteo Upstream Catchment (${upstreamLat.toFixed(2)}°, ${upstreamLon.toFixed(2)}°)`,
        spatialResolution: '~11 km numerical weather grid',
        observationTimestamp: cur.time ? `${cur.time}Z` : retrievedAt,
        retrievedAt,
        mode: 'live',
        current: {
          temperatureC: typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m * 10) / 10 : null,
          humidityPct: typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : null,
          weatherCode,
          weatherCondition: decodeWmoWeather(weatherCode),
          windSpeedKmh: typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m * 10) / 10 : null,
          soilMoistureM3M3: latestSoil,
        },
        observedRainfall: {
          last24hMm: Math.round(last24hMm * 10) / 10,
          last7dMm: Math.round(last7dMm * 10) / 10,
          upstream24hMm,
        },
        forecastRainfall: {
          next24hMm: Math.round(next24hMm * 10) / 10,
          next48hMm: Math.round(next48hMm * 10) / 10,
          next72hMm: Math.round(next72hMm * 10) / 10,
          upstreamNext24hMm,
          peakHourlyMm: Math.round(peakHourlyMm * 10) / 10,
        },
        supportedHorizons: [24, 48, 72],
        hourlySeries,
        caveat:
          'Forecast precipitation comes from numerical weather prediction models (Open-Meteo) and differs from observed ground rain-gauge totals. Observed and forecast intervals are explicitly separated.',
      });
    } catch (err: any) {
      console.error('[DOOMWATCH Weather] Error:', err?.message || err);
      res.status(503).json({ error: 'Open-Meteo weather forecast API is temporarily unreachable.' });
    }
  });

  // 1D. Live River Discharge (Copernicus GloFAS v4 via Open-Meteo Flood API) + Authorized Manual River Gauges
  app.post('/api/river/glofas', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const lat = Number(req.body?.lat);
      const lon = Number(req.body?.lon);
      const regionCode = String(req.body?.regionCode || 'CUSTOM').slice(0, 40);
      const regionName = String(req.body?.regionName || `${lat.toFixed(3)}, ${lon.toFixed(3)}`).slice(0, 140);
      const riverBasin = String(req.body?.riverBasin || 'Selected Basin').slice(0, 140);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid coordinates are required for river discharge monitoring.' });
        return;
      }

      const retrievedAt = new Date().toISOString();
      const manualGauges = await listManualRiverGauges(regionCode, req.user?.uid);

      let glofas: any = {
        available: false,
        source: 'Copernicus GloFAS v4 River Discharge via Open-Meteo Flood API',
        retrievedAt,
        observationDate: null,
        currentDischargeM3s: null,
        previousDischargeM3s: null,
        changePct: null,
        forecastPeakM3s: null,
        historicalMeanM3s: null,
        historicalP75M3s: null,
        trend: 'unavailable',
        series: [],
        caveat: 'GloFAS river discharge endpoint unavailable for this coordinate.',
      };

      try {
        const floodUrl = `https://flood-api.open-meteo.com/v1/flood?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
          4
        )}&daily=river_discharge,river_discharge_mean,river_discharge_p75&past_days=10&forecast_days=5`;
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8500);
        const fRes = await fetch(floodUrl, { signal: ctrl.signal });
        clearTimeout(timeout);

        if (fRes.ok) {
          const fJson: any = await fRes.json();
          const dates: string[] = Array.isArray(fJson?.daily?.time) ? fJson.daily.time : [];
          const disch: number[] = Array.isArray(fJson?.daily?.river_discharge) ? fJson.daily.river_discharge : [];
          const means: number[] = Array.isArray(fJson?.daily?.river_discharge_mean)
            ? fJson.daily.river_discharge_mean
            : [];
          const p75s: number[] = Array.isArray(fJson?.daily?.river_discharge_p75)
            ? fJson.daily.river_discharge_p75
            : [];

          const todayStr = new Date().toISOString().slice(0, 10);
          const series: Array<any> = [];
          let currentIdx = -1;

          for (let i = 0; i < dates.length; i++) {
            const val = Number(disch[i]);
            if (!Number.isFinite(val)) continue;
            const isFcst = dates[i] > todayStr;
            if (!isFcst) currentIdx = series.length;
            series.push({
              date: dates[i],
              label: isFcst ? `${dates[i].slice(5)} (Fcst)` : dates[i].slice(5),
              dischargeM3s: Math.round(val * 100) / 100,
              meanM3s: typeof means[i] === 'number' ? Math.round(means[i] * 100) / 100 : null,
              p75M3s: typeof p75s[i] === 'number' ? Math.round(p75s[i] * 100) / 100 : null,
              isForecast: isFcst,
            });
          }

          if (series.length > 0) {
            const idx = currentIdx >= 0 ? currentIdx : series.length - 1;
            const cur = series[idx];
            const prev = idx > 0 ? series[idx - 1] : null;
            const changePct =
              prev && prev.dischargeM3s > 0
                ? Math.round(((cur.dischargeM3s - prev.dischargeM3s) / prev.dischargeM3s) * 1000) / 10
                : 0;
            const fcstPoints = series.filter((s) => s.isForecast);
            const forecastPeakM3s = fcstPoints.length
              ? Math.max(...fcstPoints.map((s) => s.dischargeM3s))
              : cur.dischargeM3s;
            const trend = changePct > 3 ? 'rising' : changePct < -3 ? 'falling' : 'steady';

            glofas = {
              available: true,
              source: 'Copernicus GloFAS v4 River Discharge (Open-Meteo Flood API, ~5 km grid)',
              retrievedAt,
              observationDate: cur.date,
              currentDischargeM3s: cur.dischargeM3s,
              previousDischargeM3s: prev ? prev.dischargeM3s : null,
              changePct,
              forecastPeakM3s,
              historicalMeanM3s: cur.meanM3s,
              historicalP75M3s: cur.p75M3s,
              trend,
              series,
              caveat:
                'GloFAS provides modelled river discharge (m³/s) on a ~5 km hydrological grid rather than physical bridge-pier water level (meters). Cross-check with official river-gauge stations (e.g., India-WRIS / CWC) or enter authorized manual gauge readings below.',
            };
          }
        }
      } catch {
        // Keep glofas.available = false cleanly
      }

      res.json({
        regionCode,
        regionName,
        riverBasin,
        lat,
        lon,
        mode: 'live',
        glofas,
        manualGauges,
        officialGaugeIntegrationNote:
          'Official national gauge APIs (such as India-WRIS / Central Water Commission) require agency authorization credentials. Copernicus GloFAS v4 discharge is retrieved live, and authorized operators can log verified local river-gauge levels (meters) with warning/danger thresholds directly into PostgreSQL.',
      });
    } catch (err: any) {
      console.error('[DOOMWATCH River] Error:', err?.message || err);
      res.status(503).json({ error: 'Unable to retrieve river discharge data.' });
    }
  });

  app.get('/api/river/gauges', optionalAuth, async (req: AuthRequest, res: Response) => {
    const regionCode = typeof req.query.regionCode === 'string' ? req.query.regionCode : undefined;
    const list = await listManualRiverGauges(regionCode, req.user?.uid);
    res.json(list);
  });

  app.post('/api/river/gauges', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const currentLevelMeters = Number(b.currentLevelMeters);
      if (!b.riverName || !b.gaugeLocation || !Number.isFinite(currentLevelMeters)) {
        res.status(400).json({ error: 'River name, gauge location, and numeric current water level (m) are required.' });
        return;
      }
      const entry = await saveManualRiverGauge(
        {
          id: `GG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          regionCode: String(b.regionCode || 'CUSTOM').slice(0, 40),
          regionName: String(b.regionName || 'Selected Region').slice(0, 140),
          riverName: String(b.riverName).trim().slice(0, 100),
          gaugeLocation: String(b.gaugeLocation).trim().slice(0, 140),
          currentLevelMeters,
          previousLevelMeters:
            b.previousLevelMeters !== null && b.previousLevelMeters !== undefined && b.previousLevelMeters !== '' && Number.isFinite(Number(b.previousLevelMeters))
              ? Number(b.previousLevelMeters)
              : null,
          warningThresholdMeters:
            b.warningThresholdMeters !== null && b.warningThresholdMeters !== undefined && b.warningThresholdMeters !== '' && Number.isFinite(Number(b.warningThresholdMeters))
              ? Number(b.warningThresholdMeters)
              : null,
          dangerThresholdMeters:
            b.dangerThresholdMeters !== null && b.dangerThresholdMeters !== undefined && b.dangerThresholdMeters !== '' && Number.isFinite(Number(b.dangerThresholdMeters))
              ? Number(b.dangerThresholdMeters)
              : null,
          observationTime: String(b.observationTime || new Date().toISOString()).slice(0, 40),
          sourceOrigin: String(b.sourceOrigin || 'Manual Authorized Operator Entry (India-WRIS / Local Bulletin)').slice(0, 160),
          enteredByEmail: req.user?.email || 'Authenticated Operator',
        },
        req.user!.uid
      );
      res.status(201).json(entry);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to save manual river gauge entry.' });
    }
  });

  // 1E. Predictive Flood Risk Records CRUD
  app.get('/api/predictions', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const list = await listFloodPredictions(req.user?.uid);
      res.json(list);
    } catch {
      res.status(500).json({ error: 'Unable to load saved flood predictions.' });
    }
  });

  app.post('/api/predictions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const payload = req.body as Partial<FloodPredictionRecord>;
      if (!payload || !payload.regionName || !payload.riskCategory || !payload.plainExplanation) {
        res.status(400).json({ error: 'Valid flood prediction payload is required.' });
        return;
      }
      const id =
        typeof payload.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(payload.id)
          ? payload.id
          : `PRD-${Date.now().toString(36).toUpperCase()}`;
      const saved = await saveFloodPrediction({ ...(payload as FloodPredictionRecord), id }, req.user!.uid);
      res.status(201).json(saved);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to save flood prediction.' });
    }
  });

  // 2. Serve Stored Raster Previews & Flood Masks Safely
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image asset not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  // 3. Flood Analyses CRUD (PostgreSQL via Drizzle)
  app.get('/api/analyses', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const records = await listFloodAnalyses(req.user?.uid);
      res.json(records);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load flood analyses.' });
    }
  });

  app.get('/api/analyses/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Invalid analysis ID.' });
      return;
    }
    try {
      const record = await getFloodAnalysisById(id);
      if (!record) {
        res.status(404).json({ error: 'Flood analysis not found.' });
        return;
      }
      res.json(record);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to retrieve flood analysis.' });
    }
  });

  app.post('/api/analyses', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const payload = req.body as Partial<FloodAnalysisRecord>;
      if (!payload || typeof payload !== 'object' || !payload.metrics || !payload.risk) {
        res.status(400).json({ error: 'Valid flood analysis payload is required.' });
        return;
      }

      const id =
        typeof payload.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(payload.id)
          ? payload.id
          : `FLD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const imgs = payload.images!;
      const persistedImages = {
        ...imgs,
        beforeUrl: persistDataUrlIfNeeded(imgs.beforeUrl, `${id}_before`),
        afterUrl: persistDataUrlIfNeeded(imgs.afterUrl, `${id}_after`),
        floodMaskUrl: persistDataUrlIfNeeded(imgs.floodMaskUrl, `${id}_mask`),
        differenceUrl: persistDataUrlIfNeeded(imgs.differenceUrl, `${id}_diff`),
      };

      const record: FloodAnalysisRecord = {
        ...(payload as FloodAnalysisRecord),
        id,
        mode: payload.mode === 'demo' ? 'demo' : 'live',
        operatorEmail: req.user?.email || 'Authenticated Analyst',
        createdAt: payload.createdAt || new Date().toISOString(),
        retrievedAt: payload.retrievedAt || new Date().toISOString(),
        images: persistedImages,
      };

      // Generate analytical flood alert automatically when severity >= MODERATE
      let alertToCreate: FloodAlertRecord | null = null;
      const sev = record.risk.severityLevel;
      if (sev === 'MODERATE' || sev === 'HIGH' || sev === 'CRITICAL') {
        alertToCreate = {
          id: `ALT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          analysisId: id,
          predictionId: null,
          triggerType: 'satellite_verification',
          forecastHorizon: null,
          mode: record.mode,
          regionName: record.location.name,
          observationDate: record.afterDate || record.createdAt.slice(0, 10),
          floodExtentKm2: record.metrics.floodedAreaKm2,
          changePercentage: record.metrics.floodedAreaPct,
          severity: sev,
          evidenceSource: `${record.sensorSource} (${record.metrics.detectionMethodLabel})`,
          evidenceSummary: `${record.metrics.floodedAreaPct.toFixed(2)}% new surface water detected (${record.metrics.floodedPixels.toLocaleString()} pixels${
            record.metrics.floodedAreaKm2 !== null
              ? `, ~${record.metrics.floodedAreaKm2.toFixed(2)} km²`
              : ''
          }). ${record.risk.modelledPotentialRisk.explanation}`,
          status: 'new',
          responsePriority: record.risk.responsePriority,
          recommendedPriorities: [
            record.risk.responsePriority,
            'Verify flood boundary against local river-gauge levels and field reports.',
            'System-generated analytical notification — authorized human review required before external public warnings.',
          ],
          createdAt: new Date().toISOString(),
          humanApprovalRequired: true,
        };
      }

      const saved = await saveFloodAnalysisRecord(record, req.user!.uid, alertToCreate);
      res.status(201).json(saved);
    } catch (error: any) {
      console.error('Failed to save flood analysis:', error);
      res.status(400).json({ error: error?.message || 'Failed to store flood analysis.' });
    }
  });

  app.patch('/api/analyses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Invalid analysis ID.' });
      return;
    }
    if (typeof req.body?.aiExplanation !== 'string') {
      res.status(400).json({ error: 'aiExplanation string is required.' });
      return;
    }
    try {
      const updated = await updateFloodAnalysisExplanation(
        id,
        req.body.aiExplanation.slice(0, 12000),
        req.user!.uid
      );
      if (!updated) {
        res.status(404).json({ error: 'Analysis not found.' });
        return;
      }
      res.json(updated);
    } catch (error: any) {
      if (error?.message === 'FORBIDDEN') {
        res.status(403).json({ error: 'You do not have permission to modify this analysis.' });
        return;
      }
      res.status(500).json({ error: error?.message || 'Failed to update analysis.' });
    }
  });

  app.delete('/api/analyses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Invalid analysis ID.' });
      return;
    }
    try {
      const result = await deleteFloodAnalysisById(id, req.user!.uid);
      if (!result.deleted) {
        res.status(404).json({ error: 'Analysis not found.' });
        return;
      }
      result.imageUrls.forEach(safeDeleteUploadedFile);
      res.json({ deleted: true, id });
    } catch (error: any) {
      if (error?.message === 'FORBIDDEN') {
        res.status(403).json({ error: 'You do not have permission to delete this analysis.' });
        return;
      }
      res.status(500).json({ error: error?.message || 'Failed to delete analysis.' });
    }
  });

  // 4. Flood Alert Management (Predictive Early Warning + Satellite Verified)
  app.get('/api/alerts', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const list = await listFloodAlerts(req.user?.uid);
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load flood alerts.' });
    }
  });

  app.post('/api/alerts', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!b.regionName || !b.evidenceSummary || !b.severity) {
        res.status(400).json({ error: 'regionName, severity, and evidenceSummary are required.' });
        return;
      }
      const sev = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'].includes(String(b.severity))
        ? (String(b.severity) as FloodAlertRecord['severity'])
        : 'MODERATE';

      const created = await createStandaloneFloodAlert(
        {
          id: `ALT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          analysisId: typeof b.analysisId === 'string' ? b.analysisId : null,
          predictionId: typeof b.predictionId === 'string' ? b.predictionId : null,
          triggerType:
            b.triggerType === 'satellite_verification'
              ? 'satellite_verification'
              : 'predictive_early_warning',
          forecastHorizon: b.forecastHorizon ? String(b.forecastHorizon).slice(0, 40) : null,
          mode: b.mode === 'demo' ? 'demo' : 'live',
          regionName: String(b.regionName).slice(0, 140),
          observationDate: String(b.observationDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
          floodExtentKm2: typeof b.floodExtentKm2 === 'number' ? b.floodExtentKm2 : null,
          changePercentage: Number.isFinite(Number(b.changePercentage)) ? Number(b.changePercentage) : 0,
          severity: sev,
          evidenceSource: String(b.evidenceSource || 'DOOMWATCH Predictive Flood Engine').slice(0, 200),
          evidenceSummary: String(b.evidenceSummary).slice(0, 1200),
          status: 'new',
          responsePriority: String(b.responsePriority || 'Verify river gauge & rainfall bulletin').slice(0, 300),
          recommendedPriorities: Array.isArray(b.recommendedPriorities)
            ? b.recommendedPriorities.slice(0, 6).map((x: unknown) => String(x).slice(0, 240))
            : ['Authorized human review required before any public emergency warning.'],
          createdAt: new Date().toISOString(),
          humanApprovalRequired: true,
        },
        req.user!.uid
      );
      res.status(201).json(created);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create flood alert.' });
    }
  });

  app.patch('/api/alerts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = String(req.params.id || '');
    const status = String(req.body?.status || '') as FloodAlertStatus;
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Invalid alert ID.' });
      return;
    }
    if (!['new', 'acknowledged', 'under_assessment', 'resolved'].includes(status)) {
      res.status(400).json({ error: 'Invalid flood alert status.' });
      return;
    }
    try {
      const updated = await updateFloodAlertStatus(id, status, req.user!.uid);
      if (!updated) {
        res.status(404).json({ error: 'Alert not found.' });
        return;
      }
      res.json(updated);
    } catch (error: any) {
      if (error?.message === 'FORBIDDEN') {
        res.status(403).json({ error: 'You do not have permission to update this alert.' });
        return;
      }
      res.status(500).json({ error: error?.message || 'Failed to update flood alert.' });
    }
  });

  // 5. Generated Situation Report Audit Log
  app.get('/api/reports', optionalAuth, async (req: AuthRequest, res: Response) => {
    const list = await listGeneratedReports(req.user?.uid);
    res.json(list);
  });

  app.post('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
    const analysisId = typeof req.body?.analysisId === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(req.body.analysisId) ? req.body.analysisId : null;
    const predictionId = typeof req.body?.predictionId === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(req.body.predictionId) ? req.body.predictionId : null;
    const regionName = String(req.body?.regionName || 'Unknown Region').slice(0, 200);
    const reportId = `RPT-${Date.now().toString(36).toUpperCase()}`;
    const entry = await logGeneratedReport({
      id: reportId,
      analysisId,
      predictionId,
      userUid: req.user!.uid,
      regionName,
    });
    res.status(201).json(entry);
  });

  // 6. Real Copernicus Sentinel-1 SAR RTC (Primary) & Sentinel-2 Optical (Secondary) via Planetary Computer + Earth Search Fallback
  app.post('/api/satellite/search', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const lat = Number(req.body?.lat);
      const lon = Number(req.body?.lon);
      const radiusDeg = Math.min(0.8, Math.max(0.04, Number(req.body?.radiusDeg) || 0.16));
      const startDate = String(req.body?.startDate || '');
      const endDate = String(req.body?.endDate || '');
      const maxCloud = Math.min(100, Math.max(0, Number(req.body?.maxCloud ?? 35)));
      const collection = String(req.body?.collection || 'sentinel-1-rtc');
      const regionName = String(req.body?.regionName || `${lat.toFixed(3)}, ${lon.toFixed(3)}`).slice(0, 140);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
        return;
      }
      if (!['sentinel-1-rtc', 'sentinel-1-grd', 'sentinel-2-l2a'].includes(collection)) {
        res.status(400).json({ error: 'Supported collections: sentinel-1-rtc, sentinel-1-grd, sentinel-2-l2a.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        res.status(400).json({ error: 'Valid ISO startDate and endDate (YYYY-MM-DD) are required.' });
        return;
      }

      let aoiBbox: [number, number, number, number] | undefined;
      if (Array.isArray(req.body?.aoiBbox) && req.body.aoiBbox.length === 4) {
        const check = validateAoiBbox(req.body.aoiBbox);
        if (check.valid) aoiBbox = check.bbox;
      }

      const result = await searchVerifiedSatelliteScenes({
        lat,
        lon,
        aoiBbox,
        radiusDeg,
        startDate,
        endDate,
        collection: collection as 'sentinel-1-rtc' | 'sentinel-1-grd' | 'sentinel-2-l2a',
        maxCloud,
      });

      // Log non-blocking snapshot in PostgreSQL
      recordSatelliteSearchCache(
        result.scenes.map((s) => ({ ...s, regionName })),
        req.user?.uid
      );

      res.json({
        source: result.source,
        retrievedAt: result.retrievedAt,
        availability: result.availability,
        count: result.scenes.length,
        scenes: result.scenes,
      });
    } catch (err: any) {
      console.error('[DOOMWATCH STAC] Retrieval error:', err?.message || err);
      res.status(503).json({
        error:
          'Unable to reach Copernicus STAC catalogs right now. Manual GeoTIFF/PNG upload remains available.',
      });
    }
  });

  // 6b. SSRF-Hardened Verified Satellite Quicklook Preview Proxy (Returns real PNG or clean 404, never broken s3:// black boxes)
  app.get('/api/satellite/preview', async (req: Request, res: Response) => {
    const collection = String(req.query.collection || 'sentinel-1-rtc');
    const itemId = String(req.query.item || '');
    const asset = typeof req.query.asset === 'string' ? req.query.asset : 'vv';
    let bbox: [number, number, number, number] | null = null;
    if (typeof req.query.bbox === 'string' && req.query.bbox.trim() !== '') {
      const parts = req.query.bbox.split(',').map((n) => Number(n.trim()));
      const check = validateAoiBbox(parts);
      if (check.valid) bbox = check.bbox;
    }

    const preview = await fetchVerifiedScenePreview({ collection, itemId, asset, bbox });
    if (!preview.ok) {
      res.status(preview.status).json({ error: preview.reason, previewAvailable: false });
      return;
    }
    res.setHeader('Content-Type', preview.contentType);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(preview.buffer);
  });

  // 6c. Real End-to-End Sentinel-1 SAR Scene Processing (AOI Validation -> Asset Check -> RTC Calibration -> Lee Filter -> Otsu/Log-Ratio -> JRC Permanent Water Mask -> GeoJSON)
  app.post('/api/satellite/analyze-scene', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const sceneId = String(req.body?.sceneId || '').trim();
      const collection = String(req.body?.collection || 'sentinel-1-rtc').trim();
      const aoiName = String(req.body?.aoiName || 'Selected AOI').slice(0, 160);
      const aoiBbox = req.body?.aoiBbox;
      const sceneBbox = Array.isArray(req.body?.sceneBbox) && req.body.sceneBbox.length === 4
        ? (req.body.sceneBbox.map(Number) as [number, number, number, number])
        : null;
      const baselineSceneId =
        typeof req.body?.baselineSceneId === 'string' && req.body.baselineSceneId.trim() !== ''
          ? req.body.baselineSceneId.trim()
          : null;
      const methodRaw = String(req.body?.method || 'sar_backscatter_otsu');
      const method: FloodDetectionMethod =
        methodRaw === 'sar_log_ratio' || methodRaw === 'optical_ndwi_proxy'
          ? methodRaw
          : 'sar_backscatter_otsu';
      const sensitivity = Number(req.body?.sensitivity ?? 1.0);
      const applyPermanentWaterMask = req.body?.applyPermanentWaterMask !== false;

      const result: SceneFloodAnalysisResult = await processSentinel1SceneForAoi({
        sceneId,
        collection,
        sceneBbox,
        aoiBbox,
        aoiName,
        baselineSceneId,
        method,
        sensitivity,
        applyPermanentWaterMask,
      });

      // Build compatible FloodAnalysisRecord when SAR processing succeeded so it integrates with GIS Map, Impact, History, and PDF Reports
      let analysisRecord: FloodAnalysisRecord | null = null;
      if ((result.status === 'completed' || result.status === 'no_significant_water') && result.metrics) {
        const m = result.metrics;
        const floodPct = m.observedFloodPct;
        const sev =
          floodPct >= 18
            ? 'CRITICAL'
            : floodPct >= 8
            ? 'HIGH'
            : floodPct >= 2.5
            ? 'MODERATE'
            : 'LOW';
        const riskLevel = sev === 'CRITICAL' ? 'VERY HIGH' : sev;
        const riskScore = Math.min(98, Math.round(floodPct * 3.5 + (m.permanentWaterPct > 5 ? 10 : 0)));

        const persistedSar = result.images.sarBackscatterUrl
          ? persistDataUrlIfNeeded(result.images.sarBackscatterUrl, `${result.analysisId}_after`)
          : '';
        const persistedBase = result.images.baselineBackscatterUrl
          ? persistDataUrlIfNeeded(result.images.baselineBackscatterUrl, `${result.analysisId}_before`)
          : persistedSar;
        const persistedMask = result.images.floodMaskUrl
          ? persistDataUrlIfNeeded(result.images.floodMaskUrl, `${result.analysisId}_mask`)
          : persistedSar;
        const persistedDiff = result.images.differenceUrl
          ? persistDataUrlIfNeeded(result.images.differenceUrl, `${result.analysisId}_diff`)
          : persistedMask;

        const floodOnlyFeatures = (result.extentGeoJson?.features || []).filter(
          (f) => f.properties.layer === 'flood_extent' || f.properties.layer === 'permanent_water'
        ) as NonNullable<FloodAnalysisRecord['extentGeoJson']>['features'];

        const gsdEst = Math.max(10, Math.round(Math.sqrt(Math.max(100, m.pixelAreaM2))));
        const totalPx = m.gridWidth * m.gridHeight;
        const floodedPx = Math.round((m.observedFloodPct / 100) * totalPx);
        const permPx = Math.round((m.permanentWaterPct / 100) * totalPx);

        analysisRecord = {
          id: result.analysisId,
          title: `${result.platform} SAR Water Verification — ${result.aoiName}`,
          mode: 'live',
          operatorEmail: req.user?.email || 'Public Analyst Session',
          createdAt: result.processedAt,
          retrievedAt: result.processedAt,
          beforeDate: result.baselineTimestamp ? result.baselineTimestamp.slice(0, 10) : null,
          afterDate: result.acquisitionTimestamp.slice(0, 10),
          sensorSource: `${result.sourceData} (${result.sceneId})`,
          analysisMethod: result.methodCode,
          status: 'completed',
          location: {
            name: result.aoiName,
            lat: result.aoiCenter.lat,
            lon: result.aoiCenter.lon,
            bbox: result.intersectionBbox || result.aoiBbox,
            isGeoreferenced: true,
            crs: 'EPSG:4326',
            coordinateSource: `STAC Sentinel-1 RTC Swath Intersection (${result.aoiOverlapPct}% AOI overlap)`,
          },
          images: {
            beforeUrl: persistedBase,
            afterUrl: persistedSar,
            floodMaskUrl: persistedMask,
            differenceUrl: persistedDiff,
            beforeMeta: {
              name: result.baselineSceneId || result.sceneId,
              width: m.gridWidth,
              height: m.gridHeight,
              format: 'GEOTIFF (RTC Float32)',
              sizeKb: 0,
              isGeoTiff: true,
              crs: 'EPSG:4326',
              bbox: result.intersectionBbox || result.aoiBbox,
              resolutionMetersPerPixel: gsdEst,
              bandCount: 1,
            },
            afterMeta: {
              name: result.sceneId,
              width: m.gridWidth,
              height: m.gridHeight,
              format: 'GEOTIFF (RTC Float32)',
              sizeKb: 0,
              isGeoTiff: true,
              crs: 'EPSG:4326',
              bbox: result.intersectionBbox || result.aoiBbox,
              resolutionMetersPerPixel: gsdEst,
              bandCount: 1,
            },
          },
          metrics: {
            width: m.gridWidth,
            height: m.gridHeight,
            totalPixels: totalPx,
            changedPixels: floodedPx,
            floodedPixels: floodedPx,
            permanentWaterPixels: permPx,
            excludedPixels: Math.round(((100 - m.validPixelPct) / 100) * totalPx),
            changedAreaPct: m.observedFloodPct,
            floodedAreaPct: m.observedFloodPct,
            permanentWaterPct: m.permanentWaterPct,
            excludedMaskPct: Number((100 - m.validPixelPct).toFixed(1)),
            floodedAreaKm2: m.observedFloodAreaKm2,
            permanentWaterKm2: m.permanentWaterAreaKm2,
            resolutionMetersPerPixel: gsdEst,
            crs: 'EPSG:4326',
            alignmentOffset: { dx: 0, dy: 0, correlationScore: 1.0 },
            detectionMethod: result.methodCode,
            detectionMethodLabel: result.methodUsed,
            thresholdUsed: m.thresholdDb ?? -16.0,
            modelConfidence: m.signalConfidence ?? 0.5,
            pipelineStages: result.pipelineSteps.map((s) => `${s.step}: ${s.detail}`),
            exclusionFactorsAccounted: result.permanentWaterReferenceUsed
              ? [result.permanentWaterReferenceSource || 'Permanent water reference masked']
              : ['No permanent water mask applied'],
            limitations: [...result.qualityWarnings, ...result.limitations],
            hotspots: [],
          },
          extentGeoJson: {
            type: 'FeatureCollection',
            features: floodOnlyFeatures,
          },
          risk: {
            observedFloodExtentSummary: result.statusMessage,
            currentExposureSummary: 'Run OSM Impact Assessment to intersect detected SAR water extent with roads & settlements.',
            modelledPotentialRisk: {
              level: riskLevel,
              score: riskScore,
              methodology: result.methodUsed,
              factors: [],
              explanation: result.statusMessage,
            },
            forecastBasedRisk: {
              connected: true,
              statusLabel: 'Satellite Observation Verification',
              explanation: 'Strictly separated from pre-flood modelled risk zones.',
            },
            severityLevel: sev,
            responsePriority:
              sev === 'CRITICAL' || sev === 'HIGH'
                ? 'Verify detected non-permanent water against local river gauges and field reports.'
                : 'Continue routine basin monitoring and compare with subsequent SAR passes.',
            disclaimer: m.uncertaintyNote,
          },
        };

        // Persist automatically to PostgreSQL for signed-in operators (or store in DB if requested with valid auth)
        if (req.user?.uid) {
          try {
            await saveFloodAnalysisRecord(analysisRecord, req.user.uid, null);
            result.savedToDatabase = true;
          } catch (saveErr: any) {
            console.warn('[DOOMWATCH SAR] DB persistence skipped:', saveErr?.message || saveErr);
            result.savedToDatabase = false;
          }
        }
      }

      res.json({ result, analysisRecord });
    } catch (err: any) {
      console.error('[DOOMWATCH SAR] Scene analysis error:', err?.message || err);
      res.status(500).json({
        error: err?.message || 'Unexpected error during Sentinel-1 SAR scene processing.',
      });
    }
  });

  // 6d. Dedicated Satellite Analysis Validation Test Cases (Strictly Separated from Live Observations)
  app.get('/api/satellite/test-cases', (_req: Request, res: Response) => {
    res.json({ cases: getInitialSatelliteTestCases() });
  });

  app.post('/api/satellite/test-cases/:caseId/run', async (req: Request, res: Response) => {
    const caseId = String(req.params.caseId || '').trim().toUpperCase();
    if (!/^TC-0[1-9]$/.test(caseId)) {
      res.status(400).json({ error: 'Invalid test case ID. Expected TC-01 through TC-09.' });
      return;
    }
    try {
      const outcome = await runSatelliteValidationTestCase(caseId);
      res.json({ testCase: outcome });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Validation test execution failed.' });
    }
  });

  // 7. Real Rainfall Intelligence (NASA POWER GPM IMERG Daily + Open-Meteo 15-min/Hourly Precipitation)
  app.post('/api/rainfall', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const lat = Number(req.body?.lat);
      const lon = Number(req.body?.lon);
      const windowType = String(req.body?.window || '24h');
      const regionName = String(req.body?.regionName || `${lat.toFixed(3)}, ${lon.toFixed(3)}`).slice(0, 140);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid coordinates are required for rainfall retrieval.' });
        return;
      }
      if (!['30m', '3h', '24h', '7d'].includes(windowType)) {
        res.status(400).json({ error: 'Window must be one of 30m, 3h, 24h, or 7d.' });
        return;
      }

      const retrievedAt = new Date().toISOString();

      // Primary 7-day daily source: NASA POWER (GPM IMERG / MERRA-2 corrected satellite precipitation)
      if (windowType === '7d') {
        const end = new Date(Date.now() - 2 * 86400000); // NASA POWER satellite latency is ~2 days
        const start = new Date(end.getTime() - 6 * 86400000);
        const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
        const nasaUrl = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR&community=RE&longitude=${lon.toFixed(
          4
        )}&latitude=${lat.toFixed(4)}&start=${fmt(start)}&end=${fmt(end)}&format=JSON`;

        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 8000);
          const nasaRes = await fetch(nasaUrl, { signal: ctrl.signal });
          clearTimeout(t);

          if (nasaRes.ok) {
            const nasaJson: any = await nasaRes.json();
            const mapObj = nasaJson?.properties?.parameter?.PRECTOTCORR || {};
            const entries = Object.entries(mapObj)
              .filter(([, v]) => typeof v === 'number' && v >= 0 && v < 900)
              .sort(([a], [b]) => a.localeCompare(b));

            if (entries.length > 0) {
              let running = 0;
              const series = entries.map(([dayKey, val]) => {
                const mm = Math.round(Number(val) * 10) / 10;
                running = Math.round((running + mm) * 10) / 10;
                const iso = `${dayKey.slice(0, 4)}-${dayKey.slice(4, 6)}-${dayKey.slice(6, 8)}`;
                return {
                  timestamp: `${iso}T00:00:00Z`,
                  label: iso.slice(5),
                  precipitationMm: mm,
                  cumulativeMm: running,
                };
              });
              const latest = series[series.length - 1];
              const firstHalf = series.slice(0, Math.floor(series.length / 2)).reduce((s, p) => s + p.precipitationMm, 0);
              const secondHalf = series.slice(Math.floor(series.length / 2)).reduce((s, p) => s + p.precipitationMm, 0);
              const trend = secondHalf > firstHalf + 2 ? 'increasing' : secondHalf + 2 < firstHalf ? 'decreasing' : 'steady';

              const report = {
                regionName,
                lat,
                lon,
                window: '7d' as const,
                source: 'NASA POWER Satellite Precipitation (GPM IMERG / MERRA-2 Corrected)',
                measurementType: 'Satellite-derived precipitation estimate (not a ground rain-gauge)',
                observationTimestamp: latest.timestamp,
                retrievedAt,
                spatialResolution: '~0.5° (~55 km) gridded satellite estimate',
                latestMm: latest.precipitationMm,
                accumulatedMm: running,
                peakMm: Math.max(...series.map((s) => s.precipitationMm)),
                trend,
                units: 'mm' as const,
                mode: 'live' as const,
                series,
                caveat:
                  'Satellite precipitation estimates (NASA GPM IMERG / POWER) have latency and spatial averaging; rainfall alone does not confirm surface flooding without satellite water detection or river-gauge verification.',
              };
              recordRainfallLog({
                regionName,
                lat,
                lon,
                windowType: '7d',
                source: report.source,
                observationTime: report.observationTimestamp,
                latestMm: report.latestMm,
                accumulatedMm: report.accumulatedMm,
                series,
                userUid: req.user?.uid,
              });
              res.json(report);
              return;
            }
          }
        } catch {
          // Fall through cleanly to Open-Meteo precipitation reanalysis
        }
      }

      // High-temporal resolution precipitation (30m, 3h, 24h, or 7d fallback) via Open-Meteo Meteorological Reanalysis
      const omUrl =
        windowType === '30m' || windowType === '3h'
          ? `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
              4
            )}&minutely_15=precipitation&past_days=1&forecast_days=1&timezone=GMT`
          : `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
              4
            )}&hourly=precipitation&past_days=7&forecast_days=1&timezone=GMT`;

      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      const omRes = await fetch(omUrl, { signal: ctrl.signal });
      clearTimeout(timeout);

      if (!omRes.ok) {
        res.status(502).json({ error: `Precipitation service returned HTTP ${omRes.status}.` });
        return;
      }

      const omJson: any = await omRes.json();
      const nowMs = Date.now();
      let rawTimes: string[] = [];
      let rawVals: number[] = [];

      if (windowType === '30m' || windowType === '3h') {
        rawTimes = Array.isArray(omJson?.minutely_15?.time) ? omJson.minutely_15.time : [];
        rawVals = Array.isArray(omJson?.minutely_15?.precipitation) ? omJson.minutely_15.precipitation : [];
      } else {
        rawTimes = Array.isArray(omJson?.hourly?.time) ? omJson.hourly.time : [];
        rawVals = Array.isArray(omJson?.hourly?.precipitation) ? omJson.hourly.precipitation : [];
      }

      const pastPoints: Array<{ ts: string; val: number }> = [];
      for (let i = 0; i < rawTimes.length; i++) {
        const ms = Date.parse(`${rawTimes[i]}Z`);
        if (Number.isFinite(ms) && ms <= nowMs) {
          pastPoints.push({ ts: `${rawTimes[i]}Z`, val: Number(rawVals[i]) || 0 });
        }
      }

      const sliceCount =
        windowType === '30m' ? 8 : windowType === '3h' ? 12 : windowType === '24h' ? 24 : 168;
      const selected = pastPoints.slice(-sliceCount);

      let running = 0;
      const series = selected.map((pt) => {
        const mm = Math.round(pt.val * 100) / 100;
        running = Math.round((running + mm) * 100) / 100;
        return {
          timestamp: pt.ts,
          label: windowType === '7d' ? pt.ts.slice(5, 10) : pt.ts.slice(11, 16) + 'Z',
          precipitationMm: mm,
          cumulativeMm: running,
        };
      });

      const latest = series[series.length - 1] || {
        timestamp: retrievedAt,
        precipitationMm: 0,
        cumulativeMm: 0,
      };
      const half = Math.max(1, Math.floor(series.length / 2));
      const firstHalf = series.slice(0, half).reduce((s, p) => s + p.precipitationMm, 0);
      const secondHalf = series.slice(half).reduce((s, p) => s + p.precipitationMm, 0);
      const trend = secondHalf > firstHalf + 0.5 ? 'increasing' : secondHalf + 0.5 < firstHalf ? 'decreasing' : 'steady';

      const report = {
        regionName,
        lat,
        lon,
        window: windowType,
        source:
          windowType === '7d'
            ? 'Open-Meteo Gridded Precipitation Reanalysis (NASA GPM Fallback)'
            : 'Open-Meteo High-Frequency Satellite/Radar Precipitation Estimate (GPM IMERG Compatible)',
        measurementType: 'Modelled / satellite-blended precipitation estimate (not a ground rain-gauge)',
        observationTimestamp: latest.timestamp,
        retrievedAt,
        spatialResolution: '~11 km gridded meteorological cell',
        latestMm: latest.precipitationMm,
        accumulatedMm: running,
        peakMm: series.length ? Math.max(...series.map((s) => s.precipitationMm)) : 0,
        trend,
        units: 'mm' as const,
        mode: 'live' as const,
        series,
        caveat:
          'Estimated gridded precipitation differs from physical ground rain-gauges. High rainfall elevates flood risk but does not alone prove inundation without satellite water detection or field confirmation.',
      };

      recordRainfallLog({
        regionName,
        lat,
        lon,
        windowType,
        source: report.source,
        observationTime: report.observationTimestamp,
        latestMm: report.latestMm,
        accumulatedMm: report.accumulatedMm,
        series,
        userUid: req.user?.uid,
      });

      res.json(report);
    } catch (err: any) {
      console.error('[DOOMWATCH Rainfall] Error:', err?.message || err);
      res.status(503).json({
        error: 'Unable to retrieve satellite precipitation data at this time. Please retry or use Demonstration Mode.',
      });
    }
  });

  // 8. Real Elevation & Terrain Slope Context (Open-Meteo Elevation API)
  app.get('/api/elevation', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Valid lat and lon are required.' });
        return;
      }

      const d = 0.01; // ~1.1 km cross-sample
      const lats = [lat, lat + d, lat - d, lat, lat].map((v) => v.toFixed(4)).join(',');
      const lons = [lon, lon, lon, lon + d, lon - d].map((v) => v.toFixed(4)).join(',');

      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 7000);
      const elRes = await fetch(
        `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
        { signal: ctrl.signal }
      );
      clearTimeout(timeout);

      if (!elRes.ok) {
        res.status(502).json({ error: 'Elevation API unavailable.' });
        return;
      }

      const json: any = await elRes.json();
      const elevs: number[] = Array.isArray(json?.elevation) ? json.elevation : [];
      const center = typeof elevs[0] === 'number' ? Math.round(elevs[0] * 10) / 10 : null;
      let slopePercent: number | null = null;
      if (elevs.length === 5 && elevs.every((n) => typeof n === 'number')) {
        const dzNs = Math.abs(elevs[1] - elevs[2]) / 2220;
        const dzEw = Math.abs(elevs[3] - elevs[4]) / (2220 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
        slopePercent = Math.round(Math.sqrt(dzNs * dzNs + dzEw * dzEw) * 10000) / 100;
      }

      const drainageSusceptibility =
        center === null
          ? 'Unavailable'
          : center < 45 && (slopePercent ?? 0) < 0.8
          ? 'High (Low-Lying Flat)'
          : center < 140
          ? 'Moderate'
          : 'Low (Higher Relief)';

      res.json({
        lat,
        lon,
        elevationMeters: center,
        slopePercent,
        drainageSusceptibility,
        source: 'Copernicus DEM 90m / Open-Meteo Elevation API',
        retrievedAt: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ error: 'Elevation service temporarily unreachable.' });
    }
  });

  // 9. Real Geospatial Flood Impact Assessment via OpenStreetMap Overpass API
  app.post('/api/impact/overpass', async (req: Request, res: Response) => {
    try {
      const rawBbox = req.body?.bbox;
      const regionName = String(req.body?.regionName || 'Selected Flood AOI').slice(0, 140);
      const extentGeoJson = req.body?.extentGeoJson || null;
      const affectedLandAreaKm2 =
        typeof req.body?.affectedLandAreaKm2 === 'number' ? req.body.affectedLandAreaKm2 : null;

      if (!Array.isArray(rawBbox) || rawBbox.length !== 4 || !rawBbox.every((n) => Number.isFinite(Number(n)))) {
        res.status(400).json({ error: 'Valid geographic bounding box [minLon, minLat, maxLon, maxLat] is required.' });
        return;
      }

      // Clamp bbox span around centroid to <= 0.14 degrees (~15 km) so Overpass responds reliably
      let [minLon, minLat, maxLon, maxLat] = rawBbox.map(Number) as [number, number, number, number];
      const cLat = (minLat + maxLat) / 2;
      const cLon = (minLon + maxLon) / 2;
      const halfLat = Math.min(0.07, Math.max(0.015, (maxLat - minLat) / 2));
      const halfLon = Math.min(0.07, Math.max(0.015, (maxLon - minLon) / 2));
      minLat = Math.max(-85, cLat - halfLat);
      maxLat = Math.min(85, cLat + halfLat);
      minLon = Math.max(-180, cLon - halfLon);
      maxLon = Math.min(180, cLon + halfLon);

      const bboxStr = `${minLat.toFixed(5)},${minLon.toFixed(5)},${maxLat.toFixed(5)},${maxLon.toFixed(5)}`;
      const overpassQuery = `[out:json][timeout:14];
(
  node["place"~"village|hamlet|town|suburb|neighbourhood"](${bboxStr});
  nwr["amenity"~"hospital|clinic|school|shelter|community_centre|social_facility"](${bboxStr});
  way["highway"~"trunk|primary|secondary|tertiary|residential|unclassified"](${bboxStr});
  way["bridge"="yes"](${bboxStr});
  way["building"](${bboxStr});
  way["landuse"~"farmland|orchard|meadow|residential"](${bboxStr});
);
out center 450;`;

      const endpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ];

      let osmJson: any = null;
      let lastErr = 'OpenStreetMap Overpass API unreachable.';

      for (const ep of endpoints) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 14000);
          const resp = await fetch(ep, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              'User-Agent': 'DOOMWATCH-AI-Flood-Intelligence/1.0',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: ctrl.signal,
          });
          clearTimeout(t);
          if (resp.ok) {
            osmJson = await resp.json();
            break;
          }
          lastErr = `Overpass returned HTTP ${resp.status}`;
        } catch (e: any) {
          lastErr = e?.message || lastErr;
        }
      }

      if (!osmJson || !Array.isArray(osmJson.elements)) {
        res.status(503).json({
          error: `Unable to retrieve live OpenStreetMap infrastructure features (${lastErr}). Please retry shortly.`,
        });
        return;
      }

      const clampedBbox: [number, number, number, number] = [minLon, minLat, maxLon, maxLat];
      const features: MappedGeoFeature[] = [];
      let buildingsTotal = 0;
      let buildingsIntersecting = 0;
      let roadsTotal = 0;
      let roadsIntersecting = 0;
      let bridgesIntersecting = 0;
      let hospitalsTotal = 0;
      let hospitalsIntersecting = 0;
      let schoolsIntersecting = 0;
      let sheltersAvailable = 0;
      let settlementsIntersecting = 0;
      let agriculturalAreasIntersecting = 0;

      for (const el of osmJson.elements) {
        const tags = el.tags || {};
        const fLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
        const fLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
        if (typeof fLat !== 'number' || typeof fLon !== 'number') continue;

        const intersects = pointIntersectsFloodGeoJson(fLon, fLat, extentGeoJson, clampedBbox);
        const name = String(tags.name || tags['name:en'] || tags.ref || '').trim();

        if (tags.building) {
          buildingsTotal++;
          if (intersects) buildingsIntersecting++;
          if (features.length < 220 && name) {
            features.push({ id: `b-${el.id}`, name, type: 'building', lat: fLat, lon: fLon, intersectsFlood: intersects });
          }
          continue;
        }

        if (tags.place) {
          if (intersects) settlementsIntersecting++;
          features.push({
            id: `p-${el.id}`,
            name: name || `${tags.place} (${fLat.toFixed(3)}, ${fLon.toFixed(3)})`,
            type: 'settlement',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
            tags: { place: String(tags.place) },
          });
          continue;
        }

        if (tags.amenity === 'hospital' || tags.amenity === 'clinic') {
          hospitalsTotal++;
          if (intersects) hospitalsIntersecting++;
          features.push({
            id: `h-${el.id}`,
            name: name || `Medical Facility (${tags.amenity})`,
            type: 'hospital',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
          });
          continue;
        }

        if (tags.amenity === 'shelter' || tags.amenity === 'community_centre' || tags.amenity === 'social_facility') {
          if (!intersects) sheltersAvailable++;
          features.push({
            id: `sh-${el.id}`,
            name: name || `Community Shelter / Facility`,
            type: 'shelter',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
          });
          continue;
        }

        if (tags.amenity === 'school') {
          if (intersects) schoolsIntersecting++;
          features.push({
            id: `sc-${el.id}`,
            name: name || 'Mapped School',
            type: 'school',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
          });
          continue;
        }

        if (tags.bridge === 'yes') {
          if (intersects) bridgesIntersecting++;
          features.push({
            id: `br-${el.id}`,
            name: name || `Bridge (${tags.highway || 'Crossing'})`,
            type: 'bridge',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
          });
          continue;
        }

        if (tags.highway) {
          roadsTotal++;
          if (intersects) roadsIntersecting++;
          features.push({
            id: `rd-${el.id}`,
            name: name || `${String(tags.highway).toUpperCase()} Road Segment`,
            type: 'road',
            lat: fLat,
            lon: fLon,
            intersectsFlood: intersects,
            tags: { highway: String(tags.highway) },
          });
          continue;
        }

        if (tags.landuse === 'farmland' || tags.landuse === 'orchard' || tags.landuse === 'meadow') {
          if (intersects) agriculturalAreasIntersecting++;
          if (features.length < 240) {
            features.push({
              id: `ag-${el.id}`,
              name: name || `Agricultural Zone (${tags.landuse})`,
              type: 'agriculture',
              lat: fLat,
              lon: fLon,
              intersectsFlood: intersects,
            });
          }
        }
      }

      const affectedSettlements = features.filter((f) => f.type === 'settlement' && f.intersectsFlood).slice(0, 25);
      const affectedRoads = features.filter((f) => (f.type === 'road' || f.type === 'bridge') && f.intersectsFlood).slice(0, 35);
      const nearbyHospitalsAndShelters = features.filter((f) => f.type === 'hospital' || f.type === 'shelter').slice(0, 25);
      const criticalInfrastructure = features
        .filter((f) => f.type === 'hospital' || f.type === 'school' || f.type === 'bridge' || f.type === 'shelter')
        .slice(0, 40);

      const exposureType =
        req.body?.exposureType === 'predicted_exposure' ? 'predicted_exposure' : 'observed_flood_impact';

      res.json({
        regionName,
        dataSource: 'OpenStreetMap Contributors (Live Overpass API Intersection)',
        retrievedAt: new Date().toISOString(),
        mode: 'live',
        exposureType,
        bbox: clampedBbox,
        counts: {
          buildingsTotal,
          buildingsIntersecting,
          roadsTotal,
          roadsIntersecting,
          bridgesIntersecting,
          hospitalsTotal,
          hospitalsIntersecting,
          schoolsIntersecting,
          sheltersAvailable,
          settlementsIntersecting,
          agriculturalAreasIntersecting,
        },
        affectedLandAreaKm2,
        exposedPopulationNote:
          'Exposed population count not calculated — no gridded census/WorldPop raster dataset is attached to this deployment. Never assume building count equals casualty or displaced headcount.',
        affectedSettlements,
        affectedRoads,
        nearbyHospitalsAndShelters,
        criticalInfrastructure,
        allFeatures: features.slice(0, 180),
        disclaimer:
          exposureType === 'predicted_exposure'
            ? 'PREDICTED EXPOSURE ESTIMATE: Computed by intersecting the predicted flood risk polygon with OpenStreetMap features. This does NOT indicate confirmed flooding or structural damage.'
            : 'OBSERVED FLOOD IMPACT ESTIMATE: Computed by intersecting satellite-observed flood extent polygons with OpenStreetMap features (up to 450 features). Verify actual structural damage through field reconnaissance.',
      });
    } catch (err: any) {
      console.error('[DOOMWATCH Overpass] Impact error:', err?.message || err);
      res.status(503).json({ error: 'Geospatial impact intersection service failed.' });
    }
  });

  // 10. Geographic Location Search (OpenStreetMap Nominatim Proxy)
  app.get('/api/geocode', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim();
      if (q.length < 2 || q.length > 120) {
        res.status(400).json({ error: 'Search query must be between 2 and 120 characters.' });
        return;
      }
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 6000);
      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        {
          headers: { 'User-Agent': 'DOOMWATCH-AI-Flood-Intelligence/1.0' },
          signal: ctrl.signal,
        }
      );
      clearTimeout(timeout);
      if (!geoRes.ok) {
        res.status(502).json({ error: 'Geographic lookup service unavailable.' });
        return;
      }
      const data: any = await geoRes.json();
      const results = Array.isArray(data)
        ? data.map((item: any) => ({
            displayName: String(item.display_name || ''),
            lat: Number(item.lat),
            lon: Number(item.lon),
            bbox: Array.isArray(item.boundingbox)
              ? [
                  Number(item.boundingbox[2]),
                  Number(item.boundingbox[0]),
                  Number(item.boundingbox[3]),
                  Number(item.boundingbox[1]),
                ]
              : null,
          }))
        : [];
      res.json({ results });
    } catch {
      res.status(503).json({ error: 'Location search service is currently unreachable.' });
    }
  });

  // 11. Flood-Only Grounded Gemini AI Intelligence Assistant (Prediction + Monitoring + Satellite)
  app.post('/api/assistant/explain', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { analysis, prediction, weather, river, elevation, rainfall, impact, region } = req.body || {};
      if (!analysis && !prediction && !weather && !region) {
        res.status(400).json({ error: 'At least a region, flood prediction, or satellite analysis context is required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
        return;
      }

      const context = buildFloodAssistantContext({
        analysis,
        prediction,
        weather,
        river,
        elevation,
        rainfall,
        impact,
        region,
      });

      const prompt = `Prepare an operational Flood Intelligence & Early Warning Situation Brief based STRICTLY on the JSON context below. Tag every section clearly with [Observation], [Forecast], [Model Prediction], or [Historical Data]:

1. Predictive Flood Risk & Forecast Summary (horizon, risk category, main contributing factors, data completeness).
2. Current Weather, Rainfall & River Conditions (distinguish observed vs forecast rainfall and GloFAS discharge vs manual gauges).
3. Satellite Flood Verification & OpenStreetMap Exposure (cite verified extent if run, and distinguish predicted exposure vs observed impact).
4. Preparedness Priorities & Limitations (remind operators that human review is required before official warnings and no route is marked safe without ground verification).

CONTEXT JSON:
${context}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: FLOOD_ASSISTANT_SYSTEM_PROMPT,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const explanation = (response.text || '').trim();
      if (!explanation) {
        res.status(502).json({ error: 'AI returned an empty briefing.' });
        return;
      }

      if (req.user?.uid && analysis?.id) {
        await updateFloodAnalysisExplanation(analysis.id, explanation, req.user.uid).catch(() => {});
      }

      res.json({ explanation, model: 'gemini-4-hydrogen' });
    } catch (err: any) {
      console.error('[DOOMWATCH Flood AI] Explain error:', err);
      const status = Number(err?.status) || 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Unable to generate flood situation briefing.',
      });
    }
  });

  app.post('/api/assistant/chat', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { question, analysis, prediction, weather, river, elevation, rainfall, impact, region, history } =
        req.body || {};
      if (typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }
      if (question.length > 2000) {
        res.status(400).json({ error: 'Question exceeds 2000 character limit.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
        return;
      }

      const context = buildFloodAssistantContext({
        analysis,
        prediction,
        weather,
        river,
        elevation,
        rainfall,
        impact,
        region,
      });
      const prior = Array.isArray(history)
        ? history
            .slice(-6)
            .map((m: any) => `${m.role === 'user' ? 'Officer' : 'DOOMWATCH AI'}: ${String(m.content || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const prompt = `GROUNDED FLOOD INTELLIGENCE CONTEXT:
${context}

${prior ? `RECENT CONVERSATION:\n${prior}\n\n` : ''}USER QUESTION:
${question.trim()}

Answer strictly from the grounded context above. Tag statements as [Observation], [Forecast], [Model Prediction], or [Historical Data]. If requested data is unavailable, say so clearly.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: FLOOD_ASSISTANT_SYSTEM_PROMPT,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const answer = (response.text || '').trim();
      if (!answer) {
        res.status(502).json({ error: 'AI returned an empty answer.' });
        return;
      }

      res.json({ answer, model: 'gemini-4-hydrogen' });
    } catch (err: any) {
      console.error('[DOOMWATCH Flood AI] Chat error:', err);
      const status = Number(err?.status) || 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Unable to answer flood intelligence query.',
      });
    }
  });

  // --- Mount Vite Middleware (Dev) or Static Dist (Prod) ---
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[DOOMWATCH AI Flood Platform] Listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('[DOOMWATCH AI] Fatal server startup error:', err);
  process.exit(1);
});
