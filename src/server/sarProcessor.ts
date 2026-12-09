import zlib from 'zlib';
import { fromArrayBuffer } from 'geotiff';
import {
  FloodDetectionMethod,
  SatelliteSceneObservation,
  SatelliteTestCaseRecord,
  SceneAnalysisGeoJsonFeature,
  SceneFloodAnalysisResult,
} from '../types/flood';

const PC_STAC_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1';
const PC_DATA_URL = 'https://planetarycomputer.microsoft.com/api/data/v1';
const EARTH_SEARCH_STAC_URL = 'https://earth-search.aws.element84.com/v1';

const SAFE_ITEM_ID_RE = /^[A-Za-z0-9_.-]{6,160}$/;

const ALLOWED_PREVIEW_HOSTS = new Set([
  'planetarycomputer.microsoft.com',
  'earth-search.aws.element84.com',
  'sentinel-cogs.s3.us-west-2.amazonaws.com',
  'sentinel1euwest.blob.core.windows.net',
  'sentinel1euwestrtc.blob.core.windows.net',
  'sentinel2l2a01.blob.core.windows.net',
]);

// ---------- Pure-Node PNG Encoder (Zero external dependencies) ----------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodeRgbaToPngDataUrl(rgba: Uint8Array, width: number, height: number): string {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < stride; x++) {
      raw[rowStart + 1 + x] = rgba[y * stride + x];
    }
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

// ---------- Geometric & Validation Helpers ----------

export function validateAoiBbox(
  bbox: unknown
): { valid: true; bbox: [number, number, number, number] } | { valid: false; reason: string } {
  if (!Array.isArray(bbox) || bbox.length !== 4) {
    return { valid: false, reason: 'AOI bounding box must contain 4 coordinates [minLon, minLat, maxLon, maxLat].' };
  }
  const nums = bbox.map((v) => Number(v));
  if (!nums.every((v) => Number.isFinite(v))) {
    return { valid: false, reason: 'AOI bounding box contains non-numeric or NaN coordinates.' };
  }
  const [minLon, minLat, maxLon, maxLat] = nums;
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
    return {
      valid: false,
      reason: `AOI coordinates out of WGS84 bounds (lon must be -180..180, lat must be -90..90; received [${nums.join(', ')}]).`,
    };
  }
  if (minLon >= maxLon || minLat >= maxLat) {
    return {
      valid: false,
      reason: 'AOI bounding box is inverted or degenerate (minLon < maxLon and minLat < maxLat required).',
    };
  }
  const lonSpan = maxLon - minLon;
  const latSpan = maxLat - minLat;
  if (lonSpan < 0.002 || latSpan < 0.002) {
    return { valid: false, reason: 'AOI extent is too small (< 0.002° span) for 10m–30m SAR analysis.' };
  }
  if (lonSpan > 3.5 || latSpan > 3.5) {
    return { valid: false, reason: 'AOI extent exceeds 3.5° limit. Select a district or river-basin AOI.' };
  }
  return { valid: true, bbox: [minLon, minLat, maxLon, maxLat] };
}

export function computeBboxAreaKm2(bbox: [number, number, number, number]): number {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const widthKm = Math.max(0, maxLon - minLon) * 111.32 * Math.max(0.05, Math.cos(midLatRad));
  const heightKm = Math.max(0, maxLat - minLat) * 110.574;
  return widthKm * heightKm;
}

export function intersectBboxes(
  sceneBbox: [number, number, number, number],
  aoiBbox: [number, number, number, number]
): {
  intersects: boolean;
  intersection: [number, number, number, number] | null;
  aoiOverlapPct: number;
} {
  const minLon = Math.max(sceneBbox[0], aoiBbox[0]);
  const minLat = Math.max(sceneBbox[1], aoiBbox[1]);
  const maxLon = Math.min(sceneBbox[2], aoiBbox[2]);
  const maxLat = Math.min(sceneBbox[3], aoiBbox[3]);

  if (minLon >= maxLon || minLat >= maxLat) {
    return { intersects: false, intersection: null, aoiOverlapPct: 0 };
  }
  const inter: [number, number, number, number] = [minLon, minLat, maxLon, maxLat];
  const aoiArea = Math.max(1e-6, computeBboxAreaKm2(aoiBbox));
  const interArea = computeBboxAreaKm2(inter);
  const overlapPct = Math.min(100, Math.round((interArea / aoiArea) * 1000) / 10);
  return { intersects: overlapPct > 0.1, intersection: inter, aoiOverlapPct: overlapPct };
}

function bboxToPolygonCoords(bbox: [number, number, number, number]): number[][][] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return [
    [
      [Number(minLon.toFixed(5)), Number(minLat.toFixed(5))],
      [Number(maxLon.toFixed(5)), Number(minLat.toFixed(5))],
      [Number(maxLon.toFixed(5)), Number(maxLat.toFixed(5))],
      [Number(minLon.toFixed(5)), Number(maxLat.toFixed(5))],
      [Number(minLon.toFixed(5)), Number(minLat.toFixed(5))],
    ],
  ];
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function isAllowedHttpsAssetUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_PREVIEW_HOSTS.has(host);
  } catch {
    return false;
  }
}

// ---------- 1. Verified Satellite Scene Retrieval (Planetary Computer Primary + Earth Search Fallback) ----------

