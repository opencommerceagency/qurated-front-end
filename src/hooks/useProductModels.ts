import { useCallback, useEffect, useState } from 'react';
import { ProductModel, listProductModels } from '../services/api';

function isAbortError(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError';
}

/**
 * Loads Product Data Models from GET /api/models with optional Archived inclusion.
 */
export function useProductModels() {
  const [models, setModels] = useState<ProductModel[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(
    async (includeArchived: boolean, signal?: AbortSignal) => {
      try {
        if (!includeArchived) {
          const active = await listProductModels({ signal });
          if (signal?.aborted) return;
          setModels(active.filter((m) => m.status !== 'ARCHIVED'));
        } else {
          const [active, archived] = await Promise.all([
            listProductModels({ signal }),
            listProductModels({ status: 'ARCHIVED', signal }),
          ]);
          if (signal?.aborted) return;
          const byId = new Map<string, ProductModel>();
          for (const model of [...active, ...archived]) {
            byId.set(model.id, model);
          }
          setModels(Array.from(byId.values()));
        }
        setError(null);
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load product data models from the B2 API.'
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const refreshModels = useCallback(() => {
    setIsLoading(true);
    setError(null);
    return loadModels(showArchived);
  }, [loadModels, showArchived]);

  const toggleShowArchived = useCallback(() => {
    setIsLoading(true);
    setError(null);
    setShowArchived((prev) => !prev);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return loadModels(showArchived, controller.signal);
      }
    });
    return () => controller.abort();
  }, [showArchived, loadModels]);

  return {
    models,
    showArchived,
    isLoading,
    error,
    refreshModels,
    toggleShowArchived,
  };
}
