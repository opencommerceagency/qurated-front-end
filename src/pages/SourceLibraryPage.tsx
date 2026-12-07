import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  HardDrive,
  ShieldCheck,
  Search,
  Calendar,
  ArchiveRestore,
  ArrowRight,
  Check,
  Plus,
  RefreshCw,
  Play,
  AlertTriangle,
  XCircle,
  Loader2,
  FileSpreadsheet,
} from 'lucide-react';
import { PageHeader, Card } from '../components/ui';
import { SourceFormModal } from '../components/SourceFormModal';
import { useWorkspace } from '../context/useWorkspace';
import {
  IngestionRun,
  IngestionSource,
  formatFetchError,
  getSourceRuns,
  listIngestionSources,
  triggerAndPollSync,
  updateIngestionSource,
} from '../services/api';

type LibraryTab = 'active' | 'archived';
type BadgeKind = 'NEVER_RUN' | 'FETCHING' | 'SUCCESS' | 'WARNING' | 'FAILED';

interface SourceLibraryPageProps {
  onAddSourceClick?: () => void;
  onEditSourceClick?: (source: IngestionSource) => void;
}

function formatRelativeFetchTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec} secs ago`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? 'min' : 'mins'} ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
}

function formatExactFetchTime(iso?: string | null): string {
  if (!iso) return 'Never run';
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

function formatScheduleFrequency(cron?: string | null): string {
  if (!cron || !cron.trim()) return 'Manual only';
  const c = cron.trim();
  if (c === '0 4 * * *') return 'Daily at 04:00';
  if (c === '0 */6 * * *') return 'Every 6 hours';
  if (c === '0 * * * *') return 'Every hour';
  if (c === '*/15 * * * *') return 'Every 15 mins';
  return `Cron: ${c}`;
}

function getTargetAndResolvedFile(source: IngestionSource): {
  target: string;
  resolvedFile?: string;
} {
  const cfg = (source.connection_config || {}) as Record<string, unknown>;
  const url = typeof cfg.url === 'string' ? cfg.url : '';
  const host = typeof cfg.host === 'string' ? cfg.host : '';
  const port = typeof cfg.port === 'number' ? cfg.port : undefined;
  const remotePath =
    typeof cfg.remotePath === 'string'
      ? cfg.remotePath
      : typeof cfg.remote_path === 'string'
        ? cfg.remote_path
        : '';

  const target =
    url ||
    (host
      ? `${source.protocol || 'FTP'}://${host}${port ? `:${port}` : ''}${
          remotePath
            ? remotePath.startsWith('/')
              ? remotePath
              : `/${remotePath}`
            : ''
        }`
      : remotePath || 'No target configured');

  const ext = source as IngestionSource & {
    last_resolved_file?: string | null;
    resolved_filename?: string | null;
    last_run_file?: string | null;
  };
  const explicitFile =
    ext.last_resolved_file || ext.resolved_filename || ext.last_run_file;
  if (explicitFile) {
    return { target, resolvedFile: explicitFile };
  }

  const candidate = url || remotePath;
  if (candidate && source.last_run_status === 'COMPLETED') {
    try {
      const cleanPath = candidate.includes('://')
        ? new URL(candidate).pathname
        : candidate;
      const parts = cleanPath.split('/').filter(Boolean);
      const last = parts[parts.length - 1];
      if (last && !last.includes('*')) {
        return { target, resolvedFile: last };
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  return { target };
}

function formatCompactTarget(target: string): string {
  if (!target || target === 'No target configured') return target;
  if (target.includes('://')) {
    try {
      const parsed = new URL(target);
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length === 0) return parsed.hostname;
      if (parts.length === 1) return `${parsed.hostname}/${parts[0]}`;
      return `${parsed.hostname}/…/${parts[parts.length - 1]}`;
    } catch {
      return target;
    }
  }
  const parts = target.split('/').filter(Boolean);
  if (parts.length > 2) {
    return `…/${parts.slice(-2).join('/')}`;
  }
  return target;
}

function getSourceStatusInfo(
  source: IngestionSource,
  activeRun?: IngestionRun | null,
  nowMs: number = Date.now()
): {
  kind: BadgeKind;
  label: string;
  slowNote?: string;
  subtext: string;
} {
  const isFetching =
    source.last_run_status === 'PROCESSING' || activeRun?.status === 'PROCESSING';

  if (isFetching) {
    const startedMs = activeRun?.started_at
      ? new Date(activeRun.started_at).getTime()
      : NaN;
    const elapsedSec = Number.isNaN(startedMs)
      ? 0
      : Math.max(0, Math.floor((nowMs - startedMs) / 1000));
    return {
      kind: 'FETCHING',
      label: 'Fetching...',
      slowNote: elapsedSec > 15 ? 'Taking longer than usual...' : undefined,
      subtext: 'Download & normalization in progress',
    };
  }

  if (!source.last_run_status) {
    return {
      kind: 'NEVER_RUN',
      label: 'Never run',
      subtext: 'Waiting for first sync',
    };
  }

  if (source.last_run_status === 'FAILED') {
    const mapped = formatFetchError(source.last_run_error);
    return {
      kind: 'FAILED',
      label: 'Failed',
      subtext: mapped?.title || source.last_run_error || 'Fetch failed',
    };
  }

  const ext = source as IngestionSource & {
    last_run_failed_rows?: number | null;
    last_run_valid_rows?: number | null;
    last_run_total_rows?: number | null;
  };
  const failedRows = activeRun?.failed_rows ?? ext.last_run_failed_rows ?? 0;
  const totalRows = activeRun?.total_rows ?? ext.last_run_total_rows;
  const validRows = activeRun?.valid_rows ?? ext.last_run_valid_rows;

  if ((failedRows && failedRows > 0) || totalRows === 0) {
    return {
      kind: 'WARNING',
      label: 'Warning',
      subtext:
        totalRows === 0
          ? 'Completed with 0 rows returned'
          : `${validRows ?? 0} rows imported, ${failedRows} rows flagged`,
    };
  }

  return {
    kind: 'SUCCESS',
    label: 'Success',
    subtext: `Last synced ${formatRelativeFetchTime(source.last_run_finished_at)}`,
  };
}

export const SourceLibraryPage: React.FC<SourceLibraryPageProps> = ({
  onAddSourceClick,
  onEditSourceClick,
}) => {
  const { setActiveScreen, merchantId } = useWorkspace();

  const [tab, setTab] = useState<LibraryTab>('active');
  const [query, setQuery] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

  const [activeSources, setActiveSources] = useState<IngestionSource[]>([]);
  const [archivedSources, setArchivedSources] = useState<IngestionSource[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const [activeRuns, setActiveRuns] = useState<Record<string, IngestionRun>>({});
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [archivingIds, setArchivingIds] = useState<Record<string, boolean>>({});
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<IngestionSource | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const pollControllersRef = useRef<Record<string, AbortController>>({});
  const checkedProcessingRunsRef = useRef<Set<string>>(new Set());

  const hasFetching = useMemo(
    () =>
      activeSources.some(
        (s) => s.last_run_status === 'PROCESSING' || activeRuns[s.id]?.status === 'PROCESSING'
      ),
    [activeSources, activeRuns]
  );

  useEffect(() => {
    const interval = window.setInterval(
      () => setNowTick(Date.now()),
      hasFetching ? 1000 : 15000
    );
    return () => window.clearInterval(interval);
  }, [hasFetching]);

  useEffect(() => {
    const controllers = pollControllersRef.current;
    return () => {
      Object.values(controllers).forEach((ctrl) => ctrl.abort());
    };
  }, []);

  const applyFetchedSources = useCallback(
    (targetTab: LibraryTab, rows: IngestionSource[]) => {
      if (targetTab === 'active') {
        setActiveSources(rows.filter((s) => (s.status ?? 'ACTIVE') !== 'ARCHIVED'));
      } else {
        setArchivedSources(rows.filter((s) => s.status === 'ARCHIVED'));
      }
    },
    []
  );

  const refreshSourcesForTab = useCallback(
    async (targetTab: LibraryTab, signal?: AbortSignal) => {
      setIsLoading(true);
      setApiError(null);
      try {
        const rows = await listIngestionSources(merchantId, {
          status: targetTab === 'archived' ? 'ARCHIVED' : undefined,
          signal,
        });
        if (!signal?.aborted) {
          applyFetchedSources(targetTab, rows);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to reach Qurated Backend API.'
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [applyFetchedSources, merchantId]
  );

  const handleTabChange = (nextTab: LibraryTab) => {
    if (nextTab === tab) return;
    setIsLoading(true);
    setApiError(null);
    setTab(nextTab);
  };

  useEffect(() => {
    const controller = new AbortController();
    listIngestionSources(merchantId, {
      status: tab === 'archived' ? 'ARCHIVED' : undefined,
      signal: controller.signal,
    })
      .then((rows) => {
        if (!controller.signal.aborted) {
          applyFetchedSources(tab, rows);
          setApiError(null);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') {
          return;
        }
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to reach Qurated Backend API.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [tab, merchantId, applyFetchedSources]);

  // Attach to any already-processing run on initial load so started_at is known for >15s warning
  useEffect(() => {
    const controller = new AbortController();
    activeSources.forEach((src) => {
      if (src.last_run_status !== 'PROCESSING') {
        checkedProcessingRunsRef.current.delete(src.id);
        return;
      }
      if (!activeRuns[src.id] && !checkedProcessingRunsRef.current.has(src.id)) {
        checkedProcessingRunsRef.current.add(src.id);
        getSourceRuns(src.id, merchantId, undefined, controller.signal)
          .then((runs) => {
            if (controller.signal.aborted) return;
            const running = runs.find((r) => r.status === 'PROCESSING');
            if (running) {
              setActiveRuns((prev) => ({ ...prev, [src.id]: running }));
            }
          })
          .catch(() => {});
      }
    });
    return () => controller.abort();
  }, [activeSources, activeRuns, merchantId]);

  const currentList = tab === 'active' ? activeSources : archivedSources;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return currentList;
    return currentList.filter((s) => {
      const { target, resolvedFile } = getTargetAndResolvedFile(s);
      return `${s.name} ${s.protocol} ${s.type} ${target} ${resolvedFile ?? ''} ${
        s.schedule_cron ?? ''
      }`
        .toLowerCase()
        .includes(q);
    });
  }, [currentList, query]);

  const selectedSource = currentList.find((s) => s.id === selectedSourceId);

  const handleSyncSource = async (source: IngestionSource) => {
    if (syncingIds[source.id] || source.status === 'PAUSED') return;

    pollControllersRef.current[source.id]?.abort();
    const controller = new AbortController();
    pollControllersRef.current[source.id] = controller;

    setSyncingIds((prev) => ({ ...prev, [source.id]: true }));
    setApiError(null);
    setActiveRuns((prev) => ({
      ...prev,
      [source.id]: {
        id: `run-${source.id}`,
        source_id: source.id,
        status: 'PROCESSING',
        started_at: new Date().toISOString(),
      },
    }));

    try {
      const finalRun = await triggerAndPollSync(
        source.id,
        merchantId,
        (run) => {
          setActiveRuns((prev) => ({ ...prev, [source.id]: run }));
        },
        controller.signal
      );
      if (finalRun) {
        setActiveRuns((prev) => ({ ...prev, [source.id]: finalRun }));
      } else {
        setActiveRuns((prev) => {
          const next = { ...prev };
          delete next[source.id];
          return next;
        });
      }
      await refreshSourcesForTab(tab);
    } catch (err) {
      setActiveRuns((prev) => {
        const next = { ...prev };
        delete next[source.id];
        return next;
      });
      if ((err as { name?: string })?.name === 'AbortError') return;
      setApiError(
        err instanceof Error ? err.message : `Failed to sync "${source.name}".`
      );
    } finally {
      setSyncingIds((prev) => ({ ...prev, [source.id]: false }));
    }
  };

  const handleOpenAddSource = () => {
    if (onAddSourceClick) {
      onAddSourceClick();
      return;
    }
    setEditingSource(null);
    setIsAddModalOpen(true);
  };

  const handleOpenEditSource = (source: IngestionSource) => {
    if (onEditSourceClick) {
      onEditSourceClick(source);
      return;
    }
    setIsAddModalOpen(false);
    setEditingSource(source);
  };

  const handleToggleArchive = async (source: IngestionSource) => {
    setArchivingIds((prev) => ({ ...prev, [source.id]: true }));
    setApiError(null);
    try {
      const nextStatus = tab === 'active' ? 'ARCHIVED' : 'ACTIVE';
      await updateIngestionSource(source.id, { status: nextStatus }, merchantId);
      await refreshSourcesForTab(tab);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : `Failed to update status for "${source.name}".`
      );
    } finally {
      setArchivingIds((prev) => ({ ...prev, [source.id]: false }));
    }
  };

  return (
    <div>
      <PageHeader
        kicker="ENRICHMENT / REFERENCES"
        title={tab === 'archived' ? 'Source archive' : 'Ingestion sources'}
        subtitle={
          tab === 'archived'
            ? 'Archived CSV supplier sources remain visible for audit and can be restored to active ingestion.'
            : 'Configured CSV supplier feeds (.csv only) with latest fetch status, resolved files, schedules, and timestamps.'
        }
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => refreshSourcesForTab(tab)}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-ink-600 ${isLoading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => handleTabChange(tab === 'archived' ? 'active' : 'archived')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
            >
              <ArrowRight className="w-3.5 h-3.5 text-ink-600" />
              {tab === 'archived' ? 'Active sources' : 'View archive'}
            </button>
            <button
              type="button"
              onClick={handleOpenAddSource}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add source
            </button>
          </div>
        }
      />

      {/* Non-blocking API Error Banner */}
      {apiError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800"
        >
          <span>
            <strong className="font-semibold">Unable to reach API:</strong> {apiError}
          </span>
          <button
            type="button"
            onClick={() => refreshSourcesForTab(tab)}
            className="px-3 py-1 rounded-lg border border-red-300 bg-card hover:bg-red-100 font-medium text-red-700"
          >
            Retry connection
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="rounded-xl border border-line bg-well px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 mb-6 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-sage-100 text-sage-700 flex items-center justify-center">
            <Archive className="w-4 h-4" />
          </div>
          <div>
            <div className="font-semibold text-ink-900">
              {isLoading
                ? 'Loading sources...'
                : `${currentList.length} ${
                    tab === 'archived' ? 'archived sources' : 'active sources'
                  }`}
            </div>
            <div className="text-ink-600 text-[11px]">
              {tab === 'archived'
                ? 'Archived sources are excluded from scheduled and manual syncs until restored.'
                : 'CSV files only (.csv) — fetched from FTP/SFTP or HTTP/HTTPS endpoints via the Qurated B1 API.'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 text-ink-600 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sage-100 text-sage-800 font-medium">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            CSV only (.csv)
          </span>
          <span className="flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-ink-400" />
            {currentList.length} configured
          </span>
        </div>
      </div>

      {/* Main Table Card */}
      <Card className="overflow-hidden mb-5">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleTabChange('active')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors ${
                tab === 'active'
                  ? 'bg-well border border-line text-ink-900'
                  : 'text-ink-600 hover:text-ink-900'
              }`}
            >
              Active
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-well text-ink-600">
                {activeSources.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('archived')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors ${
                tab === 'archived'
                  ? 'bg-well border border-line text-ink-900'
                  : 'text-ink-600 hover:text-ink-900'
              }`}
            >
              Archived
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-sage-100 text-sage-700">
                {archivedSources.length}
              </span>
            </button>
          </div>

          <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
            Live B1 API
          </span>
        </div>

        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="relative w-80">
            <Search className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${tab} sources, URLs, or paths...`}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-ink-600">
            <span className="w-2 h-2 rounded-full bg-sage-600" />
            {filtered.length} {tab} sources
          </div>
        </div>

        {/* Skeleton Loaders */}
        {isLoading ? (
          <div
            className="divide-y divide-line px-5 py-2"
            aria-busy="true"
            aria-label="Loading ingestion sources"
          >
            {[1, 2, 3].map((n) => (
              <div key={n} className="py-4 animate-pulse flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-52 rounded bg-well" />
                  <div className="h-3 w-80 rounded bg-well" />
                </div>
                <div className="h-6 w-24 rounded-full bg-well" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          /* Empty State */
          <div className="px-6 py-14 text-center">
            <h3 className="text-sm font-semibold text-ink-900">
              {tab === 'active'
                ? query
                  ? 'No matching active sources'
                  : 'No active supplier sources configured'
                : query
                  ? 'No matching archived sources'
                  : 'No archived sources'}
            </h3>
            <p className="mt-1 text-xs text-ink-600 max-w-md mx-auto">
              {tab === 'active'
                ? 'Connect an FTP/SFTP server or HTTP/HTTPS endpoint serving a .csv file (CSV files only).'
                : 'Sources moved to the archive appear here and can be restored anytime.'}
            </p>
            {tab === 'active' && !query && (
              <button
                type="button"
                onClick={handleOpenAddSource}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Your First Source
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-y border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  <th className="py-3 px-4 font-medium lg:w-full">Source & Target</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Schedule</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Last Fetch</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {filtered.map((item) => {
                  const { target, resolvedFile } = getTargetAndResolvedFile(item);
                  const compactTarget = formatCompactTarget(target);
                  const status = getSourceStatusInfo(item, activeRuns[item.id], nowTick);
                  const isPaused = item.status === 'PAUSED';
                  const isBusy =
                    status.kind === 'FETCHING' || Boolean(syncingIds[item.id]);

                  return (
                    <tr key={item.id} className="hover:bg-well/40 transition-colors">
                      <td className="py-3.5 px-4 lg:w-full lg:max-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            title={item.name}
                            className="font-medium text-ink-900 truncate"
                          >
                            {item.name}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-well border border-line font-mono text-[10px] text-ink-700">
                            {item.protocol} · {item.type.toUpperCase()}
                          </span>
                          {isPaused && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-well border border-line text-[10px] font-medium text-ink-600">
                              Paused
                            </span>
                          )}
                        </div>
                        <div
                          title={
                            resolvedFile
                              ? `${target} (Last resolved: ${resolvedFile})`
                              : target
                          }
                          className="font-mono text-[11px] text-ink-600 truncate mt-1"
                        >
                          {compactTarget}
                        </div>
                        {resolvedFile && (
                          <div className="text-[11px] text-ink-400 truncate mt-0.5">
                            Last resolved:{' '}
                            <span className="font-mono text-ink-700">{resolvedFile}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 font-mono text-[11px] text-ink-600 whitespace-nowrap">
                        {formatScheduleFrequency(item.schedule_cron)}
                      </td>

                      <td className="py-3.5 px-3 font-mono text-[11px] text-ink-600 whitespace-nowrap">
                        <span
                          title={formatExactFetchTime(item.last_run_finished_at)}
                          className="inline-flex items-center gap-1.5 cursor-help"
                        >
                          <Calendar className="w-3.5 h-3.5 text-ink-400" />
                          {formatRelativeFetchTime(item.last_run_finished_at)}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 min-w-[140px] max-w-[200px]">
                        <div className="flex flex-col items-start gap-1">
                          {status.kind === 'NEVER_RUN' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
                              <span className="w-2 h-2 rounded-full bg-slate-400" />
                              Never run
                            </span>
                          )}
                          {status.kind === 'FETCHING' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-medium">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Fetching...
                            </span>
                          )}
                          {status.kind === 'SUCCESS' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sage-100 text-sage-800 text-[11px] font-medium">
                              <Check className="w-3 h-3" />
                              Success
                            </span>
                          )}
                          {status.kind === 'WARNING' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              Warning
                            </span>
                          )}
                          {status.kind === 'FAILED' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-medium">
                              <XCircle className="w-3 h-3" />
                              Failed
                            </span>
                          )}

                          {status.slowNote && (
                            <span className="text-[11px] font-medium text-blue-700">
                              {status.slowNote}
                            </span>
                          )}

                          <span
                            className={`text-[11px] ${
                              status.kind === 'FAILED'
                                ? 'text-red-700'
                                : status.kind === 'WARNING'
                                  ? 'text-amber-800'
                                  : 'text-ink-400'
                            }`}
                          >
                            {status.subtext}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-nowrap items-center gap-1.5">
                          {tab === 'active' && (
                            <button
                              type="button"
                              disabled={isBusy || isPaused}
                              onClick={() => handleSyncSource(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-45"
                            >
                              <Play className="w-3 h-3" />
                              {status.kind === 'FAILED' ? 'Retry Sync' : 'Sync Now'}
                            </button>
                          )}

                          {tab === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditSource(item)}
                              className="px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                            >
                              {status.kind === 'FAILED' ? 'Fix settings' : 'Edit / Replace'}
                            </button>
                          )}

                          {tab === 'active' && !onEditSourceClick && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedSourceId(
                                  selectedSourceId === item.id ? null : item.id
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                            >
                              Details
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={Boolean(archivingIds[item.id])}
                            onClick={() => handleToggleArchive(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sage-200 bg-sage-50 hover:bg-sage-100 text-xs font-medium text-sage-800 disabled:opacity-50"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            {tab === 'archived' ? 'Restore' : 'Archive'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-5 py-3 border-t border-line bg-well/50 flex items-center gap-2 text-[11px] text-ink-600">
          <ShieldCheck className="w-3.5 h-3.5 text-ink-400" />
          Hover any timestamp to see the exact fetch time; archived sources stay preserved without running scheduled syncs.
        </div>
      </Card>

      {selectedSource && (
        <Card className="p-4 mb-5 flex items-center justify-between text-xs">
          <div>
            <strong className="text-ink-900">{selectedSource.name}</strong> ({selectedSource.protocol}) —{' '}
            <span className="font-mono">{getTargetAndResolvedFile(selectedSource).target}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedSourceId(null)}
            className="text-ink-400 hover:text-ink-900"
          >
            Dismiss
          </button>
        </Card>
      )}

      <div className="rounded-xl border border-line bg-well px-5 py-3.5 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2.5 text-ink-600">
          <Check className="w-4 h-4 text-sage-600" />
          <span>
            <strong className="text-ink-900">Live ingestion state</strong> — Sync runs and run history stay connected across views.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setActiveScreen('history')}
          className="inline-flex items-center gap-1 font-medium text-ink-900 hover:underline"
        >
          View run history
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <SourceFormModal
        key={
          editingSource
            ? `edit-${editingSource.id}`
            : isAddModalOpen
              ? 'create'
              : 'closed'
        }
        isOpen={isAddModalOpen || Boolean(editingSource)}
        merchantId={merchantId}
        initialSource={editingSource}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingSource(null);
        }}
        onSaved={async (saved, triggerSync) => {
          setTab('active');
          await refreshSourcesForTab('active');
          if (triggerSync) {
            void handleSyncSource(saved);
          }
        }}
      />
    </div>
  );
};