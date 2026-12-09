import React, { useState } from 'react';
import { CheckCircle2, FlaskConical, Info, Layers, Radio, Satellite, Upload } from 'lucide-react';
import {
  DataMode,
  FloodAnalysisRecord,
  FloodRegionPreset,
  SatelliteSceneObservation,
} from '../types/flood';
import { PlatformConnectorStatus } from '../services/floodApi';
import { SatelliteMonitorPage } from './SatelliteMonitorPage';
import { FloodDetectionPage } from './FloodDetectionPage';
import { SatelliteAnalysisCasesPanel } from '../components/SatelliteAnalysisCasesPanel';

interface SatelliteIntelligencePageProps {
  dataMode: DataMode;
  onDataModeChange: (mode: DataMode) => void;
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (region: FloodRegionPreset) => void;
  scenes: SatelliteSceneObservation[];
  onScenesLoaded: (scenes: SatelliteSceneObservation[]) => void;
  connectorStatus: PlatformConnectorStatus | null;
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
  onSetPrefill: (params: {
    regionName: string;
    lat: number;
    lon: number;
    bbox: [number, number, number, number];
    beforeDate?: string;
    afterDate?: string;
    sensorSource: string;
  }) => void;
  onClearPrefill: () => void;
  onAnalysisComplete: (record: FloodAnalysisRecord) => void;
  onViewOnMap: (id: string) => void;
  onOpenImpactRisk: (id: string) => void;
  initialTab?: 'retrieve' | 'verify' | 'cases';
}

export const SatelliteIntelligencePage: React.FC<SatelliteIntelligencePageProps> = ({
  dataMode,
  onDataModeChange,
  selectedRegion,
  onSelectRegion,
  scenes,
  onScenesLoaded,
  connectorStatus,
  activeRecord,
  triggerDemoRun,
  onClearTriggerDemo,
  prefillParams,
  onSetPrefill,
  onClearPrefill,
  onAnalysisComplete,
  onViewOnMap,
  onOpenImpactRisk,
  initialTab = 'retrieve',
}) => {
  const [activeTab, setActiveTab] = useState<'retrieve' | 'verify' | 'cases'>(
    triggerDemoRun || prefillParams ? 'verify' : initialTab
  );

  React.useEffect(() => {
    if (triggerDemoRun || prefillParams) {
      setActiveTab('verify');
    }
  }, [triggerDemoRun, prefillParams]);

  return (
    <div className="space-y-0">
      {/* Unified Satellite Intelligence Header & Mode Switcher */}
      <div className="max-w-[1460px] mx-auto px-4 sm:px-6 pt-5 space-y-4">
        <div className="dw-panel p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Satellite className="w-4 h-4 text-[#06B6D4]" />
              <h1 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                Satellite Intelligence &amp; Post-Event Flood Verification
              </h1>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#06B6D4]/35 bg-[#06B6D4]/10 text-[#67E8F9]">
                REAL SAR PROCESSING
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-3xl">
              Retrieve live Copernicus Sentinel-1 RTC passes, preview calibrated radar imagery, extract georeferenced
              water extents with permanent-water masking, or execute the 9-case pipeline validation suite.
            </p>
          </div>

          <div className="inline-flex flex-wrap p-1 rounded-md bg-[var(--background)] border border-[var(--border)] gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('retrieve')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'retrieve'
                  ? 'bg-[#0d3b2e] border border-[#10B981]/50 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span>Sentinel Retrieval &amp; SAR Analysis</span>
              {scenes.length > 0 && (
                <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[#06B6D4]/15 text-[#67E8F9] tabular-nums">
                  {scenes.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('verify')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'verify'
                  ? 'bg-[#0d3b2e] border border-[#10B981]/50 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Manual Upload &amp; Compare</span>
              {activeRecord && <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cases')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'cases'
                  ? 'bg-[#0d3b2e] border border-[#EAB308]/50 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#EAB308]" />
              <span>Analysis Cases (9 Tests)</span>
            </button>
          </div>
        </div>

        <div className="px-3.5 py-2.5 rounded-md bg-[#06B6D4]/8 border border-[#06B6D4]/25 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[#06B6D4] shrink-0" />
            <span>
              <strong>Active Region:</strong> {selectedRegion.name} ({selectedRegion.stateDistrict},{' '}
              {selectedRegion.country}) · Coordinates {selectedRegion.lat.toFixed(4)}°,{' '}
              {selectedRegion.lon.toFixed(4)}°
            </span>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#10B981]" />
            Observed Satellite Water (#06B6D4) is strictly separated from Predicted Flood Risk &amp; Validation Tests
          </span>
        </div>
      </div>

      {/* Render Selected Tab */}
      {activeTab === 'retrieve' ? (
        <SatelliteMonitorPage
          selectedRegion={selectedRegion}
          onSelectRegion={onSelectRegion}
          scenes={scenes}
          onScenesLoaded={onScenesLoaded}
          connectorStatus={connectorStatus}
          onAnalysisComplete={onAnalysisComplete}
          onViewOnMap={onViewOnMap}
          onOpenImpactRisk={onOpenImpactRisk}
          onProceedToManualUpload={(params) => {
            onSetPrefill(params);
            setActiveTab('verify');
          }}
        />
      ) : activeTab === 'cases' ? (
        <SatelliteAnalysisCasesPanel />
      ) : (
        <FloodDetectionPage
          dataMode={dataMode}
          onDataModeChange={onDataModeChange}
          selectedRegion={selectedRegion}
          activeRecord={activeRecord}
          triggerDemoRun={triggerDemoRun}
          onClearTriggerDemo={onClearTriggerDemo}
          prefillParams={prefillParams}
          onClearPrefill={onClearPrefill}
          onAnalysisComplete={onAnalysisComplete}
          onViewOnMap={onViewOnMap}
          onOpenImpactRisk={onOpenImpactRisk}
        />
      )}
    </div>
  );
};
