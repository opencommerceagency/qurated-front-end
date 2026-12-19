import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import {
  ProductModel,
  SourceApiError,
  createProductModel,
} from '../services/api';
import {
  MODEL_DESCRIPTION_MAX_LENGTH,
  MODEL_NAME_MAX_LENGTH,
  validateModelDescription,
  validateModelName,
} from '../utils/modelValidation';

interface ProductModelFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (model: ProductModel) => void;
}

export const ProductModelFormModal: React.FC<ProductModelFormModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [descriptionError, setDescriptionError] = useState<string | undefined>(undefined);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (nameError) setNameError(validateModelName(val));
    if (serverError) setServerError(null);
  };

  const handleDescriptionChange = (val: string) => {
    setDescription(val);
    if (descriptionError) setDescriptionError(validateModelDescription(val));
    if (serverError) setServerError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const nextNameErr = validateModelName(name);
    const nextDescErr = validateModelDescription(description);
    setNameError(nextNameErr);
    setDescriptionError(nextDescErr);

    if (nextNameErr || nextDescErr) return;

    setIsSubmitting(true);
    try {
      const trimmedDesc = description.trim();
      const created = await createProductModel({
        name: name.trim(),
        description: trimmedDesc ? trimmedDesc : null,
      });
      onCreated(created);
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
        if (err.fieldErrors.name) {
          setNameError(err.fieldErrors.name);
        }
        if (err.fieldErrors.description) {
          setDescriptionError(err.fieldErrors.description);
        }
        setServerError(err.message);
      } else {
        setServerError(
          err instanceof Error ? err.message : 'Unable to create product model.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-model-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-card shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
              Schema Blueprint · v1
            </div>
            <h2
              id="create-model-modal-title"
              className="font-serif text-2xl text-ink-900 mt-0.5"
            >
              Create product model
            </h2>
          </div>
          <button
            type="button"
            onClick={() => !isSubmitting && onClose()}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs text-danger-700 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-danger-700" />
              <span>{serverError}</span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="model-name" className="text-xs font-medium text-ink-900">
                Model name
              </label>
              <span className="font-mono text-[10px] text-ink-400">
                {name.trim().length}/{MODEL_NAME_MAX_LENGTH}
              </span>
            </div>
            <input
              id="model-name"
              type="text"
              value={name}
              placeholder="e.g. Hardware Fasteners"
              disabled={isSubmitting}
              autoFocus
              onChange={(e) => handleNameChange(e.target.value)}
              onBlur={() => setNameError(validateModelName(name))}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? 'model-name-error' : undefined}
              className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                nameError
                  ? 'border-danger-200 focus:border-danger-700'
                  : 'border-line focus:border-sage-600'
              }`}
            />
            {nameError && (
              <p
                id="model-name-error"
                className="mt-1 text-[11px] text-danger-700 flex items-center gap-1"
              >
                <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />
                <span>{nameError}</span>
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="model-description"
                className="text-xs font-medium text-ink-900"
              >
                Description <span className="text-ink-400 font-normal">(optional)</span>
              </label>
              <span className="font-mono text-[10px] text-ink-400">
                {description.trim().length}/{MODEL_DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="model-description"
              rows={3}
              value={description}
              placeholder="Industrial bolts, screws, and DIN/ISO fastener attributes"
              disabled={isSubmitting}
              onChange={(e) => handleDescriptionChange(e.target.value)}
              onBlur={() => setDescriptionError(validateModelDescription(description))}
              aria-invalid={Boolean(descriptionError)}
              aria-describedby={
                descriptionError ? 'model-description-error' : undefined
              }
              className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none resize-none ${
                descriptionError
                  ? 'border-danger-200 focus:border-danger-700'
                  : 'border-line focus:border-sage-600'
              }`}
            />
            {descriptionError && (
              <p
                id="model-description-error"
                className="mt-1 text-[11px] text-danger-700 flex items-center gap-1"
              >
                <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />
                <span>{descriptionError}</span>
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-line flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => !isSubmitting && onClose()}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl border border-line bg-card hover:bg-well text-xs font-medium text-ink-900 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1D2621] text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isSubmitting ? 'Creating...' : 'Create Model'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
