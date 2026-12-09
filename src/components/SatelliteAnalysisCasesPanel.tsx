import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { SatelliteTestCaseRecord } from '../types/flood';
import { floodApi } from '../services/floodApi';

export const SatelliteAnalysisCasesPanel: React.FC = () => {
  const [cases, setCases] = useState<SatelliteTestCaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCases = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await floodApi.listSatelliteTestCases();
      setCases(res.cases);
    } catch (err: any) {
      setError(err?.message || 'Unable to load satellite validation test cases.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCases();
  }, []);

  const runSingleCase = async (caseId: string) => {
    setError(null);
    setRunningIds((prev) => ({ ...prev, [caseId]: true }));
    setCases((prev) =>
      prev.map((c) =>
        c.caseId === caseId
          ? { ...c, processingStatus: 'running', validationStatus: 'running', actualResult: 'Executing live validation pipeline...' }
          : c
      )
    );
    try {
      const res = await floodApi.runSatelliteTestCase(caseId);
      setCases((prev) => prev.map((c) => (c.caseId === caseId ? res.testCase : c)));
    } catch (err: any) {
      setCases((prev) =>
        prev.map((c) =>
          c.caseId === caseId
            ? {
                ...c,
                processingStatus: 'failed',
                validationStatus: 'fail',
                actualResult: err?.message || 'Test runner network failure',
                lastRunAt: new Date().toISOString(),
              }
            : c
        )
      );
    } finally {
      setRunningIds((prev) => ({ ...prev, [caseId]: false }));
    }
  };

  const runAllCases = async () => {
    if (runningAll || cases.length === 0) return;
    setRunningAll(true);
    for (const tc of cases) {
      await runSingleCase(tc.caseId);
    }
    setRunningAll(false);
  };

  const passCount = cases.filter((c) => c.validationStatus === 'pass').length;
  const failCount = cases.filter((c) => c.validationStatus === 'fail').length;
  const notRunCount = cases.filter((c) => c.validationStatus === 'not_run').length;

  return (
    <div className="max-w-[1460px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Banner clearly separating test suite from operational live satellite observations */}
      <section className="dw-panel p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#EAB308]" />
              <h2 className="font-display font-semibold text-base sm:text-lg text-[var(--text-primary)]">
                Satellite Analysis Cases &amp; Pipeline Validation Suite
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#EAB308]/40 bg-[#EAB308]/10 text-[#FDE047]">
                VALIDATION SCENARIOS · SEPARATE FROM LIVE ACQUISITIONS
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-3xl">
              Each test executes the real AOI validator, STAC asset verifier, Sentinel-1 RTC backscatter detector,
              permanent-water subtraction, and retry controller. Pass/Fail outcomes are computed strictly from actual
              execution results against expected assertions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadCases}
              disabled={loading || runningAll}
              className="dw-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reset Suite</span>
            </button>
            <button
              type="button"
              onClick={runAllCases}
              disabled={loading || runningAll}
              className="dw-btn-primary px-4 py-2 text-xs whitespace-nowrap"
            >
              {runningAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{runningAll ? 'Running All 9 Cases...' : 'Run All 9 Validation Tests'}</span>
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[11px] text-[var(--text-muted)]">Total Scenarios</div>
            <div className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              {cases.length}
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[#22C55E]/30">
            <div className="text-[11px] text-[var(--text-muted)]">Passed</div>
            <div className="font-mono text-lg font-bold text-[#22C55E] tabular-nums mt-0.5">
              {passCount}
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[#DC2626]/30">
            <div className="text-[11px] text-[var(--text-muted)]">Failed</div>
            <div className="font-mono text-lg font-bold text-[#DC2626] tabular-nums mt-0.5">
              {failCount}
            </div>
          </div>
          <div className="p-3 rounded bg-[var(--background)] border border-[var(--border)]">
            <div className="text-[11px] text-[var(--text-muted)]">Not Run</div>
            <div className="font-mono text-lg font-bold text-[var(--text-muted)] tabular-nums mt-0.5">
              {notRunCount}
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded bg-[#DC2626]/10 border border-[#DC2626]/35 text-xs text-[#FCA5A5] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Test Cases Table / Responsive List */}
      {loading ? (
        <div className="dw-panel p-10 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#06B6D4]" />
          <span>Loading validation suite...</span>
        </div>
      ) : (
        <section className="dw-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--background)] text-[10px] font-mono uppercase text-[var(--text-muted)]">
                  <th className="py-3 px-3.5 whitespace-nowrap">Case ID</th>
                  <th className="py-3 px-3.5">Scenario &amp; Region / AOI</th>
                  <th className="py-3 px-3.5">Satellite Scene ID &amp; Date</th>
                  <th className="py-3 px-3.5">Expected Analysis Purpose</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Processing</th>
                  <th className="py-3 px-3.5">Actual Result</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Validation</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {cases.map((tc) => {
                  const isRunning = Boolean(runningIds[tc.caseId]);
                  return (
                    <tr key={tc.caseId} className="hover:bg-[var(--background)]/60 align-top">
                      <td className="py-3 px-3.5 font-mono font-semibold text-[#06B6D4] whitespace-nowrap">
                        <div>{tc.caseId}</div>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                            tc.inputType === 'live_stac_scene'
                              ? 'border-[#06B6D4]/35 bg-[#06B6D4]/10 text-[#67E8F9]'
                              : 'border-[#EAB308]/35 bg-[#EAB308]/10 text-[#FDE047]'
                          }`}
                        >
                          {tc.inputType === 'live_stac_scene' ? 'LIVE STAC' : 'SIMULATED TEST'}
                        </span>
                      </td>

                      <td className="py-3 px-3.5 min-w-[200px]">
                        <div className="font-semibold text-[var(--text-primary)]">{tc.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{tc.regionAoi}</div>
                      </td>

                      <td className="py-3 px-3.5 min-w-[180px] font-mono text-[11px]">
                        <div className="text-[var(--text-secondary)] break-all">{tc.sceneId}</div>
                        <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{tc.acquisitionDate}</div>
                      </td>

                      <td className="py-3 px-3.5 min-w-[210px] text-[var(--text-secondary)] leading-relaxed">
                        <div>{tc.expectedPurpose}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)] mt-1">
                          Expected: {tc.expectedStatus}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
                            tc.processingStatus === 'completed'
                              ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]'
                              : tc.processingStatus === 'running'
                              ? 'border-[#06B6D4]/40 bg-[#06B6D4]/10 text-[#67E8F9]'
                              : tc.processingStatus === 'failed'
                              ? 'border-[#DC2626]/40 bg-[#DC2626]/10 text-[#FCA5A5]'
                              : 'border-[var(--border)] bg-[var(--background)] text-[var(--text-muted)]'
                          }`}
                        >
                          {tc.processingStatus === 'running' && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                          {tc.processingStatus.replace('_', ' ')}
                        </span>
                        {tc.durationMs !== null && (
                          <div className="text-[10px] font-mono text-[var(--text-muted)] mt-1 tabular-nums">
                            {(tc.durationMs / 1000).toFixed(2)}s
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 min-w-[220px] text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {tc.actualResult}
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        {tc.validationStatus === 'pass' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold bg-[#22C55E]/15 border border-[#22C55E]/45 text-[#4ADE80]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            PASS
                          </span>
                        ) : tc.validationStatus === 'fail' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold bg-[#DC2626]/15 border border-[#DC2626]/45 text-[#F87171]">
                            <XCircle className="w-3.5 h-3.5" />
                            FAIL
                          </span>
                        ) : tc.validationStatus === 'running' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono bg-[#06B6D4]/15 border border-[#06B6D4]/45 text-[#67E8F9]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            TESTING
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono bg-[var(--background)] border border-[var(--border)] text-[var(--text-muted)]">
                            <Clock className="w-3.5 h-3.5" />
                            NOT RUN
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => runSingleCase(tc.caseId)}
                          disabled={isRunning || runningAll}
                          className="dw-btn-secondary px-2.5 py-1.5 text-[11px] whitespace-nowrap"
                        >
                          {isRunning ? (
                            <Loader2 className="w-3 h-3 animate-spin text-[#06B6D4]" />
                          ) : (
                            <Play className="w-3 h-3 text-[#22C55E]" />
                          )}
                          <span>{isRunning ? 'Running' : 'Run Test'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--background)] text-[11px] text-[var(--text-muted)] flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            <span>
              Validation results are isolated from operational flood alerts and never insert simulated test fixtures into live regional observations.
            </span>
          </div>
        </section>
      )}
    </div>
  );
};
