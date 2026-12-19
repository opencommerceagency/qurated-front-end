import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Check,
  Database,
  History,
  Link2,
  Loader2,
  Lock,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { Card, PageHeader, StatusBadge } from './ui';
import {
  AttributeDraftValues,
  AttributeEditorDrawer,
} from './AttributeEditorDrawer';
import {
  ProductModel,
  ProductModelAttribute,
  ProductModelAttributeInput,
  ProductModelUsage,
  ProductModelVersion,
  SourceApiError,
  getProductModel,
  getProductModelUsage,
  listModelAttributes,
  listProductModelVersions,
  updateProductModel,
} from '../services/api';
import {
  MODEL_DESCRIPTION_MAX_LENGTH,
  MODEL_NAME_MAX_LENGTH,
  validateModelDescription,
  validateModelName,
} from '../utils/modelValidation';

type AttributeDraftStatus = 'added' | 'modified' | 'removed';

interface DraftAttribute extends ProductModelAttribute {
  draftStatus?: AttributeDraftStatus;
}

function isSameAttributeDefinition(
  a: ProductModelAttribute,
  b: ProductModelAttribute
): boolean {
  return (
    a.name === b.name &&
    a.key === b.key &&
    (a.description ?? null) === (b.description ?? null) &&
    a.data_type === b.data_type &&
    a.is_required === b.is_required &&
    (a.unit_type ?? null) === (b.unit_type ?? null) &&
    JSON.stringify(a.allowed_values ?? []) ===
      JSON.stringify(b.allowed_values ?? []) &&
    JSON.stringify(a.validation_rules ?? null) ===
      JSON.stringify(b.validation_rules ?? null)
  );
}

interface ProductModelDetailViewProps {
  model: ProductModel;
  onBack: () => void;
  onModelUpdated: (updated: ProductModel) => void;
  onVersionSaved?: (updated: ProductModel) => void;
  onArchiveClick?: () => void;
}

function formatVersionDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const DATA_TYPE_BADGE: Record<
  string,
  { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }
> = {
  string: { label: 'Text', variant: 'neutral' },
  integer: { label: 'Number', variant: 'info' },
  number: { label: 'Number', variant: 'info' },
  boolean: { label: 'True/False', variant: 'success' },
  list_of_values: { label: 'Choice', variant: 'warning' },
  enum: { label: 'Choice', variant: 'warning' },
};

function getDataTypeBadge(dataType: string) {
  return (
    DATA_TYPE_BADGE[dataType] ?? {
      label: dataType,
      variant: 'neutral' as const,
    }
  );
}

function formatValidationRulesSummary(attr: ProductModelAttribute): {
  summary: string;
  title?: string;
} {
  const parts: string[] = [];
  const choices =
    attr.allowed_values?.length > 0
      ? attr.allowed_values
      : attr.list_of_values ?? [];

  if (
    (attr.data_type === 'list_of_values' || String(attr.data_type) === 'enum') &&
    choices.length > 0
  ) {
    const preview = choices.slice(0, 3).join(', ');
    const extra = choices.length > 3 ? ` (+${choices.length - 3} more)` : '';
    parts.push(`Options: ${preview}${extra}`);
    if (attr.validation_rules?.allow_multiple) {
      parts.push('Multi-select');
    }
  }

  const rules = attr.validation_rules;

  if (attr.data_type === 'string') {
    if (rules?.min_length !== undefined && rules?.min_length !== null) {
      parts.push(`Min len: ${rules.min_length}`);
    }
    if (rules?.max_length !== undefined && rules?.max_length !== null) {
      parts.push(`Max len: ${rules.max_length}`);
    }
    if (rules?.pattern) {
      parts.push(`Regex: ${rules.pattern}`);
    }
  } else if (attr.data_type === 'integer' || String(attr.data_type) === 'number') {
    parts.push(rules?.number_format === 'decimal' ? 'Decimal' : 'Whole number');
    if (rules?.min_value !== undefined && rules?.min_value !== null) {
      parts.push(`Min: ${rules.min_value}`);
    }
    if (rules?.max_value !== undefined && rules?.max_value !== null) {
      parts.push(`Max: ${rules.max_value}`);
    }
  } else if (attr.data_type === 'boolean') {
    if (rules?.default_value === true) {
      parts.push('Default: True');
    } else if (rules?.default_value === false) {
      parts.push('Default: False');
    } else {
      parts.push('True or False');
    }
  }

  if (attr.unit_type?.trim()) {
    parts.push(`Unit: ${attr.unit_type.trim()}`);
  }

  if (attr.is_required && parts.length === 0) {
    parts.push('Must be non-empty');
  }

  if (parts.length === 0) {
    return { summary: 'No extra constraints' };
  }

  const title =
    choices.length > 3 ? `Allowed values: ${choices.join(', ')}` : undefined;

  return {
    summary: parts.join(' · '),
    title,
  };
}

