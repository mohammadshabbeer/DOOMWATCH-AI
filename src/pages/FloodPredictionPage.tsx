import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Download,
  Globe,
  Info,
  Loader2,
  Radar,
  RefreshCw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  DataMode,
  ElevationContext,
  FloodAlertRecord,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodRiskLevel,
  PredictionHorizonHours,
  PredictionModelType,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';

interface FloodPredictionPageProps {
  dataMode: DataMode;
  selectedRegion: FloodRegionPreset;
  horizonHours: PredictionHorizonHours;
  onHorizonChange: (h: PredictionHorizonHours) => void;
  modelType: PredictionModelType;
  onModelTypeChange: (m: PredictionModelType) => void;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  syncing: boolean;
  onRefreshTelemetry: () => void;
  onPredictionSaved: (p: FloodPredictionRecord) => void;
  onAlertCreated: (a: FloodAlertRecord) => void;
  onOpenMap: () => void;
  onOpenImpact: () => void;
  onDownloadPdf: () => void;
}

const RISK_STYLE: Record<FloodRiskLevel, { text: string; bg: string; border: string }> = {
  LOW: { text: 'text-[#10b981]', bg: 'bg-[#10b981]/12', border: 'border-[#10b981]/35' },
  MODERATE: { text: 'text-[#facc15]', bg: 'bg-[#facc15]/12', border: 'border-[#facc15]/35' },
  HIGH: { text: 'text-[#f97316]', bg: 'bg-[#f97316]/12', border: 'border-[#f97316]/35' },
  'VERY HIGH': { text: 'text-[#ef4444]', bg: 'bg-[#ef4444]/12', border: 'border-[#ef4444]/40' },
};

const MODEL_OPTIONS: Array<{ id: PredictionModelType; label: string; desc: string }> = [
  {
    id: 'preliminary_rule_baseline',
    label: 'Preliminary Rule Baseline',
    desc: 'Transparent weighted hydrological baseline (no uncalibrated probability claimed)',
  },
  {
    id: 'logistic_regression_benchmark',
    label: 'Logistic Regression',
    desc: 'L2-regularized linear classifier fitted on 16-event multi-basin reference set',
  },
  {
    id: 'random_forest_ensemble',
    label: 'Decision-Tree Ensemble',
    desc: '12-tree bagged non-linear classifier (Random Forest baseline) with LOOCV metrics',
  },
];

