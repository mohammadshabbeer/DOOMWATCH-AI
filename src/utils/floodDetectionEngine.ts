import { fromArrayBuffer } from 'geotiff';
import {
  FloodDetectionMethod,
  FloodDetectionMetrics,
  FloodHotspot,
  RasterMetadata,
} from '../types/flood';
import { QMLResult } from '../types/quantum';
import { simulateVQC } from './quantumSimulation';

export interface DecodedRasterInput {
  dataUrl: string;
  meta: RasterMetadata;
}

export interface FloodDetectionOptions {
  beforeSrc: string;
  afterSrc: string;
  method: FloodDetectionMethod;
  sensitivity?: number; // 0.6 (conservative) to 1.4 (sensitive)
  resolutionMetersPerPixel?: number | null;
  bbox?: [number, number, number, number] | null;
  crs?: string | null;
  analysisId: string;
  onProgress?: (pct: number, stage: string) => void;
}

export interface FloodDetectionOutput {
  metrics: FloodDetectionMetrics;
  floodMaskUrl: string;
  differenceUrl: string;
  extentGeoJson: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        layer: 'flood_extent' | 'permanent_water';
        intensity: number;
        analysisId: string;
      };
      geometry: {
        type: 'Polygon';
        coordinates: number[][][];
      };
    }>;
  } | null;
  qmlBenchmark: QMLResult;
}

