import React, { useState, useEffect } from 'react';
import { Play, ArrowRight, CheckCircle2, Loader2, Cpu, Database, Activity, RefreshCw, Layers, Compass, Sliders, ShieldCheck, MapPin, Terminal, Sparkles, Orbit } from 'lucide-react';
import { api } from '../services/api';
import { Dataset } from '../types/dataset';
import { AnalysisJob, AnalysisStage } from '../types/analysis';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState } from '../components/ui/LoadingState';
import { AnalysisPipelineFlow } from '../components/AnalysisPipelineFlow';

interface Props {
  selectedDatasetId?: string;
  onNavigateToResults: (jobId: string) => void;
}

export const AnalysisPage: React.FC<Props> = ({ selectedDatasetId, onNavigateToResults }) => {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [currentDatasetId, setCurrentDatasetId] = useState<string>(selectedDatasetId || '');
  const [selectedModel, setSelectedModel] = useState<string>('kmeans_vqc_hybrid');
  const [currentJob, setCurrentJob] = useState<AnalysisJob | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const dList = await api.getDatasets();
        setDatasets(dList);
        if (!currentDatasetId && dList.length > 0) {
          setCurrentDatasetId(dList[0].id);
        }
      } catch (err) {
        console.error('Error loading datasets:', err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  useEffect(() => {
    if (selectedDatasetId) {
      setCurrentDatasetId(selectedDatasetId);
    }
  }, [selectedDatasetId]);

  // Stage auto-advance interval for live demonstrations
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (autoAdvance && currentJob && currentJob.status === 'running' && currentJob.stage !== 'completed') {
      timer = setTimeout(() => {
        handleAdvance();
      }, 1500);
    }
    return () => clearTimeout(timer);
  }, [autoAdvance, currentJob]);

  async function handleStartJob() {
    if (!currentDatasetId) return;
    try {
      const job = await api.startAnalysis(currentDatasetId, selectedModel);
      setCurrentJob(job);
    } catch (err) {
      console.error('Failed to start analysis job:', err);
    }
  }

  async function handleAdvance() {
    if (!currentJob) return;
    setIsAdvancing(true);
    try {
      const updatedJob = await api.advanceJob(currentJob.job_id);
      setCurrentJob({ ...updatedJob });
    } catch (err) {
      console.error('Failed to advance job:', err);
    } finally {
      setIsAdvancing(false);
    }
  }

  if (loading) {
    return <LoadingState message="Configuring analysis runtime environment..." />;
  }

  function getPipelineStageIndex(): number {
    if (!currentJob) return 0;
    if (currentJob.stage === 'completed') return 9;
    if (currentJob.stage === 'change_detection') return 5;
    if (currentJob.stage === 'ai_ml') return 3;
    if (currentJob.stage === 'preprocessing') return 1;
    return 0;
  }

  const pipelineStageIndex = getPipelineStageIndex();
  const currentDataset = datasets.find(d => d.id === currentDatasetId) || datasets[0];

  return (
    <div className="space-y-6">
      {/* 1. Header Toolbar with Radiant Accents */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[var(--border)] gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/30 font-mono text-[10px] font-bold text-purple-500">
              <Cpu className="w-3 h-3 text-purple-500" />
              <span>PIPELINE ORCHESTRATION ENGINE</span>
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">Multi-Stage Automated Workflow</span>
          </div>
          <h1 className="font-['Syne'] font-black text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight">
            AI-Driven Satellite <span className="text-gradient-hero">Analysis &amp; Change Detection Pipeline</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
            Execute classical K-Means spectral clustering and variational quantum circuit (VQC) simulation across multi-spectral satellite imagery.
          </p>
        </div>

        {currentJob?.stage === 'completed' && (
          <button
            onClick={() => onNavigateToResults(currentJob.job_id)}
            className="btn-glow-emerald px-4 py-2 text-xs font-bold shadow-md"
          >
            <span>View Final Results Dossier</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 2. Unified Command Configuration Strip */}
      <div className="modern-card p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
            {/* Target Dataset Selection */}
            <div>
              <label className="block text-[10px] font-mono uppercase font-bold text-[var(--text-muted)] mb-1.5">
                Target Satellite Scene
              </label>
              <select
                value={currentDatasetId}
                onChange={(e) => {
                  setCurrentDatasetId(e.target.value);
                  setCurrentJob(null);
                }}
                disabled={currentJob?.status === 'running' && currentJob?.stage !== 'completed'}
                className="w-full bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 font-sans cursor-pointer disabled:opacity-50 transition-all"
              >
                {datasets.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.sensor} · {d.resolution_m}m)
                  </option>
                ))}
              </select>
            </div>

            {/* Model Architecture */}
            <div>
              <label className="block text-[10px] font-mono uppercase font-bold text-[var(--text-muted)] mb-1.5">
                Analysis Architecture
              </label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={currentJob?.status === 'running' && currentJob?.stage !== 'completed'}
                className="w-full bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 font-mono cursor-pointer disabled:opacity-50 transition-all"
              >
                <option value="kmeans_vqc_hybrid">Hybrid: K-Means Spatial + 4-Qubit VQC</option>
                <option value="kmeans_only">Classical Only: K-Means Clustering</option>
                <option value="vqc_simulation">Quantum Only: Variational Classifier</option>
              </select>
            </div>
          </div>

          {/* Trigger Actions */}
          <div className="flex items-center gap-2.5 pt-1 md:pt-4">
            {!currentJob ? (
              <button
                onClick={handleStartJob}
                className="btn-glow-primary px-5 py-2.5 text-xs font-bold"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Initialize Pipeline</span>
              </button>
            ) : currentJob.stage !== 'completed' ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleAdvance}
                  disabled={isAdvancing}
                  className="btn-glow-primary px-4 py-2 text-xs font-bold"
                >
                  {isAdvancing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  <span>{isAdvancing ? 'Executing Stage...' : 'Advance Stage'}</span>
                </button>

                <button
                  onClick={() => setAutoAdvance(!autoAdvance)}
                  className={`px-3 py-2 text-xs font-mono font-bold rounded-lg border transition-all cursor-pointer ${
                    autoAdvance
                      ? 'bg-sky-500 text-white border-sky-400 shadow-md shadow-sky-500/25'
                      : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Automatically advance pipeline stages for presentation"
                >
                  Auto: {autoAdvance ? 'ON' : 'OFF'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setCurrentJob(null)}
                className="btn-glow-secondary px-4 py-2 text-xs font-bold"
              >
                Reset Runtime
              </button>
            )}
          </div>
        </div>

        {/* Footprint Specifications */}
        {currentDataset && (
          <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-wrap items-center gap-3 text-[11px] font-mono text-[var(--text-secondary)]">
            <span>Constellation: <strong className="text-sky-500">{currentDataset.sensor}</strong></span>
            <span>·</span>
            <span>Spatial GSD: <strong className="text-[var(--text-primary)]">{currentDataset.resolution_m}m</strong></span>
            <span>·</span>
            <span>Acquired: <strong className="text-[var(--text-primary)]">{currentDataset.acquisition_date}</strong></span>
            <span>·</span>
            <span>Datum: <strong className="text-emerald-500">{currentDataset.crs}</strong></span>
          </div>
        )}
      </div>

      {/* 3. Live Execution Terminal & Radiant Progress Bar */}
      {currentJob && (
        <div className="modern-card p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-mono">
              <Terminal className="w-4 h-4 text-sky-500" />
              <span className="text-[var(--text-primary)] font-bold">JOB: {currentJob.job_id}</span>
              <span className="text-slate-400">|</span>
              <StatusBadge
                label={currentJob.stage.toUpperCase()}
                tone={currentJob.status === 'completed' ? 'success' : 'info'}
                size="sm"
              />
            </div>
            <span className="font-mono text-sm font-extrabold text-sky-500 tabular-nums">
              {currentJob.progress}%
            </span>
          </div>

          {/* Glowing Animated Progress Bar */}
          <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden border border-[var(--border)]">
            <div
              className="h-full bg-gradient-to-r from-sky-400 via-indigo-500 to-purple-600 transition-all duration-500 ease-out shimmer-bar"
              style={{ width: `${currentJob.progress}%` }}
            />
          </div>

          {/* Telemetry Log */}
          <div className="p-3 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg font-mono text-[11px] text-[var(--text-secondary)] flex items-center justify-between">
            <span className="truncate font-medium">{currentJob.message}</span>
            {currentJob.status === 'running' && (
              <Loader2 className="w-4 h-4 animate-spin text-sky-500 shrink-0 ml-2" />
            )}
          </div>
        </div>
      )}

      {/* 4. Sequential 9-Stage Pipeline Architecture Flow */}
      <AnalysisPipelineFlow
        currentStageIndex={pipelineStageIndex}
        isJobRunning={currentJob?.status === 'running' && currentJob?.stage !== 'completed'}
        variant="compact"
      />
    </div>
  );
};
