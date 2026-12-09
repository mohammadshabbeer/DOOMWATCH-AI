import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. Authenticated Analysts / Operators
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('analyst'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Monitored Geographical Regions (Presets & User-Saved Custom Areas)
export const regions = pgTable('regions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  stateDistrict: text('state_district').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  bboxJson: jsonb('bbox_json').$type<[number, number, number, number]>().notNull(),
  elevationMeters: doublePrecision('elevation_meters'),
  riverBasin: text('river_basin'),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. Retrieved Satellite Observations (Sentinel-1 SAR & Sentinel-2 Optical)
export const satelliteObservations = pgTable('satellite_observations', {
  id: serial('id').primaryKey(),
  sceneId: text('scene_id').notNull(),
  regionName: text('region_name').notNull(),
  satellite: text('satellite').notNull(),
  collection: text('collection').notNull(),
  acquisitionDate: text('acquisition_date').notNull(),
  cloudCover: doublePrecision('cloud_cover'),
  gsdMeters: doublePrecision('gsd_meters'),
  bboxJson: jsonb('bbox_json').$type<[number, number, number, number]>().notNull(),
  thumbnailUrl: text('thumbnail_url'),
  previewUrl: text('preview_url'),
  sourceMode: text('source_mode').notNull().default('live'),
  userUid: text('user_uid').references(() => users.uid),
  retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
});

// 4. Flood Detection Analyses (Satellite Verification Persistent Entity)
export const floodAnalyses = pgTable('flood_analyses', {
  id: text('id').primaryKey(),
  userUid: text('user_uid').references(() => users.uid),
  operatorEmail: text('operator_email').notNull().default('Analyst'),
  title: text('title').notNull(),
  mode: text('mode').notNull().default('live'), // 'live' | 'demo'
  analysisMethod: text('analysis_method').notNull(),
  sensorSource: text('sensor_source').notNull(),
  regionName: text('region_name').notNull(),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  bboxJson: jsonb('bbox_json').$type<[number, number, number, number] | null>(),
  isGeoreferenced: boolean('is_georeferenced').notNull().default(false),
  beforeDate: text('before_date'),
  afterDate: text('after_date'),
  status: text('status').notNull().default('completed'),
  beforeUrl: text('before_url').notNull(),
  afterUrl: text('after_url').notNull(),
  floodMaskUrl: text('flood_mask_url').notNull(),
  differenceUrl: text('difference_url').notNull(),
  floodedAreaKm2: doublePrecision('flooded_area_km2'),
  changedAreaPct: doublePrecision('changed_area_pct').notNull().default(0),
  changedPixels: integer('changed_pixels').notNull().default(0),
  floodedPixels: integer('flooded_pixels').notNull().default(0),
  modelConfidence: doublePrecision('model_confidence').notNull().default(0),
  severityLevel: text('severity_level').notNull().default('LOW'),
  riskLevel: text('risk_level').notNull().default('LOW'),
  riskScore: integer('risk_score').notNull().default(0),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
  aiExplanation: text('ai_explanation'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Georeferenced Flood Extent Layers (GeoJSON Polygons)
export const floodExtentLayers = pgTable('flood_extent_layers', {
  id: serial('id').primaryKey(),
  analysisId: text('analysis_id')
    .references(() => floodAnalyses.id, { onDelete: 'cascade' })
    .notNull(),
  layerType: text('layer_type').notNull().default('observed_flood_extent'),
  crs: text('crs').notNull().default('EPSG:4326'),
  resolutionMeters: doublePrecision('resolution_meters'),
  areaKm2: doublePrecision('area_km2'),
  geojsonJson: jsonb('geojson_json').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Rainfall Observations (NASA GPM IMERG / Satellite Precipitation Estimates)
export const rainfallObservations = pgTable('rainfall_observations', {
  id: serial('id').primaryKey(),
  regionName: text('region_name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  windowType: text('window_type').notNull(), // '30m' | '3h' | '24h' | '7d'
  source: text('source').notNull(),
  observationTime: text('observation_time').notNull(),
  latestMm: doublePrecision('latest_mm').notNull().default(0),
  accumulatedMm: doublePrecision('accumulated_mm').notNull().default(0),
  seriesJson: jsonb('series_json').$type<Array<Record<string, unknown>>>().notNull(),
  mode: text('mode').notNull().default('live'),
  userUid: text('user_uid').references(() => users.uid),
  retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
});

// 7. Geospatial Flood Impact Assessments (OpenStreetMap Overpass Intersections)
export const impactAssessments = pgTable('impact_assessments', {
  id: serial('id').primaryKey(),
  analysisId: text('analysis_id')
    .references(() => floodAnalyses.id, { onDelete: 'cascade' })
    .notNull(),
  regionName: text('region_name').notNull(),
  dataSource: text('data_source').notNull(),
  buildingsCount: integer('buildings_count').notNull().default(0),
  roadsCount: integer('roads_count').notNull().default(0),
  bridgesCount: integer('bridges_count').notNull().default(0),
  hospitalsCount: integer('hospitals_count').notNull().default(0),
  schoolsCount: integer('schools_count').notNull().default(0),
  sheltersCount: integer('shelters_count').notNull().default(0),
  settlementsCount: integer('settlements_count').notNull().default(0),
  affectedAreaKm2: doublePrecision('affected_area_km2'),
  featuresJson: jsonb('features_json').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Analytical Flood Alerts (Predictive Early Warning + Satellite Verified)
export const floodAlerts = pgTable('flood_alerts', {
  id: text('id').primaryKey(),
  analysisId: text('analysis_id').references(() => floodAnalyses.id, { onDelete: 'cascade' }),
  predictionId: text('prediction_id'),
  triggerType: text('trigger_type').notNull().default('satellite_verification'), // 'predictive_early_warning' | 'satellite_verification'
  forecastHorizon: text('forecast_horizon'),
  userUid: text('user_uid').references(() => users.uid),
  mode: text('mode').notNull().default('live'),
  regionName: text('region_name').notNull(),
  observationDate: text('observation_date').notNull(),
  floodExtentKm2: doublePrecision('flood_extent_km2'),
  changePercentage: doublePrecision('change_percentage').notNull().default(0),
  severity: text('severity').notNull(), // 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL'
  evidenceSource: text('evidence_source').notNull(),
  evidenceSummary: text('evidence_summary').notNull(),
  status: text('status').notNull().default('new'), // 'new' | 'acknowledged' | 'under_assessment' | 'resolved'
  responsePriority: text('response_priority').notNull(),
  recommendedPrioritiesJson: jsonb('recommended_priorities_json').$type<string[]>().notNull(),
  acknowledgedAt: timestamp('acknowledged_at'),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Generated Situation Reports Audit Log
export const generatedReports = pgTable('generated_reports', {
  id: text('id').primaryKey(),
  analysisId: text('analysis_id').references(() => floodAnalyses.id, { onDelete: 'cascade' }),
  predictionId: text('prediction_id'),
  userUid: text('user_uid').references(() => users.uid),
  regionName: text('region_name').notNull(),
  reportFormat: text('report_format').notNull().default('PDF'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Manual Authorized River Gauge Observations (India-WRIS / CWC / Local Authorities)
export const riverGaugeObservations = pgTable('river_gauge_observations', {
  id: text('id').primaryKey(),
  regionCode: text('region_code').notNull(),
  regionName: text('region_name').notNull(),
  riverName: text('river_name').notNull(),
  gaugeLocation: text('gauge_location').notNull(),
  currentLevelMeters: doublePrecision('current_level_meters').notNull(),
  previousLevelMeters: doublePrecision('previous_level_meters'),
  warningThresholdMeters: doublePrecision('warning_threshold_meters'),
  dangerThresholdMeters: doublePrecision('danger_threshold_meters'),
  observationTime: text('observation_time').notNull(),
  sourceOrigin: text('source_origin').notNull(),
  enteredByEmail: text('entered_by_email').notNull(),
  userUid: text('user_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Predictive Flood Risk Assessments (24h / 48h / 72h Pre-Flood Forecasts)
export const floodPredictions = pgTable('flood_predictions', {
  id: text('id').primaryKey(),
  regionCode: text('region_code').notNull(),
  regionName: text('region_name').notNull(),
  mode: text('mode').notNull().default('live'),
  horizonHours: integer('horizon_hours').notNull().default(24),
  modelType: text('model_type').notNull().default('preliminary_transparent_ensemble'),
  riskCategory: text('risk_category').notNull(), // 'LOW' | 'MODERATE' | 'HIGH' | 'VERY HIGH'
  riskScore: integer('risk_score').notNull().default(0),
  calibratedProbability: doublePrecision('calibrated_probability'),
  dataCompletenessPct: integer('data_completeness_pct').notNull().default(0),
  explanation: text('explanation').notNull(),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
  userUid: text('user_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  analyses: many(floodAnalyses),
  alerts: many(floodAlerts),
  predictions: many(floodPredictions),
  riverGauges: many(riverGaugeObservations),
}));

export const floodAnalysesRelations = relations(floodAnalyses, ({ one, many }) => ({
  author: one(users, {
    fields: [floodAnalyses.userUid],
    references: [users.uid],
  }),
  extentLayers: many(floodExtentLayers),
  impacts: many(impactAssessments),
  alerts: many(floodAlerts),
  reports: many(generatedReports),
}));
