import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  CloudRain,
  Eye,
  EyeOff,
  Filter,
  FlaskConical,
  Layers,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Satellite,
  SlidersHorizontal,
  Waves,
  X,
} from 'lucide-react';
import {
  DataMode,
  ElevationContext,
  FloodAlertRecord,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodRiskLevel,
  PredictionHorizonHours,
  RainfallReport,
  RiverMonitoringReport,
  SatelliteSceneObservation,
  WeatherForecastReport,
} from '../types/flood';
import { FloodView } from '../components/FloodShell';
import {
  DEFAULT_MAP_LAYERS,
  FLOOD_RISK_COLORS,
  FloodInteractiveMap,
  FloodMapLayerVisibility,
  MapInspectedFeature,
  RiskFilterLevel,
  TimelineTab,
} from '../components/FloodInteractiveMap';
import { RegionSelectorModal } from '../components/RegionSelectorModal';

interface FloodCommandCentrePageProps {
  dataMode: DataMode;
  onDataModeChange: (m: DataMode) => void;
  regions: FloodRegionPreset[];
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (r: FloodRegionPreset) => void;
  onCustomRegionSaved?: (r: FloodRegionPreset) => void;
  horizonHours: PredictionHorizonHours;
  onHorizonChange: (h: PredictionHorizonHours) => void;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  scenes: SatelliteSceneObservation[];
  latestScene: SatelliteSceneObservation | null;
  activeRainfall: RainfallReport | null;
  analyses: FloodAnalysisRecord[];
  alerts: FloodAlertRecord[];
  activeImpact: FloodImpactAssessment | null;
  syncing: boolean;
  onRefreshRegionData: () => void;
  onNavigate: (view: FloodView) => void;
  onOpenAnalysis: (id: string) => void;
  onRunFloodDemo: () => void;
}

const RISK_FILTER_OPTIONS: Array<{ value: RiskFilterLevel; label: string; color?: string }> = [
  { value: 'ALL', label: 'All Tiers' },
  { value: 'VERY HIGH', label: 'Very High', color: FLOOD_RISK_COLORS['VERY HIGH'] },
  { value: 'HIGH', label: 'High', color: FLOOD_RISK_COLORS.HIGH },
  { value: 'MODERATE', label: 'Moderate', color: FLOOD_RISK_COLORS.MODERATE },
  { value: 'LOW', label: 'Low', color: FLOOD_RISK_COLORS.LOW },
];

