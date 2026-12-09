import {
  DataMode,
  ElevationContext,
  FloodPredictionRecord,
  FloodPredictionValidationMetrics,
  FloodRegionPreset,
  FloodRiskLevel,
  PredictionHorizonHours,
  PredictionModelType,
  RiskFactorItem,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';
import {
  HISTORICAL_FLOOD_BENCHMARKS,
  HistoricalBenchmarkSample,
} from '../data/floodRegions';

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
}

/**
 * Standardize feature vector (9 numerical features) for Logistic Regression / Decision Stump Ensemble.
 */
function extractNormalizedVector(s: {
  forecastRain24hMm: number;
  recentRain24hMm: number;
  upstreamRain24hMm: number;
  riverDischargeRatio: number;
  riverRisePct: number;
  elevationM: number;
  slopePct: number;
  soilMoisture: number;
  historicalCount: number;
}): number[] {
  return [
    Math.min(2, s.forecastRain24hMm / 100),
    Math.min(2, s.recentRain24hMm / 100),
    Math.min(2, s.upstreamRain24hMm / 120),
    Math.min(2, s.riverDischargeRatio),
    Math.max(-0.5, Math.min(1.5, s.riverRisePct / 30)),
    Math.max(0, 1 - s.elevationM / 150), // lower elevation = higher risk feature
    Math.max(0, 1 - s.slopePct / 3), // flatter terrain = higher inundation retention
    Math.min(1, s.soilMoisture / 0.5),
    Math.min(1, s.historicalCount / 5),
  ];
}

/**
 * Train L2-regularized Logistic Regression on provided samples via deterministic gradient descent.
 */
function trainLogisticRegression(samples: HistoricalBenchmarkSample[]): { weights: number[]; bias: number } {
  const dim = 9;
  const weights = new Array<number>(dim).fill(0);
  let bias = -0.5;
  const lr = 0.18;
  const l2 = 0.04;
  const epochs = 260;

  const xs = samples.map((s) => extractNormalizedVector(s));
  const ys = samples.map((s) => s.floodOccurred);

  for (let e = 0; e < epochs; e++) {
    const gradW = new Array<number>(dim).fill(0);
    let gradB = 0;

    for (let i = 0; i < xs.length; i++) {
      let z = bias;
      for (let j = 0; j < dim; j++) z += weights[j] * xs[i][j];
      const pred = sigmoid(z);
      const err = pred - ys[i];
      gradB += err;
      for (let j = 0; j < dim; j++) gradW[j] += err * xs[i][j];
    }

    const n = Math.max(1, xs.length);
    bias -= (lr * gradB) / n;
    for (let j = 0; j < dim; j++) {
      weights[j] -= lr * (gradW[j] / n + l2 * weights[j]);
    }
  }

  return { weights, bias };
}

function predictLogistic(vec: number[], model: { weights: number[]; bias: number }): number {
  let z = model.bias;
  for (let j = 0; j < vec.length; j++) z += model.weights[j] * vec[j];
  return sigmoid(z);
}

/**
 * Deterministic Bagged Decision-Stump Ensemble (Random Forest-style non-linear classifier)
 * trained on subsets of features and samples for transparent non-linear risk estimation.
 */
interface DecisionStump {
  featureIdx: number;
  threshold: number;
  leftProb: number;
  rightProb: number;
}

