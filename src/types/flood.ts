import { QMLResult } from './quantum';

export type DataMode = 'live' | 'demo';

export type FloodDetectionMethod =
  | 'sar_backscatter_otsu'
  | 'sar_log_ratio'
  | 'optical_ndwi_proxy';

export type FloodSeverityLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type FloodRiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY HIGH';

export type FloodAlertStatus = 'new' | 'acknowledged' | 'under_assessment' | 'resolved';

export type RainfallWindow = '30m' | '3h' | '24h' | '7d';

export type PredictionHorizonHours = 24 | 48 | 72;

export type PredictionModelType =
  | 'preliminary_rule_baseline'
  | 'logistic_regression_benchmark'
  | 'random_forest_ensemble';

export interface FloodRegionPreset {
  code: string;
  name: string;
  country: string;
  stateDistrict: string;
  cityVillage?: string;
  lat: number;
  lon: number;
  upstreamLat?: number;
  upstreamLon?: number;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  riverBasin: string;
  riverProximityKm?: number;
  landCoverType?: string;
  historicalFloodCount: number;
  isCustom?: boolean;
}

export interface WeatherHourlyPoint {
  timestamp: string;
  label: string;
  precipitationMm: number;
  cumulativeMm: number;
  soilMoisture: number | null;
  temperatureC: number | null;
  humidityPct: number | null;
  isForecast: boolean;
}

export interface WeatherForecastReport {
  regionName: string;
  lat: number;
  lon: number;
  source: string;
  upstreamSource: string;
  spatialResolution: string;
  observationTimestamp: string;
  retrievedAt: string;
  mode: DataMode;
  current: {
    temperatureC: number | null;
    humidityPct: number | null;
    weatherCode: number | null;
    weatherCondition: string;
    windSpeedKmh: number | null;
    soilMoistureM3M3: number | null;
  };
  observedRainfall: {
    last24hMm: number;
    last7dMm: number;
    upstream24hMm: number | null;
  };
  forecastRainfall: {
    next24hMm: number;
    next48hMm: number;
    next72hMm: number;
    upstreamNext24hMm: number | null;
    peakHourlyMm: number;
  };
  supportedHorizons: PredictionHorizonHours[];
  hourlySeries: WeatherHourlyPoint[];
  caveat: string;
}

export interface RiverDischargePoint {
  date: string;
  label: string;
  dischargeM3s: number;
  meanM3s: number | null;
  p75M3s: number | null;
  isForecast: boolean;
}

export interface ManualRiverGaugeEntry {
  id: string;
  regionCode: string;
  regionName: string;
  riverName: string;
  gaugeLocation: string;
  currentLevelMeters: number;
  previousLevelMeters: number | null;
  warningThresholdMeters: number | null;
  dangerThresholdMeters: number | null;
  observationTime: string;
  sourceOrigin: string;
  enteredByEmail: string;
  createdAt: string;
}

export interface RiverMonitoringReport {
  regionCode: string;
  regionName: string;
  riverBasin: string;
  lat: number;
  lon: number;
  mode: DataMode;
  glofas: {
    available: boolean;
    source: string;
    retrievedAt: string;
    observationDate: string | null;
    currentDischargeM3s: number | null;
    previousDischargeM3s: number | null;
    changePct: number | null;
    forecastPeakM3s: number | null;
    historicalMeanM3s: number | null;
    historicalP75M3s: number | null;
    trend: 'rising' | 'steady' | 'falling' | 'unavailable';
    series: RiverDischargePoint[];
    caveat: string;
  };
  manualGauges: ManualRiverGaugeEntry[];
  officialGaugeIntegrationNote: string;
}

export type SceneAvailabilityStatus = 'available' | 'unavailable' | 'processing';
export type SceneProcessingStatus =
  | 'not_analysed'
  | 'validating'
  | 'processing'
  | 'completed'
  | 'no_significant_water'
  | 'analysis_unavailable'
  | 'failed';

