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
