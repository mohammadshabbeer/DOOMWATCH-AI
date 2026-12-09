import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Globe,
  Loader2,
  MapPin,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { FloodRegionPreset } from '../types/flood';
import { floodApi } from '../services/floodApi';
import { useAuth } from '../context/AuthContext';

interface RegionSelectorModalProps {
  open: boolean;
  onClose: () => void;
  regions: FloodRegionPreset[];
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (region: FloodRegionPreset) => void;
  onCustomRegionSaved: (region: FloodRegionPreset) => void;
}

export const RegionSelectorModal: React.FC<RegionSelectorModalProps> = ({
  open,
  onClose,
  regions,
  selectedRegion,
  onSelectRegion,
  onCustomRegionSaved,
}) => {
  const { user } = useAuth();
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [geoResults, setGeoResults] = useState<
    Array<{ displayName: string; lat: number; lon: number; bbox: [number, number, number, number] | null }>
  >([]);

  // Custom region draft
  const [draftName, setDraftName] = useState('');
  const [draftCountry, setDraftCountry] = useState('');
  const [draftState, setDraftState] = useState('');
  const [draftBasin, setDraftBasin] = useState('');
  const [draftLat, setDraftLat] = useState('');
  const [draftLon, setDraftLon] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const countries = useMemo(() => {
    const set = new Set(regions.map((r) => r.country));
    return ['ALL', ...Array.from(set).sort()];
  }, [regions]);

  const filteredPresets = useMemo(() => {
    return regions.filter((r) => countryFilter === 'ALL' || r.country === countryFilter);
  }, [regions, countryFilter]);

  if (!open) return null;

  const handleGeocode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await floodApi.geocode(query.trim());
      setGeoResults(res.results || []);
      if (!res.results?.length) {
        setSearchError('No matching geographical locations found. Try a city, district, or river name.');
      }
    } catch (err: any) {
      setSearchError(err?.message || 'Geographic lookup service temporarily unavailable.');
    } finally {
      setSearching(false);
    }
  };

  const applyGeocodeHit = (hit: {
    displayName: string;
    lat: number;
    lon: number;
    bbox: [number, number, number, number] | null;
  }) => {
    const parts = hit.displayName.split(',').map((s) => s.trim());
    const name = parts[0] || hit.displayName.slice(0, 60);
    const country = parts[parts.length - 1] || 'Selected Area';
    const state = parts.length > 2 ? parts.slice(1, -1).join(', ') : name;
    const bbox: [number, number, number, number] = hit.bbox || [
      hit.lon - 0.08,
      hit.lat - 0.07,
      hit.lon + 0.08,
      hit.lat + 0.07,
    ];

    setDraftName(name);
    setDraftCountry(country);
    setDraftState(state.slice(0, 100));
    setDraftBasin(`${name} Catchment`);
    setDraftLat(hit.lat.toFixed(4));
    setDraftLon(hit.lon.toFixed(4));

    const custom: FloodRegionPreset = {
      code: `AREA-${Math.abs(Math.round(hit.lat * 100))}-${Math.abs(Math.round(hit.lon * 100))}`,
      name,
      country,
      stateDistrict: state.slice(0, 100),
      cityVillage: name,
      lat: hit.lat,
      lon: hit.lon,
      upstreamLat: hit.lat + 0.22,
      upstreamLon: hit.lon + 0.16,
      bbox,
      riverBasin: `${name} Catchment`,
      riverProximityKm: 2.2,
      landCoverType: 'Selected regional watershed',
      historicalFloodCount: 2,
      isCustom: true,
    };
    onSelectRegion(custom);
  };

  const handleSaveCustom = async () => {
    const lat = Number(draftLat);
    const lon = Number(draftLon);
    if (!draftName.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setSaveError('Enter a valid name, latitude, and longitude.');
      return;
    }

    const customRegion: FloodRegionPreset = {
      code: `CUSTOM-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      name: draftName.trim(),
      country: draftCountry.trim() || 'Custom',
      stateDistrict: draftState.trim() || draftName.trim(),
      cityVillage: draftName.trim(),
      lat,
      lon,
      upstreamLat: lat + 0.2,
      upstreamLon: lon + 0.15,
      bbox: [lon - 0.08, lat - 0.07, lon + 0.08, lat + 0.07],
      riverBasin: draftBasin.trim() || `${draftName.trim()} Basin`,
      riverProximityKm: 2.0,
      landCoverType: 'User-defined monitoring area',
      historicalFloodCount: 2,
      isCustom: true,
    };

    setSaveError(null);
    if (user) {
      setSaving(true);
      try {
        const saved = await floodApi.saveCustomRegion(customRegion);
        onCustomRegionSaved(saved);
        onSelectRegion(saved);
        onClose();
      } catch (err: any) {
        setSaveError(err?.message || 'Unable to save region.');
      } finally {
        setSaving(false);
      }
    } else {
      onCustomRegionSaved(customRegion);
      onSelectRegion(customRegion);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div className="dw-panel max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-[var(--text-primary)]">
              Geographical Region &amp; River Basin Selector
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Select a monitored basin or search any country, state, district, city, or village worldwide. The selected
              region sets context for prediction, weather, river, satellite, and impact modules.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-white cursor-pointer"
            aria-label="Close region selector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Verified Basins & Saved Regions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Monitored River Basins &amp; Saved Areas
              </div>
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="px-2 py-1 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              >
                {countries.map((c) => (
                  <option key={c} value={c}>
                    {c === 'ALL' ? 'All Countries' : c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {filteredPresets.map((r) => {
                const active = r.code === selectedRegion.code;
                return (
                  <button
                    key={r.code}
                    onClick={() => {
                      onSelectRegion(r);
                      onClose();
                    }}
                    className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0d3b2e] border-[#10b981]/50 text-white'
                        : 'bg-[var(--background)] border-[var(--border)] hover:border-[#22d3ee]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{r.name}</span>
                      {active && <Check className="w-4 h-4 text-[#10b981] shrink-0" />}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {r.stateDistrict} · {r.country}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] mt-1 tabular-nums flex flex-wrap gap-x-3">
                      <span>{r.riverBasin}</span>
                      <span>
                        {r.lat.toFixed(3)}°, {r.lon.toFixed(3)}°
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Live Global Search & Custom Area Entry */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#22d3ee]" />
                <span>Search Any City, District, State, or River Basin</span>
              </div>
              <form onSubmit={handleGeocode} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="e.g., Guwahati Assam, Patna Bihar, Sylhet..."
                    className="w-full pl-8 pr-3 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                  />
                </div>
                <button type="submit" disabled={searching} className="dw-btn-primary px-3 py-2 text-xs">
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Search</span>}
                </button>
              </form>

              {searchError && <p className="text-xs text-[#fca5a5]">{searchError}</p>}

              {geoResults.length > 0 && (
                <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                  {geoResults.map((hit, idx) => (
                    <button
                      key={`${hit.lat}-${hit.lon}-${idx}`}
                      onClick={() => applyGeocodeHit(hit)}
                      className="w-full text-left px-3 py-2 rounded bg-[var(--background)] border border-[var(--border)] hover:border-[#10b981]/50 text-xs cursor-pointer"
                    >
                      <div className="text-[var(--text-primary)] font-medium truncate">{hit.displayName}</div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                        {hit.lat.toFixed(4)}°, {hit.lon.toFixed(4)}° · Click to load into custom region
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Custom Coordinates & Persist to PostgreSQL */}
            <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-[#10b981]" />
                <span>Custom Geographical Area &amp; Coordinates</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Region / City Name"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={draftCountry}
                  onChange={(e) => setDraftCountry(e.target.value)}
                  placeholder="Country"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={draftState}
                  onChange={(e) => setDraftState(e.target.value)}
                  placeholder="State / District"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={draftBasin}
                  onChange={(e) => setDraftBasin(e.target.value)}
                  placeholder="River Basin"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={draftLat}
                  onChange={(e) => setDraftLat(e.target.value)}
                  placeholder="Latitude (e.g. 26.1445)"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs font-mono text-[var(--text-primary)]"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={draftLon}
                  onChange={(e) => setDraftLon(e.target.value)}
                  placeholder="Longitude (e.g. 91.7362)"
                  className="px-2.5 py-1.5 rounded bg-[var(--background)] border border-[var(--border)] text-xs font-mono text-[var(--text-primary)]"
                />
              </div>

              {saveError && <p className="text-xs text-[#fca5a5]">{saveError}</p>}

              <button
                onClick={handleSaveCustom}
                disabled={saving}
                className="w-full dw-btn-primary py-2 text-xs justify-center"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{user ? 'Save & Monitor Custom Area' : 'Apply Custom Area to Session'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer Current Selection */}
        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--background)] flex items-center justify-between text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5 truncate">
            <MapPin className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
            <span className="truncate">
              Active: <strong className="text-[var(--text-primary)]">{selectedRegion.name}</strong> (
              {selectedRegion.lat.toFixed(4)}°, {selectedRegion.lon.toFixed(4)}°)
            </span>
          </div>
          <button onClick={onClose} className="dw-btn-secondary px-3 py-1 text-xs shrink-0">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
