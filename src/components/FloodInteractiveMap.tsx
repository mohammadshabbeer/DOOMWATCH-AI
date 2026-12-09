import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudRain,
  Compass,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Satellite,
  Search,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DataMode,
  ElevationContext,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  FloodRiskLevel,
  ManualRiverGaugeEntry,
  RainfallReport,
  RiverMonitoringReport,
  SatelliteSceneObservation,
  WeatherForecastReport,
  WeatherHourlyPoint,
} from '../types/flood';
import { DEMO_FLOOD_HISTORY_SERIES, REGION_RIVER_CORRIDORS } from '../data/floodRegions';
import { floodApi } from '../services/floodApi';

export type MapBasemapId = 'hybrid' | 'satellite' | 'street' | 'terrain';
export type TimelineTab = 'rainfall' | 'satellite' | 'historical';
export type RiskFilterLevel = 'ALL' | FloodRiskLevel;

export interface FloodMapLayerVisibility {
  predictedRisk: boolean;
  observedFlood: boolean;
  historicalExtent: boolean;
  rainfall: boolean;
  rivers: boolean;
  infrastructure: boolean;
  satelliteFootprints: boolean;
}

export const DEFAULT_MAP_LAYERS: FloodMapLayerVisibility = {
  predictedRisk: true,
  observedFlood: true,
  historicalExtent: false,
  rainfall: true,
  rivers: true,
  infrastructure: true,
  satelliteFootprints: true,
};

export type MapInspectedFeature =
  | {
      kind: 'predicted_risk';
      zoneLabel: string;
      zoneRiskLevel: FloodRiskLevel;
      region: FloodRegionPreset;
      prediction: FloodPredictionRecord;
      weather: WeatherForecastReport | null;
      river: RiverMonitoringReport | null;
      elevation: ElevationContext | null;
    }
  | {
      kind: 'river_glofas';
      region: FloodRegionPreset;
      river: RiverMonitoringReport;
    }
  | {
      kind: 'river_gauge';
      gauge: ManualRiverGaugeEntry;
      region: FloodRegionPreset;
    }
  | {
      kind: 'satellite_scene';
      scene: SatelliteSceneObservation;
    }
  | {
      kind: 'satellite_analysis';
      analysis: FloodAnalysisRecord;
    }
  | {
      kind: 'osm_feature';
      feature: {
        id: string;
        name: string;
        type: string;
        lat: number;
        lon: number;
        intersectsFlood: boolean;
        exposureType?: string;
      };
    };

export interface FloodInteractiveMapProps {
  selectedRegion: FloodRegionPreset;
  regions?: FloodRegionPreset[];
  onSelectRegion?: (region: FloodRegionPreset) => void;
  dataMode: DataMode;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  scenes: SatelliteSceneObservation[];
  analyses: FloodAnalysisRecord[];
  activeRainfall: RainfallReport | null;
  activeImpact: FloodImpactAssessment | null;
  selectedAnalysisId?: string | null;
  onSelectAnalysisId?: (id: string | null) => void;
  onInspectFeature?: (feature: MapInspectedFeature) => void;
  onActiveRainfallStepChange?: (step: WeatherHourlyPoint | null) => void;
  // Controlled layer / filter props (synchronized with collapsible Command Centre sidebar)
  layers?: FloodMapLayerVisibility;
  onLayersChange?: (next: FloodMapLayerVisibility) => void;
  riskFilter?: RiskFilterLevel;
  layerOpacity?: number;
  onLayerOpacityChange?: (opacity: number) => void;
  activeTimelineTab?: TimelineTab;
  onTimelineTabChange?: (tab: TimelineTab) => void;
  compactControls?: boolean;
  showSearchOverlay?: boolean;
  className?: string;
}

/**
 * Exact DOOMWATCH AI Flood Risk & Observation Color Standard
 */
export const FLOOD_RISK_COLORS: Record<FloodRiskLevel, string> = {
  LOW: '#22C55E',
  MODERATE: '#EAB308',
  HIGH: '#F97316',
  'VERY HIGH': '#DC2626',
};

export const OBSERVED_WATER_COLOR = '#06B6D4';
export const HISTORICAL_EXTENT_COLOR = '#A855F7';
export const MISSING_DATA_COLOR = '#64748B';

const RISK_ORDER: FloodRiskLevel[] = ['LOW', 'MODERATE', 'HIGH', 'VERY HIGH'];

