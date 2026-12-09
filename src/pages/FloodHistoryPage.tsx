import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FlaskConical,
  Globe,
  History,
  Loader2,
  MapPin,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DataMode,
  FloodAnalysisRecord,
  FloodPredictionRecord,
  FloodSeverityLevel,
  PredictionModelType,
} from '../types/flood';
import { DEMO_FLOOD_HISTORY_SERIES } from '../data/floodRegions';
import {
  evaluatePredictionModelLOOCV,
  getHistoricalBacktestRows,
} from '../utils/floodPredictionEngine';
import { generateFloodSituationPdf } from '../utils/pdfReportGenerator';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';

interface FloodHistoryPageProps {
  analyses: FloodAnalysisRecord[];
  predictions: FloodPredictionRecord[];
  modelType: PredictionModelType;
  onModelTypeChange: (m: PredictionModelType) => void;
  dataMode: DataMode;
  onOpenAnalysis: (id: string) => void;
  onViewOnMap: (id: string) => void;
  onDeleteAnalysis: (id: string) => void;
}

const SEV_BADGE: Record<FloodSeverityLevel, string> = {
  LOW: 'text-[#10b981] bg-[#10b981]/12 border-[#10b981]/30',
  MODERATE: 'text-[#f59e0b] bg-[#f59e0b]/12 border-[#f59e0b]/35',
  HIGH: 'text-[#f97316] bg-[#f97316]/12 border-[#f97316]/35',
  CRITICAL: 'text-[#ef4444] bg-[#ef4444]/12 border-[#ef4444]/35',
};

