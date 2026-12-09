import React from 'react';
import { Compass, AlertTriangle, ShieldCheck, Clock, Info, CheckCircle2, MapPin, Eye } from 'lucide-react';
import { PriorityLevel } from '../types/analysis';
import { StatusBadge } from './ui/StatusBadge';

interface Props {
  priority?: PriorityLevel;
  recommendedAction?: string;
  monitoring?: string;
  insight?: string;
  confidence?: number;
  affectedAreaKm2?: number;
  changeType?: string;
}

export const ActionableInsightsCard: React.FC<Props> = ({
  priority = 'high',
  recommendedAction = 'Field Inspection',
  monitoring = 'Continue Satellite Monitoring (Bi-weekly Sentinel-2 MSI revisit)',
  insight = 'Multi-spectral infrared reflectance anomalies align with potential soil moisture depletion or canopy vigor decline across the target sector.',
  confidence = 0.884,
  affectedAreaKm2 = 14.8,
  changeType = 'Vegetation / Land-Cover Canopy Deficit'
}) => {
  const toneMap: Record<PriorityLevel, 'critical' | 'warning' | 'info' | 'neutral'> = {
    critical: 'critical',
    high: 'warning',
    medium: 'info',
    low: 'neutral'
  };

  const safeConfidence = typeof confidence === 'number' && !isNaN(confidence) ? confidence : 0.884;
  const safeArea = typeof affectedAreaKm2 === 'number' && !isNaN(affectedAreaKm2) ? affectedAreaKm2 : 14.80;
  const safeAction = recommendedAction || 'Field Inspection & Ground Survey';
  const safeMonitoring = monitoring || 'Continue Satellite Monitoring (Bi-weekly revisit)';
  const safeInsight = insight || 'Multi-spectral reflectance anomalies align with potential soil moisture depletion or canopy vigor decline.';

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-sm)] p-5 text-[var(--text-primary)] flex flex-col justify-between h-full shadow-xs">
      <div>
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-[var(--accent)]" />
            <div>
              <h3 className="font-['Syne'] font-bold text-base text-[var(--text-primary)] tracking-wide">
                Actionable Intelligence &amp; Directives
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)] font-sans">
                Operational recommendations derived from dual-branch classical &amp; quantum evaluation.
              </p>
            </div>
          </div>
          <StatusBadge
            label={`${priority.toUpperCase()} PRIORITY`}
            tone={toneMap[priority] || 'warning'}
            size="md"
          />
        </div>

        <div className="mt-4 space-y-3.5 text-xs">
          {/* Anomaly Category & Core Metrics */}
          <div className="p-3.5 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[var(--radius-xs)]">
            <span className="text-[var(--text-muted)] block font-mono uppercase text-[10px] tracking-wider mb-1">
              Detected Phenomenon
            </span>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {changeType || 'Vegetation / Land-Cover Anomaly'}
            </p>
            <div className="mt-2 flex items-center gap-4 font-mono text-[11px] text-[var(--text-secondary)]">
              <span>Impact Extent: <strong className="text-[var(--text-primary)] font-semibold">{safeArea.toFixed(2)} km²</strong></span>
              <span>·</span>
              <span>Subspace Confidence: <strong className="text-[var(--success)] font-semibold">{(safeConfidence * 100).toFixed(1)}%</strong></span>
              <span>·</span>
              <span className="text-[var(--text-muted)]">Datum: WGS 84</span>
            </div>
          </div>

          {/* Primary Directive: Recommended Action */}
          <div className="p-3.5 bg-[var(--surface-secondary)] border-l-4 border-l-amber-500 border border-[var(--border)] rounded-[var(--radius-xs)]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-amber-600 dark:text-amber-400 font-mono uppercase text-[10px] font-bold tracking-wider flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-500" />
                <span>Recommended Operational Action</span>
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">Immediate Directive</span>
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
              {safeAction.includes('Field Inspection') ? safeAction : `Field Inspection (${safeAction})`}
            </p>
            <p className="text-[var(--text-secondary)] mt-1.5 text-xs font-sans leading-relaxed">
              Deploy local ground personnel or low-altitude aerial drone survey to ground-truth the identified canopy stress anomaly zone and corroborate remote sensing spectral divergence.
            </p>
          </div>

          {/* Secondary Directive: Monitoring Protocol */}
          <div className="p-3.5 bg-[var(--surface-secondary)] border-l-4 border-l-blue-500 border border-[var(--border)] rounded-[var(--radius-xs)]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[var(--accent)] font-mono uppercase text-[10px] font-bold tracking-wider flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Monitoring Cadence</span>
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">Scheduled Revisit</span>
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
              {safeMonitoring.includes('Continue Satellite Monitoring') ? safeMonitoring : `Continue Satellite Monitoring: ${safeMonitoring}`}
            </p>
            <p className="text-[var(--text-secondary)] mt-1.5 text-xs font-sans leading-relaxed">
              Maintain bi-weekly multi-spectral satellite acquisition passes (Sentinel-2 MSI Level-2A) to track canopy vigor recovery vs persistent vegetative degradation.
            </p>
          </div>

          {/* Remote Sensing Synthesis */}
          <div className="p-3 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[var(--radius-xs)] flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
            <div>
              <span className="text-[10px] font-mono uppercase text-[var(--text-muted)] block mb-0.5">
                Remote Sensing Synthesis
              </span>
              <p className="text-[var(--text-secondary)] text-xs font-sans leading-relaxed">
                {safeInsight}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Human-in-the-loop caveat */}
      <div className="mt-4 pt-3 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)] flex items-center justify-between font-mono">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--success)]" />
          <span>Decision Support Protocol</span>
        </span>
        <span className="text-[var(--text-secondary)]">Human-in-the-loop inspection required</span>
      </div>
    </div>
  );
};