export const FloodPredictionPage: React.FC<FloodPredictionPageProps> = ({
  dataMode,
  selectedRegion,
  horizonHours,
  onHorizonChange,
  modelType,
  onModelTypeChange,
  prediction,
  weather,
  syncing,
  onRefreshTelemetry,
  onPredictionSaved,
  onAlertCreated,
  onOpenMap,
  onOpenImpact,
  onDownloadPdf,
}) => {
  const { user, signInWithGoogle } = useAuth();
  const [saving, setSaving] = useState(false);
  const [alerting, setAlerting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const supportedHorizons = weather?.supportedHorizons || [24, 48, 72];
  const rStyle = RISK_STYLE[prediction.riskCategory];

  const handleSavePrediction = async () => {
    setFeedback(null);
    if (!user) {
      onPredictionSaved(prediction);
      setFeedback({
        type: 'ok',
        msg: `Prediction ${prediction.id} saved to this browser session. Optional Admin Sign In publishes permanently to the server archive.`,
      });
      return;
    }
    setSaving(true);
    try {
      const saved = await floodApi.savePrediction(prediction);
      onPredictionSaved(saved);
      setFeedback({ type: 'ok', msg: `Prediction ${saved.id} published to persistent server archive.` });
    } catch (err: any) {
      setFeedback({ type: 'err', msg: err?.message || 'Unable to save prediction.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAlert = async () => {
    setFeedback(null);
    const severity: FloodAlertRecord['severity'] =
      prediction.riskCategory === 'VERY HIGH'
        ? 'CRITICAL'
        : prediction.riskCategory === 'HIGH'
        ? 'HIGH'
        : prediction.riskCategory === 'MODERATE'
        ? 'MODERATE'
        : 'LOW';

    const payload = {
      predictionId: prediction.id,
      triggerType: 'predictive_early_warning' as const,
      forecastHorizon: `Next ${prediction.horizonHours} hours`,
      mode: prediction.mode,
      regionName: prediction.regionName,
      observationDate: prediction.createdAt.slice(0, 10),
      floodExtentKm2: null,
      changePercentage: prediction.riskScore,
      severity,
      evidenceSource: `${prediction.modelLabel} (${prediction.dataCompletenessPct}% input completeness)`,
      evidenceSummary: prediction.plainExplanation,
      responsePriority:
        prediction.suggestedPreparednessActions[0] ||
        'Verify upstream river gauge and local weather advisories.',
      recommendedPriorities: [
        ...prediction.suggestedPreparednessActions.slice(0, 3),
        'Analytical early-warning notification — authorized human review required before public warning.',
      ],
    };

    if (!user) {
      const localAlert = {
        id: `EW-LOCAL-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        analysisId: null,
        ...payload,
        status: 'new' as const,
        createdAt: new Date().toISOString(),
        humanApprovalRequired: true as const,
      };
      onAlertCreated(localAlert);
      setFeedback({
        type: 'ok',
        msg: `Analytical early warning alert ${localAlert.id} added to this session. Optional Admin Sign In publishes official alerts to the database.`,
      });
      return;
    }

    setAlerting(true);
    try {
      const created = await floodApi.createPredictiveAlert(payload);
      onAlertCreated(created);
      setFeedback({
        type: 'ok',
        msg: `Analytical early warning alert ${created.id} published (status: New — human review required).`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', msg: err?.message || 'Unable to create analytical alert.' });
    } finally {
      setAlerting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Control Strip: Region + Horizon + Model Selection */}
      <div className="dw-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
              <span className="font-mono text-[var(--text-primary)] font-semibold">
                {selectedRegion.name}
              </span>
              <span>·</span>
              <span>{selectedRegion.riverBasin}</span>
              <span>·</span>
              <span className="font-mono tabular-nums">
                {selectedRegion.lat.toFixed(4)}°, {selectedRegion.lon.toFixed(4)}°
              </span>
              <span>·</span>
              <span className={dataMode === 'live' ? 'text-[#10b981]' : 'text-[#fbbf24]'}>
                {dataMode === 'live' ? 'Live Environmental Feeds' : 'Demonstration Case Study'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Pre-flood prediction operates directly on live weather forecasts, river discharge/gauges, Copernicus DEM
              terrain, soil moisture, and historical basin records — satellite image uploads are not required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={onRefreshTelemetry}
              disabled={syncing}
              className="dw-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Refresh Feeds</span>
            </button>
            <button
              onClick={onDownloadPdf}
              className="dw-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#22d3ee]" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* Horizon & Model Selectors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[var(--border)]">
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
              Prediction Forecast Horizon (supported by Open-Meteo 72h precipitation)
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([24, 48, 72] as PredictionHorizonHours[]).map((h) => {
                const enabled = supportedHorizons.includes(h);
                const active = horizonHours === h;
                return (
                  <button
                    key={h}
                    disabled={!enabled}
                    onClick={() => onHorizonChange(h)}
                    className={`py-2 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                      active
                        ? 'bg-[#0d3b2e] border-[#10b981]/50 text-white'
                        : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    Next {h} Hours
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
              Explainable Modelling Approach
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {MODEL_OPTIONS.map((m) => {
                const active = modelType === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => onModelTypeChange(m.id)}
                    className={`py-2 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer text-left ${
                      active
                        ? 'bg-[#0d3b2e] border-[#10b981]/50 text-white'
                        : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    <div className="truncate">{m.label}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'border-[#10b981]/40 bg-[#10b981]/10 text-[#a7f3d0]'
              : 'border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#fde68a]'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </span>
          {!user && feedback.type === 'err' && (
            <button onClick={signInWithGoogle} className="dw-btn-secondary px-2.5 py-1 text-xs shrink-0">
              Admin Sign In
            </button>
          )}
        </div>
      )}

      {/* Primary Prediction Result & Plain-Language Explanation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 dw-panel p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-[var(--text-muted)]">
                Predicted Flood Risk · Next {prediction.horizonHours} Hours · {prediction.modelLabel}
              </div>
              <div className="flex items-baseline gap-3">
                <span className={`font-display text-3xl font-bold tracking-tight ${rStyle.text}`}>
                  {prediction.riskCategory}
                </span>
                <span className="font-mono text-lg text-[var(--text-primary)] tabular-nums">
                  {prediction.riskScore} / 100
                </span>
              </div>
              <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                {prediction.calibratedProbability !== null
                  ? `Benchmark Reference Probability: ${(prediction.calibratedProbability * 100).toFixed(1)}% (compact n=16 calibration)`
                  : 'Preliminary Rule Baseline — calibrated flood probability is intentionally not claimed'}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs shrink-0">
              <div className="px-3 py-2 rounded-md bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Data Completeness</div>
                <div className="font-mono text-base font-semibold text-[#22d3ee] tabular-nums mt-0.5">
                  {prediction.dataCompletenessPct}%
                </div>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {prediction.availableFeatureCount}/{prediction.totalFeatureCount} inputs live
                </div>
              </div>
              <div className="px-3 py-2 rounded-md bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Uncertainty</div>
                <div className="font-mono text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {prediction.uncertaintyLabel}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Based on coverage</div>
              </div>
            </div>
          </div>

          {/* Plain-Language Human Explanation */}
          <div className={`p-3.5 rounded-md border ${rStyle.border} ${rStyle.bg} text-xs leading-relaxed text-[var(--text-primary)]`}>
            <div className="font-semibold mb-1">Plain-Language Assessment</div>
            <p>{prediction.plainExplanation}</p>
          </div>

          {/* Main Contributing Factors & Preparedness */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Main Contributing Factors
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                {prediction.mainContributingFactors.map((f, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#22d3ee] font-mono">•</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Suggested Preparedness Actions
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                {prediction.suggestedPreparednessActions.map((act, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#10b981] font-mono">{i + 1}.</span>
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Workflow Action Buttons */}
          <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
            <button
              onClick={handleSavePrediction}
              disabled={saving}
              className="dw-btn-primary px-3.5 py-2 text-xs whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Prediction</span>
            </button>
            <button
              onClick={handleCreateAlert}
              disabled={alerting}
              className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
            >
              {alerting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5 text-[#f59e0b]" />}
              <span>Trigger Analytical Alert</span>
            </button>
            <button onClick={onOpenMap} className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap">
              <Globe className="w-3.5 h-3.5 text-[#22d3ee]" />
              <span>View Risk Zone on Map</span>
            </button>
            <button onClick={onOpenImpact} className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap">
              <Building2 className="w-3.5 h-3.5 text-[#10b981]" />
              <span>Assess Predicted Exposure</span>
            </button>
          </div>
        </div>

        {/* Right: Model Training & Validation Transparency Card */}
        <div className="dw-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Radar className="w-4 h-4 text-[#22d3ee]" />
              <span>Model Validation &amp; Methodology</span>
            </div>

            <div className="text-xs text-[var(--text-secondary)] space-y-1">
              <div>
                <span className="text-[var(--text-muted)]">Active Model: </span>
                <span className="text-[var(--text-primary)] font-medium">{prediction.validationMetrics.modelLabel}</span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Validation: </span>
                <span>{prediction.validationMetrics.validationMethod}</span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Reference Set: </span>
                <span>{prediction.validationMetrics.datasetDescription}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs pt-1">
              <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">LOOCV Accuracy</div>
                <div className="font-mono text-base font-semibold text-[#10b981] tabular-nums">
                  {prediction.validationMetrics.accuracyPct.toFixed(1)}%
                </div>
              </div>
              <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">F1 Score</div>
                <div className="font-mono text-base font-semibold text-[#22d3ee] tabular-nums">
                  {prediction.validationMetrics.f1Score.toFixed(3)}
                </div>
              </div>
              <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Precision / Recall</div>
                <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                  {prediction.validationMetrics.precisionPct}% / {prediction.validationMetrics.recallPct}%
                </div>
              </div>
              <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Brier Score</div>
                <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                  {prediction.validationMetrics.brierScore.toFixed(3)}
                </div>
              </div>
            </div>

            <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums flex justify-between px-1">
              <span>TP: {prediction.validationMetrics.confusionMatrix.tp}</span>
              <span>FP: {prediction.validationMetrics.confusionMatrix.fp}</span>
              <span>TN: {prediction.validationMetrics.confusionMatrix.tn}</span>
              <span>FN: {prediction.validationMetrics.confusionMatrix.fn}</span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-[#f59e0b]/10 border border-[#f59e0b]/30 text-[11px] text-[#fde68a] space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
              <span>Scientific Calibration Disclosure</span>
            </div>
            <p className="leading-relaxed text-[var(--text-secondary)]">
              {prediction.validationMetrics.calibrationWarning}
            </p>
          </div>
        </div>
      </div>

      {/* Complete 11-Feature Input Table */}
      <div className="dw-panel overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              11-Feature Environmental Input Matrix
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Weights automatically re-normalize across available inputs so missing sensors never silently mask elevated risk.
            </p>
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            Evaluated: {new Date(prediction.createdAt).toLocaleString()}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Input Feature</th>
                <th className="px-4 py-2.5 font-semibold">Basis</th>
                <th className="px-4 py-2.5 font-semibold">Current / Forecast Value</th>
                <th className="px-4 py-2.5 font-semibold text-right">Sub-Score</th>
                <th className="px-4 py-2.5 font-semibold text-right">Weight</th>
                <th className="px-4 py-2.5 font-semibold">Hydrological Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {prediction.factors.map((f) => (
                <tr key={f.id} className="hover:bg-[var(--surface-secondary)]">
                  <td className="px-4 py-2.5 font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {f.label}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] capitalize text-[var(--text-muted)]">
                    {f.dataType || 'observation'}
                  </td>
                  <td
                    className={`px-4 py-2.5 font-mono tabular-nums ${
                      f.available ? 'text-[var(--text-primary)]' : 'text-[#fca5a5]'
                    }`}
                  >
                    {f.observedValue}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-right tabular-nums text-[#22d3ee]">
                    {f.available ? `${f.score}/100` : '—'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-right tabular-nums text-[var(--text-muted)]">
                    {Math.round(f.weight * 100)}%
                  </td>
                  <td className="px-4 py-2.5 text-[var(--text-secondary)] max-w-md">{f.rationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--background)] text-[11px] text-[var(--text-muted)] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
          <span>
            Sources: {prediction.sourcesUsed.map((s) => `${s.name} (${s.status})`).join(' · ')}
          </span>
        </div>
      </div>
    </div>
  );
};
