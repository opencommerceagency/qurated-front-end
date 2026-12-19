import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import {
  ProductModelAttribute,
  ProductModelAttributeDataType,
} from '../services/api';
import {
  ATTRIBUTE_DESCRIPTION_MAX_LENGTH,
  ATTRIBUTE_NAME_MAX_LENGTH,
  slugifyAttributeKey,
  validateAttributeDescription,
  validateAttributeName,
} from '../utils/modelValidation';

export interface AttributeDraftValues {
  name: string;
  key: string;
  data_type: ProductModelAttributeDataType;
  description: string | null;
  is_required: boolean;
}

interface AttributeEditorDrawerProps {
  isOpen: boolean;
  mode: 'add' | 'edit';
  initialAttribute: ProductModelAttribute | null;
  existingAttributeNames: string[];
  onClose: () => void;
  onSave: (values: AttributeDraftValues) => void;
}

const DATA_TYPE_OPTIONS: Array<{
  value: ProductModelAttributeDataType;
  label: string;
  hint: string;
}> = [
  { value: 'string', label: 'Text', hint: 'Words, titles, SKUs, or free-form strings' },
  { value: 'integer', label: 'Number', hint: 'Numeric quantities, counts, or measurements' },
  { value: 'boolean', label: 'True/False', hint: 'Yes/No or binary feature flags' },
  {
    value: 'list_of_values',
    label: 'Choice',
    hint: 'Fixed set of allowed options (configured in validation rules)',
  },
];

function normalizeDataType(raw?: string): ProductModelAttributeDataType {
  if (raw === 'integer' || raw === 'number') return 'integer';
  if (raw === 'boolean') return 'boolean';
  if (raw === 'list_of_values' || raw === 'enum') return 'list_of_values';
  return 'string';
}

export const AttributeEditorDrawer: React.FC<AttributeEditorDrawerProps> = ({
  isOpen,
  mode,
  initialAttribute,
  existingAttributeNames,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(initialAttribute?.name ?? '');
  const [dataType, setDataType] = useState<ProductModelAttributeDataType>(
    normalizeDataType(initialAttribute?.data_type)
  );
  const [description, setDescription] = useState(
    initialAttribute?.description ?? ''
  );
  const [isRequired, setIsRequired] = useState(
    initialAttribute?.is_required ?? false
  );
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [descriptionError, setDescriptionError] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentName = mode === 'edit' ? initialAttribute?.name : undefined;
  const derivedKey =
    mode === 'edit' && initialAttribute?.key && name.trim() === initialAttribute.name.trim()
      ? initialAttribute.key
      : slugifyAttributeKey(name);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const nextNameErr = validateAttributeName(
      name,
      existingAttributeNames,
      currentName
    );
    const nextDescErr = validateAttributeDescription(description);
    setNameError(nextNameErr);
    setDescriptionError(nextDescErr);

    if (nextNameErr || nextDescErr) return;

    const trimmedDesc = description.trim();
    onSave({
      name: name.trim(),
      key: derivedKey,
      data_type: dataType,
      description: trimmedDesc ? trimmedDesc : null,
      is_required: isRequired,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="attribute-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-card border-l border-line shadow-2xl h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-400">
              {mode === 'edit' ? 'Edit Attribute' : 'New Attribute'}
            </div>
            <h2
              id="attribute-drawer-title"
              className="font-serif text-xl text-ink-900 mt-0.5"
            >
              {mode === 'edit'
                ? `Edit "${initialAttribute?.name}"`
                : 'Add attribute'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attribute editor"
            className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5 flex flex-col justify-between"
          noValidate
        >
          <div className="space-y-5">
            {/* Attribute Name */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="attr-name-input"
                  className="text-xs font-medium text-ink-900"
                >
                  Attribute name <span className="text-danger-700">*</span>
                </label>
                <span className="font-mono text-[10px] text-ink-400">
                  {name.trim().length}/{ATTRIBUTE_NAME_MAX_LENGTH}
                </span>
              </div>
              <input
                id="attr-name-input"
                type="text"
                value={name}
                autoFocus
                placeholder="e.g., Color, Price, Waterproof"
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (nameError) {
                    setNameError(
                      validateAttributeName(
                        val,
                        existingAttributeNames,
                        currentName
                      )
                    );
                  }
                }}
                onBlur={() =>
                  setNameError(
                    validateAttributeName(
                      name,
                      existingAttributeNames,
                      currentName
                    )
                  )
                }
                aria-invalid={Boolean(nameError)}
                className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                  nameError
                    ? 'border-danger-200 focus:border-danger-700'
                    : 'border-line focus:border-sage-600'
                }`}
              />
              {nameError ? (
                <p className="mt-1.5 text-[11px] text-danger-700 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{nameError}</span>
                </p>
              ) : (
                <p className="mt-1.5 text-[11px] text-ink-400">
                  Field key:{' '}
                  <span className="font-mono text-ink-600">{derivedKey}</span>
                </p>
              )}
            </div>

            {/* Data Type */}
            <div>
              <div className="text-xs font-medium text-ink-900 mb-2">
                Data type <span className="text-danger-700">*</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {DATA_TYPE_OPTIONS.map((opt) => {
                  const selected = dataType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDataType(opt.value)}
                      aria-pressed={selected}
                      className={`text-left px-3 py-2.5 rounded-xl border transition-colors ${
                        selected
                          ? 'border-sage-600 bg-sage-50 text-ink-900'
                          : 'border-line bg-card hover:bg-well text-ink-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{opt.label}</span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-sage-700 shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-ink-400 mt-0.5 leading-snug">
                        {opt.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Description */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="attr-description-input"
                  className="text-xs font-medium text-ink-900"
                >
                  Description{' '}
                  <span className="text-ink-400 font-normal">(optional)</span>
                </label>
                <span className="font-mono text-[10px] text-ink-400">
                  {description.trim().length}/{ATTRIBUTE_DESCRIPTION_MAX_LENGTH}
                </span>
              </div>
              <textarea
                id="attr-description-input"
                rows={3}
                value={description}
                placeholder="Explain what this attribute captures or how it should be formatted"
                onChange={(e) => {
                  const val = e.target.value;
                  setDescription(val);
                  if (descriptionError) {
                    setDescriptionError(validateAttributeDescription(val));
                  }
                }}
                onBlur={() =>
                  setDescriptionError(validateAttributeDescription(description))
                }
                aria-invalid={Boolean(descriptionError)}
                className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none resize-none ${
                  descriptionError
                    ? 'border-danger-200 focus:border-danger-700'
                    : 'border-line focus:border-sage-600'
                }`}
              />
              {descriptionError && (
                <p className="mt-1.5 text-[11px] text-danger-700 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{descriptionError}</span>
                </p>
              )}
            </div>

            {/* Required Toggle */}
            <div className="rounded-xl border border-line bg-well px-4 py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-ink-900">
                  Required attribute
                </div>
                <div className="text-[11px] text-ink-600 mt-0.5">
                  {isRequired
                    ? 'Products missing this attribute will be flagged for review.'
                    : 'Optional — products can omit this field without failing.'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isRequired}
                aria-label="Required attribute"
                onClick={() => setIsRequired((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  isRequired ? 'bg-sage-600' : 'bg-ink-400/40'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform ${
                    isRequired ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-line flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-400">
              Updates unsaved draft
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors"
              >
                {mode === 'edit' ? 'Apply changes' : 'Add to draft'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
