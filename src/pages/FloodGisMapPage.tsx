import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  ShieldAlert,
  Waves,
  X,
} from 'lucide-react';
import {
  DataMode,
  ElevationContext,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodRiskLevel,
  RainfallReport,
  RiverMonitoringReport,
  SatelliteSceneObservation,
  WeatherForecastReport,
} from '../types/flood';
import {
  FloodInteractiveMap,
  FLOOD_RISK_COLORS,
  MapInspectedFeature,
  RiskFilterLevel,
} from '../components/FloodInteractiveMap';
import { generateFloodSituationPdf } from '../utils/pdfReportGenerator';

interface FloodGisMapPageProps {
  analyses: FloodAnalysisRecord[];
  dataMode: DataMode;
  regions: FloodRegionPreset[];
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (r: FloodRegionPreset) => void;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  scenes: SatelliteSceneObservation[];
  activeRainfall: RainfallReport | null;
  activeImpact: FloodImpactAssessment | null;
  focusedAnalysisId: string | null;
  onOpenAnalysis: (id: string) => void;
  onOpenPrediction: () => void;
}

const RISK_FILTER_OPTIONS: { id: RiskFilterLevel; label: string; color?: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'VERY HIGH', label: 'Very High', color: FLOOD_RISK_COLORS['VERY HIGH'] },
  { id: 'HIGH', label: 'High', color: FLOOD_RISK_COLORS.HIGH },
  { id: 'MODERATE', label: 'Moderate', color: FLOOD_RISK_COLORS.MODERATE },
  { id: 'LOW', label: 'Low', color: FLOOD_RISK_COLORS.LOW },
];