function trainDecisionEnsemble(samples: HistoricalBenchmarkSample[]): DecisionStump[] {
  const xs = samples.map((s) => extractNormalizedVector(s));
  const ys = samples.map((s) => s.floodOccurred);
  const featureSubsets: number[][] = [
    [0, 1, 2],
    [0, 3, 4],
    [1, 3, 7],
    [2, 4, 5],
    [0, 5, 6],
    [3, 7, 8],
    [0, 2, 3],
    [1, 4, 7],
    [0, 1, 5],
    [2, 3, 8],
    [0, 4, 6],
    [1, 2, 7],
  ];

  return featureSubsets.map((subset) => {
    let bestGini = Infinity;
    let bestStump: DecisionStump = { featureIdx: subset[0], threshold: 0.5, leftProb: 0.2, rightProb: 0.8 };

    for (const fIdx of subset) {
      const vals = xs.map((x) => x[fIdx]).sort((a, b) => a - b);
      for (let i = 0; i < vals.length - 1; i++) {
        const thresh = (vals[i] + vals[i + 1]) / 2;
        let lPos = 0;
        let lTot = 0;
        let rPos = 0;
        let rTot = 0;
        for (let k = 0; k < xs.length; k++) {
          if (xs[k][fIdx] <= thresh) {
            lTot++;
            if (ys[k] === 1) lPos++;
          } else {
            rTot++;
            if (ys[k] === 1) rPos++;
          }
        }
        if (lTot === 0 || rTot === 0) continue;
        const lp = lPos / lTot;
        const rp = rPos / rTot;
        const gini =
          (lTot / xs.length) * (2 * lp * (1 - lp)) +
          (rTot / xs.length) * (2 * rp * (1 - rp));
        if (gini < bestGini) {
          bestGini = gini;
          bestStump = {
            featureIdx: fIdx,
            threshold: thresh,
            // Laplace smoothed leaf probabilities
            leftProb: (lPos + 0.5) / (lTot + 1),
            rightProb: (rPos + 0.5) / (rTot + 1),
          };
        }
      }
    }
    return bestStump;
  });
}

function predictEnsemble(vec: number[], stumps: DecisionStump[]): number {
  if (!stumps.length) return 0.5;
  let sum = 0;
  for (const s of stumps) {
    sum += vec[s.featureIdx] <= s.threshold ? s.leftProb : s.rightProb;
  }
  return sum / stumps.length;
}

/**
 * Transparent Leave-One-Out Cross-Validation (LOOCV) on the 16-event historical flood benchmark.
 */
export function evaluatePredictionModelLOOCV(
  modelType: PredictionModelType
): FloodPredictionValidationMetrics {
  const data = HISTORICAL_FLOOD_BENCHMARKS;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  for (let i = 0; i < data.length; i++) {
    const test = data[i];
    const train = data.filter((_, idx) => idx !== i);
    const vec = extractNormalizedVector(test);

    let prob = 0.5;
    if (modelType === 'logistic_regression_benchmark') {
      const m = trainLogisticRegression(train);
      prob = predictLogistic(vec, m);
    } else if (modelType === 'random_forest_ensemble') {
      const stumps = trainDecisionEnsemble(train);
      prob = predictEnsemble(vec, stumps);
    } else {
      // Transparent Rule-Based Baseline score mapped to [0,1] for benchmark comparison
      const ruleScore =
        clamp((test.forecastRain24hMm / 120) * 100) * 0.24 +
        clamp((test.recentRain24hMm / 120) * 100) * 0.14 +
        clamp((test.upstreamRain24hMm / 140) * 100) * 0.14 +
        clamp((test.riverDischargeRatio / 1.5) * 100) * 0.2 +
        clamp(((test.riverRisePct + 5) / 35) * 100) * 0.08 +
        clamp(100 - test.elevationM * 0.8) * 0.08 +
        clamp((test.soilMoisture / 0.48) * 100) * 0.06 +
        clamp((test.historicalCount / 5) * 100) * 0.06;
      prob = clamp(ruleScore) / 100;
    }

    const predClass = prob >= 0.5 ? 1 : 0;
    if (predClass === 1 && test.floodOccurred === 1) tp++;
    else if (predClass === 1 && test.floodOccurred === 0) fp++;
    else if (predClass === 0 && test.floodOccurred === 0) tn++;
    else fn++;

    brierSum += (prob - test.floodOccurred) ** 2;
  }

  const accuracyPct = Math.round(((tp + tn) / data.length) * 1000) / 10;
  const precisionPct = tp + fp > 0 ? Math.round((tp / (tp + fp)) * 1000) / 10 : 0;
  const recallPct = tp + fn > 0 ? Math.round((tp / (tp + fn)) * 1000) / 10 : 0;
  const f1Score =
    precisionPct + recallPct > 0
      ? Math.round(((2 * precisionPct * recallPct) / (precisionPct + recallPct)) * 10) / 1000
      : 0;
  const brierScore = Math.round((brierSum / data.length) * 1000) / 1000;

  const labels: Record<PredictionModelType, string> = {
    preliminary_rule_baseline: 'Preliminary Transparent Rule-Based Baseline',
    logistic_regression_benchmark: 'Logistic Regression (Historical Benchmark Fit)',
    random_forest_ensemble: 'Bagged Decision-Tree Ensemble (Random Forest Baseline)',
  };

  return {
    modelLabel: labels[modelType],
    datasetDescription:
      'Documented 16-event multi-basin historical reference set (Brahmaputra, Periyar, Kosi, Meghna, Turia, Indus)',
    sampleCount: data.length,
    validationMethod: 'Leave-One-Out Cross-Validation (LOOCV)',
    accuracyPct,
    precisionPct,
    recallPct,
    f1Score,
    brierScore,
    confusionMatrix: { tp, fp, tn, fn },
    calibrationWarning:
      'Validated only on a compact 16-event reference dataset for transparency and method demonstration. Operational hydrological forecasting requires multi-year local river-gauge calibration.',
  };
}

