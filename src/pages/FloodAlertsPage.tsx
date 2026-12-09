import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Filter,
  Loader2,
  LogIn,
  Play,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import {
  AlertThresholdConfig,
  DataMode,
  FloodAlertRecord,
  FloodAlertStatus,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodSeverityLevel,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';

interface FloodAlertsPageProps {
  alerts: FloodAlertRecord[];
  dataMode: DataMode;
  selectedRegion: FloodRegionPreset;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  thresholds: AlertThresholdConfig;
  onUpdateThresholds: (next: AlertThresholdConfig) => void;
  onAlertCreated: (created: FloodAlertRecord) => void;
  onAlertUpdated: (updated: FloodAlertRecord) => void;
  onOpenAnalysis: (analysisId: string) => void;
  onOpenPrediction: () => void;
}

const SEVERITY_STYLE: Record<FloodSeverityLevel, string> = {
  LOW: 'text-[#10b981] bg-[#10b981]/12 border-[#10b981]/35',
  MODERATE: 'text-[#f59e0b] bg-[#f59e0b]/12 border-[#f59e0b]/35',
  HIGH: 'text-[#f97316] bg-[#f97316]/12 border-[#f97316]/35',
  CRITICAL: 'text-[#ef4444] bg-[#ef4444]/12 border-[#ef4444]/35',
};

const STATUS_STYLE: Record<FloodAlertStatus, string> = {
  new: 'text-[#ef4444] bg-[#ef4444]/12 border-[#ef4444]/35',
  acknowledged: 'text-[#22d3ee] bg-[#22d3ee]/12 border-[#22d3ee]/35',
  under_assessment: 'text-[#f59e0b] bg-[#f59e0b]/12 border-[#f59e0b]/35',
  resolved: 'text-[#10b981] bg-[#10b981]/12 border-[#10b981]/35',
};

const STATUS_LABEL: Record<FloodAlertStatus, string> = {
  new: 'New',
  acknowledged: 'Acknowledged',
  under_assessment: 'Under Assessment',
  resolved: 'Resolved',
};

export const FloodAlertsPage: React.FC<FloodAlertsPageProps> = ({
  alerts,
  dataMode,
  selectedRegion,
  prediction,
  weather,
  river,
  thresholds,
  onUpdateThresholds,
  onAlertCreated,
  onAlertUpdated,
  onOpenAnalysis,
  onOpenPrediction,
}) => {
  const { user, signInWithGoogle } = useAuth();
  const [severityFilter, setSeverityFilter] = useState<'ALL' | FloodSeverityLevel>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FloodAlertStatus>('ALL');
  const [triggerFilter, setTriggerFilter] = useState<'ALL' | 'predictive_early_warning' | 'satellite_verification'>('ALL');
  const [regionSearch, setRegionSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [modeFilter, setModeFilter] = useState<'active' | 'all' | DataMode>('active');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [evalMessage, setEvalMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showThresholdConfig, setShowThresholdConfig] = useState(false);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (modeFilter === 'active' && a.mode !== dataMode) return false;
      if ((modeFilter === 'live' || modeFilter === 'demo') && a.mode !== modeFilter) return false;
      if (severityFilter !== 'ALL' && a.severity !== severityFilter) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (triggerFilter !== 'ALL' && a.triggerType !== triggerFilter) return false;
      if (regionSearch.trim() && !a.regionName.toLowerCase().includes(regionSearch.trim().toLowerCase())) {
        return false;
      }
      if (dateFilter && !a.observationDate.startsWith(dateFilter)) return false;
      return true;
    });
  }, [alerts, dataMode, modeFilter, severityFilter, statusFilter, triggerFilter, regionSearch, dateFilter]);

  const counts = useMemo(() => {
    const modeScoped = alerts.filter((a) =>
      modeFilter === 'all' ? true : a.mode === (modeFilter === 'active' ? dataMode : modeFilter)
    );
    return {
      newCount: modeScoped.filter((a) => a.status === 'new').length,
      ackCount: modeScoped.filter((a) => a.status === 'acknowledged').length,
      assessCount: modeScoped.filter((a) => a.status === 'under_assessment').length,
      resolvedCount: modeScoped.filter((a) => a.status === 'resolved').length,
    };
  }, [alerts, dataMode, modeFilter]);

  // Check current region conditions against operator-configured early warning thresholds
  const breachedRules = useMemo(() => {
    const hits: string[] = [];
    if (prediction.riskScore >= thresholds.riskScoreThreshold) {
      hits.push(`Predicted Risk Score ${prediction.riskScore}/100 ≥ ${thresholds.riskScoreThreshold}`);
    }
    if (weather && weather.forecastRainfall.next24hMm >= thresholds.forecastRainfall24hMm) {
      hits.push(
        `24h Forecast Rain ${weather.forecastRainfall.next24hMm.toFixed(1)} mm ≥ ${thresholds.forecastRainfall24hMm} mm`
      );
    }
    if (
      river &&
      river.glofas.currentDischargeM3s != null &&
      river.glofas.historicalMeanM3s != null &&
      river.glofas.historicalMeanM3s > 0
    ) {
      const ratio = river.glofas.currentDischargeM3s / river.glofas.historicalMeanM3s;
      if (ratio >= thresholds.riverDischargeRatioThreshold) {
        hits.push(`GloFAS River Ratio ${ratio.toFixed(2)}× ≥ ${thresholds.riverDischargeRatioThreshold.toFixed(1)}×`);
      }
    }
    return hits;
  }, [prediction, weather, river, thresholds]);

  const handleEvaluateAndTrigger = async () => {
    setActionError(null);
    setEvalMessage(null);

    if (breachedRules.length === 0) {
      setEvalMessage(
        `No early-warning thresholds breached for ${selectedRegion.name} (Risk ${prediction.riskScore}/100, 24h Rain ${
          weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'N/A'
        }).`
      );
      return;
    }

    const severity: FloodSeverityLevel =
      prediction.riskCategory === 'VERY HIGH'
        ? 'CRITICAL'
        : prediction.riskCategory === 'HIGH'
        ? 'HIGH'
        : 'MODERATE';

    const horizonLabel = `${prediction.horizonHours}h`;
    const newAlertPayload: Partial<FloodAlertRecord> = {
      predictionId: prediction.id,
      triggerType: 'predictive_early_warning',
      forecastHorizon: horizonLabel,
      mode: dataMode,
      regionName: `${selectedRegion.name} (${selectedRegion.stateDistrict}, ${selectedRegion.country})`,
      severity,
      changePercentage: prediction.riskScore,
      evidenceSummary: `Pre-flood analytical early warning triggered for ${selectedRegion.name} (${horizonLabel} horizon): ${breachedRules.join(
        '; '
      )}. Requires human review and meteorological verification before issuing official public warnings.`,
      evidenceSource: `DOOMWATCH Predictive Engine (${prediction.modelLabel}) + Open-Meteo / GloFAS`,
      observationDate: new Date().toISOString().slice(0, 10),
      responsePriority:
        severity === 'CRITICAL'
          ? 'Immediate Preparedness Verification & District Briefing'
          : 'Pre-Flood Field Monitoring & Gauge Check',
      recommendedPriorities: prediction.suggestedPreparednessActions.slice(0, 4),
    };

    if (!user) {
      const sessionAlert: FloodAlertRecord = {
        id: `EW-LOCAL-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        analysisId: null,
        predictionId: prediction.id,
        triggerType: 'predictive_early_warning',
        forecastHorizon: horizonLabel,
        mode: dataMode,
        regionName: newAlertPayload.regionName!,
        severity,
        status: 'new',
        floodExtentKm2: null,
        changePercentage: prediction.riskScore,
        evidenceSummary: newAlertPayload.evidenceSummary!,
        evidenceSource: newAlertPayload.evidenceSource!,
        observationDate: newAlertPayload.observationDate!,
        responsePriority: newAlertPayload.responsePriority!,
        recommendedPriorities: newAlertPayload.recommendedPriorities!,
        createdAt: new Date().toISOString(),
        humanApprovalRequired: true,
      };
      onAlertCreated(sessionAlert);
      setEvalMessage(
        'Created session predictive early-warning alert. Optional Admin Sign In publishes alerts permanently to the server.'
      );
      return;
    }

    setEvaluating(true);
    try {
      const created = await floodApi.createPredictiveAlert(newAlertPayload);
      onAlertCreated(created);
      setEvalMessage(`Published predictive early-warning alert ${created.id} for ${selectedRegion.name}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save predictive early-warning alert.');
    } finally {
      setEvaluating(false);
    }
  };

  const handleTransition = async (alertId: string, nextStatus: FloodAlertStatus) => {
    setActionError(null);
    if (!user) {
      const target = alerts.find((a) => a.id === alertId);
      if (target && alertId.startsWith('EW-LOCAL-')) {
        onAlertUpdated({ ...target, status: nextStatus });
        return;
      }
      setActionError('Admin Sign In (sidebar footer) is required to modify official server-persisted alerts.');
      return;
    }
    setUpdatingId(alertId);
    try {
      const updated = await floodApi.updateAlertStatus(alertId, nextStatus);
      onAlertUpdated(updated);
    } catch (err: any) {
      setActionError(err?.message || 'Could not update alert status.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Mandatory Analytical Governance Banner */}
      <div className="p-4 rounded-lg border border-[#f59e0b]/40 bg-[#f59e0b]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#f59e0b] shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-semibold text-[#fde68a] uppercase tracking-wider">
              Analytical Early Warning Alerts — Human Verification Required Before Public Warnings
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Alerts are generated from configurable predictive thresholds (forecast rainfall, river discharge, risk
              score) OR satellite flood verification. These are analytical decision-support notifications — NOT
              official government flood warnings or automated evacuation orders.
            </p>
          </div>
        </div>
      </div>

      {/* Live Threshold Evaluation Bar & Configurable Thresholds */}
      <section className="dw-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Bell className="w-4 h-4 text-[#22d3ee]" />
              <span>Active Region Early-Warning Threshold Check — {selectedRegion.name}</span>
              <span
                className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                  breachedRules.length > 0
                    ? 'border-[#ef4444]/40 bg-[#ef4444]/15 text-[#fca5a5]'
                    : 'border-[#10b981]/35 bg-[#10b981]/10 text-[#10b981]'
                }`}
              >
                {breachedRules.length > 0
                  ? `${breachedRules.length} THRESHOLD${breachedRules.length > 1 ? 'S' : ''} BREACHED`
                  : 'WITHIN CONFIGURED THRESHOLDS'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {breachedRules.length > 0
                ? breachedRules.join(' · ')
                : `Risk Score ${prediction.riskScore}/100 (limit ${thresholds.riskScoreThreshold}), 24h Rain ${
                    weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'N/A'
                  } (limit ${thresholds.forecastRainfall24hMm} mm).`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowThresholdConfig((v) => !v)}
              className="dw-btn-secondary px-3 py-1.5 text-xs"
            >
              <Sliders className="w-3.5 h-3.5 text-[#22d3ee]" />
              <span>{showThresholdConfig ? 'Hide Thresholds' : 'Configure Thresholds'}</span>
            </button>
            <button
              onClick={handleEvaluateAndTrigger}
              disabled={evaluating}
              className="dw-btn-primary px-3.5 py-1.5 text-xs"
            >
              {evaluating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>Evaluate &amp; Log Predictive Alert</span>
            </button>
          </div>
        </div>

        {showThresholdConfig && (
          <div className="pt-3 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Risk Score Threshold</span>
                <span className="font-mono text-[#22d3ee]">{thresholds.riskScoreThreshold}/100</span>
              </div>
              <input
                type="range"
                min={30}
                max={90}
                step={5}
                value={thresholds.riskScoreThreshold}
                onChange={(e) =>
                  onUpdateThresholds({ ...thresholds, riskScoreThreshold: Number(e.target.value) })
                }
                className="w-full accent-[#10b981]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">24h Forecast Rain Limit</span>
                <span className="font-mono text-[#22d3ee]">{thresholds.forecastRainfall24hMm} mm</span>
              </div>
              <input
                type="range"
                min={15}
                max={150}
                step={5}
                value={thresholds.forecastRainfall24hMm}
                onChange={(e) =>
                  onUpdateThresholds({ ...thresholds, forecastRainfall24hMm: Number(e.target.value) })
                }
                className="w-full accent-[#10b981]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">River Discharge Ratio</span>
                <span className="font-mono text-[#22d3ee]">
                  {thresholds.riverDischargeRatioThreshold.toFixed(1)}× mean
                </span>
              </div>
              <input
                type="range"
                min={1.1}
                max={3.0}
                step={0.1}
                value={thresholds.riverDischargeRatioThreshold}
                onChange={(e) =>
                  onUpdateThresholds({ ...thresholds, riverDischargeRatioThreshold: Number(e.target.value) })
                }
                className="w-full accent-[#10b981]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Satellite Flood Extent %</span>
                <span className="font-mono text-[#22d3ee]">{thresholds.observedFloodPctThreshold}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={25}
                step={1}
                value={thresholds.observedFloodPctThreshold}
                onChange={(e) =>
                  onUpdateThresholds({ ...thresholds, observedFloodPctThreshold: Number(e.target.value) })
                }
                className="w-full accent-[#10b981]"
              />
            </label>
          </div>
        )}

        {evalMessage && (
          <div className="p-2.5 rounded bg-[#10b981]/10 border border-[#10b981]/30 text-xs text-[#6ee7b7]">
            {evalMessage}
          </div>
        )}
      </section>

      {/* Status Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="dw-panel p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">New</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#ef4444] tabular-nums">{counts.newCount}</div>
        </div>
        <div className="dw-panel p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">Acknowledged</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#22d3ee] tabular-nums">{counts.ackCount}</div>
        </div>
        <div className="dw-panel p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
            Under Assessment
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#f59e0b] tabular-nums">{counts.assessCount}</div>
        </div>
        <div className="dw-panel p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">Resolved</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#10b981] tabular-nums">{counts.resolvedCount}</div>
        </div>
      </div>

      {/* Filters (Region, Date, Trigger, Severity, Status, Mode) */}
      <div className="dw-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={regionSearch}
            onChange={(e) => setRegionSearch(e.target.value)}
            placeholder="Filter region..."
            className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)] w-36"
          />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-2 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
          />
          <select
            value={triggerFilter}
            onChange={(e) => setTriggerFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Triggers</option>
            <option value="predictive_early_warning">Predictive Early Warning</option>
            <option value="satellite_verification">Satellite Verification</option>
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
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Statuses</option>
            <option value="new">New</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="under_assessment">Under Assessment</option>
            <option value="resolved">Resolved</option>
          </select>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
          >
            <option value="active">Active Mode ({dataMode === 'live' ? 'Live' : 'Demo'})</option>
            <option value="live">Live Only</option>
            <option value="demo">Demo Only</option>
            <option value="all">All Modes</option>
          </select>
        </div>

        <div className="text-xs font-mono text-[var(--text-muted)]">
          Showing {filtered.length} of {alerts.length} alerts
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#ef4444]" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Alerts List */}
      {filtered.length === 0 ? (
        <div className="dw-panel p-10 text-center space-y-2">
          <Bell className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            No analytical flood notifications match these filters
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Click <strong>Evaluate &amp; Log Predictive Alert</strong> above when forecast rainfall or river discharge
            crosses configured thresholds, or run a satellite flood verification to generate evidence-based alerts.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((alert) => {
            const busy = updatingId === alert.id;
            const isPredictive = alert.triggerType === 'predictive_early_warning';
            return (
              <div key={alert.id} className="dw-panel p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                          SEVERITY_STYLE[alert.severity]
                        }`}
                      >
                        {alert.severity}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                          STATUS_STYLE[alert.status]
                        }`}
                      >
                        {STATUS_LABEL[alert.status]}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          isPredictive
                            ? 'border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24]'
                            : 'border-[#22d3ee]/40 bg-[#22d3ee]/12 text-[#22d3ee]'
                        }`}
                      >
                        {isPredictive
                          ? `PREDICTIVE EARLY WARNING${alert.forecastHorizon ? ` (${alert.forecastHorizon})` : ''}`
                          : 'SATELLITE VERIFICATION'}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          alert.mode === 'live'
                            ? 'border-[#10b981]/30 text-[#10b981] bg-[#10b981]/10'
                            : 'border-[#f59e0b]/35 text-[#fbbf24] bg-[#f59e0b]/10'
                        }`}
                      >
                        {alert.mode === 'live' ? 'LIVE' : 'DEMO'}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-muted)]">{alert.id}</span>
                    </div>

                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{alert.regionName}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{alert.evidenceSummary}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[var(--text-muted)] pt-0.5">
                      <span>Date: {alert.observationDate}</span>
                      <span>
                        {isPredictive
                          ? `Risk Score: ${alert.changePercentage.toFixed(0)}/100`
                          : alert.floodExtentKm2 !== null
                          ? `Flood Extent: ${alert.floodExtentKm2.toFixed(2)} km²`
                          : `Flood Extent: ${alert.changePercentage.toFixed(1)}% of scene`}
                      </span>
                      <span>Source: {alert.evidenceSource}</span>
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {alert.status !== 'acknowledged' && alert.status !== 'resolved' && (
                      <button
                        onClick={() => handleTransition(alert.id, 'acknowledged')}
                        disabled={busy}
                        className="dw-btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ClipboardCheck className="w-3.5 h-3.5 text-[#22d3ee]" />
                        )}
                        <span>Acknowledge</span>
                      </button>
                    )}

                    {alert.status !== 'under_assessment' && alert.status !== 'resolved' && (
                      <button
                        onClick={() => handleTransition(alert.id, 'under_assessment')}
                        disabled={busy}
                        className="dw-btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        <span>Under Assessment</span>
                      </button>
                    )}

                    {alert.status !== 'resolved' && (
                      <button
                        onClick={() => handleTransition(alert.id, 'resolved')}
                        disabled={busy}
                        className="dw-btn-secondary px-2.5 py-1.5 text-xs border-[#10b981]/40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981]" />
                        <span>Resolve</span>
                      </button>
                    )}

                    {alert.analysisId ? (
                      <button
                        onClick={() => onOpenAnalysis(alert.analysisId!)}
                        className="dw-btn-primary px-2.5 py-1.5 text-xs"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Inspect Satellite</span>
                      </button>
                    ) : (
                      <button onClick={onOpenPrediction} className="dw-btn-primary px-2.5 py-1.5 text-xs">
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Prediction</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Suggested Response Priority & Checklist */}
                <div className="pt-2.5 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-[var(--text-muted)]">Suggested Priority: </span>
                    <span className="text-[var(--text-primary)] font-medium">{alert.responsePriority}</span>
                  </div>
                  {alert.recommendedPriorities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {alert.recommendedPriorities.slice(0, 3).map((item, i) => (
                        <span
                          key={i}
                          className="text-[11px] px-2 py-0.5 rounded bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
