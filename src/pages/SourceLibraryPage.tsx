import React, { useMemo, useState } from 'react';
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
  ChevronDown,
  ChevronRight,
  Wrench,
  History,
} from 'lucide-react';
import { PageHeader, Card } from '../components/ui';
import { SourceFormModal } from '../components/SourceFormModal';
import { SourceHistoryDrawer } from '../components/SourceHistoryDrawer';
import { Toast } from '../components/Toast';
import { useWorkspace } from '../context/useWorkspace';
import { useIngestionSources } from '../hooks/useIngestionSources';
import {
  IngestionRun,
  IngestionSource,
  formatFetchError,
  getSourceDiagnostics,
} from '../services/api';

type BadgeKind = 'NEVER_RUN' | 'FETCHING' | 'SUCCESS' | 'WARNING' | 'FAILED';

interface SourceLibraryPageProps {
  onAddSourceClick?: () => void;
  onEditSourceClick?: (source: IngestionSource) => void;
}

function formatRelativeFetchTime(iso?: string | null, nowMs: number = Date.now()): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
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
  if (c === '0 */6 * * *') return 'Every 6 hours';
  if (c === '0 * * * *') return 'Every hour';
  if (c === '*/15 * * * *') return 'Every 15 mins';
  const dailyMatch = /^0\s+(\d{1,2})\s+\*\s+\*\s+\*$/.exec(c);
  if (dailyMatch) {
    return `Daily at ${dailyMatch[1].padStart(2, '0')}:00`;
  }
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
    subtext: `Last synced ${formatRelativeFetchTime(source.last_run_finished_at, nowMs)}`,
  };
}