export interface SatelliteSceneObservation {
  id: string;
  collection: 'sentinel-1-rtc' | 'sentinel-1-grd' | 'sentinel-2-l2a';
  satellite: string;
  platform?: string;
  productType?: string;
  sensorType: 'SAR' | 'Optical';
  datetime: string;
  retrievedAt: string;
  cloudCover: number | null;
  polarization: string | null;
  polarizationsList?: string[];
  orbitDirection: string | null;
  relativeOrbit?: number | null;
  gsdMeters: number;
  bbox: [number, number, number, number];
  aoiIntersects?: boolean;
  aoiOverlapPct?: number;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  previewAvailable?: boolean;
  previewUnavailableReason?: string | null;
  geotiffAssetUrl: string | null;
  assetsAvailable?: string[];
  availabilityStatus?: SceneAvailabilityStatus;
  availabilityReason?: string | null;
  processingStatus?: SceneProcessingStatus;
  provider: string;
  dataQuality: string;
  sourceMode: DataMode;
}

export interface SceneAnalysisGeoJsonFeature {
  type: 'Feature';
  properties: {
    layer: 'flood_extent' | 'permanent_water' | 'aoi_boundary' | 'scene_footprint';
    intensity: number;
    analysisId: string;
    label?: string;
  };
  geometry: {
    type: 'Polygon';
    coordinates: number[][][];
  };
}

export interface SceneFloodAnalysisResult {
  analysisId: string;
  sceneId: string;
  baselineSceneId: string | null;
  collection: string;
  platform: string;
  productType: string;
  sensorType: 'SAR' | 'Optical';
  polarization: string | null;
  orbitDirection: string | null;
  acquisitionTimestamp: string;
  baselineTimestamp: string | null;
  processedAt: string;
  aoiName: string;
  aoiCenter: { lat: number; lon: number };
  aoiBbox: [number, number, number, number];
  sceneBbox: [number, number, number, number];
  intersectionBbox: [number, number, number, number] | null;
  aoiOverlapPct: number;
  status:
    | 'completed'
    | 'no_significant_water'
    | 'no_aoi_intersection'
    | 'asset_unavailable'
    | 'invalid_aoi'
    | 'analysis_unavailable'
    | 'failed';
  statusMessage: string;
  detectionStatusLabel: string;
  methodUsed: string;
  methodCode: FloodDetectionMethod;
  sourceData: string;
  permanentWaterReferenceUsed: boolean;
  permanentWaterReferenceSource: string | null;
  isSimulatedTestInput?: boolean;
  metrics: {
    gridWidth: number;
    gridHeight: number;
    validPixelPct: number;
    pixelAreaM2: number;
    observedFloodAreaKm2: number;
    observedFloodAreaHa: number;
    observedFloodPct: number;
    permanentWaterAreaKm2: number;
    permanentWaterAreaHa: number;
    permanentWaterPct: number;
    totalWaterAreaKm2: number;
    totalWaterAreaHa: number;
    totalWaterPct: number;
    thresholdDb: number | null;
    waterMeanDb: number | null;
    landMeanDb: number | null;
    backscatterSeparationDb: number | null;
    signalConfidence: number | null;
    uncertaintyNote: string;
  } | null;
  pipelineSteps: Array<{
    step: string;
    status: 'completed' | 'skipped' | 'failed';
    detail: string;
  }>;
  images: {
    sarBackscatterUrl: string | null;
    baselineBackscatterUrl: string | null;
    floodMaskUrl: string | null;
    differenceUrl: string | null;
  };
  extentGeoJson: {
    type: 'FeatureCollection';
    features: SceneAnalysisGeoJsonFeature[];
  } | null;
  limitations: string[];
  qualityWarnings: string[];
  savedToDatabase?: boolean;
}

export type ValidationTestOutcome = 'pass' | 'fail' | 'not_run' | 'running';

export interface SatelliteTestCaseRecord {
  caseId: string;
  title: string;
  regionAoi: string;
  sceneId: string;
  acquisitionDate: string;
  expectedPurpose: string;
  expectedStatus: string;
  inputType: 'live_stac_scene' | 'simulated_validation_input';
  processingStatus: 'not_run' | 'running' | 'completed' | 'failed';
  actualResult: string;
  validationStatus: ValidationTestOutcome;
  lastRunAt: string | null;
  durationMs: number | null;
  details?: Record<string, unknown>;
}

export interface RainfallDataPoint {
  timestamp: string;
  label: string;
  precipitationMm: number;
  cumulativeMm: number;
}

export interface RainfallReport {
  regionName: string;
  lat: number;
  lon: number;
  window: RainfallWindow;
  source: string;
  measurementType: string;
  observationTimestamp: string;
  retrievedAt: string;
  spatialResolution: string;
  latestMm: number;
  accumulatedMm: number;
  peakMm: number;
  trend: 'increasing' | 'steady' | 'decreasing';
  units: 'mm';
  mode: DataMode;
  series: RainfallDataPoint[];
  caveat: string;
}