const BASEMAP_META: Record<MapBasemapId, { label: string; attribution: string }> = {
  hybrid: {
    label: 'Hybrid',
    attribution: 'Imagery © Esri · Labels © CARTO · Terrain © AWS Mapzen',
  },
  satellite: {
    label: 'Satellite',
    attribution: 'Imagery © Esri, Maxar · Terrain © AWS Mapzen',
  },
  street: {
    label: 'Street',
    attribution: '© CARTO · © OpenStreetMap',
  },
  terrain: {
    label: 'Terrain',
    attribution: '© OpenTopoMap · Terrain © AWS Mapzen',
  },
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Builds a smooth geographic buffer polygon around a river corridor polyline (in degrees).
 * Strictly follows the actual basin river coordinates & bbox without fabricating external areas.
 */
function buildCorridorBufferPolygon(
  corridor: [number, number][],
  halfWidthLon: number,
  halfWidthLat: number
): number[][] {
  if (corridor.length < 2) return [];
  const leftSide: number[][] = [];
  const rightSide: number[][] = [];

  for (let i = 0; i < corridor.length; i++) {
    const prev = corridor[Math.max(0, i - 1)];
    const next = corridor[Math.min(corridor.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular unit normal
    const nx = -dy / len;
    const ny = dx / len;
    // Slight natural floodplain taper at upstream/downstream ends
    const t = corridor.length > 2 ? i / (corridor.length - 1) : 0.5;
    const taper = 0.72 + 0.36 * Math.sin(t * Math.PI);
    const bulge = 1 + 0.1 * Math.sin(i * 1.7);

    const [lon, lat] = corridor[i];
    leftSide.push([
      Number((lon + nx * halfWidthLon * taper * bulge).toFixed(5)),
      Number((lat + ny * halfWidthLat * taper * bulge).toFixed(5)),
    ]);
    rightSide.push([
      Number((lon - nx * halfWidthLon * taper * bulge).toFixed(5)),
      Number((lat - ny * halfWidthLat * taper * bulge).toFixed(5)),
    ]);
  }

  // Rounded end-caps along tangent direction
  const start = corridor[0];
  const startNext = corridor[1];
  const sLen = Math.hypot(startNext[0] - start[0], startNext[1] - start[1]) || 1;
  const startCap: number[] = [
    Number((start[0] - ((startNext[0] - start[0]) / sLen) * halfWidthLon * 0.45).toFixed(5)),
    Number((start[1] - ((startNext[1] - start[1]) / sLen) * halfWidthLat * 0.45).toFixed(5)),
  ];

  const end = corridor[corridor.length - 1];
  const endPrev = corridor[corridor.length - 2];
  const eLen = Math.hypot(end[0] - endPrev[0], end[1] - endPrev[1]) || 1;
  const endCap: number[] = [
    Number((end[0] + ((end[0] - endPrev[0]) / eLen) * halfWidthLon * 0.45).toFixed(5)),
    Number((end[1] + ((end[1] - endPrev[1]) / eLen) * halfWidthLat * 0.45).toFixed(5)),
  ];

  const ring = [startCap, ...leftSide, endCap, ...rightSide.reverse(), startCap];
  return ring;
}

/**
 * Generates geographically grounded multi-tier flood-risk zone polygons aligned to the actual
 * river channel & basin bounding box, strictly bounded by the prediction engine's output tier.
 * Renders outer-to-inner so higher-risk floodplain core bands visually stand out over outer terraces.
 */
function buildBasinFloodRiskZonesGeoJson(
  region: FloodRegionPreset,
  prediction: FloodPredictionRecord,
  riskFilter: RiskFilterLevel
): { geojson: GeoJSON.FeatureCollection; dataUnavailable: boolean } {
  // If fewer than 25% of predictive features are available (e.g. all external APIs down), show Grey missing-data outline
  if (prediction.dataCompletenessPct < 25) {
    const [minLon, minLat, maxLon, maxLat] = region.bbox;
    return {
      dataUnavailable: true,
      geojson: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {
              riskLevel: 'UNAVAILABLE',
              zoneLabel: `${region.name} — Telemetry Unavailable`,
              riskColor: MISSING_DATA_COLOR,
              fillOpacity: 0.22,
              borderOpacity: 0.75,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [minLon, minLat],
                  [maxLon, minLat],
                  [maxLon, maxLat],
                  [minLon, maxLat],
                  [minLon, minLat],
                ],
              ],
            },
          },
        ],
      },
    };
  }

  const [minLon, minLat, maxLon, maxLat] = region.bbox;
  const spanLon = Math.max(0.05, maxLon - minLon);
  const spanLat = Math.max(0.05, maxLat - minLat);

  const corridor = REGION_RIVER_CORRIDORS[region.code]?.coordinates || [
    [minLon + spanLon * 0.14, minLat + spanLat * 0.35],
    [(minLon + maxLon) / 2, (minLat + maxLat) / 2],
    [maxLon - spanLon * 0.14, maxLat - spanLat * 0.32],
  ];

  const maxTierIndex = RISK_ORDER.indexOf(prediction.riskCategory);
  // Build tiers from LOW up to maxTierIndex (outer basin terrace -> inner active river floodplain)
  const activeTiers = RISK_ORDER.slice(0, maxTierIndex + 1);

  const features: GeoJSON.Feature[] = [];
  activeTiers.forEach((tier, idx) => {
    if (riskFilter !== 'ALL' && tier !== riskFilter) return;

    // Outer tiers are broader basin terraces; highest predicted tier concentrates tightest along the river channel
    const distFromTop = activeTiers.length - 1 - idx;
    const widthScale = 0.14 + distFromTop * 0.11;
    const ring = buildCorridorBufferPolygon(corridor, spanLon * widthScale, spanLat * widthScale);
    if (ring.length < 4) return;

    const zoneSuffix =
      tier === 'VERY HIGH'
        ? 'Primary River Channel & Lowland Core'
        : tier === 'HIGH'
        ? 'Active Floodplain Corridor'
        : tier === 'MODERATE'
        ? 'Secondary Valley Terrace'
        : 'Outer Basin Catchment Fringe';

    features.push({
      type: 'Feature',
      properties: {
        riskLevel: tier,
        zoneLabel: `${region.name} · ${zoneSuffix}`,
        riskColor: FLOOD_RISK_COLORS[tier],
        tierRank: idx,
        fillOpacity: tier === 'VERY HIGH' ? 0.44 : tier === 'HIGH' ? 0.36 : tier === 'MODERATE' ? 0.28 : 0.22,
        borderOpacity: tier === prediction.riskCategory ? 0.95 : 0.72,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  });

  return {
    dataUnavailable: false,
    geojson: { type: 'FeatureCollection', features },
  };
}

/**
 * Generates spatial heatmap samples along the river corridor strictly weighted by prediction.riskScore.
 */
function buildRiskHeatmapGeoJson(
  region: FloodRegionPreset,
  prediction: FloodPredictionRecord,
  dataUnavailable: boolean
): GeoJSON.FeatureCollection {
  if (dataUnavailable) return { type: 'FeatureCollection', features: [] };

  const [minLon, minLat, maxLon, maxLat] = region.bbox;
  const spanLon = Math.max(0.05, maxLon - minLon);
  const spanLat = Math.max(0.05, maxLat - minLat);
  const baseWeight = Math.max(0.15, Math.min(1, prediction.riskScore / 100));

  const corridor = REGION_RIVER_CORRIDORS[region.code]?.coordinates || [
    [minLon + spanLon * 0.2, minLat + spanLat * 0.4],
    [region.lon, region.lat],
    [maxLon - spanLon * 0.2, maxLat - spanLat * 0.4],
  ];

  const features: GeoJSON.Feature[] = [];
  corridor.forEach(([lon, lat], idx) => {
    const centerFactor = 1 - Math.abs(idx - (corridor.length - 1) / 2) / Math.max(1, corridor.length);
    features.push({
      type: 'Feature',
      properties: { weight: Number((baseWeight * (0.7 + 0.3 * centerFactor)).toFixed(3)) },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    });
    features.push({
      type: 'Feature',
      properties: { weight: Number((baseWeight * 0.48).toFixed(3)) },
      geometry: { type: 'Point', coordinates: [lon + spanLon * 0.08, lat - spanLat * 0.06] },
    });
    features.push({
      type: 'Feature',
      properties: { weight: Number((baseWeight * 0.48).toFixed(3)) },
      geometry: { type: 'Point', coordinates: [lon - spanLon * 0.08, lat + spanLat * 0.06] },
    });
  });

  return { type: 'FeatureCollection', features };
}

/**
 * Builds spatial precipitation field strictly from real WeatherHourlyPoint values.
 */
function buildRainfallStepGeoJson(
  region: FloodRegionPreset,
  step: WeatherHourlyPoint | null,
  stepIdx: number
): GeoJSON.FeatureCollection {
  if (!step || step.precipitationMm <= 0.05) {
    return { type: 'FeatureCollection', features: [] };
  }

  const [minLon, minLat, maxLon, maxLat] = region.bbox;
  const cLon = (minLon + maxLon) / 2;
  const cLat = (minLat + maxLat) / 2;
  const spanLon = (maxLon - minLon) * 0.65;
  const spanLat = (maxLat - minLat) * 0.65;
  const intensityNorm = Math.min(1, step.precipitationMm / 16);
  const driftLon = Math.sin(stepIdx * 0.45) * spanLon * 0.14;
  const driftLat = Math.cos(stepIdx * 0.35) * spanLat * 0.12;

  const features: GeoJSON.Feature[] = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const dist = Math.hypot(i, j);
      const kernel = Math.max(0.12, 1 - dist / 3.2);
      features.push({
        type: 'Feature',
        properties: {
          intensity: Number((intensityNorm * kernel).toFixed(3)),
          mm: Number((step.precipitationMm * kernel).toFixed(2)),
        },
        geometry: {
          type: 'Point',
          coordinates: [
            cLon + driftLon + (i / 2.0) * spanLon,
            cLat + driftLat + (j / 2.0) * spanLat,
          ],
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Safe DOM popup builder using textContent only (zero raw HTML strings).
 */
function createSafeMapPopupNode(params: {
  badge: string;
  badgeColor: string;
  title: string;
  subtitle: string;
  rows: Array<{ label: string; value: string; color?: string }>;
  note?: string;
}): HTMLElement {
  const root = document.createElement('div');
  root.style.fontSize = '12px';
  root.style.minWidth = '230px';
  root.style.maxWidth = '300px';
  root.style.lineHeight = '1.45';
  root.style.fontFamily = "'Plus Jakarta Sans', sans-serif";

  const badge = document.createElement('div');
  badge.style.fontSize = '10px';
  badge.style.fontFamily = "'JetBrains Mono', monospace";
  badge.style.fontWeight = '700';
  badge.style.textTransform = 'uppercase';
  badge.style.letterSpacing = '0.04em';
  badge.style.color = params.badgeColor;
  badge.style.marginBottom = '3px';
  badge.textContent = params.badge;
  root.appendChild(badge);

  const title = document.createElement('div');
  title.style.fontWeight = '700';
  title.style.fontSize = '13px';
  title.style.color = '#f4f7f6';
  title.style.marginBottom = '2px';
  title.textContent = params.title;
  root.appendChild(title);

  const sub = document.createElement('div');
  sub.style.fontSize = '11px';
  sub.style.color = '#8aa39a';
  sub.style.marginBottom = '8px';
  sub.textContent = params.subtitle;
  root.appendChild(sub);

  const list = document.createElement('div');
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '3px';
  params.rows.forEach((r) => {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.gap = '10px';
    row.style.fontSize = '11px';

    const k = document.createElement('span');
    k.style.color = '#8aa39a';
    k.textContent = r.label;

    const v = document.createElement('strong');
    v.style.color = r.color || '#f4f7f6';
    v.style.fontFamily = "'JetBrains Mono', monospace";
    v.style.textAlign = 'right';
    v.textContent = r.value;

    row.appendChild(k);
    row.appendChild(v);
    list.appendChild(row);
  });
  root.appendChild(list);

  if (params.note) {
    const note = document.createElement('div');
    note.style.marginTop = '7px';
    note.style.paddingTop = '6px';
    note.style.borderTop = '1px solid rgba(148,179,168,0.18)';
    note.style.fontSize = '10.5px';
    note.style.color = '#c7d6d1';
    note.textContent = params.note;
    root.appendChild(note);
  }

  return root;
}

function buildMapStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      'basemap-satellite': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      },
      'basemap-boundaries': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Boundaries © Esri',
      },
      'basemap-labels': {
        type: 'raster',
        tiles: ['https://basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Labels © CARTO',
      },
      'basemap-street': {
        type: 'raster',
        tiles: ['https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© CARTO · © OpenStreetMap',
      },
      'basemap-terrain': {
        type: 'raster',
        tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 17,
        attribution: '© OpenTopoMap (CC-BY-SA)',
      },
      'terrarium-dem': {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15,
        attribution: '3D Terrain © AWS Mapzen',
      },
      'risk-heatmap-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'risk-polygon-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'historical-ref-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'river-corridor-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'river-stations-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'rainfall-step-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'satellite-footprints-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'confirmed-flood-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'perm-water-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'osm-infra-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'layer-basemap-satellite', type: 'raster', source: 'basemap-satellite', layout: { visibility: 'visible' } },
      { id: 'layer-basemap-street', type: 'raster', source: 'basemap-street', layout: { visibility: 'none' } },
      { id: 'layer-basemap-terrain', type: 'raster', source: 'basemap-terrain', layout: { visibility: 'none' } },
      {
        id: 'layer-terrain-hillshade',
        type: 'hillshade',
        source: 'terrarium-dem',
        layout: { visibility: 'visible' },
        paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': '#050b09',
          'hillshade-highlight-color': '#d9f2e6',
          'hillshade-accent-color': '#0d3b2e',
        },
      },
      // Separate Historical Flood Reference Layer (Purple dotted)
      {
        id: 'layer-historical-fill',
        type: 'fill',
        source: 'historical-ref-src',
        paint: { 'fill-color': HISTORICAL_EXTENT_COLOR, 'fill-opacity': 0.14 },
      },
      {
        id: 'layer-historical-line',
        type: 'line',
        source: 'historical-ref-src',
        paint: {
          'line-color': HISTORICAL_EXTENT_COLOR,
          'line-width': 1.8,
          'line-dasharray': [2, 3],
          'line-opacity': 0.9,
        },
      },
      // Predicted Flood Risk Heatmap (exact #22C55E -> #EAB308 -> #F97316 -> #DC2626 ramp)
      {
        id: 'layer-risk-heatmap',
        type: 'heatmap',
        source: 'risk-heatmap-src',
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'weight'], 0.5],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 0.75, 13, 1.35],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 26, 11, 56, 14, 78],
          'heatmap-opacity': 0.38,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(34,197,94,0)',
            0.22,
            'rgba(34,197,94,0.48)',
            0.48,
            'rgba(234,179,8,0.62)',
            0.74,
            'rgba(249,115,22,0.75)',
            0.94,
            'rgba(220,38,38,0.85)',
          ],
        },
      },
      // Predicted Flood Risk Geographical Polygons (Multi-tier River Floodplain Zones)
      {
        id: 'layer-risk-polygon-fill',
        type: 'fill',
        source: 'risk-polygon-src',
        paint: {
          'fill-color': ['coalesce', ['get', 'riskColor'], '#F97316'],
          'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.32],
          'fill-opacity-transition': { duration: 450, delay: 0 },
        },
      },
      {
        id: 'layer-risk-polygon-outline',
        type: 'line',
        source: 'risk-polygon-src',
        paint: {
          'line-color': ['coalesce', ['get', 'riskColor'], '#F97316'],
          'line-width': 2.0,
          'line-dasharray': [4, 2.5],
          'line-opacity': ['coalesce', ['get', 'borderOpacity'], 0.85],
        },
      },
      // Animated Rainfall Intensity Layer (Open-Meteo hourlySeries)
      {
        id: 'layer-rainfall-heatmap',
        type: 'heatmap',
        source: 'rainfall-step-src',
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'intensity'], 0.4],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 13, 1.2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 30, 11, 62, 14, 84],
          'heatmap-opacity': 0.5,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(6,182,212,0)',
            0.25,
            'rgba(56,189,248,0.42)',
            0.55,
            'rgba(6,182,212,0.62)',
            0.85,
            'rgba(59,130,246,0.75)',
            1,
            'rgba(99,102,241,0.84)',
          ],
        },
      },
      // Observed Permanent Water Baseline
      {
        id: 'layer-perm-water-fill',
        type: 'fill',
        source: 'perm-water-src',
        paint: { 'fill-color': '#0284C7', 'fill-opacity': 0.38 },
      },
      // STRICTLY SEPARATE Satellite-Observed Flood Extent (Solid Translucent Cyan #06B6D4 + Solid Boundary)
      {
        id: 'layer-confirmed-flood-fill',
        type: 'fill',
        source: 'confirmed-flood-src',
        paint: {
          'fill-color': OBSERVED_WATER_COLOR,
          'fill-opacity': 0.52,
          'fill-opacity-transition': { duration: 400, delay: 0 },
        },
      },
      {
        id: 'layer-confirmed-flood-line',
        type: 'line',
        source: 'confirmed-flood-src',
        paint: {
          'line-color': '#67E8F9',
          'line-width': 2.0,
          'line-opacity': 0.96,
        },
      },
      // Satellite Scene Observation Footprints
      {
        id: 'layer-satellite-footprints-fill',
        type: 'fill',
        source: 'satellite-footprints-src',
        paint: {
          'fill-color': ['case', ['==', ['get', 'active'], true], OBSERVED_WATER_COLOR, '#94a3b8'],
          'fill-opacity': ['case', ['==', ['get', 'active'], true], 0.06, 0.02],
        },
      },
      {
        id: 'layer-satellite-footprints-line',
        type: 'line',
        source: 'satellite-footprints-src',
        paint: {
          'line-color': ['case', ['==', ['get', 'active'], true], OBSERVED_WATER_COLOR, '#94a3b8'],
          'line-width': ['case', ['==', ['get', 'active'], true], 1.8, 0.9],
          'line-dasharray': [5, 3],
          'line-opacity': ['case', ['==', ['get', 'active'], true], 0.85, 0.38],
        },
      },
      // River Channel Corridor
      {
        id: 'layer-river-corridor-casing',
        type: 'line',
        source: 'river-corridor-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#082f49',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.5, 13, 8.5],
          'line-opacity': 0.78,
        },
      },
      {
        id: 'layer-river-corridor-line',
        type: 'line',
        source: 'river-corridor-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': OBSERVED_WATER_COLOR,
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2.2, 13, 4.2],
          'line-opacity': 0.95,
        },
      },
      {
        id: 'layer-basemap-boundaries',
        type: 'raster',
        source: 'basemap-boundaries',
        layout: { visibility: 'visible' },
        paint: { 'raster-opacity': 0.8 },
      },
      {
        id: 'layer-basemap-labels',
        type: 'raster',
        source: 'basemap-labels',
        layout: { visibility: 'visible' },
        paint: { 'raster-opacity': 0.88 },
      },
      // Settlements & Critical Infrastructure Markers
      {
        id: 'layer-osm-infra-circle',
        type: 'circle',
        source: 'osm-infra-src',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'type'], 'settlement'], 6, 5],
          'circle-color': ['coalesce', ['get', 'color'], '#DC2626'],
          'circle-stroke-color': '#090d0c',
          'circle-stroke-width': 1.6,
          'circle-opacity': 0.95,
        },
      },
      // River Gauge & GloFAS Stations
      {
        id: 'layer-river-stations-circle',
        type: 'circle',
        source: 'river-stations-src',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'stationType'], 'glofas'], 8, 7],
          'circle-color': ['coalesce', ['get', 'statusColor'], OBSERVED_WATER_COLOR],
          'circle-stroke-color': '#061411',
          'circle-stroke-width': 2.2,
          'circle-opacity': 0.98,
        },
      },
    ],
  };
}

