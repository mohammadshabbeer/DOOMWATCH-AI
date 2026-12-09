import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Building2,
  CheckSquare,
  Compass,
  HeartPulse,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  Route,
  ShieldAlert,
  Square,
} from 'lucide-react';
import {
  DataMode,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  MappedGeoFeature,
} from '../types/flood';
import { DEMO_FLOOD_IMPACT_FALLBACK } from '../data/floodRegions';
import { floodApi } from '../services/floodApi';

interface EmergencyResponsePageProps {
  activeRecord: FloodAnalysisRecord | null;
  dataMode: DataMode;
  selectedRegion: FloodRegionPreset;
  prediction: FloodPredictionRecord;
  activeImpact: FloodImpactAssessment | null;
  onUpdateImpact: (impact: FloodImpactAssessment, recordId?: string) => void;
  onOpenGisMap: () => void;
}

interface ChecklistTask {
  id: string;
  phase: 'Pre-Flood Preparedness' | 'Active Field Verification' | 'Shelter & Logistics';
  title: string;
  detail: string;
}

const OPERATOR_CHECKLIST: ChecklistTask[] = [
  {
    id: 'chk-gauges',
    phase: 'Pre-Flood Preparedness',
    title: 'Cross-check official river-level gauges & meteorological advisories',
    detail: 'Verify GloFAS discharge projections and Open-Meteo rainfall forecasts against national hydrology bulletins.',
  },
  {
    id: 'chk-villages',
    phase: 'Pre-Flood Preparedness',
    title: 'Notify local administrative officers in prioritized floodplain settlements',
    detail: 'Share risk rationale and coordinates for villages inside the predicted risk zone before water rises.',
  },
  {
    id: 'chk-bridges',
    phase: 'Active Field Verification',
    title: 'Inspect flagged bridges, culverts, and low-lying embankment roads locally',
    detail: 'Confirm passability via ground scouts before routing rescue vehicles; never assume unflagged roads are clear.',
  },
  {
    id: 'chk-sat',
    phase: 'Active Field Verification',
    title: 'Check latest Sentinel-1 SAR satellite pass for observed flood verification',
    detail: 'Compare modelled risk boundaries against newly acquired radar water extent once orbital passes arrive.',
  },
  {
    id: 'chk-shelters',
    phase: 'Shelter & Logistics',
    title: 'Confirm shelter capacity, drinking water, medical kits & backup power',
    detail: 'Contact candidate hospitals and shelters outside the flood polygon before directing households there.',
  },
  {
    id: 'chk-boats',
    phase: 'Shelter & Logistics',
    title: 'Pre-position rescue boats, dewatering pumps & emergency communications',
    detail: 'Stage teams on verified higher ground near the highest-risk river sub-basin.',
  },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const EmergencyResponsePage: React.FC<EmergencyResponsePageProps> = ({
  activeRecord,
  dataMode,
  selectedRegion,
  prediction,
  activeImpact,
  onUpdateImpact,
  onOpenGisMap,
}) => {
  const [querying, setQuerying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspectedFeature, setInspectedFeature] = useState<MappedGeoFeature | null>(null);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});

  const impact: FloodImpactAssessment | null =
    activeRecord?.impact || activeImpact || (dataMode === 'demo' ? DEMO_FLOOD_IMPACT_FALLBACK : null);

  const centerLat = activeRecord?.location.lat ?? selectedRegion.lat;
  const centerLon = activeRecord?.location.lon ?? selectedRegion.lon;

  const handleFetchImpact = async () => {
    setQuerying(true);
    setError(null);
    const useObserved = Boolean(activeRecord && activeRecord.location.bbox);
    const bbox = useObserved ? activeRecord!.location.bbox! : selectedRegion.bbox;
    const regionName = useObserved ? activeRecord!.location.name : selectedRegion.name;

    try {
      const res = await floodApi.fetchOsmImpact({
        bbox,
        regionName,
        extentGeoJson: useObserved
          ? activeRecord!.extentGeoJson || null
          : prediction.predictedRiskGeoJson || null,
        affectedLandAreaKm2: useObserved ? activeRecord!.metrics.floodedAreaKm2 ?? null : null,
        exposureType: useObserved ? 'observed_flood_impact' : 'predicted_exposure',
      });
      onUpdateImpact(res, useObserved ? activeRecord!.id : undefined);
    } catch (err: any) {
      setError(err?.message || 'Unable to query OpenStreetMap Overpass API right now.');
    } finally {
      setQuerying(false);
    }
  };

  const sheltersWithDistance = useMemo(() => {
    if (!impact) return [];
    return impact.nearbyHospitalsAndShelters
      .map((f) => ({
        ...f,
        distanceKm: haversineKm(centerLat, centerLon, f.lat, f.lon),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [impact, centerLat, centerLon]);

  const topRiskDrivers = useMemo(
    () =>
      [...prediction.factors]
        .sort((a, b) => b.weightedScore - a.weightedScore)
        .slice(0, 3),
    [prediction]
  );

  const checkedCount = Object.values(completedTasks).filter(Boolean).length;

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Strict Route Safety Governance Notice */}
      <div className="p-4 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#ef4444] shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <div className="font-semibold text-[#fca5a5] uppercase tracking-wider">
            Evacuation Planning &amp; Route Accessibility Policy
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            DOOMWATCH AI flags roads and bridges intersecting predicted risk zones or satellite-observed flood polygons
            as <strong className="text-[var(--text-primary)]">Potentially Inaccessible / Requires Ground Verification</strong>.
            This platform NEVER labels any road or evacuation corridor as &ldquo;safe&rdquo; without verified real-time
            ground accessibility confirmation.
          </p>
        </div>
      </div>

      {/* Context Header */}
      <div className="dw-panel p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {activeRecord ? activeRecord.title : `${selectedRegion.name} — Pre-Flood Response Readiness`}
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24]">
              {prediction.riskCategory} RISK ({prediction.riskScore}/100 · {prediction.horizonHours}h)
            </span>
            {impact && (
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  impact.exposureType === 'predicted_exposure'
                    ? 'border-[#f59e0b]/35 bg-[#f59e0b]/10 text-[#fbbf24]'
                    : 'border-[#22d3ee]/35 bg-[#22d3ee]/10 text-[#22d3ee]'
                }`}
              >
                {impact.exposureType === 'predicted_exposure' ? 'PREDICTED EXPOSURE' : 'OBSERVED SATELLITE IMPACT'}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {impact
              ? `Source: ${impact.dataSource} · Retrieved: ${new Date(impact.retrievedAt).toLocaleString()} · Click any location below to inspect why it was prioritized.`
              : 'Query live OpenStreetMap settlements, road corridors, bridges, and candidate shelters for preparedness planning.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={handleFetchImpact}
            disabled={querying}
            className="dw-btn-primary px-3 py-1.5 text-xs"
          >
            {querying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Query Live OSM Features</span>
          </button>
          <button onClick={onOpenGisMap} className="dw-btn-secondary px-3 py-1.5 text-xs">
            <Compass className="w-3.5 h-3.5 text-[#22d3ee]" />
            <span>View on GIS Map</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#ef4444]" />
          <span>{error}</span>
        </div>
      )}

      {/* "Why Prioritized" Location Inspector */}
      {inspectedFeature && (
        <section className="dw-panel p-4 border-l-2 border-l-[#22d3ee] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-[#22d3ee]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Why Prioritized: {inspectedFeature.name}
              </h3>
              <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-[var(--background)] border border-[var(--border)] text-[#22d3ee]">
                {inspectedFeature.type}
              </span>
            </div>
            <button
              onClick={() => setInspectedFeature(null)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Close Inspector
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">Spatial Rationale</div>
              <p className="text-[var(--text-secondary)] mt-1">
                {inspectedFeature.intersectsFlood
                  ? impact?.exposureType === 'predicted_exposure'
                    ? `Located at ${inspectedFeature.lat.toFixed(4)}°, ${inspectedFeature.lon.toFixed(4)}° inside ${selectedRegion.name}'s modelled ${prediction.horizonHours}h flood risk polygon.`
                    : `Directly intersects satellite-detected floodwater polygon at ${inspectedFeature.lat.toFixed(4)}°, ${inspectedFeature.lon.toFixed(4)}°.`
                  : `Located ~${haversineKm(centerLat, centerLon, inspectedFeature.lat, inspectedFeature.lon).toFixed(
                      1
                    )} km straight-line from basin centre, outside the active flood/risk polygon.`}
              </p>
            </div>
            <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">Basin Risk Drivers</div>
              <ul className="mt-1 space-y-0.5 text-[var(--text-secondary)]">
                {topRiskDrivers.map((d) => (
                  <li key={d.id}>
                    • {d.label}: <span className="font-mono text-[var(--text-primary)]">{d.observedValue}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="p-2.5 rounded bg-[var(--background)] border border-[var(--border)]">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">Required Field Action</div>
              <p className="text-[var(--text-secondary)] mt-1">
                {inspectedFeature.type === 'road' || inspectedFeature.type === 'bridge'
                  ? 'Verify water depth, structural abutment integrity, and debris clearance via ground team before routing traffic.'
                  : inspectedFeature.type === 'hospital' || inspectedFeature.type === 'shelter'
                  ? 'Confirm facility power, water supply, bed availability, and passable approach roads with local officials.'
                  : 'Contact local village administration for ground water-level verification and preparedness briefing.'}
              </p>
            </div>
          </div>
        </section>
      )}

      {!impact ? (
        <div className="dw-panel p-10 text-center space-y-2.5">
          <Compass className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            No geospatial exposure features loaded yet
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Click &ldquo;Query Live OSM Features&rdquo; to intersect OpenStreetMap settlements, road corridors,
            bridges, hospitals, and candidate shelters for {selectedRegion.name}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 1. Priority Settlements */}
          <div className="dw-panel flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#f59e0b]" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                  Priority Field Verification Settlements
                </h2>
              </div>
              <span className="font-mono text-xs text-[#f59e0b]">{impact.affectedSettlements.length}</span>
            </div>
            <div className="p-4 space-y-2.5 flex-1 overflow-y-auto max-h-[400px]">
              {impact.affectedSettlements.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No mapped settlements intersect the current polygon in OpenStreetMap. Ground reconnaissance is still
                  advised where OSM mapping coverage is sparse.
                </p>
              ) : (
                impact.affectedSettlements.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setInspectedFeature(s)}
                    className={`w-full text-left p-3 rounded-md bg-[var(--background)] border transition-colors cursor-pointer space-y-1 ${
                      inspectedFeature?.id === s.id
                        ? 'border-[#22d3ee]'
                        : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">{s.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#f59e0b]/15 text-[#fbbf24]">
                        WHY PRIORITIZED
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {s.lat.toFixed(4)}°, {s.lon.toFixed(4)}°
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* 2. Potentially Inaccessible Roads & Bridges */}
          <div className="dw-panel flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Route className="w-4 h-4 text-[#ef4444]" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                  Potentially Inaccessible Roads &amp; Bridges
                </h2>
              </div>
              <span className="font-mono text-xs text-[#ef4444]">{impact.affectedRoads.length}</span>
            </div>
            <div className="p-4 space-y-2.5 flex-1 overflow-y-auto max-h-[400px]">
              {impact.affectedRoads.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No mapped road or bridge segments intersect the active polygon in this query window. Verify rural
                  feeder roads locally.
                </p>
              ) : (
                impact.affectedRoads.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setInspectedFeature(r)}
                    className={`w-full text-left p-3 rounded-md bg-[var(--background)] border transition-colors cursor-pointer space-y-1 ${
                      inspectedFeature?.id === r.id
                        ? 'border-[#22d3ee]'
                        : 'border-[#ef4444]/30 hover:border-[#ef4444]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{r.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#ef4444]/15 text-[#fca5a5] uppercase shrink-0">
                        {r.type === 'bridge' ? 'Bridge · Check' : 'Verify Access'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">
                      {r.lat.toFixed(4)}°, {r.lon.toFixed(4)}° · Click for rationale
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* 3. Nearby Hospitals & Candidate Shelters Outside Polygon */}
          <div className="dw-panel flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-[#10b981]" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                  Nearby Hospitals &amp; Candidate Shelters
                </h2>
              </div>
              <span className="font-mono text-xs text-[#10b981]">{sheltersWithDistance.length}</span>
            </div>
            <div className="p-4 space-y-2.5 flex-1 overflow-y-auto max-h-[400px]">
              {sheltersWithDistance.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No hospitals or designated emergency shelters were tagged in OpenStreetMap inside this bounding box.
                  Consult district disaster management registries.
                </p>
              ) : (
                sheltersWithDistance.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setInspectedFeature(h)}
                    className={`w-full text-left p-3 rounded-md bg-[var(--background)] border transition-colors cursor-pointer space-y-1 ${
                      inspectedFeature?.id === h.id
                        ? 'border-[#22d3ee]'
                        : 'border-[#10b981]/30 hover:border-[#10b981]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{h.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#10b981]/15 text-[#10b981] uppercase shrink-0">
                        {h.type}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center justify-between">
                      <span>
                        {h.lat.toFixed(4)}°, {h.lon.toFixed(4)}°
                      </span>
                      <span className="text-[#22d3ee]">~{h.distanceKm.toFixed(1)} km straight-line</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Operator Preparedness & Field Verification Checklist */}
      <section className="dw-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            <AlertOctagon className="w-4 h-4 text-[#22d3ee]" />
            <span>Interactive Preparedness &amp; Field Verification Checklist</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[#10b981]">
              {checkedCount} / {OPERATOR_CHECKLIST.length} verified
            </span>
            {checkedCount > 0 && (
              <button
                onClick={() => setCompletedTasks({})}
                className="dw-btn-secondary px-2 py-1 text-[11px]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {OPERATOR_CHECKLIST.map((task) => {
            const done = Boolean(completedTasks[task.id]);
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => setCompletedTasks((prev) => ({ ...prev, [task.id]: !prev[task.id] }))}
                className={`p-3 rounded-md border text-left transition-colors cursor-pointer space-y-1.5 ${
                  done
                    ? 'bg-[#0d3b2e]/35 border-[#10b981]/50'
                    : 'bg-[var(--background)] border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase text-[#22d3ee]">{task.phase}</span>
                  {done ? (
                    <CheckSquare className="w-4 h-4 text-[#10b981] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  )}
                </div>
                <div
                  className={`font-semibold ${
                    done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {task.title}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{task.detail}</p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
