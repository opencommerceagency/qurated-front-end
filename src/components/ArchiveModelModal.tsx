import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import {
  ProductModel,
  archiveProductModel,
  listIngestionSources,
} from '../services/api';

interface ArchiveModelModalProps {
  model: ProductModel | null;
  onClose: () => void;
  onArchived: (model: ProductModel) => void;
}

export const ArchiveModelModal: React.FC<ArchiveModelModalProps> = ({
  model,
  onClose,
  onArchived,
}) => {
  const [linkedSourcesCount, setLinkedSourcesCount] = useState<number>(
    model?.linked_sources_count ?? 0
  );
  const [isArchiving, setIsArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!model) return;
    const controller = new AbortController();
    listIngestionSources({ signal: controller.signal })
      .then((sources) => {
        if (controller.signal.aborted) return;
        const matching = sources.filter(
          (s) => s.default_model_id === model.id && s.status !== 'ARCHIVED'
        ).length;
        setLinkedSourcesCount(
          Math.max(matching, model.linked_sources_count ?? 0)
        );
      })
      .catch(() => {
        // Non-blocking check; fall back to model metadata count if sources fail
      });
    return () => controller.abort();
  }, [model]);

  useEffect(() => {
    if (!model) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isArchiving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [model, isArchiving, onClose]);

  if (!model) return null;

  const linkedProductsCount = model.linked_products_count ?? 0;
  const totalLinked = linkedSourcesCount + linkedProductsCount;

  const handleConfirm = async () => {
    setError(null);
    setIsArchiving(true);
    try {
      await archiveProductModel(model.id);
      onArchived({ ...model, status: 'ARCHIVED' });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Unable to archive "${model.name}".`
      );
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-model-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isArchiving) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-card shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
              Archive Schema Blueprint
            </div>
            <h2
              id="archive-model-modal-title"
              className="font-serif text-xl text-ink-900 mt-0.5"
            >
              Archive &ldquo;{model.name}&rdquo;?
            </h2>
          </div>
          <button
            type="button"
            onClick={() => !isArchiving && onClose()}
            disabled={isArchiving}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-danger-700 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-xl border border-line bg-well px-4 py-3 flex items-start gap-2.5 text-ink-600">
            <Lock className="w-4 h-4 text-ink-400 shrink-0 mt-0.5" />
            <span>
              Archived models become <strong className="text-ink-900">read-only</strong>{' '}
              and are hidden from the default active list. Historical versions and past
              extractions remain preserved.
            </span>
          </div>

          {totalLinked > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/50 bg-amber-100 px-4 py-3 text-amber-800 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>
                  {totalLinked} active {totalLinked === 1 ? 'item' : 'items'}
                </strong>{' '}
                currently reference this model (
                {linkedSourcesCount > 0 &&
                  `${linkedSourcesCount} ${linkedSourcesCount === 1 ? 'source' : 'sources'}`}
                {linkedSourcesCount > 0 && linkedProductsCount > 0 && ', '}
                {linkedProductsCount > 0 &&
                  `${linkedProductsCount} ${linkedProductsCount === 1 ? 'product' : 'products'}`}
                ). Existing references will remain linked for historical audit.
              </span>
            </div>
          )}

          <div className="pt-3 border-t border-line flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => !isArchiving && onClose()}
              disabled={isArchiving}
              className="px-4 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isArchiving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {isArchiving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              {isArchiving ? 'Archiving...' : 'Archive Model'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