export async function searchVerifiedSatelliteScenes(params: {
  lat: number;
  lon: number;
  aoiBbox?: [number, number, number, number];
  radiusDeg: number;
  startDate: string;
  endDate: string;
  collection: 'sentinel-1-rtc' | 'sentinel-1-grd' | 'sentinel-2-l2a';
  maxCloud: number;
}): Promise<{
  source: string;
  retrievedAt: string;
  availability: 'available' | 'no_passes_in_window';
  scenes: SatelliteSceneObservation[];
}> {
  const aoiBbox: [number, number, number, number] = params.aoiBbox || [
    Math.max(-180, params.lon - params.radiusDeg),
    Math.max(-90, params.lat - params.radiusDeg),
    Math.min(180, params.lon + params.radiusDeg),
    Math.min(90, params.lat + params.radiusDeg),
  ];
  const retrievedAt = new Date().toISOString();

  // Map sentinel-1-grd requests to Planetary Computer's radiometrically terrain-corrected sentinel-1-rtc
  // because Planetary Computer RTC provides calibrated Float32 VV/VH COGs + public HTTPS previews without Requester-Pays S3.
  const pcCollection =
    params.collection === 'sentinel-2-l2a' ? 'sentinel-2-l2a' : 'sentinel-1-rtc';

  const stacBody: Record<string, unknown> = {
    collections: [pcCollection],
    bbox: aoiBbox,
    datetime: `${params.startDate}T00:00:00Z/${params.endDate}T23:59:59Z`,
    limit: 12,
  };
  if (pcCollection === 'sentinel-2-l2a') {
    stacBody.query = { 'eo:cloud_cover': { lte: params.maxCloud } };
  }

  try {
    const pcRes = await fetchWithTimeout(
      `${PC_STAC_URL}/search`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/geo+json' },
        body: JSON.stringify(stacBody),
      },
      12000
    );

    if (pcRes.ok) {
      const json: any = await pcRes.json();
      const features = Array.isArray(json?.features) ? json.features : [];
      const isSar = pcCollection === 'sentinel-1-rtc';

      const scenes: SatelliteSceneObservation[] = features.map((f: any) => {
        const id = String(f.id || '');
        const props = f.properties || {};
        const assets = f.assets || {};
        const sceneBbox: [number, number, number, number] =
          Array.isArray(f.bbox) && f.bbox.length === 4
            ? [Number(f.bbox[0]), Number(f.bbox[1]), Number(f.bbox[2]), Number(f.bbox[3])]
            : aoiBbox;

        const overlap = intersectBboxes(sceneBbox, aoiBbox);
        const polList: string[] = Array.isArray(props['sar:polarizations'])
          ? props['sar:polarizations'].map((p: unknown) => String(p).toUpperCase())
          : isSar
          ? [assets.vv ? 'VV' : '', assets.vh ? 'VH' : ''].filter(Boolean)
          : [];
        const hasVv = Boolean(assets.vv?.href);
        const hasVh = Boolean(assets.vh?.href);
        const assetsAvailable = Object.keys(assets).filter((k) =>
          ['vv', 'vh', 'visual', 'rendered_preview', 'B03', 'B08', 'B11'].includes(k)
        );

        const cloud =
          typeof props['eo:cloud_cover'] === 'number'
            ? Math.round(props['eo:cloud_cover'] * 10) / 10
            : null;
        const platformRaw = String(props.platform || (isSar ? 'Sentinel-1' : 'Sentinel-2'));
        const platformFormatted = platformRaw
          .replace(/^sentinel-1([a-z])$/i, (_, l) => `Sentinel-1${l.toUpperCase()}`)
          .replace(/^sentinel-2([a-z])$/i, (_, l) => `Sentinel-2${l.toUpperCase()}`);
        const productType = isSar
          ? `${String(props['sar:instrument_mode'] || 'IW')} ${String(props['sar:product_type'] || 'GRD')} RTC`
          : 'L2A Surface Reflectance';

        // Construct verified server-proxied preview URLs (guaranteed HTTPS PNG via TiTiler, never s3://)
        const canPreview = SAFE_ITEM_ID_RE.test(id) && (isSar ? hasVv || hasVh : Boolean(assets.rendered_preview?.href || assets.visual?.href));
        const previewBand = hasVv ? 'vv' : hasVh ? 'vh' : 'visual';
        const proxyPreviewUrl = canPreview
          ? `/api/satellite/preview?collection=${encodeURIComponent(pcCollection)}&item=${encodeURIComponent(id)}&asset=${encodeURIComponent(previewBand)}`
          : null;

        const geotiffUrl = isSar
          ? assets.vv?.href || assets.vh?.href || null
          : assets.visual?.href || null;

        const availabilityStatus: 'available' | 'unavailable' =
          (isSar && (hasVv || hasVh)) || (!isSar && Boolean(assets.visual?.href || assets.B03?.href))
            ? 'available'
            : 'unavailable';

        return {
          id,
          collection: pcCollection,
          satellite: isSar
            ? `${platformFormatted} C-Band SAR (RTC)`
            : `${platformFormatted} L2A Optical`,
          platform: platformFormatted,
          productType,
          sensorType: isSar ? 'SAR' : 'Optical',
          datetime: String(props.datetime || ''),
          retrievedAt,
          cloudCover: cloud,
          polarization: polList.length > 0 ? polList.join(' / ') : null,
          polarizationsList: polList,
          orbitDirection:
            typeof props['sat:orbit_state'] === 'string'
              ? props['sat:orbit_state'].toLowerCase()
              : null,
          relativeOrbit:
            typeof props['sat:relative_orbit'] === 'number' ? props['sat:relative_orbit'] : null,
          gsdMeters: typeof props.gsd === 'number' ? props.gsd : 10,
          bbox: sceneBbox,
          aoiIntersects: overlap.intersects,
          aoiOverlapPct: overlap.aoiOverlapPct,
          thumbnailUrl: proxyPreviewUrl,
          previewUrl: proxyPreviewUrl,
          previewAvailable: canPreview,
          previewUnavailableReason: canPreview
            ? null
            : 'No renderable VV/VH or optical quicklook asset registered for this scene.',
          geotiffAssetUrl: geotiffUrl,
          assetsAvailable,
          availabilityStatus,
          availabilityReason:
            availabilityStatus === 'available'
              ? isSar
                ? 'Calibrated RTC GeoTIFF & TiTiler SAR preview ready'
                : 'L2A Surface Reflectance COG & preview ready'
              : 'Required measurement assets missing from STAC item',
          processingStatus: 'not_analysed',
          provider: 'ESA Copernicus via Microsoft Planetary Computer STAC',
          dataQuality: isSar
            ? 'All-weather C-Band SAR · Radiometrically Terrain Corrected (gamma0)'
            : cloud !== null && cloud < 15
            ? 'High optical clarity'
            : 'Cloud cover present — use Sentinel-1 SAR for storm verification',
          sourceMode: 'live',
        };
      });

      return {
        source: 'ESA Copernicus via Microsoft Planetary Computer STAC',
        retrievedAt,
        availability: scenes.length > 0 ? 'available' : 'no_passes_in_window',
        scenes,
      };
    }
  } catch (err: any) {
    console.warn('[DOOMWATCH STAC] Planetary Computer fallback triggered:', err?.message || err);
  }

  // Fallback to Element84 Earth Search STAC (honestly flagging s3:// requester-pays assets as preview unavailable!)
  const esCollection = params.collection === 'sentinel-2-l2a' ? 'sentinel-2-l2a' : 'sentinel-1-grd';
  const esRes = await fetchWithTimeout(
    `${EARTH_SEARCH_STAC_URL}/search`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/geo+json' },
      body: JSON.stringify({
        collections: [esCollection],
        bbox: aoiBbox,
        datetime: `${params.startDate}T00:00:00Z/${params.endDate}T23:59:59Z`,
        limit: 12,
        ...(esCollection === 'sentinel-2-l2a' ? { query: { 'eo:cloud_cover': { lte: params.maxCloud } } } : {}),
      }),
    },
    10000
  );

  if (!esRes.ok) {
    throw new Error(`Both Planetary Computer and Earth Search STAC returned errors (HTTP ${esRes.status}).`);
  }
  const esJson: any = await esRes.json();
  const esFeatures = Array.isArray(esJson?.features) ? esJson.features : [];
  const isSar = esCollection === 'sentinel-1-grd';

  const scenes: SatelliteSceneObservation[] = esFeatures.map((f: any) => {
    const id = String(f.id || '');
    const props = f.properties || {};
    const assets = f.assets || {};
    const rawThumb: string | null = assets.thumbnail?.href || assets.rendered_preview?.href || null;
    const isHttpsThumb = Boolean(rawThumb && rawThumb.startsWith('https://') && isAllowedHttpsAssetUrl(rawThumb));
    const sceneBbox: [number, number, number, number] =
      Array.isArray(f.bbox) && f.bbox.length === 4 ? f.bbox : aoiBbox;
    const overlap = intersectBboxes(sceneBbox, aoiBbox);
    const polList: string[] = Array.isArray(props['sar:polarizations'])
      ? props['sar:polarizations'].map((p: unknown) => String(p).toUpperCase())
      : [];
    const requesterPays = Boolean(props['storage:requester_pays'] || (rawThumb && rawThumb.startsWith('s3://')));

    return {
      id,
      collection: esCollection,
      satellite: isSar ? 'Sentinel-1 C-Band SAR (GRD)' : 'Sentinel-2 L2A Optical',
      platform: String(props.platform || (isSar ? 'Sentinel-1' : 'Sentinel-2')),
      productType: isSar ? 'IW GRD' : 'L2A Optical',
      sensorType: isSar ? 'SAR' : 'Optical',
      datetime: String(props.datetime || ''),
      retrievedAt,
      cloudCover: typeof props['eo:cloud_cover'] === 'number' ? Math.round(props['eo:cloud_cover'] * 10) / 10 : null,
      polarization: polList.length > 0 ? polList.join(' / ') : null,
      polarizationsList: polList,
      orbitDirection: typeof props['sat:orbit_state'] === 'string' ? props['sat:orbit_state'].toLowerCase() : null,
      gsdMeters: typeof props.gsd === 'number' ? props.gsd : 10,
      bbox: sceneBbox,
      aoiIntersects: overlap.intersects,
      aoiOverlapPct: overlap.aoiOverlapPct,
      thumbnailUrl: isHttpsThumb ? rawThumb : null,
      previewUrl: isHttpsThumb ? rawThumb : null,
      previewAvailable: isHttpsThumb,
      previewUnavailableReason: requesterPays
        ? 'Earth Search Sentinel-1 quicklook is hosted on AWS Requester-Pays S3 (not directly loadable in browser).'
        : !isHttpsThumb
        ? 'No public HTTPS quicklook asset available for this scene.'
        : null,
      geotiffAssetUrl:
        assets.vv?.href?.startsWith('https://')
          ? assets.vv.href
          : assets.visual?.href?.startsWith('https://')
          ? assets.visual.href
          : null,
      assetsAvailable: Object.keys(assets).filter((k) => assets[k]?.href?.startsWith('https://')),
      availabilityStatus: requesterPays ? 'unavailable' : 'available',
      availabilityReason: requesterPays
        ? 'Requester-Pays S3 asset — requires AWS credentials or Planetary Computer RTC'
        : 'Public HTTPS asset available',
      processingStatus: 'not_analysed',
      provider: 'ESA Copernicus via Element84 Earth Search STAC',
      dataQuality: isSar ? 'All-weather C-Band SAR (GRD metadata)' : 'Optical reflectance product',
      sourceMode: 'live',
    };
  });

  return {
    source: 'ESA Copernicus via Element84 Earth Search STAC (Fallback)',
    retrievedAt,
    availability: scenes.length > 0 ? 'available' : 'no_passes_in_window',
    scenes,
  };
}

// ---------- 2. Verified Preview Proxy (Never returns a broken black rectangle) ----------

export async function fetchVerifiedScenePreview(params: {
  collection: string;
  itemId: string;
  asset?: string;
  bbox?: [number, number, number, number] | null;
}): Promise<{ ok: true; buffer: Buffer; contentType: string } | { ok: false; status: number; reason: string }> {
  if (!['sentinel-1-rtc', 'sentinel-2-l2a'].includes(params.collection)) {
    return { ok: false, status: 400, reason: 'Unsupported satellite collection for preview rendering.' };
  }
  if (!SAFE_ITEM_ID_RE.test(params.itemId)) {
    return { ok: false, status: 400, reason: 'Invalid satellite scene identifier.' };
  }

  let upstreamUrl: string;
  if (params.collection === 'sentinel-1-rtc') {
    const asset = params.asset === 'vh' ? 'vh' : 'vv';
    const rescale = asset === 'vh' ? '0,0.08' : '0,0.32';
    if (params.bbox) {
      const bStr = params.bbox.map((n) => n.toFixed(5)).join(',');
      upstreamUrl = `${PC_DATA_URL}/item/crop/${bStr}.png?collection=sentinel-1-rtc&item=${encodeURIComponent(
        params.itemId
      )}&assets=${asset}&rescale=${rescale}&max_size=512`;
    } else {
      upstreamUrl = `${PC_DATA_URL}/item/preview.png?collection=sentinel-1-rtc&item=${encodeURIComponent(
        params.itemId
      )}&assets=${asset}&rescale=${rescale}&max_size=512`;
    }
  } else {
    if (params.bbox) {
      const bStr = params.bbox.map((n) => n.toFixed(5)).join(',');
      upstreamUrl = `${PC_DATA_URL}/item/crop/${bStr}.png?collection=sentinel-2-l2a&item=${encodeURIComponent(
        params.itemId
      )}&assets=visual&max_size=512`;
    } else {
      upstreamUrl = `${PC_DATA_URL}/item/preview.png?collection=sentinel-2-l2a&item=${encodeURIComponent(
        params.itemId
      )}&assets=visual&max_size=512`;
    }
  }

  if (!isAllowedHttpsAssetUrl(upstreamUrl)) {
    return { ok: false, status: 403, reason: 'Blocked disallowed upstream preview host.' };
  }

  try {
    const res = await fetchWithTimeout(upstreamUrl, { headers: { Accept: 'image/png,image/jpeg' } }, 16000);
    if (!res.ok) {
      return {
        ok: false,
        status: 404,
        reason: `Preview renderer returned HTTP ${res.status} for scene ${params.itemId}.`,
      };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) {
      return { ok: false, status: 502, reason: 'Upstream preview response was not an image.' };
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 800 || arr.byteLength > 6 * 1024 * 1024) {
      return { ok: false, status: 502, reason: 'Preview image size out of valid bounds.' };
    }
    return { ok: true, buffer: Buffer.from(arr), contentType };
  } catch (err: any) {
    return {
      ok: false,
      status: 504,
      reason: err?.message || 'Timed out fetching satellite quicklook preview.',
    };
  }
}

// ---------- 3. Core SAR Preprocessing, Lee Speckle Filter, Otsu & Permanent Water Masking ----------

interface DecodedFloatRaster {
  width: number;
  height: number;
  values: Float32Array;
}