export const DETECTION_METHOD_LABELS: Record<FloodDetectionMethod, string> = {
  sar_backscatter_otsu: 'Sentinel-1 SAR Backscatter Adaptive Threshold (Otsu Baseline)',
  sar_log_ratio: 'Sentinel-1 Pre/Post Log-Ratio Water Expansion Baseline',
  optical_ndwi_proxy: 'Optical Visible-Band Water & Turbidity Proxy (NDWI Proxy)',
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Decodes GeoTIFF (.tif/.tiff) natively in browser using `geotiff` (extracting CRS, bbox, GSD, and bands),
 * or decodes standard PNG/JPG/JPEG imagery cleanly while flagging missing georeferencing honestly.
 */
export async function decodeUploadedFloodRaster(file: File): Promise<DecodedRasterInput> {
  const maxMb = 16;
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`File exceeds ${maxMb} MB browser processing limit (${(file.size / 1048576).toFixed(1)} MB).`);
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isTiff = ext === 'tif' || ext === 'tiff' || file.type === 'image/tiff';

  if (isTiff) {
    const buffer = await file.arrayBuffer();
    const tiff = await fromArrayBuffer(buffer);
    const image = await tiff.getImage();
    const width = image.getWidth();
    const height = image.getHeight();
    const samplesPerPixel = image.getSamplesPerPixel();

    // Extract GeoKeys / CRS & Bounding Box when present
    let crs: string | null = null;
    let bbox: [number, number, number, number] | null = null;
    let resolutionMetersPerPixel: number | null = null;

    try {
      const geoKeys = image.getGeoKeys();
      const epsg = geoKeys?.ProjectedCSTypeGeoKey || geoKeys?.GeographicTypeGeoKey;
      if (epsg) crs = `EPSG:${epsg}`;

      const rawBbox = image.getBoundingBox();
      if (rawBbox && rawBbox.length === 4 && rawBbox.every((n) => Number.isFinite(n))) {
        // Check if geographic WGS84 degrees vs projected meters
        if (Math.abs(rawBbox[0]) <= 180 && Math.abs(rawBbox[1]) <= 90 && Math.abs(rawBbox[2]) <= 180 && Math.abs(rawBbox[3]) <= 90) {
          bbox = [rawBbox[0], rawBbox[1], rawBbox[2], rawBbox[3]];
          const midLatRad = (((rawBbox[1] + rawBbox[3]) / 2) * Math.PI) / 180;
          const widthM = Math.abs(rawBbox[2] - rawBbox[0]) * 111320 * Math.cos(midLatRad);
          if (widthM > 0 && width > 0) {
            resolutionMetersPerPixel = Math.round((widthM / width) * 10) / 10;
          }
        } else {
          // Projected meters (e.g. UTM)
          const res = image.getResolution();
          if (res && Number.isFinite(Math.abs(res[0])) && Math.abs(res[0]) > 0) {
            resolutionMetersPerPixel = Math.round(Math.abs(res[0]) * 10) / 10;
          }
        }
      }
    } catch {
      // Plain TIFF without GeoTIFF tags
    }

    // Downsample preview/processing grid cleanly if huge
    const targetW = Math.min(width, 640);
    const targetH = Math.max(64, Math.round((height / Math.max(1, width)) * targetW));
    const rasters = await image.readRasters({ width: targetW, height: targetH, interleave: false });

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable.');

    const imgData = ctx.createImageData(targetW, targetH);
    const bandCount = Array.isArray(rasters) ? rasters.length : 1;
    const b0 = rasters[0] as ArrayLike<number>;
    const b1 = (bandCount >= 3 ? rasters[1] : b0) as ArrayLike<number>;
    const b2 = (bandCount >= 3 ? rasters[2] : b0) as ArrayLike<number>;

    // Compute robust 2%–98% min/max stretch per raster so SAR dB/float32 or 16-bit bands visualize cleanly
    const stretch = (arr: ArrayLike<number>) => {
      const sample: number[] = [];
      const step = Math.max(1, Math.floor(arr.length / 4000));
      for (let i = 0; i < arr.length; i += step) {
        const v = Number(arr[i]);
        if (Number.isFinite(v)) sample.push(v);
      }
      sample.sort((a, b) => a - b);
      const lo = sample[Math.floor(sample.length * 0.02)] ?? 0;
      const hi = sample[Math.floor(sample.length * 0.98)] ?? 255;
      return { lo, span: Math.max(1e-6, hi - lo) };
    };

    const s0 = stretch(b0);
    const s1 = bandCount >= 3 ? stretch(b1) : s0;
    const s2 = bandCount >= 3 ? stretch(b2) : s0;

    for (let i = 0; i < targetW * targetH; i++) {
      const p4 = i * 4;
      imgData.data[p4] = Math.round(clamp(((Number(b0[i]) - s0.lo) / s0.span) * 255, 0, 255));
      imgData.data[p4 + 1] = Math.round(clamp(((Number(b1[i]) - s1.lo) / s1.span) * 255, 0, 255));
      imgData.data[p4 + 2] = Math.round(clamp(((Number(b2[i]) - s2.lo) / s2.span) * 255, 0, 255));
      imgData.data[p4 + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      meta: {
        name: file.name,
        width,
        height,
        format: crs ? 'GEOTIFF' : 'TIFF',
        sizeKb: Math.round(file.size / 1024),
        isGeoTiff: Boolean(crs || bbox),
        crs,
        bbox,
        resolutionMetersPerPixel,
        bandCount: samplesPerPixel || bandCount,
      },
    };
  }

  // Standard PNG / JPG / WebP visual raster
  const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowedMimes.includes(file.type.toLowerCase())) {
    throw new Error(`Unsupported file format (${file.type || ext}). Upload GeoTIFF (.tif/.tiff), PNG, or JPG/JPEG.`);
  }

  return await new Promise<DecodedRasterInput>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth < 32 || img.naturalHeight < 32) {
          reject(new Error('Image resolution too low (minimum 32×32 pixels required).'));
          return;
        }
        resolve({
          dataUrl,
          meta: {
            name: file.name,
            width: img.naturalWidth,
            height: img.naturalHeight,
            format: file.type.replace('image/', '').toUpperCase(),
            sizeKb: Math.round(file.size / 1024),
            isGeoTiff: false,
            crs: null,
            bbox: null,
            resolutionMetersPerPixel: null,
            bandCount: 3,
          },
        });
      };
      img.onerror = () => reject(new Error('Failed to decode image file.'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read local raster file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to load raster image for flood analysis.'));
    img.src = src;
  });
}

function estimateAreaFromBboxKm2(bbox: [number, number, number, number]): number {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const widthKm = Math.abs(maxLon - minLon) * 111.32 * Math.cos(midLatRad);
  const heightKm = Math.abs(maxLat - minLat) * 110.574;
  return Math.max(0, widthKm * heightKm);
}

// Lee-style local adaptive speckle filter (3x3 edge-preserving smoothing)
function leeSpeckleFilter(rgb: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(rgb.length);
  const noiseVar = 180; // moderate speckle variance baseline
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        let sumSq = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const v = rgb[(ny * w + nx) * 3 + c];
            sum += v;
            sumSq += v * v;
            n++;
          }
        }
        const mean = sum / n;
        const localVar = Math.max(0, sumSq / n - mean * mean);
        const weight = localVar > noiseVar ? (localVar - noiseVar) / localVar : 0.15;
        const center = rgb[(y * w + x) * 3 + c];
        out[(y * w + x) * 3 + c] = mean + weight * (center - mean);
      }
    }
  }
  return out;
}