export const SourceLibraryPage: React.FC<SourceLibraryPageProps> = ({
  onAddSourceClick,
  onEditSourceClick,
}) => {
  const { setActiveScreen } = useWorkspace();

  const [query, setQuery] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [expandedDiagnosticId, setExpandedDiagnosticId] = useState<string | null>(null);
  const [showTechDetailsMap, setShowTechDetailsMap] = useState<Record<string, boolean>>({});
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<IngestionSource | null>(null);
  const [historySource, setHistorySource] = useState<IngestionSource | null>(null);

  const {
    tab,
    activeSources,
    archivedSources,
    currentList,
    isLoading,
    apiError,
    activeRuns,
    syncingIds,
    archivingIds,
    toast,
    nowTick,
    showToast,
    dismissToast,
    handleTabChange,
    refreshSourcesForTab,
    handleSyncSource,
    handleToggleArchive,
  } = useIngestionSources({
    onInspectSource: (sourceId) => {
      setSelectedSourceId(sourceId);
      setExpandedDiagnosticId(sourceId);
    },
  });

  const toggleDiagnosticDrawer = (sourceId: string) => {
    setExpandedDiagnosticId((prev) => (prev === sourceId ? null : sourceId));
  };

  const toggleTechDetails = (sourceId: string) => {
    setShowTechDetailsMap((prev) => ({ ...prev, [sourceId]: !prev[sourceId] }));
  };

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
                : 'CSV files only (.csv) — fetched from SFTP or HTTPS endpoints via the Qurated B1 API.'}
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
                ? 'Connect an SFTP server or HTTPS endpoint serving a .csv file (CSV files only).'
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
                  const diagnostic = getSourceDiagnostics(item, activeRuns[item.id]);
                  const isDiagnosticOpen =
                    Boolean(diagnostic) && expandedDiagnosticId === item.id;
                  const showTechDetails = Boolean(showTechDetailsMap[item.id]);
                  const isPaused = item.status === 'PAUSED';
                  const isBusy =
                    status.kind === 'FETCHING' || Boolean(syncingIds[item.id]);

                  return (
                    <React.Fragment key={item.id}>
                      <tr className="hover:bg-well/40 transition-colors">
                      <td className="py-3.5 px-4 lg:w-full lg:max-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => setHistorySource(item)}
                            title={`View history for ${item.name}`}
                            className="font-medium text-ink-900 truncate hover:underline text-left"
                          >
                            {item.name}
                          </button>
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
                          {formatRelativeFetchTime(item.last_run_finished_at, nowTick)}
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
                            <button
                              type="button"
                              onClick={() => toggleDiagnosticDrawer(item.id)}
                              aria-expanded={isDiagnosticOpen}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-medium hover:bg-amber-200/70 transition-colors"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Warning
                            </button>
                          )}
                          {status.kind === 'FAILED' && (
                            <button
                              type="button"
                              onClick={() => toggleDiagnosticDrawer(item.id)}
                              aria-expanded={isDiagnosticOpen}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-medium hover:bg-red-200/70 transition-colors"
                            >
                              <XCircle className="w-3 h-3" />
                              Failed
                            </button>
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

                          {diagnostic && (
                            <button
                              type="button"
                              onClick={() => toggleDiagnosticDrawer(item.id)}
                              aria-expanded={isDiagnosticOpen}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-700 underline underline-offset-2 hover:text-ink-900"
                            >
                              {isDiagnosticOpen ? 'Hide Details' : 'View Details'}
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-nowrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={tab === 'archived' || isBusy || isPaused}
                            onClick={() => handleSyncSource(item)}
                            aria-label={`Fetch ${item.name} now`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-45"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                            {isBusy
                              ? 'Fetching...'
                              : status.kind === 'FAILED'
                                ? 'Retry Fetch'
                                : 'Fetch Now'}
                          </button>

                          {tab === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditSource(item)}
                              className="px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                            >
                              {status.kind === 'FAILED' ? 'Fix settings' : 'Edit / Replace'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setHistorySource(item)}
                            aria-label={`View History for ${item.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                          >
                            <History className="w-3.5 h-3.5" />
                            History
                          </button>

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

                    {isDiagnosticOpen && diagnostic && (
                      <tr className="bg-well/40">
                        <td colSpan={5} className="px-5 py-4">
                          <div
                            className={`rounded-xl border p-4 space-y-3 ${
                              diagnostic.severity === 'FAILED'
                                ? 'border-red-200 bg-red-50/70'
                                : 'border-amber-300/60 bg-amber-100/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex items-start gap-2.5 min-w-0">
                                {diagnostic.severity === 'FAILED' ? (
                                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                ) : (
                                  <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                                )}
                                <div className="space-y-1">
                                  <div
                                    className={`text-xs font-semibold ${
                                      diagnostic.severity === 'FAILED'
                                        ? 'text-red-900'
                                        : 'text-amber-900'
                                    }`}
                                  >
                                    {diagnostic.userTitle}
                                  </div>
                                  <p
                                    className={`text-xs ${
                                      diagnostic.severity === 'FAILED'
                                        ? 'text-red-800'
                                        : 'text-amber-800'
                                    }`}
                                  >
                                    {diagnostic.suggestedFix}
                                  </p>
                                </div>
                              </div>

                              {tab === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditSource(item)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 shrink-0"
                                >
                                  <Wrench className="w-3.5 h-3.5" />
                                  Edit Source Settings
                                </button>
                              )}
                            </div>

                            <div className="pt-2 border-t border-line/60">
                              <button
                                type="button"
                                onClick={() => toggleTechDetails(item.id)}
                                aria-expanded={showTechDetails}
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-700 hover:text-ink-900"
                              >
                                {showTechDetails ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                {showTechDetails
                                  ? 'Hide Technical Details'
                                  : 'Show Technical Details'}
                              </button>

                              {showTechDetails && (
                                <div className="mt-2 rounded-lg border border-line bg-card p-3 font-mono text-[11px] text-ink-700 space-y-1">
                                  {diagnostic.code && (
                                    <div>
                                      <span className="text-ink-400">Code:</span>{' '}
                                      <span>{diagnostic.code}</span>
                                    </div>
                                  )}
                                  <div className="break-all">
                                    <span className="text-ink-400">Detail:</span>{' '}
                                    <span>{diagnostic.technicalDetail}</span>
                                  </div>
                                  <div>
                                    <span className="text-ink-400">Timestamp:</span>{' '}
                                    <span>{formatExactFetchTime(diagnostic.timestamp)}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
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
        <Card className="p-4 mb-5 flex items-start justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div>
              <strong className="text-ink-900">{selectedSource.name}</strong> ({selectedSource.protocol}) —{' '}
              <span className="font-mono">{getTargetAndResolvedFile(selectedSource).target}</span>
            </div>
            {selectedSource.last_run_status === 'FAILED' && selectedSource.last_run_error && (
              <div className="text-[11px] text-red-700">
                <strong>{formatFetchError(selectedSource.last_run_error)?.title}:</strong>{' '}
                {formatFetchError(selectedSource.last_run_error)?.hint}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSelectedSourceId(null)}
            className="text-ink-400 hover:text-ink-900 shrink-0"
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
        initialSource={editingSource}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingSource(null);
        }}
        onSaved={async (saved, triggerSync) => {
          const wasEdit = Boolean(editingSource);
          handleTabChange('active');
          await refreshSourcesForTab('active');
          showToast({
            variant: 'success',
            title: wasEdit
              ? `Source "${saved.name}" updated`
              : `Source "${saved.name}" saved`,
            description: triggerSync
              ? 'Manual CSV fetch started.'
              : 'Ready in Active sources.',
          });
          if (triggerSync) {
            void handleSyncSource(saved);
          }
        }}
      />

      <SourceHistoryDrawer
        key={historySource?.id ?? 'history-closed'}
        source={historySource}
        onClose={() => setHistorySource(null)}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};
