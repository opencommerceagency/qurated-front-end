import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play,
  GitFork,
  FileText,
  Clock,
  ArrowRight,
  Check,
  HelpCircle,
  AlertTriangle,
  XCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PageHeader, Card, StatusBadge } from '../components/ui';
import { useWorkspace } from '../context/useWorkspace';
import {
  IngestionRun,
  IngestionSource,
  formatFetchError,
  getSourceRuns,
  listIngestionSources,
} from '../services/api';

interface EnrichedIngestionRun extends IngestionRun {
  sourceName: string;
  sourceProtocol: string;
}

function formatRunTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(run: IngestionRun): string {
  if (typeof run.duration_seconds === 'number') {
    return `${run.duration_seconds.toFixed(2)}s`;
  }
  if (run.started_at && run.finished_at) {
    const ms = new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
    if (!Number.isNaN(ms) && ms >= 0) {
      return `${(ms / 1000).toFixed(2)}s`;
    }
  }
  return run.status === 'PROCESSING' ? 'In progress…' : '—';
}

export const RunHistoryPage: React.FC = () => {
  const {
    runs,
    sources,
    products,
    triggerSampleRun,
    setActiveScreen,
    isConnected,
    merchantId,
  } = useWorkspace();

  const [ingestionSources, setIngestionSources] = useState<IngestionSource[]>([]);
  const [ingestionRuns, setIngestionRuns] = useState<EnrichedIngestionRun[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('ALL');
  const [isLoadingIngestion, setIsLoadingIngestion] = useState<boolean>(true);
  const [ingestionError, setIngestionError] = useState<string | null>(null);

  const fetchAllIngestionData = useCallback(
    async (signal?: AbortSignal) => {
      const liveSources = await listIngestionSources(merchantId, { signal });
      const runGroups = await Promise.all(
        liveSources.map(async (src) => {
          try {
            const srcRuns = await getSourceRuns(src.id, merchantId, undefined, signal);
            return srcRuns.map((r) => ({
              ...r,
              sourceName: src.name,
              sourceProtocol: src.protocol,
            }));
          } catch {
            return [] as EnrichedIngestionRun[];
          }
        })
      );
      const merged = runGroups
        .flat()
        .sort(
          (a, b) =>
            new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
        );
      return { liveSources, merged };
    },
    [merchantId]
  );

  const loadLiveIngestionRuns = useCallback(async () => {
    setIsLoadingIngestion(true);
    setIngestionError(null);
    try {
      const { liveSources, merged } = await fetchAllIngestionData();
      setIngestionSources(liveSources);
      setIngestionRuns(merged);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setIngestionError(
        err instanceof Error
          ? err.message
          : 'Unable to load live ingestion runs from backend API.'
      );
    } finally {
      setIsLoadingIngestion(false);
    }
  }, [fetchAllIngestionData]);

  useEffect(() => {
    const controller = new AbortController();
    fetchAllIngestionData(controller.signal)
      .then(({ liveSources, merged }) => {
        if (!controller.signal.aborted) {
          setIngestionSources(liveSources);
          setIngestionRuns(merged);
          setIngestionError(null);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') {
          return;
        }
        setIngestionError(
          err instanceof Error
            ? err.message
            : 'Unable to load live ingestion runs from backend API.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingIngestion(false);
        }
      });
    return () => controller.abort();
  }, [fetchAllIngestionData]);

  const visibleIngestionRuns = useMemo(() => {
    if (selectedSourceId === 'ALL') return ingestionRuns;
    return ingestionRuns.filter((r) => r.source_id === selectedSourceId);
  }, [ingestionRuns, selectedSourceId]);

  const useLiveMetrics = !ingestionError && (isConnected || !isLoadingIngestion);

  const activeSourcesCount = useLiveMetrics
    ? ingestionSources.filter((s) => (s.status ?? 'ACTIVE') !== 'ARCHIVED').length
    : sources.filter((s) => s.status === 'active').length;

  const totalRunsCount = useLiveMetrics ? ingestionRuns.length : runs.length;

  const awaitingReviewCount = products.filter((p) => p.status !== 'Verified').length;

  return (
      <div>
        <PageHeader
            kicker="ENRICHMENT / OPERATIONS"
            title="Enrichment & ingestion run history"
            subtitle={
              ingestionRuns.length > 0 || isConnected
                  ? 'Live supplier ingestion runs and workspace enrichment history.'
                  : 'Live B1 ingestion run history alongside your local workspace preview.'
            }
            action={
              <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={() => loadLiveIngestionRuns()}
                    disabled={isLoadingIngestion}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-line bg-card hover:bg-well text-ink-900 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingIngestion ? 'animate-spin' : ''}`}
                  />
                  Refresh runs
                </button>
                <button
                    type="button"
                    onClick={triggerSampleRun}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Add preview run
                </button>
              </div>
            }
        />

        {/* 3 KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <Card className="p-5">
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400 mb-2">
              Runs in history
            </div>
            <div className="font-serif text-3xl text-ink-900 mb-3">
              {String(totalRunsCount).padStart(2, '0')}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-600">
              <GitFork className="w-3.5 h-3.5 text-ink-400" />
              <span>
              {useLiveMetrics
                  ? `${ingestionRuns.length} live ingestion runs`
                  : 'Shared with all seven views'}
            </span>
            </div>
          </Card>

          <Card className="p-5">
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400 mb-2">
              Active sources
            </div>
            <div className="font-serif text-3xl text-ink-900 mb-3">
              {String(activeSourcesCount).padStart(2, '0')}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-600">
              <FileText className="w-3.5 h-3.5 text-ink-400" />
              <span>
              {useLiveMetrics
                  ? 'Configured in ingestion API'
                  : 'From the source library'}
            </span>
            </div>
          </Card>

          <Card className="p-5">
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400 mb-2">
              Awaiting review
            </div>
            <div className="font-serif text-3xl text-ink-900 mb-3">
              {String(awaitingReviewCount).padStart(2, '0')}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-600">
              <Clock className="w-3.5 h-3.5 text-ink-400" />
              <span>Decisions sync to queue</span>
            </div>
          </Card>
        </div>

        {/* Live B1 Ingestion Runs Table */}
        <Card className="overflow-hidden mb-6">
          <div className="px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
                Live B1 Ingestion Pipeline
              </div>
              <h2 className="font-serif text-xl text-ink-900 mt-0.5">
                Supplier feed sync runs
              </h2>
            </div>

            <div className="flex items-center gap-3">
              {ingestionSources.length > 0 && (
                  <select
                      aria-label="Filter runs by source"
                      value={selectedSourceId}
                      onChange={(e) => setSelectedSourceId(e.target.value)}
                      className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-ink-900 focus:outline-none"
                  >
                    <option value="ALL">All sources ({ingestionSources.length})</option>
                    {ingestionSources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.name}
                        </option>
                    ))}
                  </select>
              )}

              <button
                  type="button"
                  onClick={() => setActiveScreen('library')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600 hover:text-ink-900"
              >
                Manage sources
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {ingestionError && (
              <div className="px-6 py-3 bg-red-50 border-b border-red-200 flex items-center justify-between gap-3 text-xs text-red-800">
            <span>
              <strong>API unreachable:</strong> {ingestionError}
            </span>
                <button
                    type="button"
                    onClick={() => loadLiveIngestionRuns()}
                    className="px-2.5 py-1 rounded border border-red-300 bg-card font-medium text-red-700 hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
              <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                <th className="py-3 px-6 font-medium">Source</th>
                <th className="py-3 px-4 font-medium">Started</th>
                <th className="py-3 px-4 font-medium">Duration</th>
                <th className="py-3 px-4 font-medium">Rows</th>
                <th className="py-3 px-4 font-medium">Outcome / Notes</th>
                <th className="py-3 px-6 font-medium text-right">Status</th>
              </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
              {isLoadingIngestion ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-6 text-center text-ink-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Loading ingestion runs from B1…
                    </span>
                    </td>
                  </tr>
              ) : visibleIngestionRuns.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-6 text-center text-ink-500">
                      No ingestion runs recorded yet. Trigger a sync from your sources list to see runs here.
                    </td>
                  </tr>
              ) : (
                  visibleIngestionRuns.map((run) => {
                    const hasRowWarnings =
                        run.status === 'COMPLETED' && (run.failed_rows ?? 0) > 0;
                    const mappedError =
                        run.status === 'FAILED' ? formatFetchError(run.error_message) : null;

                    return (
                        <tr key={run.id} className="hover:bg-well/40 transition-colors">
                          <td className="py-4 px-6">
                            <div className="font-medium text-ink-900">{run.sourceName}</div>
                            <div className="font-mono text-[11px] text-ink-400">
                              {run.sourceProtocol} · {run.id.slice(0, 8)}
                            </div>
                          </td>
                          <td className="py-4 px-4 font-mono text-[11px] text-ink-600">
                            {formatRunTimestamp(run.started_at)}
                          </td>
                          <td className="py-4 px-4 font-mono text-[11px] text-ink-600">
                            {formatDuration(run)}
                          </td>
                          <td className="py-4 px-4 text-ink-700">
                            {typeof run.total_rows === 'number' ? (
                                <span>
                            <strong>{run.valid_rows ?? 0}</strong> / {run.total_rows} valid
                          </span>
                            ) : (
                                '—'
                            )}
                          </td>
                          <td className="py-4 px-4 max-w-md">
                            {run.status === 'PROCESSING' && (
                                <span className="text-blue-700">
                            Download & normalization in progress…
                          </span>
                            )}
                            {run.status === 'COMPLETED' && !hasRowWarnings && (
                                <span className="text-ink-700">
                            {run.valid_rows ?? run.total_rows ?? 0} rows imported cleanly
                          </span>
                            )}
                            {hasRowWarnings && (
                                <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                                  {run.valid_rows ?? 0} rows imported, {run.failed_rows} rows flagged for missing SKU / bad price / invalid EAN
                          </span>
                            )}
                            {run.status === 'FAILED' && (
                                <div className="text-red-700">
                                  <div className="font-medium">
                                    {mappedError?.title || 'Sync failed'}
                                  </div>
                                  {mappedError?.hint && (
                                      <div className="text-[11px] text-red-600 mt-0.5">
                                        {mappedError.hint}
                                      </div>
                                  )}
                                </div>
                            )}
                          </td>
                          <td className="py-4 px-6 text-right">
                            {run.status === 'PROCESSING' && (
                                <StatusBadge variant="neutral">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  Processing
                                </StatusBadge>
                            )}
                            {run.status === 'COMPLETED' && !hasRowWarnings && (
                                <StatusBadge variant="success">
                                  <Check className="w-3 h-3" />
                                  Completed
                                </StatusBadge>
                            )}
                            {hasRowWarnings && (
                                <StatusBadge variant="warning">
                                  <AlertTriangle className="w-3 h-3" />
                                  Warning
                                </StatusBadge>
                            )}
                            {run.status === 'FAILED' && (
                                <StatusBadge variant="neutral">
                            <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                              <XCircle className="w-3 h-3 text-red-600" />
                              Failed
                            </span>
                                </StatusBadge>
                            )}
                          </td>
                        </tr>
                    );
                  })
              )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Existing Workspace Enrichment Ledger */}
        <Card className="overflow-hidden mb-5">
          <div className="px-6 py-4 border-b border-line flex items-center justify-between">
            <div>
              <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
                Recent activity
              </div>
              <h2 className="font-serif text-xl text-ink-900 mt-0.5">
                Catalog enrichment runs
              </h2>
            </div>
            <button
                type="button"
                onClick={() => setActiveScreen('queue')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600 hover:text-ink-900"
            >
              Open catalog queue
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
              <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                <th className="py-3 px-6 font-medium">Run</th>
                <th className="py-3 px-4 font-medium">Time</th>
                <th className="py-3 px-4 font-medium">Scope</th>
                <th className="py-3 px-4 font-medium">Sources</th>
                <th className="py-3 px-4 font-medium">Result</th>
                <th className="py-3 px-6 font-medium text-right">Status</th>
              </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
              {runs.map((run) => (
                  <tr key={run.id} className="hover:bg-well/40 transition-colors">
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                      <span className="w-8 h-8 rounded-lg bg-sage-100 text-sage-700 flex items-center justify-center">
                        <GitFork className="w-4 h-4" />
                      </span>
                        <span className="font-mono font-medium text-ink-900">{run.runCode}</span>
                      </div>
                    </td>
                    <td className="py-4 px-4 font-mono text-[11px] text-ink-600">{run.timeLabel}</td>
                    <td className="py-4 px-4 text-ink-900">{run.scope}</td>
                    <td className="py-4 px-4 text-ink-600">{run.sourcesCount} files</td>
                    <td className="py-4 px-4 text-ink-900">{run.resultSummary}</td>
                    <td className="py-4 px-6 text-right">
                      <StatusBadge variant="success">
                        <Check className="w-3 h-3" />
                        {run.status}
                      </StatusBadge>
                    </td>
                  </tr>
              ))}
              </tbody>
            </table>
          </div>

          <div className="px-6 py-3 border-t border-line bg-well/50 flex items-center gap-2 text-[11px] text-ink-600">
            <HelpCircle className="w-3.5 h-3.5 text-ink-400" />
            {isConnected
                ? 'New runs sync automatically across the queue and evidence dossier.'
                : 'Run actions use local sample data only. New runs appear here and sync to the other workspace views.'}
          </div>
        </Card>

        <div className="rounded-xl border border-line bg-well px-5 py-3.5 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5 text-ink-600">
            <Check className="w-4 h-4 text-sage-600" />
            <span>Review status, evidence and source files are connected to this run history.</span>
          </div>
          <button
              type="button"
              onClick={() => setActiveScreen('dossier')}
              className="inline-flex items-center gap-1 font-medium text-ink-900 hover:underline"
          >
            View product evidence
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
  );
};