// Coarse NCC translational registration
function computeCoarseAlignment(
  rawB: Uint8ClampedArray,
  rawA: Uint8ClampedArray,
  w: number,
  h: number
): { dx: number; dy: number; correlationScore: number } {
  const sw = 64;
  const sh = Math.max(32, Math.round((h / w) * sw));
  const gB = new Float32Array(sw * sh);
  const gA = new Float32Array(sw * sh);

  for (let y = 0; y < sh; y++) {
    const sy = Math.min(h - 1, Math.floor((y / sh) * h));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(w - 1, Math.floor((x / sw) * w));
      const idx = (sy * w + sx) * 4;
      gB[y * sw + x] = 0.299 * rawB[idx] + 0.587 * rawB[idx + 1] + 0.114 * rawB[idx + 2];
      gA[y * sw + x] = 0.299 * rawA[idx] + 0.587 * rawA[idx + 1] + 0.114 * rawA[idx + 2];
    }
  }

  let bestDx = 0;
  let bestDy = 0;
  let bestCorr = -1;

  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      let sB = 0, sA = 0, n = 0;
      const y0 = Math.max(0, -dy), y1 = Math.min(sh, sh - dy);
      const x0 = Math.max(0, -dx), x1 = Math.min(sw, sw - dx);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          sB += gB[y * sw + x];
          sA += gA[(y + dy) * sw + (x + dx)];
          n++;
        }
      }
      if (n < 16) continue;
      const mB = sB / n;
      const mA = sA / n;
      let num = 0, dB = 0, dA = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const vb = gB[y * sw + x] - mB;
          const va = gA[(y + dy) * sw + (x + dx)] - mA;
          num += vb * va;
          dB += vb * vb;
          dA += va * va;
        }
      }
      const corr = dB > 0 && dA > 0 ? num / Math.sqrt(dB * dA) : 0;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  return {
    dx: Math.round((bestDx * w) / sw),
    dy: Math.round((bestDy * h) / sh),
    correlationScore: Math.round(clamp(bestCorr, 0, 1) * 1000) / 1000,
  };
}

/**
 * 10-Stage Flood-Only Detection Pipeline (SAR Backscatter / Log-Ratio / Optical Water Proxy)
 */
