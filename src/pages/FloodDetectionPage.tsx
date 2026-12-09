import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Atom,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Globe,
  Info,
  Layers,
  Loader2,
  MapPin,
  Play,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  DataMode,
  FloodAnalysisRecord,
  FloodDetectionMethod,
  FloodRegionPreset,
} from '../types/flood';
import {
  DEMO_FLOOD_CASE_STUDY,
  DEMO_FLOOD_IMPACT_FALLBACK,
  DEMO_FLOOD_RAINFALL,
} from '../data/floodRegions';
import {
  DecodedRasterInput,
  decodeUploadedFloodRaster,
  DETECTION_METHOD_LABELS,
  runFloodDetectionPipeline,
} from '../utils/floodDetectionEngine';
import { assessFloodRisk } from '../utils/floodRiskEngine';
import { generateFloodSituationPdf } from '../utils/pdfReportGenerator';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';
import { QuantumCircuitVisualizer } from '../components/QuantumCircuitVisualizer';

interface FloodDetectionPageProps {
  dataMode: DataMode;
  onDataModeChange: (mode: DataMode) => void;
  selectedRegion: FloodRegionPreset;
  activeRecord: FloodAnalysisRecord | null;
  triggerDemoRun: boolean;
  onClearTriggerDemo: () => void;
  prefillParams: {
    regionName: string;
    lat: number;
    lon: number;
    bbox: [number, number, number, number];
    beforeDate?: string;
    afterDate?: string;
    sensorSource: string;
  } | null;
  onClearPrefill: () => void;
  onAnalysisComplete: (record: FloodAnalysisRecord) => void;
  onViewOnMap: (id: string) => void;
  onOpenImpactRisk: (id: string) => void;
}

