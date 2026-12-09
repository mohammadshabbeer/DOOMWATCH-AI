import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Filter,
  Globe,
  ImageOff,
  Info,
  Layers,
  Loader2,
  MapPin,
  Play,
  Radio,
  RefreshCw,
  Satellite,
  Save,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  FloodAnalysisRecord,
  FloodRegionPreset,
  SatelliteSceneObservation,
  SceneFloodAnalysisResult,
  SceneProcessingStatus,
} from '../types/flood';
import { FLOOD_MONITORING_REGIONS } from '../data/floodRegions';
import { floodApi, PlatformConnectorStatus } from '../services/floodApi';
import { SceneFloodMapPreview } from '../components/SceneFloodMapPreview';
import { useAuth } from '../context/AuthContext';

interface SatelliteMonitorPageProps {
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (region: FloodRegionPreset) => void;
  scenes: SatelliteSceneObservation[];
  onScenesLoaded: (scenes: SatelliteSceneObservation[]) => void;
  connectorStatus: PlatformConnectorStatus | null;
  onAnalysisComplete: (record: FloodAnalysisRecord) => void;
  onViewOnMap: (id: string) => void;
  onOpenImpactRisk: (id: string) => void;
  onProceedToManualUpload: (params: {
    regionName: string;
    lat: number;
    lon: number;
    bbox: [number, number, number, number];
    beforeDate?: string;
    afterDate?: string;
    sensorSource: string;
  }) => void;
}

const PROCESSING_STAGES = [
  '1/4 Validating AOI coordinates & satellite footprint intersection...',
  '2/4 Verifying calibrated Copernicus Sentinel-1 RTC assets...',
  '3/4 Retrieving Float32 backscatter & JRC permanent-water reference...',
  '4/4 Running Lee 3×3 speckle filter, Otsu/Log-Ratio detection & GeoJSON extraction...',
];

