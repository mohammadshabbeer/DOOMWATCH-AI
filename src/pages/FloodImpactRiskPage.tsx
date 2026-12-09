import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodRiskLevel,
} from '../types/flood';
import { floodApi } from '../services/floodApi';
import { assessFloodRisk } from '../utils/floodRiskEngine';

interface FloodImpactRiskPageProps {
  activeRecord: FloodAnalysisRecord | null;
  selectedRegion: FloodRegionPreset;
  prediction: FloodPredictionRecord;
  activeImpact: FloodImpactAssessment | null;
  onUpdateImpact: (impact: FloodImpactAssessment, recordId?: string) => void;
}

const RISK_STYLE: Record<FloodRiskLevel, string> = {
  LOW: 'text-[#10b981] bg-[#10b981]/12 border-[#10b981]/35',
  MODERATE: 'text-[#f59e0b] bg-[#f59e0b]/12 border-[#f59e0b]/35',
  HIGH: 'text-[#f97316] bg-[#f97316]/12 border-[#f97316]/35',
  'VERY HIGH': 'text-[#ef4444] bg-[#ef4444]/12 border-[#ef4444]/35',
};

export const FloodImpactRiskPage: React.FC<FloodImpactRiskPageProps> = ({
  activeRecord,
  selectedRegion,
  prediction,
  activeImpact,
  onUpdateImpact,
}) => {
  const [queryingOsm, setQueryingOsm] = useState(false);
  const [osmError, setOsmError] = useState<string | null>(null);
  const [queryScope, setQueryScope] = useState<'predicted' | 'observed'>(
    activeRecord ? 'observed' : 'predicted'
  );

  const impact = (queryScope === 'observed' ? activeRecord?.impact : null) || activeImpact;

  const handleRunLiveOsmOverlay = async (scope: 'predicted' | 'observed') => {
    setQueryingOsm(true);
    setOsmError(null);
    setQueryScope(scope);

    const useObserved = scope === 'observed' && activeRecord && activeRecord.location.bbox;
    const targetBbox = useObserved ? activeRecord!.location.bbox! : selectedRegion.bbox;
    const targetName = useObserved ? activeRecord!.location.name : selectedRegion.name;
    const targetGeoJson = useObserved
      ? activeRecord!.extentGeoJson || null
      : prediction.predictedRiskGeoJson || null;

    try {
      const res = await floodApi.fetchOsmImpact({
        bbox: targetBbox,
        regionName: targetName,
        extentGeoJson: targetGeoJson,
        affectedLandAreaKm2: useObserved ? activeRecord!.metrics.floodedAreaKm2 ?? null : null,
        exposureType: useObserved ? 'observed_flood_impact' : 'predicted_exposure',
      });
      onUpdateImpact(res, useObserved ? activeRecord!.id : undefined);
    } catch (err: any) {
      setOsmError(err?.message || 'Unable to query OpenStreetMap Overpass API right now.');
    } finally {
      setQueryingOsm(false);
    }
  };

  const risk = activeRecord
    ? assessFloodRisk({
        metrics: activeRecord.metrics,
        rainfall: activeRecord.rainfall,
        elevation: activeRecord.elevation,
        impact: activeRecord.impact,
        historicalFloodCount: selectedRegion.historicalFloodCount,
      })
    : null;

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* Strict 3-Tier Scientific Separation Banner */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="dw-panel p-4 border-l-2 border-l-[#f59e0b] space-y-1">
          <div className="font-mono text-[10px] uppercase text-[#fbbf24] font-semibold">
            1. Predicted Exposure (Pre-Flood)
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {prediction.riskCategory} Risk ({prediction.riskScore}/100 · {prediction.horizonHours}h)
          </div>
          <p className="text-[var(--text-muted)] leading-relaxed">
            Infrastructure located inside the modelled pre-flood risk zone for {selectedRegion.name}. Works without
            uploading satellite imagery.
          </p>
        </div>

        <div className="dw-panel p-4 border-l-2 border-l-[#22d3ee] space-y-1">
          <div className="font-mono text-[10px] uppercase text-[#22d3ee] font-semibold">
            2. Observed Flood Impact (Satellite)
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {activeRecord
              ? `${activeRecord.metrics.floodedAreaPct.toFixed(1)}% Inundated (${activeRecord.id})`
              : 'Awaiting Satellite Verification'}
          </div>
          <p className="text-[var(--text-muted)] leading-relaxed">
            Infrastructure directly intersecting satellite-detected floodwater polygons after orbital verification.
          </p>
        </div>

        <div className="dw-panel p-4 border-l-2 border-l-[#ef4444] space-y-1">
          <div className="font-mono text-[10px] uppercase text-[#fca5a5] font-semibold">
            3. Verified Structural Damage
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            Requires Ground Confirmation
          </div>
          <p className="text-[var(--text-muted)] leading-relaxed">
            DOOMWATCH AI never infers structural collapse, casualty counts, or confirmed damage from satellite water
            masks or weather forecasts alone.
          </p>
        </div>
      </section>

      {/* OpenStreetMap Geospatial Exposure Overlay */}
      <section className="dw-panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#22d3ee]" />
              <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                OpenStreetMap Infrastructure Exposure &amp; Impact Assessment
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Intersects live OpenStreetMap settlements, buildings, roads, bridges, hospitals, schools, and shelters
              against either the Predicted Flood Risk Zone or Observed Satellite Flood Extent.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleRunLiveOsmOverlay('predicted')}
              disabled={queryingOsm}
              className="dw-btn-primary px-3.5 py-2 text-xs"
            >
              {queryingOsm && queryScope === 'predicted' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Assess Predicted Exposure ({selectedRegion.code})</span>
            </button>

            {activeRecord && (
              <button
                onClick={() => handleRunLiveOsmOverlay('observed')}
                disabled={queryingOsm}
                className="dw-btn-secondary px-3.5 py-2 text-xs"
              >
                {queryingOsm && queryScope === 'observed' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#22d3ee]" />
                )}
                <span>Intersect Observed Satellite Flood</span>
              </button>
            )}
          </div>
        </div>

        {osmError && (
          <div className="p-3 rounded-md bg-[#ef4444]/10 border border-[#ef4444]/35 text-xs text-[#fca5a5] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
            <span>{osmError}</span>
          </div>
        )}

        {impact ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded border font-semibold ${
                    impact.exposureType === 'predicted_exposure'
                      ? 'border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24]'
                      : 'border-[#22d3ee]/40 bg-[#22d3ee]/12 text-[#22d3ee]'
                  }`}
                >
                  {impact.exposureType === 'predicted_exposure'
                    ? 'PREDICTED PRE-FLOOD EXPOSURE'
                    : 'OBSERVED SATELLITE FLOOD IMPACT'}
                </span>
                <span className="text-[var(--text-muted)]">Source: {impact.dataSource}</span>
              </div>
              <span className="text-[var(--text-muted)]">
                Retrieved: {impact.retrievedAt.replace('T', ' ').slice(0, 19)}Z
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
              {[
                {
                  label:
                    impact.exposureType === 'predicted_exposure' ? 'Exposed Buildings' : 'Flooded Buildings',
                  val: impact.counts.buildingsIntersecting,
                  sub: `of ${impact.counts.buildingsTotal} mapped`,
                },
                {
                  label:
                    impact.exposureType === 'predicted_exposure' ? 'Exposed Roads' : 'Flooded Roads',
                  val: impact.counts.roadsIntersecting,
                  sub: `of ${impact.counts.roadsTotal} segments`,
                },
                {
                  label: 'Bridges to Inspect',
                  val: impact.counts.bridgesIntersecting,
                  sub: 'Crossings in zone',
                },
                {
                  label: 'Exposed Settlements',
                  val: impact.counts.settlementsIntersecting,
                  sub: 'Villages / towns',
                },
                {
                  label: 'Hospitals in Zone',
                  val: impact.counts.hospitalsIntersecting,
                  sub: `${impact.counts.hospitalsTotal} total in AOI`,
                },
                {
                  label: 'Schools in Zone',
                  val: impact.counts.schoolsIntersecting,
                  sub: 'Mapped schools',
                },
                {
                  label: 'Shelters Outside',
                  val: impact.counts.sheltersAvailable,
                  sub: 'Candidate staging',
                },
              ].map((c) => (
                <div key={c.label} className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">{c.label}</div>
                  <div className="font-mono text-xl font-bold tabular-nums text-[var(--text-primary)] mt-1">
                    {c.val}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">{c.sub}</div>
                </div>
              ))}
            </div>

            {/* Settlements & Roads Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {impact.exposureType === 'predicted_exposure'
                    ? `Potentially Exposed Settlements in Risk Zone (${impact.affectedSettlements.length})`
                    : `Settlements Intersecting Observed Flood Extent (${impact.affectedSettlements.length})`}
                </div>
                {impact.affectedSettlements.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No mapped village/town place nodes intersected the polygon in this OpenStreetMap query. Verify
                    rural hamlets locally where OSM coverage may be incomplete.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                    {impact.affectedSettlements.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)]"
                      >
                        <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                          <MapPin className="w-3 h-3 text-[#ef4444]" />
                          {s.name}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {s.lat.toFixed(3)}, {s.lon.toFixed(3)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Roads &amp; Bridges Requiring Verification ({impact.affectedRoads.length})
                </div>
                {impact.affectedRoads.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No mapped road or bridge segments intersected the active polygon in this query window.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                    {impact.affectedRoads.slice(0, 18).map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)]"
                      >
                        <span className="text-[var(--text-primary)] truncate max-w-[65%]">{r.name}</span>
                        <span className="font-mono text-[10px] uppercase text-[#f59e0b]">{r.type}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Population Honesty & Estimate vs Confirmed Disclaimer */}
            <div className="p-3 rounded-md bg-[#10b981]/8 border border-[#10b981]/30 text-xs text-[var(--text-secondary)] space-y-1">
              <div>
                <strong className="text-[var(--text-primary)]">Exposed Population Notice:</strong>{' '}
                {impact.exposedPopulationNote}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">{impact.disclaimer}</div>
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-md border border-dashed border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
            Click <strong>Assess Predicted Exposure</strong> to query live OpenStreetMap settlements, roads, bridges,
            hospitals, and shelters inside {selectedRegion.name}&apos;s predicted risk zone — no satellite upload
            required.
          </div>
        )}
      </section>

      {/* Transparent 4-Layer Separated Risk Breakdown (Prediction OR Satellite Verification) */}
      <section className="dw-panel p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#10b981]" />
              <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                {risk
                  ? 'Satellite Verification Risk Assessment (4-Layer Separation)'
                  : 'Pre-Flood Predictive Risk Factor Audit (11 Environmental Inputs)'}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Strictly separates modelled pre-flood risk from satellite-observed flooding and ground-confirmed damage
            </p>
          </div>

          {risk ? (
            <span
              className={`px-3 py-1.5 rounded-md border font-mono text-xs font-bold ${
                RISK_STYLE[risk.modelledPotentialRisk.level]
              }`}
            >
              SATELLITE RISK: {risk.modelledPotentialRisk.level} ({risk.modelledPotentialRisk.score}/100)
            </span>
          ) : (
            <span className="px-3 py-1.5 rounded-md border border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24] font-mono text-xs font-bold">
              PREDICTED RISK: {prediction.riskCategory} ({prediction.riskScore}/100)
            </span>
          )}
        </div>

        {risk ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#22d3ee] font-semibold">
                  1. Observed Flood Extent (Satellite Evidence)
                </div>
                <p className="text-[var(--text-primary)] leading-relaxed">
                  {risk.observedFloodExtentSummary}
                </p>
              </div>
              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#10b981] font-semibold">
                  2. Current Flood Exposure (OpenStreetMap Overlay)
                </div>
                <p className="text-[var(--text-primary)] leading-relaxed">{risk.currentExposureSummary}</p>
              </div>
              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#f59e0b] font-semibold">
                  3. Modelled Potential Flood Risk (Documented Screening Score)
                </div>
                <p className="text-[var(--text-primary)] leading-relaxed">
                  {risk.modelledPotentialRisk.explanation}
                </p>
              </div>
              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[#ef4444]/30 space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#fca5a5] font-semibold">
                  4. Pre-Flood Forecast Screening ({prediction.horizonHours}h)
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {prediction.plainExplanation}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-medium">Risk Factor</th>
                    <th className="py-2 px-3 font-medium">Measured Input</th>
                    <th className="py-2 px-3 font-medium text-right">Sub-Score</th>
                    <th className="py-2 px-3 font-medium text-right">Weight</th>
                    <th className="py-2 pl-3 font-medium text-right">Weighted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {risk.modelledPotentialRisk.factors.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[var(--text-primary)]">{f.label}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{f.rationale}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">
                        {f.observedValue}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{f.score}/100</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {Math.round(f.weight * 100)}%
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-[#22d3ee]">
                        +{f.weightedScore.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-start gap-2 p-3 rounded-md bg-[#f59e0b]/8 border border-[#f59e0b]/25 text-xs text-[var(--text-secondary)]">
              <AlertCircle className="w-4 h-4 text-[#f59e0b] shrink-0 mt-0.5" />
              <span>{risk.disclaimer}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-medium">Predictive Feature</th>
                    <th className="py-2 px-3 font-medium">Observed / Forecast Value</th>
                    <th className="py-2 px-3 font-medium">Data Source</th>
                    <th className="py-2 pl-3 font-medium text-right">Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {prediction.factors.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{f.label}</td>
                      <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">{f.observedValue}</td>
                      <td className="py-2 px-3 text-[var(--text-muted)] uppercase text-[10px] font-mono">
                        {f.dataType || 'input'}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono font-semibold text-[#22d3ee]">
                        +{f.weightedScore.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-start gap-2 p-3 rounded-md bg-[#10b981]/8 border border-[#10b981]/25 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="w-4 h-4 text-[#10b981] shrink-0 mt-0.5" />
              <span>{prediction.validationMetrics.calibrationWarning}</span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
