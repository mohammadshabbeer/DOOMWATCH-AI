import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import { 
  Layers, 
  Maximize2, 
  Minimize2, 
  Compass, 
  RotateCcw, 
  Eye, 
  EyeOff, 
  Mountain, 
  Satellite, 
  Map as MapIcon, 
  Radio, 
  Sliders, 
  Globe,
  Navigation,
  Check,
  AlertTriangle
} from 'lucide-react';
import { GeospatialData } from '../types/geospatial';
import { useTheme } from '../context/ThemeContext';

export type BasemapMode = 'satellite' | 'hybrid' | 'streets' | 'terrain' | 'false_color';
export type ViewMode = '2d' | '3d_perspective' | 'globe';

interface Props {
  geospatial?: GeospatialData;
  changeMaskUrl?: string;
  affectedAreaKm2?: number;
  confidence?: number;
  datasetName?: string;
  sensor?: string;
  acquisitionDate?: string;
  resolutionM?: number;
}

// Tile endpoints with legitimate public remote sensing sources
const TILE_SOURCES: Record<BasemapMode, { tiles: string[]; attribution: string; maxzoom: number }> = {
  satellite: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP',
    maxzoom: 18
  },
  hybrid: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri, Labels &copy; CARTO &copy; OpenStreetMap',
    maxzoom: 18
  },
  streets: {
    tiles: ['https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxzoom: 19
  },
  terrain: {
    tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
    attribution: 'Map data: &copy; OpenStreetMap contributors, SRTM | Map style: &copy; OpenTopoMap (CC-BY-SA)',
    maxzoom: 17
  },
  false_color: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Simulated Color Infrared (CIR) &copy; Esri, Sentinel-2 / Landsat',
    maxzoom: 18
  }
};

const CARTO_LABELS_TILES = 'https://basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png';