export const SatelliteMonitorPage: React.FC<SatelliteMonitorPageProps> = ({
  selectedRegion,
  onSelectRegion,
  scenes,
  onScenesLoaded,
  connectorStatus,
  onAnalysisComplete,
  onViewOnMap,
  onOpenImpactRisk,
  onProceedToManualUpload,
}) => {
  const { user, signInWithGoogle } = useAuth();

  // Retrieval Query State
  const [collection, setCollection] = useState<'sentinel-1-rtc' | 'sentinel-2-l2a'>('sentinel-1-rtc');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date(Date.now() - 120 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [maxCloud, setMaxCloud] = useState(30);

  const [geoQuery, setGeoQuery] = useState('');
  const [geocoding, setGeocoding] = useState(false);
  const [customRegionLabel, setCustomRegionLabel] = useState(selectedRegion.name);
  const [lat, setLat] = useState(selectedRegion.lat);
  const [lon, setLon] = useState(selectedRegion.lon);
  const [bbox, setBbox] = useState<[number, number, number, number]>(selectedRegion.bbox);

  // Sync local AOI when global selectedRegion changes
  useEffect(() => {
    setCustomRegionLabel(`${selectedRegion.name} (${selectedRegion.stateDistrict}, ${selectedRegion.country})`);
    setLat(selectedRegion.lat);
    setLon(selectedRegion.lon);
    setBbox(selectedRegion.bbox);
  }, [selectedRegion.code]);

  // Filters for retrieved scenes
  const [orbitFilter, setOrbitFilter] = useState<'ALL' | 'ascending' | 'descending'>('ALL');
  const [polFilter, setPolFilter] = useState<'ALL' | 'VV' | 'VH' | 'VV / VH'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'available' | 'analysed' | 'not_analysed' | 'unavailable'>('ALL');

  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<{ source: string; retrievedAt: string; availability: string } | null>(null);

  // Track failed preview images so we NEVER show broken black rectangles
  const [brokenPreviews, setBrokenPreviews] = useState<Record<string, boolean>>({});
  const [loadedPreviews, setLoadedPreviews] = useState<Record<string, boolean>>({});

  // Selected Scene & Functional SAR Processing State
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [baselineSceneId, setBaselineSceneId] = useState<string>('');
  const [sensitivity, setSensitivity] = useState(1.0);
  const [applyPermanentWaterMask, setApplyPermanentWaterMask] = useState(true);

  const [processingSceneId, setProcessingSceneId] = useState<string | null>(null);
  const [stageIndex, setStageIndex] = useState(0);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [sceneStatuses, setSceneStatuses] = useState<Record<string, SceneProcessingStatus>>({});
  const [analysisResultsByScene, setAnalysisResultsByScene] = useState<Record<string, SceneFloodAnalysisResult>>({});
  const [activeResult, setActiveResult] = useState<SceneFloodAnalysisResult | null>(null);
  const [activeAnalysisRecord, setActiveAnalysisRecord] = useState<FloodAnalysisRecord | null>(null);
  const [savingRecord, setSavingRecord] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const resultPanelRef = useRef<HTMLDivElement | null>(null);

  const selectedScene = useMemo(
    () => scenes.find((s) => s.id === selectedSceneId) || scenes[0] || null,
    [scenes, selectedSceneId]
  );

  // Candidate baseline scenes (earlier Sentinel-1 SAR passes different from selected scene)
  const baselineCandidates = useMemo(() => {
    if (!selectedScene) return [];
    return scenes.filter(
      (s) =>
        s.id !== selectedScene.id &&
        s.sensorType === 'SAR' &&
        s.availabilityStatus !== 'unavailable'
    );
  }, [scenes, selectedScene]);

  const filteredScenes = useMemo(() => {
    return scenes.filter((scene) => {
      if (orbitFilter !== 'ALL' && (scene.orbitDirection || '').toLowerCase() !== orbitFilter) {
        return false;
      }
      if (polFilter !== 'ALL') {
        const pol = (scene.polarization || '').toUpperCase();
        if (polFilter === 'VV / VH') {
          if (!pol.includes('VV') || !pol.includes('VH')) return false;
        } else if (!pol.includes(polFilter)) {
          return false;
        }
      }
      const proc = sceneStatuses[scene.id] || scene.processingStatus || 'not_analysed';
      if (statusFilter === 'available' && scene.availabilityStatus === 'unavailable') return false;
      if (statusFilter === 'unavailable' && scene.availabilityStatus !== 'unavailable') return false;
      if (statusFilter === 'analysed' && proc !== 'completed' && proc !== 'no_significant_water') return false;
      if (statusFilter === 'not_analysed' && proc !== 'not_analysed') return false;
      return true;
    });
  }, [scenes, orbitFilter, polFilter, statusFilter, sceneStatuses]);

  const handlePresetPick = (r: FloodRegionPreset) => {
    onSelectRegion(r);
    setCustomRegionLabel(`${r.name} (${r.stateDistrict}, ${r.country})`);
    setLat(r.lat);
    setLon(r.lon);
    setBbox(r.bbox);
  };

  const handleGeocode = async () => {
    const q = geoQuery.trim();
    if (q.length < 2) return;
    setGeocoding(true);
    setSearchError(null);
    try {
      const res = await floodApi.geocode(q);
      if (res.results.length > 0) {
        const hit = res.results[0];
        setCustomRegionLabel(hit.displayName.split(',').slice(0, 3).join(', '));
        setLat(hit.lat);
        setLon(hit.lon);
        setBbox(hit.bbox || [hit.lon - 0.14, hit.lat - 0.14, hit.lon + 0.14, hit.lat + 0.14]);
      } else {
        setSearchError('No geographic area matched that search query.');
      }
    } catch (err: any) {
      setSearchError(err?.message || 'Geographic lookup service unavailable.');
    } finally {
      setGeocoding(false);
    }
  };

  const handleRetrieve = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearching(true);
    setSearchError(null);
    setBrokenPreviews({});
    setLoadedPreviews({});
    try {
      const res = await floodApi.searchSatelliteScenes({
        lat,
        lon,
        aoiBbox: bbox,
        radiusDeg: 0.16,
        startDate,
        endDate,
        collection,
        maxCloud,
        regionName: customRegionLabel,
      });
      onScenesLoaded(res.scenes);
      if (res.scenes.length > 0) {
        setSelectedSceneId(res.scenes[0].id);
        setBaselineSceneId('');
      }
      setLastMeta({
        source: res.source,
        retrievedAt: res.retrievedAt,
        availability: res.availability,
      });
    } catch (err: any) {
      setSearchError(
        err?.message ||
          'Satellite STAC API retrieval failed. Manual GeoTIFF/PNG upload remains available in the Upload tab.'
      );
    } finally {
      setSearching(false);
    }
  };

  // REAL End-to-End Scene Processing Workflow (AOI Validation -> Asset Check -> Calibrated SAR Backscatter -> Permanent Water Mask -> GeoJSON)
  const executeSceneAnalysis = async (
    targetScene: SatelliteSceneObservation,
    opts?: { baselineId?: string | null }
  ) => {
    setSelectedSceneId(targetScene.id);
    setProcessingSceneId(targetScene.id);
    setProcessingError(null);
    setSaveFeedback(null);
    setStageIndex(0);
    setSceneStatuses((prev) => ({ ...prev, [targetScene.id]: 'processing' }));

    const timer = window.setInterval(() => {
      setStageIndex((prev) => Math.min(PROCESSING_STAGES.length - 1, prev + 1));
    }, 1100);

    try {
      const effectiveBaseline =
        opts?.baselineId !== undefined ? opts.baselineId : baselineSceneId || null;

      const response = await floodApi.analyzeSatelliteScene({
        sceneId: targetScene.id,
        collection: targetScene.collection,
        sceneBbox: targetScene.bbox,
        aoiBbox: bbox,
        aoiName: customRegionLabel,
        baselineSceneId: effectiveBaseline && effectiveBaseline !== targetScene.id ? effectiveBaseline : null,
        method: effectiveBaseline ? 'sar_log_ratio' : 'sar_backscatter_otsu',
        sensitivity,
        applyPermanentWaterMask,
      });

      const { result, analysisRecord } = response;
      setActiveResult(result);
      setActiveAnalysisRecord(analysisRecord);
      setAnalysisResultsByScene((prev) => ({ ...prev, [targetScene.id]: result }));

      const nextStatus: SceneProcessingStatus =
        result.status === 'completed'
          ? 'completed'
          : result.status === 'no_significant_water'
          ? 'no_significant_water'
          : result.status === 'failed'
          ? 'failed'
          : 'analysis_unavailable';
      setSceneStatuses((prev) => ({ ...prev, [targetScene.id]: nextStatus }));

      if (analysisRecord) {
        onAnalysisComplete(analysisRecord);
        if (result.savedToDatabase) {
          setSaveFeedback('Analysis archived automatically to persistent Cloud SQL storage.');
        }
      }

      setTimeout(() => {
        resultPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err: any) {
      const msg = err?.message || 'Sentinel-1 SAR processing failed due to a network or server error.';
      setProcessingError(msg);
      setSceneStatuses((prev) => ({ ...prev, [targetScene.id]: 'failed' }));
    } finally {
      window.clearInterval(timer);
      setProcessingSceneId(null);
    }
  };

  const handleSaveAnalysisManually = async () => {
    if (!activeAnalysisRecord || savingRecord) return;
    if (!user) {
      signInWithGoogle();
      return;
    }
    setSavingRecord(true);
    setSaveFeedback(null);
    try {
      const saved = await floodApi.saveAnalysis(activeAnalysisRecord);
      onAnalysisComplete(saved.analysis);
      setActiveAnalysisRecord(saved.analysis);
      setActiveResult((prev) => (prev ? { ...prev, savedToDatabase: true } : prev));
      setSaveFeedback(`Saved permanently as ${saved.analysis.id} in Cloud SQL archive.`);
    } catch (err: any) {
      setSaveFeedback(`Unable to archive: ${err?.message || 'server error'}`);
    } finally {
      setSavingRecord(false);
    }
  };

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* 1. Query & AOI Controls */}
      <section className="dw-panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Satellite className="w-4 h-4 text-[#06B6D4]" />
              <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                Copernicus Sentinel-1 SAR RTC &amp; Sentinel-2 Scene Retrieval
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Retrieves calibrated, terrain-corrected Sentinel-1 C-Band SAR (RTC) passes with verified quicklooks and
              server-side Float32 backscatter flood extraction.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-2.5 py-1 rounded">
            Copernicus STAC · Calibrated RTC
          </span>
        </div>

        {/* Basin Quick-Select */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-mono text-[var(--text-muted)] mr-1">Basins:</span>
          {FLOOD_MONITORING_REGIONS.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => handlePresetPick(r)}
              className={`px-2.5 py-1 rounded text-xs border cursor-pointer transition-colors whitespace-nowrap ${
                selectedRegion.code === r.code
                  ? 'bg-[#0d3b2e] border-[#10B981] text-white'
                  : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              {r.country} · {r.name.split(' ')[0]}
            </button>
          ))}
        </div>

        <form onSubmit={handleRetrieve} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 space-y-1">
              <label className="text-xs text-[var(--text-muted)] block">
                Country, State, District or River Basin Search
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={geoQuery}
                  onChange={(e) => setGeoQuery(e.target.value)}
                  placeholder="e.g., Sylhet Bangladesh, Patna Bihar, Valencia..."
                  className="flex-1 px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={handleGeocode}
                  disabled={geocoding}
                  className="dw-btn-secondary px-3 py-2 text-xs"
                  title="Search region coordinates"
                >
                  {geocoding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <label className="md:col-span-4 space-y-1">
              <span className="text-xs text-[var(--text-muted)] block">Satellite Sensor Collection</span>
              <select
                value={collection}
                onChange={(e) => setCollection(e.target.value as 'sentinel-1-rtc' | 'sentinel-2-l2a')}
                className="w-full px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              >
                <option value="sentinel-1-rtc">Primary: Sentinel-1 SAR RTC (10m Calibrated All-Weather)</option>
                <option value="sentinel-2-l2a">Secondary: Sentinel-2 L2A Optical (10m Surface Reflectance)</option>
              </select>
            </label>

            <div className="md:col-span-3 space-y-1">
              <span className="text-xs text-[var(--text-muted)] block">Active AOI Bounding Box</span>
              <div
                className="px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs font-mono text-[#06B6D4] truncate tabular-nums"
                title={`[${bbox.map((n) => n.toFixed(4)).join(', ')}]`}
              >
                {lat.toFixed(3)}°, {lon.toFixed(3)}° · {customRegionLabel.split('(')[0].trim()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-3 space-y-1">
              <span className="text-xs text-[var(--text-muted)] block">Start Date</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              />
            </label>

            <label className="md:col-span-3 space-y-1">
              <span className="text-xs text-[var(--text-muted)] block">End Date</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              />
            </label>

            <label className="md:col-span-3 space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-muted)]">Max Cloud (Sentinel-2)</span>
                <span className="font-mono text-[#06B6D4]">
                  {collection === 'sentinel-1-rtc' ? 'N/A (All-Weather SAR)' : `${maxCloud}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={maxCloud}
                disabled={collection === 'sentinel-1-rtc'}
                onChange={(e) => setMaxCloud(Number(e.target.value))}
                className="w-full accent-[#10B981]"
              />
            </label>

            <div className="md:col-span-3">
              <button type="submit" disabled={searching} className="dw-btn-primary w-full py-2 text-xs">
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Satellite className="w-4 h-4" />}
                <span>{searching ? 'Retrieving Passes...' : 'Retrieve Satellite Passes'}</span>
              </button>
            </div>
          </div>
        </form>

        {searchError && (
          <div className="p-3 rounded-md bg-[#DC2626]/10 border border-[#DC2626]/35 text-xs text-[#FCA5A5] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span>{searchError}</span>
          </div>
        )}
      </section>

      {/* 2. Selected Scene SAR Processing Controls Bar */}
      {scenes.length > 0 && selectedScene && (
        <section className="dw-panel p-4 space-y-3 border-[#06B6D4]/30">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="text-[#06B6D4] uppercase font-semibold">Selected Scene for Flood Engine</span>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="text-[var(--text-primary)] truncate">{selectedScene.id}</span>
              </div>
              <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-3">
                <span>
                  AOI: <strong className="text-[var(--text-primary)]">{customRegionLabel.split('(')[0].trim()}</strong>
                </span>
                <span className="font-mono tabular-nums">
                  Overlap: <strong className="text-[#22C55E]">{selectedScene.aoiOverlapPct ?? 'Check'}%</strong>
                </span>
                <span>
                  Acquisition: <strong className="text-[var(--text-primary)]">{selectedScene.datetime.slice(0, 16).replace('T', ' ')}Z</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={Boolean(processingSceneId)}
                onClick={() => executeSceneAnalysis(selectedScene)}
                className="dw-btn-primary px-4 py-2 text-xs whitespace-nowrap"
              >
                {processingSceneId === selectedScene.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {processingSceneId === selectedScene.id ? 'Processing SAR...' : 'Analyse Selected Scene'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onProceedToManualUpload({
                    regionName: customRegionLabel,
                    lat,
                    lon,
                    bbox,
                    afterDate: selectedScene.datetime.slice(0, 10),
                    sensorSource: `${selectedScene.satellite} (${selectedScene.id})`,
                  })
                }
                className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
                title="Prefill this scene's AOI & date into Manual GeoTIFF Upload"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Manual GeoTIFF</span>
              </button>
            </div>
          </div>

          {/* Processing Options Row: Optional 2-date Baseline Comparison + Permanent Water Mask + Sensitivity */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-[var(--border)] items-center text-xs">
            <label className="md:col-span-5 flex items-center gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Baseline Scene (2-Date Change):</span>
              <select
                value={baselineSceneId}
                onChange={(e) => setBaselineSceneId(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-[11px] font-mono text-[var(--text-primary)]"
              >
                <option value="">None (Single-Date Calibrated RTC Otsu + JRC Mask)</option>
                {baselineCandidates.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.datetime.slice(0, 10)} · {b.orbitDirection || 'SAR'} · {b.id.slice(0, 28)}…
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-4 flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
              <span className="text-[var(--text-muted)] shrink-0">Sensitivity:</span>
              <input
                type="range"
                min={0.75}
                max={1.25}
                step={0.05}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                className="flex-1 accent-[#10B981]"
              />
              <span className="font-mono text-[#06B6D4] w-10 text-right tabular-nums">{sensitivity.toFixed(2)}×</span>
            </label>

            <label className="md:col-span-3 flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyPermanentWaterMask}
                onChange={(e) => setApplyPermanentWaterMask(e.target.checked)}
                className="accent-[#10B981] rounded"
              />
              <span className="text-[var(--text-secondary)]">Mask Permanent Water (JRC)</span>
            </label>
          </div>

          {/* Live Processing Progress Bar */}
          {processingSceneId && (
            <div className="p-3 rounded-md bg-[var(--background)] border border-[#06B6D4]/40 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[#06B6D4] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {PROCESSING_STAGES[stageIndex]}
                </span>
                <span className="text-[var(--text-muted)] tabular-nums">
                  Step {stageIndex + 1} / {PROCESSING_STAGES.length}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                <div
                  className="h-full bg-[#06B6D4] transition-all duration-300"
                  style={{ width: `${Math.round(((stageIndex + 1) / PROCESSING_STAGES.length) * 92)}%` }}
                />
              </div>
            </div>
          )}

          {/* Processing Error + Retry */}
          {processingError && (
            <div className="p-3 rounded-md bg-[#DC2626]/10 border border-[#DC2626]/40 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FCA5A5]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{processingError}</span>
              </div>
              <button
                type="button"
                onClick={() => executeSceneAnalysis(selectedScene)}
                className="dw-btn-secondary px-2.5 py-1 text-xs"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry Analysis</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. Completed / Returned Scene Analysis Result Panel */}
      {activeResult && (
        <div ref={resultPanelRef} className="space-y-4">
          <section className="dw-panel p-5 space-y-4 border-[#06B6D4]/40">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span
                    className={`px-2 py-0.5 rounded border font-semibold ${
                      activeResult.status === 'completed'
                        ? 'border-[#06B6D4]/50 bg-[#06B6D4]/15 text-[#67E8F9]'
                        : activeResult.status === 'no_significant_water'
                        ? 'border-[#22C55E]/50 bg-[#22C55E]/15 text-[#86EFAC]'
                        : 'border-[#F97316]/50 bg-[#F97316]/15 text-[#FDBA74]'
                    }`}
                  >
                    {activeResult.detectionStatusLabel}
                  </span>
                  <span className="text-[var(--text-muted)]">{activeResult.analysisId}</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-secondary)]">
                    Acquired {activeResult.acquisitionTimestamp.replace('T', ' ').slice(0, 16)}Z
                  </span>
                  {activeResult.baselineTimestamp && (
                    <>
                      <span className="text-[var(--text-muted)]">vs</span>
                      <span className="text-[#10B981]">
                        Baseline {activeResult.baselineTimestamp.slice(0, 10)}
                      </span>
                    </>
                  )}
                </div>

                <h3 className="font-display font-bold text-base sm:text-lg text-[var(--text-primary)]">
                  {activeResult.aoiName} — {activeResult.platform} ({activeResult.productType})
                </h3>
                <div className="text-xs text-[var(--text-muted)] font-mono flex flex-wrap gap-x-4 gap-y-1">
                  <span>Scene: {activeResult.sceneId}</span>
                  <span>
                    AOI Center: {activeResult.aoiCenter.lat.toFixed(4)}°, {activeResult.aoiCenter.lon.toFixed(4)}°
                  </span>
                  <span>Method: {activeResult.methodUsed}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeAnalysisRecord && (
                  <>
                    <button
                      type="button"
                      onClick={() => onViewOnMap(activeAnalysisRecord.id)}
                      className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#06B6D4]" />
                      <span>Open in Full GIS Map</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenImpactRisk(activeAnalysisRecord.id)}
                      className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#10B981]" />
                      <span>Impact Assessment</span>
                    </button>
                    {!activeResult.savedToDatabase && (
                      <button
                        type="button"
                        onClick={handleSaveAnalysisManually}
                        disabled={savingRecord}
                        className="dw-btn-primary px-3 py-2 text-xs whitespace-nowrap"
                      >
                        {savingRecord ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{user ? 'Save to Archive' : 'Sign In to Save'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Honest Status Message */}
            <div
              className={`p-3 rounded-md border text-xs leading-relaxed flex items-start gap-2 ${
                activeResult.status === 'completed' || activeResult.status === 'no_significant_water'
                  ? 'bg-[#06B6D4]/8 border-[#06B6D4]/30 text-[var(--text-secondary)]'
                  : 'bg-[#F97316]/10 border-[#F97316]/35 text-[#FED7AA]'
              }`}
            >
              {activeResult.status === 'completed' || activeResult.status === 'no_significant_water' ? (
                <CheckCircle2 className="w-4 h-4 text-[#06B6D4] shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
              )}
              <span>{activeResult.statusMessage}</span>
            </div>

            {saveFeedback && (
              <div className="px-3 py-2 rounded bg-[#22C55E]/10 border border-[#22C55E]/30 text-xs text-[#86EFAC]">
                {saveFeedback}
              </div>
            )}

            {/* Quantitative SAR Metrics (Only when real processing succeeded) */}
            {activeResult.metrics && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-3 rounded bg-[var(--background)] border border-[#06B6D4]/40">
                  <div className="text-[11px] text-[var(--text-muted)]">Observed New Water</div>
                  <div className="font-mono text-lg font-bold text-[#06B6D4] mt-0.5 tabular-nums">
                    {activeResult.metrics.observedFloodAreaKm2.toFixed(2)} km²
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                    {activeResult.metrics.observedFloodAreaHa.toLocaleString()} ha · {activeResult.metrics.observedFloodPct}%
                  </div>
                </div>

                <div className="p-3 rounded bg-[var(--background)] border border-[#2563EB]/40">
                  <div className="text-[11px] text-[var(--text-muted)]">Permanent Water Masked</div>
                  <div className="font-mono text-lg font-bold text-[#60A5FA] mt-0.5 tabular-nums">
                    {activeResult.metrics.permanentWaterAreaKm2.toFixed(2)} km²
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                    {activeResult.metrics.permanentWaterAreaHa.toLocaleString()} ha · {activeResult.metrics.permanentWaterPct}%
                  </div>
                </div>

                <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Total Surface Water</div>
                  <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {activeResult.metrics.totalWaterAreaKm2.toFixed(2)} km²
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                    {activeResult.metrics.totalWaterAreaHa.toLocaleString()} ha ({activeResult.metrics.totalWaterPct}%)
                  </div>
                </div>

                <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-muted)]">SAR Threshold</div>
                  <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {activeResult.metrics.thresholdDb !== null ? `${activeResult.metrics.thresholdDb} dB` : 'N/A'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">
                    Valid pixels: {activeResult.metrics.validPixelPct}%
                  </div>
                </div>

                <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Water / Land Contrast</div>
                  <div className="font-mono text-lg font-bold text-[#22C55E] mt-0.5 tabular-nums">
                    {activeResult.metrics.backscatterSeparationDb !== null
                      ? `${activeResult.metrics.backscatterSeparationDb} dB`
                      : 'N/A'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                    {activeResult.metrics.waterMeanDb !== null
                      ? `${activeResult.metrics.waterMeanDb} vs ${activeResult.metrics.landMeanDb} dB`
                      : 'No water cluster'}
                  </div>
                </div>

                <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Signal Separation</div>
                  <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {activeResult.metrics.signalConfidence !== null
                      ? `${Math.round(activeResult.metrics.signalConfidence * 100)}%`
                      : 'N/A'}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Signal ≠ ground truth</div>
                </div>
              </div>
            )}

            {/* Map Overlay Preview + Processed SAR Output Rasters */}
            {activeResult.extentGeoJson && (
              <SceneFloodMapPreview
                result={activeResult}
                onOpenFullMap={activeAnalysisRecord ? () => onViewOnMap(activeAnalysisRecord.id) : undefined}
              />
            )}

            {activeResult.images.sarBackscatterUrl && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    title: 'A. CALIBRATED SAR BACKSCATTER (dB)',
                    sub: `${activeResult.polarization || 'VV'} · Lee 3×3 Filtered`,
                    url: activeResult.images.sarBackscatterUrl,
                  },
                  {
                    title: 'B. OBSERVED WATER & PERMANENT MASK',
                    sub: 'Cyan = Observed · Blue = Permanent',
                    url: activeResult.images.floodMaskUrl,
                  },
                  {
                    title: activeResult.baselineSceneId
                      ? 'C. DUAL-DATE BACKSCATTER CHANGE'
                      : 'C. BACKSCATTER ANOMALY BELOW THRESHOLD',
                    sub: activeResult.metrics?.thresholdDb
                      ? `Threshold ${activeResult.metrics.thresholdDb} dB`
                      : 'SAR Anomaly',
                    url: activeResult.images.differenceUrl,
                  },
                ].map((panel) => (
                  <div
                    key={panel.title}
                    className="rounded-md border border-[var(--border)] bg-[var(--background)] overflow-hidden"
                  >
                    <div className="px-3 py-2 border-b border-[var(--border)] flex justify-between text-[10px] font-mono">
                      <span className="font-semibold text-[var(--text-primary)]">{panel.title}</span>
                      <span className="text-[#06B6D4]">{panel.sub}</span>
                    </div>
                    <div className="aspect-[4/3] bg-[#0c1211] overflow-hidden flex items-center justify-center">
                      {panel.url ? (
                        <img src={panel.url} alt={panel.title} className="w-full h-full object-contain" />
                      ) : (
                        <span className="text-xs font-mono text-[var(--text-muted)]">Raster unavailable</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pipeline Audit Steps + Limitations & Quality Warnings */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div className="font-mono text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                  Processing Pipeline Execution Log
                </div>
                <ul className="space-y-1.5">
                  {activeResult.pipelineSteps.map((st, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${
                          st.status === 'completed'
                            ? 'bg-[#22C55E]'
                            : st.status === 'skipped'
                            ? 'bg-[#EAB308]'
                            : 'bg-[#DC2626]'
                        }`}
                      />
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">{st.step}: </span>
                        <span className="text-[var(--text-secondary)]">{st.detail}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div className="font-mono text-[10px] uppercase text-[#EAB308] font-semibold">
                  Quality Warnings, Permanent-Water Accounting &amp; Limitations
                </div>
                {activeResult.qualityWarnings.length > 0 && (
                  <ul className="space-y-1 text-[#FDE68A]">
                    {activeResult.qualityWarnings.map((w, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#EAB308]" />
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="space-y-1 text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                  {activeResult.limitations.map((lim, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#06B6D4]" />
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* 4. Scene Filters Bar */}
      {scenes.length > 0 && (
        <section className="dw-panel p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-muted)]">
              <Filter className="w-3.5 h-3.5 text-[#06B6D4]" />
              Filter Passes ({filteredScenes.length}/{scenes.length}):
            </span>

            <select
              value={orbitFilter}
              onChange={(e) => setOrbitFilter(e.target.value as any)}
              className="px-2 py-1 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              aria-label="Filter by orbit direction"
            >
              <option value="ALL">Orbit: All</option>
              <option value="descending">Orbit: Descending</option>
              <option value="ascending">Orbit: Ascending</option>
            </select>

            <select
              value={polFilter}
              onChange={(e) => setPolFilter(e.target.value as any)}
              className="px-2 py-1 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              aria-label="Filter by polarization"
            >
              <option value="ALL">Polarization: All</option>
              <option value="VV / VH">Dual-Pol (VV / VH)</option>
              <option value="VV">VV</option>
              <option value="VH">VH</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2 py-1 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              aria-label="Filter by status"
            >
              <option value="ALL">Status: All</option>
              <option value="available">Available Assets</option>
              <option value="analysed">Analysed</option>
              <option value="not_analysed">Not Analysed</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </div>

          {lastMeta && (
            <div className="font-mono text-[11px] text-[var(--text-muted)]">
              {lastMeta.source} · {lastMeta.retrievedAt.replace('T', ' ').slice(0, 16)}Z
            </div>
          )}
        </section>
      )}

      {/* 5. Retrieved Satellite Scenes Grid (Larger Verified Previews + Functional Flood Engine Workflow) */}
      {scenes.length === 0 ? (
        <div className="dw-panel p-8 text-center space-y-2.5">
          <Radio className="w-7 h-7 text-[#06B6D4] mx-auto" />
          <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            {lastMeta
              ? 'No satellite passes matched this window'
              : 'Retrieve live Copernicus Sentinel-1 SAR RTC passes'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-lg mx-auto">
            Select a river basin and date range above, then click <strong>Retrieve Satellite Passes</strong> to inspect
            verified SAR quicklooks and run real backscatter flood detection.
          </p>
          <button
            type="button"
            onClick={() => handleRetrieve()}
            disabled={searching}
            className="dw-btn-primary mx-auto mt-1 px-4 py-2 text-xs"
          >
            {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Satellite className="w-3.5 h-3.5" />}
            <span>Retrieve Passes for {selectedRegion.name.split('—')[0].trim()}</span>
          </button>
        </div>
      ) : filteredScenes.length === 0 ? (
        <div className="dw-panel p-6 text-center text-xs text-[var(--text-muted)]">
          No scenes match the current orbit, polarization, or status filters. Reset filters to view all {scenes.length}{' '}
          retrieved passes.
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredScenes.map((scene) => {
            const isSelected = selectedScene?.id === scene.id;
            const isProcessing = processingSceneId === scene.id;
            const procStatus = sceneStatuses[scene.id] || scene.processingStatus || 'not_analysed';
            const sceneResult = analysisResultsByScene[scene.id];
            const showPreviewImg =
              Boolean(scene.previewUrl) && scene.previewAvailable !== false && !brokenPreviews[scene.id];
            const avail = isProcessing
              ? 'processing'
              : scene.availabilityStatus || (scene.geotiffAssetUrl ? 'available' : 'unavailable');

            return (
              <article
                key={scene.id}
                onClick={() => setSelectedSceneId(scene.id)}
                className={`dw-panel overflow-hidden flex flex-col justify-between transition-colors cursor-pointer ${
                  isSelected ? 'border-[#06B6D4] ring-1 ring-[#06B6D4]/40' : 'hover:border-[var(--border-strong)]'
                }`}
              >
                <div>
                  {/* Verified Larger Preview Box (NEVER renders a broken black box) */}
                  <div className="h-48 bg-[#0d1413] border-b border-[var(--border)] flex items-center justify-center overflow-hidden relative">
                    {showPreviewImg ? (
                      <>
                        {!loadedPreviews[scene.id] && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)] bg-[#0d1413]">
                            <Loader2 className="w-4 h-4 animate-spin text-[#06B6D4]" />
                            <span>Loading verified SAR quicklook…</span>
                          </div>
                        )}
                        <img
                          src={scene.previewUrl!}
                          alt={`${scene.platform || scene.satellite} preview ${scene.datetime.slice(0, 10)}`}
                          onLoad={() => setLoadedPreviews((p) => ({ ...p, [scene.id]: true }))}
                          onError={() => setBrokenPreviews((p) => ({ ...p, [scene.id]: true }))}
                          className={`w-full h-full object-cover transition-opacity duration-200 ${
                            loadedPreviews[scene.id] ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                      </>
                    ) : (
                      <div className="w-full h-full p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-[linear-gradient(135deg,#101917_0%,#15211f_100%)]">
                        <ImageOff className="w-6 h-6 text-[#94A3B8]" />
                        <div className="text-xs font-semibold text-[var(--text-primary)]">Preview unavailable</div>
                        <p className="text-[11px] text-[var(--text-muted)] max-w-[260px] leading-snug">
                          {scene.previewUnavailableReason ||
                            'Quicklook image could not be rendered for this acquisition. Scene metadata remains inspectable below.'}
                        </p>
                      </div>
                    )}

                    {/* Top Left Sensor Badge */}
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/80 border border-white/15 text-[10px] font-mono text-[#67E8F9]">
                      {scene.platform || scene.sensorType} · {scene.productType || `${scene.gsdMeters}m`}
                    </span>

                    {/* Top Right Availability / Processing Status Badge */}
                    <span
                      className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                        avail === 'processing'
                          ? 'bg-[#06B6D4]/25 border-[#06B6D4] text-[#67E8F9]'
                          : avail === 'available'
                          ? 'bg-[#064E3B]/90 border-[#22C55E]/60 text-[#86EFAC]'
                          : 'bg-[#451A03]/90 border-[#F97316]/60 text-[#FDBA74]'
                      }`}
                    >
                      {avail === 'processing'
                        ? 'Processing'
                        : avail === 'available'
                        ? 'Available'
                        : 'Unavailable'}
                    </span>

                    {/* Bottom Left AOI Overlap Indicator */}
                    {typeof scene.aoiOverlapPct === 'number' && (
                      <span
                        className={`absolute bottom-2 left-2.5 px-2 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                          scene.aoiIntersects
                            ? 'bg-black/80 text-[#86EFAC]'
                            : 'bg-[#7F1D1D]/90 text-[#FCA5A5]'
                        }`}
                      >
                        {scene.aoiIntersects ? `AOI Overlap ${scene.aoiOverlapPct}%` : 'No AOI Overlap'}
                      </span>
                    )}
                  </div>

                  {/* Clean Readable Scene Metadata */}
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                        <Calendar className="w-3.5 h-3.5 text-[#06B6D4]" />
                        {scene.datetime.replace('T', ' ').slice(0, 16)} UTC
                      </span>
                      {procStatus !== 'not_analysed' && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            procStatus === 'completed'
                              ? 'border-[#06B6D4]/45 bg-[#06B6D4]/10 text-[#67E8F9]'
                              : procStatus === 'no_significant_water'
                              ? 'border-[#22C55E]/45 bg-[#22C55E]/10 text-[#86EFAC]'
                              : procStatus === 'processing'
                              ? 'border-[#06B6D4]/45 text-[#06B6D4]'
                              : 'border-[#F97316]/45 bg-[#F97316]/10 text-[#FDBA74]'
                          }`}
                        >
                          {procStatus === 'completed'
                            ? 'Analysed'
                            : procStatus === 'no_significant_water'
                            ? 'No Water'
                            : procStatus.replace('_', ' ')}
                        </span>
                      )}
                    </div>

                    <div className="font-mono text-[11px] text-[#10B981] truncate" title={scene.id}>
                      {scene.id}
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono text-[var(--text-muted)] pt-0.5">
                      <div>
                        Pol: <strong className="text-[var(--text-secondary)]">{scene.polarization || 'Optical'}</strong>
                      </div>
                      <div className="capitalize">
                        Orbit: <strong className="text-[var(--text-secondary)]">{scene.orbitDirection || 'N/A'}</strong>
                      </div>
                      <div className="flex items-center gap-1">
                        <Cloud className="w-3 h-3 shrink-0" />
                        <span>{scene.cloudCover !== null ? `${scene.cloudCover}% cloud` : 'All-Weather SAR'}</span>
                      </div>
                      <div className="truncate" title={scene.provider}>
                        {scene.provider.includes('Planetary') ? 'Planetary Computer' : 'Earth Search'}
                      </div>
                    </div>

                    <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums truncate">
                      Footprint: [{scene.bbox.map((n) => n.toFixed(2)).join(', ')}]
                    </div>

                    {/* Inline Completed Result Summary on the Card */}
                    {sceneResult?.metrics && (
                      <div className="mt-1 p-2 rounded bg-[#06B6D4]/10 border border-[#06B6D4]/30 text-[11px] font-mono text-[#67E8F9] flex items-center justify-between tabular-nums">
                        <span>Observed: {sceneResult.metrics.observedFloodAreaKm2.toFixed(2)} km²</span>
                        <span className="text-[#93C5FD]">Perm: {sceneResult.metrics.permanentWaterAreaKm2.toFixed(2)} km²</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div
                  className="p-3 border-t border-[var(--border)] flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={Boolean(processingSceneId)}
                    onClick={() => executeSceneAnalysis(scene)}
                    className="dw-btn-primary flex-1 py-1.5 text-xs whitespace-nowrap"
                  >
                    {isProcessing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Layers className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isProcessing
                        ? 'Analysing SAR...'
                        : sceneResult
                        ? 'Re-run Flood Engine'
                        : 'Use in Flood Engine'}
                    </span>
                    {!isProcessing && <ArrowRight className="w-3.5 h-3.5" />}
                  </button>

                  {sceneResult && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveResult(sceneResult);
                        resultPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="dw-btn-secondary px-2.5 py-1.5 text-xs"
                      title="Inspect analysis result"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#06B6D4]" />
                    </button>
                  )}

                  {scene.geotiffAssetUrl && scene.geotiffAssetUrl.startsWith('https://') && (
                    <a
                      href={scene.geotiffAssetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="dw-btn-secondary px-2.5 py-1.5 text-xs"
                      title="Inspect source GeoTIFF URL"
                    >
                      <Download className="w-3.5 h-3.5 text-[#06B6D4]" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Transparent Processing & Integration Note */}
      <section className="dw-panel p-4 text-xs text-[var(--text-muted)] space-y-1">
        <div className="font-semibold text-[var(--text-secondary)]">
          Verified SAR Processing &amp; Data Provenance
        </div>
        <p>
          Sentinel-1 Radiometrically Terrain Corrected (RTC) backscatter GeoTIFFs (gamma0 calibrated with Copernicus DEM)
          and EC JRC Global Surface Water permanent-water masks are processed server-side via Microsoft Planetary
          Computer STAC without exposing credentials to the browser. Optional direct Copernicus OAuth credentials (
          <span className="font-mono">COPERNICUS_CLIENT_ID</span> / <span className="font-mono">COPERNICUS_CLIENT_SECRET</span>)
          are{' '}
          <strong className="text-[var(--text-primary)]">
            {connectorStatus?.connectors.copernicusDirectOAuth ? 'Configured' : 'Optional / Not Required for RTC'}
          </strong>
          .
        </p>
      </section>
    </div>
  );
};
