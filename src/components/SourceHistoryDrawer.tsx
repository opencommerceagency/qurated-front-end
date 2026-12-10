import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  IngestionRun,
  IngestionSource,
  getRunDiagnostics,
  getSourceRuns,
} from '../services/api';

const PAGE_SIZE = 25;

interface SourceHistoryDrawerProps {
  source: IngestionSource | null;
  onClose: () => void;
}

function formatRunTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(run: IngestionRun): string {
  if (typeof run.duration_seconds === 'number') {
    return `${run.duration_seconds.toFixed(1)}s`;
  }
  if (run.started_at && run.finished_at) {
    const ms = new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
    if (!Number.isNaN(ms) && ms >= 0) {
      return `${(ms / 1000).toFixed(1)}s`;
    }
  }
  return run.status === 'PROCESSING' ? 'Running…' : '—';
}

function formatTriggerLabel(triggerType?: string | null): string | null {
  if (!triggerType) return null;
  const upper = triggerType.toUpperCase();
  if (upper === 'MANUAL') return 'Manual';
  if (upper === 'SCHEDULED' || upper === 'CRON') return 'Scheduled';
  return triggerType;
}

function getFallbackFilename(source: IngestionSource): string | undefined {
  const cfg = (source.connection_config || {}) as Record<string, unknown>;
  const candidate =
    (typeof cfg.url === 'string' && cfg.url) ||
    (typeof cfg.remotePath === 'string' && cfg.remotePath) ||
    (typeof cfg.remote_path === 'string' && cfg.remote_path) ||
    '';
  if (!candidate) return undefined;
  try {
    const cleanPath = candidate.includes('://') ? new URL(candidate).pathname : candidate;
    const parts = cleanPath.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && !last.includes('*')) return last;
  } catch {
    return undefined;
  }
  return undefined;
}

function formatRowsProcessed(run: IngestionRun): string {
  if (run.status === 'PROCESSING') return '—';
  if (typeof run.total_rows === 'number') {
    if (run.total_rows === 0) return '0 rows';
    const valid = typeof run.valid_rows === 'number' ? run.valid_rows : run.total_rows;
    if ((run.failed_rows ?? 0) > 0) {
      return `${valid.toLocaleString()} / ${run.total_rows.toLocaleString()} rows`;
    }
    return `${run.total_rows.toLocaleString()} rows`;
  }
  if (typeof run.valid_rows === 'number') {
    return `${run.valid_rows.toLocaleString()} rows`;
  }
  return '—';
}

