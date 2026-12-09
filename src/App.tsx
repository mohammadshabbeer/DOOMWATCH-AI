import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DefensiveErrorBoundary } from './components/DefensiveErrorBoundary';
import { FloodShell, FloodView } from './components/FloodShell';
import { FloodCommandCentrePage } from './pages/FloodCommandCentrePage';
import { FloodPredictionPage } from './pages/FloodPredictionPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { SatelliteIntelligencePage } from './pages/SatelliteIntelligencePage';
import { FloodGisMapPage } from './pages/FloodGisMapPage';
import { FloodImpactRiskPage } from './pages/FloodImpactRiskPage';
import { FloodAlertsPage } from './pages/FloodAlertsPage';
import { EmergencyResponsePage } from './pages/EmergencyResponsePage';
import { FloodHistoryPage } from './pages/FloodHistoryPage';
import { ReportsAnalyticsPage } from './pages/ReportsAnalyticsPage';
import {
  AlertThresholdConfig,
  DataMode,
  ElevationContext,
  FloodAlertRecord,
  FloodAnalysisRecord,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  GeneratedReportEntry,
  ManualRiverGaugeEntry,
  PredictionHorizonHours,
  PredictionModelType,
  RainfallReport,
  RiverMonitoringReport,
  SatelliteSceneObservation,
  WeatherForecastReport,
} from './types/flood';
import {
  DEMO_ELEVATION_CONTEXT,
  DEMO_FLOOD_IMPACT_FALLBACK,
  DEMO_FLOOD_RAINFALL,
  DEMO_RIVER_REPORT,
  DEMO_WEATHER_REPORT,
  FLOOD_MONITORING_REGIONS,
} from "./data/floodRegions.ts";
import { runFloodPredictionEngine } from './utils/floodPredictionEngine';
import { generateComprehensiveFloodReportPdf } from './utils/pdfReportGenerator';
import { floodApi, PlatformConnectorStatus } from './services/floodApi';

interface PrefillDetectionParams {
  regionName: string;
  lat: number;
  lon: number;
  bbox: [number, number, number, number];
  beforeDate?: string;
  afterDate?: string;
  sensorSource: string;
}

const DEFAULT_THRESHOLDS: AlertThresholdConfig = {
  forecastRainfall24hMm: 50,
  riskScoreThreshold: 60,
  riverDischargeRatioThreshold: 1.5,
  observedFloodPctThreshold: 5,
};

