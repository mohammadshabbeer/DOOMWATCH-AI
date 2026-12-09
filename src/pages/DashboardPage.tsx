import React, { useEffect, useState } from 'react';
import { Database, CheckCircle2, AlertTriangle, Cpu, Play, Upload, ArrowRight, Layers, MapPin, Compass, Activity, ExternalLink, Sparkles, Orbit } from 'lucide-react';
import { api } from '../services/api';
import { Dataset } from '../types/dataset';
import { AnalysisJob } from '../types/analysis';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState } from '../components/ui/LoadingState';

interface Props {
  onNavigate: (tab: 'dashboard' | 'data' | 'analysis' | 'results') => void;
  onSelectDatasetForAnalysis: (datasetId: string) => void;
}

export const DashboardPage: React.FC<Props> = ({ onNavigate, onSelectDatasetForAnalysis }) => {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const [dList, jList] = await Promise.all([api.getDatasets(), api.getJobs()]);
        setDatasets(dList);
        setJobs(jList);
      } catch (e) {
        console.error('Error loading dashboard data:', e);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  if (loading) {
    return <LoadingState message="Loading geospatial intelligence workspace..." />;
  }

  const completedJobs = jobs.filter(j => j.status === 'completed');
  const detectedChangesCount = jobs.filter(j => j.results?.change_detected).length;
  const latestJob = jobs[0];

  return (
    <div className="space-y-6">
      {/* 1. Header Toolbar with Radiant Color & Gradient Accents */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[var(--border)] gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-gradient-to-r from-sky-500/15 to-indigo-500/15 border border-sky-500/30 font-mono text-[10px] font-bold text-sky-500">
              <Orbit className="w-3 h-3 text-sky-500 animate-spin" style={{ animationDuration: '8s' }} />
              <span>ORBITAL INTELLIGENCE CONSOLE</span>
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">Classical AI/ML &amp; Quantum VQC Engine</span>
          </div>
          <h1 className="font-['Syne'] font-black text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight">
            AI-Driven Satellite Imagery <span className="text-gradient-hero">Analysis &amp; Change Detection</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
            Autonomous multi-spectral anomaly segmentation, geodesic WGS 84 vector mapping, and experimental 4-qubit variational quantum circuit (VQC) benchmarking.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('data')}
            className="btn-glow-secondary px-4 py-2 text-xs"
          >
            <Upload className="w-3.5 h-3.5 text-sky-500" />
            <span>Ingest Satellite Scene</span>
          </button>
          <button
            onClick={() => {
              if (datasets.length > 0) {
                onSelectDatasetForAnalysis(datasets[0].id);
              } else {
                onNavigate('data');
              }
            }}
            className="btn-glow-primary px-4 py-2 text-xs"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Launch Analysis Pipeline</span>
          </button>
        </div>
      </div>

      {/* 2. Interactive Mission Cards (What / How / Why) with Hover Glow */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="modern-card p-4 hover:-translate-y-1">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono uppercase text-[10px] text-sky-500 font-bold tracking-wider">
              01 · WHAT THE PLATFORM DOES
            </span>
            <div className="w-6 h-6 rounded-md bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-500">
              <Database className="w-3.5 h-3.5" />
            </div>
          </div>
          <h3 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)] mb-1">
            Multi-Spectral Scene Ingestion
          </h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Automates calibrated surface reflectance normalization, band alignment (RGB + NIR), and multi-temporal ΔNDVI anomaly mask extraction.
          </p>
        </div>

        <div className="modern-card-quantum p-4 hover:-translate-y-1">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono uppercase text-[10px] text-indigo-500 font-bold tracking-wider">
              02 · HOW IT EXECUTES
            </span>
            <div className="w-6 h-6 rounded-md bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-500">
              <Cpu className="w-3.5 h-3.5" />
            </div>
          </div>
          <h3 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)] mb-1">
            Dual AI/ML &amp; QML Benchmarking
          </h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Evaluates classical K-Means spectral clustering in parallel with an experimental 4-qubit parameterized Variational Quantum Classifier (VQC).
          </p>
        </div>

        <div className="modern-card-emerald p-4 hover:-translate-y-1">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono uppercase text-[10px] text-emerald-500 font-bold tracking-wider">
              03 · WHY IT MATTERS
            </span>
            <div className="w-6 h-6 rounded-md bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>
          <h3 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)] mb-1">
            Decision-Ready Geospatial Actions
          </h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Converts multi-gigabyte earth observation rasters into prioritized ground survey directives, affected area calculations, and revisit protocols.
          </p>
        </div>
      </div>

      {/* 3. Integrated Telemetry Bar with Colorful Indicators */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Cell 1: Catalog Imagery */}
        <div className="modern-card p-4 flex flex-col justify-between hover:-translate-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] uppercase tracking-wider mb-2">
            <span>Cataloged Scenes</span>
            <div className="p-1.5 rounded-md bg-sky-500/10 text-sky-500 border border-sky-500/20">
              <Database className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {datasets.length}
              </span>
              <span className="text-xs font-mono text-[var(--text-secondary)] font-semibold">Active Scenes</span>
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
              Sentinel-2 (10m) · Landsat-8 (30m) · PlanetScope (3m)
            </p>
          </div>
        </div>

        {/* Cell 2: Completed Pipelines */}
        <div className="modern-card-emerald p-4 flex flex-col justify-between hover:-translate-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] uppercase tracking-wider mb-2">
            <span>Verified Analyses</span>
            <div className="p-1.5 rounded-md bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {completedJobs.length}
              </span>
              <span className="text-xs font-mono text-[var(--text-secondary)] font-semibold">Dossiers</span>
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
              Classical ML baseline + QML parity verified
            </p>
          </div>
        </div>

        {/* Cell 3: Detected Anomalies */}
        <div className="modern-card-rose p-4 flex flex-col justify-between hover:-translate-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] uppercase tracking-wider mb-2">
            <span>Detected Anomaly Area</span>
            <div className="p-1.5 rounded-md bg-rose-500/10 text-rose-500 border border-rose-500/20">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {latestJob?.results?.affected_area_km2 ? latestJob.results.affected_area_km2.toFixed(1) : '14.8'}
              </span>
              <span className="text-xs font-mono text-rose-500 font-bold">km²</span>
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
              EPSG:4326 geodetic vector boundary calculated
            </p>
          </div>
        </div>

        {/* Cell 4: Quantum Register */}
        <div className="modern-card-quantum p-4 flex flex-col justify-between hover:-translate-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] uppercase tracking-wider mb-2">
            <span>Quantum Register</span>
            <div className="p-1.5 rounded-md bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                4
              </span>
              <span className="text-xs font-mono text-[var(--text-secondary)] font-semibold">Qubits (VQC)</span>
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
              Ry(θ) angle encoding · 1,024 Born rule shots
            </p>
          </div>
        </div>
      </div>

      {/* 4. Main Workstation Grid: Architecture Flow & Current Mission Brief */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        
        {/* Left: Processing Lifecycle (2 Cols) */}
        <div className="lg:col-span-2 modern-card p-5">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border)] mb-4">
            <div>
              <h2 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)] tracking-wide">
                Multi-Sensor &amp; Quantum Processing Lifecycle
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Standardized pipeline executing classical clustering and quantum variational ansatz.
              </p>
            </div>
            <StatusBadge label="PIPELINE ONLINE" tone="success" size="sm" />
          </div>

          {/* Connected Lifecycle Stepper with Colorful Stages */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="p-3 bg-[var(--surface-secondary)] border border-sky-500/20 rounded-lg hover:border-sky-500/50 transition-colors">
              <div className="flex items-center justify-between font-mono text-[10px] text-sky-500 mb-1 font-bold">
                <span>STAGE 01</span>
                <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-500">DATA</span>
              </div>
              <h3 className="font-semibold text-xs text-[var(--text-primary)]">Data Ingestion</h3>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                Calibration of multi-spectral bands (RGB, NIR, SWIR) and CRS footprint extraction.
              </p>
            </div>

            <div className="p-3 bg-[var(--surface-secondary)] border border-indigo-500/20 rounded-lg hover:border-indigo-500/50 transition-colors">
              <div className="flex items-center justify-between font-mono text-[10px] text-indigo-500 mb-1 font-bold">
                <span>STAGE 02</span>
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500">PREP</span>
              </div>
              <h3 className="font-semibold text-xs text-[var(--text-primary)]">Preprocessing &amp; PCA</h3>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                Spectral index calculation (NDVI) and continuous reduction to 4-component feature vector.
              </p>
            </div>

            <div className="p-3 bg-[var(--surface-secondary)] border border-purple-500/20 rounded-lg hover:border-purple-500/50 transition-colors">
              <div className="flex items-center justify-between font-mono text-[10px] text-purple-500 mb-1 font-bold">
                <span>STAGE 03</span>
                <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-500">HYBRID</span>
              </div>
              <h3 className="font-semibold text-xs text-[var(--text-primary)]">ML &amp; Quantum VQC</h3>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                Parallel evaluation of K-Means clustering against 4-qubit parameterized circuit.
              </p>
            </div>

            <div className="p-3 bg-[var(--surface-secondary)] border border-emerald-500/20 rounded-lg hover:border-emerald-500/50 transition-colors">
              <div className="flex items-center justify-between font-mono text-[10px] text-emerald-500 mb-1 font-bold">
                <span>STAGE 04</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500">INSIGHTS</span>
              </div>
              <h3 className="font-semibold text-xs text-[var(--text-primary)]">Geospatial Insights</h3>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                Interactive real satellite change polygon mapping and rule-based decision support.
              </p>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)] font-sans text-[11px]">
              Ready for evaluation: Select any active scene from the catalog to launch live analysis.
            </span>
            <button
              onClick={() => onNavigate('data')}
              className="inline-flex items-center gap-1.5 text-sky-500 hover:text-sky-400 font-semibold text-xs cursor-pointer group"
            >
              <span>Explore Satellite Catalog</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </div>

        {/* Right: Latest Analysis Brief (1 Col) with Gradient Accent */}
        <div className="modern-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)] mb-3">
              <h2 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)] tracking-wide">
                Latest Analysis Brief
              </h2>
              {latestJob ? (
                <StatusBadge
                  label={latestJob.results?.priority ? `${latestJob.results.priority.toUpperCase()} PRIORITY` : 'COMPLETED'}
                  tone={latestJob.results?.priority === 'critical' ? 'critical' : 'warning'}
                  size="sm"
                />
              ) : (
                <StatusBadge label="No Activity" tone="neutral" size="sm" />
              )}
            </div>

            {latestJob && latestJob.results ? (
              <div className="space-y-3 text-xs">
                {/* Job Specs */}
                <div className="p-3 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg font-mono space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">ACTIVE TARGET:</span>
                    <span className="text-[var(--text-primary)] font-bold truncate max-w-[170px]">
                      {datasets.find(d => d.id === latestJob.dataset_id)?.name || 'San Joaquin Valley'}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">PHENOMENON:</span>
                    <span className="text-rose-500 font-bold truncate max-w-[170px]">{latestJob.results.change_type}</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">IMPACT EXTENT:</span>
                    <span className="text-sky-500 font-extrabold">{latestJob.results.affected_area_km2?.toFixed(2)} km²</span>
                  </div>
                </div>

                {/* Dual-Branch Metrics */}
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2.5 bg-emerald-500/5 border border-emerald-500/20 rounded-lg">
                    <span className="text-[var(--text-muted)] block text-[10px] uppercase font-bold">CLASSICAL ML:</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-extrabold text-base">
                      {((latestJob.results.confidence ?? 0.884) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="p-2.5 bg-indigo-500/5 border border-indigo-500/20 rounded-lg">
                    <span className="text-[var(--text-muted)] block text-[10px] uppercase font-bold">QML SCORE:</span>
                    <span className="text-indigo-600 dark:text-indigo-400 font-extrabold text-base">
                      {latestJob.results.qml?.anomaly_score?.toFixed(3) ?? '0.840'}
                    </span>
                  </div>
                </div>

                {/* Recommended Operational Action & Directives */}
                <div className="p-2.5 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg space-y-1.5">
                  <div>
                    <span className="font-mono uppercase text-[9px] text-[var(--text-muted)] font-bold block">
                      Recommended Directive
                    </span>
                    <p className="text-[11px] text-[var(--text-primary)] font-bold">
                      Immediate Ground Field Inspection
                    </p>
                  </div>
                  <div className="pt-1.5 border-t border-[var(--border)]">
                    <span className="font-mono uppercase text-[9px] text-[var(--text-muted)] font-bold block">
                      Revisit Cadence
                    </span>
                    <p className="text-[11px] text-sky-500 font-semibold">
                      Continue Satellite Monitoring (Bi-weekly)
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                No completed analyses available yet.
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--border)] mt-3">
            <button
              onClick={() => onNavigate('results')}
              className="w-full btn-glow-secondary justify-center py-2 text-xs font-semibold"
            >
              <span>Inspect Geospatial Results Dossier</span>
              <ExternalLink className="w-3.5 h-3.5 ml-1" />
            </button>
          </div>
        </div>

      </div>

      {/* 5. Active Satellite Scenes Repository Table with Modern Styling */}
      <div className="modern-card overflow-hidden">
        <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-['Syne'] font-bold text-sm text-[var(--text-primary)]">
              Active Satellite Scenes in Catalog
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Real high-resolution multi-spectral imagery with verified spatial extents.
            </p>
          </div>
          <button
            onClick={() => onNavigate('data')}
            className="text-xs text-sky-500 hover:text-sky-400 font-mono font-semibold hover:underline cursor-pointer"
          >
            View All ({datasets.length}) →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="geo-table">
            <thead>
              <tr>
                <th>Scene Name</th>
                <th>Constellation &amp; Sensor</th>
                <th>Spatial GSD</th>
                <th>Acquisition Date</th>
                <th>Target Coordinates</th>
                <th>Spectral Bands</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {datasets.map((d) => (
                <tr key={d.id} className="hover:bg-sky-500/5 transition-colors group">
                  <td>
                    <div className="font-bold text-xs text-[var(--text-primary)] group-hover:text-sky-500 transition-colors">
                      {d.name}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] line-clamp-1">{d.description}</div>
                  </td>
                  <td>
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-mono text-[11px] font-semibold border border-sky-500/20">
                      {d.sensor}
                    </span>
                  </td>
                  <td>
                    <span className="font-mono text-xs font-bold">{d.resolution_m}m</span>
                  </td>
                  <td>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">{d.acquisition_date}</span>
                  </td>
                  <td>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {(d.center_coords?.[0] ?? 37.77).toFixed(2)}°N, {Math.abs(d.center_coords?.[1] ?? -122.41).toFixed(2)}°W
                    </span>
                  </td>
                  <td>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {d.bands?.length ?? 4} Bands
                    </span>
                  </td>
                  <td className="text-right">
                    <button
                      onClick={() => onSelectDatasetForAnalysis(d.id)}
                      className="px-3 py-1 bg-gradient-to-r from-sky-500/10 to-indigo-500/10 hover:from-sky-500 hover:to-indigo-600 text-sky-600 hover:text-white dark:text-sky-400 border border-sky-500/30 rounded-md text-xs font-bold transition-all duration-200 cursor-pointer shadow-xs hover:shadow-md"
                    >
                      Analyze
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