export const FloodHistoryPage: React.FC<FloodHistoryPageProps> = ({
  analyses,
  predictions,
  modelType,
  onModelTypeChange,
  dataMode,
  onOpenAnalysis,
  onViewOnMap,
  onDeleteAnalysis,
}) => {
  const { user } = useAuth();
  const demoSeries = DEMO_FLOOD_HISTORY_SERIES[0];
  const [selectedObsIdx, setSelectedObsIdx] = useState(demoSeries.observations.length - 2);
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | DataMode>('all');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | FloodSeverityLevel>('ALL');
  const [deleteTarget, setDeleteTarget] = useState<FloodAnalysisRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const backtestRows = useMemo(() => getHistoricalBacktestRows(modelType), [modelType]);
  const validationSummary = useMemo(() => evaluatePredictionModelLOOCV(modelType), [modelType]);

  const liveDatedSeries = useMemo(() => {
    return analyses
      .filter((a) => a.mode === 'live')
      .slice()
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map((a) => ({
        label: a.afterDate || a.createdAt.slice(0, 10),
        floodedAreaKm2: a.metrics.floodedAreaKm2 ?? 0,
        floodedPct: a.metrics.floodedAreaPct,
        region: a.location.name,
      }));
  }, [analyses]);

  const useLiveTrend = dataMode === 'live' && liveDatedSeries.length >= 2;

  const filteredArchive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analyses.filter((a) => {
      if (modeFilter !== 'all' && a.mode !== modeFilter) return false;
      if (severityFilter !== 'ALL' && a.risk.severityLevel !== severityFilter) return false;
      if (q) {
        const hay = `${a.id} ${a.title} ${a.location.name} ${a.sensorSource}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analyses, searchQuery, modeFilter, severityFilter]);

  const activeObs = demoSeries.observations[selectedObsIdx] || demoSeries.observations[0];

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await floodApi.deleteAnalysis(deleteTarget.id);
      onDeleteAnalysis(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err: any) {
      setDeleteError(err?.message || 'Sign in as the owner of this record to delete it.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadPdf = (record: FloodAnalysisRecord) => {
    generateFloodSituationPdf(record);
    floodApi.logGeneratedReport(record.id, record.location.name);
  };

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* SECTION A: Historical Model Backtest Evaluation (16-Event Multi-Basin Reference Set) */}
      <section className="dw-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#10b981]" />
              <h2 className="font-display font-semibold text-sm sm:text-base text-[var(--text-primary)]">
                Historical Flood Model Backtest &amp; Leave-One-Out Evaluation (n = {backtestRows.length})
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#22d3ee]/35 bg-[#22d3ee]/10 text-[#22d3ee]">
                LOOCV VALIDATION
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Compares predicted pre-flood risk scores against documented historical flood vs non-flood events across
              Brahmaputra, Meghna, Periyar, Kosi, Turia, and Indus basins.
            </p>
          </div>

          <select
            value={modelType}
            onChange={(e) => onModelTypeChange(e.target.value as PredictionModelType)}
            className="px-3 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)] shrink-0"
          >
            <option value="preliminary_rule_baseline">Model: Preliminary Rule Baseline</option>
            <option value="logistic_regression_benchmark">Model: L2 Logistic Regression</option>
            <option value="random_forest_ensemble">Model: Bagged Decision-Tree Ensemble</option>
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">LOOCV Accuracy</div>
            <div className="font-mono text-lg font-bold text-[#10b981] mt-0.5">
              {validationSummary.accuracyPct.toFixed(1)}%
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Precision</div>
            <div className="font-mono text-lg font-bold text-[#22d3ee] mt-0.5">
              {validationSummary.precisionPct.toFixed(1)}%
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Recall (Flood Detection)</div>
            <div className="font-mono text-lg font-bold text-[#22d3ee] mt-0.5">
              {validationSummary.recallPct.toFixed(1)}%
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">F1 Score</div>
            <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
              {validationSummary.f1Score.toFixed(2)}
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Brier Calibration</div>
            <div className="font-mono text-lg font-bold text-[#f59e0b] mt-0.5">
              {validationSummary.brierScore.toFixed(3)}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[300px] overflow-y-auto border border-[var(--border)] rounded-md">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)] sticky top-0">
              <tr>
                <th className="px-3 py-2 font-semibold">Historical Event</th>
                <th className="px-3 py-2 font-semibold">24h Rain</th>
                <th className="px-3 py-2 font-semibold">River Ratio</th>
                <th className="px-3 py-2 font-semibold">Actual Outcome</th>
                <th className="px-3 py-2 font-semibold">Model Score</th>
                <th className="px-3 py-2 font-semibold">Predicted Tier</th>
                <th className="px-3 py-2 font-semibold text-right">Backtest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {backtestRows.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--surface-secondary)]">
                  <td className="px-3 py-2">
                    <div className="font-medium text-[var(--text-primary)]">{row.eventLabel}</div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)]">
                      {row.basin} · {row.date}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                    {row.forecastRain24hMm} mm
                  </td>
                  <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                    {row.riverDischargeRatio.toFixed(2)}×
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                        row.floodOccurred === 1
                          ? 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fca5a5]'
                          : 'border-[#10b981]/35 bg-[#10b981]/10 text-[#10b981]'
                      }`}
                    >
                      {row.floodOccurred === 1 ? 'FLOOD EVENT' : 'NO FLOOD'}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-[#22d3ee]">{row.predictedProbPct.toFixed(1)}%</td>
                  <td className="px-3 py-2 font-mono text-[var(--text-primary)]">{row.predictedCategory}</td>
                  <td className="px-3 py-2 text-right">
                    {row.matchedOutcome ? (
                      <span className="inline-flex items-center gap-1 text-[#10b981] font-mono text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Match
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#f59e0b] font-mono text-[11px]">
                        <XCircle className="w-3.5 h-3.5" /> Miss
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">{validationSummary.calibrationWarning}</p>
      </section>

      {/* SECTION B: Multi-Date Historical Flood Monitoring */}
      <div className="dw-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <History className="w-4 h-4 text-[#22d3ee]" />
              <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Multi-Date Historical Flood Extent Progression
              </h2>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  useLiveTrend
                    ? 'border-[#10b981]/35 bg-[#10b981]/12 text-[#10b981]'
                    : 'border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24]'
                }`}
              >
                {useLiveTrend ? 'LIVE STORED SERIES' : 'DEMONSTRATION ARCHIVE SERIES'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {useLiveTrend
                ? 'Plotting multi-date flood extent from your persisted Live Data analyses.'
                : `${demoSeries.title} — save 2+ Live Data flood analyses to plot a live multi-date progression.`}
            </p>
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)] flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-[#10b981]" />
            {demoSeries.riverBasin}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Flood Extent Trend Chart */}
          <div className="lg:col-span-2 space-y-3">
            <div className="h-[240px] w-full bg-[var(--background)] rounded-lg border border-[var(--border)] p-3">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={
                    useLiveTrend
                      ? liveDatedSeries.map((d) => ({
                          label: d.label,
                          floodedAreaKm2: d.floodedAreaKm2,
                          floodedPct: d.floodedPct,
                        }))
                      : demoSeries.observations.map((o) => ({
                          label: o.label,
                          floodedAreaKm2: o.floodedAreaKm2,
                          floodedPct: o.floodedPct,
                        }))
                  }
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                  <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0e1614',
                      border: '1px solid #1e332b',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f4f7f6',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="floodedPct"
                    name="Flooded Area (%)"
                    stroke="#22d3ee"
                    fill="rgba(34,211,238,0.2)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Repeatedly Affected Zones */}
            <div className="p-3 rounded-md bg-[var(--background)] border border-[var(--border)] flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[var(--text-muted)] font-semibold">Repeatedly Flooded Zones:</span>
              {demoSeries.repeatedlyAffectedZones.map((zone) => (
                <span
                  key={zone}
                  className="px-2 py-0.5 rounded bg-[#0d3b2e] border border-[#10b981]/35 text-[#a7f3d0] text-[11px]"
                >
                  {zone}
                </span>
              ))}
            </div>
          </div>

          {/* Interactive Timeline Scrubber */}
          <div className="bg-[var(--background)] rounded-lg border border-[var(--border)] p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">{activeObs.label}</span>
                <span className="font-mono text-[11px] text-[#22d3ee]">{activeObs.date}</span>
              </div>
              <div className="relative rounded-md overflow-hidden border border-[var(--border)] aspect-video bg-black">
                <img
                  src={activeObs.imageUrl}
                  alt={activeObs.label}
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded bg-black/75 text-[11px] font-mono text-white flex justify-between">
                  <span>{activeObs.floodedAreaKm2.toFixed(1)} km²</span>
                  <span>{activeObs.floodedPct.toFixed(1)}% flooded</span>
                  <span>{activeObs.rainfall24hMm.toFixed(1)} mm/24h</span>
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{activeObs.notes}</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
                <span>Timeline Scrubber</span>
                <span>{activeObs.sensor}</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {demoSeries.observations.map((obs, i) => (
                  <button
                    key={obs.id}
                    onClick={() => setSelectedObsIdx(i)}
                    className={`py-1.5 px-1 rounded text-[10px] font-mono cursor-pointer border transition-colors ${
                      i === selectedObsIdx
                        ? 'bg-[#10b981] text-[#031710] border-[#10b981] font-bold'
                        : 'bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:text-white'
                    }`}
                  >
                    {obs.date.slice(0, 7)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION C: Saved Pre-Flood Prediction Runs (PostgreSQL Ledger) */}
      {predictions.length > 0 && (
        <section className="dw-panel overflow-hidden">
          <div className="p-4 border-b border-[var(--border)]">
            <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
              Saved Predictive Risk Assessments ({predictions.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Pre-flood prediction snapshots persisted in your Cloud SQL database for audit and post-event comparison.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2 font-semibold">Prediction / Region</th>
                  <th className="px-4 py-2 font-semibold">Horizon</th>
                  <th className="px-4 py-2 font-semibold">Model</th>
                  <th className="px-4 py-2 font-semibold">Risk Category</th>
                  <th className="px-4 py-2 font-semibold">Completeness</th>
                  <th className="px-4 py-2 font-semibold text-right">Saved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {predictions.slice(0, 12).map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--surface-secondary)]">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[var(--text-primary)]">{p.regionName}</div>
                      <div className="font-mono text-[10px] text-[var(--text-muted)]">{p.id}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#22d3ee]">{p.horizonHours}h</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{p.modelLabel}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#fbbf24]">
                      {p.riskCategory} ({p.riskScore}/100)
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--text-muted)]">{p.dataCompletenessPct}%</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)] text-right">
                      {p.createdAt.slice(0, 16).replace('T', ' ')}Z
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION D: Persistent Satellite Flood Detection Archive */}
      <div className="dw-panel overflow-hidden">
        <div className="p-4 border-b border-[var(--border)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
              Stored Satellite Flood Verification Archive ({filteredArchive.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Persistent satellite flood extent verifications saved across sessions. Search, open, export PDF reports,
              or remove records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, region, sensor..."
                className="pl-8 pr-3 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)] w-56"
              />
            </div>

            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            >
              <option value="all">All Modes</option>
              <option value="live">Live Data</option>
              <option value="demo">Demo Study</option>
            </select>

            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MODERATE">MODERATE</option>
              <option value="LOW">LOW</option>
            </select>
          </div>
        </div>

        {filteredArchive.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            No stored satellite flood verifications match your current filters. Run and save a satellite verification
            to populate this archive.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Analysis / Region</th>
                  <th className="px-4 py-2.5 font-semibold">Mode</th>
                  <th className="px-4 py-2.5 font-semibold">Dates</th>
                  <th className="px-4 py-2.5 font-semibold">Flood Extent</th>
                  <th className="px-4 py-2.5 font-semibold">Risk / Severity</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredArchive.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[var(--surface-secondary)]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--text-primary)]">{rec.title}</div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {rec.id} · {rec.location.name}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          rec.mode === 'live'
                            ? 'border-[#10b981]/35 bg-[#10b981]/10 text-[#10b981]'
                            : 'border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#fbbf24]'
                        }`}
                      >
                        {rec.mode.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-[var(--text-muted)]" />
                        <span>
                          {rec.beforeDate || '—'} → {rec.afterDate || rec.createdAt.slice(0, 10)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      <div className="text-[#22d3ee] font-semibold">
                        {rec.metrics.floodedAreaKm2 !== null
                          ? `${rec.metrics.floodedAreaKm2.toFixed(2)} km²`
                          : 'Unreferenced'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {rec.metrics.floodedAreaPct.toFixed(1)}% of scene
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                          SEV_BADGE[rec.risk.severityLevel]
                        }`}
                      >
                        {rec.risk.severityLevel} ({rec.risk.modelledPotentialRisk.score}/100)
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => onOpenAnalysis(rec.id)}
                          className="dw-btn-secondary px-2 py-1 text-[11px]"
                          title="Open Satellite Verification"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open</span>
                        </button>
                        <button
                          onClick={() => onViewOnMap(rec.id)}
                          className="dw-btn-secondary px-2 py-1 text-[11px]"
                          title="Inspect on GIS Map"
                        >
                          <Globe className="w-3 h-3 text-[#22d3ee]" />
                        </button>
                        <button
                          onClick={() => handleDownloadPdf(rec)}
                          className="dw-btn-secondary px-2 py-1 text-[11px]"
                          title="Download Flood Situation PDF"
                        >
                          <Download className="w-3 h-3 text-[#10b981]" />
                        </button>
                        {user && (
                          <button
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(rec);
                            }}
                            className="dw-btn-secondary px-2 py-1 text-[11px] hover:border-[#ef4444]/50"
                            title="Delete Record"
                          >
                            <Trash2 className="w-3 h-3 text-[#ef4444]" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="dw-panel max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <AlertTriangle className="w-4 h-4 text-[#ef4444]" />
                <span>Delete Flood Analysis Record?</span>
              </div>
              <button
                onClick={() => setDeleteTarget(null)}
                className="text-[var(--text-muted)] hover:text-white cursor-pointer"
                aria-label="Close confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              This will permanently remove <strong className="text-[var(--text-primary)]">{deleteTarget.title}</strong>{' '}
              (<span className="font-mono">{deleteTarget.id}</span>) and its associated analytical alert from the
              archive.
            </p>
            {deleteError && (
              <div className="p-2.5 rounded bg-[#ef4444]/10 border border-[#ef4444]/40 text-xs text-[#fca5a5]">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="dw-btn-secondary px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-3 py-1.5 rounded-md bg-[#ef4444] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-[#dc2626]"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
