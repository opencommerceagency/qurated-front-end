import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttributeValidationRules,
  NumberFormatOption,
  ProductModelAttribute,
  ProductModelAttributeDataType,
} from '../services/api';
import {
  ATTRIBUTE_DESCRIPTION_MAX_LENGTH,
  ATTRIBUTE_NAME_MAX_LENGTH,
  NumberRuleErrors,
  TextRuleErrors,
  isDuplicateChoiceOption,
  slugifyAttributeKey,
  validateAttributeDescription,
  validateAttributeName,
  validateChoiceOptions,
  validateNumberRules,
  validateTextRules,
} from '../utils/modelValidation';

export interface AttributeDraftValues {
  name: string;
  key: string;
  data_type: ProductModelAttributeDataType;
  description: string | null;
  is_required: boolean;
  allowed_values: string[];
  validation_rules: AttributeValidationRules | null;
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
  const initialRules = initialAttribute?.validation_rules;
  const [minLength, setMinLength] = useState(
    initialRules?.min_length !== undefined && initialRules?.min_length !== null
      ? String(initialRules.min_length)
      : ''
  );
  const [maxLength, setMaxLength] = useState(
    initialRules?.max_length !== undefined && initialRules?.max_length !== null
      ? String(initialRules.max_length)
      : ''
  );
  const [pattern, setPattern] = useState(initialRules?.pattern ?? '');
  const [numberFormat, setNumberFormat] = useState<NumberFormatOption>(
    initialRules?.number_format ?? 'integer'
  );
  const [minValue, setMinValue] = useState(
    initialRules?.min_value !== undefined && initialRules?.min_value !== null
      ? String(initialRules.min_value)
      : ''
  );
  const [maxValue, setMaxValue] = useState(
    initialRules?.max_value !== undefined && initialRules?.max_value !== null
      ? String(initialRules.max_value)
      : ''
  );
  const [booleanDefault, setBooleanDefault] = useState<'none' | 'true' | 'false'>(
    initialRules?.default_value === true
      ? 'true'
      : initialRules?.default_value === false
        ? 'false'
        : 'none'
  );
  const [choiceOptions, setChoiceOptions] = useState<string[]>(() => {
    const existing =
      initialAttribute?.allowed_values?.length
        ? initialAttribute.allowed_values
        : initialAttribute?.list_of_values ?? [];
    return [...existing];
  });
  const [newOptionInput, setNewOptionInput] = useState('');
  const [newOptionError, setNewOptionError] = useState<string | undefined>(
    undefined
  );
  const [choiceOptionsError, setChoiceOptionsError] = useState<
    string | undefined
  >(undefined);
  const [allowMultiple, setAllowMultiple] = useState<boolean>(
    Boolean(initialRules?.allow_multiple)
  );

  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [descriptionError, setDescriptionError] = useState<string | undefined>(
    undefined
  );
  const [textRuleErrors, setTextRuleErrors] = useState<TextRuleErrors>({});
  const [numberRuleErrors, setNumberRuleErrors] = useState<NumberRuleErrors>({});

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

  const handleAddChoiceOption = () => {
    const trimmed = newOptionInput.trim();
    if (!trimmed) {
      setNewOptionError('Enter a non-empty option value.');
      return;
    }
    if (isDuplicateChoiceOption(trimmed, choiceOptions)) {
      setNewOptionError(`"${trimmed}" is already in the options list.`);
      return;
    }
    const next = [...choiceOptions, trimmed];
    setChoiceOptions(next);
    setNewOptionInput('');
    setNewOptionError(undefined);
    setChoiceOptionsError(undefined);
  };

  const handleUpdateChoiceOption = (index: number, nextValue: string) => {
    const next = choiceOptions.map((item, idx) =>
      idx === index ? nextValue : item
    );
    setChoiceOptions(next);
    if (choiceOptionsError) {
      setChoiceOptionsError(validateChoiceOptions(next));
    }
  };

