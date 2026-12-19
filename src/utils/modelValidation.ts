export const MODEL_NAME_MAX_LENGTH = 100;
export const MODEL_NAME_MIN_LENGTH = 3;
export const MODEL_DESCRIPTION_MAX_LENGTH = 500;

export function validateModelName(rawName: string): string | undefined {
  const trimmed = rawName.trim();
  if (!trimmed) return 'Model name is required.';
  if (trimmed.length < MODEL_NAME_MIN_LENGTH) {
    return `Model name must be at least ${MODEL_NAME_MIN_LENGTH} characters.`;
  }
  if (trimmed.length > MODEL_NAME_MAX_LENGTH) {
    return `Model name must be ${MODEL_NAME_MAX_LENGTH} characters or fewer.`;
  }
  return undefined;
}

export function validateModelDescription(rawDescription: string): string | undefined {
  if (rawDescription.trim().length > MODEL_DESCRIPTION_MAX_LENGTH) {
    return `Description must be ${MODEL_DESCRIPTION_MAX_LENGTH} characters or fewer.`;
  }
  return undefined;
}

export const ATTRIBUTE_NAME_MAX_LENGTH = 255;
export const ATTRIBUTE_DESCRIPTION_MAX_LENGTH = 500;

export function slugifyAttributeKey(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
  return slug || 'attribute';
}

export function validateAttributeName(
  rawName: string,
  existingNames: string[],
  currentName?: string
): string | undefined {
  const trimmed = rawName.trim();
  if (!trimmed) return 'Attribute name is required.';
  if (trimmed.length > ATTRIBUTE_NAME_MAX_LENGTH) {
    return `Attribute name must be ${ATTRIBUTE_NAME_MAX_LENGTH} characters or fewer.`;
  }

  const normalized = trimmed.toLowerCase();
  const normalizedCurrent = currentName?.trim().toLowerCase();
  const isDuplicate = existingNames.some((existing) => {
    const candidate = existing.trim().toLowerCase();
    if (normalizedCurrent && candidate === normalizedCurrent) return false;
    return candidate === normalized;
  });

  if (isDuplicate) {
    return `An attribute named "${trimmed}" already exists in this model.`;
  }

  return undefined;
}

export function validateAttributeDescription(
  rawDescription: string
): string | undefined {
  if (rawDescription.trim().length > ATTRIBUTE_DESCRIPTION_MAX_LENGTH) {
    return `Description must be ${ATTRIBUTE_DESCRIPTION_MAX_LENGTH} characters or fewer.`;
  }
  return undefined;
}

export interface TextRuleErrors {
  minLength?: string;
  maxLength?: string;
  pattern?: string;
}

export interface NumberRuleErrors {
  minValue?: string;
  maxValue?: string;
}

export function validateTextRules(
  minLengthRaw: string,
  maxLengthRaw: string,
  patternRaw: string
): TextRuleErrors {
  const errors: TextRuleErrors = {};
  const minTrimmed = minLengthRaw.trim();
  const maxTrimmed = maxLengthRaw.trim();
  const patternTrimmed = patternRaw.trim();

  let parsedMin: number | undefined;
  if (minTrimmed !== '') {
    const num = Number(minTrimmed);
    if (!Number.isInteger(num) || num < 0) {
      errors.minLength = 'Min length must be a non-negative whole number.';
    } else {
      parsedMin = num;
    }
  }

  if (maxTrimmed !== '') {
    const num = Number(maxTrimmed);
    if (!Number.isInteger(num) || num <= 0) {
      errors.maxLength = 'Max length must be a positive whole number.';
    } else if (parsedMin !== undefined && num < parsedMin) {
      errors.maxLength =
        'Max length must be greater than or equal to Min length.';
    }
  }

  if (patternTrimmed !== '') {
    try {
      new RegExp(patternTrimmed);
    } catch {
      errors.pattern = 'Invalid regular expression syntax.';
    }
  }

  return errors;
}

export function validateNumberRules(
  minValueRaw: string,
  maxValueRaw: string,
  numberFormat: 'decimal' | 'integer'
): NumberRuleErrors {
  const errors: NumberRuleErrors = {};
  const minTrimmed = minValueRaw.trim();
  const maxTrimmed = maxValueRaw.trim();

  let parsedMin: number | undefined;
  if (minTrimmed !== '') {
    const num = Number(minTrimmed);
    if (!Number.isFinite(num)) {
      errors.minValue = 'Min value must be a valid number.';
    } else if (numberFormat === 'integer' && !Number.isInteger(num)) {
      errors.minValue = 'Min value must be a whole number.';
    } else {
      parsedMin = num;
    }
  }

  if (maxTrimmed !== '') {
    const num = Number(maxTrimmed);
    if (!Number.isFinite(num)) {
      errors.maxValue = 'Max value must be a valid number.';
    } else if (numberFormat === 'integer' && !Number.isInteger(num)) {
      errors.maxValue = 'Max value must be a whole number.';
    } else if (parsedMin !== undefined && num < parsedMin) {
      errors.maxValue =
        'Max value must be greater than or equal to Min value.';
    }
  }

  return errors;
}

export function isDuplicateChoiceOption(
  candidate: string,
  options: string[],
  excludeIndex?: number
): boolean {
  const normalized = candidate.trim().toLowerCase();
  if (!normalized) return false;
  return options.some((opt, idx) => {
    if (excludeIndex !== undefined && idx === excludeIndex) return false;
    return opt.trim().toLowerCase() === normalized;
  });
}

export function validateChoiceOptions(options: string[]): string | undefined {
  const nonEmpty = options.map((o) => o.trim()).filter(Boolean);
  if (nonEmpty.length === 0) {
    return 'At least one non-empty option is required for Choice attributes.';
  }
  const seen = new Set<string>();
  for (const opt of nonEmpty) {
    const key = opt.toLowerCase();
    if (seen.has(key)) {
      return `Duplicate option "${opt}" is not allowed.`;
    }
    seen.add(key);
  }
  return undefined;
}