export const SourceHistoryDrawer: React.FC<SourceHistoryDrawerProps> = ({
  source,
  onClose,
}) => {
  const [runs, setRuns] = useState<IngestionRun[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});

  const sortNewestFirst = useCallback((rows: IngestionRun[]) => {
    return [...rows].sort(
      (a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
    );
  }, []);

  const refreshRuns = useCallback(async () => {
    if (!source) return;
    setIsLoading(true);
    setError(null);
    try {
      const rows = await getSourceRuns(source.id);
      setRuns(sortNewestFirst(rows));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Unable to load history for "${source.name}".`
      );
    } finally {
      setIsLoading(false);
    }
  }, [source, sortNewestFirst]);

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    getSourceRuns(source.id, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setRuns(sortNewestFirst(rows));
          setError(null);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') {
          return;
        }
        setError(
          err instanceof Error ? err.message : `Unable to load history for "${source.name}".`
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [source, sortNewestFirst]);

  useEffect(() => {
    if (!source) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [source, onClose]);

  const fallbackFilename = useMemo(
    () => (source ? getFallbackFilename(source) : undefined),
    [source]
  );

  if (!source) return null;

  const visibleRuns = runs.slice(0, visibleCount);
  const remainingCount = Math.max(0, runs.length - visibleCount);

  const toggleRunDetails = (runId: string) => {
    setExpandedRunIds((prev) => ({ ...prev, [runId]: !prev[runId] }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-history-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl h-full bg-card border-l border-line shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                Source Run History
              </span>
              <span className="px-2 py-0.5 rounded bg-well border border-line font-mono text-[10px] text-ink-700">
                {source.protocol} · {source.type.toUpperCase()}
              </span>
              {source.status === 'ARCHIVED' && (
                <span className="px-2 py-0.5 rounded-full bg-well border border-line text-[10px] font-medium text-ink-600">
                  Archived
                </span>
              )}
            </div>
            <h2
              id="source-history-title"
              className="font-serif text-2xl text-ink-900 mt-1 truncate"
            >
              {source.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={refreshRuns}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close history drawer"
              className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-800"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={refreshRuns}
                className="px-2.5 py-1 rounded-lg border border-red-300 bg-card font-medium text-red-700 hover:bg-red-100"
              >
                Retry
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading run history">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="p-4 rounded-xl border border-line bg-well/40 animate-pulse space-y-2"
                >
                  <div className="h-4 w-44 rounded bg-well" />
                  <div className="h-3 w-72 rounded bg-well" />
                </div>
              ))}
            </div>
          ) : runs.length === 0 ? (
            <div className="py-14 text-center rounded-xl border border-dashed border-line">
              <Clock className="w-6 h-6 text-ink-400 mx-auto mb-2" />
              <div className="text-sm font-semibold text-ink-900">No fetch runs yet</div>
              <p className="text-xs text-ink-600 mt-1">
                Trigger <strong>Fetch Now</strong> on this source to record the first run.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-ink-600 font-mono">
                <span>
                  Showing {visibleRuns.length} of {runs.length} runs (newest first)
                </span>
              </div>

              {visibleRuns.map((run) => {
                const diagnostic = getRunDiagnostics(run);
                const isExpanded = Boolean(diagnostic && expandedRunIds[run.id]);
                const triggerLabel = formatTriggerLabel(run.trigger_type);
                const resolvedFile = run.resolved_filename || fallbackFilename;
                const isFetching = run.status === 'PROCESSING';
                const isWarning = diagnostic?.severity === 'WARNING';
                const isFailed = diagnostic?.severity === 'FAILED';

                return (
                  <div
                    key={run.id}
                    className="rounded-xl border border-line bg-card overflow-hidden"
                  >
                    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-medium text-ink-900">
                            {formatRunTimestamp(run.started_at)}
                          </span>
                          {triggerLabel && (
                            <span className="px-2 py-0.5 rounded bg-well border border-line font-mono text-[10px] text-ink-700">
                              {triggerLabel}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-600">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <FileSpreadsheet className="w-3.5 h-3.5 text-ink-400" />
                            {resolvedFile || '—'}
                          </span>
                          <span className="font-mono">Duration: {formatDuration(run)}</span>
                          <span className="font-mono">{formatRowsProcessed(run)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isFetching && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-medium">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Fetching...
                          </span>
                        )}
                        {!isFetching && !isWarning && !isFailed && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sage-100 text-sage-800 text-[11px] font-medium">
                            <Check className="w-3 h-3" />
                            Success
                          </span>
                        )}
                        {isWarning && (
                          <button
                            type="button"
                            onClick={() => toggleRunDetails(run.id)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-medium hover:bg-amber-200/70"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Warning
                            {isExpanded ? (
                              <ChevronDown className="w-3 h-3" />
                            ) : (
                              <ChevronRight className="w-3 h-3" />
                            )}
                          </button>
                        )}
                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => toggleRunDetails(run.id)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-medium hover:bg-red-200/70"
                          >
                            <XCircle className="w-3 h-3" />
                            Failed
                            {isExpanded ? (
                              <ChevronDown className="w-3 h-3" />
                            ) : (
                              <ChevronRight className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && diagnostic && (
                      <div
                        className={`px-4 py-3 border-t text-xs space-y-2 ${
                          diagnostic.severity === 'FAILED'
                            ? 'border-red-200 bg-red-50/70'
                            : 'border-amber-300/60 bg-amber-100/40'
                        }`}
                      >
                        <div>
                          <div
                            className={`font-semibold ${
                              diagnostic.severity === 'FAILED'
                                ? 'text-red-900'
                                : 'text-amber-900'
                            }`}
                          >
                            {diagnostic.userTitle}
                          </div>
                          <p
                            className={`mt-0.5 ${
                              diagnostic.severity === 'FAILED'
                                ? 'text-red-800'
                                : 'text-amber-800'
                            }`}
                          >
                            {diagnostic.suggestedFix}
                          </p>
                        </div>

                        <div className="rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] text-ink-700 space-y-0.5">
                          {diagnostic.code && (
                            <div>
                              <span className="text-ink-400">Code:</span> {diagnostic.code}
                            </div>
                          )}
                          <div className="break-all">
                            <span className="text-ink-400">Technical detail:</span>{' '}
                            {diagnostic.technicalDetail}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {remainingCount > 0 && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="px-4 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                  >
                    Load older runs ({Math.min(PAGE_SIZE, remainingCount)} more)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
