import React, { useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Check,
  Loader2,
  Lock,
  Pencil,
  SlidersHorizontal,
} from 'lucide-react';
import { Card, PageHeader, StatusBadge } from './ui';
import {
  ProductModel,
  SourceApiError,
  updateProductModel,
} from '../services/api';
import {
  MODEL_DESCRIPTION_MAX_LENGTH,
  MODEL_NAME_MAX_LENGTH,
  validateModelDescription,
  validateModelName,
} from '../utils/modelValidation';

interface ProductModelDetailViewProps {
  model: ProductModel;
  onBack: () => void;
  onModelUpdated: (updated: ProductModel) => void;
  onArchiveClick?: () => void;
}

export const ProductModelDetailView: React.FC<ProductModelDetailViewProps> = ({
  model,
  onBack,
  onModelUpdated,
  onArchiveClick,
}) => {
  const isGlobal = model.merchant_id === null;
  const isArchived = model.status === 'ARCHIVED';
  const isReadOnly = isGlobal || isArchived;
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(model.name);
  const [description, setDescription] = useState(model.description ?? '');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [descriptionError, setDescriptionError] = useState<string | undefined>(undefined);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const startEditing = () => {
    if (isReadOnly) return;
    setName(model.name);
    setDescription(model.description ?? '');
    setNameError(undefined);
    setDescriptionError(undefined);
    setServerError(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    if (isSaving) return;
    setName(model.name);
    setDescription(model.description ?? '');
    setNameError(undefined);
    setDescriptionError(undefined);
    setServerError(null);
    setIsEditing(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const nextNameErr = validateModelName(name);
    const nextDescErr = validateModelDescription(description);
    setNameError(nextNameErr);
    setDescriptionError(nextDescErr);

    if (nextNameErr || nextDescErr) return;

    setIsSaving(true);
    try {
      const trimmedDesc = description.trim();
      // Omit `attributes` so B2 updates only name/description without bumping schema_version or altering attributes.
      const updated = await updateProductModel(model.id, {
        name: name.trim(),
        description: trimmedDesc ? trimmedDesc : null,
      });
      onModelUpdated(updated);
      setIsEditing(false);
    } catch (err) {
      if (err instanceof SourceApiError) {
        if (err.status === 409) {
          setNameError(
            err.fieldErrors.name ||
              err.message ||
              'A product model with this name already exists.'
          );
          return;
        }
        if (err.fieldErrors.name) setNameError(err.fieldErrors.name);
        if (err.fieldErrors.description) {
          setDescriptionError(err.fieldErrors.description);
        }
        setServerError(err.message);
      } else {
        setServerError(
          err instanceof Error ? err.message : 'Unable to update product model.'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const attributes = model.attributes ?? [];

  return (
    <div>
      <PageHeader
        breadcrumb={
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-ink-600 hover:text-ink-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Product data models
          </button>
        }
        rightSlot={`SCHEMA v${model.schema_version}`}
        kicker="SCHEMA / ATTRIBUTE EDITOR"
        title={model.name}
        subtitle={model.description || 'No description provided.'}
        action={
          <div className="flex items-center gap-2">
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
            {isReadOnly ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-well text-xs text-ink-600">
                <Lock className="w-3.5 h-3.5" />
                {isGlobal ? 'Global template (read-only)' : 'Archived (read-only)'}
              </span>
            ) : (
              !isEditing && (
                <>
                  <button
                    type="button"
                    onClick={startEditing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit details
                  </button>
                  {onArchiveClick && (
                    <button
                      type="button"
                      onClick={onArchiveClick}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sage-200 bg-sage-50 hover:bg-sage-100 text-xs font-medium text-sage-800"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      Archive
                    </button>
                  )}
                </>
              )
            )}
          </div>
        }
      />

      {/* Inline Header Editor */}
      {isEditing && (
        <Card className="p-5 mb-6">
          <form onSubmit={handleSave} className="space-y-4" noValidate>
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                Edit model name & description
              </div>
              <span className="text-[11px] text-ink-400">
                Attribute definitions remain unchanged
              </span>
            </div>

            {serverError && (
              <div
                role="alert"
                className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs text-danger-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-danger-700" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="edit-model-name"
                    className="text-xs font-medium text-ink-900"
                  >
                    Model name
                  </label>
                  <span className="font-mono text-[10px] text-ink-400">
                    {name.trim().length}/{MODEL_NAME_MAX_LENGTH}
                  </span>
                </div>
                <input
                  id="edit-model-name"
                  type="text"
                  value={name}
                  disabled={isSaving}
                  autoFocus
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    if (nameError) setNameError(validateModelName(val));
                    if (serverError) setServerError(null);
                  }}
                  onBlur={() => setNameError(validateModelName(name))}
                  aria-invalid={Boolean(nameError)}
                  className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                    nameError
                      ? 'border-danger-200 focus:border-danger-700'
                      : 'border-line focus:border-sage-600'
                  }`}
                />
                {nameError && (
                  <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{nameError}</span>
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="edit-model-description"
                    className="text-xs font-medium text-ink-900"
                  >
                    Description <span className="text-ink-400 font-normal">(optional)</span>
                  </label>
                  <span className="font-mono text-[10px] text-ink-400">
                    {description.trim().length}/{MODEL_DESCRIPTION_MAX_LENGTH}
                  </span>
                </div>
                <input
                  id="edit-model-description"
                  type="text"
                  value={description}
                  placeholder="Optional summary of this schema"
                  disabled={isSaving}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDescription(val);
                    if (descriptionError) {
                      setDescriptionError(validateModelDescription(val));
                    }
                    if (serverError) setServerError(null);
                  }}
                  onBlur={() => setDescriptionError(validateModelDescription(description))}
                  aria-invalid={Boolean(descriptionError)}
                  className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                    descriptionError
                      ? 'border-danger-200 focus:border-danger-700'
                      : 'border-line focus:border-sage-600'
                  }`}
                />
                {descriptionError && (
                  <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{descriptionError}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={cancelEditing}
                disabled={isSaving}
                className="px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isSaving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {/* Attribute Editor Section */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
              Attribute Editor
            </div>
            <h2 className="font-serif text-xl text-ink-900 mt-0.5">
              Model attributes ({attributes.length})
            </h2>
          </div>
          <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
            Version v{model.schema_version}
          </span>
        </div>

        {attributes.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <SlidersHorizontal className="w-6 h-6 text-ink-400 mx-auto mb-2.5" />
            <div className="text-sm font-semibold text-ink-900">
              No attributes defined yet
            </div>
            <p className="mt-1 text-xs text-ink-600 max-w-md mx-auto">
              This model is ready at <strong className="text-ink-900">v{model.schema_version}</strong>.
              Attribute creation and editing will be connected here next.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  <th className="py-3 px-6 font-medium">Attribute</th>
                  <th className="py-3 px-4 font-medium">Key</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Unit / Allowed Values</th>
                  <th className="py-3 px-6 font-medium text-right">Requirement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {attributes.map((attr) => (
                  <tr key={attr.id} className="hover:bg-well/40 transition-colors">
                    <td className="py-3.5 px-6 font-medium text-ink-900">{attr.name}</td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-ink-600">
                      {attr.key}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge variant="neutral">{attr.data_type}</StatusBadge>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-ink-600">
                      {attr.data_type === 'list_of_values' && attr.allowed_values?.length
                        ? attr.allowed_values.join(', ')
                        : attr.unit_type || '—'}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <StatusBadge variant={attr.is_required ? 'warning' : 'neutral'}>
                        {attr.is_required ? 'Required' : 'Optional'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
