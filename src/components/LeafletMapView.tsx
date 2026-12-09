import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { 
  Layers, 
  Maximize2, 
  Minimize2, 
  Compass, 
  MapPin, 
  RotateCcw, 
  Eye, 
  EyeOff, 
  Mountain, 
  Satellite, 
  Map, 
  Radio, 
  Sliders, 
  Info, 
  Crosshair, 
  AlertTriangle,
  CheckCircle2
} from 'lucide-react';
import { GeospatialData } from '../types/geospatial';
import { useTheme } from '../context/ThemeContext';

export type BasemapMode = 'satellite' | 'hybrid' | 'normal' | 'terrain' | 'false_color';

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

export const LeafletMapView: React.FC<Props> = ({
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
  const mapInstanceRef = useRef<L.Map | null>(null);

  // Viewport & GIS Layer States
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('hybrid');
  const [showMask, setShowMask] = useState<boolean>(true);
  const [showFootprint, setShowFootprint] = useState<boolean>(true);
  const [showEpicenter, setShowEpicenter] = useState<boolean>(true);
  const [showReticles, setShowReticles] = useState<boolean>(true);
  const [showLegend, setShowLegend] = useState<boolean>(true);
  const [showLayerPanel, setShowLayerPanel] = useState<boolean>(false);
  const [maskOpacity, setMaskOpacity] = useState<number>(0.52);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [mouseCoords, setMouseCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Safe fallback coordinates (Default: San Joaquin Valley, CA)
  const centerLat = geospatial?.center_coords?.[0] ?? 36.515;
  const centerLon = geospatial?.center_coords?.[1] ?? -120.175;
  const rawBbox = geospatial?.bbox ?? [-120.25, 36.45, -120.10, 36.58];

  const validBBox = Array.isArray(rawBbox) && rawBbox.length === 4 && rawBbox.every(n => typeof n === 'number' && !isNaN(n))
    ? rawBbox
    : [-120.25, 36.45, -120.10, 36.58];
  const [minLon, minLat, maxLon, maxLat] = validBBox;
  const bboxBounds: L.LatLngBoundsExpression = [
    [minLat, minLon],
    [maxLat, maxLon]
  ];

  // Invalidate map size whenever fullscreen toggles or window resizes
  useEffect(() => {
    const timer = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [isFullscreen]);

  // Initialize and update Leaflet map instance
  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Clean up previous map instance
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }
    if ((mapContainerRef.current as any)._leaflet_id) {
      (mapContainerRef.current as any)._leaflet_id = null;
    }

    try {
      const map = L.map(mapContainerRef.current, {
        center: [centerLat, centerLon],
        zoom: 12,
        zoomControl: false,
        attributionControl: false,
        wheelDebounceTime: 40,
        wheelPxPerZoomLevel: 60
      });

      // Add Zoom control in top-right area
      L.control.zoom({ position: 'topright' }).addTo(map);

      // Metric Scale control bottom-left
      L.control.scale({ imperial: false, position: 'bottomleft', maxWidth: 110 }).addTo(map);

      // Define Basemap Tile Layers
      let activeTileLayer: L.TileLayer;
      let labelOverlayLayer: L.TileLayer | null = null;

      if (basemapMode === 'satellite') {
        // High-resolution Orthophoto Satellite
        activeTileLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          { maxZoom: 18 }
        );
      } else if (basemapMode === 'hybrid') {
        // Orthophoto Satellite + Carto Voyager Labels & Administrative Boundaries
        activeTileLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          { maxZoom: 18 }
        );
        labelOverlayLayer = L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
          { maxZoom: 19 }
        );
      } else if (basemapMode === 'terrain') {
        // Topographic Hillshade & Contour Elevation
        activeTileLayer = L.tileLayer(
          'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
          { maxZoom: 17 }
        );
      } else if (basemapMode === 'false_color') {
        // Multi-Spectral Color Infrared (CIR Simulation: NIR Band to Red Channel)
        activeTileLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 18,
            className: 'false-color-infrared-tile'
          }
        );
      } else {
        // Standard Cartographic Vector Basemap
        activeTileLayer = L.tileLayer(
          effectiveTheme === 'dark'
            ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
            : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
          { maxZoom: 19 }
        );
      }

      activeTileLayer.addTo(map);
      if (labelOverlayLayer) {
        labelOverlayLayer.addTo(map);
      }

      // 1. Scene Bounding Box Footprint Polygon (Cyan dashed perimeter)
      if (showFootprint) {
        L.rectangle(bboxBounds, {
          color: '#38bdf8',
          weight: 1.8,
          dashArray: '5, 5',
          fillColor: '#38bdf8',
          fillOpacity: 0.03
        }).addTo(map);
      }

      // 2. Detected Change Polygon (Precise red anomaly layer with dynamic transparency)
      const polyCoords = geospatial?.change_polygon_geojson?.geometry?.coordinates?.[0];
      if (showMask && Array.isArray(polyCoords) && polyCoords.length > 2) {
        const latLngs: [number, number][] = polyCoords.map(([lon, lat]) => [lat, lon]);

        const changePolygon = L.polygon(latLngs, {
          color: '#ef4444',
          weight: 2.2,
          opacity: 0.95,
          fillColor: '#dc2626',
          fillOpacity: maskOpacity
        }).addTo(map);

        changePolygon.bindTooltip(
          `<div style="font-family: inherit; font-size: 11px; padding: 2px;"><strong>Detected Anomaly</strong>: ${affectedAreaKm2.toFixed(2)} km² · ${(confidence * 100).toFixed(1)}% Conf</div>`,
          { sticky: true, opacity: 0.95 }
        );

        const popupHtml = `
          <div style="font-family: inherit; font-size: 11px; color: ${effectiveTheme === 'dark' ? '#F8FAFC' : '#0F172A'}; line-height: 1.5; padding: 4px; min-width: 220px;">
            <div style="font-weight: 700; color: #EF4444; font-size: 12px; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #E2E8F0; padding-bottom: 3px;">
              <span>Detected Change Anomaly</span>
              <span style="font-size: 10px; background: rgba(239, 68, 68, 0.15); color: #DC2626; padding: 1px 4px; border-radius: 2px;">HIGH PRIORITY</span>
            </div>
            <div style="margin-bottom: 2px;">Impact Extent: <strong>${affectedAreaKm2.toFixed(2)} km²</strong></div>
            <div style="margin-bottom: 2px;">Decision Confidence: <strong>${(confidence * 100).toFixed(1)}%</strong></div>
            <div style="margin-bottom: 2px;">Datum: <strong>EPSG:4326 (WGS 84)</strong></div>
            <div style="margin-bottom: 2px;">Centroid: <strong>${centerLat.toFixed(4)}°N, ${Math.abs(centerLon).toFixed(4)}°W</strong></div>
            <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid #94A3B8; font-size: 10px; color: #0284C7; font-weight: 600;">
              Directive: Immediate Field Inspection
            </div>
          </div>
        `;

        changePolygon.bindPopup(popupHtml);

        // Center marker for obvious epicenter identification
        if (showEpicenter) {
          const epicenterMarker = L.circleMarker([centerLat, centerLon], {
            radius: 6,
            color: '#ffffff',
            weight: 2,
            fillColor: '#ef4444',
            fillOpacity: 1.0
          }).addTo(map);

          epicenterMarker.bindPopup(popupHtml);
        }
      }

      // Track cursor coordinates
      map.on('mousemove', (e) => {
        setMouseCoords({
          lat: parseFloat(e.latlng.lat.toFixed(4)),
          lng: parseFloat(e.latlng.lng.toFixed(4))
        });
      });

      map.on('mouseout', () => {
        setMouseCoords(null);
      });

      // Fit map view to bounding box with padding
      map.fitBounds(bboxBounds, { padding: [32, 32] });

      mapInstanceRef.current = map;
    } catch (err) {
      console.warn('Leaflet map initialization notice:', err);
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      if (mapContainerRef.current && (mapContainerRef.current as any)._leaflet_id) {
        (mapContainerRef.current as any)._leaflet_id = null;
      }
    };
  }, [
    basemapMode, 
    showMask, 
    showFootprint, 
    showEpicenter, 
    maskOpacity, 
    effectiveTheme, 
    centerLat, 
    centerLon, 
    affectedAreaKm2, 
    confidence, 
    geospatial
  ]);

  // Recenter / Reset Bounds
  const handleRecenter = () => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.fitBounds(bboxBounds, { padding: [32, 32] });
    }
  };

  return (
    <div className={`relative bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] overflow-hidden flex flex-col shadow-md transition-all duration-200 ${
      isFullscreen ? 'fixed inset-0 z-50 h-screen w-screen rounded-none' : 'h-[640px] sm:h-[680px]'
    }`}>
      {/* Optical Reticle Crosshair Marks in Corners */}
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
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-[var(--radius-xs)] shadow-sm font-mono text-xs">
          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          <span className="font-bold text-[var(--text-primary)] tracking-wide">
            CHANGE DETECTED
          </span>
          <span className="text-[var(--border-strong)]">|</span>
          <span className="text-[var(--text-secondary)]">
            {affectedAreaKm2.toFixed(2)} km² ({(confidence * 100).toFixed(1)}% Conf)
          </span>
        </div>

        {/* Top-Center: Basemap Visualization Switcher */}
        <div className="pointer-events-auto flex items-center gap-1 bg-[var(--surface)]/95 backdrop-blur-md p-1 rounded-[var(--radius-xs)] border border-[var(--border-strong)] shadow-sm overflow-x-auto text-xs font-mono">
          <button
            onClick={() => setBasemapMode('satellite')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'satellite'
                ? 'bg-[var(--accent)] text-white font-semibold shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="High-Resolution True Color Satellite Orthophoto"
          >
            <Satellite className="w-3.5 h-3.5" />
            <span>Satellite</span>
          </button>

          <button
            onClick={() => setBasemapMode('hybrid')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'hybrid'
                ? 'bg-[var(--accent)] text-white font-semibold shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Satellite Orthophoto with Labels & Boundaries"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Hybrid</span>
          </button>

          <button
            onClick={() => setBasemapMode('normal')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'normal'
                ? 'bg-[var(--accent)] text-white font-semibold shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Standard Cartographic Vector Map"
          >
            <Map className="w-3.5 h-3.5" />
            <span>Map</span>
          </button>

          <button
            onClick={() => setBasemapMode('terrain')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'terrain'
                ? 'bg-[var(--accent)] text-white font-semibold shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Topographic Elevation Shaded Relief"
          >
            <Mountain className="w-3.5 h-3.5" />
            <span>Terrain</span>
          </button>

          <button
            onClick={() => setBasemapMode('false_color')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] transition-colors cursor-pointer ${
              basemapMode === 'false_color'
                ? 'bg-rose-600 text-white font-semibold shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Color Infrared (CIR): NIR Band mapped to Red Channel"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>False-Color CIR</span>
          </button>
        </div>

        {/* Top-Right: Quick Action Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Blink Baseline / Compare Toggle */}
          <button
            onClick={() => setShowMask(!showMask)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-xs)] border font-mono text-xs shadow-sm transition-colors cursor-pointer ${
              showMask
                ? 'bg-rose-500/15 border-rose-500/50 text-rose-600 dark:text-rose-400 font-semibold'
                : 'bg-[var(--surface)]/95 border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Blink / Compare: Toggle between baseline satellite imagery and detected change anomaly"
          >
            {showMask ? <Eye className="w-3.5 h-3.5 text-rose-500" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{showMask ? 'Overlay Active' : 'Baseline View'}</span>
          </button>

          {/* GIS Layer Stack Drawer Toggle */}
          <button
            onClick={() => setShowLayerPanel(!showLayerPanel)}
            className={`p-1.5 rounded-[var(--radius-xs)] border shadow-sm transition-colors cursor-pointer ${
              showLayerPanel
                ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                : 'bg-[var(--surface)]/95 border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Layer Stack & Transparency Manager"
          >
            <Sliders className="w-4 h-4" />
          </button>

          {/* Recenter Camera Button */}
          <button
            onClick={handleRecenter}
            className="p-1.5 rounded-[var(--radius-xs)] bg-[var(--surface)]/95 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shadow-sm transition-colors cursor-pointer"
            title="Recenter Camera to Scene Extents"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Fullscreen Expansion Button */}
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="p-1.5 rounded-[var(--radius-xs)] bg-[var(--surface)]/95 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shadow-sm transition-colors cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Expand Geospatial Workspace'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. FLOATING GIS LAYER STACK DRAWER */}
      {showLayerPanel && (
        <div className="absolute top-14 right-3 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-[var(--radius-xs)] p-4 text-xs font-mono shadow-2xl w-72 space-y-3.5 animate-in fade-in zoom-in-95 duration-100">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
            <span className="font-bold uppercase text-[11px] text-[var(--text-primary)] tracking-wider">
              GIS Layer Stack
            </span>
            <button
              onClick={() => setShowLayerPanel(false)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs cursor-pointer"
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
                  <span className="text-[var(--text-primary)] font-semibold">Change Anomaly Vector</span>
                </span>
                <span className="w-3 h-3 rounded-xs bg-rose-500 shrink-0" />
              </label>

              {showMask && (
                <div className="pl-6 pr-1 pt-1 space-y-1.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                    <span>Mask Opacity:</span>
                    <span className="font-bold text-[var(--accent)]">{Math.round(maskOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.15"
                    max="0.90"
                    step="0.05"
                    value={maskOpacity}
                    onChange={(e) => setMaskOpacity(parseFloat(e.target.value))}
                    className="w-full h-1 bg-[var(--surface-secondary)] rounded appearance-none cursor-pointer accent-rose-500"
                  />
                  <span className="text-[9px] text-[var(--text-muted)] block font-sans">
                    Fade mask to inspect underlying terrain and canopy texture
                  </span>
                </div>
              )}
            </div>

            {/* Layer 2: Analysis Footprint */}
            <label className="flex items-center justify-between cursor-pointer select-none pt-2 border-t border-[var(--border)]">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showFootprint}
                  onChange={(e) => setShowFootprint(e.target.checked)}
                  className="accent-sky-500 rounded cursor-pointer"
                />
                <span className="text-[var(--text-primary)] font-medium">Scene Footprint (BBox)</span>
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
                <span className="text-[var(--text-primary)] font-medium">Centroid Epicenter Target</span>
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
                <span className="text-[var(--text-primary)] font-medium">Optical Reticle Grid</span>
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">Corners</span>
            </label>
          </div>

          <div className="pt-2.5 border-t border-[var(--border)] text-[10px] text-[var(--text-muted)] flex justify-between">
            <span>Projection: EPSG:4326</span>
            <span>GSD: {resolutionM}m</span>
          </div>
        </div>
      )}

      {/* 3. HERO LEAFLET MAP VIEWPORT (DOMINANT VISUAL FOCUS) */}
      <div ref={mapContainerRef} className="flex-1 w-full h-full relative z-0" />

      {/* Empty / Error Notification Overlays */}
      {!geospatial && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-amber-500/15 backdrop-blur-md border border-amber-500/40 rounded-[var(--radius-xs)] text-[11px] text-amber-600 dark:text-amber-400 font-mono shadow-sm flex items-center gap-2">
          <span>Satellite imagery unavailable for this analysis.</span>
        </div>
      )}

      {geospatial && (!geospatial.change_polygon_geojson?.geometry?.coordinates?.[0] || geospatial.change_polygon_geojson.geometry.coordinates[0].length <= 2) && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-blue-500/15 backdrop-blur-md border border-blue-500/40 rounded-[var(--radius-xs)] text-[11px] text-blue-600 dark:text-blue-400 font-mono shadow-sm flex items-center gap-2">
          <span>Change overlay unavailable.</span>
        </div>
      )}

      {/* 4. BOTTOM-LEFT FLOATING GEOLOCATION HUD */}
      <div className="absolute bottom-3 left-3 z-20 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-[var(--radius-xs)] p-3 text-[11px] font-mono shadow-lg max-w-xs space-y-1.5 pointer-events-auto">
        <div className="flex items-center gap-1.5 text-[var(--accent)] font-bold text-[10px] uppercase tracking-wider pb-1 border-b border-[var(--border)]">
          <Compass className="w-3.5 h-3.5" />
          <span>Geospatial Telemetry HUD</span>
        </div>
        <div className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Centroid:</span>
            <span className="text-[var(--text-primary)] font-semibold">{centerLat.toFixed(4)}°N, {Math.abs(centerLon).toFixed(4)}°W</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Cursor:</span>
            <span className="text-[var(--text-primary)] font-semibold">
              {mouseCoords ? `${mouseCoords.lat}°N, ${Math.abs(mouseCoords.lng)}°W` : `${centerLat.toFixed(4)}°N, ${Math.abs(centerLon).toFixed(4)}°W`}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Sensor &amp; GSD:</span>
            <span className="text-[var(--text-primary)]">{sensor} · {resolutionM}m</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Acquired &amp; CRS:</span>
            <span className="text-[var(--text-primary)]">{acquisitionDate} · EPSG:4326</span>
          </div>
        </div>
      </div>

      {/* 5. BOTTOM-RIGHT FLOATING TACTICAL LEGEND */}
      {showLegend && (
        <div className="absolute bottom-3 right-3 z-20 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-[var(--radius-xs)] p-3 text-[11px] font-mono shadow-lg max-w-[250px] pointer-events-auto">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[var(--border)]">
            <span className="text-[10px] uppercase font-bold text-[var(--text-primary)] tracking-wider">Analysis Legend</span>
            <button
              onClick={() => setShowLegend(false)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[10px] cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="space-y-1.5 text-[10px]">
            {showMask && (
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3 bg-rose-500 border border-rose-600 rounded-xs shrink-0 shadow-xs" style={{ opacity: maskOpacity }} />
                <span className="text-[var(--text-primary)] font-medium">Detected Change ({affectedAreaKm2.toFixed(1)} km²)</span>
              </div>
            )}

            {showFootprint && (
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-0.5 border-b-2 border-dashed border-sky-400 shrink-0" />
                <span className="text-[var(--text-secondary)]">Analysis Footprint ({resolutionM}m GSD)</span>
              </div>
            )}

            {showEpicenter && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-white shrink-0" />
                <span className="text-[var(--text-secondary)]">Centroid Epicenter Target</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1 border-t border-[var(--border)]">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[var(--text-muted)]">WGS 84 Orthorectified Baseline</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