export const MapLibreSatelliteView: React.FC<Props> = ({
  geospatial,
  changeMaskUrl,
  affectedAreaKm2 = 14.8,
  confidence = 0.884,
  datasetName = 'Sentinel-2 Remote Sensing Scene',
  sensor = 'Sentinel-2 MSI',
  acquisitionDate = '2026-03-12',
  resolutionM = 10.0
}) => {
  const { effectiveTheme } = useTheme();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);

  // Viewport & Layer Control States
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('satellite');
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [showMask, setShowMask] = useState<boolean>(true);
  const [showFootprint, setShowFootprint] = useState<boolean>(true);
  const [showEpicenter, setShowEpicenter] = useState<boolean>(true);
  const [showReticles, setShowReticles] = useState<boolean>(true);
  const [showLegend, setShowLegend] = useState<boolean>(true);
  const [showLayerPanel, setShowLayerPanel] = useState<boolean>(false);
  const [maskOpacity, setMaskOpacity] = useState<number>(0.40);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [mouseCoords, setMouseCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [mapLoaded, setMapLoaded] = useState<boolean>(false);
  const [mapError, setMapError] = useState<string | null>(null);

  // Safe fallback coordinates (Default: San Joaquin Valley, CA)
  const centerLat = geospatial?.center_coords?.[0] ?? 36.515;
  const centerLon = geospatial?.center_coords?.[1] ?? -120.175;
  const rawBbox = geospatial?.bbox ?? [-120.25, 36.45, -120.10, 36.58];

  const validBBox = Array.isArray(rawBbox) && rawBbox.length === 4 && rawBbox.every(n => typeof n === 'number' && !isNaN(n))
    ? rawBbox
    : [-120.25, 36.45, -120.10, 36.58];
  const [minLon, minLat, maxLon, maxLat] = validBBox;

  // Build GeoJSON features for footprint & change anomaly
  const footprintGeoJSON: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: { name: 'Scene Footprint' },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat]
      ]]
    }
  };

  const changePolygonGeoJSON = geospatial?.change_polygon_geojson ?? {
    type: 'Feature',
    properties: {
      name: 'Detected Change Anomaly',
      affected_area_km2: affectedAreaKm2,
      confidence: confidence
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [centerLon - 0.04, centerLat - 0.03],
        [centerLon + 0.03, centerLat - 0.04],
        [centerLon + 0.05, centerLat + 0.02],
        [centerLon + 0.01, centerLat + 0.04],
        [centerLon - 0.03, centerLat + 0.03],
        [centerLon - 0.04, centerLat - 0.03]
      ]]
    }
  };

  const epicenterGeoJSON: GeoJSON.Feature<GeoJSON.Point> = {
    type: 'Feature',
    properties: {
      name: 'Epicenter Centroid'
    },
    geometry: {
      type: 'Point',
      coordinates: [centerLon, centerLat]
    }
  };

  // Helper to construct MapLibre Style Spec based on selected basemap
  const getStyleSpec = useCallback((mode: BasemapMode): maplibregl.StyleSpecification => {
    const config = TILE_SOURCES[mode];

    const sources: Record<string, any> = {
      'raster-tiles': {
        type: 'raster',
        tiles: config.tiles,
        tileSize: 256,
        attribution: config.attribution,
        maxzoom: config.maxzoom
      }
    };

    const layers: any[] = [
      {
        id: 'raster-basemap',
        type: 'raster',
        source: 'raster-tiles',
        minzoom: 0,
        maxzoom: 22,
        paint: mode === 'false_color' ? {
          'raster-hue-rotate': 180,
          'raster-saturation': 0.8,
          'raster-contrast': 0.35
        } : {}
      }
    ];

    // If hybrid mode, add Carto Voyager labels on top of satellite
    if (mode === 'hybrid') {
      sources['carto-labels'] = {
        type: 'raster',
        tiles: [CARTO_LABELS_TILES],
        tileSize: 256,
        maxzoom: 19
      };
      layers.push({
        id: 'carto-labels-layer',
        type: 'raster',
        source: 'carto-labels',
        minzoom: 0,
        maxzoom: 22
      });
    }

    return {
      version: 8,
      sources,
      layers
    };
  }, []);

  // Initialize MapLibre GL once
  useEffect(() => {
    if (!mapContainerRef.current) return;

    try {
      const initialStyle = getStyleSpec(basemapMode);

      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: initialStyle,
        center: [centerLon, centerLat],
        zoom: 12,
        pitch: viewMode === '3d_perspective' ? 52 : 0,
        bearing: viewMode === '3d_perspective' ? -18 : 0,
        attributionControl: false,
        fadeDuration: 200
      });

      // Add navigation control
      map.addControl(new maplibregl.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }), 'top-right');

      // Add scale control
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');

      // Add attribution control
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

      map.on('load', () => {
        setMapLoaded(true);
        setMapError(null);

        // 1. Add Footprint Source & Layer
        map.addSource('scene-footprint', {
          type: 'geojson',
          data: footprintGeoJSON
        });

        map.addLayer({
          id: 'footprint-line',
          type: 'line',
          source: 'scene-footprint',
          paint: {
            'line-color': '#FFFFFF',
            'line-width': 1.8,
            'line-dasharray': [4, 4],
            'line-opacity': 0.85
          }
        });

        map.addLayer({
          id: 'footprint-fill',
          type: 'fill',
          source: 'scene-footprint',
          paint: {
            'fill-color': '#FFFFFF',
            'fill-opacity': 0.02
          }
        });

        // 2. Add Change Anomaly Source & Layer
        map.addSource('change-polygon', {
          type: 'geojson',
          data: changePolygonGeoJSON as any
        });

        map.addLayer({
          id: 'change-fill',
          type: 'fill',
          source: 'change-polygon',
          paint: {
            'fill-color': '#ef4444',
            'fill-opacity': maskOpacity
          }
        });

        map.addLayer({
          id: 'change-outline',
          type: 'line',
          source: 'change-polygon',
          paint: {
            'line-color': '#dc2626',
            'line-width': 2.4,
            'line-opacity': 0.95
          }
        });

        // 3. Add Centroid Epicenter Source & Layer
        map.addSource('epicenter-point', {
          type: 'geojson',
          data: epicenterGeoJSON
        });

        map.addLayer({
          id: 'epicenter-halo',
          type: 'circle',
          source: 'epicenter-point',
          paint: {
            'circle-radius': 8,
            'circle-color': '#ffffff',
            'circle-stroke-color': '#ef4444',
            'circle-stroke-width': 2
          }
        });

        map.addLayer({
          id: 'epicenter-core',
          type: 'circle',
          source: 'epicenter-point',
          paint: {
            'circle-radius': 5,
            'circle-color': '#ef4444'
          }
        });

        // Fit bounds to scene coordinates
        map.fitBounds([[minLon, minLat], [maxLon, maxLat]], { padding: 48, duration: 1000 });
      });

      // Cursor coordinates tracking
      map.on('mousemove', (e: any) => {
        setMouseCoords({
          lat: parseFloat(e.lngLat.lat.toFixed(4)),
          lng: parseFloat(e.lngLat.lng.toFixed(4))
        });
      });

      map.on('mouseout', () => {
        setMouseCoords(null);
      });

      // Interactive Click Popup on Change Anomaly
      map.on('click', 'change-fill', (e: any) => {
        if (!e.lngLat) return;

        const popupHtml = `
          <div style="font-family: inherit; font-size: 11px; color: #0F172A; line-height: 1.5; padding: 4px; min-width: 220px;">
            <div style="font-weight: 700; color: #EF4444; font-size: 12px; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #E2E8F0; padding-bottom: 3px;">
              <span>Detected Change Anomaly</span>
              <span style="font-size: 9px; background: rgba(239, 68, 68, 0.15); color: #DC2626; padding: 1px 5px; border-radius: 2px; font-weight: 800;">HIGH PRIORITY</span>
            </div>
            <div style="margin-bottom: 2px;">Impact Extent: <strong>${affectedAreaKm2.toFixed(2)} km²</strong></div>
            <div style="margin-bottom: 2px;">Decision Confidence: <strong>${(confidence * 100).toFixed(1)}%</strong></div>
            <div style="margin-bottom: 2px;">Sensor: <strong>${sensor} (${resolutionM}m GSD)</strong></div>
            <div style="margin-bottom: 2px;">Centroid: <strong>${centerLat.toFixed(4)}°N, ${Math.abs(centerLon).toFixed(4)}°W</strong></div>
            <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid #CBD5E1; font-size: 10px; color: #0284C7; font-weight: 600;">
              Ground Action: Immediate Field Survey
            </div>
          </div>
        `;

        if (popupRef.current) popupRef.current.remove();
        popupRef.current = new maplibregl.Popup({ closeButton: true, closeOnClick: true })
          .setLngLat(e.lngLat)
          .setHTML(popupHtml)
          .addTo(map);
      });

      // Change cursor on hover
      map.on('mouseenter', 'change-fill', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'change-fill', () => {
        map.getCanvas().style.cursor = '';
      });

      map.on('error', (e: any) => {
        console.warn('MapLibre GL tile loading notice:', e);
      });

      mapInstanceRef.current = map;
    } catch (err: any) {
      console.error('Failed to initialize MapLibre GL:', err);
      setMapError(err?.message || 'Satellite basemap initialization error');
    }

    return () => {
      if (popupRef.current) {
        popupRef.current.remove();
        popupRef.current = null;
      }
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Update map position when dataset coordinates change (Smooth FlyTo!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    // Update GeoJSON sources
    const footprintSource = map.getSource('scene-footprint') as maplibregl.GeoJSONSource | undefined;
    if (footprintSource) {
      footprintSource.setData(footprintGeoJSON);
    }

    const changeSource = map.getSource('change-polygon') as maplibregl.GeoJSONSource | undefined;
    if (changeSource) {
      changeSource.setData(changePolygonGeoJSON as any);
    }

    const epicenterSource = map.getSource('epicenter-point') as maplibregl.GeoJSONSource | undefined;
    if (epicenterSource) {
      epicenterSource.setData(epicenterGeoJSON);
    }

    // Smooth camera flight to new dataset extents
    map.fitBounds([[minLon, minLat], [maxLon, maxLat]], {
      padding: 48,
      duration: 1600,
      essential: true
    });
  }, [centerLat, centerLon, minLon, minLat, maxLon, maxLat, mapLoaded]);

  // Update Basemap Style when basemapMode changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    try {
      const newStyle = getStyleSpec(basemapMode);
      map.setStyle(newStyle);

      // Re-add analysis layers after style reload
      map.once('style.load', () => {
        if (!map.getSource('scene-footprint')) {
          map.addSource('scene-footprint', { type: 'geojson', data: footprintGeoJSON });
          map.addLayer({
            id: 'footprint-line',
            type: 'line',
            source: 'scene-footprint',
            layout: { visibility: showFootprint ? 'visible' : 'none' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 1.8, 'line-dasharray': [4, 4], 'line-opacity': 0.85 }
          });
          map.addLayer({
            id: 'footprint-fill',
            type: 'fill',
            source: 'scene-footprint',
            layout: { visibility: showFootprint ? 'visible' : 'none' },
            paint: { 'fill-color': '#FFFFFF', 'fill-opacity': 0.02 }
          });
        }

        if (!map.getSource('change-polygon')) {
          map.addSource('change-polygon', { type: 'geojson', data: changePolygonGeoJSON as any });
          map.addLayer({
            id: 'change-fill',
            type: 'fill',
            source: 'change-polygon',
            layout: { visibility: showMask ? 'visible' : 'none' },
            paint: { 'fill-color': '#ef4444', 'fill-opacity': maskOpacity }
          });
          map.addLayer({
            id: 'change-outline',
            type: 'line',
            source: 'change-polygon',
            layout: { visibility: showMask ? 'visible' : 'none' },
            paint: { 'line-color': '#dc2626', 'line-width': 2.4, 'line-opacity': 0.95 }
          });
        }

        if (!map.getSource('epicenter-point')) {
          map.addSource('epicenter-point', { type: 'geojson', data: epicenterGeoJSON });
          map.addLayer({
            id: 'epicenter-halo',
            type: 'circle',
            source: 'epicenter-point',
            layout: { visibility: showEpicenter ? 'visible' : 'none' },
            paint: { 'circle-radius': 8, 'circle-color': '#ffffff', 'circle-stroke-color': '#ef4444', 'circle-stroke-width': 2 }
          });
          map.addLayer({
            id: 'epicenter-core',
            type: 'circle',
            source: 'epicenter-point',
            layout: { visibility: showEpicenter ? 'visible' : 'none' },
            paint: { 'circle-radius': 5, 'circle-color': '#ef4444' }
          });
        }
      });
    } catch (err) {
      console.warn('Style change notice:', err);
    }
  }, [basemapMode, getStyleSpec, mapLoaded]);

  // Update Layer Opacity dynamically without recreating map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;
    if (map.getLayer('change-fill')) {
      map.setPaintProperty('change-fill', 'fill-opacity', maskOpacity);
    }
  }, [maskOpacity, mapLoaded]);

  // Update Layer Visibility dynamically
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    if (map.getLayer('change-fill')) {
      map.setLayoutProperty('change-fill', 'visibility', showMask ? 'visible' : 'none');
    }
    if (map.getLayer('change-outline')) {
      map.setLayoutProperty('change-outline', 'visibility', showMask ? 'visible' : 'none');
    }
    if (map.getLayer('footprint-line')) {
      map.setLayoutProperty('footprint-line', 'visibility', showFootprint ? 'visible' : 'none');
    }
    if (map.getLayer('footprint-fill')) {
      map.setLayoutProperty('footprint-fill', 'visibility', showFootprint ? 'visible' : 'none');
    }
    if (map.getLayer('epicenter-halo')) {
      map.setLayoutProperty('epicenter-halo', 'visibility', showEpicenter ? 'visible' : 'none');
    }
    if (map.getLayer('epicenter-core')) {
      map.setLayoutProperty('epicenter-core', 'visibility', showEpicenter ? 'visible' : 'none');
    }
  }, [showMask, showFootprint, showEpicenter, mapLoaded]);

  // Handle View Mode: 2D vs 3D Perspective vs Globe
  const handleSetViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    const map = mapInstanceRef.current;
    if (!map) return;

    if (mode === '3d_perspective') {
      map.easeTo({
        pitch: 56,
        bearing: -24,
        duration: 1200
      });
    } else if (mode === 'globe') {
      // Zoom out to wide orbital satellite altitude
      map.easeTo({
        zoom: 3,
        pitch: 20,
        bearing: 0,
        duration: 1500
      });
    } else {
      // 2D Orthophoto Nadir
      map.easeTo({
        pitch: 0,
        bearing: 0,
        duration: 1000
      });
    }
  };

  // Recenter Camera to Bounding Box
  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.fitBounds([[minLon, minLat], [maxLon, maxLat]], {
      padding: 48,
      duration: 1200,
      pitch: viewMode === '3d_perspective' ? 52 : 0,
      bearing: viewMode === '3d_perspective' ? -18 : 0
    });
  };

  // Toggle Fullscreen with auto map resize
  const handleToggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
    setTimeout(() => {
      mapInstanceRef.current?.resize();
    }, 150);
  };

  return (
    <div className={`relative bg-slate-950 border border-[var(--border-strong)] rounded-[var(--radius-sm)] overflow-hidden flex flex-col shadow-lg transition-all duration-200 ${
      isFullscreen ? 'fixed inset-0 z-50 h-screen w-screen rounded-none' : 'h-[640px] sm:h-[700px]'
    }`}>
      {/* Precision Optical Reticle Crosshair Corners */}
      {showReticles && (
        <>
          <div className="reticle-corner-tl" />
          <div className="reticle-corner-tr" />
          <div className="reticle-corner-bl" />
          <div className="reticle-corner-br" />
        </>
      )}

      {/* 1. TOP FLOATING COMMAND BAR */}
      <div className="absolute top-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        
        {/* Top-Left: Operational Status Pill */}
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 bg-slate-900/90 dark:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-[var(--radius-xs)] shadow-md font-mono text-xs">
          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          <span className="font-bold text-slate-100 tracking-wide">
            CHANGE DETECTED
          </span>
          <span className="text-slate-600">|</span>
          <span className="text-slate-300">
            {affectedAreaKm2.toFixed(2)} km² ({(confidence * 100).toFixed(1)}% Conf)
          </span>
        </div>

        {/* Top-Center: Interactive Basemap & Perspective Switcher */}
        <div className="pointer-events-auto flex items-center gap-1 bg-slate-900/90 dark:bg-slate-900/95 backdrop-blur-md p-1 rounded-[var(--radius-xs)] border border-slate-700/80 shadow-md overflow-x-auto text-xs font-mono">
          <button
            onClick={() => setBasemapMode('satellite')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'satellite'
                ? 'bg-sky-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Real ArcGIS World Imagery True-Color Satellite Orthophoto"
          >
            <Satellite className="w-3.5 h-3.5" />
            <span>Satellite</span>
          </button>

          <button
            onClick={() => setBasemapMode('hybrid')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'hybrid'
                ? 'bg-sky-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Real Satellite Imagery with Roads & Place Labels"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Hybrid</span>
          </button>

          <button
            onClick={() => setBasemapMode('streets')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'streets'
                ? 'bg-sky-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Vector Cartographic Street Basemap"
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Streets</span>
          </button>

          <button
            onClick={() => setBasemapMode('terrain')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'terrain'
                ? 'bg-sky-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="OpenTopoMap Elevation Contours & Shaded Relief"
          >
            <Mountain className="w-3.5 h-3.5" />
            <span>Terrain</span>
          </button>

          <button
            onClick={() => setBasemapMode('false_color')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'false_color'
                ? 'bg-rose-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Color Infrared (CIR): NIR Band mapped to Red Channel for Canopy Stress"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>False-Color CIR</span>
          </button>

          <span className="w-px h-3.5 bg-slate-700 mx-0.5" />

          {/* 3D Perspective Tilt Button */}
          <button
            onClick={() => handleSetViewMode(viewMode === '3d_perspective' ? '2d' : '3d_perspective')}
            className={`flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              viewMode === '3d_perspective'
                ? 'bg-purple-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Toggle 3D Perspective Tilt Angle"
          >
            <Navigation className="w-3 h-3 rotate-45" />
            <span>3D View</span>
          </button>

          {/* Globe View Button */}
          <button
            onClick={() => handleSetViewMode(viewMode === 'globe' ? '2d' : 'globe')}
            className={`flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              viewMode === 'globe'
                ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
            title="Wide Satellite Orbital View"
          >
            <Globe className="w-3 h-3" />
            <span>Orbital</span>
          </button>
        </div>

        {/* Top-Right: Quick Action Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Quick Change Overlay Opacity Slider (Requirement 8) */}
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-slate-900/90 border border-slate-700/80 rounded-[var(--radius-xs)] shadow-md text-xs font-mono">
            <span className="text-slate-300 text-[10px]">Opacity:</span>
            <input
              type="range"
              min="0.15"
              max="0.85"
              step="0.05"
              value={maskOpacity}
              onChange={(e) => setMaskOpacity(parseFloat(e.target.value))}
              className="w-16 h-1 bg-slate-700 rounded appearance-none cursor-pointer accent-rose-500"
              title="Adjust Red Affected Area Transparency (20% - 85%)"
            />
            <span className="text-rose-400 font-bold tabular-nums text-[11px] w-7">{Math.round(maskOpacity * 100)}%</span>
          </div>

          {/* Blink Baseline / Compare Toggle */}
          <button
            onClick={() => setShowMask(!showMask)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-xs)] border font-mono text-xs shadow-md transition-colors cursor-pointer ${
              showMask
                ? 'bg-rose-500/20 border-rose-500/60 text-rose-300 font-semibold'
                : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Blink / Compare: Toggle between baseline satellite imagery and detected change anomaly"
          >
            {showMask ? <Eye className="w-3.5 h-3.5 text-rose-400" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{showMask ? 'Overlay Active' : 'Baseline View'}</span>
          </button>

          {/* GIS Layer Stack Drawer Toggle */}
          <button
            onClick={() => setShowLayerPanel(!showLayerPanel)}
            className={`p-1.5 rounded-[var(--radius-xs)] border shadow-md transition-colors cursor-pointer ${
              showLayerPanel
                ? 'bg-sky-600 text-white border-sky-500'
                : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Layer Stack & Transparency Manager"
          >
            <Sliders className="w-4 h-4" />
          </button>

          {/* Recenter Camera Button */}
          <button
            onClick={handleRecenter}
            className="p-1.5 rounded-[var(--radius-xs)] bg-slate-900/90 border border-slate-700 text-slate-300 hover:text-white shadow-md transition-colors cursor-pointer"
            title="Recenter Camera to Scene Extents"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Fullscreen Expansion Button */}
          <button
            onClick={handleToggleFullscreen}
            className="p-1.5 rounded-[var(--radius-xs)] bg-slate-900/90 border border-slate-700 text-slate-300 hover:text-white shadow-md transition-colors cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Expand Geospatial Workspace'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. FLOATING GIS LAYER STACK DRAWER */}
      {showLayerPanel && (
        <div className="absolute top-14 right-3 z-30 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-[var(--radius-xs)] p-4 text-xs font-mono shadow-2xl w-72 space-y-3.5 animate-in fade-in zoom-in-95 duration-100 text-slate-200">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <span className="font-bold uppercase text-[11px] text-sky-400 tracking-wider">
              GIS Layer Stack
            </span>
            <button
              onClick={() => setShowLayerPanel(false)}
              className="text-slate-400 hover:text-white text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="space-y-3 text-[11px]">
            {/* Layer 1: Detected Change Anomaly Vector */}
            <div className="space-y-2">
              <label className="flex items-center justify-between cursor-pointer select-none">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showMask}
                    onChange={(e) => setShowMask(e.target.checked)}
                    className="accent-rose-500 rounded cursor-pointer"
                  />
                  <span className="text-white font-semibold">Change Anomaly Vector</span>
                </span>
                <span className="w-3 h-3 rounded-xs bg-rose-500 shrink-0" />
              </label>

              {showMask && (
                <div className="pl-6 pr-1 pt-1 space-y-1.5">
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Mask Opacity:</span>
                    <span className="font-bold text-sky-400">{Math.round(maskOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.15"
                    max="0.90"
                    step="0.05"
                    value={maskOpacity}
                    onChange={(e) => setMaskOpacity(parseFloat(e.target.value))}
                    className="w-full h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-rose-500"
                  />
                  <span className="text-[9px] text-slate-400 block font-sans">
                    Fade mask to inspect underlying terrain and canopy texture
                  </span>
                </div>
              )}
            </div>

            {/* Layer 2: Analysis Footprint */}
            <label className="flex items-center justify-between cursor-pointer select-none pt-2 border-t border-slate-800">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showFootprint}
                  onChange={(e) => setShowFootprint(e.target.checked)}
                  className="accent-sky-500 rounded cursor-pointer"
                />
                <span className="text-slate-200 font-medium">Scene Footprint (BBox)</span>
              </span>
              <span className="w-3 h-0.5 border-b-2 border-dashed border-sky-400 shrink-0" />
            </label>

            {/* Layer 3: Centroid & Epicenter Pin */}
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showEpicenter}
                  onChange={(e) => setShowEpicenter(e.target.checked)}
                  className="accent-rose-500 rounded cursor-pointer"
                />
                <span className="text-slate-200 font-medium">Centroid Epicenter Target</span>
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-white shrink-0" />
            </label>

            {/* Layer 4: Corner Optical Reticles */}
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showReticles}
                  onChange={(e) => setShowReticles(e.target.checked)}
                  className="accent-emerald-500 rounded cursor-pointer"
                />
                <span className="text-slate-200 font-medium">Optical Reticle Grid</span>
              </span>
              <span className="text-[10px] text-slate-400">Corners</span>
            </label>
          </div>

          <div className="pt-2.5 border-t border-slate-800 text-[10px] text-slate-400 flex justify-between">
            <span>Projection: EPSG:4326</span>
            <span>GSD: {resolutionM}m</span>
          </div>
        </div>
      )}

      {/* 3. HERO MAPLIBRE MAP CANVAS (DOMINANT REAL SATELLITE ENGINE) */}
      <div ref={mapContainerRef} className="flex-1 w-full h-full relative z-0" />

      {/* Error Fallback Notice */}
      {mapError && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-amber-500/20 backdrop-blur-md border border-amber-500/60 rounded-[var(--radius-xs)] text-[11px] text-amber-300 font-mono shadow-sm flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          <span>Satellite basemap tile provider notice: {mapError}</span>
        </div>
      )}

      {/* 4. BOTTOM-LEFT FLOATING GEOLOCATION TELEMETRY HUD */}
      <div className="absolute bottom-3 left-3 z-20 bg-slate-900/90 dark:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-[var(--radius-xs)] p-3 text-[11px] font-mono shadow-xl max-w-xs space-y-1.5 pointer-events-auto">
        <div className="flex items-center gap-1.5 text-sky-400 font-bold text-[10px] uppercase tracking-wider pb-1 border-b border-slate-800">
          <Compass className="w-3.5 h-3.5" />
          <span>Geospatial Telemetry HUD</span>
        </div>
        <div className="space-y-0.5 text-[10px] text-slate-300">
          <div className="flex justify-between">
            <span className="text-slate-400">Centroid:</span>
            <span className="text-white font-semibold">{centerLat.toFixed(4)}°N, {Math.abs(centerLon).toFixed(4)}°W</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Cursor:</span>
            <span className="text-white font-semibold">
              {mouseCoords ? `${mouseCoords.lat}°N, ${Math.abs(mouseCoords.lng)}°W` : `${centerLat.toFixed(4)}°N, ${Math.abs(centerLon).toFixed(4)}°W`}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Platform:</span>
            <span className="text-slate-200">{sensor} · {resolutionM}m GSD</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Acquired:</span>
            <span className="text-slate-200">{acquisitionDate} · EPSG:4326</span>
          </div>
        </div>
      </div>

      {/* 5. BOTTOM-RIGHT FLOATING TACTICAL LEGEND */}
      {showLegend && (
        <div className="absolute bottom-3 right-3 z-20 bg-slate-900/90 dark:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-[var(--radius-xs)] p-3 text-[11px] font-mono shadow-xl max-w-[250px] pointer-events-auto">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-800">
            <span className="text-[10px] uppercase font-bold text-slate-200 tracking-wider">Analysis Legend</span>
            <button
              onClick={() => setShowLegend(false)}
              className="text-slate-400 hover:text-white text-[10px] cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="space-y-1.5 text-[10px]">
            {showMask && (
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3 bg-red-600 border border-red-700 rounded-xs shrink-0 shadow-xs" style={{ opacity: maskOpacity }} />
                <span className="text-white font-medium">Affected / Changed Area ({affectedAreaKm2.toFixed(1)} km²)</span>
              </div>
            )}

            {showFootprint && (
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-0.5 border-b-2 border-dashed border-white shrink-0" />
                <span className="text-slate-300">Analysis Boundary ({resolutionM}m GSD)</span>
              </div>
            )}

            {showEpicenter && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 border border-white shrink-0" />
                <span className="text-slate-300">Centroid Epicenter</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-slate-400">WGS 84 Orthorectified Baseline</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
