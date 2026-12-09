import {
  ElevationContext,
  FloodDetectionMetrics,
  FloodImpactAssessment,
  FloodRiskAssessment,
  FloodRiskLevel,
  FloodSeverityLevel,
  RainfallReport,
  RiskFactorItem,
} from '../types/flood';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Transparent Flood Risk Assessment Engine.
 * Strictly separates:
 *  1. Observed Flood Extent (satellite evidence)
 *  2. Current Flood Exposure (OSM intersecting assets)
 *  3. Modelled Potential Flood Risk (documented multi-factor weighted score)
 *  4. Forecast-Based Risk (explicitly marked Not Connected unless a hydrological forecast model is linked)
 */
export function assessFloodRisk(params: {
  metrics: FloodDetectionMetrics;
  rainfall?: RainfallReport | null;
  elevation?: ElevationContext | null;
  impact?: FloodImpactAssessment | null;
  historicalFloodCount?: number;
}): FloodRiskAssessment {
  const { metrics, rainfall, elevation, impact, historicalFloodCount = 0 } = params;

  // Factor 1: Observed Satellite Water Expansion (weight 0.35)
  const waterScore = Math.round(clamp((metrics.floodedAreaPct / 30) * 100, 0, 100));

  // Factor 2: Accumulated Rainfall Context (weight 0.25)
  const rainMm = rainfall ? rainfall.accumulatedMm : null;
  const rainScore =
    rainMm !== null
      ? Math.round(
          clamp(
            rainfall!.window === '7d'
              ? (rainMm / 180) * 100
              : rainfall!.window === '24h'
              ? (rainMm / 95) * 100
              : (rainMm / 40) * 100,
            0,
            100
          )
        )
      : 35;

  // Factor 3: Terrain Elevation & Flat Floodplain Slope (weight 0.20)
  let terrainScore = 45;
  let terrainLabel = 'Not retrieved (baseline 45/100)';
  if (elevation && elevation.elevationMeters !== null) {
    const lowElevFactor = clamp(100 - elevation.elevationMeters * 1.4, 15, 95);
    const flatSlopeFactor =
      elevation.slopePercent !== null ? clamp(95 - elevation.slopePercent * 14, 20, 95) : 60;
    terrainScore = Math.round(lowElevFactor * 0.6 + flatSlopeFactor * 0.4);
    terrainLabel = `${elevation.elevationMeters} m ASL · ${
      elevation.slopePercent !== null ? `${elevation.slopePercent}% slope` : 'slope n/a'
    }`;
  }

  // Factor 4: Historical Flood Recurrence (weight 0.10)
  const histScore = Math.round(clamp(historicalFloodCount * 22 + 15, 15, 95));

  // Factor 5: Mapped Infrastructure / Settlement Exposure (weight 0.10)
  let exposureScore = 30;
  let exposureVal = 'OSM overlay not yet run';
  if (impact) {
    const exposedAssets =
      impact.counts.settlementsIntersecting * 15 +
      impact.counts.roadsIntersecting * 3 +
      impact.counts.buildingsIntersecting * 1.5 +
      impact.counts.hospitalsIntersecting * 25;
    exposureScore = Math.round(clamp(20 + exposedAssets, 20, 100));
    exposureVal = `${impact.counts.settlementsIntersecting} settlements · ${impact.counts.roadsIntersecting} roads · ${impact.counts.buildingsIntersecting} buildings`;
  }

  const factors: RiskFactorItem[] = [
    {
      id: 'observed_water_expansion',
      label: 'Observed Satellite Water Expansion',
      observedValue: `${metrics.floodedAreaPct.toFixed(2)}%${
        metrics.floodedAreaKm2 !== null ? ` (~${metrics.floodedAreaKm2.toFixed(2)} km²)` : ''
      }`,
      score: waterScore,
      weight: 0.35,
      weightedScore: Math.round(waterScore * 0.35 * 10) / 10,
      rationale: 'Scaled against 30% newly flooded non-permanent water surface saturation.',
    },
    {
      id: 'rainfall_accumulation',
      label: 'Satellite Rainfall Accumulation',
      observedValue:
        rainMm !== null ? `${rainMm.toFixed(1)} mm (${rainfall!.window})` : 'Not loaded',
      score: rainScore,
      weight: 0.25,
      weightedScore: Math.round(rainScore * 0.25 * 10) / 10,
      rationale:
        rainMm !== null
          ? `Derived from ${rainfall!.source}. Rainfall elevates runoff risk but does not alone confirm flooding.`
          : 'No rainfall series attached; assigned precautionary baseline (35/100).',
    },
    {
      id: 'terrain_elevation_slope',
      label: 'Floodplain Elevation & Terrain Slope',
      observedValue: terrainLabel,
      score: terrainScore,
      weight: 0.2,
      weightedScore: Math.round(terrainScore * 0.2 * 10) / 10,
      rationale: 'Lower elevation and flatter terrain slope slow drainage and elevate standing-water persistence.',
    },
    {
      id: 'historical_recurrence',
      label: 'Historical Basin Flood Recurrence',
      observedValue:
        historicalFloodCount > 0 ? `${historicalFloodCount} recorded historical events` : 'Unverified history',
      score: histScore,
      weight: 0.1,
      weightedScore: Math.round(histScore * 0.1 * 10) / 10,
      rationale: 'Incorporates documented basin recurrence frequency where archived records exist.',
    },
    {
      id: 'mapped_exposure',
      label: 'OpenStreetMap Settlement & Road Exposure',
      observedValue: exposureVal,
      score: exposureScore,
      weight: 0.1,
      weightedScore: Math.round(exposureScore * 0.1 * 10) / 10,
      rationale: 'Reflects mapped buildings, roads, and settlements intersecting the observed flood zone.',
    },
  ];

  const totalScore = Math.round(
    clamp(
      factors.reduce((sum, f) => sum + f.score * f.weight, 0),
      0,
      100
    )
  );

  let riskLevel: FloodRiskLevel = 'LOW';
  let severityLevel: FloodSeverityLevel = 'LOW';
  let responsePriority =
    'Continue routine Sentinel-1 SAR revisit monitoring; no immediate field mobilization indicated.';

  if (totalScore >= 72 || metrics.floodedAreaPct >= 24) {
    riskLevel = 'VERY HIGH';
    severityLevel = 'CRITICAL';
    responsePriority =
      'Immediate analyst verification, emergency operations briefing, road-access check on intersecting corridors, and priority next-pass Sentinel-1/UAV tasking.';
  } else if (totalScore >= 52 || metrics.floodedAreaPct >= 14) {
    riskLevel = 'HIGH';
    severityLevel = 'HIGH';
    responsePriority =
      'Urgent hydrological verification, local authority coordination, and targeted field reconnaissance of affected settlements and bridges.';
  } else if (totalScore >= 32 || metrics.floodedAreaPct >= 6) {
    riskLevel = 'MODERATE';
    severityLevel = 'MODERATE';
    responsePriority =
      'Scheduled analyst verification and follow-up satellite pass review within 24–48 hours to track water recession or expansion.';
  }

  const observedFloodExtentSummary = `Detected ${metrics.floodedAreaPct.toFixed(2)}% newly inundated surface (${metrics.floodedPixels.toLocaleString()} pixels${
    metrics.floodedAreaKm2 !== null ? `, estimated ${metrics.floodedAreaKm2.toFixed(2)} km²` : '; physical km² unavailable without CRS/scale'
  }), excluding ${metrics.permanentWaterPct.toFixed(2)}% permanent baseline water.`;

  const currentExposureSummary = impact
    ? `OpenStreetMap overlay identified ${impact.counts.settlementsIntersecting} settlements, ${impact.counts.roadsIntersecting} road segments, ${impact.counts.bridgesIntersecting} bridges, and ${impact.counts.buildingsIntersecting} mapped buildings intersecting the observed flood polygon.`
    : 'Geospatial OpenStreetMap exposure overlay has not been executed for this scene yet.';

  return {
    observedFloodExtentSummary,
    currentExposureSummary,
    modelledPotentialRisk: {
      level: riskLevel,
      score: totalScore,
      methodology:
        'Transparent 5-factor linear weighted index (35% observed water expansion, 25% rainfall accumulation, 20% elevation/slope, 10% historical recurrence, 10% mapped OSM exposure).',
      factors,
      explanation: `Classified as ${riskLevel} potential flood risk (${totalScore}/100) primarily driven by ${metrics.floodedAreaPct.toFixed(
        1
      )}% observed water expansion${
        rainMm !== null ? ` and ${rainMm.toFixed(1)} mm (${rainfall!.window}) satellite rainfall` : ''
      }.`,
    },
    forecastBasedRisk: {
      connected: false,
      statusLabel: 'Not Connected (No Hydrological Forecast Model)',
      explanation:
        'No real-time river-discharge or hydrodynamic forecast model (e.g., GloFAS / HEC-RAS) is connected. The weighted score above is an observational screening index, NOT a scientifically validated flood forecast.',
    },
    severityLevel,
    responsePriority,
    disclaimer:
      'Analytical decision-support screening only — not an official government flood warning or hydrological forecast. Human review and local gauge verification are required prior to operational action.',
  };
}
