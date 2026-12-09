import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Eye, EyeOff, Globe, Layers } from 'lucide-react';
import { SceneFloodAnalysisResult } from '../types/flood';

interface SceneFloodMapPreviewProps {
  result: SceneFloodAnalysisResult;
  onOpenFullMap?: () => void;
}

export const SceneFloodMapPreview: React.FC<SceneFloodMapPreviewProps> = ({
  result,
  onOpenFullMap,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [showObservedFlood, setShowObservedFlood] = useState(true);
  const [showPermanentWater, setShowPermanentWater] = useState(true);
  const [showAoiBoundary, setShowAoiBoundary] = useState(true);
  const [showSceneFootprint, setShowSceneFootprint] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          'esri-sat': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            attribution: 'Esri World Imagery',
          },
          'carto-labels': {
            type: 'raster',
            tiles: ['https://a.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png'],
            tileSize: 256,
          },
        },
        layers: [
          { id: 'sat-base', type: 'raster', source: 'esri-sat' },
          { id: 'sat-labels', type: 'raster', source: 'carto-labels', paint: { 'raster-opacity': 0.85 } },
        ],
      },
      center: [result.aoiCenter.lon, result.aoiCenter.lat],
      zoom: 10.5,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      map.addSource('sar-observed-flood', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('sar-permanent-water', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('sar-aoi-boundary', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('sar-scene-footprint', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'layer-sar-scene-footprint',
        type: 'line',
        source: 'sar-scene-footprint',
        paint: {
          'line-color': '#94A3B8',
          'line-width': 1.5,
          'line-dasharray': [4, 3],
        },
      });

      map.addLayer({
        id: 'layer-sar-permanent-fill',
        type: 'fill',
        source: 'sar-permanent-water',
        paint: {
          'fill-color': '#2563EB',
          'fill-opacity': 0.45,
        },
      });

      map.addLayer({
        id: 'layer-sar-flood-fill',
        type: 'fill',
        source: 'sar-observed-flood',
        paint: {
          'fill-color': '#06B6D4',
          'fill-opacity': 0.62,
        },
      });
      map.addLayer({
        id: 'layer-sar-flood-outline',
        type: 'line',
        source: 'sar-observed-flood',
        paint: {
          'line-color': '#67E8F9',
          'line-width': 1.2,
        },
      });

      map.addLayer({
        id: 'layer-sar-aoi-outline',
        type: 'line',
        source: 'sar-aoi-boundary',
        paint: {
          'line-color': '#10B981',
          'line-width': 2,
          'line-dasharray': [3, 2],
        },
      });

      setMapReady(true);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [result.analysisId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const feats = result.extentGeoJson?.features || [];
    const byLayer = (layer: string) => ({
      type: 'FeatureCollection' as const,
      features: feats.filter((f) => f.properties.layer === layer),
    });

    (map.getSource('sar-observed-flood') as maplibregl.GeoJSONSource | undefined)?.setData(
      byLayer('flood_extent') as any
    );
    (map.getSource('sar-permanent-water') as maplibregl.GeoJSONSource | undefined)?.setData(
      byLayer('permanent_water') as any
    );
    (map.getSource('sar-aoi-boundary') as maplibregl.GeoJSONSource | undefined)?.setData(
      byLayer('aoi_boundary') as any
    );
    (map.getSource('sar-scene-footprint') as maplibregl.GeoJSONSource | undefined)?.setData(
      byLayer('scene_footprint') as any
    );

    const b = result.intersectionBbox || result.aoiBbox;
    if (b && b.every((v) => Number.isFinite(v)) && b[0] < b[2] && b[1] < b[3]) {
      map.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: 28, duration: 400 }
      );
    }
  }, [mapReady, result]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };
    setVis('layer-sar-flood-fill', showObservedFlood);
    setVis('layer-sar-flood-outline', showObservedFlood);
    setVis('layer-sar-permanent-fill', showPermanentWater);
    setVis('layer-sar-aoi-outline', showAoiBoundary);
    setVis('layer-sar-scene-footprint', showSceneFootprint);
  }, [mapReady, showObservedFlood, showPermanentWater, showAoiBoundary, showSceneFootprint]);

  const floodCount = (result.extentGeoJson?.features || []).filter(
    (f) => f.properties.layer === 'flood_extent'
  ).length;
  const permCount = (result.extentGeoJson?.features || []).filter(
    (f) => f.properties.layer === 'permanent_water'
  ).length;

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--background)] overflow-hidden">
      <div className="px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <Layers className="w-3.5 h-3.5 text-[#06B6D4]" />
          <span>Satellite-Detected Water Extent Map Overlay</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowObservedFlood((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showObservedFlood
                ? 'border-[#06B6D4]/60 bg-[#06B6D4]/15 text-[#67E8F9]'
                : 'border-[var(--border)] text-[var(--text-muted)]'
            }`}
          >
            {showObservedFlood ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span className="w-2 h-2 rounded-xs bg-[#06B6D4]" />
            <span>Observed Water ({floodCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPermanentWater((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showPermanentWater
                ? 'border-[#2563EB]/60 bg-[#2563EB]/15 text-[#93C5FD]'
                : 'border-[var(--border)] text-[var(--text-muted)]'
            }`}
          >
            {showPermanentWater ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span className="w-2 h-2 rounded-xs bg-[#2563EB]" />
            <span>Permanent Water ({permCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAoiBoundary((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showAoiBoundary
                ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                : 'border-[var(--border)] text-[var(--text-muted)]'
            }`}
          >
            <span>AOI</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSceneFootprint((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showSceneFootprint
                ? 'border-slate-400/60 bg-slate-500/15 text-slate-200'
                : 'border-[var(--border)] text-[var(--text-muted)]'
            }`}
          >
            <span>Swath</span>
          </button>

          {onOpenFullMap && (
            <button
              type="button"
              onClick={onOpenFullMap}
              className="dw-btn-secondary px-2 py-1 text-[11px] whitespace-nowrap"
            >
              <Globe className="w-3 h-3 text-[#06B6D4]" />
              <span>Full Map</span>
            </button>
          )}
        </div>
      </div>

      <div ref={containerRef} className="w-full h-[300px] sm:h-[340px] bg-[#070b0a] relative" />

      <div className="px-3 py-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono">
          Cyan (#06B6D4) = Observed SAR Non-Permanent Water · Blue (#2563EB) = Permanent Water Masked · Green Dashed = AOI
        </span>
        <span className="font-mono tabular-nums">
          EPSG:4326 · {result.aoiOverlapPct}% AOI Overlap
        </span>
      </div>
    </div>
  );
};