export const ProductModelDetailView: React.FC<ProductModelDetailViewProps> = ({
  model,
  onBack,
  onModelUpdated,
  onVersionSaved,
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

  const [savedAttributes, setSavedAttributes] = useState<ProductModelAttribute[]>(
    model.attributes ?? []
  );
  const [attributes, setAttributes] = useState<DraftAttribute[]>(
    model.attributes ?? []
  );
  const [isLoadingAttributes, setIsLoadingAttributes] = useState(
    model.status !== 'ARCHIVED'
  );
  const [attributesError, setAttributesError] = useState<string | null>(null);
  const [drawerState, setDrawerState] = useState<{
    mode: 'add' | 'edit';
    attribute: DraftAttribute | null;
  } | null>(null);
  const [removingAttribute, setRemovingAttribute] = useState<DraftAttribute | null>(
    null
  );

  const [versions, setVersions] = useState<ProductModelVersion[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<number>(
    model.schema_version
  );
  const [historicalAttributes, setHistoricalAttributes] = useState<
    ProductModelAttribute[]
  >([]);
  const [isLoadingHistorical, setIsLoadingHistorical] = useState(false);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [isSavingVersion, setIsSavingVersion] = useState(false);
  const [versionSaveError, setVersionSaveError] = useState<string | null>(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [detailTab, setDetailTab] = useState<'schema' | 'usage'>('schema');
  const [usageFilter, setUsageFilter] = useState<'all' | 'sources' | 'products'>(
    'all'
  );
  const [usage, setUsage] = useState<ProductModelUsage | null>(null);
  const [isLoadingUsage, setIsLoadingUsage] = useState(true);
  const [usageError, setUsageError] = useState<string | null>(null);

  const isViewingHistorical = selectedVersion !== model.schema_version;
  const effectiveReadOnly = isReadOnly || isViewingHistorical;
  const displayedAttributes: DraftAttribute[] = isViewingHistorical
    ? historicalAttributes
    : attributes;

  const fetchUsage = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingUsage(true);
      setUsageError(null);
      try {
        const result = await getProductModelUsage(model.id, {
          versions,
          signal,
        });
        if (!signal?.aborted) {
          setUsage(result);
        }
      } catch (err) {
        if (signal?.aborted || (err as { name?: string })?.name === 'AbortError') {
          return;
        }
        setUsageError(
          err instanceof Error
            ? err.message
            : 'Unable to load model usage from B2.'
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoadingUsage(false);
        }
      }
    },
    [model.id, versions]
  );

  useEffect(() => {
    const controller = new AbortController();
    getProductModelUsage(model.id, { versions, signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setUsage(result);
          setUsageError(null);
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          (err as { name?: string })?.name === 'AbortError'
        ) {
          return;
        }
        setUsageError(
          err instanceof Error
            ? err.message
            : 'Unable to load model usage from B2.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingUsage(false);
        }
      });
    return () => controller.abort();
  }, [model.id, versions]);

  const draftCounts = useMemo(() => {
    let added = 0;
    let modified = 0;
    let removed = 0;
    for (const attr of attributes) {
      if (attr.draftStatus === 'added') added += 1;
      else if (attr.draftStatus === 'modified') modified += 1;
      else if (attr.draftStatus === 'removed') removed += 1;
    }
    return { added, modified, removed, total: added + modified + removed };
  }, [attributes]);

  const hasUnsavedChanges = draftCounts.total > 0;

  const activeDraftNames = useMemo(
    () =>
      attributes
        .filter((attr) => attr.draftStatus !== 'removed')
        .map((attr) => attr.name),
    [attributes]
  );

  const fetchAttributes = useCallback(
    async (signal?: AbortSignal) => {
      if (model.status === 'ARCHIVED') {
        const baseline = model.attributes ?? [];
        setSavedAttributes(baseline);
        setAttributes(baseline);
        setIsLoadingAttributes(false);
        setAttributesError(null);
        return;
      }

      setIsLoadingAttributes(true);
      setAttributesError(null);
      try {
        const fetched = await listModelAttributes(model.id, { signal });
        if (!signal?.aborted) {
          setSavedAttributes(fetched);
          setAttributes(fetched);
        }
      } catch (err) {
        if (signal?.aborted || (err as { name?: string })?.name === 'AbortError') {
          return;
        }
        setAttributesError(
          err instanceof Error
            ? err.message
            : 'Unable to load attribute schema from B2.'
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoadingAttributes(false);
        }
      }
    },
    [model.id, model.status, model.attributes]
  );

  useEffect(() => {
    if (model.status === 'ARCHIVED') {
      return;
    }

    const controller = new AbortController();
    listModelAttributes(model.id, { signal: controller.signal })
      .then((fetched) => {
        if (!controller.signal.aborted) {
          setSavedAttributes(fetched);
          setAttributes(fetched);
          setAttributesError(null);
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          (err as { name?: string })?.name === 'AbortError'
        ) {
          return;
        }
        setAttributesError(
          err instanceof Error
            ? err.message
            : 'Unable to load attribute schema from B2.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingAttributes(false);
        }
      });

    return () => controller.abort();
  }, [model.id, model.status]);

  useEffect(() => {
    if (model.status === 'ARCHIVED') {
      return;
    }
    const controller = new AbortController();
    listProductModelVersions(model.id, { signal: controller.signal })
      .then((list) => {
        if (!controller.signal.aborted) {
          setVersions(list);
        }
      })
      .catch(() => {
        // Version selector still falls back to current schema_version if history fails
      });
    return () => controller.abort();
  }, [model.id, model.status, model.schema_version]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleOpenAddAttribute = () => {
    if (effectiveReadOnly) return;
    setDrawerState({ mode: 'add', attribute: null });
  };

  const handleOpenEditAttribute = (attr: DraftAttribute) => {
    if (effectiveReadOnly || attr.draftStatus === 'removed') return;
    setDrawerState({ mode: 'edit', attribute: attr });
  };

  const handleSaveDraftAttribute = (values: AttributeDraftValues) => {
    if (!drawerState) return;

    if (drawerState.mode === 'add') {
      const nextAttr: DraftAttribute = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        model_id: model.id,
        name: values.name,
        key: values.key,
        description: values.description,
        data_type: values.data_type,
        is_required: values.is_required,
        allowed_values: values.allowed_values,
        list_of_values: values.allowed_values,
        validation_rules: values.validation_rules,
        draftStatus: 'added',
      };
      setAttributes((prev) => [...prev, nextAttr]);
    } else if (drawerState.attribute) {
      const targetId = drawerState.attribute.id;
      const savedMatch = savedAttributes.find((item) => item.id === targetId);
      setAttributes((prev) =>
        prev.map((item) => {
          if (item.id !== targetId) return item;
          const updated: DraftAttribute = {
            ...item,
            name: values.name,
            key: values.key,
            description: values.description,
            data_type: values.data_type,
            is_required: values.is_required,
            allowed_values: values.allowed_values,
            list_of_values: values.allowed_values,
            validation_rules: values.validation_rules,
          };
          if (item.draftStatus === 'added') {
            return { ...updated, draftStatus: 'added' };
          }
          const isModified = savedMatch
            ? !isSameAttributeDefinition(savedMatch, updated)
            : true;
          return {
            ...updated,
            draftStatus: isModified ? 'modified' : undefined,
          };
        })
      );
    }

    setDrawerState(null);
  };

  const handleConfirmRemoveAttribute = () => {
    if (!removingAttribute) return;
    if (removingAttribute.draftStatus === 'added') {
      setAttributes((prev) =>
        prev.filter((item) => item.id !== removingAttribute.id)
      );
    } else {
      setAttributes((prev) =>
        prev.map((item) =>
          item.id === removingAttribute.id
            ? { ...item, draftStatus: 'removed' }
            : item
        )
      );
    }
    setRemovingAttribute(null);
  };

  const handleRestoreRemovedAttribute = (attrId: string) => {
    const savedMatch = savedAttributes.find((item) => item.id === attrId);
    setAttributes((prev) =>
      prev.map((item) => {
        if (item.id !== attrId) return item;
        const isModified = savedMatch
          ? !isSameAttributeDefinition(savedMatch, item)
          : false;
        return {
          ...item,
          draftStatus: isModified ? 'modified' : undefined,
        };
      })
    );
  };

  const handleDiscardDraft = () => {
    setAttributes(savedAttributes);
    setVersionSaveError(null);
  };

  const handleAttemptBack = () => {
    if (hasUnsavedChanges) {
      setShowLeaveConfirm(true);
      return;
    }
    onBack();
  };

  const handleSelectVersion = async (targetVersion: number) => {
    if (targetVersion === selectedVersion) return;
    setVersionError(null);

    if (targetVersion === model.schema_version) {
      setSelectedVersion(targetVersion);
      setHistoricalAttributes([]);
      return;
    }

    const match = versions.find((v) => v.version === targetVersion);
    if (match?.snapshot?.attributes) {
      setSelectedVersion(targetVersion);
      setHistoricalAttributes(match.snapshot.attributes);
      return;
    }

    setSelectedVersion(targetVersion);
    setIsLoadingHistorical(true);
    try {
      const snapshotModel = await getProductModel(model.id, {
        version: targetVersion,
      });
      setHistoricalAttributes(snapshotModel.attributes ?? []);
    } catch (err) {
      setVersionError(
        err instanceof Error
          ? err.message
          : `Unable to load version v${targetVersion}.`
      );
      setHistoricalAttributes([]);
    } finally {
      setIsLoadingHistorical(false);
    }
  };

  const handleSaveNewVersion = async () => {
    if (!hasUnsavedChanges || isSavingVersion || effectiveReadOnly) return;
    setVersionSaveError(null);
    setIsSavingVersion(true);

    try {
      const payload: ProductModelAttributeInput[] = attributes
        .filter((attr) => attr.draftStatus !== 'removed')
        .map((attr) => ({
          name: attr.name,
          key: attr.key,
          data_type: attr.data_type,
          is_required: attr.is_required,
          ...(attr.description ? { description: attr.description } : {}),
          ...(attr.unit_type ? { unit_type: attr.unit_type } : {}),
          ...(attr.data_type === 'list_of_values'
            ? {
                allowed_values: attr.allowed_values,
                list_of_values: attr.allowed_values,
              }
            : {}),
          ...(attr.validation_rules
            ? { validation_rules: attr.validation_rules }
            : {}),
        }));

      const updated = await updateProductModel(model.id, {
        attributes: payload,
      });

      const nextAttributes = updated.attributes ?? [];
      setSavedAttributes(nextAttributes);
      setAttributes(nextAttributes);
      setSelectedVersion(updated.schema_version);
      setHistoricalAttributes([]);
      setVersionSaveError(null);

      try {
        const refreshedVersions = await listProductModelVersions(model.id);
        setVersions(refreshedVersions);
      } catch {
        // Non-blocking if version list refresh fails
      }

      if (onVersionSaved) {
        onVersionSaved(updated);
      } else {
        onModelUpdated(updated);
      }
    } catch (err) {
      setVersionSaveError(
        err instanceof Error
          ? err.message
          : 'Failed to save new model version. Your draft edits have been preserved.'
      );
    } finally {
      setIsSavingVersion(false);
    }
  };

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

  return (
    <div>
      <PageHeader
        breadcrumb={
          <button
            type="button"
            onClick={handleAttemptBack}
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
                  aria-describedby={
                    descriptionError ? 'edit-model-description-error' : undefined
                  }
                  className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                    descriptionError
                      ? 'border-danger-200 focus:border-danger-700'
                      : 'border-line focus:border-sage-600'
                  }`}
                />
                {descriptionError && (
                  <p
                    id="edit-model-description-error"
                    className="mt-1 text-[11px] text-danger-700 flex items-center gap-1"
                  >
                    <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />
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

      {/* Detail Tabs */}
      <div
        role="tablist"
        aria-label="Model detail sections"
        className="flex items-center gap-2 mb-5"
      >
        <button
          id="model-tab-schema"
          type="button"
          role="tab"
          aria-selected={detailTab === 'schema'}
          aria-controls="model-tabpanel-schema"
          onClick={() => setDetailTab('schema')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-600 ${
            detailTab === 'schema'
              ? 'bg-card border-line text-ink-900 shadow-xs'
              : 'bg-transparent border-transparent text-ink-600 hover:text-ink-900 hover:bg-well'
          }`}
        >
          <SlidersHorizontal aria-hidden="true" className="w-3.5 h-3.5" />
          Schema
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-well text-ink-600 font-mono">
            {displayedAttributes.length}
          </span>
        </button>
        <button
          id="model-tab-usage"
          type="button"
          role="tab"
          aria-selected={detailTab === 'usage'}
          aria-controls="model-tabpanel-usage"
          onClick={() => setDetailTab('usage')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-600 ${
            detailTab === 'usage'
              ? 'bg-card border-line text-ink-900 shadow-xs'
              : 'bg-transparent border-transparent text-ink-600 hover:text-ink-900 hover:bg-well'
          }`}
        >
          <Link2 aria-hidden="true" className="w-3.5 h-3.5" />
          Usage
          {usage && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-well text-ink-600 font-mono">
              {usage.sourceCount + usage.productCount}
            </span>
          )}
        </button>
      </div>

      {/* Attribute Schema Section */}
      {detailTab === 'schema' && (
      <div
        id="model-tabpanel-schema"
        role="tabpanel"
        aria-labelledby="model-tab-schema"
      >
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
              Attribute Schema
            </div>
            <h2 className="font-serif text-xl text-ink-900 mt-0.5">
              Model attributes (
              {isLoadingAttributes || isLoadingHistorical
                ? '…'
                : displayedAttributes.length}
              )
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {!isArchived && (
              <div className="inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-ink-400" />
                <select
                  aria-label="Model version history"
                  value={selectedVersion}
                  disabled={hasUnsavedChanges || isSavingVersion}
                  title={
                    hasUnsavedChanges
                      ? 'Save or discard draft changes before switching versions'
                      : 'Inspect a model version'
                  }
                  onChange={(e) => void handleSelectVersion(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-line bg-card text-xs font-mono text-ink-900 focus:outline-none focus:border-sage-600 disabled:opacity-50"
                >
                  {(() => {
                    const seen = new Set<number>();
                    const options: ProductModelVersion[] = [];
                    if (!versions.some((v) => v.version === model.schema_version)) {
                      options.push({
                        version: model.schema_version,
                        created_at: model.updated_at || model.created_at,
                        created_by: model.updated_by || model.created_by,
                      });
                      seen.add(model.schema_version);
                    }
                    for (const v of versions) {
                      if (!seen.has(v.version)) {
                        seen.add(v.version);
                        options.push(v);
                      }
                    }
                    return options.map((v) => {
                      const dateLabel = formatVersionDate(v.created_at);
                      const author =
                        v.created_by ||
                        v.snapshot?.updated_by ||
                        v.snapshot?.created_by;
                      const meta = [
                        v.version === model.schema_version ? 'Latest' : null,
                        dateLabel || null,
                        author ? `by ${author}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <option key={v.version} value={v.version}>
                          {`v${v.version}${meta ? ` (${meta})` : ''}`}
                        </option>
                      );
                    });
                  })()}
                </select>
              </div>
            )}
            {!isArchived && !isViewingHistorical && (
              <button
                type="button"
                onClick={() => void fetchAttributes()}
                disabled={isLoadingAttributes || hasUnsavedChanges || isSavingVersion}
                title={
                  hasUnsavedChanges
                    ? 'Discard draft changes before refreshing from B2'
                    : 'Refresh attributes from B2'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-ink-600 ${
                    isLoadingAttributes ? 'animate-spin' : ''
                  }`}
                />
                Refresh
              </button>
            )}
            {!effectiveReadOnly && (
              <button
                type="button"
                onClick={handleOpenAddAttribute}
                disabled={isSavingVersion}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Attribute
              </button>
            )}
          </div>
        </div>

        {isViewingHistorical && (
          <div className="px-6 py-3 border-b border-line bg-well flex flex-wrap items-center justify-between gap-3 text-xs text-ink-700">
            <div className="flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-ink-600 shrink-0" />
              <span>
                Viewing <strong className="text-ink-900">v{selectedVersion}</strong>{' '}
                (read-only). Latest version is{' '}
                <strong className="text-ink-900">v{model.schema_version}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleSelectVersion(model.schema_version)}
              className="px-3 py-1 rounded-lg border border-line bg-card hover:bg-well text-[11px] font-medium text-ink-900"
            >
              Return to latest (v{model.schema_version})
            </button>
          </div>
        )}

        {hasUnsavedChanges && !isViewingHistorical && (
          <div className="px-6 py-3 border-b border-amber-200 bg-amber-50 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Unsaved draft changes</span>
              <span className="font-mono text-[11px] text-amber-800">
                {[
                  draftCounts.added > 0 ? `${draftCounts.added} added` : null,
                  draftCounts.modified > 0 ? `${draftCounts.modified} edited` : null,
                  draftCounts.removed > 0 ? `${draftCounts.removed} removed` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="text-amber-800">
                — Will be saved as immutable v{model.schema_version + 1}.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDiscardDraft}
                disabled={isSavingVersion}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-card hover:bg-amber-100 text-[11px] font-medium text-amber-900 disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                Discard Changes
              </button>
              <button
                type="button"
                onClick={() => void handleSaveNewVersion()}
                disabled={isSavingVersion}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-[11px] font-semibold transition-colors disabled:opacity-60"
              >
                {isSavingVersion ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Save className="w-3 h-3" />
                )}
                {isSavingVersion ? 'Saving...' : 'Save as New Version'}
              </button>
            </div>
          </div>
        )}

        {versionSaveError && (
          <div
            role="alert"
            className="mx-6 mt-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 flex items-start gap-2 text-xs text-danger-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-danger-700" />
            <span>
              <strong className="font-semibold">Unable to save version:</strong>{' '}
              {versionSaveError}
            </span>
          </div>
        )}

        {versionError && (
          <div
            role="alert"
            className="mx-6 mt-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 flex items-start gap-2 text-xs text-danger-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-danger-700" />
            <span>{versionError}</span>
          </div>
        )}

        {attributesError && (
          <div
            role="alert"
            className="mx-6 my-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-danger-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-danger-700" />
              <span>
                <strong className="font-semibold">Failed to load attributes:</strong>{' '}
                {attributesError}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void fetchAttributes()}
              className="px-3 py-1 rounded-lg border border-danger-200 bg-card hover:bg-danger-100 font-medium text-danger-700"
            >
              Retry
            </button>
          </div>
        )}

        {isLoadingAttributes || isLoadingHistorical ? (
          <div
            className="divide-y divide-line px-6 py-2"
            aria-busy="true"
            aria-label="Loading attribute schema"
          >
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="py-4 animate-pulse flex items-center justify-between gap-4"
              >
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 rounded bg-well" />
                  <div className="h-3 w-64 rounded bg-well" />
                </div>
                <div className="h-6 w-20 rounded-full bg-well" />
              </div>
            ))}
          </div>
        ) : displayedAttributes.length === 0 && !attributesError && !versionError ? (
          <div className="px-6 py-14 text-center">
            <SlidersHorizontal className="w-6 h-6 text-ink-400 mx-auto mb-2.5" />
            <div className="text-sm font-semibold text-ink-900">
              No attributes defined yet
            </div>
            <p className="mt-1 text-xs text-ink-600 max-w-md mx-auto">
              {effectiveReadOnly
                ? 'This read-only model version currently has no attributes.'
                : 'Add your first attribute to define field names, data types, and validation rules for this model.'}
            </p>
            {!effectiveReadOnly && (
              <button
                type="button"
                onClick={handleOpenAddAttribute}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Attribute
              </button>
            )}
          </div>
        ) : displayedAttributes.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  <th className="py-3 px-6 font-medium">Attribute Name</th>
                  <th className="py-3 px-4 font-medium">Data Type</th>
                  <th className="py-3 px-4 font-medium">Requirement</th>
                  <th className="py-3 px-4 font-medium">Validation Rules</th>
                  {!effectiveReadOnly && (
                    <th className="py-3 px-6 font-medium text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {displayedAttributes.map((attr) => {
                  const typeBadge = getDataTypeBadge(attr.data_type);
                  const rules = formatValidationRulesSummary(attr);
                  const isRemoved = attr.draftStatus === 'removed';
                  const rowTone =
                    attr.draftStatus === 'added'
                      ? 'bg-sage-50/70'
                      : attr.draftStatus === 'modified'
                        ? 'bg-amber-50/70'
                        : isRemoved
                          ? 'bg-danger-50/60 opacity-75'
                          : 'hover:bg-well/40';

                  return (
                    <tr
                      key={attr.id}
                      onClick={() => handleOpenEditAttribute(attr)}
                      className={`transition-colors ${rowTone} ${
                        !effectiveReadOnly && !isRemoved ? 'cursor-pointer' : ''
                      }`}
                    >
                      <td className="py-3.5 px-6">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-medium ${
                              isRemoved
                                ? 'line-through text-ink-400'
                                : 'text-ink-900'
                            }`}
                          >
                            {attr.name}
                          </span>
                          {attr.draftStatus === 'added' && (
                            <StatusBadge variant="success">Added</StatusBadge>
                          )}
                          {attr.draftStatus === 'modified' && (
                            <StatusBadge variant="warning">Modified</StatusBadge>
                          )}
                          {attr.draftStatus === 'removed' && (
                            <StatusBadge variant="danger">
                              Pending removal
                            </StatusBadge>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-ink-400 mt-0.5">
                          {attr.key}
                        </div>
                        {attr.description && (
                          <div className="text-[11px] text-ink-600 mt-0.5 max-w-sm">
                            {attr.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge variant={typeBadge.variant}>
                          {typeBadge.label}
                        </StatusBadge>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge variant={attr.is_required ? 'warning' : 'neutral'}>
                          {attr.is_required ? 'Required' : 'Optional'}
                        </StatusBadge>
                      </td>
                      <td
                        className="py-3.5 px-4 text-ink-600 max-w-md"
                        title={rules.title}
                      >
                        <span className="text-xs">{rules.summary}</span>
                      </td>
                      {!effectiveReadOnly && (
                        <td
                          className="py-3.5 px-6 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isRemoved ? (
                            <button
                              type="button"
                              aria-label={`Restore ${attr.name}`}
                              onClick={() => handleRestoreRemovedAttribute(attr.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-600"
                            >
                              <RotateCcw aria-hidden="true" className="w-3 h-3" />
                              Restore
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Edit ${attr.name}`}
                                onClick={() => handleOpenEditAttribute(attr)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-600"
                              >
                                <Pencil aria-hidden="true" className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${attr.name}`}
                                onClick={() => setRemovingAttribute(attr)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-danger-200 bg-danger-50 hover:bg-danger-100 text-xs font-medium text-danger-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-700"
                              >
                                <Trash2 aria-hidden="true" className="w-3 h-3" />
                                Remove
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
      </div>
      )}

      {/* Usage Panel */}
      {detailTab === 'usage' && (
        <div
          id="model-tabpanel-usage"
          role="tabpanel"
          aria-labelledby="model-tab-usage"
        >
        <Card className="overflow-hidden">
          <div className="px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
                Downstream Impact
              </div>
              <h2 className="font-serif text-xl text-ink-900 mt-0.5">
                Model usage
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {usage && (
                <div className="font-mono text-[11px] text-ink-600">
                  {usage.sourceCount}{' '}
                  {usage.sourceCount === 1 ? 'Source' : 'Sources'} ·{' '}
                  {usage.productCount}{' '}
                  {usage.productCount === 1 ? 'Product' : 'Products'}
                </div>
              )}
              <button
                type="button"
                onClick={() => void fetchUsage()}
                disabled={isLoadingUsage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-ink-600 ${
                    isLoadingUsage ? 'animate-spin' : ''
                  }`}
                />
                Refresh
              </button>
            </div>
          </div>

          <div className="px-6 py-3 border-b border-line bg-well/40 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {(
                [
                  {
                    key: 'all',
                    label: `All (${
                      usage ? usage.sourceCount + usage.productCount : 0
                    })`,
                  },
                  {
                    key: 'sources',
                    label: `Sources (${usage?.sourceCount ?? 0})`,
                  },
                  {
                    key: 'products',
                    label: `Products (${usage?.productCount ?? 0})`,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setUsageFilter(item.key)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    usageFilter === item.key
                      ? 'bg-card border border-line text-ink-900'
                      : 'text-ink-600 hover:text-ink-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {usageError && (
            <div
              role="alert"
              className="mx-6 my-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-danger-700"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-danger-700" />
                <span>
                  <strong className="font-semibold">Failed to load usage:</strong>{' '}
                  {usageError}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void fetchUsage()}
                className="px-3 py-1 rounded-lg border border-danger-200 bg-card hover:bg-danger-100 font-medium text-danger-700"
              >
                Retry
              </button>
            </div>
          )}

          {isLoadingUsage ? (
            <div
              className="divide-y divide-line px-6 py-2"
              aria-busy="true"
              aria-label="Loading model usage"
            >
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="py-4 animate-pulse flex items-center justify-between gap-4"
                >
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-48 rounded bg-well" />
                    <div className="h-3 w-36 rounded bg-well" />
                  </div>
                  <div className="h-6 w-16 rounded-full bg-well" />
                </div>
              ))}
            </div>
          ) : !usageError &&
            usage &&
            usage.sourceCount === 0 &&
            usage.productCount === 0 ? (
            <div className="px-6 py-14 text-center">
              <Link2 className="w-6 h-6 text-ink-400 mx-auto mb-2.5" />
              <div className="text-sm font-semibold text-ink-900">
                No sources or products reference this model yet
              </div>
              <p className="mt-1 text-xs text-ink-600 max-w-md mx-auto">
                Once an ingestion source or product extraction run uses{' '}
                <strong className="text-ink-900">{model.name}</strong>, it will
                appear here with its bound version.
              </p>
            </div>
          ) : !usageError && usage ? (
            <div className="divide-y divide-line">
              {(usageFilter === 'all' || usageFilter === 'sources') && (
                <div className="p-6">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink-900">
                      <Database className="w-4 h-4 text-ink-400" />
                      Sources ({usage.sourceCount})
                    </div>
                  </div>
                  {usage.sources.length === 0 ? (
                    <p className="text-xs text-ink-400">
                      No ingestion sources are linked to this model.
                    </p>
                  ) : (
                    <div className="divide-y divide-line rounded-xl border border-line overflow-hidden">
                      {usage.sources.map((src) => (
                        <div
                          key={src.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-card text-xs"
                        >
                          <div>
                            <div className="font-medium text-ink-900">
                              {src.name}
                            </div>
                            <div className="font-mono text-[11px] text-ink-400 mt-0.5">
                              {src.id}
                              {src.protocol ? ` · ${src.protocol}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {src.status && (
                              <StatusBadge
                                variant={
                                  src.status === 'ACTIVE' ? 'success' : 'neutral'
                                }
                              >
                                {src.status}
                              </StatusBadge>
                            )}
                            <StatusBadge variant="info">
                              {src.model_version
                                ? `v${src.model_version}`
                                : `Latest (v${model.schema_version})`}
                            </StatusBadge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(usageFilter === 'all' || usageFilter === 'products') && (
                <div className="p-6">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink-900">
                      <Package className="w-4 h-4 text-ink-400" />
                      Products ({usage.productCount})
                    </div>
                  </div>
                  {usage.products.length === 0 ? (
                    <p className="text-xs text-ink-400">
                      No products are currently bound to this model.
                    </p>
                  ) : (
                    <div className="divide-y divide-line rounded-xl border border-line overflow-hidden">
                      {usage.products.map((prod) => (
                        <div
                          key={prod.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-card text-xs"
                        >
                          <div>
                            <div className="font-medium text-ink-900">
                              {prod.name || prod.supplier_sku || prod.id}
                            </div>
                            <div className="font-mono text-[11px] text-ink-400 mt-0.5">
                              {prod.supplier_sku ? `${prod.supplier_sku} · ` : ''}
                              {prod.id}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {prod.state && (
                              <StatusBadge
                                variant={
                                  prod.state === 'ENRICHED'
                                    ? 'success'
                                    : prod.state === 'NEEDS_REVIEW'
                                      ? 'warning'
                                      : prod.state === 'FAILED_EXTRACTION'
                                        ? 'danger'
                                        : 'neutral'
                                }
                              >
                                {prod.state}
                              </StatusBadge>
                            )}
                            <StatusBadge variant="info">
                              {prod.model_version
                                ? `v${prod.model_version}`
                                : prod.model_version_id
                                  ? `Snapshot ${prod.model_version_id.slice(0, 8)}`
                                  : `v${model.schema_version}`}
                            </StatusBadge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </Card>
        </div>
      )}

      <AttributeEditorDrawer
        key={
          drawerState
            ? `${drawerState.mode}-${drawerState.attribute?.id ?? 'new'}`
            : 'attr-drawer-closed'
        }
        isOpen={Boolean(drawerState)}
        mode={drawerState?.mode ?? 'add'}
        initialAttribute={drawerState?.attribute ?? null}
        existingAttributeNames={activeDraftNames}
        onClose={() => setDrawerState(null)}
        onSave={handleSaveDraftAttribute}
      />

      {removingAttribute && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-attr-modal-title"
          onClick={() => setRemovingAttribute(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-danger-700">
                  Confirm Attribute Removal
                </div>
                <h2
                  id="remove-attr-modal-title"
                  className="font-serif text-xl text-ink-900 mt-0.5"
                >
                  Remove &ldquo;{removingAttribute.name}&rdquo;?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRemovingAttribute(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-3 text-xs text-ink-600 leading-relaxed">
              <p>
                Removing this attribute updates your{' '}
                <strong className="text-ink-900">unsaved draft</strong>.
              </p>
              <p>
                {removingAttribute.draftStatus === 'added'
                  ? 'This attribute has not been published yet and will be removed from your draft immediately.'
                  : `Removal takes effect in the next model version (v${
                      model.schema_version + 1
                    }) once you commit your draft changes. Existing historical versions remain unchanged.`}
              </p>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRemovingAttribute(null)}
                  className="px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRemoveAttribute}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-danger-700 hover:bg-danger-800 text-white text-xs font-semibold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove attribute
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showLeaveConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-draft-modal-title"
          onClick={() => setShowLeaveConfirm(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-amber-800">
                  Unsaved Changes
                </div>
                <h2
                  id="leave-draft-modal-title"
                  className="font-serif text-xl text-ink-900 mt-0.5"
                >
                  Discard unsaved draft?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveConfirm(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4 text-xs text-ink-600 leading-relaxed">
              <p>
                You have unsaved attribute draft changes on{' '}
                <strong className="text-ink-900">{model.name}</strong>. Leaving now
                will discard those changes.
              </p>
              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLeaveConfirm(false)}
                  className="px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                >
                  Stay &amp; keep editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLeaveConfirm(false);
                    onBack();
                  }}
                  className="px-4 py-2 rounded-xl bg-danger-700 hover:bg-danger-800 text-white text-xs font-semibold transition-colors"
                >
                  Discard &amp; leave
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