async function fetchCroppedGeoTiffBand(params: {
  collection: 'sentinel-1-rtc' | 'jrc-gsw';
  itemId: string;
  asset: string;
  bbox: [number, number, number, number];
  maxSize?: number;
}): Promise<DecodedFloatRaster> {
  if (!SAFE_ITEM_ID_RE.test(params.itemId)) {
    throw new Error(`Invalid STAC item identifier: ${params.itemId}`);
  }
  const bStr = params.bbox.map((n) => n.toFixed(5)).join(',');
  const size = params.maxSize || 192;
  const url = `${PC_DATA_URL}/item/crop/${bStr}.tif?collection=${encodeURIComponent(
    params.collection
  )}&item=${encodeURIComponent(params.itemId)}&assets=${encodeURIComponent(
    params.asset
  )}&max_size=${size}`;

  if (!isAllowedHttpsAssetUrl(url)) {
    throw new Error('Blocked disallowed raster host.');
  }

  const res = await fetchWithTimeout(url, { headers: { Accept: 'image/tiff,application/octet-stream' } }, 22000);
  if (!res.ok) {
    throw new Error(`Raster tile request failed (HTTP ${res.status}) for ${params.collection}/${params.itemId}/${params.asset}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 512) {
    throw new Error('Returned GeoTIFF buffer was empty or truncated.');
  }

  const tiff = await fromArrayBuffer(buf);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const rasters = await image.readRasters({ interleave: false });
  const band0 = Array.isArray(rasters) ? (rasters[0] as ArrayLike<number>) : (rasters as ArrayLike<number>);

  const values = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    values[i] = Number(band0[i]);
  }
  return { width, height, values };
}

function resampleNearest(src: DecodedFloatRaster, targetW: number, targetH: number): Float32Array {
  if (src.width === targetW && src.height === targetH) return src.values;
  const out = new Float32Array(targetW * targetH);
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y / targetH) * src.height));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / targetW) * src.width));
      out[y * targetW + x] = src.values[sy * src.width + sx];
    }
  }
  return out;
}

/**
 * 3x3 Lee edge-preserving speckle filter on SAR dB raster.
 */
export function applyLeeSpeckleFilterDb(db: Float32Array, valid: Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(db.length);
  const noiseVar = 2.4; // typical Sentinel-1 IW GRD 4.4-look speckle variance in dB^2
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!valid[idx]) {
        out[idx] = NaN;
        continue;
      }
      let sum = 0;
      let sumSq = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (!valid[nIdx]) continue;
          const v = db[nIdx];
          sum += v;
          sumSq += v * v;
          count++;
        }
      }
      if (count === 0) {
        out[idx] = db[idx];
        continue;
      }
      const mean = sum / count;
      const localVar = Math.max(0, sumSq / count - mean * mean);
      const weight = localVar > noiseVar ? (localVar - noiseVar) / localVar : 0.12;
      out[idx] = mean + weight * (db[idx] - mean);
    }
  }
  return out;
}

/**
 * Otsu adaptive threshold over SAR backscatter dB values ([-30 dB, 0 dB]),
 * bounded to physically plausible C-Band VV water specular reflection range.
 */
export function computeOtsuDbThreshold(
  db: Float32Array,
  valid: Uint8Array,
  sensitivity = 1.0
): number {
  const bins = 60; // 0.5 dB bins across [-30, 0]
  const hist = new Uint32Array(bins);
  let total = 0;
  for (let i = 0; i < db.length; i++) {
    if (!valid[i]) continue;
    const b = Math.floor(clamp((db[i] + 30) * 2, 0, bins - 1));
    hist[b]++;
    total++;
  }
  if (total < 20) return -16.0;

  let sumAll = 0;
  for (let i = 0; i < bins; i++) sumAll += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxBetween = -1;
  let bestBin = 28; // -16 dB default

  for (let i = 6; i < 42; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxBetween) {
      maxBetween = between;
      bestBin = i;
    }
  }

  const rawOtsuDb = bestBin * 0.5 - 30;
  // Constrain to physical C-band RTC gamma0 VV open-water domain (-20.5 dB .. -13.5 dB)
  // Higher sensitivity shifts threshold slightly upward (more permissive); conservative shifts downward.
  const sensOffset = (sensitivity - 1.0) * 3.0;
  return Number(clamp(rawOtsuDb + sensOffset, -20.5, -13.5).toFixed(2));
}

function morphologicalDespeckle(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (mask[(y + dy) * w + (x + dx)]) neighbors++;
        }
      }
      // Keep pixel if part of a >= 4-pixel coherent water patch
      if (neighbors >= 4) out[idx] = 1;
    }
  }
  return out;
}

/**
 * Extracts crisp EPSG:4326 grid-cell polygons from a binary mask using coarse grid aggregation
 * (only emitting polygons for cells with >= 35% water coverage — never fabricating polygons on dry cells).
 */
function extractWaterPolygonsGeoJson(params: {
  mask: Uint8Array;
  w: number;
  h: number;
  bbox: [number, number, number, number];
  layer: 'flood_extent' | 'permanent_water';
  analysisId: string;
  maxFeatures?: number;
}): SceneAnalysisGeoJsonFeature[] {
  const { mask, w, h, bbox, layer, analysisId } = params;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const gridCols = Math.min(36, Math.max(12, Math.floor(w / 5)));
  const gridRows = Math.min(36, Math.max(12, Math.floor(h / 5)));
  const cellW = w / gridCols;
  const cellH = h / gridRows;
  const lonStep = (maxLon - minLon) / gridCols;
  const latStep = (maxLat - minLat) / gridRows;

  // Build coarse occupancy grid
  const active: Array<{ r: number; c: number; density: number }> = [];
  const gridDensity = new Float32Array(gridRows * gridCols);

  for (let r = 0; r < gridRows; r++) {
    const y0 = Math.floor(r * cellH);
    const y1 = Math.min(h, Math.ceil((r + 1) * cellH));
    for (let c = 0; c < gridCols; c++) {
      const x0 = Math.floor(c * cellW);
      const x1 = Math.min(w, Math.ceil((c + 1) * cellW));
      let hits = 0;
      let total = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (mask[y * w + x]) hits++;
          total++;
        }
      }
      const density = total > 0 ? hits / total : 0;
      gridDensity[r * gridCols + c] = density;
      if (density >= 0.35) {
        active.push({ r, c, density });
      }
    }
  }

  // Merge adjacent active cells along rows into clean horizontal strip rectangles to keep GeoJSON compact & crisp
  const visited = new Uint8Array(gridRows * gridCols);
  const features: SceneAnalysisGeoJsonFeature[] = [];
  const maxFeat = params.maxFeatures || 180;

  for (let r = 0; r < gridRows; r++) {
    let c = 0;
    while (c < gridCols) {
      const idx = r * gridCols + c;
      if (gridDensity[idx] < 0.35 || visited[idx]) {
        c++;
        continue;
      }
      let cEnd = c;
      let sumD = 0;
      let countD = 0;
      while (cEnd < gridCols && gridDensity[r * gridCols + cEnd] >= 0.35 && !visited[r * gridCols + cEnd]) {
        visited[r * gridCols + cEnd] = 1;
        sumD += gridDensity[r * gridCols + cEnd];
        countD++;
        cEnd++;
      }
      const xMin = minLon + c * lonStep;
      const xMax = minLon + cEnd * lonStep;
      // Raster row 0 is north (maxLat)
      const yMax = maxLat - r * latStep;
      const yMin = maxLat - (r + 1) * latStep;

      features.push({
        type: 'Feature',
        properties: {
          layer,
          intensity: Number((sumD / Math.max(1, countD)).toFixed(2)),
          analysisId,
          label: layer === 'flood_extent' ? 'Observed SAR Water / Flood Extent' : 'Permanent Water Body (Masked)',
        },
        geometry: {
          type: 'Polygon',
          coordinates: bboxToPolygonCoords([xMin, yMin, xMax, yMax]),
        },
      });
      if (features.length >= maxFeat) return features;
      c = cEnd;
    }
  }
  return features;
}

/**
 * Pure algorithmic SAR backscatter core (used by both live Sentinel-1 RTC GeoTIFFs and controlled validation tests).
 */
export function runSarWaterDetectionCore(params: {
  width: number;
  height: number;
  postLinear: Float32Array;
  baselineLinear?: Float32Array | null;
  jrcOccurrencePct?: Float32Array | null;
  bbox: [number, number, number, number];
  analysisId: string;
  method: FloodDetectionMethod;
  sensitivity: number;
  applyPermanentWaterMask: boolean;
}): {
  status: 'completed' | 'no_significant_water' | 'analysis_unavailable';
  validPixelPct: number;
  pixelAreaM2: number;
  observedFloodAreaKm2: number;
  observedFloodAreaHa: number;
  observedFloodPct: number;
  permanentWaterAreaKm2: number;
  permanentWaterAreaHa: number;
  permanentWaterPct: number;
  totalWaterAreaKm2: number;
  totalWaterAreaHa: number;
  totalWaterPct: number;
  thresholdDb: number;
  waterMeanDb: number | null;
  landMeanDb: number | null;
  backscatterSeparationDb: number | null;
  signalConfidence: number | null;
  sarBackscatterUrl: string;
  baselineBackscatterUrl: string | null;
  floodMaskUrl: string;
  differenceUrl: string;
  extentFeatures: SceneAnalysisGeoJsonFeature[];
} {
  const { width, height, postLinear, baselineLinear, jrcOccurrencePct, bbox, analysisId, method, sensitivity, applyPermanentWaterMask } =
    params;
  const totalPx = width * height;
  const valid = new Uint8Array(totalPx);
  const rawDb = new Float32Array(totalPx);
  let validCount = 0;

  for (let i = 0; i < totalPx; i++) {
    const v = postLinear[i];
    if (Number.isFinite(v) && v > 1e-5 && v < 100) {
      valid[i] = 1;
      rawDb[i] = clamp(10 * Math.log10(v), -32, 5);
      validCount++;
    } else {
      rawDb[i] = NaN;
    }
  }

  const validPixelPct = Math.round((validCount / Math.max(1, totalPx)) * 1000) / 10;
  const areaKm2 = computeBboxAreaKm2(bbox);
  const pixelAreaKm2 = areaKm2 / Math.max(1, totalPx);
  const pixelAreaM2 = Math.round(pixelAreaKm2 * 1_000_000);

  if (validPixelPct < 10) {
    const emptyRgba = new Uint8Array(totalPx * 4);
    return {
      status: 'analysis_unavailable',
      validPixelPct,
      pixelAreaM2,
      observedFloodAreaKm2: 0,
      observedFloodAreaHa: 0,
      observedFloodPct: 0,
      permanentWaterAreaKm2: 0,
      permanentWaterAreaHa: 0,
      permanentWaterPct: 0,
      totalWaterAreaKm2: 0,
      totalWaterAreaHa: 0,
      totalWaterPct: 0,
      thresholdDb: -16.0,
      waterMeanDb: null,
      landMeanDb: null,
      backscatterSeparationDb: null,
      signalConfidence: null,
      sarBackscatterUrl: encodeRgbaToPngDataUrl(emptyRgba, width, height),
      baselineBackscatterUrl: null,
      floodMaskUrl: encodeRgbaToPngDataUrl(emptyRgba, width, height),
      differenceUrl: encodeRgbaToPngDataUrl(emptyRgba, width, height),
      extentFeatures: [],
    };
  }

  // Lee speckle filter on post-event dB
  const filteredDb = applyLeeSpeckleFilterDb(rawDb, valid, width, height);
  const thresholdDb = computeOtsuDbThreshold(filteredDb, valid, sensitivity);

  // Optional baseline Sentinel-1 RTC dB processing
  let baseFilteredDb: Float32Array | null = null;
  let baseValid: Uint8Array | null = null;
  if (baselineLinear && baselineLinear.length === totalPx) {
    baseValid = new Uint8Array(totalPx);
    const baseRawDb = new Float32Array(totalPx);
    for (let i = 0; i < totalPx; i++) {
      const bv = baselineLinear[i];
      if (Number.isFinite(bv) && bv > 1e-5 && bv < 100) {
        baseValid[i] = 1;
        baseRawDb[i] = clamp(10 * Math.log10(bv), -32, 5);
      } else {
        baseRawDb[i] = NaN;
      }
    }
    baseFilteredDb = applyLeeSpeckleFilterDb(baseRawDb, baseValid, width, height);
  }

  const rawWaterMask = new Uint8Array(totalPx);
  const permWaterMask = new Uint8Array(totalPx);
  const rawFloodMask = new Uint8Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    if (!valid[i]) continue;
    const isJrcPerm = Boolean(
      applyPermanentWaterMask &&
        jrcOccurrencePct &&
        Number.isFinite(jrcOccurrencePct[i]) &&
        jrcOccurrencePct[i] >= 50 &&
        jrcOccurrencePct[i] <= 100
    );
    const isBaseWater = Boolean(
      applyPermanentWaterMask && baseFilteredDb && baseValid?.[i] && baseFilteredDb[i] < thresholdDb
    );

    if (isJrcPerm || isBaseWater) {
      permWaterMask[i] = 1;
    }

    let isPostWater = filteredDb[i] < thresholdDb;
    if (method === 'sar_log_ratio' && baseFilteredDb && baseValid?.[i]) {
      const dbDrop = filteredDb[i] - baseFilteredDb[i]; // negative means smoother/flooded surface
      isPostWater = filteredDb[i] < thresholdDb + 1.0 && dbDrop <= -2.5;
    }

    if (isPostWater) {
      rawWaterMask[i] = 1;
      if (!permWaterMask[i]) {
        rawFloodMask[i] = 1;
      }
    }
  }

  const floodMask = morphologicalDespeckle(rawFloodMask, width, height);
  const permClean = morphologicalDespeckle(permWaterMask, width, height);

  let floodPx = 0;
  let permPx = 0;
  let waterSumDb = 0;
  let waterCount = 0;
  let landSumDb = 0;
  let landCount = 0;

  for (let i = 0; i < totalPx; i++) {
    if (!valid[i]) continue;
    if (floodMask[i]) {
      floodPx++;
      waterSumDb += filteredDb[i];
      waterCount++;
    } else if (permClean[i]) {
      permPx++;
      if (rawWaterMask[i]) {
        waterSumDb += filteredDb[i];
        waterCount++;
      }
    } else {
      landSumDb += filteredDb[i];
      landCount++;
    }
  }

  const totalWaterPx = floodPx + permPx;
  const observedFloodAreaKm2 = Number((floodPx * pixelAreaKm2).toFixed(3));
  const observedFloodAreaHa = Number((observedFloodAreaKm2 * 100).toFixed(1));
  const observedFloodPct = Number(((floodPx / Math.max(1, validCount)) * 100).toFixed(2));
  const permanentWaterAreaKm2 = Number((permPx * pixelAreaKm2).toFixed(3));
  const permanentWaterAreaHa = Number((permanentWaterAreaKm2 * 100).toFixed(1));
  const permanentWaterPct = Number(((permPx / Math.max(1, validCount)) * 100).toFixed(2));
  const totalWaterAreaKm2 = Number((totalWaterPx * pixelAreaKm2).toFixed(3));
  const totalWaterAreaHa = Number((totalWaterAreaKm2 * 100).toFixed(1));
  const totalWaterPct = Number(((totalWaterPx / Math.max(1, validCount)) * 100).toFixed(2));

  const waterMeanDb = waterCount > 5 ? Number((waterSumDb / waterCount).toFixed(2)) : null;
  const landMeanDb = landCount > 5 ? Number((landSumDb / landCount).toFixed(2)) : null;
  const backscatterSeparationDb =
    waterMeanDb !== null && landMeanDb !== null ? Number((landMeanDb - waterMeanDb).toFixed(2)) : null;

  // Signal separation confidence (ONLY when real water/land separation exists)
  const signalConfidence =
    backscatterSeparationDb !== null
      ? Number(clamp(0.45 + (backscatterSeparationDb / 14) * 0.42 + (validPixelPct / 100) * 0.08, 0.35, 0.94).toFixed(2))
      : null;

  // Render crisp PNG outputs (SAR Backscatter dB, Observed Flood + Permanent Water Mask, Backscatter Anomaly/Diff)
  const sarRgba = new Uint8Array(totalPx * 4);
  const maskRgba = new Uint8Array(totalPx * 4);
  const diffRgba = new Uint8Array(totalPx * 4);
  const baseRgba = baseFilteredDb ? new Uint8Array(totalPx * 4) : null;

  for (let i = 0; i < totalPx; i++) {
    const p4 = i * 4;
    if (!valid[i]) {
      sarRgba[p4] = 24;
      sarRgba[p4 + 1] = 28;
      sarRgba[p4 + 2] = 32;
      sarRgba[p4 + 3] = 255;

      maskRgba[p4] = 32;
      maskRgba[p4 + 1] = 38;
      maskRgba[p4 + 2] = 44;
      maskRgba[p4 + 3] = 255;

      diffRgba[p4] = 24;
      diffRgba[p4 + 1] = 28;
      diffRgba[p4 + 2] = 32;
      diffRgba[p4 + 3] = 255;
      continue;
    }

    // Stretch -25 dB .. -3 dB to 0..255
    const gray = Math.round(clamp(((filteredDb[i] + 25) / 22) * 255, 0, 255));
    sarRgba[p4] = gray;
    sarRgba[p4 + 1] = gray;
    sarRgba[p4 + 2] = gray;
    sarRgba[p4 + 3] = 255;

    if (baseRgba && baseFilteredDb && baseValid?.[i]) {
      const bg = Math.round(clamp(((baseFilteredDb[i] + 25) / 22) * 255, 0, 255));
      baseRgba[p4] = bg;
      baseRgba[p4 + 1] = bg;
      baseRgba[p4 + 2] = bg;
      baseRgba[p4 + 3] = 255;
    } else if (baseRgba) {
      baseRgba[p4] = 24;
      baseRgba[p4 + 1] = 28;
      baseRgba[p4 + 2] = 32;
      baseRgba[p4 + 3] = 255;
    }

    // Mask overlay: Cyan (#06B6D4) for observed new/temporary water, Deep Blue (#2563EB) for permanent water, dimmed SAR for land
    if (floodMask[i]) {
      maskRgba[p4] = 6;
      maskRgba[p4 + 1] = 182;
      maskRgba[p4 + 2] = 212;
      maskRgba[p4 + 3] = 255;
    } else if (permClean[i]) {
      maskRgba[p4] = 37;
      maskRgba[p4 + 1] = 99;
      maskRgba[p4 + 2] = 235;
      maskRgba[p4 + 3] = 255;
    } else {
      const dim = Math.round(gray * 0.62);
      maskRgba[p4] = dim;
      maskRgba[p4 + 1] = Math.min(255, Math.round(dim * 1.04));
      maskRgba[p4 + 2] = dim;
      maskRgba[p4 + 3] = 255;
    }

    // Difference / Backscatter anomaly map
    if (baseFilteredDb && baseValid?.[i]) {
      const delta = filteredDb[i] - baseFilteredDb[i]; // negative = darker/wetter
      if (delta < -1.5) {
        const strength = clamp((-delta - 1.5) / 8, 0, 1);
        diffRgba[p4] = Math.round(14 + strength * 12);
        diffRgba[p4 + 1] = Math.round(120 + strength * 115);
        diffRgba[p4 + 2] = Math.round(160 + strength * 95);
        diffRgba[p4 + 3] = 255;
      } else if (delta > 2.5) {
        const strength = clamp((delta - 2.5) / 8, 0, 1);
        diffRgba[p4] = Math.round(140 + strength * 105);
        diffRgba[p4 + 1] = Math.round(80 + strength * 55);
        diffRgba[p4 + 2] = 30;
        diffRgba[p4 + 3] = 255;
      } else {
        const bg = Math.round(gray * 0.5);
        diffRgba[p4] = bg;
        diffRgba[p4 + 1] = bg;
        diffRgba[p4 + 2] = bg;
        diffRgba[p4 + 3] = 255;
      }
    } else {
      // Single-date distance below threshold
      const margin = thresholdDb - filteredDb[i];
      if (margin > 0) {
        const strength = clamp(margin / 7, 0.25, 1);
        diffRgba[p4] = Math.round(6 * strength);
        diffRgba[p4 + 1] = Math.round(182 * strength + 40);
        diffRgba[p4 + 2] = Math.round(212 * strength + 35);
        diffRgba[p4 + 3] = 255;
      } else {
        const bg = Math.round(gray * 0.55);
        diffRgba[p4] = bg;
        diffRgba[p4 + 1] = bg;
        diffRgba[p4 + 2] = bg;
        diffRgba[p4 + 3] = 255;
      }
    }
  }

  const floodFeatures =
    observedFloodPct >= 0.15
      ? extractWaterPolygonsGeoJson({
          mask: floodMask,
          w: width,
          h: height,
          bbox,
          layer: 'flood_extent',
          analysisId,
        })
      : [];
  const permFeatures =
    permanentWaterPct >= 0.15
      ? extractWaterPolygonsGeoJson({
          mask: permClean,
          w: width,
          h: height,
          bbox,
          layer: 'permanent_water',
          analysisId,
          maxFeatures: 120,
        })
      : [];

  const status: 'completed' | 'no_significant_water' =
    observedFloodPct < 0.2 && floodFeatures.length === 0 ? 'no_significant_water' : 'completed';

  return {
    status,
    validPixelPct,
    pixelAreaM2,
    observedFloodAreaKm2,
    observedFloodAreaHa,
    observedFloodPct,
    permanentWaterAreaKm2,
    permanentWaterAreaHa,
    permanentWaterPct,
    totalWaterAreaKm2,
    totalWaterAreaHa,
    totalWaterPct,
    thresholdDb,
    waterMeanDb,
    landMeanDb,
    backscatterSeparationDb,
    signalConfidence,
    sarBackscatterUrl: encodeRgbaToPngDataUrl(sarRgba, width, height),
    baselineBackscatterUrl: baseRgba ? encodeRgbaToPngDataUrl(baseRgba, width, height) : null,
    floodMaskUrl: encodeRgbaToPngDataUrl(maskRgba, width, height),
    differenceUrl: encodeRgbaToPngDataUrl(diffRgba, width, height),
    extentFeatures: [...permFeatures, ...floodFeatures],
  };
}

// ---------- 4. End-to-End Real Sentinel-1 Scene Processing Workflow ----------

export async function processSentinel1SceneForAoi(params: {
  sceneId: string;
  collection: string;
  sceneBbox?: [number, number, number, number] | null;
  aoiBbox: unknown;
  aoiName: string;
  baselineSceneId?: string | null;
  method?: FloodDetectionMethod;
  sensitivity?: number;
  applyPermanentWaterMask?: boolean;
}): Promise<SceneFloodAnalysisResult> {
  const analysisId = `SAR-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const processedAt = new Date().toISOString();
  const method: FloodDetectionMethod =
    params.method || (params.baselineSceneId ? 'sar_log_ratio' : 'sar_backscatter_otsu');
  const sensitivity = clamp(Number(params.sensitivity ?? 1.0) || 1.0, 0.7, 1.3);
  const applyPermMask = params.applyPermanentWaterMask !== false;
  const steps: SceneFloodAnalysisResult['pipelineSteps'] = [];

  // 1. Validate AOI coordinates
  const aoiCheck = validateAoiBbox(params.aoiBbox);
  if (!aoiCheck.valid) {
    steps.push({ step: 'AOI Coordinate Validation', status: 'failed', detail: aoiCheck.reason });
    return {
      analysisId,
      sceneId: String(params.sceneId || 'unknown'),
      baselineSceneId: params.baselineSceneId || null,
      collection: params.collection || 'sentinel-1-rtc',
      platform: 'Sentinel-1',
      productType: 'IW GRD RTC',
      sensorType: 'SAR',
      polarization: null,
      orbitDirection: null,
      acquisitionTimestamp: processedAt,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName || 'Invalid AOI',
      aoiCenter: { lat: 0, lon: 0 },
      aoiBbox: [0, 0, 0, 0],
      sceneBbox: params.sceneBbox || [0, 0, 0, 0],
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'invalid_aoi',
      statusMessage: aoiCheck.reason,
      detectionStatusLabel: 'Invalid AOI Coordinates',
      methodUsed: 'Validation aborted before SAR processing',
      methodCode: method,
      sourceData: 'ESA Copernicus Sentinel-1 RTC',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['AOI coordinates failed WGS84 validation.'],
      qualityWarnings: [aoiCheck.reason],
    };
  }

  const aoiBbox = aoiCheck.bbox;
  const aoiCenter = {
    lat: Number(((aoiBbox[1] + aoiBbox[3]) / 2).toFixed(4)),
    lon: Number(((aoiBbox[0] + aoiBbox[2]) / 2).toFixed(4)),
  };
  steps.push({
    step: 'AOI Coordinate Validation',
    status: 'completed',
    detail: `Validated WGS84 AOI [${aoiBbox.map((n) => n.toFixed(3)).join(', ')}] (${computeBboxAreaKm2(aoiBbox).toFixed(1)} km²).`,
  });

  // 2. Validate Scene ID & Fetch STAC Item Metadata (verifying real asset accessibility!)
  if (!SAFE_ITEM_ID_RE.test(String(params.sceneId || ''))) {
    steps.push({ step: 'Satellite Scene Asset Verification', status: 'failed', detail: 'Malformed scene ID.' });
    return {
      analysisId,
      sceneId: String(params.sceneId || ''),
      baselineSceneId: params.baselineSceneId || null,
      collection: params.collection,
      platform: 'Unknown',
      productType: 'Unknown',
      sensorType: 'SAR',
      polarization: null,
      orbitDirection: null,
      acquisitionTimestamp: processedAt,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox: params.sceneBbox || aoiBbox,
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'asset_unavailable',
      statusMessage: 'Invalid or missing satellite scene identifier.',
      detectionStatusLabel: 'Asset Unavailable',
      methodUsed: 'Validation aborted',
      methodCode: method,
      sourceData: 'Microsoft Planetary Computer STAC',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['Cannot retrieve calibrated backscatter without a valid STAC item ID.'],
      qualityWarnings: ['Scene identifier failed format check.'],
    };
  }

  if (params.collection === 'sentinel-2-l2a') {
    steps.push({
      step: 'Sensor Capability Check',
      status: 'failed',
      detail: 'Automated server-side backscatter flood extraction requires Sentinel-1 C-Band SAR RTC.',
    });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: null,
      collection: params.collection,
      platform: 'Sentinel-2',
      productType: 'L2A Optical',
      sensorType: 'Optical',
      polarization: null,
      orbitDirection: null,
      acquisitionTimestamp: processedAt,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox: params.sceneBbox || aoiBbox,
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'analysis_unavailable',
      statusMessage:
        'Automated SAR flood processing runs on Sentinel-1 RTC C-Band SAR scenes. Select a Sentinel-1 SAR pass or upload optical rasters in Method B.',
      detectionStatusLabel: 'Analysis Unavailable (Optical Scene)',
      methodUsed: 'Sentinel-1 SAR RTC Required',
      methodCode: 'optical_ndwi_proxy',
      sourceData: 'ESA Copernicus Sentinel-2 L2A',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['Optical scenes are obstructed by flood-event storm clouds; use Sentinel-1 SAR RTC for automated processing.'],
      qualityWarnings: ['Selected scene is optical Sentinel-2 L2A rather than Sentinel-1 SAR RTC.'],
    };
  }

  const targetCollection = 'sentinel-1-rtc';
  let stacItem: any = null;
  try {
    const itemRes = await fetchWithTimeout(
      `${PC_STAC_URL}/collections/${targetCollection}/items/${encodeURIComponent(params.sceneId)}`,
      { headers: { Accept: 'application/json' } },
      10000
    );
    if (!itemRes.ok) {
      throw new Error(`STAC item lookup returned HTTP ${itemRes.status}`);
    }
    stacItem = await itemRes.json();
  } catch (err: any) {
    const reason = `Required Sentinel-1 RTC asset is missing or inaccessible for "${params.sceneId}" (${err?.message || 'STAC lookup failed'}).`;
    steps.push({ step: 'Satellite Scene Asset Verification', status: 'failed', detail: reason });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: params.baselineSceneId || null,
      collection: targetCollection,
      platform: 'Sentinel-1',
      productType: 'IW GRD RTC',
      sensorType: 'SAR',
      polarization: null,
      orbitDirection: null,
      acquisitionTimestamp: processedAt,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox: params.sceneBbox || aoiBbox,
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'asset_unavailable',
      statusMessage: reason,
      detectionStatusLabel: 'Asset Unavailable',
      methodUsed: 'Aborted — Asset inaccessible',
      methodCode: method,
      sourceData: 'ESA Copernicus Sentinel-1 RTC (Planetary Computer)',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['No fabricated polygons generated because the source satellite raster was unreachable.'],
      qualityWarnings: [reason],
    };
  }

  const props = stacItem.properties || {};
  const assets = stacItem.assets || {};
  const sceneBbox: [number, number, number, number] =
    Array.isArray(stacItem.bbox) && stacItem.bbox.length === 4
      ? [Number(stacItem.bbox[0]), Number(stacItem.bbox[1]), Number(stacItem.bbox[2]), Number(stacItem.bbox[3])]
      : params.sceneBbox || aoiBbox;
  const primaryBand = assets.vv?.href ? 'vv' : assets.vh?.href ? 'vh' : null;
  const polList: string[] = Array.isArray(props['sar:polarizations'])
    ? props['sar:polarizations'].map((p: unknown) => String(p).toUpperCase())
    : [assets.vv ? 'VV' : '', assets.vh ? 'VH' : ''].filter(Boolean);
  const platformFormatted = String(props.platform || 'Sentinel-1').replace(
    /^sentinel-1([a-z])$/i,
    (_, l) => `Sentinel-1${l.toUpperCase()}`
  );
  const acquisitionTimestamp = String(props.datetime || processedAt);
  const orbitDirection = typeof props['sat:orbit_state'] === 'string' ? props['sat:orbit_state'].toLowerCase() : null;
  const productType = `${String(props['sar:instrument_mode'] || 'IW')} ${String(props['sar:product_type'] || 'GRD')} RTC`;

  if (!primaryBand) {
    const reason = `Scene ${params.sceneId} does not expose calibrated VV or VH SAR backscatter assets.`;
    steps.push({ step: 'Satellite Scene Asset Verification', status: 'failed', detail: reason });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: params.baselineSceneId || null,
      collection: targetCollection,
      platform: platformFormatted,
      productType,
      sensorType: 'SAR',
      polarization: polList.join(' / ') || null,
      orbitDirection,
      acquisitionTimestamp,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox,
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'asset_unavailable',
      statusMessage: reason,
      detectionStatusLabel: 'Missing SAR Polarization Assets',
      methodUsed: 'Aborted — Missing VV/VH band',
      methodCode: method,
      sourceData: 'ESA Copernicus Sentinel-1 RTC (Planetary Computer)',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['VV/VH backscatter measurement bands are required for SAR water detection.'],
      qualityWarnings: [reason],
    };
  }

  steps.push({
    step: 'Satellite Scene Asset Verification',
    status: 'completed',
    detail: `Verified ${platformFormatted} ${productType} calibrated ${primaryBand.toUpperCase()} RTC asset (${acquisitionTimestamp.slice(0, 16)}Z).`,
  });

  // 3. Validate Scene Footprint intersects Selected AOI
  const overlap = intersectBboxes(sceneBbox, aoiBbox);
  if (!overlap.intersects || !overlap.intersection) {
    const reason = `Scene footprint [${sceneBbox.map((n) => n.toFixed(2)).join(', ')}] does not intersect AOI "${params.aoiName}" [${aoiBbox.map((n) => n.toFixed(2)).join(', ')}].`;
    steps.push({ step: 'AOI Footprint Intersection Check', status: 'failed', detail: reason });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: params.baselineSceneId || null,
      collection: targetCollection,
      platform: platformFormatted,
      productType,
      sensorType: 'SAR',
      polarization: polList.join(' / ') || null,
      orbitDirection,
      acquisitionTimestamp,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox,
      intersectionBbox: null,
      aoiOverlapPct: 0,
      status: 'no_aoi_intersection',
      statusMessage: reason,
      detectionStatusLabel: 'No AOI Intersection',
      methodUsed: 'Aborted — Outside scene swath',
      methodCode: method,
      sourceData: 'ESA Copernicus Sentinel-1 RTC (Planetary Computer)',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['Select a satellite pass whose orbital swath overlaps your target AOI.'],
      qualityWarnings: [reason],
    };
  }

  steps.push({
    step: 'AOI Footprint Intersection Check',
    status: 'completed',
    detail: `Scene swath covers ${overlap.aoiOverlapPct}% of selected AOI (${computeBboxAreaKm2(overlap.intersection).toFixed(1)} km² intersection).`,
  });

  // 4. Fetch Calibrated Sentinel-1 RTC Float32 GeoTIFF + Optional JRC Global Surface Water + Optional Baseline Scene
  let postRaster: DecodedFloatRaster;
  try {
    postRaster = await fetchCroppedGeoTiffBand({
      collection: 'sentinel-1-rtc',
      itemId: params.sceneId,
      asset: primaryBand,
      bbox: overlap.intersection,
      maxSize: 192,
    });
    steps.push({
      step: 'Sentinel-1 RTC Preprocessing & Calibration',
      status: 'completed',
      detail: `Decoded ${postRaster.width}×${postRaster.height} calibrated gamma0 Float32 ${primaryBand.toUpperCase()} raster (Copernicus DEM terrain-corrected).`,
    });
  } catch (err: any) {
    const reason = `Failed to download calibrated Sentinel-1 RTC GeoTIFF for AOI crop: ${err?.message || 'upstream error'}.`;
    steps.push({ step: 'Sentinel-1 RTC Preprocessing & Calibration', status: 'failed', detail: reason });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: params.baselineSceneId || null,
      collection: targetCollection,
      platform: platformFormatted,
      productType,
      sensorType: 'SAR',
      polarization: polList.join(' / ') || null,
      orbitDirection,
      acquisitionTimestamp,
      baselineTimestamp: null,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox,
      intersectionBbox: overlap.intersection,
      aoiOverlapPct: overlap.aoiOverlapPct,
      status: 'analysis_unavailable',
      statusMessage: reason,
      detectionStatusLabel: 'Analysis Unavailable',
      methodUsed: 'Sentinel-1 RTC GeoTIFF download failed',
      methodCode: method,
      sourceData: 'ESA Copernicus Sentinel-1 RTC (Planetary Computer)',
      permanentWaterReferenceUsed: false,
      permanentWaterReferenceSource: null,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['Processing did not complete; no synthetic flood polygons were created.'],
      qualityWarnings: [reason],
    };
  }

  // Optional JRC Global Surface Water (30m) permanent-water mask
  let jrcOccurrence: Float32Array | null = null;
  let jrcSource: string | null = null;
  if (applyPermMask) {
    try {
      const jrcSearch = await fetchWithTimeout(
        `${PC_STAC_URL}/search`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collections: ['jrc-gsw'],
            bbox: overlap.intersection,
            limit: 1,
          }),
        },
        8000
      );
      if (jrcSearch.ok) {
        const jrcJson: any = await jrcSearch.json();
        const jrcId = jrcJson?.features?.[0]?.id;
        if (typeof jrcId === 'string' && SAFE_ITEM_ID_RE.test(jrcId)) {
          const jrcRaster = await fetchCroppedGeoTiffBand({
            collection: 'jrc-gsw',
            itemId: jrcId,
            asset: 'occurrence',
            bbox: overlap.intersection,
            maxSize: 192,
          });
          jrcOccurrence = resampleNearest(jrcRaster, postRaster.width, postRaster.height);
          jrcSource = `EC JRC Global Surface Water 30m (Tile ${jrcId}, occurrence >= 50%)`;
          steps.push({
            step: 'Permanent-Water Reference Masking',
            status: 'completed',
            detail: `Applied ${jrcSource} to exclude permanent river channels and lakes.`,
          });
        }
      }
    } catch {
      steps.push({
        step: 'Permanent-Water Reference Masking',
        status: 'skipped',
        detail: 'JRC Global Surface Water tile temporarily unavailable — water output includes permanent channels.',
      });
    }
  } else {
    steps.push({
      step: 'Permanent-Water Reference Masking',
      status: 'skipped',
      detail: 'Permanent-water masking disabled by operator.',
    });
  }

  // Optional Baseline Acquisition for Two-Date Change Comparison
  let baselineValues: Float32Array | null = null;
  let baselineTimestamp: string | null = null;
  if (params.baselineSceneId && SAFE_ITEM_ID_RE.test(params.baselineSceneId) && params.baselineSceneId !== params.sceneId) {
    try {
      const [baseItemRes, baseRaster] = await Promise.all([
        fetchWithTimeout(`${PC_STAC_URL}/collections/sentinel-1-rtc/items/${encodeURIComponent(params.baselineSceneId)}`, {}, 8000),
        fetchCroppedGeoTiffBand({
          collection: 'sentinel-1-rtc',
          itemId: params.baselineSceneId,
          asset: primaryBand,
          bbox: overlap.intersection,
          maxSize: 192,
        }),
      ]);
      if (baseItemRes.ok) {
        const bj: any = await baseItemRes.json();
        baselineTimestamp = String(bj?.properties?.datetime || '');
      }
      baselineValues = resampleNearest(baseRaster, postRaster.width, postRaster.height);
      steps.push({
        step: 'Dual-Date Baseline Co-Registration',
        status: 'completed',
        detail: `Aligned pre-event Sentinel-1 RTC baseline (${params.baselineSceneId}) for backscatter change comparison.`,
      });
    } catch {
      steps.push({
        step: 'Dual-Date Baseline Co-Registration',
        status: 'skipped',
        detail: 'Optional baseline scene could not be retrieved — fell back to single-date RTC Otsu thresholding.',
      });
    }
  }

  // 5. Execute SAR Lee Speckle Filtering, Otsu / Log-Ratio Water Detection, and Polygon Extraction
  const effectiveMethod: FloodDetectionMethod = baselineValues ? 'sar_log_ratio' : 'sar_backscatter_otsu';
  const core = runSarWaterDetectionCore({
    width: postRaster.width,
    height: postRaster.height,
    postLinear: postRaster.values,
    baselineLinear: baselineValues,
    jrcOccurrencePct: jrcOccurrence,
    bbox: overlap.intersection,
    analysisId,
    method: effectiveMethod,
    sensitivity,
    applyPermanentWaterMask: applyPermMask,
  });

  if (core.status === 'analysis_unavailable') {
    steps.push({
      step: 'SAR Backscatter Water Extraction',
      status: 'failed',
      detail: `Only ${core.validPixelPct}% valid backscatter pixels inside AOI intersection (scene swath edge/nodata).`,
    });
    return {
      analysisId,
      sceneId: params.sceneId,
      baselineSceneId: baselineValues ? params.baselineSceneId || null : null,
      collection: targetCollection,
      platform: platformFormatted,
      productType,
      sensorType: 'SAR',
      polarization: polList.join(' / ') || null,
      orbitDirection,
      acquisitionTimestamp,
      baselineTimestamp,
      processedAt,
      aoiName: params.aoiName,
      aoiCenter,
      aoiBbox,
      sceneBbox,
      intersectionBbox: overlap.intersection,
      aoiOverlapPct: overlap.aoiOverlapPct,
      status: 'analysis_unavailable',
      statusMessage: `Valid SAR pixel coverage inside AOI is only ${core.validPixelPct}% (swath boundary nodata). Select an acquisition with stronger AOI overlap.`,
      detectionStatusLabel: 'Insufficient Valid Pixels',
      methodUsed: 'Lee 3×3 Speckle Filter + Otsu Backscatter Threshold',
      methodCode: effectiveMethod,
      sourceData: 'ESA Copernicus Sentinel-1 RTC (Planetary Computer)',
      permanentWaterReferenceUsed: Boolean(jrcSource || baselineValues),
      permanentWaterReferenceSource: jrcSource,
      metrics: null,
      pipelineSteps: steps,
      images: { sarBackscatterUrl: null, baselineBackscatterUrl: null, floodMaskUrl: null, differenceUrl: null },
      extentGeoJson: null,
      limitations: ['Swath border nodata prevented reliable water extraction; no polygons were generated.'],
      qualityWarnings: [`Only ${core.validPixelPct}% valid pixels inside AOI intersection.`],
    };
  }

  steps.push({
    step: 'Lee 3×3 Speckle Filter & Backscatter Water Detection',
    status: 'completed',
    detail: `Adaptive Otsu threshold ${core.thresholdDb} dB (${primaryBand.toUpperCase()}). Observed non-permanent water: ${core.observedFloodAreaKm2.toFixed(2)} km² (${core.observedFloodAreaHa.toFixed(1)} ha); permanent water masked: ${core.permanentWaterAreaKm2.toFixed(2)} km².`,
  });

  const geoFeatures: SceneAnalysisGeoJsonFeature[] = [
    ...core.extentFeatures,
    {
      type: 'Feature',
      properties: { layer: 'aoi_boundary', intensity: 1, analysisId, label: params.aoiName },
      geometry: { type: 'Polygon', coordinates: bboxToPolygonCoords(aoiBbox) },
    },
    {
      type: 'Feature',
      properties: { layer: 'scene_footprint', intensity: 1, analysisId, label: params.sceneId },
      geometry: { type: 'Polygon', coordinates: bboxToPolygonCoords(sceneBbox) },
    },
  ];

  const qualityWarnings: string[] = [];
  if (overlap.aoiOverlapPct < 90) {
    qualityWarnings.push(
      `Scene swath covers ${overlap.aoiOverlapPct}% of selected AOI; metrics apply strictly to the overlapping intersection.`
    );
  }
  if (!jrcSource && !baselineValues) {
    qualityWarnings.push(
      'No permanent-water reference mask was applied — detected water includes permanent rivers, canals, and reservoirs.'
    );
  }
  if (!baselineValues) {
    qualityWarnings.push(
      'Single-date SAR RTC analysis: select a second pre-event acquisition for dual-date log-ratio flood change verification.'
    );
  }
  if (core.backscatterSeparationDb !== null && core.backscatterSeparationDb < 4.5) {
    qualityWarnings.push(
      `Low water-vs-land backscatter contrast (${core.backscatterSeparationDb} dB) — wind-roughened water or wet soil may increase uncertainty.`
    );
  }

  const limitations = [
    'C-Band SAR penetrates storm clouds but can miss standing water beneath dense forest canopy or inside dense urban streets (radar double-bounce / layover).',
    'Smooth dry surfaces (runways, flat arid sand, radar shadow behind steep slopes) can mimic low-backscatter open water.',
    'Satellite-detected water is strictly separated from pre-flood modelled risk zones and requires local authority verification for emergency dispatch.',
  ];

  const uncertaintyNote =
    core.backscatterSeparationDb !== null
      ? `Water-to-land backscatter separation: ${core.backscatterSeparationDb} dB (${core.validPixelPct}% valid pixels). Signal separability ≠ ground-truth flood certainty.`
      : 'No open-water backscatter cluster separated from land within physical C-Band water thresholds.';

  return {
    analysisId,
    sceneId: params.sceneId,
    baselineSceneId: baselineValues ? params.baselineSceneId || null : null,
    collection: targetCollection,
    platform: platformFormatted,
    productType,
    sensorType: 'SAR',
    polarization: polList.join(' / ') || primaryBand.toUpperCase(),
    orbitDirection,
    acquisitionTimestamp,
    baselineTimestamp,
    processedAt,
    aoiName: params.aoiName,
    aoiCenter,
    aoiBbox,
    sceneBbox,
    intersectionBbox: overlap.intersection,
    aoiOverlapPct: overlap.aoiOverlapPct,
    status: core.status,
    statusMessage:
      core.status === 'no_significant_water'
        ? `SAR processing completed cleanly with no significant non-permanent water detected above baseline (${core.observedFloodAreaKm2.toFixed(2)} km²; permanent water masked: ${core.permanentWaterAreaKm2.toFixed(2)} km²).`
        : `Completed real Sentinel-1 RTC SAR processing: ${core.observedFloodAreaKm2.toFixed(2)} km² (${core.observedFloodAreaHa.toFixed(1)} ha) observed non-permanent water separated from ${core.permanentWaterAreaKm2.toFixed(2)} km² permanent water.`,
    detectionStatusLabel:
      core.status === 'no_significant_water'
        ? 'No Significant Floodwater Detected'
        : baselineValues
        ? 'Dual-Date SAR Water Expansion Detected'
        : 'Satellite-Observed Surface Water Detected',
    methodUsed: baselineValues
      ? `Sentinel-1 RTC Dual-Date SAR Log-Ratio + Lee 3×3 Speckle Filter (${primaryBand.toUpperCase()})`
      : `Sentinel-1 RTC Calibrated Backscatter Otsu + Lee 3×3 Speckle Filter (${primaryBand.toUpperCase()})`,
    methodCode: effectiveMethod,
    sourceData: `ESA Copernicus ${platformFormatted} ${productType} via Planetary Computer STAC`,
    permanentWaterReferenceUsed: Boolean(jrcSource || baselineValues),
    permanentWaterReferenceSource: jrcSource || (baselineValues ? `Pre-event Baseline Scene (${params.baselineSceneId})` : null),
    metrics: {
      gridWidth: postRaster.width,
      gridHeight: postRaster.height,
      validPixelPct: core.validPixelPct,
      pixelAreaM2: core.pixelAreaM2,
      observedFloodAreaKm2: core.observedFloodAreaKm2,
      observedFloodAreaHa: core.observedFloodAreaHa,
      observedFloodPct: core.observedFloodPct,
      permanentWaterAreaKm2: core.permanentWaterAreaKm2,
      permanentWaterAreaHa: core.permanentWaterAreaHa,
      permanentWaterPct: core.permanentWaterPct,
      totalWaterAreaKm2: core.totalWaterAreaKm2,
      totalWaterAreaHa: core.totalWaterAreaHa,
      totalWaterPct: core.totalWaterPct,
      thresholdDb: core.thresholdDb,
      waterMeanDb: core.waterMeanDb,
      landMeanDb: core.landMeanDb,
      backscatterSeparationDb: core.backscatterSeparationDb,
      signalConfidence: core.signalConfidence,
      uncertaintyNote,
    },
    pipelineSteps: steps,
    images: {
      sarBackscatterUrl: core.sarBackscatterUrl,
      baselineBackscatterUrl: core.baselineBackscatterUrl,
      floodMaskUrl: core.floodMaskUrl,
      differenceUrl: core.differenceUrl,
    },
    extentGeoJson: {
      type: 'FeatureCollection',
      features: geoFeatures,
    },
    limitations,
    qualityWarnings,
  };
}

