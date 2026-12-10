import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ToastItem } from '../components/Toast';
import {
  IngestionRun,
  IngestionSource,
  SourceApiError,
  formatFetchError,
  getSourceRuns,
  listIngestionSources,
  triggerAndPollSync,
  updateIngestionSource,
} from '../services/api';

export type LibraryTab = 'active' | 'archived';

function isAbortError(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError';
}

export interface UseIngestionSourcesOptions {
  onInspectSource?: (sourceId: string) => void;
}

/**
 * Owns all B1 data loading, manual sync polling and archive/restore logic for the
 * Source Library so the page component only has to render.
 */
export function useIngestionSources(options?: UseIngestionSourcesOptions) {
  const onInspectSource = options?.onInspectSource;
  const [tab, setTab] = useState<LibraryTab>('active');
  const [activeSources, setActiveSources] = useState<IngestionSource[]>([]);
  const [archivedSources, setArchivedSources] = useState<IngestionSource[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const [activeRuns, setActiveRuns] = useState<Record<string, IngestionRun>>({});
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [archivingIds, setArchivingIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const showToast = useCallback((next: Omit<ToastItem, 'id'>) => {
    setToast({ ...next, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const pollControllersRef = useRef<Record<string, AbortController>>({});
  const checkedProcessingRunsRef = useRef<Set<string>>(new Set());

  const hasFetching = useMemo(
    () =>
      activeSources.some(
        (s) => s.last_run_status === 'PROCESSING' || activeRuns[s.id]?.status === 'PROCESSING'
      ),
    [activeSources, activeRuns]
  );

  // Tick clock used for relative timestamps and the ">15s" slow-fetch note.
  useEffect(() => {
    const interval = window.setInterval(
      () => setNowTick(Date.now()),
      hasFetching ? 1000 : 15000
    );
    return () => window.clearInterval(interval);
  }, [hasFetching]);

  // Abort any in-flight sync polling when the page unmounts.
  useEffect(() => {
    const controllers = pollControllersRef.current;
    return () => {
      Object.values(controllers).forEach((ctrl) => ctrl.abort());
    };
  }, []);

  // Single source of truth for loading a tab from B1 (used by the tab effect and by refresh).
  const loadSources = useCallback(
    async (targetTab: LibraryTab, signal?: AbortSignal) => {
      try {
        const rows = await listIngestionSources({
          status: targetTab === 'archived' ? 'ARCHIVED' : undefined,
          signal,
        });
        if (signal?.aborted) return;
        if (targetTab === 'active') {
          setActiveSources(rows.filter((s) => (s.status ?? 'ACTIVE') !== 'ARCHIVED'));
        } else {
          setArchivedSources(rows.filter((s) => s.status === 'ARCHIVED'));
        }
        setApiError(null);
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return;
        setApiError(
          err instanceof Error ? err.message : 'Unable to reach Qurated Backend API.'
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const refreshSourcesForTab = useCallback(
    (targetTab: LibraryTab) => {
      setIsLoading(true);
      setApiError(null);
      return loadSources(targetTab);
    },
    [loadSources]
  );

  const handleTabChange = useCallback(
    (nextTab: LibraryTab) => {
      if (nextTab === tab) return;
      setIsLoading(true);
      setApiError(null);
      setTab(nextTab);
    },
    [tab]
  );

  // Load on mount and whenever the tab / tenant changes.
  useEffect(() => {
    const controller = new AbortController();
    // Deferred so state updates happen from the async result, not synchronously in the effect.
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return loadSources(tab, controller.signal);
    });
    return () => controller.abort();
  }, [tab, loadSources]);

  // Attach to any already-processing run on load so started_at is known for the >15s warning.
  useEffect(() => {
    const controller = new AbortController();
    activeSources.forEach((src) => {
      if (src.last_run_status !== 'PROCESSING') {
        checkedProcessingRunsRef.current.delete(src.id);
        return;
      }
      if (!activeRuns[src.id] && !checkedProcessingRunsRef.current.has(src.id)) {
        checkedProcessingRunsRef.current.add(src.id);
        getSourceRuns(src.id, controller.signal)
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
  }, [activeSources, activeRuns]);

  const clearActiveRun = useCallback((sourceId: string) => {
    setActiveRuns((prev) => {
      const next = { ...prev };
      delete next[sourceId];
      return next;
    });
  }, []);

  const handleSyncSource = useCallback(
    async (source: IngestionSource) => {
      if (syncingIds[source.id] || source.status === 'PAUSED' || source.status === 'ARCHIVED') {
        return;
      }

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
          (run) => {
            setActiveRuns((prev) => ({ ...prev, [source.id]: run }));
          },
          controller.signal,
          () => {
            showToast({
              variant: 'info',
              title: 'Fetch already in progress',
              description: `Attached to active fetch for "${source.name}".`,
            });
          }
        );

        if (finalRun) {
          setActiveRuns((prev) => ({ ...prev, [source.id]: finalRun }));
          if (finalRun.status === 'COMPLETED') {
            const failed = finalRun.failed_rows ?? 0;
            const total = finalRun.total_rows;
            const valid = finalRun.valid_rows ?? 0;
            if (failed > 0 || total === 0) {
              showToast({
                variant: 'warning',
                title: `Fetch completed with warnings for ${source.name}`,
                description:
                  total === 0
                    ? 'Completed with 0 rows returned.'
                    : `${valid} rows imported, ${failed} rows flagged.`,
              });
            } else {
              showToast({
                variant: 'success',
                title: `Fetch completed for ${source.name}`,
                description:
                  typeof total === 'number'
                    ? `${valid} rows imported cleanly.`
                    : 'CSV downloaded and normalized.',
              });
            }
          } else if (finalRun.status === 'FAILED') {
            const mapped = formatFetchError(finalRun.error_message);
            showToast({
              variant: 'error',
              title: `Fetch failed for ${source.name}`,
              description: mapped?.title || finalRun.error_message || 'Check source settings.',
              actionLabel: onInspectSource ? 'View details' : undefined,
              onAction: onInspectSource ? () => onInspectSource(source.id) : undefined,
            });
          }
        } else {
          clearActiveRun(source.id);
        }

        await refreshSourcesForTab(tab);
      } catch (err) {
        clearActiveRun(source.id);
        if (isAbortError(err)) return;
        const message =
          err instanceof Error ? err.message : `Failed to sync "${source.name}".`;
        setApiError(message);
        const isTimeout =
          err instanceof SourceApiError && err.code === 'SYNC_POLL_TIMEOUT';
        showToast({
          variant: isTimeout ? 'warning' : 'error',
          title: isTimeout
            ? `Fetch still running for ${source.name}`
            : `Fetch failed for ${source.name}`,
          description: message,
          actionLabel: !isTimeout && onInspectSource ? 'View details' : undefined,
          onAction:
            !isTimeout && onInspectSource ? () => onInspectSource(source.id) : undefined,
        });
      } finally {
        setSyncingIds((prev) => ({ ...prev, [source.id]: false }));
      }
    },
    [syncingIds, tab, refreshSourcesForTab, clearActiveRun, showToast, onInspectSource]
  );

  const handleToggleArchive = useCallback(
    async (source: IngestionSource) => {
      setArchivingIds((prev) => ({ ...prev, [source.id]: true }));
      setApiError(null);
      try {
        const nextStatus = tab === 'active' ? 'ARCHIVED' : 'ACTIVE';
        await updateIngestionSource(source.id, { status: nextStatus });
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
    },
    [tab, refreshSourcesForTab]
  );

  const currentList = tab === 'active' ? activeSources : archivedSources;

  return {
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
  };
}
