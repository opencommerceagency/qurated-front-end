import React, { useEffect, useState } from 'react';
import {
  ScreenId,
  ProductRecord,
  SourceDocument,
  EnrichmentRun,
  TemplateFieldSpec,
  UserPreferences,
} from '../types/catalog';
import {
  DEFAULT_MERCHANT_ID,
  DUMMY_SNAPSHOT,
  checkBackendHealth,
} from '../services/api';
import { WorkspaceContext } from './useWorkspace';

const PREFERENCES_STORAGE_KEY = 'qurated.preferences';

function loadInitialPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DUMMY_SNAPSHOT.preferences;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return { ...DUMMY_SNAPSHOT.preferences, ...parsed };
  } catch {
    return DUMMY_SNAPSHOT.preferences;
  }
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('review');
  const [isConnected, setIsConnected] = useState(false);
  const [merchantId, setMerchantId] = useState<string>(DEFAULT_MERCHANT_ID);
  const [products, setProducts] = useState<ProductRecord[]>(DUMMY_SNAPSHOT.products);
  const [activeProductIndex, setActiveProductIndex] = useState(0);
  const [sources, setSources] = useState<SourceDocument[]>(DUMMY_SNAPSHOT.sources);
  const [runs, setRuns] = useState<EnrichmentRun[]>(DUMMY_SNAPSHOT.runs);
  const [templateFields] = useState<TemplateFieldSpec[]>(
    DUMMY_SNAPSHOT.templateFields
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(loadInitialPreferences);

  useEffect(() => {
    const controller = new AbortController();
    checkBackendHealth(controller.signal).then((healthy) => {
      if (!controller.signal.aborted) {
        setIsConnected(healthy);
      }
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (preferences.readingMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [preferences.readingMode]);

  const toggleApproveField = (productId: string, fieldId: string) => {
    setProducts((prev) =>
      prev.map((prod) => {
        if (prod.id !== productId) return prod;
        const updatedFields = prod.fields.map((f) =>
          f.id === fieldId ? { ...f, approved: !f.approved } : f
        );
        const foundCount = updatedFields.filter((f) => f.found).length;
        const approvedCount = updatedFields.filter((f) => f.approved).length;
        return {
          ...prod,
          fields: updatedFields,
          status:
            foundCount > 0 && approvedCount === foundCount ? 'Verified' : 'In review',
        };
      })
    );
  };

  const updateFieldValue = (productId: string, fieldId: string, newValue: string) => {
    setProducts((prev) =>
      prev.map((prod) => {
        if (prod.id !== productId) return prod;
        return {
          ...prod,
          fields: prod.fields.map((f) =>
            f.id === fieldId
              ? { ...f, proposedValue: newValue, found: Boolean(newValue.trim()) }
              : f
          ),
        };
      })
    );
  };

  const toggleArchiveSource = (sourceId: string) => {
    setSources((prev) =>
      prev.map((src) =>
        src.id === sourceId
          ? { ...src, status: src.status === 'active' ? 'archived' : 'active' }
          : src
      )
    );
  };

  const triggerSampleRun = () => {
    const nextNum = String(runs.length + 5).padStart(3, '0');
    const activeCount = sources.filter((s) => s.status === 'active').length;
    const newRun: EnrichmentRun = {
      id: `run-${nextNum}`,
      runCode: `CATALOG-${nextNum}`,
      timeLabel: 'Just now · Local preview',
      scope: `${activeCount} attached supplier catalogs`,
      sourcesCount: activeCount,
      resultSummary: `${activeCount} PDFs staged · ${products.length} catalog records ready`,
      status: 'Completed',
    };
    setRuns((prev) => [newRun, ...prev]);
  };

  const updatePreferences = (patch: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors (e.g., private browsing quota)
      }
      return next;
    });
  };

  return (
    <WorkspaceContext.Provider
      value={{
        activeScreen,
        setActiveScreen,
        isConnected,
        merchantId,
        setMerchantId,
        products,
        activeProductIndex,
        setActiveProductIndex,
        toggleApproveField,
        updateFieldValue,
        sources,
        toggleArchiveSource,
        runs,
        triggerSampleRun,
        templateFields,
        selectedTemplateId,
        setSelectedTemplateId,
        preferences,
        updatePreferences,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};