export const FloodCommandCentrePage: React.FC<FloodCommandCentrePageProps> = ({
  dataMode,
  onDataModeChange,
  regions,
  selectedRegion,
  onSelectRegion,
  onCustomRegionSaved,
  horizonHours,
  onHorizonChange,
  prediction,
  weather,
  river,
  elevation,
  scenes,
  latestScene,
  activeRainfall,
  analyses,
  activeImpact,
  syncing,
  onRefreshRegionData,
  onNavigate,
  onOpenAnalysis,
  onRunFloodDemo,
}) => {
  // Collapsible sidebars (left controls open by default on desktop; right inspector opens cleanly on click or toggle)
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [regionModalOpen, setRegionModalOpen] = useState(false);

  // Synchronized Map Controls owned by Left Sidebar & Legend
  const [riskFilter, setRiskFilter] = useState<RiskFilterLevel>('ALL');
  const [layers, setLayers] = useState<FloodMapLayerVisibility>(DEFAULT_MAP_LAYERS);
  const [layerOpacity, setLayerOpacity] = useState(0.75);
  const [timelineTab, setTimelineTab] = useState<TimelineTab>('rainfall');
  const [inspected, setInspected] = useState<MapInspectedFeature | null>(null);

  const riskColor = FLOOD_RISK_COLORS[prediction.riskCategory];

  const forecastRainForHorizon = useMemo(() => {
    if (!weather) return null;
    if (horizonHours === 24) return weather.forecastRainfall.next24hMm;
    if (horizonHours === 48) return weather.forecastRainfall.next48hMm;
    return weather.forecastRainfall.next72hMm;
  }, [weather, horizonHours]);

  const handleInspectFeature = (feat: MapInspectedFeature) => {
    setInspected(feat);
    setShowRightPanel(true);
    setMobileSheetOpen(true);
  };

  const toggleLayer = (key: keyof FloodMapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const LeftControlsContent = (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
      {/* 1. Geographical Region Selection */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#06B6D4]" />
            Region
          </span>
          <button
            onClick={() => setRegionModalOpen(true)}
            className="text-[11px] text-[#06B6D4] hover:underline cursor-pointer"
          >
            Search / Custom
          </button>
        </div>
        <select
          aria-label="Select Geographical Region"
          value={selectedRegion.code}
          onChange={(e) => {
            const match = regions.find((r) => r.code === e.target.value);
            if (match) {
              onSelectRegion(match);
              setInspected(null);
            }
          }}
          className="w-full px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)] cursor-pointer"
        >
          {regions.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>

        {/* Clean Operating Mode Toggle */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[var(--background)] border border-[var(--border)]">
          <button
            onClick={() => onDataModeChange('live')}
            className={`py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              dataMode === 'live'
                ? 'bg-[#0d3b2e] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Live Data
          </button>
          <button
            onClick={() => onDataModeChange('demo')}
            className={`py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              dataMode === 'demo'
                ? 'bg-[#EAB308]/25 text-[#fde047]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Demo Study
          </button>
        </div>
      </div>

      {/* 2. Risk Filter */}
      <div className="pt-3 border-t border-[var(--border)] space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
          <Filter className="w-3.5 h-3.5 text-[#22C55E]" />
          <span>Risk Filter</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {RISK_FILTER_OPTIONS.map((opt) => {
            const active = riskFilter === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => setRiskFilter(opt.value)}
                className={`px-2 py-1.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                  opt.value === 'ALL' ? 'col-span-2 justify-center' : ''
                } ${
                  active
                    ? 'bg-[#0d3b2e] border-[#22C55E]/50 text-white'
                    : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {opt.color && (
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: opt.color }}
                  />
                )}
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Map Layer Selection */}
      <div className="pt-3 border-t border-[var(--border)] space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
          <span className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#06B6D4]" />
            Map Layers
          </span>
          <span className="font-mono text-[10px] tabular-nums">{Math.round(layerOpacity * 100)}%</span>
        </div>

        <div className="space-y-1">
          {[
            { key: 'predictedRisk' as const, label: 'Predicted Flood Risk', color: riskColor },
            { key: 'observedFlood' as const, label: 'Observed Satellite Flood', color: '#06B6D4' },
            { key: 'historicalExtent' as const, label: 'Historical Flood Extent', color: '#A855F7' },
            { key: 'rainfall' as const, label: 'Rainfall Overlay', color: '#38BDF8' },
            { key: 'rivers' as const, label: 'Rivers & Gauges', color: '#06B6D4' },
            { key: 'infrastructure' as const, label: 'Settlements & Infra', color: '#DC2626' },
            { key: 'satelliteFootprints' as const, label: 'Satellite Footprints', color: '#94A3B8' },
          ].map((item) => (
            <button
              key={item.key}
              onClick={() => toggleLayer(item.key)}
              className="w-full px-2 py-1.5 rounded-md hover:bg-[var(--surface-secondary)] flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: item.color, opacity: layers[item.key] ? 1 : 0.35 }}
                />
                <span
                  className={`truncate text-[11.5px] ${
                    layers[item.key] ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {item.label}
                </span>
              </span>
              {layers[item.key] ? (
                <Eye className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              )}
            </button>
          ))}
        </div>

        <input
          aria-label="Map layer opacity"
          type="range"
          min={0.2}
          max={1.0}
          step={0.05}
          value={layerOpacity}
          onChange={(e) => setLayerOpacity(Number(e.target.value))}
          className="w-full accent-[#06B6D4]"
        />
      </div>

      {/* 4. Date & Forecast Horizon Selection */}
      <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
          <Calendar className="w-3.5 h-3.5 text-[#06B6D4]" />
          <span>Date &amp; Horizon</span>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {([24, 48, 72] as PredictionHorizonHours[]).map((h) => (
            <button
              key={h}
              onClick={() => onHorizonChange(h)}
              className={`py-1.5 rounded-md border text-[11px] font-mono cursor-pointer ${
                horizonHours === h
                  ? 'bg-[#0d3b2e] border-[#22C55E]/50 text-white font-semibold'
                  : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-muted)] hover:text-white'
              }`}
            >
              {h}h
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'rainfall', label: 'Forecast' },
              { id: 'satellite', label: 'Passes' },
              { id: 'historical', label: 'History' },
            ] as Array<{ id: TimelineTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTimelineTab(t.id)}
              className={`py-1 rounded text-[11px] border cursor-pointer ${
                timelineTab === t.id
                  ? 'border-[#06B6D4]/50 bg-[#06B6D4]/12 text-[#06B6D4]'
                  : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            onClick={onRefreshRegionData}
            disabled={syncing}
            className="dw-btn-secondary py-1.5 px-2 text-[11px]"
          >
            <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
          <button onClick={onRunFloodDemo} className="dw-btn-secondary py-1.5 px-2 text-[11px]">
            <FlaskConical className="w-3 h-3 text-[#EAB308]" />
            <span>Demo</span>
          </button>
        </div>
      </div>
    </div>
  );

  const RightInspectorContent = (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
      {!inspected ? (
        /* MINIMAL OVERVIEW WHEN NO LOCATION IS CLICKED */
        <div className="space-y-4">
          <div className="space-y-1">
            <div className="text-[11px] text-[var(--text-muted)]">{selectedRegion.riverBasin}</div>
            <h2 className="font-display font-semibold text-base text-[var(--text-primary)] leading-snug">
              {selectedRegion.name}
            </h2>
            <div className="flex items-center gap-2 text-xs font-mono pt-1">
              <span className="font-bold" style={{ color: riskColor }}>
                {prediction.riskCategory} RISK
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-primary)] tabular-nums">{prediction.riskScore}/100</span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)]">{horizonHours}h horizon</span>
            </div>
          </div>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {prediction.plainExplanation}
          </p>

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Primary Drivers</div>
            <ul className="space-y-1.5 text-[11.5px] text-[var(--text-secondary)]">
              {prediction.mainContributingFactors.slice(0, 3).map((factor, i) => (
                <li key={i} className="leading-snug">
                  · {factor}
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Suggested Action</div>
            <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
              {prediction.suggestedPreparednessActions[0]}
            </p>
          </div>

          <div className="p-3 rounded-md bg-[var(--background)] border border-[var(--border)] text-[11px] text-[var(--text-muted)]">
            Click any risk zone polygon, river station, or satellite flood layer on the map to inspect full location
            details.
          </div>
        </div>
      ) : inspected.kind === 'predicted_risk' ? (
        /* CLICKED PREDICTED RISK ZONE INSPECTOR */
        <div className="space-y-3.5">
          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: FLOOD_RISK_COLORS[inspected.zoneRiskLevel] }}>
              Predicted Flood Risk · Modelled Pre-Flood
            </div>
            <h2 className="font-display font-semibold text-sm text-[var(--text-primary)] leading-snug">
              {inspected.zoneLabel}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="font-bold" style={{ color: FLOOD_RISK_COLORS[inspected.zoneRiskLevel] }}>
                {inspected.zoneRiskLevel}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="tabular-nums">Horizon: {inspected.prediction.horizonHours}h</span>
              {inspected.prediction.calibratedProbability !== null && (
                <>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[#06B6D4] tabular-nums">
                    Prob: {Math.round(inspected.prediction.calibratedProbability * 100)}%
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border)] grid grid-cols-2 gap-3 text-[11px]">
            <div>
              <div className="text-[var(--text-muted)]">Observed Rain (24h)</div>
              <div className="font-mono font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {inspected.weather ? `${inspected.weather.observedRainfall.last24hMm.toFixed(1)} mm` : 'Unavailable'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Forecast Rain ({horizonHours}h)</div>
              <div className="font-mono font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {forecastRainForHorizon != null ? `${forecastRainForHorizon.toFixed(1)} mm` : 'Unavailable'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">River Discharge</div>
              <div className="font-mono font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {inspected.river?.glofas.currentDischargeM3s != null
                  ? `${inspected.river.glofas.currentDischargeM3s.toFixed(1)} m³/s`
                  : 'Unavailable'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Elevation / Slope</div>
              <div className="font-mono font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {inspected.elevation?.elevationMeters != null
                  ? `${inspected.elevation.elevationMeters.toFixed(0)} m · ${(inspected.elevation.slopePercent ?? 0).toFixed(2)}%`
                  : 'Unavailable'}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Main Risk Factors</div>
            <ul className="space-y-1 text-[11.5px] text-[var(--text-secondary)]">
              {inspected.prediction.mainContributingFactors.slice(0, 3).map((f, idx) => (
                <li key={idx}>· {f}</li>
              ))}
            </ul>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Suggested Action</div>
            <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
              {inspected.prediction.suggestedPreparednessActions[0]}
            </p>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-1 text-[10.5px] font-mono text-[var(--text-muted)]">
            <div>Source: {inspected.prediction.modelLabel}</div>
            <div>Updated: {inspected.prediction.createdAt.slice(0, 16).replace('T', ' ')} UTC</div>
          </div>
        </div>
      ) : inspected.kind === 'river_glofas' ? (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase text-[#06B6D4]">River Monitoring · GloFAS v4</div>
          <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {inspected.region.riverBasin}
          </h2>
          <div className="grid grid-cols-2 gap-3 font-mono text-[11px]">
            <div>
              <div className="text-[var(--text-muted)]">Current</div>
              <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                {inspected.river.glofas.currentDischargeM3s?.toFixed(1) ?? 'Unavailable'} m³/s
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">24h Change</div>
              <div className="font-semibold text-[#F97316] tabular-nums">
                {inspected.river.glofas.changePct != null
                  ? `${inspected.river.glofas.changePct >= 0 ? '+' : ''}${inspected.river.glofas.changePct.toFixed(1)}%`
                  : 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">P75 Reference</div>
              <div className="tabular-nums">{inspected.river.glofas.historicalP75M3s?.toFixed(1) ?? 'N/A'} m³/s</div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Forecast Peak</div>
              <div className="tabular-nums">{inspected.river.glofas.forecastPeakM3s?.toFixed(1) ?? 'N/A'} m³/s</div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Observed: {inspected.river.glofas.observationDate || 'Unavailable'}
          </p>
        </div>
      ) : inspected.kind === 'river_gauge' ? (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase text-[#22C55E]">Authorized River Gauge</div>
          <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {inspected.gauge.riverName} · {inspected.gauge.gaugeLocation}
          </h2>
          <div className="grid grid-cols-2 gap-3 font-mono text-[11px]">
            <div>
              <div className="text-[var(--text-muted)]">Water Level</div>
              <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                {inspected.gauge.currentLevelMeters.toFixed(2)} m
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Warn / Danger</div>
              <div className="tabular-nums">
                {inspected.gauge.warningThresholdMeters?.toFixed(1) ?? '—'} /{' '}
                {inspected.gauge.dangerThresholdMeters?.toFixed(1) ?? '—'} m
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">Source: {inspected.gauge.sourceOrigin}</div>
        </div>
      ) : inspected.kind === 'satellite_analysis' ? (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase text-[#06B6D4]">Satellite-Observed Flood Extent</div>
          <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {inspected.analysis.location.name}
          </h2>
          <div className="font-mono text-sm font-semibold text-[#06B6D4] tabular-nums">
            {inspected.analysis.metrics.floodedAreaKm2 != null
              ? `${inspected.analysis.metrics.floodedAreaKm2.toFixed(2)} km² (${inspected.analysis.metrics.floodedAreaPct.toFixed(1)}%)`
              : `${inspected.analysis.metrics.floodedAreaPct.toFixed(1)}% mapped water`}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {inspected.analysis.sensorSource} · {inspected.analysis.afterDate || inspected.analysis.createdAt.slice(0, 10)}
          </div>
          <button
            onClick={() => onOpenAnalysis(inspected.analysis.id)}
            className="w-full dw-btn-cyan py-2 text-xs"
          >
            <span>Open Satellite Verification</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : inspected.kind === 'satellite_scene' ? (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase text-[#06B6D4]">
            Copernicus {inspected.scene.sensorType} Pass
          </div>
          <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {inspected.scene.satellite} · {inspected.scene.datetime.slice(0, 10)}
          </h2>
          {inspected.scene.thumbnailUrl && (
            <img
              src={inspected.scene.thumbnailUrl}
              alt={inspected.scene.id}
              referrerPolicy="no-referrer"
              className="w-full h-32 object-cover rounded border border-[var(--border)] bg-black"
            />
          )}
          <div className="text-[11px] font-mono text-[var(--text-muted)]">
            GSD: {inspected.scene.gsdMeters}m · {inspected.scene.polarization || `Cloud: ${inspected.scene.cloudCover ?? 'N/A'}%`}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase text-[#EAB308]">
            OpenStreetMap · {inspected.feature.type}
          </div>
          <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {inspected.feature.name}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {inspected.feature.intersectsFlood
              ? 'Located inside the active flood risk or observed extent boundary. Verify local ground conditions.'
              : 'Located outside the active risk boundary.'}
          </p>
        </div>
      )}

      {/* Compact Deep-Dive Links to Separate Pages (keeps Command Centre uncluttered) */}
      <div className="pt-3 border-t border-[var(--border)] flex flex-wrap gap-2">
        <button onClick={() => onNavigate('prediction')} className="dw-btn-secondary px-2.5 py-1.5 text-[11px] flex-1">
          Prediction Model
        </button>
        <button onClick={() => onNavigate('impact')} className="dw-btn-secondary px-2.5 py-1.5 text-[11px] flex-1">
          Impact &amp; OSM
        </button>
        <button onClick={() => onNavigate('reports')} className="dw-btn-secondary px-2.5 py-1.5 text-[11px] flex-1">
          AI &amp; PDF Report
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full flex flex-col h-[calc(100vh-3.5rem)] overflow-hidden bg-[var(--background)]">
      {/* MAXIMUM 4 COMPACT TOP STATUS INDICATORS */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {/* 1. Current Flood Risk */}
        <div className="flex items-center justify-between gap-2 min-w-0 pr-2 lg:border-r border-[var(--border)]">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-muted)]">Current Flood Risk</div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-display font-bold text-sm sm:text-base whitespace-nowrap" style={{ color: riskColor }}>
                {prediction.riskCategory}
              </span>
              <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {prediction.riskScore}/100 · {horizonHours}h
              </span>
            </div>
          </div>
          <span
            className="w-2.5 h-2.5 rounded-xs shrink-0"
            style={{ backgroundColor: riskColor }}
            aria-hidden="true"
          />
        </div>

        {/* 2. Rainfall Status */}
        <div className="flex items-center justify-between gap-2 min-w-0 lg:pr-2 lg:border-r border-[var(--border)]">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-muted)]">Rainfall Status</div>
            <div className="font-mono font-semibold text-xs sm:text-sm text-[var(--text-primary)] mt-0.5 truncate tabular-nums">
              {weather
                ? `${weather.observedRainfall.last24hMm.toFixed(1)} mm obs · ${(forecastRainForHorizon ?? 0).toFixed(1)} mm fcst`
                : 'Data unavailable'}
            </div>
          </div>
          <CloudRain className="w-4 h-4 text-[#06B6D4] shrink-0 hidden sm:block" />
        </div>

        {/* 3. River Monitoring Status */}
        <div className="flex items-center justify-between gap-2 min-w-0 pr-2 lg:border-r border-[var(--border)]">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-muted)]">River Monitoring</div>
            <div className="font-mono font-semibold text-xs sm:text-sm text-[var(--text-primary)] mt-0.5 truncate tabular-nums">
              {river?.glofas.currentDischargeM3s != null
                ? `${river.glofas.currentDischargeM3s.toFixed(0)} m³/s (${river.glofas.trend})`
                : river?.manualGauges?.[0]
                ? `${river.manualGauges[0].currentLevelMeters.toFixed(2)} m gauge`
                : 'Data unavailable'}
            </div>
          </div>
          <Waves className="w-4 h-4 text-[#06B6D4] shrink-0 hidden sm:block" />
        </div>

        {/* 4. Latest Satellite Observation */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-muted)]">Latest Satellite</div>
            <div className="font-mono font-semibold text-xs sm:text-sm text-[var(--text-primary)] mt-0.5 truncate tabular-nums">
              {latestScene
                ? `${latestScene.datetime.slice(0, 10)} · ${latestScene.sensorType}`
                : 'No recent pass'}
            </div>
          </div>
          <Satellite className="w-4 h-4 text-[#22C55E] shrink-0 hidden sm:block" />
        </div>
      </div>

      {/* LARGE MAP-FIRST WORKSPACE (Map occupies ~65–82% of desktop viewport) */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* COLLAPSIBLE LEFT SIDEBAR (Desktop) */}
        {showLeftSidebar && (
          <aside className="hidden lg:flex w-[252px] shrink-0 border-r border-[var(--border)] bg-[var(--surface)] flex-col">
            <div className="px-3.5 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">Map Controls</span>
              <button
                onClick={() => setShowLeftSidebar(false)}
                title="Collapse Controls"
                className="p-1 rounded text-[var(--text-muted)] hover:text-white cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
            {LeftControlsContent}
          </aside>
        )}

        {/* DOMINANT CENTER FLOOD INTELLIGENCE MAP */}
        <div className="flex-1 min-w-0 h-full relative">
          <FloodInteractiveMap
            selectedRegion={selectedRegion}
            regions={regions}
            onSelectRegion={(r) => {
              onSelectRegion(r);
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
            activeImpact={activeImpact}
            onInspectFeature={handleInspectFeature}
            layers={layers}
            onLayersChange={setLayers}
            riskFilter={riskFilter}
            layerOpacity={layerOpacity}
            onLayerOpacityChange={setLayerOpacity}
            activeTimelineTab={timelineTab}
            onTimelineTabChange={setTimelineTab}
            compactControls={true}
            showSearchOverlay={true}
          />

          {/* Compact Desktop Expand Buttons when Sidebars are Collapsed */}
          {!showLeftSidebar && (
            <button
              onClick={() => setShowLeftSidebar(true)}
              className="hidden lg:inline-flex absolute top-24 left-3 z-20 dw-glass px-2.5 py-1.5 text-xs text-[var(--text-primary)] items-center gap-1.5 cursor-pointer"
            >
              <PanelLeftOpen className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span>Controls</span>
            </button>
          )}
          {!showRightPanel && (
            <button
              onClick={() => setShowRightPanel(true)}
              className="hidden lg:inline-flex absolute top-14 right-14 z-20 dw-glass px-2.5 py-1.5 text-xs text-[var(--text-primary)] items-center gap-1.5 cursor-pointer"
            >
              <PanelRightOpen className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span>Details</span>
            </button>
          )}

          {/* Mobile & Tablet Floating Action Buttons (Controls Drawer & Details Sheet) */}
          <div className="lg:hidden absolute top-24 left-3 z-20 flex items-center gap-1.5">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="dw-glass px-2.5 py-1.5 text-xs text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span>Controls</span>
            </button>
            <button
              onClick={() => setMobileSheetOpen(true)}
              className="dw-glass px-2.5 py-1.5 text-xs text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-[#22C55E]" />
              <span>Details</span>
            </button>
          </div>
        </div>

        {/* COLLAPSIBLE RIGHT INFORMATION PANEL (Desktop) */}
        {showRightPanel && (
          <aside className="hidden lg:flex w-[296px] shrink-0 border-l border-[var(--border)] bg-[var(--surface)] flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {inspected ? 'Location Details' : 'Region Overview'}
              </span>
              <div className="flex items-center gap-1">
                {inspected && (
                  <button
                    onClick={() => setInspected(null)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-white px-1.5 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  onClick={() => setShowRightPanel(false)}
                  title="Collapse Panel"
                  className="p-1 rounded text-[var(--text-muted)] hover:text-white cursor-pointer"
                >
                  <PanelRightClose className="w-4 h-4" />
                </button>
              </div>
            </div>
            {RightInspectorContent}
          </aside>
        )}

        {/* MOBILE / TABLET SLIDE-OVER CONTROLS DRAWER */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/65 backdrop-blur-xs"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div className="relative w-[280px] max-w-[85vw] h-full bg-[var(--surface)] border-r border-[var(--border)] z-10 flex flex-col">
              <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
                <span className="text-xs font-semibold">Map Controls</span>
                <button
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1 text-[var(--text-muted)] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {LeftControlsContent}
            </div>
          </div>
        )}

        {/* MOBILE / TABLET BOTTOM-SHEET LOCATION DETAILS */}
        {mobileSheetOpen && (
          <div className="fixed inset-x-0 bottom-0 z-50 lg:hidden">
            <div
              className="fixed inset-0 bg-black/50"
              onClick={() => setMobileSheetOpen(false)}
            />
            <div className="relative z-10 bg-[var(--surface)] border-t border-[var(--border-strong)] rounded-t-xl max-h-[70vh] flex flex-col shadow-2xl">
              <div className="pt-2 pb-1 flex justify-center">
                <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="px-4 py-2 border-b border-[var(--border)] flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {inspected ? 'Location Details' : 'Region Overview'}
                </span>
                <button
                  onClick={() => setMobileSheetOpen(false)}
                  className="p-1 text-[var(--text-muted)] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {RightInspectorContent}
            </div>
          </div>
        )}
      </div>

      {/* Custom Region & Search Modal */}
      <RegionSelectorModal
        open={regionModalOpen}
        onClose={() => setRegionModalOpen(false)}
        regions={regions}
        selectedRegion={selectedRegion}
        onSelectRegion={(r) => {
          onSelectRegion(r);
          setInspected(null);
        }}
        onCustomRegionSaved={(r) => onCustomRegionSaved?.(r)}
      />
    </div>
  );
};