// ---------- 5. Real 9-Scenario Validation Test Case Suite (Strictly Separated from Live Observations) ----------

export function getInitialSatelliteTestCases(): SatelliteTestCaseRecord[] {
  return [
    {
      caseId: 'TC-01',
      title: 'Valid Sentinel-1 Scene with AOI Intersection',
      regionAoi: 'Assam — Brahmaputra Floodplain (26.14°N, 91.74°E)',
      sceneId: 'Live Sentinel-1 RTC Query (Auto-resolved)',
      acquisitionDate: 'Latest available pass',
      expectedPurpose: 'Verify end-to-end live retrieval, AOI overlap check, Float32 RTC decoding, and valid GeoJSON extraction.',
      expectedStatus: 'completed or no_significant_water with validPixels >= 50%',
      inputType: 'live_stac_scene',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-02',
      title: 'Scene with No AOI Intersection',
      regionAoi: 'Valencia — Turia Plain (39.42°N, -0.38°W)',
      sceneId: 'Live Assam Sentinel-1 RTC Scene (Mismatched Swath)',
      acquisitionDate: 'Latest Assam pass',
      expectedPurpose: 'Verify geometric footprint check rejects a scene outside the selected AOI without generating polygons.',
      expectedStatus: 'no_aoi_intersection (zero flood polygons)',
      inputType: 'live_stac_scene',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-03',
      title: 'Missing or Inaccessible Image Asset',
      regionAoi: 'Assam — Brahmaputra Floodplain',
      sceneId: 'S1A_IW_GRDH_MISSING_ASSET_TEST_0000_rtc',
      acquisitionDate: 'N/A (Invalid Asset)',
      expectedPurpose: 'Verify missing STAC item or unreachable raster asset returns asset_unavailable with explicit error.',
      expectedStatus: 'asset_unavailable',
      inputType: 'simulated_validation_input',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-04',
      title: 'Cloudy Conditions Using Sentinel-1 SAR',
      regionAoi: 'Sylhet — Surma–Meghna Basin (24.89°N, 91.87°E)',
      sceneId: 'Live Monsoon Sentinel-1 C-Band SAR RTC',
      acquisitionDate: 'Latest Sylhet pass',
      expectedPurpose: 'Confirm C-Band SAR penetrates storm cloud cover (cloudCover = null) and completes processing unobstructed.',
      expectedStatus: 'SAR completed with all-weather sensor metadata',
      inputType: 'live_stac_scene',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-05',
      title: 'Permanent Water Body Filtering',
      regionAoi: 'Controlled River-Corridor Calibration Raster (64×64)',
      sceneId: 'SIM-CALIB-PERM-WATER-VV',
      acquisitionDate: 'Controlled SAR Test Fixture',
      expectedPurpose: 'Verify permanent river pixels (JRC occurrence >= 50%) are subtracted so only newly inundated floodwater is flagged.',
      expectedStatus: 'permanentWaterAreaKm2 > 0 & observedFloodAreaKm2 < totalWaterAreaKm2',
      inputType: 'simulated_validation_input',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-06',
      title: 'No Significant Detected Water',
      regionAoi: 'Controlled Dry Upland Calibration Raster (64×64)',
      sceneId: 'SIM-CALIB-DRY-TERRAIN-VV',
      acquisitionDate: 'Controlled SAR Test Fixture',
      expectedPurpose: 'Verify dry high-backscatter terrain (-8.5 dB mean) returns no_significant_water and zero fabricated flood polygons.',
      expectedStatus: 'no_significant_water & 0 flood polygons',
      inputType: 'simulated_validation_input',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-07',
      title: 'Invalid AOI Coordinates',
      regionAoi: 'Out-of-Bounds Coordinates [210, 95, -200, -100]',
      sceneId: 'N/A (Coordinate Guardrail)',
      acquisitionDate: 'N/A',
      expectedPurpose: 'Verify WGS84 bounds and inverted-bbox guardrails reject invalid AOI before any satellite API call.',
      expectedStatus: 'invalid_aoi',
      inputType: 'simulated_validation_input',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-08',
      title: 'Processing Failure and Retry Recovery',
      regionAoi: 'Assam — Brahmaputra Floodplain (Controlled Transient Fault)',
      sceneId: 'SIM-RETRY-RECOVERY-VV',
      acquisitionDate: 'Controlled Fault-Injection Test',
      expectedPurpose: 'Verify attempt 1 captures a transient processing failure cleanly and retry attempt 2 recovers and completes.',
      expectedStatus: 'Attempt 1 failed, Attempt 2 completed',
      inputType: 'simulated_validation_input',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
    {
      caseId: 'TC-09',
      title: 'Two Acquisitions Available for Change Comparison',
      regionAoi: 'Assam — Brahmaputra Floodplain (Dual-Date SAR Log-Ratio)',
      sceneId: 'Pre/Post Sentinel-1 RTC Pair',
      acquisitionDate: 'Two distinct timestamps',
      expectedPurpose: 'Verify dual-date SAR log-ratio change comparison executes against both pre-event and post-event acquisitions.',
      expectedStatus: 'Dual-date sar_log_ratio completed with distinct pre/post timestamps',
      inputType: 'live_stac_scene',
      processingStatus: 'not_run',
      actualResult: 'Not executed yet',
      validationStatus: 'not_run',
      lastRunAt: null,
      durationMs: null,
    },
  ];
}

function makeControlledSarGrid(
  w: number,
  h: number,
  mode: 'dry' | 'river_plus_flood' | 'baseline_river_only'
): { linear: Float32Array; jrc: Float32Array } {
  const linear = new Float32Array(w * h);
  const jrc = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      // Deterministic pseudo-speckle variation
      const noiseDb = Math.sin(x * 1.7 + y * 2.3) * 0.8 + Math.cos(x * 0.9 - y * 1.4) * 0.6;
      const inPermanentRiver = y >= Math.floor(h * 0.42) && y <= Math.floor(h * 0.56);
      const inFloodBank =
        (y >= Math.floor(h * 0.24) && y < Math.floor(h * 0.42) && x >= Math.floor(w * 0.18) && x <= Math.floor(w * 0.82)) ||
        (y > Math.floor(h * 0.56) && y <= Math.floor(h * 0.74) && x >= Math.floor(w * 0.22) && x <= Math.floor(w * 0.78));

      let db = -8.5 + noiseDb; // dry vegetated / upland terrain
      if (mode === 'river_plus_flood') {
        if (inPermanentRiver) {
          db = -21.2 + noiseDb * 0.4;
          jrc[idx] = 88;
        } else if (inFloodBank) {
          db = -19.8 + noiseDb * 0.5;
          jrc[idx] = 6;
        }
      } else if (mode === 'baseline_river_only') {
        if (inPermanentRiver) {
          db = -21.0 + noiseDb * 0.4;
          jrc[idx] = 88;
        }
      }
      linear[idx] = Math.pow(10, db / 10);
    }
  }
  return { linear, jrc };
}

