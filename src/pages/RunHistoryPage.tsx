import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GitFork,
  FileText,
  ArrowRight,
  Check,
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
  const { setActiveScreen } = useWorkspace();

  const [ingestionSources, setIngestionSources] = useState<IngestionSource[]>([]);
  const [ingestionRuns, setIngestionRuns] = useState<EnrichedIngestionRun[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('ALL');
  const [isLoadingIngestion, setIsLoadingIngestion] = useState<boolean>(true);
  const [ingestionError, setIngestionError] = useState<string | null>(null);

  const fetchAllIngestionData = useCallback(
    async (signal?: AbortSignal) => {
      const liveSources = await listIngestionSources({ signal });
      const runGroups = await Promise.all(
        liveSources.map(async (src) => {
          try {
            const srcRuns = await getSourceRuns(src.id, signal);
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
    []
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

  const activeSourcesCount = ingestionSources.filter(
    (s) => (s.status ?? 'ACTIVE') !== 'ARCHIVED'
  ).length;

  const totalRunsCount = ingestionRuns.length;

  const attentionRunsCount = ingestionRuns.filter(
    (r) => r.status === 'FAILED' || (r.status === 'COMPLETED' && (r.failed_rows ?? 0) > 0)
  ).length;

  return (
      <div>
        <PageHeader
            kicker="ENRICHMENT / OPERATIONS"
            title="Ingestion run history"
            subtitle="Live supplier ingestion runs fetched directly from the Qurated B1 API."
            action={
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
              <span>Recorded in ingestion API</span>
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
              <span>Configured in ingestion API</span>
            </div>
          </Card>

          <Card className="p-5">
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400 mb-2">
              Attention needed
            </div>
            <div className="font-serif text-3xl text-ink-900 mb-3">
              {String(attentionRunsCount).padStart(2, '0')}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-600">
              <AlertTriangle className="w-3.5 h-3.5 text-ink-400" />
              <span>Failed or partial-row runs</span>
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

        <div className="rounded-xl border border-line bg-well px-5 py-3.5 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5 text-ink-600">
            <Check className="w-4 h-4 text-sage-600" />
            <span>Source sync runs and ingestion history stay synced with the source library.</span>
          </div>
          <button
              type="button"
              onClick={() => setActiveScreen('library')}
              className="inline-flex items-center gap-1 font-medium text-ink-900 hover:underline"
          >
            Open source library
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
  );
};