const FloodPlatformApp: React.FC = () => {
  const { user } = useAuth();
  const [activeView, setActiveView] = useState<FloodView>('command');
  const [dataMode, setDataMode] = useState<DataMode>('live');

  // Regions (Presets + Persisted Custom Regions)
  const [customRegions, setCustomRegions] = useState<FloodRegionPreset[]>([]);
  const regions = useMemo(() => {
    const map = new Map<string, FloodRegionPreset>();
    FLOOD_MONITORING_REGIONS.forEach((r) => map.set(r.code, r));
    customRegions.forEach((r) => map.set(r.code, r));
    return Array.from(map.values());
  }, [customRegions]);
  const [selectedRegion, setSelectedRegion] = useState<FloodRegionPreset>(FLOOD_MONITORING_REGIONS[0]);

  // Prediction Controls
  const [horizonHours, setHorizonHours] = useState<PredictionHorizonHours>(24);
  const [modelType, setModelType] = useState<PredictionModelType>('random_forest_ensemble');

  // Live / Demo Telemetry State
  const [weather, setWeather] = useState<WeatherForecastReport | null>(null);
  const [river, setRiver] = useState<RiverMonitoringReport | null>(null);
  const [elevation, setElevation] = useState<ElevationContext | null>(null);
  const [scenes, setScenes] = useState<SatelliteSceneObservation[]>([]);
  const [activeRainfall, setActiveRainfall] = useState<RainfallReport | null>(null);
  const [activeImpact, setActiveImpact] = useState<FloodImpactAssessment | null>(null);
  const [apiErrors, setApiErrors] = useState<{ weather?: string; river?: string; elevation?: string }>({});
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Persistent PostgreSQL State
  const [analyses, setAnalyses] = useState<FloodAnalysisRecord[]>([]);
  const [predictions, setPredictions] = useState<FloodPredictionRecord[]>([]);
  const [alerts, setAlerts] = useState<FloodAlertRecord[]>([]);
  const [reports, setReports] = useState<GeneratedReportEntry[]>([]);
  const [connectorStatus, setConnectorStatus] = useState<PlatformConnectorStatus | null>(null);
  const [thresholds, setThresholds] = useState<AlertThresholdConfig>(DEFAULT_THRESHOLDS);

  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [triggerDemoRun, setTriggerDemoRun] = useState(false);
  const [prefillParams, setPrefillParams] = useState<PrefillDetectionParams | null>(null);
  const [satelliteInitialTab, setSatelliteInitialTab] = useState<'retrieve' | 'verify'>('retrieve');

  // Load persisted analyses, predictions, alerts, custom regions, reports, and connector status
  const loadPersistedData = useCallback(async () => {
    try {
      const [statusRes, analysesRes, alertsRes, predsRes, regionsRes, reportsRes] = await Promise.all([
        floodApi.getStatus().catch(() => null),
        floodApi.listAnalyses().catch(() => []),
        floodApi.listAlerts().catch(() => []),
        floodApi.listPredictions().catch(() => []),
        floodApi.listCustomRegions().catch(() => []),
        floodApi.listGeneratedReports().catch(() => []),
      ]);
      if (statusRes) setConnectorStatus(statusRes);
      setAnalyses(analysesRes);
      setAlerts(alertsRes);
      setPredictions(predsRes);
      setCustomRegions(regionsRes);
      setReports(reportsRes);
      setSelectedAnalysisId((prev) => prev || analysesRes[0]?.id || null);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    loadPersistedData();
  }, [loadPersistedData, user?.uid]);

  // Synchronize live Weather/Forecast, Copernicus GloFAS River Discharge, DEM Elevation, Sentinel-1 SAR, and Rainfall
  const refreshRegionData = useCallback(async (region: FloodRegionPreset, mode: DataMode) => {
    setApiErrors({});

    if (mode === 'demo') {
      setWeather({
        ...DEMO_WEATHER_REPORT,
        regionName: region.name,
        lat: region.lat,
        lon: region.lon,
      });
      setRiver({
        ...DEMO_RIVER_REPORT,
        regionCode: region.code,
        regionName: region.name,
        riverBasin: region.riverBasin,
        lat: region.lat,
        lon: region.lon,
      });
      setElevation({
        ...DEMO_ELEVATION_CONTEXT,
        lat: region.lat,
        lon: region.lon,
      });
      setActiveRainfall({
        ...DEMO_FLOOD_RAINFALL,
        regionName: region.name,
        lat: region.lat,
        lon: region.lon,
      });
      setActiveImpact({
        ...DEMO_FLOOD_IMPACT_FALLBACK,
        regionName: region.name,
        bbox: region.bbox,
      });
      setLastSyncAt(new Date().toISOString());
      return;
    }

    setSyncing(true);
    const nextErrors: { weather?: string; river?: string; elevation?: string } = {};
    try {
      const endDate = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);

      const [weatherRes, riverRes, elevRes, sceneRes, rainRes] = await Promise.allSettled([
        floodApi.fetchWeatherForecast({
          lat: region.lat,
          lon: region.lon,
          upstreamLat: region.upstreamLat,
          upstreamLon: region.upstreamLon,
          regionName: region.name,
        }),
        floodApi.fetchRiverMonitoring({
          lat: region.lat,
          lon: region.lon,
          regionCode: region.code,
          regionName: region.name,
          riverBasin: region.riverBasin,
        }),
        floodApi.fetchElevation(region.lat, region.lon),
        floodApi.searchSatelliteScenes({
          lat: region.lat,
          lon: region.lon,
          aoiBbox: region.bbox,
          startDate,
          endDate,
          collection: 'sentinel-1-rtc',
          regionName: region.name,
        }),
        floodApi.fetchRainfall({
          lat: region.lat,
          lon: region.lon,
          window: '24h',
          regionName: region.name,
        }),
      ]);

      if (weatherRes.status === 'fulfilled') {
        setWeather(weatherRes.value);
      } else {
        setWeather(null);
        nextErrors.weather = weatherRes.reason?.message || 'Open-Meteo weather API unavailable';
      }

      if (riverRes.status === 'fulfilled') {
        setRiver(riverRes.value);
      } else {
        setRiver(null);
        nextErrors.river = riverRes.reason?.message || 'Copernicus GloFAS river API unavailable';
      }

      if (elevRes.status === 'fulfilled') {
        setElevation(elevRes.value);
      } else {
        setElevation(null);
        nextErrors.elevation = elevRes.reason?.message || 'Copernicus DEM elevation API unavailable';
      }

      if (sceneRes.status === 'fulfilled' && sceneRes.value.scenes) {
        setScenes(sceneRes.value.scenes);
      }
      if (rainRes.status === 'fulfilled') {
        setActiveRainfall(rainRes.value);
      }

      setApiErrors(nextErrors);
      setLastSyncAt(new Date().toISOString());
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    refreshRegionData(selectedRegion, dataMode);
  }, [selectedRegion, dataMode, refreshRegionData]);

  // Clear stale region-scoped impact when switching regions in Live Mode
  useEffect(() => {
    if (dataMode === 'live') {
      setActiveImpact(null);
    }
  }, [selectedRegion.code, dataMode]);

  // Continuously compute Transparent Pre-Flood Prediction (NO mandatory satellite upload!)
  const prediction = useMemo<FloodPredictionRecord>(
    () =>
      runFloodPredictionEngine({
        region: selectedRegion,
        mode: dataMode,
        horizonHours,
        modelType,
        weather,
        river,
        elevation,
      }),
    [selectedRegion, dataMode, horizonHours, modelType, weather, river, elevation]
  );

  const activeRecord = useMemo(() => {
    if (selectedAnalysisId) {
      const found = analyses.find((a) => a.id === selectedAnalysisId);
      if (found) return found;
    }
    const modeMatched = analyses.find((a) => a.mode === dataMode);
    return modeMatched || analyses[0] || null;
  }, [analyses, selectedAnalysisId, dataMode]);

  const openAlertsCount = useMemo(
    () => alerts.filter((a) => a.mode === dataMode && a.status !== 'resolved').length,
    [alerts, dataMode]
  );

  const modeAnalysesCount = useMemo(
    () => analyses.filter((a) => a.mode === dataMode).length,
    [analyses, dataMode]
  );

  const handleAnalysisComplete = (record: FloodAnalysisRecord) => {
    setAnalyses((prev) => {
      const exists = prev.some((p) => p.id === record.id);
      return exists ? prev.map((p) => (p.id === record.id ? record : p)) : [record, ...prev];
    });
    setSelectedAnalysisId(record.id);
    if (record.impact) setActiveImpact(record.impact);
    floodApi
      .listAlerts()
      .then((list) => setAlerts(list))
      .catch(() => {});
  };

  const handleUpdateImpact = (impact: FloodImpactAssessment, recordId?: string) => {
    setActiveImpact(impact);
    if (recordId) {
      setAnalyses((prev) => prev.map((a) => (a.id === recordId ? { ...a, impact } : a)));
    }
  };

  const handleManualGaugeAdded = (entry: ManualRiverGaugeEntry) => {
    setRiver((prev) =>
      prev
        ? { ...prev, manualGauges: [entry, ...prev.manualGauges] }
        : {
            regionCode: selectedRegion.code,
            regionName: selectedRegion.name,
            riverBasin: selectedRegion.riverBasin,
            lat: selectedRegion.lat,
            lon: selectedRegion.lon,
            mode: dataMode,
            glofas: {
              available: false,
              source: 'Copernicus GloFAS v4',
              retrievedAt: new Date().toISOString(),
              observationDate: null,
              currentDischargeM3s: null,
              previousDischargeM3s: null,
              changePct: null,
              forecastPeakM3s: null,
              historicalMeanM3s: null,
              historicalP75M3s: null,
              trend: 'unavailable',
              series: [],
              caveat: 'Manual river gauge observation attached.',
            },
            manualGauges: [entry],
            officialGaugeIntegrationNote: 'Authorized manual gauge observation recorded.',
          }
    );
  };

  const handleExplanationSaved = (recordId: string, explanation: string) => {
    setAnalyses((prev) => prev.map((a) => (a.id === recordId ? { ...a, aiExplanation: explanation } : a)));
  };

  const handleDeleteAnalysis = (recordId: string) => {
    setAnalyses((prev) => prev.filter((a) => a.id !== recordId));
    setAlerts((prev) => prev.filter((al) => al.analysisId !== recordId));
    setSelectedAnalysisId((prev) => (prev === recordId ? null : prev));
  };

  const handleAlertCreated = (created: FloodAlertRecord) => {
    setAlerts((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
  };

  const handleAlertUpdated = (updated: FloodAlertRecord) => {
    setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  };

  const handlePredictionSaved = (saved: FloodPredictionRecord) => {
    setPredictions((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
  };

  const handleReportLogged = (entry: GeneratedReportEntry) => {
    setReports((prev) => [entry, ...prev.filter((r) => r.id !== entry.id)]);
  };

  const handleCustomRegionSaved = (region: FloodRegionPreset) => {
    setCustomRegions((prev) => [region, ...prev.filter((r) => r.code !== region.code)]);
  };

  const handleOpenAnalysis = (id: string) => {
    setSelectedAnalysisId(id);
    setSatelliteInitialTab('verify');
    setActiveView('satellite');
  };

  const handleViewOnMap = (id: string) => {
    setSelectedAnalysisId(id);
    setActiveView('map');
  };

  const handleOpenImpactRisk = (id: string) => {
    setSelectedAnalysisId(id);
    setActiveView('impact');
  };

  const handleRunFloodDemo = () => {
    setDataMode('demo');
    setTriggerDemoRun(true);
    setSatelliteInitialTab('verify');
    setActiveView('satellite');
  };

  const handleDownloadPredictionPdf = async () => {
    await generateComprehensiveFloodReportPdf({
      region: selectedRegion,
      prediction,
      weather,
      river,
      elevation,
      analysis: activeRecord,
      impact: activeRecord?.impact || activeImpact,
      aiSummary: activeRecord?.aiExplanation || null,
    });
    const logged = await floodApi.logGeneratedReport(
      activeRecord?.id || null,
      selectedRegion.name,
      prediction.id
    );
    if (logged) handleReportLogged(logged);
  };

  return (
    <FloodShell
      activeView={activeView}
      onNavigate={setActiveView}
      dataMode={dataMode}
      onDataModeChange={setDataMode}
      regions={regions}
      selectedRegion={selectedRegion}
      onSelectRegion={setSelectedRegion}
      onCustomRegionSaved={handleCustomRegionSaved}
      openAlertsCount={openAlertsCount}
      analysesCount={modeAnalysesCount}
    >
      {activeView === 'command' && (
        <FloodCommandCentrePage
          dataMode={dataMode}
          onDataModeChange={setDataMode}
          regions={regions}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          onCustomRegionSaved={handleCustomRegionSaved}
          horizonHours={horizonHours}
          onHorizonChange={setHorizonHours}
          prediction={prediction}
          weather={weather}
          river={river}
          elevation={elevation}
          scenes={scenes}
          latestScene={scenes[0] || null}
          activeRainfall={activeRainfall}
          analyses={analyses}
          alerts={alerts}
          activeImpact={activeImpact}
          syncing={syncing}
          onRefreshRegionData={() => refreshRegionData(selectedRegion, dataMode)}
          onNavigate={setActiveView}
          onOpenAnalysis={handleOpenAnalysis}
          onRunFloodDemo={handleRunFloodDemo}
        />
      )}

      {activeView === 'prediction' && (
        <FloodPredictionPage
          dataMode={dataMode}
          selectedRegion={selectedRegion}
          horizonHours={horizonHours}
          onHorizonChange={setHorizonHours}
          modelType={modelType}
          onModelTypeChange={setModelType}
          prediction={prediction}
          weather={weather}
          river={river}
          elevation={elevation}
          syncing={syncing}
          onRefreshTelemetry={() => refreshRegionData(selectedRegion, dataMode)}
          onPredictionSaved={handlePredictionSaved}
          onAlertCreated={handleAlertCreated}
          onOpenMap={() => setActiveView('map')}
          onOpenImpact={() => setActiveView('impact')}
          onDownloadPdf={handleDownloadPredictionPdf}
        />
      )}

      {activeView === 'monitoring' && (
        <LiveMonitoringPage
          dataMode={dataMode}
          selectedRegion={selectedRegion}
          weather={weather}
          river={river}
          elevation={elevation}
          activeRainfall={activeRainfall}
          onRainfallLoaded={setActiveRainfall}
          onManualGaugeAdded={handleManualGaugeAdded}
          syncing={syncing}
          lastSyncAt={lastSyncAt}
          apiErrors={apiErrors}
          onRefreshAll={() => refreshRegionData(selectedRegion, dataMode)}
        />
      )}

      {activeView === 'satellite' && (
        <SatelliteIntelligencePage
          dataMode={dataMode}
          onDataModeChange={setDataMode}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          scenes={scenes}
          onScenesLoaded={setScenes}
          connectorStatus={connectorStatus}
          activeRecord={activeRecord}
          triggerDemoRun={triggerDemoRun}
          onClearTriggerDemo={() => setTriggerDemoRun(false)}
          prefillParams={prefillParams}
          onSetPrefill={setPrefillParams}
          onClearPrefill={() => setPrefillParams(null)}
          onAnalysisComplete={handleAnalysisComplete}
          onViewOnMap={handleViewOnMap}
          onOpenImpactRisk={handleOpenImpactRisk}
          initialTab={satelliteInitialTab}
        />
      )}

      {activeView === 'map' && (
        <FloodGisMapPage
          analyses={analyses}
          dataMode={dataMode}
          regions={regions}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          prediction={prediction}
          weather={weather}
          river={river}
          elevation={elevation}
          scenes={scenes}
          activeRainfall={activeRainfall}
          activeImpact={activeImpact}
          focusedAnalysisId={selectedAnalysisId}
          onOpenAnalysis={handleOpenAnalysis}
          onOpenPrediction={() => setActiveView('prediction')}
        />
      )}

      {activeView === 'impact' && (
        <FloodImpactRiskPage
          activeRecord={activeRecord}
          selectedRegion={selectedRegion}
          prediction={prediction}
          activeImpact={activeImpact}
          onUpdateImpact={handleUpdateImpact}
        />
      )}

      {activeView === 'alerts' && (
        <FloodAlertsPage
          alerts={alerts}
          dataMode={dataMode}
          selectedRegion={selectedRegion}
          prediction={prediction}
          weather={weather}
          river={river}
          thresholds={thresholds}
          onUpdateThresholds={setThresholds}
          onAlertCreated={handleAlertCreated}
          onAlertUpdated={handleAlertUpdated}
          onOpenAnalysis={handleOpenAnalysis}
          onOpenPrediction={() => setActiveView('prediction')}
        />
      )}

      {activeView === 'response' && (
        <EmergencyResponsePage
          activeRecord={activeRecord}
          dataMode={dataMode}
          selectedRegion={selectedRegion}
          prediction={prediction}
          activeImpact={activeImpact}
          onUpdateImpact={handleUpdateImpact}
          onOpenGisMap={() => setActiveView('map')}
        />
      )}

      {activeView === 'history' && (
        <FloodHistoryPage
          analyses={analyses}
          predictions={predictions}
          modelType={modelType}
          onModelTypeChange={setModelType}
          dataMode={dataMode}
          onOpenAnalysis={handleOpenAnalysis}
          onViewOnMap={handleViewOnMap}
          onDeleteAnalysis={handleDeleteAnalysis}
        />
      )}

      {activeView === 'reports' && (
        <ReportsAnalyticsPage
          selectedRegion={selectedRegion}
          prediction={prediction}
          weather={weather}
          river={river}
          elevation={elevation}
          analyses={analyses}
          activeRecord={activeRecord}
          activeRainfall={activeRainfall}
          activeImpact={activeImpact}
          reports={reports}
          onSelectAnalysis={(id) => setSelectedAnalysisId(id)}
          onExplanationSaved={handleExplanationSaved}
          onReportLogged={handleReportLogged}
        />
      )}
    </FloodShell>
  );
};

export function App() {
  return (
    <DefensiveErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <FloodPlatformApp />
        </AuthProvider>
      </ThemeProvider>
    </DefensiveErrorBoundary>
  );
}

export default App;