  const handleMoveChoiceOption = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= choiceOptions.length) return;
    setChoiceOptions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const handleRemoveChoiceOption = (index: number) => {
    const next = choiceOptions.filter((_, idx) => idx !== index);
    setChoiceOptions(next);
    if (next.length === 0) {
      setChoiceOptionsError(
        'At least one non-empty option is required for Choice attributes.'
      );
    } else {
      setChoiceOptionsError(validateChoiceOptions(next));
    }
  };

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

    let validationRules: AttributeValidationRules | null = null;

    if (dataType === 'string') {
      const errors = validateTextRules(minLength, maxLength, pattern);
      setTextRuleErrors(errors);
      if (errors.minLength || errors.maxLength || errors.pattern) return;

      const parsedMin = minLength.trim() ? Number(minLength.trim()) : undefined;
      const parsedMax = maxLength.trim() ? Number(maxLength.trim()) : undefined;
      const trimmedPattern = pattern.trim();

      if (
        parsedMin !== undefined ||
        parsedMax !== undefined ||
        trimmedPattern !== ''
      ) {
        validationRules = {
          ...(parsedMin !== undefined ? { min_length: parsedMin } : {}),
          ...(parsedMax !== undefined ? { max_length: parsedMax } : {}),
          ...(trimmedPattern !== '' ? { pattern: trimmedPattern } : {}),
        };
      }
    } else if (dataType === 'integer') {
      const errors = validateNumberRules(minValue, maxValue, numberFormat);
      setNumberRuleErrors(errors);
      if (errors.minValue || errors.maxValue) return;

      const parsedMin = minValue.trim() ? Number(minValue.trim()) : undefined;
      const parsedMax = maxValue.trim() ? Number(maxValue.trim()) : undefined;

      validationRules = {
        number_format: numberFormat,
        ...(parsedMin !== undefined ? { min_value: parsedMin } : {}),
        ...(parsedMax !== undefined ? { max_value: parsedMax } : {}),
      };
    } else if (dataType === 'boolean') {
      if (booleanDefault !== 'none') {
        validationRules = {
          default_value: booleanDefault === 'true',
        };
      }
    } else if (dataType === 'list_of_values') {
      const trimmedOptions = choiceOptions.map((opt) => opt.trim()).filter(Boolean);
      const optionsErr = validateChoiceOptions(choiceOptions);
      setChoiceOptionsError(optionsErr);
      if (optionsErr) return;

      if (allowMultiple) {
        validationRules = { allow_multiple: true };
      }

      const trimmedDesc = description.trim();
      onSave({
        name: name.trim(),
        key: derivedKey,
        data_type: dataType,
        description: trimmedDesc ? trimmedDesc : null,
        is_required: isRequired,
        allowed_values: trimmedOptions,
        validation_rules: validationRules,
      });
      return;
    }

    const trimmedDesc = description.trim();
    onSave({
      name: name.trim(),
      key: derivedKey,
      data_type: dataType,
      description: trimmedDesc ? trimmedDesc : null,
      is_required: isRequired,
      allowed_values: [],
      validation_rules: validationRules,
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
                aria-describedby={nameError ? 'attr-name-error' : undefined}
                className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                  nameError
                    ? 'border-danger-200 focus:border-danger-700'
                    : 'border-line focus:border-sage-600'
                }`}
              />
              {nameError ? (
                <p
                  id="attr-name-error"
                  className="mt-1.5 text-[11px] text-danger-700 flex items-center gap-1"
                >
                  <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />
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
              <div id="attr-datatype-label" className="text-xs font-medium text-ink-900 mb-2">
                Data type <span className="text-danger-700">*</span>
              </div>
              <div
                role="group"
                aria-labelledby="attr-datatype-label"
                className="grid grid-cols-2 gap-2"
              >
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
                aria-describedby={
                  descriptionError ? 'attr-description-error' : undefined
                }
                className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none resize-none ${
                  descriptionError
                    ? 'border-danger-200 focus:border-danger-700'
                    : 'border-line focus:border-sage-600'
                }`}
              />
              {descriptionError && (
                <p
                  id="attr-description-error"
                  className="mt-1.5 text-[11px] text-danger-700 flex items-center gap-1"
                >
                  <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />
                  <span>{descriptionError}</span>
                </p>
              )}
            </div>

            {/* Required Toggle */}
            <div className="rounded-xl border border-line bg-well px-4 py-3 flex items-center justify-between gap-4">
              <div>
                <div
                  id="attr-required-label"
                  className="text-xs font-medium text-ink-900"
                >
                  Required attribute
                </div>
                <div
                  id="attr-required-desc"
                  className="text-[11px] text-ink-600 mt-0.5"
                >
                  {isRequired
                    ? 'Products missing this attribute will be flagged for review.'
                    : 'Optional — products can omit this field without failing.'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isRequired}
                aria-labelledby="attr-required-label"
                aria-describedby="attr-required-desc"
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

            {/* Type-Specific Validation Rules */}
            {dataType === 'string' && (
              <div className="rounded-xl border border-line bg-well/60 p-4 space-y-4">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  Text validation rules
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="attr-min-length"
                      className="block text-xs font-medium text-ink-900 mb-1"
                    >
                      Min length
                    </label>
                    <input
                      id="attr-min-length"
                      type="number"
                      min={0}
                      step={1}
                      value={minLength}
                      placeholder="0"
                      onChange={(e) => {
                        const val = e.target.value;
                        setMinLength(val);
                        if (textRuleErrors.minLength || textRuleErrors.maxLength) {
                          setTextRuleErrors(validateTextRules(val, maxLength, pattern));
                        }
                      }}
                      onBlur={() =>
                        setTextRuleErrors(validateTextRules(minLength, maxLength, pattern))
                      }
                      aria-invalid={Boolean(textRuleErrors.minLength)}
                      className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        textRuleErrors.minLength
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {textRuleErrors.minLength && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{textRuleErrors.minLength}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="attr-max-length"
                      className="block text-xs font-medium text-ink-900 mb-1"
                    >
                      Max length
                    </label>
                    <input
                      id="attr-max-length"
                      type="number"
                      min={1}
                      step={1}
                      value={maxLength}
                      placeholder="No limit"
                      onChange={(e) => {
                        const val = e.target.value;
                        setMaxLength(val);
                        if (textRuleErrors.maxLength) {
                          setTextRuleErrors(validateTextRules(minLength, val, pattern));
                        }
                      }}
                      onBlur={() =>
                        setTextRuleErrors(validateTextRules(minLength, maxLength, pattern))
                      }
                      aria-invalid={Boolean(textRuleErrors.maxLength)}
                      className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        textRuleErrors.maxLength
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {textRuleErrors.maxLength && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{textRuleErrors.maxLength}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="attr-pattern-input"
                    className="block text-xs font-medium text-ink-900 mb-1"
                  >
                    Pattern / Regex{' '}
                    <span className="text-ink-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="attr-pattern-input"
                    type="text"
                    value={pattern}
                    placeholder="e.g., ^[A-Z]{2}-[0-9]{4}$"
                    onChange={(e) => {
                      const val = e.target.value;
                      setPattern(val);
                      if (textRuleErrors.pattern) {
                        setTextRuleErrors(validateTextRules(minLength, maxLength, val));
                      }
                    }}
                    onBlur={() =>
                      setTextRuleErrors(validateTextRules(minLength, maxLength, pattern))
                    }
                    aria-invalid={Boolean(textRuleErrors.pattern)}
                    className={`w-full px-3 py-1.5 text-xs font-mono rounded-lg border bg-card text-ink-900 focus:outline-none ${
                      textRuleErrors.pattern
                        ? 'border-danger-200 focus:border-danger-700'
                        : 'border-line focus:border-sage-600'
                    }`}
                  />
                  {textRuleErrors.pattern && (
                    <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{textRuleErrors.pattern}</span>
                    </p>
                  )}
                </div>
              </div>
            )}

            {dataType === 'integer' && (
              <div className="rounded-xl border border-line bg-well/60 p-4 space-y-4">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  Number validation rules
                </div>

                <div>
                  <div className="text-xs font-medium text-ink-900 mb-1.5">
                    Number format
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { value: 'integer', label: 'Whole number' },
                        { value: 'decimal', label: 'Decimal' },
                      ] as const
                    ).map((opt) => {
                      const selected = numberFormat === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setNumberFormat(opt.value);
                            setNumberRuleErrors(
                              validateNumberRules(minValue, maxValue, opt.value)
                            );
                          }}
                          aria-pressed={selected}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                            selected
                              ? 'border-sage-600 bg-sage-50 text-ink-900'
                              : 'border-line bg-card hover:bg-well text-ink-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="attr-min-value"
                      className="block text-xs font-medium text-ink-900 mb-1"
                    >
                      Min value
                    </label>
                    <input
                      id="attr-min-value"
                      type="number"
                      step={numberFormat === 'integer' ? 1 : 'any'}
                      value={minValue}
                      placeholder="No min"
                      onChange={(e) => {
                        const val = e.target.value;
                        setMinValue(val);
                        if (numberRuleErrors.minValue || numberRuleErrors.maxValue) {
                          setNumberRuleErrors(
                            validateNumberRules(val, maxValue, numberFormat)
                          );
                        }
                      }}
                      onBlur={() =>
                        setNumberRuleErrors(
                          validateNumberRules(minValue, maxValue, numberFormat)
                        )
                      }
                      aria-invalid={Boolean(numberRuleErrors.minValue)}
                      className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        numberRuleErrors.minValue
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {numberRuleErrors.minValue && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{numberRuleErrors.minValue}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="attr-max-value"
                      className="block text-xs font-medium text-ink-900 mb-1"
                    >
                      Max value
                    </label>
                    <input
                      id="attr-max-value"
                      type="number"
                      step={numberFormat === 'integer' ? 1 : 'any'}
                      value={maxValue}
                      placeholder="No max"
                      onChange={(e) => {
                        const val = e.target.value;
                        setMaxValue(val);
                        if (numberRuleErrors.maxValue) {
                          setNumberRuleErrors(
                            validateNumberRules(minValue, val, numberFormat)
                          );
                        }
                      }}
                      onBlur={() =>
                        setNumberRuleErrors(
                          validateNumberRules(minValue, maxValue, numberFormat)
                        )
                      }
                      aria-invalid={Boolean(numberRuleErrors.maxValue)}
                      className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        numberRuleErrors.maxValue
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {numberRuleErrors.maxValue && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{numberRuleErrors.maxValue}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {dataType === 'boolean' && (
              <div className="rounded-xl border border-line bg-well/60 p-4 space-y-3">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  True / False default value
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'none', label: 'None' },
                      { value: 'true', label: 'True' },
                      { value: 'false', label: 'False' },
                    ] as const
                  ).map((opt) => {
                    const selected = booleanDefault === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setBooleanDefault(opt.value)}
                        aria-pressed={selected}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                          selected
                            ? 'border-sage-600 bg-sage-50 text-ink-900'
                            : 'border-line bg-card hover:bg-well text-ink-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {dataType === 'list_of_values' && (
              <div className="rounded-xl border border-line bg-well/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                    Choice options <span className="text-danger-700">*</span>
                  </div>
                  <span className="font-mono text-[10px] text-ink-400">
                    {choiceOptions.length} option{choiceOptions.length === 1 ? '' : 's'}
                  </span>
                </div>

                {/* Single vs Multi-select */}
                <div>
                  <div className="text-xs font-medium text-ink-900 mb-1.5">
                    Selection mode
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: false, label: 'Single select' },
                      { value: true, label: 'Multi-select' },
                    ].map((opt) => {
                      const selected = allowMultiple === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setAllowMultiple(opt.value)}
                          aria-pressed={selected}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                            selected
                              ? 'border-sage-600 bg-sage-50 text-ink-900'
                              : 'border-line bg-card hover:bg-well text-ink-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Add option input */}
                <div>
                  <label
                    htmlFor="choice-new-option"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    Add allowed value
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="choice-new-option"
                      type="text"
                      value={newOptionInput}
                      placeholder="e.g., Small, Medium, Large"
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewOptionInput(val);
                        if (
                          val.trim() &&
                          isDuplicateChoiceOption(val, choiceOptions)
                        ) {
                          setNewOptionError(
                            `"${val.trim()}" is already in the options list.`
                          );
                        } else {
                          setNewOptionError(undefined);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddChoiceOption();
                        }
                      }}
                      aria-invalid={Boolean(newOptionError)}
                      className={`flex-1 px-3 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        newOptionError
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={handleAddChoiceOption}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-well text-xs font-medium text-ink-900"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                  {newOptionError && (
                    <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{newOptionError}</span>
                    </p>
                  )}
                </div>

                {/* Options List */}
                {choiceOptions.length > 0 && (
                  <div className="space-y-2">
                    {choiceOptions.map((opt, idx) => {
                      const isDup = isDuplicateChoiceOption(
                        opt,
                        choiceOptions,
                        idx
                      );
                      const isEmpty = !opt.trim();
                      return (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={opt}
                              aria-label={`Option ${idx + 1}`}
                              onChange={(e) =>
                                handleUpdateChoiceOption(idx, e.target.value)
                              }
                              aria-invalid={isDup || isEmpty}
                              className={`flex-1 px-2.5 py-1.5 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                                isDup || isEmpty
                                  ? 'border-danger-200 focus:border-danger-700'
                                  : 'border-line focus:border-sage-600'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => handleMoveChoiceOption(idx, -1)}
                              disabled={idx === 0}
                              aria-label={`Move option ${idx + 1} up`}
                              className="p-1.5 rounded-lg border border-line bg-card hover:bg-well text-ink-600 disabled:opacity-35"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveChoiceOption(idx, 1)}
                              disabled={idx === choiceOptions.length - 1}
                              aria-label={`Move option ${idx + 1} down`}
                              className="p-1.5 rounded-lg border border-line bg-card hover:bg-well text-ink-600 disabled:opacity-35"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveChoiceOption(idx)}
                              aria-label={`Remove option ${idx + 1}`}
                              className="p-1.5 rounded-lg border border-danger-200 bg-danger-50 hover:bg-danger-100 text-danger-700"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          {isDup && (
                            <p className="text-[11px] text-danger-700 flex items-center gap-1">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>Duplicate option value.</span>
                            </p>
                          )}
                          {isEmpty && (
                            <p className="text-[11px] text-danger-700 flex items-center gap-1">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>Option cannot be empty.</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {choiceOptionsError && (
                  <p className="text-[11px] text-danger-700 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{choiceOptionsError}</span>
                  </p>
                )}
              </div>
            )}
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