export interface ElevationContext {
  lat: number;
  lon: number;
  elevationMeters: number | null;
  slopePercent: number | null;
  drainageSusceptibility?: 'High (Low-Lying Flat)' | 'Moderate' | 'Low (Higher Relief)' | 'Unavailable';
  source: string;
  retrievedAt: string;
}

export interface MappedGeoFeature {
  id: string;
  name: string;
  type:
    | 'settlement'
    | 'road'
    | 'bridge'
    | 'hospital'
    | 'school'
    | 'shelter'
    | 'building'
    | 'agriculture'
    | 'waterway';
  lat: number;
  lon: number;
  intersectsFlood: boolean;
  exposureBasis?: 'observed_satellite' | 'predicted_risk_zone';
  tags?: Record<string, string>;
}

export interface FloodImpactAssessment {
  regionName: string;
  dataSource: string;
  retrievedAt: string;
  mode: DataMode;
  exposureType?: 'predicted_exposure' | 'observed_flood_impact';
  bbox: [number, number, number, number];
  counts: {
    buildingsTotal: number;
    buildingsIntersecting: number;
    roadsTotal: number;
    roadsIntersecting: number;
    bridgesIntersecting: number;
    hospitalsTotal: number;
    hospitalsIntersecting: number;
    schoolsIntersecting: number;
    sheltersAvailable: number;
    settlementsIntersecting: number;
    agriculturalAreasIntersecting: number;
  };
  affectedLandAreaKm2: number | null;
  exposedPopulationNote: string;
  affectedSettlements: MappedGeoFeature[];
  affectedRoads: MappedGeoFeature[];
  nearbyHospitalsAndShelters: MappedGeoFeature[];
  criticalInfrastructure: MappedGeoFeature[];
  allFeatures: MappedGeoFeature[];
  disclaimer: string;
}

export interface RiskFactorItem {
  id: string;
  label: string;
  observedValue: string;
  score: number; // 0-100
  weight: number; // 0-1
  weightedScore: number;
  rationale: string;
  dataType?: 'observation' | 'forecast' | 'terrain' | 'historical' | 'unavailable';
  available?: boolean;
}

export interface FloodPredictionValidationMetrics {
  modelLabel: string;
  datasetDescription: string;
  sampleCount: number;
  validationMethod: string;
  accuracyPct: number;
  precisionPct: number;
  recallPct: number;
  f1Score: number;
  brierScore: number;
  confusionMatrix: {
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  };
  calibrationWarning: string;
}

export interface FloodPredictionRecord {
  id: string;
  regionCode: string;
  regionName: string;
  mode: DataMode;
  horizonHours: PredictionHorizonHours;
  modelType: PredictionModelType;
  modelLabel: string;
  isPreliminaryBaseline: boolean;
  riskCategory: FloodRiskLevel;
  riskScore: number; // 0-100
  calibratedProbability: number | null; // 0-1 only when data completeness >= 60% and calibrated model selected
  dataCompletenessPct: number;
  availableFeatureCount: number;
  totalFeatureCount: number;
  uncertaintyLabel: 'Low' | 'Moderate' | 'High';
  mainContributingFactors: string[];
  factors: RiskFactorItem[];
  plainExplanation: string;
  suggestedPreparednessActions: string[];
  predictedRiskGeoJson: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        layer: 'predicted_risk_zone';
        riskLevel: FloodRiskLevel;
        horizonHours: PredictionHorizonHours;
        regionName: string;
      };
      geometry: {
        type: 'Polygon';
        coordinates: number[][][];
      };
    }>;
  };
  validationMetrics: FloodPredictionValidationMetrics;
  sourcesUsed: Array<{
    name: string;
    type: 'observation' | 'forecast' | 'terrain' | 'historical';
    timestamp: string;
    status: 'available' | 'unavailable';
  }>;
  createdAt: string;
}

export interface FloodRiskAssessment {
  observedFloodExtentSummary: string;
  currentExposureSummary: string;
  modelledPotentialRisk: {
    level: FloodRiskLevel;
    score: number; // 0-100
    methodology: string;
    factors: RiskFactorItem[];
    explanation: string;
  };
  forecastBasedRisk: {
    connected: boolean;
    statusLabel: string;
    explanation: string;
  };
  severityLevel: FloodSeverityLevel;
  responsePriority: string;
  disclaimer: string;
}