export const FloodInteractiveMap: React.FC<FloodInteractiveMapProps> = ({
  selectedRegion,
  regions = [],
  onSelectRegion,
  dataMode,
  prediction,
  weather,
  river,
  elevation,
  scenes,
  analyses,
  activeImpact,
  selectedAnalysisId = null,
  onSelectAnalysisId,
  onInspectFeature,
  onActiveRainfallStepChange,
  layers: controlledLayers,
  onLayersChange,
  riskFilter = 'ALL',
  layerOpacity: controlledOpacity,
  onLayerOpacityChange,
  activeTimelineTab: controlledTimelineTab,
  onTimelineTabChange,
  compactControls = false,
  showSearchOverlay = true,
  className = '',
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const regionMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mapInitError, setMapInitError] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<MapBasemapId>('hybrid');
  const [is3D, setIs3D] = useState(true);
  const [terrainExaggeration, setTerrainExaggeration] = useState(1.6);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [showTerrainPopover, setShowTerrainPopover] = useState(false);

  // Uncontrolled fallbacks when used standalone (e.g. FloodGisMapPage)
  const [internalLayers, setInternalLayers] = useState<FloodMapLayerVisibility>(DEFAULT_MAP_LAYERS);
  const layers = controlledLayers ?? internalLayers;
  const setLayers = useCallback(
    (next: FloodMapLayerVisibility) => {
      if (onLayersChange) onLayersChange(next);
      else setInternalLayers(next);
    },
    [onLayersChange]
  );

  const [internalOpacity, setInternalOpacity] = useState(0.75);
  const layerOpacity = controlledOpacity ?? internalOpacity;
  const setLayerOpacity = useCallback(
    (val: number) => {
      if (onLayerOpacityChange) onLayerOpacityChange(val);
      else setInternalOpacity(val);
    },
    [onLayerOpacityChange]
  );

  const [internalTimelineTab, setInternalTimelineTab] = useState<TimelineTab>('rainfall');
  const timelineTab = controlledTimelineTab ?? internalTimelineTab;
  const setTimelineTab = useCallback(
    (tab: TimelineTab) => {
      if (onTimelineTabChange) onTimelineTabChange(tab);
      else setInternalTimelineTab(tab);
    },
    [onTimelineTabChange]
  );

  const [rasterMode, setRasterMode] = useState<'none' | 'before' | 'after' | 'mask'>('mask');

  // Timeline playback state
  const [rainStepIdx, setRainStepIdx] = useState(0);
  const [isPlayingRain, setIsPlayingRain] = useState(false);
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [selectedHistIdx, setSelectedHistIdx] = useState(0);

  // Location Search State
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<
    Array<{ displayName: string; lat: number; lon: number; bbox: [number, number, number, number] | null }>
  >([]);

  const georeferencedAnalyses = useMemo(
    () =>
      analyses.filter(
        (a) =>
          a.mode === dataMode &&
          a.location.isGeoreferenced &&
          a.location.lat !== null &&
          a.location.lon !== null
      ),
    [analyses, dataMode]
  );

  const selectedAnalysis = useMemo(
    () => analyses.find((a) => a.id === selectedAnalysisId) || georeferencedAnalyses[0] || null,
    [analyses, selectedAnalysisId, georeferencedAnalyses]
  );

  const effectiveImpact = selectedAnalysis?.impact || activeImpact;

  const { geojson: riskZonesGeoJson, dataUnavailable } = useMemo(
    () => buildBasinFloodRiskZonesGeoJson(selectedRegion, prediction, riskFilter),
    [selectedRegion, prediction, riskFilter]
  );

  const rainSeries = useMemo(() => weather?.hourlySeries || [], [weather]);
  const activeRainStep: WeatherHourlyPoint | null = useMemo(() => {
    if (!rainSeries.length) return null;
    const clamped = Math.max(0, Math.min(rainSeries.length - 1, rainStepIdx));
    return rainSeries[clamped] || null;
  }, [rainSeries, rainStepIdx]);

  const historicalTimeline = useMemo(() => {
    if (georeferencedAnalyses.length > 0) {
      return georeferencedAnalyses.map((a) => ({
        id: a.id,
        date: a.afterDate || a.createdAt.slice(0, 10),
        label: a.location.name,
        sensor: a.sensorSource,
        floodedPct: a.metrics.floodedAreaPct,
        floodedKm2: a.metrics.floodedAreaKm2,
        analysisId: a.id as string | null,
      }));
    }
    const demoObs = DEMO_FLOOD_HISTORY_SERIES[0]?.observations || [];
    return demoObs.map((o) => ({
      id: o.id,
      date: o.date,
      label: o.label,
      sensor: o.sensor,
      floodedPct: o.floodedPct,
      floodedKm2: o.floodedAreaKm2 as number | null,
      analysisId: null as string | null,
    }));
  }, [georeferencedAnalyses]);

  useEffect(() => {
    if (rainSeries.length > 0) {
      const nowIdx = rainSeries.findIndex((p) => p.label === 'Now' || p.isForecast);
      setRainStepIdx(nowIdx >= 0 ? nowIdx : 0);
    } else {
      setRainStepIdx(0);
      setIsPlayingRain(false);
    }
  }, [selectedRegion.code, rainSeries.length]);

  useEffect(() => {
    onActiveRainfallStepChange?.(activeRainStep);
  }, [activeRainStep, onActiveRainfallStepChange]);

  useEffect(() => {
    if (!isPlayingRain || rainSeries.length <= 1) return;
    const interval = window.setInterval(() => {
      setRainStepIdx((prev) => (prev + 1) % rainSeries.length);
    }, 1100);
    return () => window.clearInterval(interval);
  }, [isPlayingRain, rainSeries.length]);

  const propsRef = useRef({
    selectedRegion,
    prediction,
    weather,
    river,
    elevation,
    scenes,
    analyses,
    effectiveImpact,
    onInspectFeature,
    onSelectAnalysisId,
  });
  propsRef.current = {
    selectedRegion,
    prediction,
    weather,
    river,
    elevation,
    scenes,
    analyses,
    effectiveImpact,
    onInspectFeature,
    onSelectAnalysisId,
  };

  // 1. Initialize MapLibre GL JS Map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    try {
      const reduced = prefersReducedMotion();
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: buildMapStyle(),
        center: [selectedRegion.lon, selectedRegion.lat],
        zoom: 11.1,
        pitch: reduced ? 0 : 46,
        bearing: reduced ? 0 : -12,
        maxPitch: 68,
        attributionControl: false,
      });

      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

      map.on('load', () => {
        try {
          if (!reduced) {
            map.setTerrain({ source: 'terrarium-dem', exaggeration: 1.6 });
          }
        } catch {
          // Graceful fallback if terrain shaders unavailable
        }
        setMapReady(true);
      });

      const interactiveLayers = [
        'layer-risk-polygon-fill',
        'layer-river-stations-circle',
        'layer-satellite-footprints-fill',
        'layer-confirmed-flood-fill',
        'layer-osm-infra-circle',
      ];
      interactiveLayers.forEach((layerId) => {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      });

      // Click Handler — River Stations
      map.on('click', 'layer-river-stations-circle', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat) return;
        const p = propsRef.current;
        const props = feat.properties || {};
        const coords = (feat.geometry as GeoJSON.Point).coordinates as [number, number];

        if (props.stationType === 'glofas' && p.river) {
          const g = p.river.glofas;
          const node = createSafeMapPopupNode({
            badge: 'River Discharge · Copernicus GloFAS v4',
            badgeColor: props.statusColor || OBSERVED_WATER_COLOR,
            title: p.selectedRegion.riverBasin,
            subtitle: p.selectedRegion.name,
            rows: [
              { label: 'Discharge', value: g.currentDischargeM3s != null ? `${g.currentDischargeM3s.toFixed(1)} m³/s` : 'Unavailable' },
              { label: '24h Change', value: g.changePct != null ? `${g.changePct >= 0 ? '+' : ''}${g.changePct.toFixed(1)}%` : 'Unavailable', color: g.changePct && g.changePct > 5 ? '#F97316' : '#22C55E' },
              { label: 'P75 Reference', value: g.historicalP75M3s != null ? `${g.historicalP75M3s.toFixed(1)} m³/s` : 'Not defined' },
              { label: 'Forecast Peak', value: g.forecastPeakM3s != null ? `${g.forecastPeakM3s.toFixed(1)} m³/s` : 'Unavailable' },
              { label: 'Observed', value: g.observationDate || 'Unavailable' },
            ],
          });
          popupRef.current?.remove();
          popupRef.current = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(coords).setDOMContent(node).addTo(map);
          p.onInspectFeature?.({ kind: 'river_glofas', region: p.selectedRegion, river: p.river });
        } else if (props.stationType === 'manual_gauge' && p.river) {
          const gauge = p.river.manualGauges.find((mg) => mg.id === props.gaugeId);
          if (gauge) {
            const node = createSafeMapPopupNode({
              badge: 'Authorized Manual River Gauge',
              badgeColor: props.statusColor || OBSERVED_WATER_COLOR,
              title: gauge.riverName,
              subtitle: gauge.gaugeLocation,
              rows: [
                { label: 'Water Level', value: `${gauge.currentLevelMeters.toFixed(2)} m` },
                { label: 'Warning', value: gauge.warningThresholdMeters != null ? `${gauge.warningThresholdMeters.toFixed(2)} m` : 'Not set' },
                { label: 'Danger', value: gauge.dangerThresholdMeters != null ? `${gauge.dangerThresholdMeters.toFixed(2)} m` : 'Not set' },
                { label: 'Timestamp', value: gauge.observationTime.slice(0, 16).replace('T', ' ') },
              ],
              note: `Source: ${gauge.sourceOrigin}`,
            });
            popupRef.current?.remove();
            popupRef.current = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(coords).setDOMContent(node).addTo(map);
            p.onInspectFeature?.({ kind: 'river_gauge', gauge, region: p.selectedRegion });
          }
        }
      });

      // Click Handler — OSM Settlements & Infrastructure
      map.on('click', 'layer-osm-infra-circle', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat) return;
        const props = feat.properties || {};
        const coords = (feat.geometry as GeoJSON.Point).coordinates as [number, number];
        const intersects = Boolean(props.intersectsFlood);

        const node = createSafeMapPopupNode({
          badge: `OpenStreetMap · ${String(props.type || 'feature').toUpperCase()}`,
          badgeColor: props.color || OBSERVED_WATER_COLOR,
          title: String(props.name || 'Mapped Infrastructure'),
          subtitle: `${coords[1].toFixed(4)}°, ${coords[0].toFixed(4)}°`,
          rows: [
            {
              label: 'Exposure',
              value: intersects ? 'Inside Active Flood / Risk Zone' : 'Outside Risk Boundary',
              color: intersects ? '#F97316' : '#22C55E',
            },
          ],
        });
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(coords).setDOMContent(node).addTo(map);

        propsRef.current.onInspectFeature?.({
          kind: 'osm_feature',
          feature: {
            id: String(props.id || ''),
            name: String(props.name || 'OSM Feature'),
            type: String(props.type || 'settlement'),
            lat: coords[1],
            lon: coords[0],
            intersectsFlood: intersects,
            exposureType: props.exposureType ? String(props.exposureType) : undefined,
          },
        });
      });

      // Click Handler — Satellite-Observed Flood Extent (Cyan)
      map.on('click', 'layer-confirmed-flood-fill', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat) return;
        const p = propsRef.current;
        const analysisId = String(feat.properties?.analysisId || '');
        const rec = p.analyses.find((a) => a.id === analysisId);
        if (!rec) return;

        const node = createSafeMapPopupNode({
          badge: 'Observed Flood Extent · Satellite Verified',
          badgeColor: OBSERVED_WATER_COLOR,
          title: rec.location.name,
          subtitle: `${rec.sensorSource} · ${rec.afterDate || rec.createdAt.slice(0, 10)}`,
          rows: [
            {
              label: 'Mapped Extent',
              value:
                rec.metrics.floodedAreaKm2 != null
                  ? `${rec.metrics.floodedAreaKm2.toFixed(2)} km² (${rec.metrics.floodedAreaPct.toFixed(1)}%)`
                  : `${rec.metrics.floodedAreaPct.toFixed(1)}%`,
              color: OBSERVED_WATER_COLOR,
            },
            { label: 'Method', value: rec.metrics.detectionMethodLabel },
            { label: 'Severity', value: rec.risk.severityLevel, color: '#F97316' },
            { label: 'Timestamp', value: rec.createdAt.slice(0, 16).replace('T', ' ') + 'Z' },
          ],
          note: 'Satellite-detected surface water expansion (separate from pre-flood predictions).',
        });
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setDOMContent(node).addTo(map);
        p.onSelectAnalysisId?.(rec.id);
        p.onInspectFeature?.({ kind: 'satellite_analysis', analysis: rec });
      });

      // Click Handler — Predicted Flood Risk Zones (Multi-tier River Floodplain Polygons)
      map.on('click', 'layer-risk-polygon-fill', (e: maplibregl.MapLayerMouseEvent) => {
        const topHits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-river-stations-circle', 'layer-osm-infra-circle', 'layer-confirmed-flood-fill'],
        });
        if (topHits.length > 0) return;

        // Pick the highest-tier zone polygon under the cursor
        const riskHits = (e.features || []).slice().sort(
          (a, b) => Number(b.properties?.tierRank ?? -1) - Number(a.properties?.tierRank ?? -1)
        );
        const topRiskFeat = riskHits[0];
        if (!topRiskFeat) return;

        const p = propsRef.current;
        const rawLevel = String(topRiskFeat.properties?.riskLevel || p.prediction.riskCategory);
        const zoneRiskLevel: FloodRiskLevel = RISK_ORDER.includes(rawLevel as FloodRiskLevel)
          ? (rawLevel as FloodRiskLevel)
          : p.prediction.riskCategory;
        const zoneLabel = String(topRiskFeat.properties?.zoneLabel || p.selectedRegion.name);
        const zoneColor = rawLevel === 'UNAVAILABLE' ? MISSING_DATA_COLOR : FLOOD_RISK_COLORS[zoneRiskLevel];

        const rows: Array<{ label: string; value: string; color?: string }> = [
          {
            label: 'Zone Risk Level',
            value: rawLevel === 'UNAVAILABLE' ? 'Data Unavailable' : `${zoneRiskLevel} (Basin ${p.prediction.riskScore}/100)`,
            color: zoneColor,
          },
          { label: 'Forecast Horizon', value: `Next ${p.prediction.horizonHours} hours` },
        ];
        if (p.prediction.calibratedProbability !== null) {
          rows.push({
            label: 'Model Probability',
            value: `${Math.round(p.prediction.calibratedProbability * 100)}%`,
            color: OBSERVED_WATER_COLOR,
          });
        }
        rows.push(
          {
            label: 'Observed Rain (24h)',
            value: p.weather ? `${p.weather.observedRainfall.last24hMm.toFixed(1)} mm` : 'Unavailable',
          },
          {
            label: 'Forecast Rain (24h)',
            value: p.weather ? `${p.weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'Unavailable',
          },
          {
            label: 'River Discharge',
            value:
              p.river?.glofas.currentDischargeM3s != null
                ? `${p.river.glofas.currentDischargeM3s.toFixed(1)} m³/s`
                : 'Unavailable',
          },
          {
            label: 'Elevation / Slope',
            value:
              p.elevation?.elevationMeters != null
                ? `${p.elevation.elevationMeters.toFixed(0)} m · ${(p.elevation.slopePercent ?? 0).toFixed(2)}%`
                : 'Unavailable',
          },
          {
            label: 'Updated',
            value: p.prediction.createdAt.slice(0, 16).replace('T', ' ') + 'Z',
          }
        );

        const node = createSafeMapPopupNode({
          badge: 'Predicted Flood Risk · Modelled Pre-Flood',
          badgeColor: zoneColor,
          title: zoneLabel,
          subtitle: `${p.selectedRegion.riverBasin} · ${p.prediction.modelLabel}`,
          rows,
          note: `Top driver: ${p.prediction.mainContributingFactors[0]}`,
        });
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ maxWidth: '310px' }).setLngLat(e.lngLat).setDOMContent(node).addTo(map);
        p.onInspectFeature?.({
          kind: 'predicted_risk',
          zoneLabel,
          zoneRiskLevel,
          region: p.selectedRegion,
          prediction: p.prediction,
          weather: p.weather,
          river: p.river,
          elevation: p.elevation,
        });
      });

      mapRef.current = map;

      return () => {
        popupRef.current?.remove();
        regionMarkerRef.current?.remove();
        map.remove();
        mapRef.current = null;
        setMapReady(false);
      };
    } catch (err: any) {
      setMapInitError(err?.message || 'WebGL map context could not initialize in this browser.');
    }
  }, []);

  // 2. Basemap Switching
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    };
    setVis('layer-basemap-satellite', basemap === 'hybrid' || basemap === 'satellite');
    setVis('layer-basemap-boundaries', basemap === 'hybrid');
    setVis('layer-basemap-labels', basemap === 'hybrid');
    setVis('layer-basemap-street', basemap === 'street');
    setVis('layer-basemap-terrain', basemap === 'terrain');
  }, [basemap, mapReady]);

  // 3. 3D Terrain Toggle & Exaggeration
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      if (is3D && terrainExaggeration > 0) {
        map.setTerrain({ source: 'terrarium-dem', exaggeration: terrainExaggeration });
      } else {
        map.setTerrain(null);
      }
      if (map.getLayer('layer-terrain-hillshade')) {
        map.setLayoutProperty('layer-terrain-hillshade', 'visibility', is3D ? 'visible' : 'none');
      }
    } catch {
      // Ignore if terrain shader unsupported
    }
  }, [is3D, terrainExaggeration, mapReady]);

  // 4. Smooth Fly-To Selected Region
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const reduced = prefersReducedMotion();
    if (reduced) {
      map.jumpTo({
        center: [selectedRegion.lon, selectedRegion.lat],
        zoom: 11.1,
        pitch: 0,
        bearing: 0,
      });
    } else {
      map.flyTo({
        center: [selectedRegion.lon, selectedRegion.lat],
        zoom: 11.1,
        pitch: is3D ? 46 : 0,
        bearing: is3D ? -12 : 0,
        duration: 1100,
        essential: true,
      });
    }
  }, [selectedRegion.code, mapReady]);

  // 5. Region Risk Marker (subtle pulse ONLY on HIGH / VERY HIGH risk)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    regionMarkerRef.current?.remove();

    const color = dataUnavailable ? MISSING_DATA_COLOR : FLOOD_RISK_COLORS[prediction.riskCategory];
    const isHigh = !dataUnavailable && (prediction.riskCategory === 'HIGH' || prediction.riskCategory === 'VERY HIGH');

    const el = document.createElement('div');
    el.style.position = 'relative';
    el.style.width = '20px';
    el.style.height = '20px';
    el.style.display = 'flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.cursor = 'pointer';

    if (isHigh) {
      const pulse = document.createElement('span');
      pulse.className = 'dw-high-risk-pulse';
      pulse.style.position = 'absolute';
      pulse.style.inset = '-4px';
      pulse.style.borderRadius = '9999px';
      pulse.style.border = `2px solid ${color}`;
      el.appendChild(pulse);
    }

    const core = document.createElement('span');
    core.style.width = '12px';
    core.style.height = '12px';
    core.style.borderRadius = '9999px';
    core.style.backgroundColor = color;
    core.style.border = '2px solid #090d0c';
    core.style.boxShadow = '0 0 8px rgba(0,0,0,0.65)';
    el.appendChild(core);

    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      propsRef.current.onInspectFeature?.({
        kind: 'predicted_risk',
        zoneLabel: selectedRegion.name,
        zoneRiskLevel: prediction.riskCategory,
        region: selectedRegion,
        prediction,
        weather,
        river,
        elevation,
      });
    });

    regionMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([selectedRegion.lon, selectedRegion.lat])
      .addTo(map);
  }, [selectedRegion.code, prediction.riskCategory, prediction.riskScore, dataUnavailable, mapReady]);

  // 6. Sync All GeoJSON Layers & Opacity Scaling
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const setData = (sourceId: string, data: GeoJSON.FeatureCollection) => {
      const src = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(data);
    };

    const setVis = (layerId: string, vis: boolean) => {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', vis ? 'visible' : 'none');
    };

    // A. Predicted Flood Risk Polygons + Subtle Heatmap
    setData('risk-polygon-src', riskZonesGeoJson);
    setData('risk-heatmap-src', buildRiskHeatmapGeoJson(selectedRegion, prediction, dataUnavailable));
    setVis('layer-risk-polygon-fill', layers.predictedRisk);
    setVis('layer-risk-polygon-outline', layers.predictedRisk);
    setVis('layer-risk-heatmap', layers.predictedRisk && riskFilter === 'ALL' && !dataUnavailable);

    if (map.getLayer('layer-risk-polygon-fill')) {
      map.setPaintProperty('layer-risk-polygon-fill', 'fill-opacity', [
        '*',
        ['coalesce', ['get', 'fillOpacity'], 0.34],
        Math.max(0.25, Math.min(1.35, layerOpacity * 1.25)),
      ]);
    }
    if (map.getLayer('layer-risk-heatmap')) {
      map.setPaintProperty('layer-risk-heatmap', 'heatmap-opacity', Math.min(0.6, layerOpacity * 0.55));
    }

    // B. Historical Flood Reference Envelope (Separate toggleable layer)
    const [minLon, minLat, maxLon, maxLat] = selectedRegion.bbox;
    const latPad = (maxLat - minLat) * 0.08;
    const lonPad = (maxLon - minLon) * 0.08;
    setData('historical-ref-src', {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { regionName: selectedRegion.name },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [minLon + lonPad, minLat + latPad],
                [maxLon - lonPad * 1.2, minLat + latPad * 2.1],
                [maxLon - lonPad * 0.8, maxLat - latPad * 1.3],
                [minLon + lonPad * 1.5, maxLat - latPad * 1.8],
                [minLon + lonPad, minLat + latPad],
              ],
            ],
          },
        },
      ],
    });
    setVis('layer-historical-fill', layers.historicalExtent);
    setVis('layer-historical-line', layers.historicalExtent);

    // C. Animated Rainfall Intensity Field (Open-Meteo hourlySeries)
    setData('rainfall-step-src', buildRainfallStepGeoJson(selectedRegion, activeRainStep, rainStepIdx));
    setVis('layer-rainfall-heatmap', layers.rainfall && Boolean(activeRainStep));
    if (map.getLayer('layer-rainfall-heatmap')) {
      map.setPaintProperty('layer-rainfall-heatmap', 'heatmap-opacity', Math.min(0.75, layerOpacity * 0.72));
    }

    // D. River Corridor & Stations
    const corridor = REGION_RIVER_CORRIDORS[selectedRegion.code];
    const corridorCoords: [number, number][] = corridor
      ? corridor.coordinates
      : typeof selectedRegion.upstreamLon === 'number' && typeof selectedRegion.upstreamLat === 'number'
      ? [
          [selectedRegion.upstreamLon, selectedRegion.upstreamLat],
          [selectedRegion.lon, selectedRegion.lat],
        ]
      : [
          [minLon, selectedRegion.lat],
          [maxLon, selectedRegion.lat],
        ];
    setData('river-corridor-src', {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { riverName: corridor?.riverName || selectedRegion.riverBasin },
          geometry: { type: 'LineString', coordinates: corridorCoords },
        },
      ],
    });

    const stationFeatures: GeoJSON.Feature[] = [];
    if (river?.glofas.available) {
      const cur = river.glofas.currentDischargeM3s;
      const p75 = river.glofas.historicalP75M3s;
      let statusColor = OBSERVED_WATER_COLOR;
      if (cur !== null && p75 !== null && p75 > 0) {
        const ratio = cur / p75;
        statusColor = ratio >= 1.35 ? '#DC2626' : ratio >= 1.0 ? '#F97316' : '#22C55E';
      }
      stationFeatures.push({
        type: 'Feature',
        properties: { stationType: 'glofas', statusColor, label: 'GloFAS River Station' },
        geometry: {
          type: 'Point',
          coordinates: [selectedRegion.lon + (maxLon - minLon) * 0.14, selectedRegion.lat + (maxLat - minLat) * 0.08],
        },
      });
    }

    (river?.manualGauges || []).forEach((gauge, idx) => {
      let statusColor = OBSERVED_WATER_COLOR;
      if (gauge.dangerThresholdMeters !== null && gauge.currentLevelMeters >= gauge.dangerThresholdMeters) {
        statusColor = '#DC2626';
      } else if (gauge.warningThresholdMeters !== null && gauge.currentLevelMeters >= gauge.warningThresholdMeters) {
        statusColor = '#F97316';
      } else if (gauge.warningThresholdMeters !== null) {
        statusColor = '#22C55E';
      }
      const offsetLon = ((idx % 3) - 1) * (maxLon - minLon) * 0.12;
      const offsetLat = -0.09 * (maxLat - minLat) - Math.floor(idx / 3) * 0.02;
      stationFeatures.push({
        type: 'Feature',
        properties: { stationType: 'manual_gauge', gaugeId: gauge.id, statusColor, label: gauge.gaugeLocation },
        geometry: {
          type: 'Point',
          coordinates: [selectedRegion.lon + offsetLon, selectedRegion.lat + offsetLat],
        },
      });
    });

    setData('river-stations-src', { type: 'FeatureCollection', features: stationFeatures });
    setVis('layer-river-corridor-casing', layers.rivers);
    setVis('layer-river-corridor-line', layers.rivers);
    setVis('layer-river-stations-circle', layers.rivers);

    // E. Satellite Footprints (separate toggle) + Observed Satellite Flood Extent (Cyan #06B6D4)
    const activeScene = scenes[selectedSceneIdx] || scenes[0] || null;
    const footprintFeatures: GeoJSON.Feature[] = scenes.slice(0, 6).map((sc) => {
      const [sMinLon, sMinLat, sMaxLon, sMaxLat] = sc.bbox;
      return {
        type: 'Feature',
        properties: { sceneId: sc.id, active: activeScene?.id === sc.id },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [sMinLon, sMinLat],
              [sMaxLon, sMinLat],
              [sMaxLon, sMaxLat],
              [sMinLon, sMaxLat],
              [sMinLon, sMinLat],
            ],
          ],
        },
      };
    });
    setData('satellite-footprints-src', { type: 'FeatureCollection', features: footprintFeatures });
    setVis('layer-satellite-footprints-fill', layers.satelliteFootprints);
    setVis('layer-satellite-footprints-line', layers.satelliteFootprints);

    const floodFeats: GeoJSON.Feature[] = [];
    const permWaterFeats: GeoJSON.Feature[] = [];
    georeferencedAnalyses.forEach((rec) => {
      rec.extentGeoJson?.features.forEach((f) => {
        const feature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { ...f.properties, analysisId: rec.id },
          geometry: f.geometry,
        };
        if (f.properties.layer === 'flood_extent') floodFeats.push(feature);
        else permWaterFeats.push(feature);
      });
    });
    setData('confirmed-flood-src', { type: 'FeatureCollection', features: floodFeats });
    setData('perm-water-src', { type: 'FeatureCollection', features: permWaterFeats });

    setVis('layer-confirmed-flood-fill', layers.observedFlood);
    setVis('layer-confirmed-flood-line', layers.observedFlood);
    setVis('layer-perm-water-fill', layers.observedFlood);
    if (map.getLayer('layer-confirmed-flood-fill')) {
      map.setPaintProperty('layer-confirmed-flood-fill', 'fill-opacity', Math.min(0.85, layerOpacity * 0.78));
    }

    // F. Georeferenced Satellite Raster Overlay (when verified analysis is selected)
    const rasterSourceId = 'satellite-raster-overlay-src';
    const rasterLayerId = 'layer-satellite-raster-overlay';
    if (map.getLayer(rasterLayerId)) map.removeLayer(rasterLayerId);
    if (map.getSource(rasterSourceId)) map.removeSource(rasterSourceId);

    if (layers.observedFlood && selectedAnalysis?.location.bbox && rasterMode !== 'none') {
      const [rMinLon, rMinLat, rMaxLon, rMaxLat] = selectedAnalysis.location.bbox;
      const imgUrl =
        rasterMode === 'before'
          ? selectedAnalysis.images.beforeUrl
          : rasterMode === 'after'
          ? selectedAnalysis.images.afterUrl
          : selectedAnalysis.images.floodMaskUrl;
      if (imgUrl) {
        try {
          map.addSource(rasterSourceId, {
            type: 'image',
            url: imgUrl,
            coordinates: [
              [rMinLon, rMaxLat],
              [rMaxLon, rMaxLat],
              [rMaxLon, rMinLat],
              [rMinLon, rMinLat],
            ],
          });
          map.addLayer(
            {
              id: rasterLayerId,
              type: 'raster',
              source: rasterSourceId,
              paint: { 'raster-opacity': Math.min(0.85, layerOpacity * 0.85) },
            },
            'layer-river-corridor-casing'
          );
        } catch {
          // Ignore invalid URL
        }
      }
    }

    // G. OSM Settlements & Critical Infrastructure
    const infraFeatures: GeoJSON.Feature[] = [];
    if (effectiveImpact) {
      const combined = [
        ...effectiveImpact.affectedSettlements,
        ...effectiveImpact.affectedRoads.slice(0, 18),
        ...effectiveImpact.nearbyHospitalsAndShelters,
      ];
      combined.forEach((f) => {
        const color =
          f.type === 'hospital' || f.type === 'shelter'
            ? '#22C55E'
            : f.type === 'road' || f.type === 'bridge'
            ? '#EAB308'
            : '#DC2626';
        infraFeatures.push({
          type: 'Feature',
          properties: {
            id: f.id,
            name: f.name,
            type: f.type,
            color,
            intersectsFlood: f.intersectsFlood,
            exposureType: effectiveImpact.exposureType || 'observed_flood_impact',
          },
          geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
        });
      });
    }
    setData('osm-infra-src', { type: 'FeatureCollection', features: infraFeatures });
    setVis('layer-osm-infra-circle', layers.infrastructure);
  }, [
    mapReady,
    selectedRegion,
    prediction,
    riskZonesGeoJson,
    dataUnavailable,
    riskFilter,
    river,
    scenes,
    selectedSceneIdx,
    georeferencedAnalyses,
    selectedAnalysis,
    effectiveImpact,
    activeRainStep,
    rainStepIdx,
    layers,
    layerOpacity,
    rasterMode,
  ]);

  const handleToggle3D = useCallback(() => {
    const map = mapRef.current;
    const next = !is3D;
    setIs3D(next);
    if (!map) return;
    map.easeTo({
      pitch: next ? 46 : 0,
      bearing: next ? -12 : 0,
      duration: prefersReducedMotion() ? 0 : 650,
    });
  }, [is3D]);

  const handleResetCamera = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: [selectedRegion.lon, selectedRegion.lat],
      zoom: 11.1,
      pitch: is3D && !prefersReducedMotion() ? 46 : 0,
      bearing: 0,
      duration: prefersReducedMotion() ? 0 : 800,
    });
  }, [selectedRegion, is3D]);

  const handleToggleFullscreen = useCallback(async () => {
    const el = wrapperRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen restricted in embedded preview
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleGeocode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchText.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await floodApi.geocode(searchText.trim());
      setSearchHits(res.results);
    } finally {
      setSearching(false);
    }
  };

  const toggleLayerKey = (key: keyof FloodMapLayerVisibility) => {
    setLayers({ ...layers, [key]: !layers[key] });
  };

  const activeScene = scenes[selectedSceneIdx] || null;
  const activeHistorical = historicalTimeline[selectedHistIdx] || null;

  return (
    <div
      ref={wrapperRef}
      className={`relative w-full h-full overflow-hidden bg-[#090d0c] select-none ${className}`}
    >
      {/* MapLibre WebGL Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {mapInitError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#090d0c]/95 p-6 text-center">
          <div className="max-w-md space-y-2 dw-panel p-5">
            <div className="text-sm font-semibold text-[#F97316]">3D Map Renderer Unavailable</div>
            <p className="text-xs text-[var(--text-muted)]">{mapInitError}</p>
          </div>
        </div>
      )}

      {/* DATA UNAVAILABLE EMPTY STATE BANNER (only if no risk features available) */}
      {dataUnavailable && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 dw-glass px-3.5 py-2 text-xs text-[var(--text-secondary)] border-[#64748B]/60">
          Flood risk inputs unavailable for this region — displaying grey boundary until telemetry loads.
        </div>
      )}

      {/* TOP-LEFT FLOATING CONTROLS: Search + Basemap Switcher */}
      <div className="absolute top-3 left-3 z-10 flex flex-col gap-2 max-w-[min(320px,calc(100%-5.5rem))]">
        {showSearchOverlay && (
          <div className="space-y-1.5">
            <form onSubmit={handleGeocode} className="dw-glass px-2.5 py-1.5 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search city, district, or basin..."
                className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none min-w-0"
              />
              <button type="submit" disabled={searching} className="dw-btn-cyan px-2 py-0.5 text-[11px]">
                {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Go'}
              </button>
            </form>

            {searchHits.length > 0 && (
              <div className="dw-glass p-1.5 max-h-40 overflow-y-auto space-y-1">
                {searchHits.map((hit, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      mapRef.current?.flyTo({
                        center: [hit.lon, hit.lat],
                        zoom: 12,
                        pitch: is3D ? 46 : 0,
                        duration: prefersReducedMotion() ? 0 : 850,
                      });
                      setSearchHits([]);
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-[var(--surface-hover)] text-[11px] text-[var(--text-primary)] truncate cursor-pointer"
                  >
                    {hit.displayName}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="dw-glass p-0.5 flex items-center gap-0.5">
            {(Object.keys(BASEMAP_META) as MapBasemapId[]).map((b) => (
              <button
                key={b}
                onClick={() => setBasemap(b)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  basemap === b
                    ? 'bg-[#0d3b2e] text-white border border-[#22C55E]/50'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {BASEMAP_META[b].label}
              </button>
            ))}
          </div>

          {!compactControls && regions.length > 0 && onSelectRegion && (
            <select
              aria-label="Select River Basin"
              value={selectedRegion.code}
              onChange={(e) => {
                const match = regions.find((r) => r.code === e.target.value);
                if (match) onSelectRegion(match);
              }}
              className="dw-glass px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:outline-none cursor-pointer max-w-[165px]"
            >
              {regions.map((r) => (
                <option key={r.code} value={r.code} className="bg-[#111816] text-white">
                  {r.riverBasin}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* TOP-RIGHT FLOATING CAMERA & 3D TERRAIN DOCK */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleToggle3D}
            title="Toggle 3D Terrain Perspective"
            className={`dw-glass px-2.5 py-1.5 text-[11px] font-mono font-semibold flex items-center gap-1.5 cursor-pointer ${
              is3D ? 'border-[#22C55E]/60 text-[#22C55E]' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Mountain className="w-3.5 h-3.5" />
            <span>{is3D ? '3D' : '2D'}</span>
          </button>

          <button
            onClick={() => setShowTerrainPopover((s) => !s)}
            title="Layer Opacity & 3D Elevation"
            className={`dw-glass p-1.5 cursor-pointer ${
              showTerrainPopover ? 'border-[#06B6D4]/70 text-[#06B6D4]' : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Map'}
            className="dw-glass p-1.5 text-[var(--text-secondary)] hover:text-white cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Compact Transparency & Terrain Settings Popover */}
        {showTerrainPopover && (
          <div className="dw-glass w-[240px] p-3 space-y-2.5 text-xs shadow-2xl">
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                <span>Layer Opacity</span>
                <span className="text-[#06B6D4] tabular-nums">{Math.round(layerOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                value={layerOpacity}
                onChange={(e) => setLayerOpacity(Number(e.target.value))}
                className="w-full accent-[#06B6D4]"
              />
            </div>

            {is3D && (
              <div className="pt-2 border-t border-[var(--border)] space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                  <span>3D Elevation Relief</span>
                  <span className="text-[#22C55E] tabular-nums">{terrainExaggeration.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3.0}
                  step={0.2}
                  value={terrainExaggeration}
                  onChange={(e) => setTerrainExaggeration(Number(e.target.value))}
                  className="w-full accent-[#22C55E]"
                />
              </div>
            )}

            {selectedAnalysis?.location.bbox && (
              <div className="pt-2 border-t border-[var(--border)] space-y-1">
                <div className="font-mono text-[10px] text-[var(--text-muted)]">Satellite Raster</div>
                <div className="grid grid-cols-4 gap-1">
                  {(['before', 'after', 'mask', 'none'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setRasterMode(m)}
                      className={`py-1 rounded text-[10px] font-mono uppercase cursor-pointer ${
                        rasterMode === m
                          ? 'bg-[#06B6D4] text-[#04191e] font-bold'
                          : 'bg-[var(--background)] text-[var(--text-muted)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Camera Controls (Zoom / Rotate / Compass) */}
        <div className="dw-glass p-1 flex flex-col gap-1">
          <button
            onClick={() => mapRef.current?.zoomIn({ duration: prefersReducedMotion() ? 0 : 220 })}
            title="Zoom In"
            className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-white cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => mapRef.current?.zoomOut({ duration: prefersReducedMotion() ? 0 : 220 })}
            title="Zoom Out"
            className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-white cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <div className="h-px bg-[var(--border)] my-0.5" />
          <button
            onClick={() =>
              mapRef.current?.easeTo({
                bearing: (mapRef.current?.getBearing() || 0) - 25,
                duration: prefersReducedMotion() ? 0 : 280,
              })
            }
            title="Rotate Left"
            className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() =>
              mapRef.current?.easeTo({
                bearing: (mapRef.current?.getBearing() || 0) + 25,
                duration: prefersReducedMotion() ? 0 : 280,
              })
            }
            title="Rotate Right"
            className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-white cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleResetCamera}
            title="Reset North & Center Basin"
            className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[#06B6D4] cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* FLOATING INTERACTIVE FLOOD MAP LEGEND (Bottom-Left above Timeline) */}
      <div className="absolute left-3 bottom-[106px] sm:bottom-[94px] z-10 w-[238px] max-w-[calc(100%-1.5rem)] dw-glass overflow-hidden">
        <button
          onClick={() => setLegendExpanded((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-[var(--text-primary)] cursor-pointer hover:bg-[var(--surface-hover)]/40"
        >
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F97316]" />
            <span>Flood Map Legend</span>
          </span>
          {legendExpanded ? <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
        </button>

        {legendExpanded && (
          <div className="px-3 pb-2.5 pt-1 border-t border-[var(--border)] space-y-2 text-[11px]">
            {/* Predicted Flood Risk Group */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
                <span>Predicted Risk (Modelled)</span>
                <button
                  onClick={() => toggleLayerKey('predictedRisk')}
                  className="text-[var(--text-secondary)] hover:text-white cursor-pointer"
                  title="Toggle Predicted Flood Risk Layer"
                >
                  {layers.predictedRisk ? <Eye className="w-3 h-3 text-[#22C55E]" /> : <EyeOff className="w-3 h-3" />}
                </button>
              </div>
              <div className={`grid grid-cols-2 gap-x-2 gap-y-1 ${layers.predictedRisk ? '' : 'opacity-40'}`}>
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-3 h-2.5 rounded-xs border border-dashed border-[#22C55E] bg-[#22C55E]/40 shrink-0" />
                  Low risk
                </span>
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-3 h-2.5 rounded-xs border border-dashed border-[#EAB308] bg-[#EAB308]/40 shrink-0" />
                  Moderate
                </span>
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-3 h-2.5 rounded-xs border border-dashed border-[#F97316] bg-[#F97316]/45 shrink-0" />
                  High risk
                </span>
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-3 h-2.5 rounded-xs border border-dashed border-[#DC2626] bg-[#DC2626]/50 shrink-0" />
                  Very high
                </span>
              </div>
            </div>

            {/* Strictly Separated Observation & Historical Layers */}
            <div className="pt-1.5 border-t border-[var(--border)] space-y-1">
              <button
                onClick={() => toggleLayerKey('observedFlood')}
                className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                  layers.observedFlood ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] opacity-55'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span className="w-3 h-2.5 rounded-xs border border-[#67E8F9] bg-[#06B6D4]/55 shrink-0" />
                  <span className="truncate">Observed flood ({georeferencedAnalyses.length})</span>
                </span>
                {layers.observedFlood ? <Eye className="w-3 h-3 text-[#06B6D4] shrink-0" /> : <EyeOff className="w-3 h-3 shrink-0" />}
              </button>

              <button
                onClick={() => toggleLayerKey('historicalExtent')}
                className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                  layers.historicalExtent ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] opacity-55'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span className="w-3 h-2.5 rounded-xs border border-dotted border-[#A855F7] bg-[#A855F7]/25 shrink-0" />
                  <span className="truncate">Historical flood extent</span>
                </span>
                {layers.historicalExtent ? <Eye className="w-3 h-3 text-[#A855F7] shrink-0" /> : <EyeOff className="w-3 h-3 shrink-0" />}
              </button>

              <div className="flex items-center gap-1.5 text-[var(--text-muted)] pt-0.5">
                <span className="w-3 h-2.5 rounded-xs border border-[#64748B] bg-[#64748B]/40 shrink-0" />
                <span>Unavailable data</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM INTERACTIVE TIME-SERIES TIMELINE */}
      <div className="absolute left-3 right-3 bottom-6 z-10 pointer-events-none">
        <div className="pointer-events-auto dw-glass px-3 py-2 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setTimelineTab('rainfall')}
                className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  timelineTab === 'rainfall'
                    ? 'bg-[#0d3b2e] text-white border border-[#22C55E]/50'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CloudRain className="w-3 h-3 text-[#06B6D4]" />
                <span>Rainfall</span>
              </button>
              <button
                onClick={() => {
                  setIsPlayingRain(false);
                  setTimelineTab('satellite');
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  timelineTab === 'satellite'
                    ? 'bg-[#0d3b2e] text-white border border-[#22C55E]/50'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Satellite className="w-3 h-3 text-[#06B6D4]" />
                <span>Satellite ({scenes.length})</span>
              </button>
              <button
                onClick={() => {
                  setIsPlayingRain(false);
                  setTimelineTab('historical');
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  timelineTab === 'historical'
                    ? 'bg-[#0d3b2e] text-white border border-[#22C55E]/50'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Activity className="w-3 h-3 text-[#A855F7]" />
                <span>Historical</span>
              </button>
            </div>

            <div className="hidden md:flex items-center gap-2 text-[10px] font-mono text-[var(--text-muted)]">
              <span>{dataMode === 'demo' ? 'Demonstration Study' : 'Live Feed'}</span>
              <span>·</span>
              <span>Updated {(weather?.retrievedAt || prediction.createdAt).slice(11, 16)} UTC</span>
              <span>·</span>
              <span className="flex items-center gap-1 text-[#06B6D4]">
                <Waves className="w-3 h-3" />
                {river?.glofas.currentDischargeM3s != null
                  ? `${river.glofas.currentDischargeM3s.toFixed(0)} m³/s`
                  : 'River N/A'}
              </span>
            </div>
          </div>

          {timelineTab === 'rainfall' && (
            rainSeries.length > 0 && activeRainStep ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setIsPlayingRain((p) => !p)}
                    className="dw-btn-primary px-2 py-1 text-[11px]"
                    title={isPlayingRain ? 'Pause' : 'Play'}
                  >
                    {isPlayingRain ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span className="hidden sm:inline">{isPlayingRain ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsPlayingRain(false);
                      setRainStepIdx((p) => (p - 1 + rainSeries.length) % rainSeries.length);
                    }}
                    className="dw-btn-secondary p-1"
                    title="Previous Step"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setIsPlayingRain(false);
                      setRainStepIdx((p) => (p + 1) % rainSeries.length);
                    }}
                    className="dw-btn-secondary p-1"
                    title="Next Step"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, rainSeries.length - 1)}
                  value={rainStepIdx}
                  onChange={(e) => {
                    setIsPlayingRain(false);
                    setRainStepIdx(Number(e.target.value));
                  }}
                  className="flex-1 accent-[#06B6D4]"
                />

                <div className="flex items-center gap-2 text-[11px] font-mono shrink-0 tabular-nums">
                  <span className={activeRainStep.isForecast ? 'text-[#06B6D4]' : 'text-[#22C55E]'}>
                    {activeRainStep.isForecast ? 'Forecast' : 'Observed'} {activeRainStep.label}
                  </span>
                  <span className="text-[var(--text-primary)] font-semibold">
                    {activeRainStep.precipitationMm.toFixed(1)} mm/h
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                Rainfall time-series unavailable — no synthetic precipitation animation displayed.
              </div>
            )
          )}

          {timelineTab === 'satellite' && (
            scenes.length > 0 && activeScene ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => {
                      const next = (selectedSceneIdx - 1 + scenes.length) % scenes.length;
                      setSelectedSceneIdx(next);
                      onInspectFeature?.({ kind: 'satellite_scene', scene: scenes[next] });
                    }}
                    className="dw-btn-secondary p-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      const next = (selectedSceneIdx + 1) % scenes.length;
                      setSelectedSceneIdx(next);
                      onInspectFeature?.({ kind: 'satellite_scene', scene: scenes[next] });
                    }}
                    className="dw-btn-secondary p-1"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, scenes.length - 1)}
                  value={selectedSceneIdx}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setSelectedSceneIdx(next);
                    if (scenes[next]) onInspectFeature?.({ kind: 'satellite_scene', scene: scenes[next] });
                  }}
                  className="flex-1 accent-[#06B6D4]"
                />

                <div className="text-[11px] font-mono shrink-0 text-[#06B6D4]">
                  {activeScene.datetime.slice(0, 10)} · {activeScene.sensorType}
                </div>
              </div>
            ) : (
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                No satellite scene footprints available for this area yet.
              </div>
            )
          )}

          {timelineTab === 'historical' && activeHistorical && (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => {
                    const next = (selectedHistIdx - 1 + historicalTimeline.length) % historicalTimeline.length;
                    setSelectedHistIdx(next);
                    if (historicalTimeline[next]?.analysisId) {
                      onSelectAnalysisId?.(historicalTimeline[next].analysisId);
                    }
                  }}
                  className="dw-btn-secondary p-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    const next = (selectedHistIdx + 1) % historicalTimeline.length;
                    setSelectedHistIdx(next);
                    if (historicalTimeline[next]?.analysisId) {
                      onSelectAnalysisId?.(historicalTimeline[next].analysisId);
                    }
                  }}
                  className="dw-btn-secondary p-1"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, historicalTimeline.length - 1)}
                value={selectedHistIdx}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSelectedHistIdx(next);
                  if (historicalTimeline[next]?.analysisId) {
                    onSelectAnalysisId?.(historicalTimeline[next].analysisId);
                  }
                }}
                className="flex-1 accent-[#A855F7]"
              />

              <div className="text-[11px] font-mono shrink-0 text-[#C084FC] tabular-nums">
                {activeHistorical.date} ·{' '}
                {activeHistorical.floodedKm2 != null
                  ? `${activeHistorical.floodedKm2.toFixed(1)} km²`
                  : `${activeHistorical.floodedPct.toFixed(1)}%`}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
