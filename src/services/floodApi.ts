import { auth } from '../lib/firebase';
import {
  ElevationContext,
  FloodAlertRecord,
  FloodAlertStatus,
  FloodAnalysisRecord,
  FloodAssistantMessage,
  FloodDetectionMethod,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  GeneratedReportEntry,
  ManualRiverGaugeEntry,
  RainfallReport,
  RainfallWindow,
  RiverMonitoringReport,
  SatelliteSceneObservation,
  SatelliteTestCaseRecord,
  SceneFloodAnalysisResult,
  WeatherForecastReport,
} from '../types/flood';

export interface PlatformConnectorStatus {
  service: string;
  retrievedAt: string;
  connectors: {
    openMeteoWeather: boolean;
    glofasRiverFlood: boolean;
    sentinelStac: boolean;
    rainfallSatellite: boolean;
    osmOverpass: boolean;
    elevationApi: boolean;
    geminiAssistant: boolean;
    copernicusDirectOAuth: boolean;
    nasaEarthdataToken: boolean;
    indiaWrisDirectApi: boolean;
  };
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    } catch {
      // Proceed without token
    }
  }
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error((data as any)?.error || `Request failed (HTTP ${res.status})`);
    err.status = res.status;
    err.code = (data as any)?.code;
    throw err;
  }
  return data as T;
}

