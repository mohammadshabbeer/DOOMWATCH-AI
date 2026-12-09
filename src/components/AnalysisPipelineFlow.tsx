import React from 'react';
import { 
  Database, 
  Layers, 
  Cpu, 
  Activity, 
  MapPin, 
  Compass, 
  CheckCircle2, 
  Loader2, 
  Clock, 
  Scale, 
  Sliders,
  ChevronRight,
  Sparkles
} from 'lucide-react';
import { StatusBadge } from './ui/StatusBadge';

export type PipelineStepStatus = 'completed' | 'processing' | 'pending';

export interface PipelineStep {
  id: string;
  num: string;
  name: string;
  category: string;
  description: string;
  technicalDetails: string;
  icon: React.ReactNode;
  accentColor: string;
}

export const PIPELINE_STEPS: PipelineStep[] = [
  {
    id: 'satellite-data',
    num: '01',
    name: 'Satellite Ingestion',
    category: 'Ingestion',
    description: 'Multi-spectral raster ingestion and CRS georeferencing.',
    technicalDetails: 'Ingests calibrated Top-of-Atmosphere (TOA) spectral bands (RGB, NIR Band 8, SWIR) and validates WGS 84 (EPSG:4326) bounding coordinates.',
    icon: <Database className="w-3.5 h-3.5" />,
    accentColor: 'text-sky-500 bg-sky-500/10 border-sky-500/30'
  },
  {
    id: 'preprocessing',
    num: '02',
    name: 'Radiometry & NDVI',
    category: 'Radiometry',
    description: 'Surface reflectance normalization & NDVI index derivation.',
    technicalDetails: 'Performs atmospheric correction and computes Normalized Difference Vegetation Index (NDVI = (NIR - Red)/(NIR + Red)) with multi-temporal baseline subtraction.',
    icon: <Sliders className="w-3.5 h-3.5" />,
    accentColor: 'text-cyan-500 bg-cyan-500/10 border-cyan-500/30'
  },
  {
    id: 'feature-extraction',
    num: '03',
    name: 'PCA Feature Space',
    category: 'Dimensionality',
    description: 'Orthogonal 4-component PCA subspace projection.',
    technicalDetails: 'Applies Principal Component Analysis (PCA) to compress high-dimensional continuous multi-spectral data into 4 orthogonal eigenvectors capturing >95% cumulative variance.',
    icon: <Layers className="w-3.5 h-3.5" />,
    accentColor: 'text-blue-500 bg-blue-500/10 border-blue-500/30'
  },
  {
    id: 'classical-ml',
    num: '04',
    name: 'Classical K-Means',
    category: 'Baseline',
    description: 'Unsupervised K-Means spatial centroid clustering.',
    technicalDetails: 'Primary operational baseline: groups pixel vectors into k=3 distinct clusters via iterative Euclidean distance minimization in polynomial time O(n·k·d).',
    icon: <Activity className="w-3.5 h-3.5" />,
    accentColor: 'text-indigo-500 bg-indigo-500/10 border-indigo-500/30'
  },
  {
    id: 'change-detection',
    num: '05',
    name: 'Anomaly Mask',
    category: 'Segmentation',
    description: 'Binary change mask derivation via adaptive thresholding.',
    technicalDetails: 'Applies adaptive ΔNDVI thresholding (>0.35) combined with morphological spatial filtering to segregate persistent anomalies from sensor noise.',
    icon: <MapPin className="w-3.5 h-3.5" />,
    accentColor: 'text-rose-500 bg-rose-500/10 border-rose-500/30'
  },
  {
    id: 'experimental-qml',
    num: '06',
    name: 'Quantum VQC Circuit',
    category: 'Research',
    description: '4-Qubit Variational Quantum Circuit (VQC) simulation.',
    technicalDetails: 'Maps 4 normalized PCA components into qubit rotation angles Ry(θ) in Hilbert space, entangles via circular CNOT topology, and simulates statevector collapse over 1,024 shots.',
    icon: <Cpu className="w-3.5 h-3.5" />,
    accentColor: 'text-purple-500 bg-purple-500/10 border-purple-500/30'
  },
  {
    id: 'model-comparison',
    num: '07',
    name: 'AI vs QML Matrix',
    category: 'Evaluation',
    description: 'Empirical parity benchmark & consensus synthesis.',
    technicalDetails: 'Quantifies decision agreement and absolute confidence variance (|ΔConf|) between the classical K-Means baseline and the quantum VQC expectation value.',
    icon: <Scale className="w-3.5 h-3.5" />,
    accentColor: 'text-amber-500 bg-amber-500/10 border-amber-500/30'
  },
  {
    id: 'geospatial-viz',
    num: '08',
    name: 'GIS Vectorization',
    category: 'GIS Layer',
    description: 'Vector polygon generation & interactive GIS rendering.',
    technicalDetails: 'Vectorizes raster anomaly clusters into WGS 84 GeoJSON polygons with Vincenty geodesic area calculation and multi-layer map rendering.',
    icon: <MapPin className="w-3.5 h-3.5" />,
    accentColor: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30'
  },
  {
    id: 'actionable-insight',
    num: '09',
    name: 'Field Directives',
    category: 'Intelligence',
    description: 'Field directives, revisit scheduling & report export.',
    technicalDetails: 'Synthesizes model consensus into priority field inspection directives, satellite revisit protocols, and downloadable GeoJSON/Analyst briefings.',
    icon: <Compass className="w-3.5 h-3.5" />,
    accentColor: 'text-pink-500 bg-pink-500/10 border-pink-500/30'
  }
];