export interface RasterMetadata {
  name: string;
  width: number;
  height: number;
  format: string;
  sizeKb: number;
  isGeoTiff: boolean;
  crs: string | null;
  bbox: [number, number, number, number] | null;
  resolutionMetersPerPixel: number | null;
  bandCount: number;
}

export interface FloodHotspot {
  sector: string;
  floodedPct: number;
  xPct: number;
  yPct: number;
}

export interface FloodDetectionMetrics {
  width: number;
  height: number;
  totalPixels: number;
  changedPixels: number;
  floodedPixels: number;
  permanentWaterPixels: number;
  excludedPixels: number;
  changedAreaPct: number;
  floodedAreaPct: number;
  permanentWaterPct: number;
  excludedMaskPct: number;
  floodedAreaKm2: number | null;
  permanentWaterKm2: number | null;
  resolutionMetersPerPixel: number | null;
  crs: string | null;
  alignmentOffset: {
    dx: number;
    dy: number;
    correlationScore: number;
  };
  detectionMethod: FloodDetectionMethod;
  detectionMethodLabel: string;
  thresholdUsed: number;
  modelConfidence: number; // 0-1 signal clarity, NOT ground-truth flood certainty
  pipelineStages: string[];
  exclusionFactorsAccounted: string[];
  limitations: string[];
  hotspots: FloodHotspot[];
}

export interface FloodAnalysisRecord {
  id: string;
  title: string;
  mode: DataMode;
  operatorEmail: string;
  createdAt: string;
  retrievedAt: string;
  beforeDate: string | null;
  afterDate: string | null;
  sensorSource: string;
  analysisMethod: FloodDetectionMethod;
  status: 'completed' | 'failed';
  location: {
    name: string;
    country?: string;
    lat: number | null;
    lon: number | null;
    bbox: [number, number, number, number] | null;
    isGeoreferenced: boolean;
    crs: string | null;
    coordinateSource: string;
  };
  images: {
    beforeUrl: string;
    afterUrl: string;
    floodMaskUrl: string;
    differenceUrl: string;
    beforeMeta: RasterMetadata;
    afterMeta: RasterMetadata;
  };
  metrics: FloodDetectionMetrics;
  extentGeoJson: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        layer: 'flood_extent' | 'permanent_water';
        intensity: number;
        analysisId: string;
      };
      geometry: {
        type: 'Polygon';
        coordinates: number[][][];
      };
    }>;
  } | null;
  impact?: FloodImpactAssessment | null;
  rainfall?: RainfallReport | null;
  elevation?: ElevationContext | null;
  risk: FloodRiskAssessment;
  aiExplanation?: string;
  qmlBenchmark?: QMLResult;
}

export interface FloodAlertRecord {
  id: string;
  analysisId: string | null;
  predictionId?: string | null;
  triggerType: 'predictive_early_warning' | 'satellite_verification';
  forecastHorizon?: string | null;
  mode: DataMode;
  regionName: string;
  observationDate: string;
  floodExtentKm2: number | null;
  changePercentage: number;
  severity: FloodSeverityLevel;
  evidenceSource: string;
  evidenceSummary: string;
  status: FloodAlertStatus;
  responsePriority: string;
  recommendedPriorities: string[];
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  humanApprovalRequired: true;
}

export interface AlertThresholdConfig {
  forecastRainfall24hMm: number;
  riskScoreThreshold: number;
  riverDischargeRatioThreshold: number;
  observedFloodPctThreshold: number;
}

export interface GeneratedReportEntry {
  id: string;
  analysisId: string | null;
  predictionId: string | null;
  regionName: string;
  reportFormat: string;
  createdAt: string;
}

export interface FloodHistoricalObservation {
  id: string;
  date: string;
  label: string;
  sensor: string;
  imageUrl: string;
  floodedAreaKm2: number;
  floodedPct: number;
  rainfall24hMm: number;
  riverDischargeM3s?: number;
  notes: string;
}

export interface FloodHistoricalSeries {
  id: string;
  title: string;
  mode: DataMode;
  regionName: string;
  riverBasin: string;
  lat: number;
  lon: number;
  bbox: [number, number, number, number];
  repeatedlyAffectedZones: string[];
  observations: FloodHistoricalObservation[];
}

export interface FloodAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  error?: boolean;
}