/**
 * Evaluate how the active prediction model backtests each individual historical reference event.
 */
export function getHistoricalBacktestRows(modelType: PredictionModelType): Array<
  HistoricalBenchmarkSample & {
    predictedProbPct: number;
    predictedCategory: FloodRiskLevel;
    matchedOutcome: boolean;
  }
> {
  const data = HISTORICAL_FLOOD_BENCHMARKS;
  return data.map((sample, idx) => {
    const train = data.filter((_, j) => j !== idx);
    const vec = extractNormalizedVector(sample);
    let prob = 0.5;
    if (modelType === 'logistic_regression_benchmark') {
      prob = predictLogistic(vec, trainLogisticRegression(train));
    } else if (modelType === 'random_forest_ensemble') {
      prob = predictEnsemble(vec, trainDecisionEnsemble(train));
    } else {
      const score =
        clamp((sample.forecastRain24hMm / 120) * 100) * 0.24 +
        clamp((sample.recentRain24hMm / 120) * 100) * 0.14 +
        clamp((sample.upstreamRain24hMm / 140) * 100) * 0.14 +
        clamp((sample.riverDischargeRatio / 1.5) * 100) * 0.2 +
        clamp(((sample.riverRisePct + 5) / 35) * 100) * 0.08 +
        clamp(100 - sample.elevationM * 0.8) * 0.08 +
        clamp((sample.soilMoisture / 0.48) * 100) * 0.06 +
        clamp((sample.historicalCount / 5) * 100) * 0.06;
      prob = clamp(score) / 100;
    }
    const predictedCategory: FloodRiskLevel =
      prob >= 0.78 ? 'VERY HIGH' : prob >= 0.56 ? 'HIGH' : prob >= 0.34 ? 'MODERATE' : 'LOW';
    const predFlood = prob >= 0.5 ? 1 : 0;
    return {
      ...sample,
      predictedProbPct: Math.round(prob * 1000) / 10,
      predictedCategory,
      matchedOutcome: predFlood === sample.floodOccurred,
    };
  });
}

function buildPredictedRiskZoneGeoJson(
  region: FloodRegionPreset,
  riskLevel: FloodRiskLevel,
  horizonHours: PredictionHorizonHours
): FloodPredictionRecord['predictedRiskGeoJson'] {
  const [minLon, minLat, maxLon, maxLat] = region.bbox;
  const cLon = (minLon + maxLon) / 2;
  const cLat = (minLat + maxLat) / 2;
  const spanLon = (maxLon - minLon) * (riskLevel === 'VERY HIGH' ? 0.44 : riskLevel === 'HIGH' ? 0.36 : 0.26);
  const spanLat = (maxLat - minLat) * (riskLevel === 'VERY HIGH' ? 0.44 : riskLevel === 'HIGH' ? 0.36 : 0.26);

  // Create an octagonal floodplain corridor polygon around the region core (clearly labelled Predicted Risk Zone)
  const pts: number[][] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const mod = 1 + 0.14 * Math.sin(theta * 2 + 0.6);
    const lon = Number((cLon + Math.cos(theta) * spanLon * mod).toFixed(5));
    const lat = Number((cLat + Math.sin(theta) * spanLat * mod).toFixed(5));
    pts.push([lon, lat]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          layer: 'predicted_risk_zone',
          riskLevel,
          horizonHours,
          regionName: region.name,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [pts],
        },
      },
    ],
  };
}