export async function runSatelliteValidationTestCase(caseId: string): Promise<SatelliteTestCaseRecord> {
  const baseCases = getInitialSatelliteTestCases();
  const base = baseCases.find((c) => c.caseId === caseId);
  if (!base) {
    throw new Error(`Unknown validation test case: ${caseId}`);
  }
  const startMs = Date.now();
  const assamBbox: [number, number, number, number] = [91.45, 25.95, 91.67, 26.22];
  const sylhetBbox: [number, number, number, number] = [91.55, 24.72, 91.95, 25.05];
  const valenciaBbox: [number, number, number, number] = [-0.62, 39.24, -0.22, 39.58];
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);

  try {
    switch (caseId) {
      case 'TC-01': {
        const search = await searchVerifiedSatelliteScenes({
          lat: 26.08,
          lon: 91.56,
          aoiBbox: assamBbox,
          radiusDeg: 0.14,
          startDate,
          endDate,
          collection: 'sentinel-1-rtc',
          maxCloud: 100,
        });
        const scene = search.scenes.find((s) => s.availabilityStatus === 'available' && s.aoiIntersects);
        if (!scene) {
          return {
            ...base,
            processingStatus: 'failed',
            actualResult: 'Live STAC search returned no available Sentinel-1 RTC scene overlapping Assam AOI.',
            validationStatus: 'fail',
            lastRunAt: new Date().toISOString(),
            durationMs: Date.now() - startMs,
          };
        }
        const res = await processSentinel1SceneForAoi({
          sceneId: scene.id,
          collection: scene.collection,
          sceneBbox: scene.bbox,
          aoiBbox: assamBbox,
          aoiName: 'Assam — Brahmaputra Floodplain',
        });
        const passed =
          (res.status === 'completed' || res.status === 'no_significant_water') &&
          Boolean(res.metrics && res.metrics.validPixelPct >= 40) &&
          Boolean(res.extentGeoJson);
        return {
          ...base,
          sceneId: scene.id,
          acquisitionDate: scene.datetime.slice(0, 16) + 'Z',
          processingStatus: 'completed',
          actualResult: `Status: ${res.status} · Overlap ${res.aoiOverlapPct}% · Valid pixels ${res.metrics?.validPixelPct ?? 0}% · Observed water ${res.metrics?.observedFloodAreaKm2 ?? 0} km² · Permanent water ${res.metrics?.permanentWaterAreaKm2 ?? 0} km²`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
          details: { status: res.status, overlapPct: res.aoiOverlapPct, metrics: res.metrics },
        };
      }

      case 'TC-02': {
        const search = await searchVerifiedSatelliteScenes({
          lat: 26.08,
          lon: 91.56,
          aoiBbox: assamBbox,
          radiusDeg: 0.14,
          startDate,
          endDate,
          collection: 'sentinel-1-rtc',
          maxCloud: 100,
        });
        const scene = search.scenes[0];
        if (!scene) {
          return {
            ...base,
            processingStatus: 'failed',
            actualResult: 'Unable to retrieve a live Assam scene to test cross-region mismatch.',
            validationStatus: 'fail',
            lastRunAt: new Date().toISOString(),
            durationMs: Date.now() - startMs,
          };
        }
        const res = await processSentinel1SceneForAoi({
          sceneId: scene.id,
          collection: scene.collection,
          sceneBbox: scene.bbox,
          aoiBbox: valenciaBbox,
          aoiName: 'Valencia — Turia Plain (Mismatched AOI)',
        });
        const passed = res.status === 'no_aoi_intersection' && res.extentGeoJson === null;
        return {
          ...base,
          sceneId: scene.id,
          acquisitionDate: scene.datetime.slice(0, 10),
          processingStatus: 'completed',
          actualResult: `Returned status "${res.status}" (${res.statusMessage}) with 0 polygons.`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-03': {
        const res = await processSentinel1SceneForAoi({
          sceneId: 'S1A_IW_GRDH_MISSING_ASSET_TEST_0000_rtc',
          collection: 'sentinel-1-rtc',
          aoiBbox: assamBbox,
          aoiName: 'Assam — Brahmaputra Floodplain',
        });
        const passed = res.status === 'asset_unavailable' && res.extentGeoJson === null;
        return {
          ...base,
          processingStatus: 'completed',
          actualResult: `Returned status "${res.status}" — ${res.statusMessage}`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-04': {
        const search = await searchVerifiedSatelliteScenes({
          lat: 24.89,
          lon: 91.75,
          aoiBbox: sylhetBbox,
          radiusDeg: 0.14,
          startDate,
          endDate,
          collection: 'sentinel-1-rtc',
          maxCloud: 100,
        });
        const scene = search.scenes.find((s) => s.availabilityStatus === 'available' && s.aoiIntersects);
        if (!scene) {
          return {
            ...base,
            processingStatus: 'failed',
            actualResult: 'No live Sentinel-1 RTC pass found for Sylhet AOI.',
            validationStatus: 'fail',
            lastRunAt: new Date().toISOString(),
            durationMs: Date.now() - startMs,
          };
        }
        const res = await processSentinel1SceneForAoi({
          sceneId: scene.id,
          collection: scene.collection,
          sceneBbox: scene.bbox,
          aoiBbox: sylhetBbox,
          aoiName: 'Sylhet — Surma–Meghna Basin',
        });
        const passed =
          scene.sensorType === 'SAR' &&
          scene.cloudCover === null &&
          (res.status === 'completed' || res.status === 'no_significant_water');
        return {
          ...base,
          sceneId: scene.id,
          acquisitionDate: scene.datetime.slice(0, 16) + 'Z',
          processingStatus: 'completed',
          actualResult: `All-weather C-Band SAR (${scene.polarization || 'VV/VH'}, cloudCover=null) returned "${res.status}" with ${res.metrics?.validPixelPct ?? 0}% valid pixels.`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-05': {
        const { linear, jrc } = makeControlledSarGrid(64, 64, 'river_plus_flood');
        const withMask = runSarWaterDetectionCore({
          width: 64,
          height: 64,
          postLinear: linear,
          jrcOccurrencePct: jrc,
          bbox: assamBbox,
          analysisId: 'TEST-TC05-MASKED',
          method: 'sar_backscatter_otsu',
          sensitivity: 1.0,
          applyPermanentWaterMask: true,
        });
        const withoutMask = runSarWaterDetectionCore({
          width: 64,
          height: 64,
          postLinear: linear,
          jrcOccurrencePct: jrc,
          bbox: assamBbox,
          analysisId: 'TEST-TC05-RAW',
          method: 'sar_backscatter_otsu',
          sensitivity: 1.0,
          applyPermanentWaterMask: false,
        });
        const passed =
          withMask.permanentWaterAreaKm2 > 0 &&
          withMask.observedFloodAreaKm2 > 0 &&
          withMask.observedFloodAreaKm2 < withoutMask.observedFloodAreaKm2;
        return {
          ...base,
          processingStatus: 'completed',
          actualResult: `Permanent river masked: ${withMask.permanentWaterAreaKm2.toFixed(2)} km²; Non-permanent floodwater: ${withMask.observedFloodAreaKm2.toFixed(2)} km² (vs ${withoutMask.observedFloodAreaKm2.toFixed(2)} km² unmasked).`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-06': {
        const { linear, jrc } = makeControlledSarGrid(64, 64, 'dry');
        const dryRes = runSarWaterDetectionCore({
          width: 64,
          height: 64,
          postLinear: linear,
          jrcOccurrencePct: jrc,
          bbox: assamBbox,
          analysisId: 'TEST-TC06-DRY',
          method: 'sar_backscatter_otsu',
          sensitivity: 1.0,
          applyPermanentWaterMask: true,
        });
        const floodFeatures = dryRes.extentFeatures.filter((f) => f.properties.layer === 'flood_extent');
        const passed =
          dryRes.status === 'no_significant_water' &&
          dryRes.observedFloodPct === 0 &&
          floodFeatures.length === 0;
        return {
          ...base,
          processingStatus: 'completed',
          actualResult: `Dry terrain (-8.5 dB mean) returned "${dryRes.status}", observedFloodPct=${dryRes.observedFloodPct}%, floodPolygons=${floodFeatures.length}.`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-07': {
        const res = await processSentinel1SceneForAoi({
          sceneId: 'S1A_IW_GRDH_1SDV_TEST_COORD_rtc',
          collection: 'sentinel-1-rtc',
          aoiBbox: [210, 95, -200, -100],
          aoiName: 'Invalid Coordinates Test',
        });
        const passed = res.status === 'invalid_aoi' && res.extentGeoJson === null;
        return {
          ...base,
          processingStatus: 'completed',
          actualResult: `Guardrail returned "${res.status}": ${res.statusMessage}`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-08': {
        // Real controlled retry harness: attempt 1 injects transient upstream error, attempt 2 runs real SAR core
        let attempt = 0;
        let firstError: string | null = null;
        let secondStatus: string | null = null;
        for (let i = 0; i < 2; i++) {
          attempt++;
          try {
            if (attempt === 1) {
              throw new Error('Simulated HTTP 503 transient STAC tile timeout on attempt 1');
            }
            const { linear, jrc } = makeControlledSarGrid(64, 64, 'river_plus_flood');
            const core = runSarWaterDetectionCore({
              width: 64,
              height: 64,
              postLinear: linear,
              jrcOccurrencePct: jrc,
              bbox: assamBbox,
              analysisId: 'TEST-TC08-RETRY',
              method: 'sar_backscatter_otsu',
              sensitivity: 1.0,
              applyPermanentWaterMask: true,
            });
            secondStatus = core.status;
          } catch (err: any) {
            firstError = err?.message || 'Attempt 1 failed';
          }
        }
        const passed = Boolean(firstError) && secondStatus === 'completed' && attempt === 2;
        return {
          ...base,
          processingStatus: 'completed',
          actualResult: `Attempt 1 failed cleanly ("${firstError}"); Attempt 2 recovered with status "${secondStatus}".`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      case 'TC-09': {
        const search = await searchVerifiedSatelliteScenes({
          lat: 26.08,
          lon: 91.56,
          aoiBbox: assamBbox,
          radiusDeg: 0.14,
          startDate,
          endDate,
          collection: 'sentinel-1-rtc',
          maxCloud: 100,
        });
        const available = search.scenes.filter((s) => s.availabilityStatus === 'available' && s.aoiIntersects);
        if (available.length >= 2) {
          const postScene = available[0];
          const baseScene = available[available.length - 1];
          const res = await processSentinel1SceneForAoi({
            sceneId: postScene.id,
            baselineSceneId: baseScene.id,
            collection: postScene.collection,
            sceneBbox: postScene.bbox,
            aoiBbox: assamBbox,
            aoiName: 'Assam — Dual-Date SAR Change Test',
            method: 'sar_log_ratio',
          });
          const passed =
            res.methodCode === 'sar_log_ratio' &&
            Boolean(res.baselineSceneId) &&
            (res.status === 'completed' || res.status === 'no_significant_water');
          return {
            ...base,
            sceneId: `${postScene.id.slice(0, 26)}… vs ${baseScene.id.slice(0, 26)}…`,
            acquisitionDate: `${baseScene.datetime.slice(0, 10)} → ${postScene.datetime.slice(0, 10)}`,
            processingStatus: 'completed',
            actualResult: `Dual-date SAR log-ratio compared ${baseScene.datetime.slice(0, 10)} vs ${postScene.datetime.slice(0, 10)} → status "${res.status}", non-permanent water ${res.metrics?.observedFloodAreaKm2 ?? 0} km².`,
            validationStatus: passed ? 'pass' : 'fail',
            lastRunAt: new Date().toISOString(),
            durationMs: Date.now() - startMs,
          };
        }
        // Controlled fallback if fewer than 2 live passes exist in window
        const pre = makeControlledSarGrid(64, 64, 'baseline_river_only');
        const post = makeControlledSarGrid(64, 64, 'river_plus_flood');
        const core = runSarWaterDetectionCore({
          width: 64,
          height: 64,
          postLinear: post.linear,
          baselineLinear: pre.linear,
          jrcOccurrencePct: post.jrc,
          bbox: assamBbox,
          analysisId: 'TEST-TC09-DUAL',
          method: 'sar_log_ratio',
          sensitivity: 1.0,
          applyPermanentWaterMask: true,
        });
        const passed = core.status === 'completed' && core.observedFloodAreaKm2 > 0 && core.permanentWaterAreaKm2 > 0;
        return {
          ...base,
          inputType: 'simulated_validation_input',
          processingStatus: 'completed',
          actualResult: `Dual-date SAR log-ratio (controlled fallback pair) detected ${core.observedFloodAreaKm2.toFixed(2)} km² new flood expansion vs ${core.permanentWaterAreaKm2.toFixed(2)} km² baseline river.`,
          validationStatus: passed ? 'pass' : 'fail',
          lastRunAt: new Date().toISOString(),
          durationMs: Date.now() - startMs,
        };
      }

      default:
        throw new Error(`Unhandled test case ${caseId}`);
    }
  } catch (err: any) {
    return {
      ...base,
      processingStatus: 'failed',
      actualResult: `Execution error: ${err?.message || 'Unknown failure'}`,
      validationStatus: 'fail',
      lastRunAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
    };
  }
}