export const FloodGisMapPage: React.FC<FloodGisMapPageProps> = ({
  analyses,
  dataMode,
  regions,
  selectedRegion,
  onSelectRegion,
  prediction,
  weather,
  river,
  elevation,
  scenes,
  activeRainfall,
  activeImpact,
  focusedAnalysisId,
  onOpenAnalysis,
  onOpenPrediction,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(focusedAnalysisId);
  const [showInspector, setShowInspector] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [inspected, setInspected] = useState<MapInspectedFeature | null>(null);
  const [riskFilter, setRiskFilter] = useState<RiskFilterLevel>('ALL');

  useEffect(() => {
    if (focusedAnalysisId) {
      setSelectedId(focusedAnalysisId);
      setShowInspector(true);
    }
  }, [focusedAnalysisId]);

  const georeferenced = useMemo(
    () =>
      analyses.filter(
        (a) =>
          a.mode === dataMode &&
          a.location.isGeoreferenced &&
          a.location.lat !== null &&
          a.location.lon !== null
      ),
    [analyses, dataMode]
  );

  const selectedRecord = useMemo(
    () => analyses.find((a) => a.id === selectedId) || null,
    [analyses, selectedId]
  );

  const effectiveImpact = selectedRecord?.impact || activeImpact;

  const activeRiskLevel: FloodRiskLevel =
    inspected?.kind === 'predicted_risk' && inspected.zoneRiskLevel
      ? inspected.zoneRiskLevel
      : prediction.riskCategory;
  const activeRiskColor =
    prediction.dataCompletenessPct < 25 ? '#64748B' : FLOOD_RISK_COLORS[activeRiskLevel];

  return (
    <div className="relative w-full h-[calc(100vh-3.5rem)] flex overflow-hidden bg-[#090d0c]">
      {/* DOMINANT FULL-VIEWPORT 3D INTERACTIVE FLOOD INTELLIGENCE MAP */}
      <div className="flex-1 min-w-0 h-full relative">
        <FloodInteractiveMap
          selectedRegion={selectedRegion}
          regions={regions}
          onSelectRegion={(r) => {
            onSelectRegion(r);
            setSelectedId(null);
            setInspected(null);
          }}
          dataMode={dataMode}
          prediction={prediction}
          weather={weather}
          river={river}
          elevation={elevation}
          scenes={scenes}
          analyses={analyses}
          activeRainfall={activeRainfall}
          activeImpact={effectiveImpact}
          selectedAnalysisId={selectedId}
          onSelectAnalysisId={(id) => {
            setSelectedId(id);
            setShowInspector(true);
          }}
          onInspectFeature={(f) => {
            setInspected(f);
            setShowInspector(true);
          }}
          riskFilter={riskFilter}
          compactControls={false}
          showSearchOverlay={true}
        />

        {!showInspector && (
          <button
            onClick={() => setShowInspector(true)}
            className="absolute top-14 right-3 z-20 dw-glass px-2.5 py-1.5 text-xs text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <PanelRightOpen className="w-3.5 h-3.5 text-[#06B6D4]" />
            <span>Inspector</span>
          </button>
        )}
      </div>

      {/* RESPONSIVE OPERATIONAL GIS INSPECTOR (Desktop right panel / Mobile bottom sheet) */}
      {showInspector && (
        <aside className="fixed lg:static inset-x-0 bottom-0 h-[56vh] lg:h-full lg:w-[320px] rounded-t-xl lg:rounded-none border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface)] flex flex-col shrink-0 z-30 shadow-2xl lg:shadow-none">
          {/* Mobile bottom-sheet handle */}
          <div className="lg:hidden flex justify-center pt-2 pb-1">
            <div className="w-10 h-1 rounded-full bg-[var(--border)]" />
          </div>

          <div className="px-4 py-3 border-b border-[var(--border)] flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-[10px] text-[#06B6D4] uppercase tracking-wide">
                {selectedRecord
                  ? `Satellite Verification · ${selectedRecord.id}`
                  : inspected?.kind === 'predicted_risk'
                    ? `Risk Zone · ${prediction.horizonHours}h Forecast`
                    : `Predicted Risk Screening · ${prediction.horizonHours}h`}
              </div>
              <h2 className="font-display font-semibold text-sm text-[var(--text-primary)] truncate">
                {inspected?.kind === 'predicted_risk' && inspected.zoneLabel
                  ? inspected.zoneLabel
                  : selectedRecord
                    ? selectedRecord.location.name
                    : selectedRegion.name}
              </h2>
              <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1 mt-0.5 tabular-nums">
                <MapPin className="w-3 h-3 text-[#22C55E]" />
                {(selectedRecord?.location.lat ?? selectedRegion.lat).toFixed(4)}°,{' '}
                {(selectedRecord?.location.lon ?? selectedRegion.lon).toFixed(4)}°
              </div>
            </div>
            <button
              onClick={() => setShowInspector(false)}
              title="Collapse Inspector"
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelRightClose className="w-4 h-4 hidden lg:block" />
              <X className="w-4 h-4 lg:hidden" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
            {/* Risk Tier Filter */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                Filter Predicted Risk Polygons
              </div>
              <div className="flex flex-wrap gap-1">
                {RISK_FILTER_OPTIONS.map((opt) => {
                  const active = riskFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => setRiskFilter(opt.id)}
                      className={`px-2 py-1 rounded text-[11px] border transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--background)] border-[#22C55E]/60 text-[var(--text-primary)] font-medium'
                          : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.color && (
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: opt.color }}
                        />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Observation Record Switcher */}
            <div className="space-y-1">
              <label className="text-[10px] font-mono uppercase text-[var(--text-muted)] flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#06B6D4]" />
                <span>Satellite-Observed Flood Record</span>
              </label>
              <select
                value={selectedId || 'PREDICTION_ONLY'}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedId(v === 'PREDICTION_ONLY' ? null : v);
                }}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-[11px] text-[var(--text-primary)] cursor-pointer"
              >
                <option value="PREDICTION_ONLY">
                  Predicted Risk &amp; Live Telemetry Only ({selectedRegion.code})
                </option>
                {georeferenced.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.afterDate || a.createdAt.slice(0, 10)} · {a.location.name} (
                    {a.metrics.floodedAreaPct.toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>

            {/* Active Predicted Flood Risk Card */}
            <div
              className="p-3 rounded-md bg-[var(--background)] border space-y-2"
              style={{ borderColor: `${activeRiskColor}55` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="font-mono text-[10px] uppercase font-semibold"
                  style={{ color: activeRiskColor }}
                >
                  {prediction.dataCompletenessPct < 25
                    ? 'Insufficient Telemetry'
                    : `Predicted Risk (${prediction.horizonHours}h)`}
                </span>
                <span className="font-mono font-bold tabular-nums" style={{ color: activeRiskColor }}>
                  {prediction.dataCompletenessPct < 25
                    ? 'Unavailable'
                    : `${activeRiskLevel} · ${prediction.riskScore}/100`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                <div>
                  Obs 24h:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {weather ? `${weather.observedRainfall.last24hMm.toFixed(1)} mm` : 'N/A'}
                  </strong>
                </div>
                <div>
                  Fcst 24h:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'N/A'}
                  </strong>
                </div>
                <div>
                  River:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {river?.glofas.currentDischargeM3s != null
                      ? `${river.glofas.currentDischargeM3s.toFixed(0)} m³/s`
                      : 'N/A'}
                  </strong>
                </div>
                <div>
                  Elevation:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {elevation?.elevationMeters != null ? `${elevation.elevationMeters.toFixed(0)} m` : 'N/A'}
                  </strong>
                </div>
                <div className="col-span-2">
                  Probability:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {prediction.calibratedProbability !== null
                      ? `${Math.round(prediction.calibratedProbability * 100)}% (validated)`
                      : 'Unvalidated baseline score'}
                  </strong>
                </div>
              </div>
              {prediction.factors.length > 0 && (
                <div className="pt-1.5 border-t border-[var(--border)] space-y-1">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    Main Risk Factors
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                    {prediction.factors.slice(0, 3).map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{f.label}</span>
                        <span className="font-mono text-[var(--text-primary)] shrink-0 tabular-nums">
                          {f.observedValue}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="pt-1.5 border-t border-[var(--border)] text-[10px] font-mono text-[var(--text-muted)] flex items-center justify-between gap-2">
                <span className="truncate">Open-Meteo · GloFAS · DEM</span>
                <span className="shrink-0 tabular-nums">{prediction.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
            </div>

            {/* Clicked River Gauge Details */}
            {inspected?.kind === 'river_gauge' && (
              <div className="p-3 rounded-md bg-[var(--background)] border border-[#22C55E]/40 space-y-1.5">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#22C55E]">
                  <Waves className="w-3 h-3" />
                  <span>Selected River Gauge</span>
                </div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {inspected.gauge.riverName} · {inspected.gauge.gaugeLocation}
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                  Level: <strong>{inspected.gauge.currentLevelMeters.toFixed(2)} m</strong>
                  {inspected.gauge.warningThresholdMeters != null
                    ? ` (Warn ${inspected.gauge.warningThresholdMeters.toFixed(2)} m)`
                    : ''}
                </div>
              </div>
            )}

            {/* Clicked OSM Infrastructure Feature */}
            {inspected?.kind === 'osm_feature' && (
              <div className="p-3 rounded-md bg-[var(--background)] border border-[#EAB308]/40 space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#EAB308]">
                  OpenStreetMap {inspected.feature.type}
                </div>
                <div className="font-semibold text-[var(--text-primary)]">{inspected.feature.name}</div>
                <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {inspected.feature.lat.toFixed(4)}°, {inspected.feature.lon.toFixed(4)}°
                </div>
              </div>
            )}

            {/* Clicked Satellite Footprint */}
            {inspected?.kind === 'satellite_scene' && (
              <div className="p-3 rounded-md bg-[var(--background)] border border-[#06B6D4]/40 space-y-2">
                <div className="font-mono text-[10px] uppercase text-[#06B6D4]">
                  Sentinel Footprint · {inspected.scene.datetime.slice(0, 10)}
                </div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {inspected.scene.satellite} ({inspected.scene.sensorType})
                </div>
                {inspected.scene.thumbnailUrl && (
                  <img
                    src={inspected.scene.thumbnailUrl}
                    alt={inspected.scene.id}
                    className="w-full h-28 object-cover rounded border border-[var(--border)] bg-black"
                  />
                )}
              </div>
            )}

            {/* Selected Satellite-Observed Flood Summary */}
            {selectedRecord ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded bg-[var(--background)] border border-[#06B6D4]/40">
                    <div className="text-[var(--text-muted)]">Observed Flood</div>
                    <div className="font-mono font-bold text-sm text-[#06B6D4] mt-0.5 tabular-nums">
                      {selectedRecord.metrics.floodedAreaKm2 !== null
                        ? `${selectedRecord.metrics.floodedAreaKm2.toFixed(2)} km²`
                        : `${selectedRecord.metrics.floodedAreaPct.toFixed(1)}%`}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
                    <div className="text-[var(--text-muted)]">Satellite Severity</div>
                    <div className="font-mono font-bold text-sm text-[#F97316] mt-0.5">
                      {selectedRecord.risk.severityLevel}
                    </div>
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)] text-[11px] text-[var(--text-secondary)]">
                  Sensor: {selectedRecord.sensorSource} ({selectedRecord.afterDate || selectedRecord.createdAt.slice(0, 10)})
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#06B6D4]" />
                  <span>Predicted Risk vs Observed Flooding</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Dashed risk polygons reflect pre-flood forecasts. Confirmed flood water appears in solid cyan
                  (#06B6D4) only when satellite verification imagery is selected or processed.
                </p>
              </div>
            )}

            {/* OSM Infrastructure Summary */}
            {effectiveImpact && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                  {effectiveImpact.exposureType === 'predicted_exposure'
                    ? 'Predicted OSM Exposure (Pre-Flood)'
                    : 'Satellite-Observed OSM Exposure'}
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                  <div className="p-2 rounded bg-[var(--background)] border border-[var(--border)]">
                    Settlements: <strong>{effectiveImpact.counts.settlementsIntersecting}</strong>
                  </div>
                  <div className="p-2 rounded bg-[var(--background)] border border-[var(--border)]">
                    Roads: <strong>{effectiveImpact.counts.roadsIntersecting}</strong>
                  </div>
                  <div className="p-2 rounded bg-[var(--background)] border border-[var(--border)]">
                    Buildings: <strong>{effectiveImpact.counts.buildingsIntersecting}</strong>
                  </div>
                  <div className="p-2 rounded bg-[var(--background)] border border-[var(--border)]">
                    Shelters Near: <strong>{effectiveImpact.counts.sheltersAvailable}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="p-3 border-t border-[var(--border)] grid grid-cols-2 gap-2">
            {selectedRecord ? (
              <>
                <button onClick={() => onOpenAnalysis(selectedRecord.id)} className="dw-btn-primary py-2 text-xs">
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Inspect Analysis</span>
                </button>
                <button
                  onClick={() => generateFloodSituationPdf(selectedRecord)}
                  className="dw-btn-secondary py-2 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Flood PDF</span>
                </button>
              </>
            ) : (
              <button onClick={onOpenPrediction} className="dw-btn-primary col-span-2 py-2 text-xs">
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Full Flood Prediction Model</span>
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
