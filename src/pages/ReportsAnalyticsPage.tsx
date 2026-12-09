import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Download,
  FileBarChart2,
  FileText,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {
  ElevationContext,
  FloodAnalysisRecord,
  FloodAssistantMessage,
  FloodImpactAssessment,
  FloodPredictionRecord,
  FloodRegionPreset,
  GeneratedReportEntry,
  RainfallReport,
  RiverMonitoringReport,
  WeatherForecastReport,
} from '../types/flood';
import { floodApi } from '../services/floodApi';
import {
  generateComprehensiveFloodReportPdf,
  generateFloodSituationPdf,
} from '../utils/pdfReportGenerator';

interface ReportsAnalyticsPageProps {
  selectedRegion: FloodRegionPreset;
  prediction: FloodPredictionRecord;
  weather: WeatherForecastReport | null;
  river: RiverMonitoringReport | null;
  elevation: ElevationContext | null;
  analyses: FloodAnalysisRecord[];
  activeRecord: FloodAnalysisRecord | null;
  activeRainfall: RainfallReport | null;
  activeImpact: FloodImpactAssessment | null;
  reports: GeneratedReportEntry[];
  onSelectAnalysis: (id: string) => void;
  onExplanationSaved: (id: string, explanation: string) => void;
  onReportLogged: (entry: GeneratedReportEntry) => void;
}

const FLOOD_INTELLIGENCE_PROMPTS: string[] = [
  'Is my selected region at high flood risk?',
  'Why is this region classified as high risk?',
  'How much rainfall is forecast?',
  'Is the river level increasing?',
  'Which villages are potentially exposed?',
  'What should authorities prepare?',
  'What does the satellite image show?',
  'Explain the flood risk map.',
];