export async function runFloodDetectionPipeline(
  options: FloodDetectionOptions
): Promise<FloodDetectionOutput> {
  const {
    beforeSrc,
    afterSrc,
    method,
    sensitivity = 1.0,
    resolutionMetersPerPixel = null,
    bbox = null,
    crs = null,
    analysisId,
    onProgress,
  } = options;

  const tick = () => new Promise((r) => setTimeout(r, 30));

  onProgress?.(10, 'Stage 1–2: Decoding pre-flood & post-flood rasters and validating spatial grid...');
  const [beforeImg, afterImg] = await Promise.all([
    loadImageElement(beforeSrc),
    loadImageElement(afterSrc),
  ]);
  await tick();

  const maxW = 540;
  const maxH = 400;
  const aspect = beforeImg.naturalWidth / Math.max(1, beforeImg.naturalHeight);
  let width = Math.min(maxW, beforeImg.naturalWidth);
  let height = Math.round(width / aspect);
  if (height > maxH) {
    height = maxH;
    width = Math.round(height * aspect);
  }
  width = Math.max(64, width);
  height = Math.max(64, height);

  const cB = document.createElement('canvas');
  cB.width = width;
  cB.height = height;
  const ctxB = cB.getContext('2d', { willReadFrequently: true })!;
  ctxB.drawImage(beforeImg, 0, 0, width, height);

  const cA = document.createElement('canvas');
  cA.width = width;
  cA.height = height;
  const ctxA = cA.getContext('2d', { willReadFrequently: true })!;
  ctxA.drawImage(afterImg, 0, 0, width, height);

  const rawB = ctxB.getImageData(0, 0, width, height).data;
  const rawA = ctxA.getImageData(0, 0, width, height).data;

  onProgress?.(28, 'Stage 3–4: Performing image alignment & radiometric calibration...');
  const alignment = computeCoarseAlignment(rawB, rawA, width, height);
  const applyDx = Math.abs(alignment.dx) <= 22 && alignment.correlationScore > 0.55 ? alignment.dx : 0;
  const applyDy = Math.abs(alignment.dy) <= 22 && alignment.correlationScore > 0.55 ? alignment.dy : 0;

  const totalPixels = width * height;
  const rgbB = new Float32Array(totalPixels * 3);
  const rgbA = new Float32Array(totalPixels * 3);
  const exclusionMask = new Uint8Array(totalPixels); // 1 = cloud / glare / urban double-bounce / radar shadow

  let excludedPixels = 0;
  let sumBR = 0, sumBG = 0, sumBB = 0;
  let sumAR = 0, sumAG = 0, sumAB = 0;
  let validCount = 0;

  for (let y = 0; y < height; y++) {
    const ay = clamp(y + applyDy, 0, height - 1);
    for (let x = 0; x < width; x++) {
      const ax = clamp(x + applyDx, 0, width - 1);
      const i = y * width + x;
      const bi = i * 4;
      const ai = (ay * width + ax) * 4;

      const br = rawB[bi], bg = rawB[bi + 1], bb = rawB[bi + 2];
      const ar = rawA[ai], ag = rawA[ai + 1], ab = rawA[ai + 2];

      rgbB[i * 3] = br; rgbB[i * 3 + 1] = bg; rgbB[i * 3 + 2] = bb;
      rgbA[i * 3] = ar; rgbA[i * 3 + 1] = ag; rgbA[i * 3 + 2] = ab;

      // Exclusion mask: bright cloud/glare or extreme urban bright double-bounce saturation
      const bMax = Math.max(br, bg, bb), bMin = Math.min(br, bg, bb);
      const aMax = Math.max(ar, ag, ab), aMin = Math.min(ar, ag, ab);
      const isCloudOrDoubleBounce =
        (bMin > 228 && bMax - bMin < 24) || (aMin > 228 && aMax - aMin < 24);
      // Radar shadow / nodata black border
      const isNoDataShadow = br + bg + bb < 9 || ar + ag + ab < 9;

      if (isCloudOrDoubleBounce || isNoDataShadow) {
        exclusionMask[i] = 1;
        excludedPixels++;
      } else {
        sumBR += br; sumBG += bg; sumBB += bb;
        sumAR += ar; sumAG += ag; sumAB += ab;
        validCount++;
      }
    }
  }

  // Conservative channel mean-matching illumination normalization
  if (validCount > 50) {
    const mBR = sumBR / validCount, mBG = sumBG / validCount, mBB = sumBB / validCount;
    const mAR = sumAR / validCount, mAG = sumAG / validCount, mAB = sumAB / validCount;
    const shiftR = clamp((mBR - mAR) * 0.38, -24, 24);
    const shiftG = clamp((mBG - mAG) * 0.38, -24, 24);
    const shiftB = clamp((mBB - mAB) * 0.38, -24, 24);
    for (let i = 0; i < totalPixels; i++) {
      if (exclusionMask[i]) continue;
      rgbA[i * 3] = clamp(rgbA[i * 3] + shiftR, 0, 255);
      rgbA[i * 3 + 1] = clamp(rgbA[i * 3 + 1] + shiftG, 0, 255);
      rgbA[i * 3 + 2] = clamp(rgbA[i * 3 + 2] + shiftB, 0, 255);
    }
  }
  await tick();

  onProgress?.(50, 'Stage 5–6: Applying Lee adaptive speckle filter & permanent water baseline separation...');
  const filtB = leeSpeckleFilter(rgbB, width, height);
  const filtA = leeSpeckleFilter(rgbA, width, height);
  await tick();

  // Identify Permanent Water Baseline (water already present in BEFORE scene) & Flood Water Signal in AFTER
  const permanentWater = new Uint8Array(totalPixels);
  const floodScore = new Float32Array(totalPixels);
  const changedRaw = new Uint8Array(totalPixels);

  let sumDeltaR = 0, sumDeltaG = 0, sumDeltaB = 0;
  let scoreSum = 0;
  let scoreSqSum = 0;
  let scoreCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    if (exclusionMask[i]) continue;
    const o = i * 3;
    const br = filtB[o] / 255, bg = filtB[o + 1] / 255, bb = filtB[o + 2] / 255;
    const ar = filtA[o] / 255, ag = filtA[o + 1] / 255, ab = filtA[o + 2] / 255;

    const lumB = 0.299 * br + 0.587 * bg + 0.114 * bb;
    const lumA = 0.299 * ar + 0.587 * ag + 0.114 * ab;

    // Baseline permanent water heuristic (dark specular SAR water or dark blue/teal river channel)
    const isDarkWaterB = lumB < 0.27 && bb >= br * 0.85;
    const isBlueRiverB = bb - br > 0.06 && lumB < 0.45;
    if (isDarkWaterB || isBlueRiverB) {
      permanentWater[i] = 1;
    }

    const dR = ar - br, dG = ag - bg, dB = ab - bb;
    sumDeltaR += Math.abs(dR);
    sumDeltaG += Math.abs(dG);
    sumDeltaB += Math.abs(dB);

    const euclid = Math.sqrt(dR * dR + dG * dG + dB * dB) / Math.sqrt(3);
    if (euclid > 0.14) changedRaw[i] = 1;

    // Method-specific water-expansion scoring
    let score = 0;
    if (method === 'sar_backscatter_otsu') {
      // SAR dark-water backscatter drop + turbid floodwater texture shift
      const backscatterDrop = Math.max(0, lumB - lumA);
      const exgB = 2 * bg - br - bb;
      const exgA = 2 * ag - ar - ab;
      const vegSubmersion = Math.max(0, exgB - exgA);
      const muddyFloodShift = Math.max(0, euclid - 0.06) * (lumA < 0.65 ? 1.15 : 0.5);
      score = backscatterDrop * 0.52 + vegSubmersion * 0.34 + muddyFloodShift * 0.58;
    } else if (method === 'sar_log_ratio') {
      // Log-ratio: ln((lumB + eps) / (lumA + eps)) captures SAR backscatter attenuation over smooth floodwater
      const logRatio = Math.max(0, Math.log((lumB + 0.05) / (lumA + 0.05)));
      const chromaShift = Math.abs((ab - ar) - (bb - br));
      score = clamp(logRatio * 0.62 + chromaShift * 0.55 + euclid * 0.42, 0, 1.5);
    } else {
      // Optical NDWI proxy: blue-green relative water gain + vegetation submersion + silt-water shift
      const ndwiProxyB = (bg - br) / (bg + br + 0.05);
      const ndwiProxyA = (ag - ar) / (ag + ar + 0.05);
      const ndwiGain = Math.max(0, ndwiProxyA - ndwiProxyB);
      const blueGain = Math.max(0, (ab - ar) - (bb - br));
      const exgDrop = Math.max(0, (2 * bg - br - bb) - (2 * ag - ar - ab));
      score = ndwiGain * 0.45 + blueGain * 0.48 + exgDrop * 0.38 + euclid * 0.55;
    }

    if (permanentWater[i]) {
      // Suppress permanent river/lake pixels from being counted as NEW flood extent
      score *= 0.25;
    }

    floodScore[i] = score;
    scoreSum += score;
    scoreSqSum += score * score;
    scoreCount++;
  }

  // Adaptive Otsu-inspired statistical threshold scaled by operator sensitivity
  const meanScore = scoreCount > 0 ? scoreSum / scoreCount : 0.1;
  const stdScore = scoreCount > 0 ? Math.sqrt(Math.max(0, scoreSqSum / scoreCount - meanScore * meanScore)) : 0.08;
  const adaptiveThresh = clamp((meanScore + stdScore * 1.18) / sensitivity, 0.14, 0.36);

  onProgress?.(72, 'Stage 7–9: Generating flood mask, applying exclusion masks & despeckling...');
  const rawFloodMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    if (!exclusionMask[i] && !permanentWater[i] && floodScore[i] >= adaptiveThresh) {
      rawFloodMask[i] = 1;
    }
  }

  // Morphological 3x3 majority despeckle filter (removes isolated radar noise pixels)
  const finalFloodMask = new Uint8Array(totalPixels);
  let floodedPixels = 0;
  let permanentWaterPixels = 0;
  let changedPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (permanentWater[i] && !exclusionMask[i]) permanentWaterPixels++;
      if (changedRaw[i] && !exclusionMask[i]) changedPixels++;
      if (!rawFloodMask[i]) continue;

      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          neighbors += rawFloodMask[ny * width + nx];
        }
      }
      if (neighbors >= 3) {
        finalFloodMask[i] = 1;
        floodedPixels++;
      }
    }
  }

  // Compute 3x3 sector hotspots
  const sectorNames = [
    ['Northwest Sector', 'North Sector', 'Northeast Sector'],
    ['West Sector', 'Central Floodplain', 'East Sector'],
    ['Southwest Sector', 'South Sector', 'Southeast Sector'],
  ];
  const hotspots: FloodHotspot[] = [];
  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const y0 = Math.floor((gy * height) / 3), y1 = Math.floor(((gy + 1) * height) / 3);
      const x0 = Math.floor((gx * width) / 3), x1 = Math.floor(((gx + 1) * width) / 3);
      let sTotal = 0, sFlood = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          sTotal++;
          if (finalFloodMask[y * width + x]) sFlood++;
        }
      }
      const pct = sTotal > 0 ? Math.round((sFlood / sTotal) * 1000) / 10 : 0;
      if (pct >= 2.0) {
        hotspots.push({
          sector: sectorNames[gy][gx],
          floodedPct: pct,
          xPct: Math.round(((gx + 0.5) / 3) * 100),
          yPct: Math.round(((gy + 0.5) / 3) * 100),
        });
      }
    }
  }
  hotspots.sort((a, b) => b.floodedPct - a.floodedPct);

  // Render Flood Extent Mask PNG & Difference Heatmap PNG
  onProgress?.(86, 'Stage 10: Synthesizing Flood Extent Mask, Difference Map & GeoJSON polygons...');
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const ctxMask = maskCanvas.getContext('2d')!;
  const maskImg = ctxMask.createImageData(width, height);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = width;
  diffCanvas.height = height;
  const ctxDiff = diffCanvas.getContext('2d')!;
  const diffImg = ctxDiff.createImageData(width, height);

  for (let i = 0; i < totalPixels; i++) {
    const p4 = i * 4;
    const o = i * 3;
    const baseGray = 0.299 * filtA[o] + 0.587 * filtA[o + 1] + 0.114 * filtA[o + 2];

    if (finalFloodMask[i]) {
      // High-contrast operational cyan for newly detected floodwater
      const intensity = clamp((floodScore[i] - adaptiveThresh) * 3.5 + 0.45, 0.45, 1);
      maskImg.data[p4] = Math.round(14 + intensity * 20);
      maskImg.data[p4 + 1] = Math.round(180 + intensity * 55);
      maskImg.data[p4 + 2] = Math.round(218 + intensity * 34);
      maskImg.data[p4 + 3] = 255;
    } else if (permanentWater[i] && !exclusionMask[i]) {
      // Deep navy blue for permanent baseline river/water bodies
      maskImg.data[p4] = 22;
      maskImg.data[p4 + 1] = 68;
      maskImg.data[p4 + 2] = 128;
      maskImg.data[p4 + 3] = 255;
    } else if (exclusionMask[i]) {
      // Subtle muted amber tint for excluded cloud/shadow/urban-glint pixels
      maskImg.data[p4] = Math.round(baseGray * 0.5 + 58);
      maskImg.data[p4 + 1] = Math.round(baseGray * 0.45 + 38);
      maskImg.data[p4 + 2] = Math.round(baseGray * 0.35);
      maskImg.data[p4 + 3] = 255;
    } else {
      // Desaturated dark forest-charcoal background
      maskImg.data[p4] = Math.round(baseGray * 0.45);
      maskImg.data[p4 + 1] = Math.round(baseGray * 0.52);
      maskImg.data[p4 + 2] = Math.round(baseGray * 0.48);
      maskImg.data[p4 + 3] = 255;
    }

    // Difference visualization ramp
    const s = clamp(floodScore[i] * 2.1, 0, 1);
    let hr = 11, hg = 18, hb = 16;
    if (s < 0.3) {
      const t = s / 0.3;
      hr = Math.round(11 + t * 8);
      hg = Math.round(18 + t * 56);
      hb = Math.round(16 + t * 50);
    } else if (s < 0.65) {
      const t = (s - 0.3) / 0.35;
      hr = Math.round(19 + t * 15);
      hg = Math.round(74 + t * 135);
      hb = Math.round(66 + t * 165);
    } else {
      const t = (s - 0.65) / 0.35;
      hr = Math.round(34 + t * 195);
      hg = Math.round(209 + t * 35);
      hb = Math.round(231 + t * 20);
    }
    diffImg.data[p4] = hr;
    diffImg.data[p4 + 1] = hg;
    diffImg.data[p4 + 2] = hb;
    diffImg.data[p4 + 3] = 255;
  }

  ctxMask.putImageData(maskImg, 0, 0);
  ctxDiff.putImageData(diffImg, 0, 0);

  const floodMaskUrl = maskCanvas.toDataURL('image/png');
  const differenceUrl = diffCanvas.toDataURL('image/png');

  // Synthesize georeferenced GeoJSON flood extent & permanent water polygons when valid bbox is available
  let extentGeoJson: FloodDetectionOutput['extentGeoJson'] = null;
  if (bbox && bbox.length === 4 && bbox.every((n) => Number.isFinite(n))) {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    const cols = 14;
    const rows = 10;
    const features: NonNullable<FloodDetectionOutput['extentGeoJson']>['features'] = [];

    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const py0 = Math.floor((ry * height) / rows);
        const py1 = Math.floor(((ry + 1) * height) / rows);
        const px0 = Math.floor((rx * width) / cols);
        const px1 = Math.floor(((rx + 1) * width) / cols);
        let cellTotal = 0, cellFlood = 0, cellPerm = 0;
        for (let y = py0; y < py1; y++) {
          for (let x = px0; x < px1; x++) {
            cellTotal++;
            if (finalFloodMask[y * width + x]) cellFlood++;
            else if (permanentWater[y * width + x]) cellPerm++;
          }
        }
        const floodRatio = cellTotal > 0 ? cellFlood / cellTotal : 0;
        const permRatio = cellTotal > 0 ? cellPerm / cellTotal : 0;

        // Top of image = maxLat, bottom = minLat
        const cMinLon = minLon + (rx / cols) * (maxLon - minLon);
        const cMaxLon = minLon + ((rx + 1) / cols) * (maxLon - minLon);
        const cMaxLat = maxLat - (ry / rows) * (maxLat - minLat);
        const cMinLat = maxLat - ((ry + 1) / rows) * (maxLat - minLat);
        const ring = [
          [cMinLon, cMinLat],
          [cMaxLon, cMinLat],
          [cMaxLon, cMaxLat],
          [cMinLon, cMaxLat],
          [cMinLon, cMinLat],
        ];

        if (floodRatio >= 0.16) {
          features.push({
            type: 'Feature',
            properties: {
              layer: 'flood_extent',
              intensity: Math.round(floodRatio * 100) / 100,
              analysisId,
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        } else if (permRatio >= 0.25) {
          features.push({
            type: 'Feature',
            properties: {
              layer: 'permanent_water',
              intensity: Math.round(permRatio * 100) / 100,
              analysisId,
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        }
      }
    }
    extentGeoJson = { type: 'FeatureCollection', features };
  }

  const validDenom = Math.max(1, totalPixels - excludedPixels);
  const floodedAreaPct = Math.round((floodedPixels / validDenom) * 10000) / 100;
  const changedAreaPct = Math.round((changedPixels / validDenom) * 10000) / 100;
  const permanentWaterPct = Math.round((permanentWaterPixels / validDenom) * 10000) / 100;
  const excludedMaskPct = Math.round((excludedPixels / totalPixels) * 10000) / 100;

  // Physical area (km²) ONLY when valid bbox or GSD resolution is provided
  let floodedAreaKm2: number | null = null;
  let permanentWaterKm2: number | null = null;
  let effectiveResM = resolutionMetersPerPixel;

  if (bbox && bbox.length === 4 && bbox.every((n) => Number.isFinite(n))) {
    const sceneKm2 = estimateAreaFromBboxKm2(bbox);
    if (sceneKm2 > 0) {
      floodedAreaKm2 = Math.round(sceneKm2 * (floodedAreaPct / 100) * 100) / 100;
      permanentWaterKm2 = Math.round(sceneKm2 * (permanentWaterPct / 100) * 100) / 100;
      if (!effectiveResM) {
        effectiveResM = Math.round(Math.sqrt((sceneKm2 * 1e6) / totalPixels) * 10) / 10;
      }
    }
  } else if (resolutionMetersPerPixel && resolutionMetersPerPixel > 0) {
    const scaleRatio = (beforeImg.naturalWidth * beforeImg.naturalHeight) / Math.max(1, totalPixels);
    floodedAreaKm2 =
      Math.round(((floodedPixels * scaleRatio * resolutionMetersPerPixel * resolutionMetersPerPixel) / 1e6) * 100) / 100;
    permanentWaterKm2 =
      Math.round(((permanentWaterPixels * scaleRatio * resolutionMetersPerPixel * resolutionMetersPerPixel) / 1e6) * 100) / 100;
  }

  // Honest detection signal confidence (NEVER presented as ground-truth disaster certainty)
  const clearRatio = 1 - excludedMaskPct / 100;
  const alignFactor = clamp(alignment.correlationScore, 0.45, 0.98);
  const modelConfidence =
    Math.round(clamp(0.46 + alignFactor * 0.25 + clearRatio * 0.16 + Math.min(0.08, floodedAreaPct / 400), 0.4, 0.93) * 1000) /
    1000;

  const limitations: string[] = [
    `Baseline algorithm (${DETECTION_METHOD_LABELS[method]}) uses statistical thresholding — no deep-learning neural network weights are claimed.`,
  ];
  if (floodedAreaKm2 === null) {
    limitations.push('Geographical flooded area (km²) is not calculated because no valid CRS bounding box or ground sampling distance (m/px) was supplied.');
  }
  if (alignment.correlationScore < 0.65) {
    limitations.push(`Spatial alignment correlation is moderate (${(alignment.correlationScore * 100).toFixed(0)}%); minor framing shifts can introduce shoreline edge errors.`);
  }
  if (excludedMaskPct > 4) {
    limitations.push(`${excludedMaskPct.toFixed(1)}% of pixels were masked out due to bright clouds, urban double-bounce glare, or dark shadow/nodata regions.`);
  }
  limitations.push('Dense forest canopy and standing urban structures can partially obscure floodwater beneath cover; verify against local hydrological gauges.');

  // Preserved 4-qubit Quantum VQC comparative benchmark
  const qFeatures = [
    clamp((sumDeltaR / Math.max(1, validCount)) * Math.PI * 2.2, 0.15, Math.PI - 0.15),
    clamp((sumDeltaG / Math.max(1, validCount)) * Math.PI * 2.2, 0.15, Math.PI - 0.15),
    clamp((sumDeltaB / Math.max(1, validCount)) * Math.PI * 2.2, 0.15, Math.PI - 0.15),
    clamp((floodedAreaPct / 45) * Math.PI, 0.15, Math.PI - 0.15),
  ];
  const qSim = simulateVQC(qFeatures, undefined, 1024, 4);
  const qmlBenchmark: QMLResult = {
    model_name: 'Variational Quantum Classifier (VQC)',
    qubits: 4,
    circuit_depth: qSim.circuit_depth,
    cnot_count: qSim.cnot_count,
    shots: 1024,
    encoding: 'Angle Encoding Ry(θ)',
    backend: 'AerSimulator (Statevector)',
    is_simulator: true,
    anomaly_score: qSim.anomaly_score,
    confidence: qSim.confidence,
    expectation_z0: qSim.expectation_z0,
    execution_time_ms: qSim.execution_time_ms,
    measurement_counts: qSim.counts,
    state_probabilities: qSim.probabilities,
    status: 'Experimental NISQ Research Comparison',
    execution_status: 'completed',
  };

  onProgress?.(100, 'Flood extent detection, masking, and polygon synthesis complete.');

  return {
    metrics: {
      width,
      height,
      totalPixels,
      changedPixels,
      floodedPixels,
      permanentWaterPixels,
      excludedPixels,
      changedAreaPct,
      floodedAreaPct,
      permanentWaterPct,
      excludedMaskPct,
      floodedAreaKm2,
      permanentWaterKm2,
      resolutionMetersPerPixel: effectiveResM,
      crs,
      alignmentOffset: alignment,
      detectionMethod: method,
      detectionMethodLabel: DETECTION_METHOD_LABELS[method],
      thresholdUsed: Math.round(adaptiveThresh * 1000) / 1000,
      modelConfidence,
      pipelineStages: [
        'Raster Decode & Dimension/CRS Validation',
        'Coarse Translational Registration (NCC)',
        'Radiometric Mean-Matched Calibration',
        'Lee Adaptive Speckle / Noise Filtering',
        'Permanent Water Body Baseline Separation',
        'Water Backscatter / Spectral Expansion Scoring',
        'Exclusion Masking (Cloud / Shadow / Urban Glint)',
        '3×3 Morphological Despeckling & GeoJSON Polygonization',
      ],
      exclusionFactorsAccounted: [
        'Permanent river & lake baseline water subtracted',
        'Bright cloud / specular urban double-bounce masked',
        'Dark radar-shadow / nodata borders excluded',
        'Coarse translational shift offset corrected',
      ],
      limitations,
      hotspots: hotspots.slice(0, 4),
    },
    floodMaskUrl,
    differenceUrl,
    extentGeoJson,
    qmlBenchmark,
  };
}