export const floodApi = {
  async getStatus(): Promise<PlatformConnectorStatus> {
    const res = await fetch('/api/status');
    return parseJson<PlatformConnectorStatus>(res);
  },

  // --- Regions ---
  async listCustomRegions(): Promise<FloodRegionPreset[]> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/regions', { headers });
    return parseJson<FloodRegionPreset[]>(res);
  },

  async saveCustomRegion(region: FloodRegionPreset): Promise<FloodRegionPreset> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/regions', {
      method: 'POST',
      headers,
      body: JSON.stringify(region),
    });
    return parseJson<FloodRegionPreset>(res);
  },

  // --- Live Weather & Forecast (Open-Meteo + Upstream Basin) ---
  async fetchWeatherForecast(params: {
    lat: number;
    lon: number;
    upstreamLat?: number;
    upstreamLon?: number;
    regionName: string;
  }): Promise<WeatherForecastReport> {
    const res = await fetch('/api/weather', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJson<WeatherForecastReport>(res);
  },

  // --- Live River Discharge (Copernicus GloFAS v4) + Manual Authorized Gauges ---
  async fetchRiverMonitoring(params: {
    lat: number;
    lon: number;
    regionCode: string;
    regionName: string;
    riverBasin: string;
  }): Promise<RiverMonitoringReport> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/river/glofas', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson<RiverMonitoringReport>(res);
  },

  async submitManualRiverGauge(params: {
    regionCode: string;
    regionName: string;
    riverName: string;
    gaugeLocation: string;
    currentLevelMeters: number;
    previousLevelMeters?: number | null;
    warningThresholdMeters?: number | null;
    dangerThresholdMeters?: number | null;
    observationTime: string;
    sourceOrigin: string;
  }): Promise<ManualRiverGaugeEntry> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/river/gauges', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson<ManualRiverGaugeEntry>(res);
  },

  // --- Predictive Flood Risk Assessments ---
  async listPredictions(): Promise<FloodPredictionRecord[]> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/predictions', { headers });
    return parseJson<FloodPredictionRecord[]>(res);
  },

  async savePrediction(record: FloodPredictionRecord): Promise<FloodPredictionRecord> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/predictions', {
      method: 'POST',
      headers,
      body: JSON.stringify(record),
    });
    return parseJson<FloodPredictionRecord>(res);
  },

  // --- Satellite Flood Analyses ---
  async listAnalyses(): Promise<FloodAnalysisRecord[]> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/analyses', { headers });
    return parseJson<FloodAnalysisRecord[]>(res);
  },

  async saveAnalysis(
    record: FloodAnalysisRecord
  ): Promise<{ analysis: FloodAnalysisRecord; alert: FloodAlertRecord | null }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/analyses', {
      method: 'POST',
      headers,
      body: JSON.stringify(record),
    });
    return parseJson(res);
  },

  async updateExplanation(id: string, aiExplanation: string): Promise<FloodAnalysisRecord> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ aiExplanation }),
    });
    return parseJson<FloodAnalysisRecord>(res);
  },

  async deleteAnalysis(id: string): Promise<{ deleted: boolean; id: string }> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
    return parseJson(res);
  },

  // --- Early Warning Alerts ---
  async listAlerts(): Promise<FloodAlertRecord[]> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/alerts', { headers });
    return parseJson<FloodAlertRecord[]>(res);
  },

  async createPredictiveAlert(alert: Partial<FloodAlertRecord>): Promise<FloodAlertRecord> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers,
      body: JSON.stringify(alert),
    });
    return parseJson<FloodAlertRecord>(res);
  },

  async updateAlertStatus(id: string, status: FloodAlertStatus): Promise<FloodAlertRecord> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status }),
    });
    return parseJson<FloodAlertRecord>(res);
  },

  // --- Reports Ledger ---
  async listGeneratedReports(): Promise<GeneratedReportEntry[]> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/reports', { headers });
    return parseJson<GeneratedReportEntry[]>(res);
  },

  async logGeneratedReport(
    analysisId: string | null,
    regionName: string,
    predictionId?: string | null
  ): Promise<GeneratedReportEntry | null> {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return null;
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers,
      body: JSON.stringify({ analysisId, predictionId: predictionId || null, regionName }),
    });
    if (!res.ok) return null;
    return res.json().catch(() => null);
  },

  // --- Satellite Search (Copernicus Sentinel-1 SAR RTC & Sentinel-2 Optical) ---
  async searchSatelliteScenes(params: {
    lat: number;
    lon: number;
    aoiBbox?: [number, number, number, number];
    radiusDeg?: number;
    startDate: string;
    endDate: string;
    collection: 'sentinel-1-rtc' | 'sentinel-1-grd' | 'sentinel-2-l2a';
    maxCloud?: number;
    regionName?: string;
  }): Promise<{
    source: string;
    retrievedAt: string;
    availability: string;
    count: number;
    scenes: SatelliteSceneObservation[];
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/satellite/search', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson(res);
  },

  // --- Real Sentinel-1 SAR Scene Flood Processing ---
  async analyzeSatelliteScene(params: {
    sceneId: string;
    collection: string;
    sceneBbox?: [number, number, number, number] | null;
    aoiBbox: [number, number, number, number];
    aoiName: string;
    baselineSceneId?: string | null;
    method?: FloodDetectionMethod;
    sensitivity?: number;
    applyPermanentWaterMask?: boolean;
  }): Promise<{
    result: SceneFloodAnalysisResult;
    analysisRecord: FloodAnalysisRecord | null;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/satellite/analyze-scene', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson(res);
  },

  // --- Dedicated Satellite Analysis Validation Test Suite ---
  async listSatelliteTestCases(): Promise<{ cases: SatelliteTestCaseRecord[] }> {
    const res = await fetch('/api/satellite/test-cases');
    return parseJson(res);
  },

  async runSatelliteTestCase(caseId: string): Promise<{ testCase: SatelliteTestCaseRecord }> {
    const res = await fetch(`/api/satellite/test-cases/${encodeURIComponent(caseId)}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return parseJson(res);
  },

  // --- Rainfall Intelligence (NASA POWER GPM IMERG + Open-Meteo) ---
  async fetchRainfall(params: {
    lat: number;
    lon: number;
    window: RainfallWindow;
    regionName: string;
  }): Promise<RainfallReport> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/rainfall', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson<RainfallReport>(res);
  },

  // --- Terrain Elevation & Slope (Copernicus DEM) ---
  async fetchElevation(lat: number, lon: number): Promise<ElevationContext> {
    const res = await fetch(`/api/elevation?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
    return parseJson<ElevationContext>(res);
  },

  // --- OpenStreetMap Infrastructure Impact ---
  async fetchOsmImpact(params: {
    bbox: [number, number, number, number];
    regionName: string;
    extentGeoJson?: unknown;
    affectedLandAreaKm2?: number | null;
    exposureType?: 'predicted_exposure' | 'observed_flood_impact';
  }): Promise<FloodImpactAssessment> {
    const res = await fetch('/api/impact/overpass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJson<FloodImpactAssessment>(res);
  },

  async geocode(
    q: string
  ): Promise<{
    results: Array<{
      displayName: string;
      lat: number;
      lon: number;
      bbox: [number, number, number, number] | null;
    }>;
  }> {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
    return parseJson(res);
  },

  // --- Grounded AI Flood Intelligence Assistant ---
  async generateFloodBrief(params: {
    analysis?: FloodAnalysisRecord | null;
    prediction?: FloodPredictionRecord | null;
    weather?: WeatherForecastReport | null;
    river?: RiverMonitoringReport | null;
    elevation?: ElevationContext | null;
    rainfall?: RainfallReport | null;
    impact?: FloodImpactAssessment | null;
    region?: FloodRegionPreset | null;
  }): Promise<{ explanation: string; model: string }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/assistant/explain', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson(res);
  },

  async askFloodAssistant(params: {
    question: string;
    analysis?: FloodAnalysisRecord | null;
    prediction?: FloodPredictionRecord | null;
    weather?: WeatherForecastReport | null;
    river?: RiverMonitoringReport | null;
    elevation?: ElevationContext | null;
    rainfall?: RainfallReport | null;
    impact?: FloodImpactAssessment | null;
    region?: FloodRegionPreset | null;
    history: FloodAssistantMessage[];
  }): Promise<{ answer: string; model: string }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/assistant/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return parseJson(res);
  },
};
