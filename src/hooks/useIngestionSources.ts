import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IngestionRun,
  IngestionSource,
  getSourceRuns,
  listIngestionSources,
  triggerAndPollSync,
  updateIngestionSource,
} from '../services/api';

export type LibraryTab = 'active' | 'archived';

function isAbortError(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError';
}

/**
 * Owns all B1 data loading, manual sync polling and archive/restore logic for the
 * Source Library so the page component only has to render.
 */
export function useIngestionSources() {
  const [tab, setTab] = useState<LibraryTab>('active');
  const [activeSources, setActiveSources] = useState<IngestionSource[]>([]);
  const [archivedSources, setArchivedSources] = useState<IngestionSource[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const [activeRuns, setActiveRuns] = useState<Record<string, IngestionRun>>({});
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [archivingIds, setArchivingIds] = useState<Record<string, boolean>>({});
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
          (run) => {
            setActiveRuns((prev) => ({ ...prev, [source.id]: run }));
          },
          controller.signal
        );
        if (finalRun) {
          setActiveRuns((prev) => ({ ...prev, [source.id]: finalRun }));
        } else {
          clearActiveRun(source.id);
        }
        await refreshSourcesForTab(tab);
      } catch (err) {
        clearActiveRun(source.id);
        if (isAbortError(err)) return;
        setApiError(
          err instanceof Error ? err.message : `Failed to sync "${source.name}".`
        );
      } finally {
        setSyncingIds((prev) => ({ ...prev, [source.id]: false }));
      }
    },
    [syncingIds, tab, refreshSourcesForTab, clearActiveRun]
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
    nowTick,
    handleTabChange,
    refreshSourcesForTab,
    handleSyncSource,
    handleToggleArchive,
  };
}
