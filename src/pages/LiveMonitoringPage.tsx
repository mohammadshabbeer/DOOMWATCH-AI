import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudRain,
  Droplets,
  Gauge,
  Info,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DataMode,
  ElevationContext,
  FloodRegionPreset,
  ManualRiverGaugeEntry,
  RainfallReport,
  RainfallWindow,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';
import { DEMO_FLOOD_RAINFALL } from '../data/floodRegions';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';

interface LiveMonitoringPageProps {
  dataMode: DataMode;
  selectedRegion: FloodRegionPreset;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  activeRainfall: RainfallReport | null;
  onRainfallLoaded: (r: RainfallReport) => void;
  onManualGaugeAdded: (entry: ManualRiverGaugeEntry) => void;
  syncing: boolean;
  lastSyncAt: string | null;
  apiErrors: { weather?: string; river?: string; elevation?: string };
  onRefreshAll: () => void;
}

const REFRESH_INTERVALS = [
  { label: 'Manual Refresh Only', ms: 0 },
  { label: 'Every 5 min (Weather/Rain)', ms: 5 * 60 * 1000 },
  { label: 'Every 15 min (Operational)', ms: 15 * 60 * 1000 },
];

export const LiveMonitoringPage: React.FC<LiveMonitoringPageProps> = ({
  dataMode,
  selectedRegion,
  weather,
  river,
  elevation,
  activeRainfall,
  onRainfallLoaded,
  onManualGaugeAdded,
  syncing,
  lastSyncAt,
  apiErrors,
  onRefreshAll,
}) => {
  const { user, signInWithGoogle } = useAuth();
  const [refreshMs, setRefreshMs] = useState(0);
  const [nextRefreshAt, setNextRefreshAt] = useState<string | null>(null);

  // NASA GPM / Rainfall Window Sub-Control
  const [rainWindow, setRainWindow] = useState<RainfallWindow>('7d');
  const [loadingGpm, setLoadingGpm] = useState(false);

  // Manual Authorized River Gauge Form
  const [showGaugeForm, setShowGaugeForm] = useState(false);
  const [riverName, setRiverName] = useState(selectedRegion.riverBasin);
  const [gaugeLocation, setGaugeLocation] = useState(`${selectedRegion.name} Gauge Station`);
  const [currentLevel, setCurrentLevel] = useState('');
  const [previousLevel, setPreviousLevel] = useState('');
  const [warnThreshold, setWarnThreshold] = useState('');
  const [dangerThreshold, setDangerThreshold] = useState('');
  const [sourceOrigin, setSourceOrigin] = useState('India-WRIS / CWC Official Gauge Bulletin (Manual Entry)');
  const [submittingGauge, setSubmittingGauge] = useState(false);
  const [gaugeMsg, setGaugeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setRiverName(selectedRegion.riverBasin);
    setGaugeLocation(`${selectedRegion.name} Gauge Station`);
  }, [selectedRegion.code, selectedRegion.name, selectedRegion.riverBasin]);

  // Real periodic refresh (no fake live pulse)
  useEffect(() => {
    if (!refreshMs || dataMode !== 'live') {
      setNextRefreshAt(null);
      return;
    }
    setNextRefreshAt(new Date(Date.now() + refreshMs).toISOString());
    const id = setInterval(() => {
      onRefreshAll();
      setNextRefreshAt(new Date(Date.now() + refreshMs).toISOString());
    }, refreshMs);
    return () => clearInterval(id);
  }, [refreshMs, dataMode, onRefreshAll]);

  const handleLoadGpmWindow = async (win: RainfallWindow) => {
    setRainWindow(win);
    if (dataMode === 'demo') {
      onRainfallLoaded({
        ...DEMO_FLOOD_RAINFALL,
        regionName: selectedRegion.name,
        window: win,
      });
      return;
    }
    setLoadingGpm(true);
    try {
      const r = await floodApi.fetchRainfall({
        lat: selectedRegion.lat,
        lon: selectedRegion.lon,
        window: win,
        regionName: selectedRegion.name,
      });
      onRainfallLoaded(r);
    } finally {
      setLoadingGpm(false);
    }
  };

  const handleSubmitGauge = async (e: React.FormEvent) => {
    e.preventDefault();
    setGaugeMsg(null);
    const curVal = Number(currentLevel);
    if (!riverName.trim() || !gaugeLocation.trim() || !Number.isFinite(curVal)) {
      setGaugeMsg({ type: 'err', text: 'Enter river name, station location, and a valid current water level (m).' });
      return;
    }

    if (!user) {
      const localEntry = {
        id: `GG-LOCAL-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        regionCode: selectedRegion.code,
        regionName: selectedRegion.name,
        riverName: riverName.trim(),
        gaugeLocation: gaugeLocation.trim(),
        currentLevelMeters: curVal,
        previousLevelMeters: previousLevel ? Number(previousLevel) : null,
        warningThresholdMeters: warnThreshold ? Number(warnThreshold) : null,
        dangerThresholdMeters: dangerThreshold ? Number(dangerThreshold) : null,
        observationTime: new Date().toISOString(),
        sourceOrigin: sourceOrigin.trim() || 'Session Manual Observation',
        enteredByEmail: 'Public Session',
        createdAt: new Date().toISOString(),
      };
      onManualGaugeAdded(localEntry);
      setCurrentLevel('');
      setPreviousLevel('');
      setGaugeMsg({
        type: 'ok',
        text: `Added session gauge (${localEntry.currentLevelMeters} m) — 3D Map and Flood Prediction Engine updated. Optional Admin Sign In publishes permanently.`,
      });
      setShowGaugeForm(false);
      return;
    }

    setSubmittingGauge(true);
    try {
      const entry = await floodApi.submitManualRiverGauge({
        regionCode: selectedRegion.code,
        regionName: selectedRegion.name,
        riverName: riverName.trim(),
        gaugeLocation: gaugeLocation.trim(),
        currentLevelMeters: curVal,
        previousLevelMeters: previousLevel ? Number(previousLevel) : null,
        warningThresholdMeters: warnThreshold ? Number(warnThreshold) : null,
        dangerThresholdMeters: dangerThreshold ? Number(dangerThreshold) : null,
        observationTime: new Date().toISOString(),
        sourceOrigin: sourceOrigin.trim(),
      });
      onManualGaugeAdded(entry);
      setCurrentLevel('');
      setPreviousLevel('');
      setGaugeMsg({
        type: 'ok',
        text: `Published official gauge observation (${entry.currentLevelMeters} m) — 3D Map and Flood Prediction Engine updated.`,
      });
      setShowGaugeForm(false);
    } catch (err: any) {
      setGaugeMsg({ type: 'err', text: err?.message || 'Unable to save manual gauge observation.' });
    } finally {
      setSubmittingGauge(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Synchronization & API Health Bar (Honest, no fake live dots) */}
      <div className="dw-panel p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">{selectedRegion.name}</span>
            <span>·</span>
            <span className="font-mono">
              Last Sync: {lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : 'Not yet synced'}
            </span>
            <span>·</span>
            <span className="font-mono">
              Next Retrieval: {nextRefreshAt ? new Date(nextRefreshAt).toLocaleTimeString() : 'Manual'}
            </span>
          </div>
          <div className="text-xs flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className={apiErrors.weather ? 'text-[#fca5a5]' : 'text-[#10b981]'}>
              Open-Meteo Weather: {apiErrors.weather ? 'Unavailable' : weather ? 'Connected' : 'Pending'}
            </span>
            <span className={apiErrors.river ? 'text-[#fca5a5]' : river?.glofas.available ? 'text-[#10b981]' : 'text-[#fbbf24]'}>
              GloFAS River Discharge: {apiErrors.river ? 'Unavailable' : river?.glofas.available ? 'Connected' : 'No Grid Cell'}
            </span>
            <span className={apiErrors.elevation ? 'text-[#fca5a5]' : elevation ? 'text-[#10b981]' : 'text-[var(--text-muted)]'}>
              Copernicus DEM: {apiErrors.elevation ? 'Unavailable' : elevation ? 'Connected' : 'Pending'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <select
              value={refreshMs}
              onChange={(e) => setRefreshMs(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            >
              {REFRESH_INTERVALS.map((opt) => (
                <option key={opt.ms} value={opt.ms}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={onRefreshAll}
            disabled={syncing}
            className="dw-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Sync Now</span>
          </button>
        </div>
      </div>

      {/* Weather & Environmental Conditions Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Condition</span>
            <CloudRain className="w-3.5 h-3.5 text-[#22d3ee]" />
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)] mt-1.5 truncate">
            {weather?.current.weatherCondition || 'Data unavailable'}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 tabular-nums">
            {weather?.current.temperatureC !== null && weather?.current.temperatureC !== undefined
              ? `${weather.current.temperatureC} °C`
              : '—'}
          </div>
        </div>

        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Humidity &amp; Wind</span>
            <Wind className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </div>
          <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {weather?.current.humidityPct !== null && weather?.current.humidityPct !== undefined
              ? `${weather.current.humidityPct}%`
              : 'Data unavailable'}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {weather?.current.windSpeedKmh !== null && weather?.current.windSpeedKmh !== undefined
              ? `${weather.current.windSpeedKmh} km/h wind`
              : '—'}
          </div>
        </div>

        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Observed Rain (24h)</span>
            <Droplets className="w-3.5 h-3.5 text-[#10b981]" />
          </div>
          <div className="font-mono text-lg font-bold text-[#10b981] mt-1 tabular-nums">
            {weather ? `${weather.observedRainfall.last24hMm.toFixed(1)} mm` : 'Data unavailable'}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            7d: {weather ? `${weather.observedRainfall.last7dMm.toFixed(1)} mm` : '—'}
          </div>
        </div>

        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Forecast Rain (24h)</span>
            <CloudRain className="w-3.5 h-3.5 text-[#f59e0b]" />
          </div>
          <div className="font-mono text-lg font-bold text-[#fbbf24] mt-1 tabular-nums">
            {weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'Data unavailable'}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            72h: {weather ? `${weather.forecastRainfall.next72hMm.toFixed(1)} mm` : '—'}
          </div>
        </div>

        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Upstream Rain (24h)</span>
            <Thermometer className="w-3.5 h-3.5 text-[#22d3ee]" />
          </div>
          <div className="font-mono text-lg font-bold text-[#22d3ee] mt-1 tabular-nums">
            {weather?.forecastRainfall.upstreamNext24hMm !== null && weather?.forecastRainfall.upstreamNext24hMm !== undefined
              ? `${weather.forecastRainfall.upstreamNext24hMm.toFixed(1)} mm`
              : 'Data unavailable'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] truncate">Next 24h upstream</div>
        </div>

        <div className="dw-panel p-3.5">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Soil Moisture &amp; DEM</span>
            <Gauge className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </div>
          <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {weather?.current.soilMoistureM3M3 !== null && weather?.current.soilMoistureM3M3 !== undefined
              ? `${weather.current.soilMoistureM3M3.toFixed(2)} m³/m³`
              : 'Data unavailable'}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {elevation?.elevationMeters !== null && elevation?.elevationMeters !== undefined
              ? `${elevation.elevationMeters} m · ${elevation.slopePercent ?? 0}% slope`
              : 'DEM unavailable'}
          </div>
        </div>
      </div>

      {/* Charts Row: Observed vs Forecast Rainfall + Copernicus GloFAS River Discharge */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Rainfall Chart */}
        <div className="dw-panel p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Observed vs. Forecast Rainfall Timeline (-24h to +72h)
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Emerald bars: observed rainfall · Amber bars: forecast rainfall · Cyan line: cumulative (mm)
              </p>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {weather?.spatialResolution || '—'}
            </span>
          </div>

          <div className="h-[260px] w-full">
            {weather && weather.hourlySeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weather.hourlySeries} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                  <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis yAxisId="left" tick={{ fill: '#94a3b8', fontSize: 10 }} unit="mm" />
                  <YAxis yAxisId="right" orientation="right" tick={{ fill: '#22d3ee', fontSize: 10 }} unit="mm" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0e1614',
                      border: '1px solid #1e332b',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#f4f7f6',
                    }}
                  />
                  <Bar yAxisId="left" dataKey="precipitationMm" name="Interval (mm)" radius={[2, 2, 0, 0]} maxBarSize={18}>
                    {weather.hourlySeries.map((pt, idx) => (
                      <Cell key={idx} fill={pt.isForecast ? '#f59e0b' : '#10b981'} />
                    ))}
                  </Bar>
                  <Area
                    yAxisId="right"
                    type="monotone"
                    dataKey="cumulativeMm"
                    name="Cumulative (mm)"
                    stroke="#22d3ee"
                    fill="rgba(34,211,238,0.12)"
                    strokeWidth={2}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                Weather precipitation series unavailable. Click Sync Now to retry Open-Meteo.
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Source: {weather?.source || 'Data unavailable'}</span>
            <div className="flex items-center gap-1">
              <span>NASA GPM / Window:</span>
              {(['30m', '3h', '24h', '7d'] as RainfallWindow[]).map((w) => (
                <button
                  key={w}
                  onClick={() => handleLoadGpmWindow(w)}
                  disabled={loadingGpm}
                  className={`px-2 py-0.5 rounded font-mono cursor-pointer border ${
                    rainWindow === w
                      ? 'bg-[#0d3b2e] border-[#10b981]/50 text-white'
                      : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-muted)] hover:text-white'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
          {activeRainfall && (
            <div className="text-[11px] font-mono text-[var(--text-secondary)]">
              Satellite Rainfall ({activeRainfall.window}): {activeRainfall.accumulatedMm.toFixed(1)} mm ·{' '}
              {activeRainfall.source}
            </div>
          )}
        </div>

        {/* Copernicus GloFAS River Discharge Chart */}
        <div className="dw-panel p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                River Discharge Trend (Copernicus GloFAS v4)
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Daily modelled discharge (m³/s) vs. 75th historical percentile reference line
              </p>
            </div>
            {river?.glofas.available && (
              <span className="font-mono text-xs text-[#22d3ee] tabular-nums">
                {river.glofas.currentDischargeM3s?.toFixed(1)} m³/s ({river.glofas.trend})
              </span>
            )}
          </div>

          <div className="h-[260px] w-full">
            {river?.glofas.available && river.glofas.series.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={river.glofas.series} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                  <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0e1614',
                      border: '1px solid #1e332b',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#f4f7f6',
                    }}
                  />
                  {river.glofas.historicalP75M3s !== null && (
                    <ReferenceLine
                      y={river.glofas.historicalP75M3s}
                      stroke="#f59e0b"
                      strokeDasharray="4 4"
                      label={{ value: 'P75 Ref', fill: '#fbbf24', fontSize: 10, position: 'insideTopRight' }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="dischargeM3s"
                    name="Discharge (m³/s)"
                    stroke="#22d3ee"
                    fill="rgba(34,211,238,0.16)"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="meanM3s"
                    name="Historical Mean (m³/s)"
                    stroke="#10b981"
                    strokeDasharray="3 3"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[var(--text-muted)] px-6 gap-2">
                <Waves className="w-6 h-6 text-[var(--text-muted)]" />
                <span>
                  Copernicus GloFAS river discharge data is unavailable for this exact coordinate. Log a verified
                  manual river-gauge reading below from India-WRIS / CWC or local water authorities.
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)] flex flex-wrap justify-between gap-2">
            <span>{river?.glofas.source || 'Copernicus GloFAS v4'}</span>
            <span className="font-mono tabular-nums">
              Fcst Peak: {river?.glofas.forecastPeakM3s ? `${river.glofas.forecastPeakM3s.toFixed(1)} m³/s` : 'Data unavailable'}
            </span>
          </div>
        </div>
      </div>

      {/* Authorized Manual River-Gauge Observations (India-WRIS / CWC / Local Station Bulletins) */}
      <div className="dw-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Official &amp; Authorized Manual River-Gauge Observations
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {river?.officialGaugeIntegrationNote ||
                'Official national gauge APIs (e.g., India-WRIS / CWC) require agency credentials. Authorized operators can enter verified gauge levels with warning and danger thresholds below.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowGaugeForm((v) => !v)}
              className="dw-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showGaugeForm ? 'Close Form' : 'Log River Gauge Reading'}</span>
            </button>
          </div>
        </div>

        {gaugeMsg && (
          <div
            className={`p-3 rounded-md border text-xs flex items-center gap-2 ${
              gaugeMsg.type === 'ok'
                ? 'border-[#10b981]/40 bg-[#10b981]/10 text-[#a7f3d0]'
                : 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fca5a5]'
            }`}
          >
            {gaugeMsg.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#ef4444] shrink-0" />
            )}
            <span>{gaugeMsg.text}</span>
          </div>
        )}

        {showGaugeForm && (
          <form
            onSubmit={handleSubmitGauge}
            className="p-4 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[var(--text-muted)] block mb-1">River Name</label>
                <input
                  type="text"
                  required
                  value={riverName}
                  onChange={(e) => setRiverName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="text-[var(--text-muted)] block mb-1">Gauge Station Location</label>
                <input
                  type="text"
                  required
                  value={gaugeLocation}
                  onChange={(e) => setGaugeLocation(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="text-[var(--text-muted)] block mb-1">Source Origin / Bulletin Reference</label>
                <input
                  type="text"
                  required
                  value={sourceOrigin}
                  onChange={(e) => setSourceOrigin(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="text-[var(--text-muted)] block mb-1">Current Water Level (m) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={currentLevel}
                  onChange={(e) => setCurrentLevel(e.target.value)}
                  placeholder="e.g., 49.85"
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="text-[var(--text-muted)] block mb-1">Previous Level (m)</label>
                <input
                  type="number"
                  step="0.01"
                  value={previousLevel}
                  onChange={(e) => setPreviousLevel(e.target.value)}
                  placeholder="e.g., 49.20"
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[var(--text-primary)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[var(--text-muted)] block mb-1">Warning (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={warnThreshold}
                    onChange={(e) => setWarnThreshold(e.target.value)}
                    placeholder="50.0"
                    className="w-full px-2 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="text-[var(--text-muted)] block mb-1">Danger (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={dangerThreshold}
                    onChange={(e) => setDangerThreshold(e.target.value)}
                    placeholder="51.0"
                    className="w-full px-2 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#22d3ee]" />
                <span>Manual gauge entries are stored with operator attribution and immediately feed the Prediction Engine.</span>
              </span>
              <button type="submit" disabled={submittingGauge} className="dw-btn-primary px-4 py-1.5 text-xs">
                {submittingGauge ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Save Gauge Reading</span>}
              </button>
            </div>
          </form>
        )}

        {/* Saved River Gauges Table */}
        <div className="overflow-x-auto">
          {!river?.manualGauges?.length ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)] bg-[var(--background)] rounded-md border border-[var(--border)]">
              No manual river-gauge observations logged for {selectedRegion.name} yet. Click &ldquo;Log River Gauge
              Reading&rdquo; to enter official station measurements from India-WRIS, CWC, or local bulletins.
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">River &amp; Gauge Station</th>
                  <th className="px-3 py-2 font-semibold text-right">Current Level</th>
                  <th className="px-3 py-2 font-semibold text-right">Previous</th>
                  <th className="px-3 py-2 font-semibold text-right">Warn / Danger</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Origin &amp; Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {river.manualGauges.map((g) => {
                  const aboveDanger = g.dangerThresholdMeters !== null && g.currentLevelMeters >= g.dangerThresholdMeters;
                  const aboveWarn = g.warningThresholdMeters !== null && g.currentLevelMeters >= g.warningThresholdMeters;
                  return (
                    <tr key={g.id} className="hover:bg-[var(--surface-secondary)]">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--text-primary)]">{g.riverName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{g.gaugeLocation}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right font-semibold text-[#22d3ee] tabular-nums">
                        {g.currentLevelMeters.toFixed(2)} m
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right text-[var(--text-secondary)] tabular-nums">
                        {g.previousLevelMeters !== null ? `${g.previousLevelMeters.toFixed(2)} m` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right text-[var(--text-muted)] tabular-nums">
                        {g.warningThresholdMeters !== null ? `${g.warningThresholdMeters.toFixed(2)}` : '—'} /{' '}
                        {g.dangerThresholdMeters !== null ? `${g.dangerThresholdMeters.toFixed(2)} m` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        {aboveDanger ? (
                          <span className="text-[#ef4444] font-semibold">ABOVE DANGER</span>
                        ) : aboveWarn ? (
                          <span className="text-[#f59e0b] font-semibold">ABOVE WARNING</span>
                        ) : (
                          <span className="text-[#10b981]">Nominal</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[var(--text-secondary)]">
                        <div>{g.sourceOrigin}</div>
                        <div className="font-mono text-[var(--text-muted)]">
                          {new Date(g.observationTime).toLocaleString()} · {g.enteredByEmail}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