interface Props {
  currentStageIndex: number; // 0 to 9. 9 = all completed
  isJobRunning?: boolean;
  className?: string;
  variant?: 'compact' | 'detailed';
}

export const AnalysisPipelineFlow: React.FC<Props> = ({
  currentStageIndex,
  isJobRunning = false,
  className = '',
  variant = 'compact'
}) => {
  function getStepStatus(index: number): PipelineStepStatus {
    if (index < currentStageIndex) return 'completed';
    if (index === currentStageIndex) {
      return isJobRunning ? 'processing' : 'completed';
    }
    return 'pending';
  }

  return (
    <div className={`modern-card p-5 ${className}`}>
      {/* Header with Colorful Status Indicators */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-[var(--border)] gap-2 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono uppercase text-[10px] text-sky-500 font-bold tracking-wider">
              System Architecture Flow
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-xs font-['Syne'] font-extrabold text-[var(--text-primary)]">
              9-Stage Satellite-to-Decision Pipeline
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Transparent execution tracing from multi-spectral ingestion through classical ML, quantum benchmarking, and GIS polygonization.
          </p>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-[10px] font-mono text-[var(--text-muted)] shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
            <span className="font-bold text-emerald-600 dark:text-emerald-400">Completed</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
            <span className="font-bold text-sky-500">Processing</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700" />
            <span>Pending</span>
          </div>
        </div>
      </div>

      {/* Grid of Steps with Colorful Cards & Hover Lift */}
      {variant === 'compact' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5">
          {PIPELINE_STEPS.map((step, idx) => {
            const status = getStepStatus(idx);
            return (
              <div
                key={step.id}
                className={`p-2.5 rounded-lg border transition-all duration-200 flex flex-col justify-between relative group hover:-translate-y-1 ${
                  status === 'processing'
                    ? 'bg-gradient-to-b from-sky-500/15 to-indigo-500/10 border-sky-500 shadow-md ring-2 ring-sky-500/30'
                    : status === 'completed'
                    ? 'bg-gradient-to-b from-emerald-500/10 to-transparent border-emerald-500/40 shadow-xs'
                    : 'bg-[var(--surface-secondary)]/60 border-[var(--border)] opacity-60 hover:opacity-100'
                }`}
                title={`${step.name} (${step.category}): ${step.technicalDetails}`}
              >
                {/* Step num + Status dot */}
                <div className="flex items-center justify-between text-[9px] font-mono mb-1.5">
                  <span className="font-bold text-slate-400 group-hover:text-sky-500 transition-colors">{step.num}</span>
                  {status === 'completed' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  )}
                  {status === 'processing' && (
                    <Loader2 className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0" />
                  )}
                  {status === 'pending' && (
                    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                </div>

                {/* Step Name */}
                <div className="text-[11px] font-bold text-[var(--text-primary)] leading-tight my-1 truncate group-hover:text-sky-500 transition-colors">
                  {step.name}
                </div>

                {/* Category & Status badge */}
                <div className="flex items-center justify-between text-[9px] font-mono mt-1 pt-1.5 border-t border-[var(--border)]">
                  <span className="text-[var(--text-secondary)] font-semibold truncate">{step.category}</span>
                  <span className={`text-[8px] uppercase font-extrabold ${
                    status === 'completed' ? 'text-emerald-500' : status === 'processing' ? 'text-sky-500 animate-pulse' : 'text-slate-400'
                  }`}>
                    {status === 'completed' ? 'Done' : status === 'processing' ? 'Active' : 'Wait'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Detailed View */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {PIPELINE_STEPS.map((step, idx) => {
            const status = getStepStatus(idx);
            return (
              <div
                key={step.id}
                className={`p-3.5 rounded-lg border transition-all duration-200 hover:-translate-y-1 ${
                  status === 'processing'
                    ? 'bg-gradient-to-br from-sky-500/15 via-indigo-500/10 to-transparent border-sky-500 shadow-md ring-2 ring-sky-500/30'
                    : status === 'completed'
                    ? 'bg-gradient-to-br from-emerald-500/10 to-transparent border-emerald-500/40 shadow-xs'
                    : 'bg-[var(--surface)] border-[var(--border)] opacity-70 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                    <span className="font-bold text-sky-500">{step.num}</span>
                    <span>·</span>
                    <span className="uppercase text-[var(--text-secondary)] font-bold">{step.category}</span>
                  </div>
                  <StatusBadge
                    label={status === 'completed' ? 'COMPLETED' : status === 'processing' ? 'PROCESSING' : 'PENDING'}
                    tone={status === 'completed' ? 'success' : status === 'processing' ? 'info' : 'neutral'}
                    size="sm"
                    dot={status === 'processing'}
                  />
                </div>

                <div className="flex items-center gap-2 mb-1.5">
                  <div className={`p-1.5 rounded-md ${step.accentColor}`}>
                    {step.icon}
                  </div>
                  <h4 className="font-['Syne'] font-bold text-xs text-[var(--text-primary)]">
                    {step.name}
                  </h4>
                </div>

                <p className="text-[11px] text-[var(--text-secondary)] mb-2 leading-relaxed">
                  {step.description}
                </p>

                <div className="pt-2 border-t border-[var(--border)] text-[10px] font-mono text-[var(--text-muted)] leading-normal">
                  {step.technicalDetails}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
