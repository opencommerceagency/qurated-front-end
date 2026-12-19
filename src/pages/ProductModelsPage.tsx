import React, { useMemo, useState } from 'react';
import {
  Boxes,
  Calendar,
  Check,
  Archive,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Card, PageHeader, StatusBadge } from '../components/ui';
import { ArchiveModelModal } from '../components/ArchiveModelModal';
import { ProductModelFormModal } from '../components/ProductModelFormModal';
import { ProductModelDetailView } from '../components/ProductModelDetailView';
import { Toast, ToastItem } from '../components/Toast';
import { useProductModels } from '../hooks/useProductModels';
import { ProductModel } from '../services/api';

interface ProductModelsPageProps {
  onCreateModelClick?: () => void;
  onSelectModelClick?: (model: ProductModel) => void;
}

function formatRelativeTime(iso?: string | null): string {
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

function formatExactTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ProductModelsPage: React.FC<ProductModelsPageProps> = ({
  onCreateModelClick,
  onSelectModelClick,
}) => {
  const {
    models,
    showArchived,
    isLoading,
    error,
    refreshModels,
    toggleShowArchived,
  } = useProductModels();

  const [query, setQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState<ProductModel | null>(null);
  const [archivingModel, setArchivingModel] = useState<ProductModel | null>(null);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const showToast = (next: Omit<ToastItem, 'id'>) => {
    setToast({
      ...next,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
  };

  const handleOpenCreate = () => {
    if (onCreateModelClick) {
      onCreateModelClick();
      return;
    }
    setIsCreateOpen(true);
  };

  const handleSelectModel = (model: ProductModel) => {
    if (onSelectModelClick) {
      onSelectModelClick(model);
      return;
    }
    setSelectedModel(model);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) =>
      `${m.name} ${m.description ?? ''} v${m.schema_version}`.toLowerCase().includes(q)
    );
  }, [models, query]);

  if (selectedModel) {
    return (
      <>
        <ProductModelDetailView
          key={`${selectedModel.id}-${selectedModel.status}`}
          model={selectedModel}
          onBack={() => setSelectedModel(null)}
          onModelUpdated={(updated) => {
            setSelectedModel(updated);
            void refreshModels();
            showToast({
              variant: 'success',
              title: `Model "${updated.name}" updated`,
              description: 'Name and description saved.',
            });
          }}
          onVersionSaved={(updated) => {
            setSelectedModel(updated);
            void refreshModels();
            showToast({
              variant: 'success',
              title: `Saved as v${updated.schema_version}`,
              description: `"${updated.name}" now has a new immutable schema version.`,
            });
          }}
          onArchiveClick={() => setArchivingModel(selectedModel)}
        />
        <ArchiveModelModal
          key={archivingModel?.id ?? 'archive-closed-detail'}
          model={archivingModel}
          onClose={() => setArchivingModel(null)}
          onArchived={(archived) => {
            setArchivingModel(null);
            if (showArchived) {
              setSelectedModel(archived);
            } else {
              setSelectedModel(null);
            }
            void refreshModels();
            showToast({
              variant: 'success',
              title: `Model "${archived.name}" archived`,
              description: 'It is now read-only and hidden from active workflows.',
            });
          }}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  return (
    <div>
      <PageHeader
        kicker="SCHEMA / DATA MODELS"
        title="Product data models"
        subtitle="Browse product schemas and global templates to inspect attributes, version history, or edit rules."
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshModels}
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
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Model
            </button>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-200 bg-danger-50 px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-3 text-xs text-danger-700"
        >
          <span>
            <strong className="font-semibold">Unable to load models:</strong> {error}
          </span>
          <button
            type="button"
            onClick={refreshModels}
            className="px-3 py-1 rounded-lg border border-danger-200 bg-card hover:bg-well font-medium text-danger-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="rounded-xl border border-line bg-well px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 mb-6 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-sage-100 text-sage-700 flex items-center justify-center">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div>
            <div className="font-semibold text-ink-900">
              {isLoading
                ? 'Loading product models...'
                : `${models.length} ${models.length === 1 ? 'model' : 'models'} ${
                    showArchived ? '(including archived)' : 'active'
                  }`}
            </div>
            <div className="text-ink-600 text-[11px]">
              Live schemas fetched from the Qurated B2 API (including shared global templates).
            </div>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-ink-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={toggleShowArchived}
            className="rounded border-line text-sage-600 focus:ring-sage-600"
          />
          <span>Show Archived</span>
        </label>
      </div>

      {/* Models Table Card */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-4">
          <div className="relative w-80">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              aria-label="Search product data models"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models by name, description, or version..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600 focus-visible:ring-2 focus-visible:ring-sage-600"
            />
          </div>
          <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
            Live B2 API · {filtered.length} shown
          </span>
        </div>

        {isLoading ? (
          <div
            className="divide-y divide-line px-5 py-2"
            aria-busy="true"
            aria-label="Loading product data models"
          >
            {[1, 2, 3].map((n) => (
              <div key={n} className="py-4 animate-pulse flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-56 rounded bg-well" />
                  <div className="h-3 w-80 rounded bg-well" />
                </div>
                <div className="h-6 w-20 rounded-full bg-well" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Boxes className="w-7 h-7 text-ink-400 mx-auto mb-2.5" />
            <h3 className="text-sm font-semibold text-ink-900">
              {query ? 'No matching product models' : 'No product data models yet'}
            </h3>
            <p className="mt-1 text-xs text-ink-600 max-w-md mx-auto">
              {query
                ? 'Try clearing your search or toggling "Show Archived".'
                : 'Create your first product data model to define required attributes and validation rules.'}
            </p>
            {!query && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Model
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  <th className="py-3 px-5 font-medium">Model Name</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Current Version</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Attributes</th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    Last Updated
                  </th>
                  <th className="py-3 px-5 font-medium text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {filtered.map((model) => {
                  const lastUpdated = model.updated_at || model.created_at;
                  const attrCount = model.attributes?.length ?? 0;
                  const isGlobal = model.merchant_id === null;

                  return (
                    <tr
                      key={model.id}
                      onClick={() => handleSelectModel(model)}
                      className="hover:bg-well/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 max-w-md">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectModel(model);
                            }}
                            className="text-left font-medium text-ink-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-600 rounded"
                          >
                            {model.name}
                          </button>
                          {isGlobal && (
                            <span className="px-2 py-0.5 rounded bg-well border border-line font-mono text-[10px] text-ink-600">
                              Global template
                            </span>
                          )}
                        </div>
                        {model.description && (
                          <div className="text-[11px] text-ink-600 truncate mt-0.5">
                            {model.description}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-[11px] text-ink-900 whitespace-nowrap">
                        v{model.schema_version}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {model.status === 'ARCHIVED' ? (
                          <StatusBadge variant="neutral">
                            <Archive className="w-3 h-3" />
                            Archived
                          </StatusBadge>
                        ) : (
                          <StatusBadge variant="success">
                            <Check className="w-3 h-3" />
                            Active
                          </StatusBadge>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-[11px] text-ink-700 whitespace-nowrap">
                        {attrCount} {attrCount === 1 ? 'attribute' : 'attributes'}
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono text-[11px] text-ink-600 whitespace-nowrap">
                        <span
                          title={formatExactTime(lastUpdated)}
                          className="inline-flex items-center gap-1.5 cursor-help"
                        >
                          <Calendar className="w-3.5 h-3.5 text-ink-400" />
                          {formatRelativeTime(lastUpdated)}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {!isGlobal && model.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setArchivingModel(model);
                            }}
                            aria-label={`Archive ${model.name}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sage-200 bg-sage-50 hover:bg-sage-100 text-xs font-medium text-sage-800"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            Archive
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-ink-400">
                            Read-only
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ProductModelFormModal
        key={isCreateOpen ? 'create-open' : 'create-closed'}
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreated={(created) => {
          setIsCreateOpen(false);
          setSelectedModel(created);
          void refreshModels();
          showToast({
            variant: 'success',
            title: `Model "${created.name}" created`,
            description: `Initialized at v${created.schema_version}.`,
          });
        }}
      />

      <ArchiveModelModal
        key={archivingModel?.id ?? 'archive-closed-list'}
        model={archivingModel}
        onClose={() => setArchivingModel(null)}
        onArchived={(archived) => {
          setArchivingModel(null);
          void refreshModels();
          showToast({
            variant: 'success',
            title: `Model "${archived.name}" archived`,
            description: 'It is now read-only and hidden from active workflows.',
          });
        }}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