/**
 * Main 11-Feature Predictive Flood Risk Engine (works WITHOUT requiring before/after satellite imagery!).
 */
export function runFloodPredictionEngine(params: {
  region: FloodRegionPreset;
  mode: DataMode;
  horizonHours: PredictionHorizonHours;
  modelType: PredictionModelType;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
}): FloodPredictionRecord {
  const { region, mode, horizonHours, modelType, weather, river, elevation } = params;

  // Resolve horizon-specific forecast rainfall
  const forecastRainMm = weather
    ? horizonHours === 24
      ? weather.forecastRainfall.next24hMm
      : horizonHours === 48
      ? weather.forecastRainfall.next48hMm
      : weather.forecastRainfall.next72hMm
    : null;

  // Normalize forecast scale by horizon so 72h doesn't artificially inflate compared to 24h thresholds
  const horizonDivisor = horizonHours === 24 ? 110 : horizonHours === 48 ? 165 : 215;

  const recentRain24hMm = weather ? weather.observedRainfall.last24hMm : null;
  const recentRain7dMm = weather ? weather.observedRainfall.last7dMm : null;
  const upstreamRainMm = weather
    ? weather.forecastRainfall.upstreamNext24hMm ?? weather.observedRainfall.upstream24hMm
    : null;
  const soilMoisture = weather?.current.soilMoistureM3M3 ?? null;

  // River condition: prioritize manual authorized gauge if entered, combined with GloFAS discharge
  const latestManualGauge = river?.manualGauges?.[0] || null;
  const glofasCurrent = river?.glofas.available ? river.glofas.currentDischargeM3s : null;
  const glofasP75 = river?.glofas.available ? river.glofas.historicalP75M3s : null;
  const glofasChangePct = river?.glofas.available ? river.glofas.changePct : null;

  let riverRatio: number | null = null;
  let riverLevelText = 'Data unavailable';
  let riverLevelScore = 0;

  if (latestManualGauge && latestManualGauge.warningThresholdMeters) {
    const danger = latestManualGauge.dangerThresholdMeters || latestManualGauge.warningThresholdMeters * 1.15;
    riverRatio = latestManualGauge.currentLevelMeters / latestManualGauge.warningThresholdMeters;
    riverLevelScore = clamp(((latestManualGauge.currentLevelMeters / danger) * 95), 5, 100);
    riverLevelText = `${latestManualGauge.currentLevelMeters.toFixed(2)} m (Warn: ${latestManualGauge.warningThresholdMeters.toFixed(2)} m · Manual Gauge)`;
  } else if (glofasCurrent !== null && glofasP75 !== null && glofasP75 > 0) {
    riverRatio = glofasCurrent / glofasP75;
    riverLevelScore = clamp((riverRatio / 1.45) * 100, 5, 100);
    riverLevelText = `${glofasCurrent.toFixed(1)} m³/s (P75 ref: ${glofasP75.toFixed(1)} m³/s · GloFAS)`;
  }

  let riverChangePct: number | null = glofasChangePct;
  let riverChangeText = 'Data unavailable';
  let riverChangeScore = 0;
  if (latestManualGauge && latestManualGauge.previousLevelMeters !== null && latestManualGauge.previousLevelMeters > 0) {
    const diff = latestManualGauge.currentLevelMeters - latestManualGauge.previousLevelMeters;
    riverChangePct = Math.round((diff / latestManualGauge.previousLevelMeters) * 1000) / 10;
    riverChangeScore = diff > 0 ? clamp(35 + riverChangePct * 4.5, 20, 100) : clamp(15 + riverChangePct, 0, 20);
    riverChangeText = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} m (${riverChangePct >= 0 ? '+' : ''}${riverChangePct}%)`;
  } else if (glofasChangePct !== null) {
    riverChangeScore =
      glofasChangePct > 0 ? clamp(30 + glofasChangePct * 3.0, 18, 100) : clamp(18 + glofasChangePct, 0, 18);
    riverChangeText = `${glofasChangePct >= 0 ? '+' : ''}${glofasChangePct.toFixed(1)}% vs prior day (GloFAS)`;
  }

  const elevM = elevation?.elevationMeters ?? null;
  const slopePct = elevation?.slopePercent ?? null;
  const riverProxKm = region.riverProximityKm ?? 2.5;
  const landCover = region.landCoverType || 'Mixed basin land cover (reference)';

  // Build all 11 explicit input features
  const factors: RiskFactorItem[] = [
    {
      id: 'forecast_rainfall',
      label: `1. Forecast Rainfall (Next ${horizonHours}h)`,
      observedValue: forecastRainMm !== null ? `${forecastRainMm.toFixed(1)} mm` : 'Data unavailable',
      score: forecastRainMm !== null ? Math.round(clamp((forecastRainMm / horizonDivisor) * 100)) : 0,
      weight: 0.20,
      weightedScore: 0,
      rationale:
        forecastRainMm !== null
          ? forecastRainMm >= horizonDivisor * 0.65
            ? 'Heavy forecast precipitation likely to drive rapid surface runoff.'
            : forecastRainMm >= horizonDivisor * 0.3
            ? 'Moderate forecast rain contributing to soil saturation.'
            : 'Light or minimal rainfall forecast across the selected horizon.'
          : 'Weather forecast endpoint did not return rainfall data.',
      dataType: forecastRainMm !== null ? 'forecast' : 'unavailable',
      available: forecastRainMm !== null,
    },
    {
      id: 'recent_rainfall',
      label: '2. Recent Rainfall Accumulation (24h / 7d)',
      observedValue:
        recentRain24hMm !== null
          ? `${recentRain24hMm.toFixed(1)} mm (24h) · ${(recentRain7dMm ?? 0).toFixed(1)} mm (7d)`
          : 'Data unavailable',
      score:
        recentRain24hMm !== null
          ? Math.round(clamp(((recentRain24hMm / 100) * 0.65 + ((recentRain7dMm ?? 0) / 280) * 0.35) * 100))
          : 0,
      weight: 0.12,
      weightedScore: 0,
      rationale:
        recentRain24hMm !== null
          ? 'Antecedent rainfall reduces ground infiltration capacity prior to upcoming storms.'
          : 'Recent rainfall accumulation unavailable.',
      dataType: recentRain24hMm !== null ? 'observation' : 'unavailable',
      available: recentRain24hMm !== null,
    },
    {
      id: 'upstream_rainfall',
      label: '3. Upstream Basin Rainfall',
      observedValue: upstreamRainMm !== null ? `${upstreamRainMm.toFixed(1)} mm (upstream catchment)` : 'Data unavailable',
      score: upstreamRainMm !== null ? Math.round(clamp((upstreamRainMm / 120) * 100)) : 0,
      weight: 0.11,
      weightedScore: 0,
      rationale:
        upstreamRainMm !== null
          ? 'Upstream catchment rainfall feeds downstream flood waves 12–48 hours later.'
          : 'Upstream catchment query unavailable.',
      dataType: upstreamRainMm !== null ? 'forecast' : 'unavailable',
      available: upstreamRainMm !== null,
    },
    {
      id: 'river_level',
      label: '4. River Water Level / Discharge',
      observedValue: riverLevelText,
      score: riverRatio !== null ? Math.round(riverLevelScore) : 0,
      weight: 0.15,
      weightedScore: 0,
      rationale:
        riverRatio !== null
          ? riverRatio >= 1.0
            ? 'River level / discharge is above warning threshold or 75th historical percentile.'
            : 'River flow remains below elevated flood threshold.'
          : 'No official gauge or GloFAS discharge data retrieved.',
      dataType: riverRatio !== null ? 'observation' : 'unavailable',
      available: riverRatio !== null,
    },
    {
      id: 'river_change',
      label: '5. River-Level / Discharge Trend',
      observedValue: riverChangeText,
      score: riverChangePct !== null ? Math.round(riverChangeScore) : 0,
      weight: 0.08,
      weightedScore: 0,
      rationale:
        riverChangePct !== null
          ? riverChangePct > 8
            ? 'Rapidly rising river stage indicates incoming basin flood wave.'
            : 'River stage is steady or receding.'
          : 'Rate of river change unavailable.',
      dataType: riverChangePct !== null ? 'observation' : 'unavailable',
      available: riverChangePct !== null,
    },
    {
      id: 'river_proximity',
      label: '6. Distance from Main River Channel',
      observedValue: `~${riverProxKm.toFixed(1)} km (${region.riverBasin})`,
      score: Math.round(clamp(100 - riverProxKm * 12, 15, 95)),
      weight: 0.06,
      weightedScore: 0,
      rationale: 'Closer proximity to active river channels increases overbank inundation exposure.',
      dataType: 'terrain',
      available: true,
    },
    {
      id: 'elevation',
      label: '7. Terrain Elevation (Copernicus DEM)',
      observedValue: elevM !== null ? `${elevM.toFixed(1)} m ASL` : 'Data unavailable',
      score: elevM !== null ? Math.round(clamp(100 - elevM * 0.72, 10, 96)) : 0,
      weight: 0.07,
      weightedScore: 0,
      rationale:
        elevM !== null
          ? elevM < 30
            ? 'Very low-lying floodplain/delta elevation prone to water accumulation.'
            : elevM < 85
            ? 'Moderate valley floor elevation susceptible during peak basin discharge.'
            : 'Higher elevation terrain with lower basin-wide pooling risk.'
          : 'DEM elevation unavailable.',
      dataType: elevM !== null ? 'terrain' : 'unavailable',
      available: elevM !== null,
    },
    {
      id: 'slope',
      label: '8. Terrain Slope & Drainage',
      observedValue: slopePct !== null ? `${slopePct.toFixed(2)}% slope` : 'Data unavailable',
      score: slopePct !== null ? Math.round(clamp(92 - slopePct * 24, 12, 92)) : 0,
      weight: 0.05,
      weightedScore: 0,
      rationale:
        slopePct !== null
          ? slopePct < 0.6
            ? 'Very flat terrain slows natural surface drainage, prolonging waterlogging.'
            : 'Noticeable slope assists runoff drainage (monitor flash-flood channels).'
          : 'Slope calculation unavailable.',
      dataType: slopePct !== null ? 'terrain' : 'unavailable',
      available: slopePct !== null,
    },
    {
      id: 'soil_moisture',
      label: '9. Topsoil Moisture Saturation (0–7 cm)',
      observedValue: soilMoisture !== null ? `${soilMoisture.toFixed(3)} m³/m³` : 'Data unavailable',
      score: soilMoisture !== null ? Math.round(clamp((soilMoisture / 0.48) * 100)) : 0,
      weight: 0.06,
      weightedScore: 0,
      rationale:
        soilMoisture !== null
          ? soilMoisture >= 0.38
            ? 'Near-saturated soil severely limits absorption of additional rainfall.'
            : 'Soil retains moderate infiltration capacity.'
          : 'Soil moisture estimate unavailable.',
      dataType: soilMoisture !== null ? 'observation' : 'unavailable',
      available: soilMoisture !== null,
    },
    {
      id: 'historical_susceptibility',
      label: '10. Historical Flood Susceptibility',
      observedValue: `${region.historicalFloodCount} major documented events`,
      score: Math.round(clamp((region.historicalFloodCount / 5) * 88, 20, 88)),
      weight: 0.05,
      weightedScore: 0,
      rationale: 'Historical recurrence informs structural susceptibility without assuming past floods guarantee future events.',
      dataType: 'historical',
      available: true,
    },
    {
      id: 'land_cover',
      label: '11. Land-Cover & Runoff Characteristics',
      observedValue: landCover,
      score: landCover.toLowerCase().includes('urban') || landCover.toLowerCase().includes('delta') ? 76 : 62,
      weight: 0.05,
      weightedScore: 0,
      rationale: 'Impervious surfaces or embanked floodplain polders increase localized ponding depth.',
      dataType: 'terrain',
      available: true,
    },
  ];

  // Re-normalize weights across AVAILABLE features so missing inputs do not silently depress risk
  const availableFactors = factors.filter((f) => f.available);
  const availableWeightSum = availableFactors.reduce((acc, f) => acc + f.weight, 0) || 1;

  let ruleWeightedScore = 0;
  for (const f of factors) {
    if (f.available) {
      const effWeight = f.weight / availableWeightSum;
      f.weightedScore = Math.round(f.score * effWeight * 10) / 10;
      ruleWeightedScore += f.score * effWeight;
    } else {
      f.weightedScore = 0;
    }
  }
  ruleWeightedScore = Math.round(clamp(ruleWeightedScore));

  // Build normalized feature vector for Logistic Regression or Decision-Tree Ensemble
  const vec = extractNormalizedVector({
    forecastRain24hMm: forecastRainMm !== null ? forecastRainMm * (24 / horizonHours) : 15,
    recentRain24hMm: recentRain24hMm ?? 10,
    upstreamRain24hMm: upstreamRainMm ?? 15,
    riverDischargeRatio: riverRatio ?? 0.65,
    riverRisePct: riverChangePct ?? 0,
    elevationM: elevM ?? 40,
    slopePct: slopePct ?? 0.5,
    soilMoisture: soilMoisture ?? 0.28,
    historicalCount: region.historicalFloodCount,
  });

  const dataCompletenessPct = Math.round((availableFactors.length / factors.length) * 100);
  const validationMetrics = evaluatePredictionModelLOOCV(modelType);

  let finalScore = ruleWeightedScore;
  let calibratedProbability: number | null = null;

  if (modelType === 'logistic_regression_benchmark') {
    const lrModel = trainLogisticRegression(HISTORICAL_FLOOD_BENCHMARKS);
    const p = predictLogistic(vec, lrModel);
    finalScore = Math.round(clamp(p * 100));
    calibratedProbability = dataCompletenessPct >= 60 ? Math.round(p * 1000) / 1000 : null;
  } else if (modelType === 'random_forest_ensemble') {
    const stumps = trainDecisionEnsemble(HISTORICAL_FLOOD_BENCHMARKS);
    const p = predictEnsemble(vec, stumps);
    finalScore = Math.round(clamp(p * 100));
    calibratedProbability = dataCompletenessPct >= 60 ? Math.round(p * 1000) / 1000 : null;
  } else {
    // Rule-based baseline intentionally leaves probability null so users do not confuse a heuristic index with a calibrated probability
    calibratedProbability = null;
  }

  const riskCategory: FloodRiskLevel =
    finalScore >= 76 ? 'VERY HIGH' : finalScore >= 56 ? 'HIGH' : finalScore >= 34 ? 'MODERATE' : 'LOW';

  const uncertaintyLabel: 'Low' | 'Moderate' | 'High' =
    dataCompletenessPct >= 85 ? 'Low' : dataCompletenessPct >= 60 ? 'Moderate' : 'High';

  // Identify top contributing available factors
  const sortedDrivers = availableFactors
    .slice()
    .sort((a, b) => b.score * b.weight - a.score * a.weight)
    .filter((f) => f.score >= 35)
    .slice(0, 4);

  const mainContributingFactors =
    sortedDrivers.length > 0
      ? sortedDrivers.map((d) => `${d.label.replace(/^\d+\.\s*/, '')} (${d.observedValue})`)
      : ['All monitored weather, rainfall, and river indicators remain within nominal bounds.'];

  const driverPhrase =
    sortedDrivers.length > 0
      ? sortedDrivers
          .slice(0, 3)
          .map((d) => d.label.replace(/^\d+\.\s*/, '').toLowerCase())
          .join(', ')
      : 'nominal rainfall and river conditions';

  const plainExplanation =
    riskCategory === 'VERY HIGH' || riskCategory === 'HIGH'
      ? `Flood risk for ${region.name} over the next ${horizonHours} hours is classified as ${riskCategory} because ${driverPhrase} are elevated across the basin. ${
          modelType === 'preliminary_rule_baseline'
            ? 'This preliminary transparent baseline combines live environmental indicators and should be verified against local river gauges and official meteorological warnings.'
            : `The ${validationMetrics.modelLabel} estimates an elevated likelihood based on historical multi-basin patterns; verify with local authorities.`
        }`
      : riskCategory === 'MODERATE'
      ? `Flood risk for ${region.name} over the next ${horizonHours} hours is MODERATE due to ${driverPhrase}. Continue monitoring rainfall accumulation, upstream discharge, and upcoming Sentinel-1 SAR passes.`
      : `Flood risk for ${region.name} over the next ${horizonHours} hours is currently LOW. Forecast rainfall and river indicators remain below elevated flood thresholds (data completeness: ${dataCompletenessPct}%).`;

  const suggestedPreparednessActions: string[] =
    riskCategory === 'VERY HIGH'
      ? [
          'Alert district emergency operations officers for immediate human verification against official river-gauge bulletins.',
          'Pre-stage rescue boats, dewatering pumps, and emergency shelter supplies near higher-ground facilities outside predicted risk zones.',
          'Monitor next Copernicus Sentinel-1 SAR pass to verify surface water expansion on the ground.',
          'Verify rural bridge and embankment road accessibility locally before dispatching response vehicles.',
        ]
      : riskCategory === 'HIGH'
      ? [
          'Increase monitoring frequency for upstream rainfall and river-gauge water levels every 3–6 hours.',
          'Inspect low-lying settlements and drainage embankments identified in the Impact Assessment module.',
          'Confirm readiness of nearby community shelters and hospital backup power.',
        ]
      : riskCategory === 'MODERATE'
      ? [
          'Track 24-hour rainfall forecasts and soil saturation trends for potential escalation.',
          'Verify local drainage culverts and embankment status in historically affected lowland zones.',
        ]
      : [
          'Maintain standard basin monitoring cadence and log manual river-gauge readings if local bulletins arrive.',
        ];

  const sourcesUsed: FloodPredictionRecord['sourcesUsed'] = [
    {
      name: weather?.source || 'Open-Meteo Weather & Precipitation Forecast',
      type: 'forecast',
      timestamp: weather?.retrievedAt || 'Unavailable',
      status: weather ? 'available' : 'unavailable',
    },
    {
      name: river?.glofas.source || 'Copernicus GloFAS v4 River Discharge',
      type: 'observation',
      timestamp: river?.glofas.retrievedAt || 'Unavailable',
      status: river?.glofas.available ? 'available' : 'unavailable',
    },
    {
      name: elevation?.source || 'Copernicus DEM 90m Elevation & Slope',
      type: 'terrain',
      timestamp: elevation?.retrievedAt || 'Unavailable',
      status: elevation && elevation.elevationMeters !== null ? 'available' : 'unavailable',
    },
    {
      name: 'DOOMWATCH Basin Historical Flood Inventory',
      type: 'historical',
      timestamp: new Date().toISOString(),
      status: 'available',
    },
  ];

  return {
    id: `PRD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    regionCode: region.code,
    regionName: region.name,
    mode,
    horizonHours,
    modelType,
    modelLabel: validationMetrics.modelLabel,
    isPreliminaryBaseline: modelType === 'preliminary_rule_baseline',
    riskCategory,
    riskScore: finalScore,
    calibratedProbability,
    dataCompletenessPct,
    availableFeatureCount: availableFactors.length,
    totalFeatureCount: factors.length,
    uncertaintyLabel,
    mainContributingFactors,
    factors,
    plainExplanation,
    suggestedPreparednessActions,
    predictedRiskGeoJson: buildPredictedRiskZoneGeoJson(region, riskCategory, horizonHours),
    validationMetrics,
    sourcesUsed,
    createdAt: new Date().toISOString(),
  };
}
