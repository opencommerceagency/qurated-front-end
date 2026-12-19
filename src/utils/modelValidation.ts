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