export const FloodDetectionPage: React.FC<FloodDetectionPageProps> = ({
  dataMode,
  onDataModeChange,
  selectedRegion,
  activeRecord,
  triggerDemoRun,
  onClearTriggerDemo,
  prefillParams,
  onClearPrefill,
  onAnalysisComplete,
  onViewOnMap,
  onOpenImpactRisk,
}) => {
  const { user, signInWithGoogle } = useAuth();

  const [beforeRaster, setBeforeRaster] = useState<DecodedRasterInput | null>(null);
  const [afterRaster, setAfterRaster] = useState<DecodedRasterInput | null>(null);
  const [decodingSide, setDecodingSide] = useState<'before' | 'after' | null>(null);

  const [method, setMethod] = useState<FloodDetectionMethod>('sar_backscatter_otsu');
  const [sensitivity, setSensitivity] = useState(1.0);
  const [title, setTitle] = useState('');
  const [beforeDate, setBeforeDate] = useState('');
  const [afterDate, setAfterDate] = useState('');
  const [sensorSource, setSensorSource] = useState('Uploaded Pre/Post Flood Imagery');

  // Optional verified coordinates / scale (auto-populated if GeoTIFF contains CRS/bbox!)
  const [regionName, setRegionName] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lonStr, setLonStr] = useState('');
  const [gsdStr, setGsdStr] = useState('');
  const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);
  const [crsStr, setCrsStr] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  // Visual inspection state
  const [viewLayout, setViewLayout] = useState<'side_by_side' | 'swipe'>('side_by_side');
  const [maskView, setMaskView] = useState<'mask' | 'difference'>('mask');
  const [swipePair, setSwipePair] = useState<'before_after' | 'after_mask'>('before_after');
  const [swipePos, setSwipePos] = useState(50);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showQml, setShowQml] = useState(false);

  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefillParams) {
      setRegionName(prefillParams.regionName);
      setLatStr(prefillParams.lat.toFixed(4));
      setLonStr(prefillParams.lon.toFixed(4));
      setBbox(prefillParams.bbox);
      setCrsStr('EPSG:4326');
      setGsdStr('10');
      if (prefillParams.beforeDate) setBeforeDate(prefillParams.beforeDate);
      if (prefillParams.afterDate) setAfterDate(prefillParams.afterDate);
      setSensorSource(prefillParams.sensorSource);
      onClearPrefill();
    }
  }, [prefillParams, onClearPrefill]);

  const handleFileUpload = async (side: 'before' | 'after', file: File | undefined) => {
    if (!file) return;
    setError(null);
    setDecodingSide(side);
    try {
      const decoded = await decodeUploadedFloodRaster(file);
      if (side === 'before') setBeforeRaster(decoded);
      else setAfterRaster(decoded);

      // Auto-populate verified GeoTIFF geospatial metadata when present
      if (decoded.meta.isGeoTiff) {
        if (decoded.meta.crs) setCrsStr(decoded.meta.crs);
        if (decoded.meta.resolutionMetersPerPixel) {
          setGsdStr(String(decoded.meta.resolutionMetersPerPixel));
        }
        if (decoded.meta.bbox) {
          setBbox(decoded.meta.bbox);
          const cLat = (decoded.meta.bbox[1] + decoded.meta.bbox[3]) / 2;
          const cLon = (decoded.meta.bbox[0] + decoded.meta.bbox[2]) / 2;
          setLatStr(cLat.toFixed(4));
          setLonStr(cLon.toFixed(4));
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to decode uploaded raster.');
    } finally {
      setDecodingSide(null);
    }
  };

  // Run Bundled Flood Demonstration Case Study (Real 10-stage pixel detection + impact + risk)
  const executeDemoCaseStudy = async () => {
    setError(null);
    setSaveNote(null);
    onDataModeChange('demo');
    setRunning(true);
    setProgressPct(6);
    setProgressStage('Loading Meghna River Basin flood demonstration case study...');

    const analysisId = `FLD-DEMO-${Date.now().toString(36).toUpperCase().slice(-5)}`;
    const demoReg = DEMO_FLOOD_CASE_STUDY.region;

    try {
      const det = await runFloodDetectionPipeline({
        beforeSrc: DEMO_FLOOD_CASE_STUDY.beforeUrl,
        afterSrc: DEMO_FLOOD_CASE_STUDY.afterUrl,
        method,
        sensitivity,
        resolutionMetersPerPixel: DEMO_FLOOD_CASE_STUDY.resolutionMetersPerPixel,
        bbox: demoReg.bbox,
        crs: 'EPSG:4326',
        analysisId,
        onProgress: (p, s) => {
          setProgressPct(Math.min(82, p));
          setProgressStage(s);
        },
      });

      setProgressPct(88);
      setProgressStage('Computing elevation context & geospatial flood exposure...');

      let elevation = null;
      try {
        elevation = await floodApi.fetchElevation(demoReg.lat, demoReg.lon);
      } catch {
        // Optional elevation
      }

      const demoImpact = {
        ...DEMO_FLOOD_IMPACT_FALLBACK,
        affectedLandAreaKm2: det.metrics.floodedAreaKm2,
      };

      const risk = assessFloodRisk({
        metrics: det.metrics,
        rainfall: DEMO_FLOOD_RAINFALL,
        elevation,
        impact: demoImpact,
        historicalFloodCount: demoReg.historicalFloodCount,
      });

      const record: FloodAnalysisRecord = {
        id: analysisId,
        title: DEMO_FLOOD_CASE_STUDY.title,
        mode: 'demo',
        operatorEmail: user?.email || 'Demonstration Analyst',
        createdAt: new Date().toISOString(),
        retrievedAt: new Date().toISOString(),
        beforeDate: DEMO_FLOOD_CASE_STUDY.beforeDate,
        afterDate: DEMO_FLOOD_CASE_STUDY.afterDate,
        sensorSource: DEMO_FLOOD_CASE_STUDY.sensorSource,
        analysisMethod: method,
        status: 'completed',
        location: {
          name: `${demoReg.name}, ${demoReg.country}`,
          country: demoReg.country,
          lat: demoReg.lat,
          lon: demoReg.lon,
          bbox: demoReg.bbox,
          isGeoreferenced: true,
          crs: 'EPSG:4326',
          coordinateSource: 'Bundled Flood Case Study Reference AOI',
        },
        images: {
          beforeUrl: DEMO_FLOOD_CASE_STUDY.beforeUrl,
          afterUrl: DEMO_FLOOD_CASE_STUDY.afterUrl,
          floodMaskUrl: det.floodMaskUrl,
          differenceUrl: det.differenceUrl,
          beforeMeta: {
            name: 'meghna_preflood_2026-01-18.jpg',
            width: 1024,
            height: 768,
            format: 'JPEG',
            sizeKb: 245,
            isGeoTiff: false,
            crs: 'EPSG:4326',
            bbox: demoReg.bbox,
            resolutionMetersPerPixel: 10,
            bandCount: 3,
          },
          afterMeta: {
            name: 'meghna_flood_2026-06-24.jpg',
            width: 1024,
            height: 768,
            format: 'JPEG',
            sizeKb: 252,
            isGeoTiff: false,
            crs: 'EPSG:4326',
            bbox: demoReg.bbox,
            resolutionMetersPerPixel: 10,
            bandCount: 3,
          },
        },
        metrics: det.metrics,
        extentGeoJson: det.extentGeoJson,
        impact: demoImpact,
        rainfall: DEMO_FLOOD_RAINFALL,
        elevation,
        risk,
        qmlBenchmark: det.qmlBenchmark,
      };

      setProgressPct(96);
      setProgressStage('Finalizing flood assessment...');

      if (user) {
        try {
          const saved = await floodApi.saveAnalysis(record);
          onAnalysisComplete(saved.analysis);
        } catch (err: any) {
          setSaveNote(`Computed successfully in session (${err?.message || 'unable to archive'}).`);
          onAnalysisComplete(record);
        }
      } else {
        setSaveNote('Sign in with Google in the top bar to save flood assessments and alerts permanently.');
        onAnalysisComplete(record);
      }

      setProgressPct(100);
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (err: any) {
      setError(err?.message || 'Demonstration flood analysis failed.');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (triggerDemoRun) {
      onClearTriggerDemo();
      executeDemoCaseStudy();
    }
  }, [triggerDemoRun]);

  // Run Manual Upload Flood Detection (MODE B: GeoTIFF / TIFF / PNG / JPG)
  const handleRunManualDetection = async () => {
    if (!beforeRaster || !afterRaster) {
      setError('Upload both a Pre-Flood and Post-Flood image (GeoTIFF, TIFF, PNG, or JPG) to run flood detection.');
      return;
    }

    setError(null);
    setSaveNote(null);
    setRunning(true);
    setProgressPct(5);
    setProgressStage('Validating uploaded rasters & geospatial metadata...');

    const parsedLat = latStr.trim() !== '' ? Number(latStr) : null;
    const parsedLon = lonStr.trim() !== '' ? Number(lonStr) : null;
    const hasCoords =
      parsedLat !== null &&
      parsedLon !== null &&
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLon) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLon >= -180 &&
      parsedLon <= 180;

    const effectiveBbox: [number, number, number, number] | null =
      bbox || (hasCoords ? [parsedLon! - 0.06, parsedLat! - 0.06, parsedLon! + 0.06, parsedLat! + 0.06] : null);

    const parsedGsd =
      gsdStr.trim() !== '' && Number.isFinite(Number(gsdStr)) && Number(gsdStr) > 0
        ? Number(gsdStr)
        : beforeRaster.meta.resolutionMetersPerPixel || afterRaster.meta.resolutionMetersPerPixel || null;

    const analysisId = `FLD-${Date.now().toString(36).toUpperCase().slice(-6)}`;

    try {
      const det = await runFloodDetectionPipeline({
        beforeSrc: beforeRaster.dataUrl,
        afterSrc: afterRaster.dataUrl,
        method,
        sensitivity,
        resolutionMetersPerPixel: parsedGsd,
        bbox: hasCoords ? effectiveBbox : null,
        crs: crsStr || (hasCoords ? 'EPSG:4326' : null),
        analysisId,
        onProgress: (p, s) => {
          setProgressPct(Math.min(78, p));
          setProgressStage(s);
        },
      });

      // Automatically retrieve live Rainfall, Elevation & OpenStreetMap Impact when georeferenced!
      let rainfall = null;
      let elevation = null;
      let impact = null;

      if (hasCoords && effectiveBbox) {
        setProgressPct(84);
        setProgressStage('Querying live satellite rainfall, elevation & OpenStreetMap infrastructure...');
        const locLabel = regionName.trim() || `${parsedLat!.toFixed(3)}, ${parsedLon!.toFixed(3)}`;
        const [rainRes, elevRes, osmRes] = await Promise.allSettled([
          floodApi.fetchRainfall({ lat: parsedLat!, lon: parsedLon!, window: '24h', regionName: locLabel }),
          floodApi.fetchElevation(parsedLat!, parsedLon!),
          floodApi.fetchOsmImpact({
            bbox: effectiveBbox,
            regionName: locLabel,
            extentGeoJson: det.extentGeoJson,
            affectedLandAreaKm2: det.metrics.floodedAreaKm2,
          }),
        ]);
        if (rainRes.status === 'fulfilled') rainfall = rainRes.value;
        if (elevRes.status === 'fulfilled') elevation = elevRes.value;
        if (osmRes.status === 'fulfilled') impact = osmRes.value;
      }

      const risk = assessFloodRisk({
        metrics: det.metrics,
        rainfall,
        elevation,
        impact,
        historicalFloodCount: selectedRegion.historicalFloodCount,
      });

      const record: FloodAnalysisRecord = {
        id: analysisId,
        title: title.trim() || `Flood Extent Assessment — ${regionName.trim() || 'Uploaded Imagery'}`,
        mode: 'live',
        operatorEmail: user?.email || 'Session Analyst',
        createdAt: new Date().toISOString(),
        retrievedAt: new Date().toISOString(),
        beforeDate: beforeDate || null,
        afterDate: afterDate || null,
        sensorSource: beforeRaster.meta.isGeoTiff ? 'Georeferenced GeoTIFF Upload' : sensorSource,
        analysisMethod: method,
        status: 'completed',
        location: {
          name:
            regionName.trim() ||
            (hasCoords ? `${parsedLat!.toFixed(4)}, ${parsedLon!.toFixed(4)}` : 'Ungeoreferenced Upload'),
          lat: hasCoords ? parsedLat : null,
          lon: hasCoords ? parsedLon : null,
          bbox: hasCoords ? effectiveBbox : null,
          isGeoreferenced: hasCoords,
          crs: crsStr || (hasCoords ? 'EPSG:4326' : null),
          coordinateSource: beforeRaster.meta.isGeoTiff
            ? 'Embedded GeoTIFF CRS / GeoKeys'
            : hasCoords
            ? 'Operator-Verified Coordinates'
            : 'Not georeferenced',
        },
        images: {
          beforeUrl: beforeRaster.dataUrl,
          afterUrl: afterRaster.dataUrl,
          floodMaskUrl: det.floodMaskUrl,
          differenceUrl: det.differenceUrl,
          beforeMeta: beforeRaster.meta,
          afterMeta: afterRaster.meta,
        },
        metrics: det.metrics,
        extentGeoJson: det.extentGeoJson,
        impact,
        rainfall,
        elevation,
        risk,
        qmlBenchmark: det.qmlBenchmark,
      };

      if (user) {
        try {
          const saved = await floodApi.saveAnalysis(record);
          onAnalysisComplete(saved.analysis);
        } catch (err: any) {
          setSaveNote(`Flood detection succeeded locally, but persistence returned: ${err?.message}`);
          onAnalysisComplete(record);
        }
      } else {
        setSaveNote('Sign in with Google to persist this flood analysis and generate saved analytical alerts.');
        onAnalysisComplete(record);
      }

      setProgressPct(100);
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (err: any) {
      setError(err?.message || 'Flood detection pipeline encountered an error.');
    } finally {
      setRunning(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeRecord || exportingPdf) return;
    setExportingPdf(true);
    try {
      await generateFloodSituationPdf(activeRecord);
      await floodApi.logGeneratedReport(activeRecord.id, activeRecord.location.name);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* Input & Mode Selector Panel */}
      <section className="dw-panel p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
              Flood Detection Engine &amp; Before/After Comparison
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Supports native browser GeoTIFF/TIFF (with automatic CRS &amp; scale extraction) plus PNG/JPG
              visual comparison
            </p>
          </div>

          <div className="inline-flex p-1 rounded-md bg-[var(--background)] border border-[var(--border)]">
            <button
              onClick={() => onDataModeChange('live')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                dataMode === 'live'
                  ? 'bg-[#10b981] text-[#031710]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Mode B: Manual Raster Upload
            </button>
            <button
              onClick={() => onDataModeChange('demo')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                dataMode === 'demo'
                  ? 'bg-[#f59e0b] text-[#1c1002]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Demonstration Flood Case Study
            </button>
          </div>
        </div>

        {/* Configurable Detection Method Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)]">
          <div className="lg:col-span-8 space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-secondary)] block">
              Flood Detection Algorithm (Configurable Baseline)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(Object.keys(DETECTION_METHOD_LABELS) as FloodDetectionMethod[]).map((mKey) => (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => setMethod(mKey)}
                  className={`p-2.5 rounded-md border text-left text-xs cursor-pointer transition-colors ${
                    method === mKey
                      ? 'bg-[#0d3b2e] border-[#10b981] text-white'
                      : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="font-semibold">
                    {mKey === 'sar_backscatter_otsu'
                      ? 'Sentinel-1 SAR Otsu'
                      : mKey === 'sar_log_ratio'
                      ? 'SAR Log-Ratio'
                      : 'Optical NDWI Proxy'}
                  </div>
                  <div className="text-[10px] opacity-75 mt-0.5 line-clamp-1">
                    {mKey === 'sar_backscatter_otsu'
                      ? 'Adaptive backscatter drop'
                      : mKey === 'sar_log_ratio'
                      ? 'Pre/Post log attenuation'
                      : 'Blue-green water shift'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col justify-center space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Threshold Sensitivity</span>
              <span className="font-mono text-[#22d3ee]">{sensitivity.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1.35}
              step={0.05}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="w-full accent-[#10b981]"
            />
            <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
              <span>Conservative (less noise)</span>
              <span>Sensitive (shallow water)</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-md bg-[#ef4444]/10 border border-[#ef4444]/35 text-xs text-[#fca5a5] flex items-start justify-between gap-2">
            <span className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
              {error}
            </span>
            <button onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {dataMode === 'live' ? (
          <div className="space-y-4">
            {/* Pre-Flood & Post-Flood Dropzones */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  { side: 'before', label: '1. Pre-Flood Baseline Image (GeoTIFF / TIFF / PNG / JPG)', state: beforeRaster, clear: () => setBeforeRaster(null) },
                  { side: 'after', label: '2. Post-Flood Observation Image (GeoTIFF / TIFF / PNG / JPG)', state: afterRaster, clear: () => setAfterRaster(null) },
                ] as const
              ).map(({ side, label, state, clear }) => (
                <div
                  key={side}
                  className="rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--background)] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-[var(--text-primary)]">{label}</span>
                    {state && (
                      <button onClick={clear} className="text-[var(--text-muted)] hover:text-[#ef4444] cursor-pointer">
                        Remove
                      </button>
                    )}
                  </div>

                  {decodingSide === side ? (
                    <div className="aspect-[16/9] rounded bg-[var(--surface)] flex flex-col items-center justify-center gap-2 text-xs text-[#22d3ee]">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span>Decoding raster bands &amp; GeoKeys...</span>
                    </div>
                  ) : state ? (
                    <div className="space-y-2">
                      <div className="aspect-[16/9] rounded overflow-hidden bg-black border border-[var(--border)]">
                        <img src={state.dataUrl} alt={label} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                        <span className="truncate max-w-[55%]">{state.meta.name}</span>
                        <span>
                          {state.meta.width}×{state.meta.height} · {state.meta.format}
                          {state.meta.crs ? ` · ${state.meta.crs}` : ' · No CRS'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <label className="aspect-[16/9] rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] transition-colors flex flex-col items-center justify-center text-center p-4 cursor-pointer">
                      <Upload className="w-6 h-6 text-[#22d3ee] mb-2" />
                      <span className="text-sm font-medium text-[var(--text-primary)]">
                        Select {side === 'before' ? 'Pre-Flood' : 'Post-Flood'} Raster
                      </span>
                      <span className="text-xs text-[var(--text-muted)] mt-1">
                        GeoTIFF (.tif/.tiff), PNG, or JPG/JPEG · Max 16 MB
                      </span>
                      <input
                        type="file"
                        accept=".tif,.tiff,.png,.jpg,.jpeg,.webp"
                        className="hidden"
                        onChange={(e) => handleFileUpload(side, e.target.files?.[0])}
                      />
                    </label>
                  )}
                </div>
              ))}
            </div>

            {/* Metadata & Optional Georeferencing */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3.5 rounded-md bg-[var(--background)] border border-[var(--border)]">
              <label className="md:col-span-3 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Region / Basin Name</span>
                <input
                  type="text"
                  value={regionName}
                  onChange={(e) => setRegionName(e.target.value)}
                  placeholder="e.g., Brahmaputra Floodplain"
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
              </label>
              <label className="md:col-span-2 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Pre-Flood Date</span>
                <input
                  type="date"
                  value={beforeDate}
                  onChange={(e) => setBeforeDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
              </label>
              <label className="md:col-span-2 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Post-Flood Date</span>
                <input
                  type="date"
                  value={afterDate}
                  onChange={(e) => setAfterDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
              </label>
              <label className="md:col-span-2 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Latitude (optional)</span>
                <input
                  type="number"
                  step="0.0001"
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                  placeholder="26.6485"
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs font-mono text-[var(--text-primary)]"
                />
              </label>
              <label className="md:col-span-2 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Longitude (optional)</span>
                <input
                  type="number"
                  step="0.0001"
                  value={lonStr}
                  onChange={(e) => setLonStr(e.target.value)}
                  placeholder="93.3614"
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs font-mono text-[var(--text-primary)]"
                />
              </label>
              <label className="md:col-span-1 space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">GSD (m)</span>
                <input
                  type="number"
                  step="1"
                  value={gsdStr}
                  onChange={(e) => setGsdStr(e.target.value)}
                  placeholder="10"
                  title="Meters per pixel (only enter if known — km² is omitted otherwise)"
                  className="w-full px-2 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs font-mono text-[var(--text-primary)]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
                <span>
                  Area in km² is computed ONLY when GeoTIFF CRS/bbox or valid GSD (m/px) is supplied.
                </span>
              </div>
              <button
                onClick={handleRunManualDetection}
                disabled={running || !beforeRaster || !afterRaster}
                className="dw-btn-primary px-5 py-2.5 text-sm"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
                <span>{running ? 'Running 10-Stage Pipeline...' : 'Execute Flood Detection'}</span>
              </button>
            </div>
          </div>
        ) : (
          /* Bundled Flood-Only Demonstration Case Study */
          <div className="rounded-md border border-[#f59e0b]/35 bg-[var(--background)] p-4 flex flex-col lg:flex-row gap-5 items-center">
            <div className="grid grid-cols-2 gap-2 w-full lg:w-[420px] shrink-0">
              <div className="rounded overflow-hidden border border-[var(--border)] bg-black">
                <img
                  src={DEMO_FLOOD_CASE_STUDY.beforeUrl}
                  alt="Meghna pre-flood baseline"
                  referrerPolicy="no-referrer"
                  className="w-full h-28 object-cover"
                />
                <div className="px-2 py-1 text-[10px] font-mono text-[var(--text-muted)]">
                  PRE-FLOOD · {DEMO_FLOOD_CASE_STUDY.beforeDate}
                </div>
              </div>
              <div className="rounded overflow-hidden border border-[var(--border)] bg-black">
                <img
                  src={DEMO_FLOOD_CASE_STUDY.afterUrl}
                  alt="Meghna monsoon flood"
                  referrerPolicy="no-referrer"
                  className="w-full h-28 object-cover"
                />
                <div className="px-2 py-1 text-[10px] font-mono text-[#22d3ee]">
                  DURING FLOOD · {DEMO_FLOOD_CASE_STUDY.afterDate}
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-2.5">
              <div className="text-[11px] font-mono text-[#fbbf24]">
                BUNDLED FLOOD DEMONSTRATION CASE STUDY · ISOLATED FROM LIVE DATA
              </div>
              <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
                {DEMO_FLOOD_CASE_STUDY.title}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {DEMO_FLOOD_CASE_STUDY.summary} Executes the actual 10-stage flood detection algorithm
                (permanent water subtraction, exclusion masking, GeoJSON polygon synthesis), illustrative
                rainfall context, impact overlay, and transparent risk scoring.
              </p>
              <button
                onClick={executeDemoCaseStudy}
                disabled={running}
                className="dw-btn-primary px-4 py-2 text-xs"
              >
                {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>Run Flood Case Study Pipeline</span>
              </button>
            </div>
          </div>
        )}

        {/* Progress Indicator */}
        {running && (
          <div className="p-3.5 rounded-md bg-[var(--background)] border border-[#22d3ee]/40 space-y-2">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-[#22d3ee]">{progressStage}</span>
              <span className="tabular-nums text-[var(--text-primary)]">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
              <div
                className="h-full bg-[#10b981] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* ACTIVE FLOOD DETECTION RESULTS */}
      {activeRecord && (
        <div ref={resultsRef} className="space-y-5">
          {saveNote && (
            <div className="p-3 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>{saveNote}</span>
              {!user && (
                <button onClick={signInWithGoogle} className="text-[#10b981] hover:underline font-medium cursor-pointer">
                  Optional Admin Sign In
                </button>
              )}
            </div>
          )}

          {/* Results Summary Bar */}
          <section className="dw-panel p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                  <span className="text-[#10b981] font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {activeRecord.id}
                  </span>
                  <span>·</span>
                  <span className={activeRecord.mode === 'demo' ? 'text-[#fbbf24]' : 'text-[#22d3ee]'}>
                    {activeRecord.mode === 'demo' ? 'DEMONSTRATION STUDY' : 'LIVE FLOOD ANALYSIS'}
                  </span>
                  <span>·</span>
                  <span>{activeRecord.location.name}</span>
                </div>
                <h2 className="font-display font-bold text-lg sm:text-xl text-[var(--text-primary)]">
                  {activeRecord.title}
                </h2>
                <div className="text-xs text-[var(--text-muted)]">
                  Method: {activeRecord.metrics.detectionMethodLabel} · Source: {activeRecord.sensorSource}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeRecord.location.isGeoreferenced && (
                  <button
                    onClick={() => onViewOnMap(activeRecord.id)}
                    className="dw-btn-secondary px-3 py-2 text-xs"
                  >
                    <Globe className="w-3.5 h-3.5 text-[#22d3ee]" />
                    <span>View on GIS Map</span>
                  </button>
                )}
                <button
                  onClick={() => onOpenImpactRisk(activeRecord.id)}
                  className="dw-btn-secondary px-3 py-2 text-xs"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#10b981]" />
                  <span>Impact &amp; Risk</span>
                </button>
                <button
                  onClick={handleDownloadPdf}
                  disabled={exportingPdf}
                  className="dw-btn-primary px-4 py-2 text-xs"
                >
                  {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{exportingPdf ? 'Generating PDF...' : 'Download Flood PDF'}</span>
                </button>
              </div>
            </div>

            {/* Quantitative Flood Output Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Newly Flooded %</div>
                <div className="font-mono text-xl font-bold text-[#22d3ee] mt-1 tabular-nums">
                  {activeRecord.metrics.floodedAreaPct.toFixed(2)}%
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                  {activeRecord.metrics.floodedPixels.toLocaleString()} px
                </div>
              </div>

              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Flooded Area (km²)</div>
                <div className="font-mono text-xl font-bold text-[#10b981] mt-1 tabular-nums">
                  {activeRecord.metrics.floodedAreaKm2 !== null
                    ? `${activeRecord.metrics.floodedAreaKm2.toFixed(2)}`
                    : 'N/A'}
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)]">
                  {activeRecord.metrics.resolutionMetersPerPixel
                    ? `${activeRecord.metrics.resolutionMetersPerPixel} m/px`
                    : 'No CRS/scale'}
                </div>
              </div>

              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Changed Pixels</div>
                <div className="font-mono text-xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">
                  {activeRecord.metrics.changedPixels.toLocaleString()}
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)]">
                  {activeRecord.metrics.changedAreaPct.toFixed(1)}% raw change
                </div>
              </div>

              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Permanent Water</div>
                <div className="font-mono text-xl font-bold text-[#60a5fa] mt-1 tabular-nums">
                  {activeRecord.metrics.permanentWaterPct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Excluded from flood</div>
              </div>

              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Excluded Mask</div>
                <div className="font-mono text-xl font-bold text-[#f59e0b] mt-1 tabular-nums">
                  {activeRecord.metrics.excludedMaskPct.toFixed(1)}%
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Cloud/Shadow/Glint</div>
              </div>

              <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-muted)]">Signal Confidence</div>
                <div className="font-mono text-xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">
                  {(activeRecord.metrics.modelConfidence * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Signal ≠ confirmed flood</div>
              </div>
            </div>
          </section>

          {/* Before / After / Flood Mask & Swipe Comparison Viewer */}
          <section className="dw-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-sm sm:text-base text-[var(--text-primary)]">
                  Pre-Flood, Post-Flood &amp; Detected Flood Extent Comparison
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Grid {activeRecord.metrics.width}×{activeRecord.metrics.height} px · Alignment shift (dx:{' '}
                  {activeRecord.metrics.alignmentOffset.dx}px, dy: {activeRecord.metrics.alignmentOffset.dy}px ·{' '}
                  {(activeRecord.metrics.alignmentOffset.correlationScore * 100).toFixed(0)}% corr)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex p-0.5 rounded bg-[var(--background)] border border-[var(--border)]">
                  <button
                    onClick={() => setViewLayout('side_by_side')}
                    className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                      viewLayout === 'side_by_side'
                        ? 'bg-[#0d3b2e] text-white'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <Columns3 className="w-3.5 h-3.5" />
                    <span>Side-by-Side</span>
                  </button>
                  <button
                    onClick={() => setViewLayout('swipe')}
                    className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                      viewLayout === 'swipe' ? 'bg-[#0d3b2e] text-white' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Swipe Compare</span>
                  </button>
                </div>

                <div className="inline-flex p-0.5 rounded bg-[var(--background)] border border-[var(--border)]">
                  <button
                    onClick={() => setMaskView('mask')}
                    className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                      maskView === 'mask' ? 'bg-[#22d3ee]/20 text-[#22d3ee]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    Flood Mask
                  </button>
                  <button
                    onClick={() => setMaskView('difference')}
                    className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                      maskView === 'difference'
                        ? 'bg-[#10b981]/20 text-[#10b981]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    Difference Map
                  </button>
                </div>
              </div>
            </div>

            {viewLayout === 'side_by_side' ? (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {[
                  {
                    label: 'A. PRE-FLOOD BASELINE',
                    sub: activeRecord.beforeDate || 'Baseline',
                    url: activeRecord.images.beforeUrl,
                  },
                  {
                    label: 'B. POST-FLOOD OBSERVATION',
                    sub: activeRecord.afterDate || 'Post-Event',
                    url: activeRecord.images.afterUrl,
                  },
                  {
                    label: maskView === 'mask' ? 'C. DETECTED FLOOD EXTENT MASK' : 'C. WATER DIFFERENCE VISUALIZATION',
                    sub: `${activeRecord.metrics.floodedAreaPct.toFixed(2)}% new water`,
                    url:
                      maskView === 'mask'
                        ? activeRecord.images.floodMaskUrl
                        : activeRecord.images.differenceUrl,
                  },
                ].map((panel) => (
                  <div
                    key={panel.label}
                    className="rounded-md border border-[var(--border)] bg-[var(--background)] overflow-hidden"
                  >
                    <div className="px-3 py-2 border-b border-[var(--border)] flex justify-between text-[11px] font-mono">
                      <span className="font-semibold text-[var(--text-primary)]">{panel.label}</span>
                      <span className="text-[#22d3ee]">{panel.sub}</span>
                    </div>
                    <div className="aspect-[4/3] bg-black overflow-hidden">
                      <img
                        src={panel.url}
                        alt={panel.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setSwipePair('before_after')}
                      className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                        swipePair === 'before_after'
                          ? 'border-[#22d3ee] bg-[#22d3ee]/15 text-[#22d3ee]'
                          : 'border-[var(--border)] text-[var(--text-muted)]'
                      }`}
                    >
                      Pre-Flood vs Post-Flood
                    </button>
                    <button
                      onClick={() => setSwipePair('after_mask')}
                      className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                        swipePair === 'after_mask'
                          ? 'border-[#10b981] bg-[#10b981]/15 text-[#10b981]'
                          : 'border-[var(--border)] text-[var(--text-muted)]'
                      }`}
                    >
                      Post-Flood vs Flood Mask
                    </button>
                  </div>
                  <span className="font-mono text-[var(--text-muted)]">Swipe: {swipePos}%</span>
                </div>

                <div className="relative max-w-4xl mx-auto aspect-[16/10] rounded-md overflow-hidden border border-[var(--border-strong)] bg-black select-none">
                  <img
                    src={
                      swipePair === 'before_after'
                        ? activeRecord.images.afterUrl
                        : maskView === 'mask'
                        ? activeRecord.images.floodMaskUrl
                        : activeRecord.images.differenceUrl
                    }
                    alt="Right comparison"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - swipePos}% 0 0)` }}
                  >
                    <img
                      src={
                        swipePair === 'before_after'
                          ? activeRecord.images.beforeUrl
                          : activeRecord.images.afterUrl
                      }
                      alt="Left comparison"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[#22d3ee] pointer-events-none"
                    style={{ left: `${swipePos}%` }}
                  >
                    <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-[#0b0f0e] border-2 border-[#22d3ee] flex items-center justify-center text-[11px] font-mono text-[#22d3ee]">
                      ↔
                    </div>
                  </div>
                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/80 text-[11px] font-mono text-white">
                    {swipePair === 'before_after' ? 'PRE-FLOOD' : 'POST-FLOOD'}
                  </span>
                  <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-black/80 text-[11px] font-mono text-[#22d3ee]">
                    {swipePair === 'before_after' ? 'POST-FLOOD' : 'FLOOD MASK'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={swipePos}
                    onChange={(e) => setSwipePos(Number(e.target.value))}
                    aria-label="Flood swipe comparison"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                  />
                </div>
              </div>
            )}

            {/* Map Mask Legend */}
            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[var(--border)] text-xs text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#22d3ee] inline-block" />
                <span>Newly Detected Floodwater</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#164480] inline-block" />
                <span>Permanent Water Baseline (Excluded)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#9a6b24] inline-block" />
                <span>Excluded Cloud / Shadow / Urban Glint</span>
              </span>
            </div>
          </section>

          {/* Processing Stages & Honest Limitations */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="dw-panel p-5 space-y-3">
              <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Executed Flood Detection Pipeline Stages
              </h3>
              <ol className="space-y-1.5 text-xs text-[var(--text-secondary)] list-decimal pl-4">
                {activeRecord.metrics.pipelineStages.map((st, idx) => (
                  <li key={idx}>{st}</li>
                ))}
              </ol>
            </div>

            <div className="dw-panel p-5 space-y-3">
              <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Documented Method Limitations &amp; Exclusions
              </h3>
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] list-disc pl-4">
                {activeRecord.metrics.limitations.map((lim, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {lim}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Preserved Optional QML Research Comparison */}
          {activeRecord.qmlBenchmark && (
            <section className="dw-panel overflow-hidden">
              <button
                onClick={() => setShowQml((v) => !v)}
                className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-[var(--surface-secondary)] cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Atom className="w-4 h-4 text-[#22d3ee]" />
                  <span>
                    Optional Experimental 4-Qubit VQC Research Comparison (Preserved Baseline · Score:{' '}
                    {(activeRecord.qmlBenchmark.anomaly_score * 100).toFixed(1)}%)
                  </span>
                </span>
                {showQml ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showQml && (
                <div className="p-5 border-t border-[var(--border)]">
                  <QuantumCircuitVisualizer qml={activeRecord.qmlBenchmark} />
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