export const ReportsAnalyticsPage: React.FC<ReportsAnalyticsPageProps> = ({
  selectedRegion,
  prediction,
  weather,
  river,
  elevation,
  analyses,
  activeRecord,
  activeRainfall,
  activeImpact,
  reports,
  onSelectAnalysis,
  onExplanationSaved,
  onReportLogged,
}) => {
  const [messages, setMessages] = useState<FloodAssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [latestAiBrief, setLatestAiBrief] = useState<string | null>(activeRecord?.aiExplanation || null);
  const [exportingComprehensive, setExportingComprehensive] = useState(false);
  const [exportingSatelliteId, setExportingSatelliteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const selectedAnalysis = activeRecord || analyses[0] || null;
  const effectiveImpact = selectedAnalysis?.impact || activeImpact || null;
  const effectiveRainfall = selectedAnalysis?.rainfall || activeRainfall || null;

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }, 50);
  };

  const handleGenerateBrief = async () => {
    setGeneratingBrief(true);
    setError(null);
    try {
      const res = await floodApi.generateFloodBrief({
        analysis: selectedAnalysis,
        prediction,
        weather,
        river,
        elevation,
        rainfall: effectiveRainfall,
        impact: effectiveImpact,
        region: selectedRegion,
      });
      setLatestAiBrief(res.explanation);
      setMessages((prev) => [
        ...prev,
        {
          id: `brief-${Date.now()}`,
          role: 'assistant',
          content: res.explanation,
          timestamp: new Date().toISOString(),
        },
      ]);
      if (selectedAnalysis) {
        onExplanationSaved(selectedAnalysis.id, res.explanation);
        floodApi.updateExplanation(selectedAnalysis.id, res.explanation).catch(() => {});
      }
      scrollToBottom();
    } catch (err: any) {
      setError(err?.message || 'Unable to generate grounded flood situation brief right now.');
    } finally {
      setGeneratingBrief(false);
    }
  };

  const handleAsk = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || sending) return;

    setError(null);
    const userMsg: FloodAssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    scrollToBottom();

    try {
      const res = await floodApi.askFloodAssistant({
        question: q,
        analysis: selectedAnalysis,
        prediction,
        weather,
        river,
        elevation,
        rainfall: effectiveRainfall,
        impact: effectiveImpact,
        region: selectedRegion,
        history: nextHistory,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          timestamp: new Date().toISOString(),
        },
      ]);
      scrollToBottom();
    } catch (err: any) {
      setError(err?.message || 'Unable to contact AI Flood Intelligence Assistant.');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err?.message || 'Request failed. Please retry.',
          timestamp: new Date().toISOString(),
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleDownloadComprehensivePdf = async () => {
    setExportingComprehensive(true);
    try {
      await generateComprehensiveFloodReportPdf({
        region: selectedRegion,
        prediction,
        weather,
        river,
        elevation,
        analysis: selectedAnalysis,
        impact: effectiveImpact,
        aiSummary: latestAiBrief,
      });
      const logged = await floodApi.logGeneratedReport(
        selectedAnalysis?.id || null,
        selectedRegion.name,
        prediction.id
      );
      if (logged) onReportLogged(logged);
    } finally {
      setExportingComprehensive(false);
    }
  };

  const handleDownloadSatellitePdf = async (rec: FloodAnalysisRecord) => {
    setExportingSatelliteId(rec.id);
    try {
      await generateFloodSituationPdf(rec);
      const logged = await floodApi.logGeneratedReport(rec.id, rec.location.name, null);
      if (logged) onReportLogged(logged);
    } finally {
      setExportingSatelliteId(null);
    }
  };

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* PART A: Comprehensive Flood Intelligence PDF Report Builder */}
      <section className="dw-panel p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileBarChart2 className="w-4 h-4 text-[#10b981]" />
              <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                Downloadable Flood Intelligence Report Generator (PDF)
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-3xl">
              Exports a complete operational dossier for <strong>{selectedRegion.name}</strong> containing predicted
              risk ({prediction.riskCategory}, {prediction.horizonHours}h), weather &amp; forecast rainfall, GloFAS
              river discharge, DEM elevation/slope, 11 risk factors, satellite observations (if available), OSM
              exposed infrastructure, recommended actions, and model limitations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={handleDownloadComprehensivePdf}
              disabled={exportingComprehensive}
              className="dw-btn-primary px-4 py-2 text-xs"
            >
              {exportingComprehensive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download Full Predictive + Satellite PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Selected Region</div>
            <div className="font-semibold text-[var(--text-primary)] truncate mt-0.5">{selectedRegion.name}</div>
            <div className="text-[10px] font-mono text-[var(--text-muted)]">{selectedRegion.riverBasin}</div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Predicted Flood Risk</div>
            <div className="font-mono font-bold text-[#fbbf24] mt-0.5">
              {prediction.riskCategory} ({prediction.riskScore}/100)
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)]">Horizon: {prediction.horizonHours}h</div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Satellite Verification</div>
            <div className="font-mono font-semibold text-[#22d3ee] mt-0.5">
              {selectedAnalysis ? `${selectedAnalysis.metrics.floodedAreaPct.toFixed(1)}% flooded` : 'Optional / None'}
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              {selectedAnalysis ? selectedAnalysis.id : 'Pre-flood report ready'}
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[10px] text-[var(--text-muted)]">Generated Reports Audit</div>
            <div className="font-mono font-bold text-[#10b981] mt-0.5">{reports.length} logged</div>
            <div className="text-[10px] text-[var(--text-muted)]">Cloud SQL ledger</div>
          </div>
        </div>
      </section>

      {/* PART B: Grounded AI Flood Explanation Assistant */}
      <section className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Left Context Sidebar */}
        <div className="dw-panel p-4 flex flex-col gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)] mb-1">
              Grounded Evidence Context
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Every assistant answer is strictly grounded in your active region telemetry and tags each statement as
              [Observation], [Forecast], [Model Prediction], or [Historical Data].
            </p>
          </div>

          <div className="p-3 rounded-md bg-[var(--background)] border border-[#10b981]/35 space-y-1.5 text-[11px] font-mono">
            <div className="text-[#10b981] font-semibold uppercase text-[10px]">Active Region Attached</div>
            <div className="text-[var(--text-primary)] font-sans font-semibold">{selectedRegion.name}</div>
            <div className="text-[var(--text-secondary)]">
              Risk: {prediction.riskCategory} ({prediction.riskScore}/100 · {prediction.horizonHours}h)
            </div>
            <div className="text-[var(--text-secondary)]">
              24h Rain: {weather ? `${weather.forecastRainfall.next24hMm.toFixed(1)} mm` : 'Unavailable'}
            </div>
            <div className="text-[var(--text-secondary)]">
              River:{' '}
              {river?.glofas.currentDischargeM3s != null
                ? `${river.glofas.currentDischargeM3s.toFixed(0)} m³/s (${river.glofas.trend})`
                : 'Unavailable'}
            </div>
            <div className="text-[var(--text-secondary)]">
              OSM Exposure:{' '}
              {effectiveImpact ? `${effectiveImpact.counts.settlementsIntersecting} settlements` : 'Not queried'}
            </div>
          </div>

          <button
            onClick={handleGenerateBrief}
            disabled={generatingBrief}
            className="w-full dw-btn-primary py-2 text-xs justify-center"
          >
            {generatingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            <span>Generate Situation Brief</span>
          </button>

          {analyses.length > 0 && (
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                Attach Satellite Verification (Optional)
              </div>
              <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                {analyses.map((a) => {
                  const active = selectedAnalysis?.id === a.id;
                  return (
                    <div
                      key={a.id}
                      className={`p-2 rounded border text-xs flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#0d3b2e] border-[#10b981]/50 text-white'
                          : 'bg-[var(--background)] border-[var(--border)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectAnalysis(a.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="font-semibold truncate">{a.location.name}</div>
                        <div className="text-[10px] font-mono opacity-75">
                          {a.metrics.floodedAreaPct.toFixed(1)}% · {a.id}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSatellitePdf(a)}
                        disabled={exportingSatelliteId === a.id}
                        className="p-1.5 rounded bg-black/25 hover:bg-black/40 cursor-pointer"
                        title="Download Satellite Report PDF"
                      >
                        {exportingSatelliteId === a.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3 text-[#22d3ee]" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Main AI Explanation Assistant */}
        <div className="lg:col-span-3 dw-panel flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#22d3ee]" />
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                DOOMWATCH AI Flood Explanation Assistant
              </span>
            </div>
            <span className="text-[11px] font-mono text-[#10b981] flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Evidence-Grounded · Tags [Observation] / [Forecast] / [Model Prediction]</span>
            </span>
          </div>

          {/* 8 Required Section 15 Flood Intelligence Queries */}
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--background)]/60">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[#22d3ee]" />
              <span>Recommended Operational Questions (Works Without Satellite Upload)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FLOOD_INTELLIGENCE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => handleAsk(prompt)}
                  disabled={sending}
                  className="text-[11px] px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:border-[#22d3ee]/50 hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Messages Thread */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[340px] max-h-[500px]">
            {messages.length === 0 ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-lg bg-[#0d3b2e]/60 border border-[#10b981]/30 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <div className="font-semibold text-[var(--text-primary)] mb-1">
                    Ready to explain flood risk &amp; observations for {selectedRegion.name}
                  </div>
                  Click any of the 8 questions above, click <strong>Generate Situation Brief</strong>, or ask about
                  forecast rainfall, rising river discharge, potentially exposed villages, preparedness priorities, or
                  satellite flood verification.
                </div>
                {latestAiBrief && (
                  <div className="p-4 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    <div className="text-[10px] font-mono uppercase text-[#22d3ee] mb-1.5">
                      Latest Grounded Situation Brief
                    </div>
                    {latestAiBrief}
                  </div>
                )}
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {m.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-md bg-[#0d3b2e] border border-[#10b981]/40 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3.5 h-3.5 text-[#22d3ee]" />
                    </div>
                  )}
                  <div
                    className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[#10b981] text-[#031710] font-medium'
                        : m.error
                        ? 'bg-[#ef4444]/10 border border-[#ef4444]/40 text-[#fca5a5]'
                        : 'bg-[var(--background)] border border-[var(--border)] text-[var(--text-primary)]'
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.role === 'user' && (
                    <div className="w-7 h-7 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#22d3ee]" />
                <span>Grounding response in live weather, GloFAS river, prediction, and satellite data...</span>
              </div>
            )}
          </div>

          {error && (
            <div className="mx-4 mb-2 p-2.5 rounded bg-[#ef4444]/10 border border-[#ef4444]/40 text-xs text-[#fca5a5] flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk(input);
            }}
            className="p-3 border-t border-[var(--border)] flex items-center gap-2 bg-[var(--background)]/40"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={`Ask about ${selectedRegion.name} flood risk, forecast rainfall, river level, villages, or map...`}
              className="flex-1 px-3 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[#22d3ee]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="dw-btn-primary px-3.5 py-2 text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </section>

      {/* PART C: Generated Reports Audit Ledger */}
      {reports.length > 0 && (
        <section className="dw-panel overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)]">
            <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
              Generated Flood Intelligence Reports Log ({reports.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--background)] text-[var(--text-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2 font-semibold">Report ID</th>
                  <th className="px-4 py-2 font-semibold">Region</th>
                  <th className="px-4 py-2 font-semibold">Linked Prediction / Analysis</th>
                  <th className="px-4 py-2 font-semibold">Format</th>
                  <th className="px-4 py-2 font-semibold text-right">Generated At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {reports.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono text-[#22d3ee]">{r.id}</td>
                    <td className="px-4 py-2 text-[var(--text-primary)]">{r.regionName}</td>
                    <td className="px-4 py-2 font-mono text-[var(--text-muted)]">
                      {r.predictionId || r.analysisId || 'Standalone'}
                    </td>
                    <td className="px-4 py-2 font-mono text-[#10b981]">{r.reportFormat}</td>
                    <td className="px-4 py-2 font-mono text-[var(--text-muted)] text-right">
                      {r.createdAt.slice(0, 19).replace('T', ' ')}Z
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
