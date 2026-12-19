import {
  ProductRecord,
  SourceDocument,
  EnrichmentRun,
  UserPreferences,
} from '../types/catalog';

const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim();

const ROOT_API_URL = RAW_API_URL
  ? RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '')
  : '';
const API_BASE_URL = `${ROOT_API_URL}/api`;

// Cloud Run scales to zero when idle and can take ~2-3s to wake up on the first request.
export const REQUEST_TIMEOUT_MS = 15_000;

// Manual sync polling: 60 attempts x 2s = 2 minutes max before giving up on a stuck run.
export const SYNC_POLL_INTERVAL_MS = 2_000;
export const MAX_SYNC_POLL_ATTEMPTS = 60;

export type SourceProtocol = 'HTTP' | 'HTTPS' | 'FTP' | 'SFTP';
export type SourceLifecycleStatus = 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
export type IngestionRunStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface HealthCheckResponse {
  status: string;
  message: string;
  timestamp: string;
}

export type ApiHttpMethod = 'GET' | 'POST';
export type ApiAuthType = 'none' | 'api_key' | 'bearer' | 'basic';

export interface HttpSourceConnectionConfig {
  url: string;
  http_method?: ApiHttpMethod;
  auth_type?: ApiAuthType;
  api_key_header?: string;
  api_key?: string;
  token?: string;
  user?: string;
  password?: string;
  delimiter?: ',' | ';' | '\t' | 'auto' | string;
  encoding?: string;
  skip_rows?: number;
  [key: string]: unknown;
}

export interface FtpSourceConnectionConfig {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  remotePath?: string;
  secure?: boolean;
  url?: string;
  delimiter?: ',' | ';' | '\t' | 'auto' | string;
  encoding?: string;
  skip_rows?: number;
  [key: string]: unknown;
}

export type SourceConnectionConfig = HttpSourceConnectionConfig | FtpSourceConnectionConfig;

export interface IngestionSource {
  id: string;
  merchant_id?: string;
  name: string;
  type: 'csv' | 'xml' | 'api' | string;
  protocol: SourceProtocol;
  status?: SourceLifecycleStatus;
  default_model_id?: string | null;
  connection_config: SourceConnectionConfig;
  dialect_config?: Record<string, unknown>;
  schedule_cron?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  archived_by?: string | null;
  archived_at?: string | null;
  last_run_at?: string | null;
  last_run_status?: IngestionRunStatus | null;
  last_run_error?: string | null;
  last_run_finished_at?: string | null;
  last_run_total_rows?: number | null;
  last_run_valid_rows?: number | null;
  last_run_failed_rows?: number | null;
  last_resolved_file?: string | null;
  user_title?: string | null;
  suggested_fix?: string | null;
  technical_detail?: string | null;
  error_code?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateIngestionSourceInput {
  name: string;
  type: 'csv' | 'xml' | 'api' | string;
  protocol: SourceProtocol;
  default_model_id?: string;
  connection_config: SourceConnectionConfig;
  dialect_config?: Record<string, unknown>;
  schedule_cron?: string | null;
}

export interface UpdateIngestionSourceInput {
  name?: string;
  type?: 'csv' | 'xml' | 'api' | string;
  protocol?: SourceProtocol;
  status?: SourceLifecycleStatus;
  default_model_id?: string | null;
  schedule_cron?: string | null;
  connection_config?: SourceConnectionConfig;
  dialect_config?: Record<string, unknown>;
}

export interface IngestionRun {
  id: string;
  source_id: string;
  merchant_id?: string;
  status: IngestionRunStatus;
  started_at: string;
  finished_at?: string | null;
  total_rows?: number | null;
  valid_rows?: number | null;
  failed_rows?: number | null;
  error_message?: string | null;
  duration_seconds?: number | null;
  trigger_type?: 'MANUAL' | 'SCHEDULED' | string | null;
  resolved_filename?: string | null;
  user_title?: string | null;
  suggested_fix?: string | null;
  technical_detail?: string | null;
  error_code?: string | null;
}

export interface FriendlyFetchError {
  title: string;
  hint: string;
  raw?: string;
  code?: string;
}

export interface SourceDiagnosticInfo {
  severity: 'FAILED' | 'WARNING';
  userTitle: string;
  suggestedFix: string;
  code?: string;
  technicalDetail: string;
  timestamp?: string | null;
}

export class SourceApiError extends Error {
  status: number;
  code?: string;
  fieldErrors: Record<string, string>;
  formError?: string;

  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
    formError?: string,
    code?: string
  ) {
    super(message);
    this.name = 'SourceApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.formError = formError;
  }
}

export interface WorkspaceSnapshot {
  isConnected: boolean;
  products: ProductRecord[];
  sources: SourceDocument[];
  runs: EnrichmentRun[];
  preferences: UserPreferences;
}

export function buildSourceHeaders(
  includeJsonContentType = true
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const externalSignal = init.signal;
  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  }

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      const msg = `Request timed out after ${Math.round(timeoutMs / 1000)} seconds. The backend may be waking up from idle—please retry.`;
      throw new SourceApiError(msg, 408, {}, msg, 'REQUEST_TIMEOUT');
    }
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    const msg =
      'Unable to reach the Qurated backend API. Check your network connection or VITE_API_URL.';
    throw new SourceApiError(msg, 0, {}, msg, 'NETWORK_ERROR');
  } finally {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function collectFieldErrors(
  fieldErrorsObj: Record<string, unknown> | undefined
): Record<string, string> {
  if (!fieldErrorsObj || typeof fieldErrorsObj !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [field, messages] of Object.entries(fieldErrorsObj)) {
    if (Array.isArray(messages) && messages.length > 0) {
      out[field] = String(messages[0]);
    }
  }
  return out;
}

export function extractSourceValidationErrors(data: unknown): Record<string, string> {
  const payload = data as {
    errors?: { fieldErrors?: Record<string, unknown>; formErrors?: unknown[] };
    details?: { fieldErrors?: Record<string, unknown>; formErrors?: unknown[] };
    error?: unknown;
    message?: unknown;
  } | null;

  // Envelope 4: Zod flattened validation on POST/PUT /api/sources ({ errors: { formErrors, fieldErrors } })
  const sourceFieldErrors = collectFieldErrors(payload?.errors?.fieldErrors);
  if (Object.keys(sourceFieldErrors).length > 0) {
    return sourceFieldErrors;
  }
  if (Array.isArray(payload?.errors?.formErrors) && payload.errors.formErrors.length > 0) {
    return { _form: String(payload.errors.formErrors[0]) };
  }

  // Envelope 2: Structured validation ({ error, message, details: { formErrors, fieldErrors } })
  const detailFieldErrors = collectFieldErrors(payload?.details?.fieldErrors);
  if (Object.keys(detailFieldErrors).length > 0) {
    return detailFieldErrors;
  }
  if (Array.isArray(payload?.details?.formErrors) && payload.details.formErrors.length > 0) {
    return { _form: String(payload.details.formErrors[0]) };
  }

  // Envelope 1 & 3: { error, message? }
  if (payload?.message) {
    return { _form: String(payload.message) };
  }
  if (payload?.error) {
    return { _form: String(payload.error) };
  }

  return { _form: 'Unable to save source. Please check your inputs.' };
}

const MASKED_SECRET_FIELDS = new Set([
  'password',
  'api_key',
  'apikey',
  'token',
  'secret',
  'client_secret',
  'access_token',
  'private_key',
]);

export function hasMaskedSecretValue(config?: Record<string, unknown> | null): boolean {
  if (!config) return false;
  return Object.entries(config).some(
    ([key, val]) => MASKED_SECRET_FIELDS.has(key.toLowerCase()) && val === '********'
  );
}

export function formatFetchError(rawMessage?: string | null): FriendlyFetchError | null {
  if (!rawMessage) return null;
  const msg = rawMessage.toLowerCase();
  const httpCodeMatch = /http error:\s*(\d{3})/i.exec(rawMessage);
  const extractedCode = httpCodeMatch?.[1];

  if (
    msg.includes('530') ||
    msg.includes('login incorrect') ||
    msg.includes('authentication') ||
    msg.includes('http error: 401') ||
    msg.includes('http error: 403')
  ) {
    return {
      title: 'Authentication failed.',
      hint: "Check that your username, password, or API key is correct and hasn't expired.",
      raw: rawMessage,
      code: extractedCode || (msg.includes('530') ? '530' : 'AUTH_ERROR'),
    };
  }
  if (
    msg.includes('550') ||
    msg.includes('no such file') ||
    msg.includes('failed to open') ||
    msg.includes('http error: 404')
  ) {
    return {
      title: 'No matching CSV file found.',
      hint: 'No files matched your path or pattern (e.g., catalog_*.csv). Verify the folder path and filename pattern on the server.',
      raw: rawMessage,
      code: extractedCode || (msg.includes('550') ? '550' : 'NOT_FOUND'),
    };
  }
  if (
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('abort') ||
    msg.includes('timeout') ||
    msg.includes('etimedout')
  ) {
    return {
      title: 'Server not found or timed out.',
      hint: 'Verify the hostname/URL is spelled correctly and that the server accepts external connections.',
      raw: rawMessage,
      code: msg.includes('etimedout') || msg.includes('timeout') ? 'ETIMEDOUT' : 'ENOTFOUND',
    };
  }
  if (msg.includes('econnrefused') || msg.includes('econnreset')) {
    return {
      title: 'Connection refused.',
      hint: 'Verify the host and port, and ensure the supplier server accepts incoming connections.',
      raw: rawMessage,
      code: 'ECONNREFUSED',
    };
  }
  if (/http error: 5\d\d/.test(msg)) {
    return {
      title: 'Supplier server unavailable.',
      hint: 'The supplier server returned an internal error. Wait a few minutes and retry.',
      raw: rawMessage,
      code: extractedCode || '5XX',
    };
  }
  if (
    msg.includes('html page instead of a csv') ||
    msg.includes('invalid csv') ||
    msg.includes('parse')
  ) {
    return {
      title: 'Invalid file format.',
      hint: 'The downloaded file could not be read as a valid CSV. Check the file contents or delimiter settings.',
      raw: rawMessage,
      code: 'PARSE_ERROR',
    };
  }
  if (msg.includes('unchanged') || msg.includes('no new file')) {
    return {
      title: 'No new file found.',
      hint: 'The latest matching file was already processed in a previous run.',
      raw: rawMessage,
      code: 'UNCHANGED_FILE',
    };
  }
  if (msg.includes('blocked for security')) {
    return {
      title: 'Address blocked for security.',
      hint: 'Only public HTTPS or SFTP addresses are allowed (localhost and private IPs are blocked).',
      raw: rawMessage,
      code: 'SSRF_BLOCKED',
    };
  }
  if (msg.includes('unable to determine transport protocol')) {
    return {
      title: 'Incomplete connection configuration.',
      hint: 'Choose SFTP or HTTPS and supply a valid URL or host details.',
      raw: rawMessage,
      code: 'INVALID_CONFIG',
    };
  }
  if (msg.includes('server restart')) {
    return {
      title: 'Sync was interrupted.',
      hint: 'The backend restarted mid-download. Click Retry Fetch to download again.',
      raw: rawMessage,
      code: 'INTERRUPTED',
    };
  }

  return {
    title: 'Download failed.',
    hint: 'Review your connection settings and try fetching again.',
    raw: rawMessage,
    code: extractedCode,
  };
}

interface DiagnosticFieldsInput {
  isFailed: boolean;
  totalRows?: number | null;
  validRows?: number | null;
  failedRows?: number | null;
  rawError?: string | null;
  userTitle?: string | null;
  suggestedFix?: string | null;
  technicalDetail?: string | null;
  errorCode?: string | null;
  timestamp?: string | null;
}

function buildDiagnosticInfo(input: DiagnosticFieldsInput): SourceDiagnosticInfo | null {
  const failedRows = input.failedRows ?? 0;
  const totalRows = input.totalRows;
  const validRows = input.validRows;
  const isWarning =
    !input.isFailed &&
    ((typeof failedRows === 'number' && failedRows > 0) || totalRows === 0);

  if (!input.isFailed && !isWarning) {
    return null;
  }

  if (input.isFailed) {
    const mapped = formatFetchError(input.rawError);
    return {
      severity: 'FAILED',
      userTitle: input.userTitle || mapped?.title || 'Download failed.',
      suggestedFix:
        input.suggestedFix ||
        mapped?.hint ||
        'Review your connection settings and try fetching again.',
      code: input.errorCode || mapped?.code,
      technicalDetail:
        input.technicalDetail || input.rawError || 'No additional error detail recorded.',
      timestamp: input.timestamp,
    };
  }

  if (totalRows === 0) {
    return {
      severity: 'WARNING',
      userTitle: input.userTitle || 'File contained 0 rows.',
      suggestedFix:
        input.suggestedFix ||
        "Connected successfully, but the CSV had no data rows. Check if the supplier's export finished generating.",
      code: input.errorCode || 'EMPTY_FILE',
      technicalDetail:
        input.technicalDetail ||
        `Run completed with total_rows=0, valid_rows=${validRows ?? 0}.`,
      timestamp: input.timestamp,
    };
  }

  return {
    severity: 'WARNING',
    userTitle: input.userTitle || 'Some CSV rows failed validation.',
    suggestedFix:
      input.suggestedFix ||
      `${validRows ?? 0} rows imported, ${failedRows} rows flagged. Check delimiter, encoding, or required SKU/price/EAN columns.`,
    code: input.errorCode || 'PARTIAL_ROW_ERRORS',
    technicalDetail:
      input.technicalDetail ||
      `total_rows=${totalRows ?? 'unknown'}, valid_rows=${validRows ?? 0}, failed_rows=${failedRows}.`,
    timestamp: input.timestamp,
  };
}

export function getSourceDiagnostics(
  source: IngestionSource,
  activeRun?: IngestionRun | null
): SourceDiagnosticInfo | null {
  return buildDiagnosticInfo({
    isFailed: source.last_run_status === 'FAILED' || activeRun?.status === 'FAILED',
    totalRows: activeRun?.total_rows ?? source.last_run_total_rows,
    validRows: activeRun?.valid_rows ?? source.last_run_valid_rows,
    failedRows: activeRun?.failed_rows ?? source.last_run_failed_rows ?? 0,
    rawError: activeRun?.error_message ?? source.last_run_error,
    userTitle: activeRun?.user_title ?? source.user_title,
    suggestedFix: activeRun?.suggested_fix ?? source.suggested_fix,
    technicalDetail: activeRun?.technical_detail ?? source.technical_detail,
    errorCode: activeRun?.error_code ?? source.error_code,
    timestamp: activeRun?.finished_at ?? source.last_run_finished_at,
  });
}

export function getRunDiagnostics(run: IngestionRun): SourceDiagnosticInfo | null {
  return buildDiagnosticInfo({
    isFailed: run.status === 'FAILED',
    totalRows: run.total_rows,
    validRows: run.valid_rows,
    failedRows: run.failed_rows ?? 0,
    rawError: run.error_message,
    userTitle: run.user_title,
    suggestedFix: run.suggested_fix,
    technicalDetail: run.technical_detail,
    errorCode: run.error_code,
    timestamp: run.finished_at ?? run.started_at,
  });
}

async function parseErrorResponse(res: Response): Promise<SourceApiError> {
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }
  const payload = parsed as { error?: unknown; message?: unknown } | null;
  const code = typeof payload?.error === 'string' ? payload.error : undefined;
  const fieldErrors = extractSourceValidationErrors(parsed);

  let formError =
    fieldErrors._form || Object.values(fieldErrors)[0] || `Request failed (${res.status})`;

  if (res.status === 401 && !payload?.message) {
    formError =
      typeof payload?.error === 'string'
        ? payload.error
        : 'Unauthorized: Check your server-side API_KEY proxy configuration.';
  } else if (res.status === 500 && !payload?.error && !payload?.message) {
    formError = 'Backend server error (500). Please try again shortly.';
  }

  return new SourceApiError(formError, res.status, fieldErrors, formError, code);
}

export async function checkBackendHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${ROOT_API_URL}/health`, { method: 'GET', signal });
    if (!res.ok) return false;
    const data = (await res.json()) as Partial<HealthCheckResponse>;
    return data.status === 'ok';
  } catch {
    return false;
  }
}

export async function listIngestionSources(
  options?: { status?: SourceLifecycleStatus; signal?: AbortSignal }
): Promise<IngestionSource[]> {
  const params = new URLSearchParams();
  if (options?.status) {
    params.set('status', options.status);
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(`${API_BASE_URL}/sources${query}`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (Array.isArray(data)) return data as IngestionSource[];
  if (Array.isArray(data?.sources)) return data.sources as IngestionSource[];
  return [];
}

export async function createIngestionSource(
  input: CreateIngestionSourceInput
): Promise<IngestionSource> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/sources`, {
    method: 'POST',
    headers: buildSourceHeaders(true),
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return (data?.source ?? data) as IngestionSource;
}

export async function updateIngestionSource(
  sourceId: string,
  input: UpdateIngestionSourceInput
): Promise<IngestionSource> {
  if (
    input.connection_config &&
    hasMaskedSecretValue(input.connection_config as Record<string, unknown>)
  ) {
    throw new SourceApiError(
      'Cannot save masked credential placeholder ("********"). Re-enter the secret or omit connection_config.',
      400,
      { connection_config: 'Re-enter sensitive credentials rather than sending "********".' },
      'Re-enter sensitive credentials rather than sending "********".'
    );
  }

  const res = await fetchWithTimeout(`${API_BASE_URL}/sources/${sourceId}`, {
    method: 'PUT',
    headers: buildSourceHeaders(true),
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return (data?.source ?? data) as IngestionSource;
}

export async function getSourceRuns(
  sourceId: string,
  signal?: AbortSignal
): Promise<IngestionRun[]> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/sources/${sourceId}/runs`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (Array.isArray(data?.runs)) return data.runs as IngestionRun[];
  if (Array.isArray(data)) return data as IngestionRun[];
  return [];
}

export async function triggerAndPollSync(
  sourceId: string,
  onUpdate?: (run: IngestionRun) => void,
  signal?: AbortSignal,
  onConflict?: () => void
): Promise<IngestionRun | null> {
  const headers = buildSourceHeaders(true);
  const syncRes = await fetchWithTimeout(`${API_BASE_URL}/sources/${sourceId}/sync`, {
    method: 'POST',
    headers,
    signal,
  });

  let runId: string | undefined;

  if (syncRes.status === 202) {
    const body = await syncRes.json();
    runId = body.run_id;
  } else if (syncRes.status === 409) {
    onConflict?.();
    const runs = await getSourceRuns(sourceId, signal);
    runId = runs.find((r) => r.status === 'PROCESSING')?.id;
    if (!runId) return null;
  } else {
    throw await parseErrorResponse(syncRes);
  }

  let attempts = 0;

  while (!signal?.aborted) {
    if (attempts >= MAX_SYNC_POLL_ATTEMPTS) {
      const msg = `Sync is still running on the server after ${Math.round(
        (MAX_SYNC_POLL_ATTEMPTS * SYNC_POLL_INTERVAL_MS) / 60_000
      )} minutes. Refresh in a moment to check the final status.`;
      throw new SourceApiError(msg, 408, {}, msg, 'SYNC_POLL_TIMEOUT');
    }
    attempts += 1;

    await new Promise((resolve) => setTimeout(resolve, SYNC_POLL_INTERVAL_MS));
    if (signal?.aborted) break;

    const runRes = await fetchWithTimeout(`${API_BASE_URL}/sources/runs/${runId}`, {
      method: 'GET',
      headers: buildSourceHeaders(false),
      signal,
    });
    if (!runRes.ok) {
      throw await parseErrorResponse(runRes);
    }

    const run = (await runRes.json()) as IngestionRun;
    onUpdate?.(run);

    if (run.status !== 'PROCESSING') {
      return run;
    }
  }

  return null;
}

export type ProductModelStatus = 'ACTIVE' | 'ARCHIVED';
export type ProductModelAttributeDataType =
  | 'string'
  | 'integer'
  | 'boolean'
  | 'list_of_values';

export type NumberFormatOption = 'decimal' | 'integer';

export interface AttributeValidationRules {
  min_length?: number | null;
  max_length?: number | null;
  pattern?: string | null;
  number_format?: NumberFormatOption | null;
  min_value?: number | null;
  max_value?: number | null;
  default_value?: boolean | null;
  allow_multiple?: boolean | null;
}

export interface ProductModelAttribute {
  id: string;
  model_id: string;
  name: string;
  key: string;
  description?: string | null;
  data_type: ProductModelAttributeDataType;
  is_required: boolean;
  unit_type?: string | null;
  allowed_values: string[];
  list_of_values?: string[];
  validation_rules?: AttributeValidationRules | null;
}

export interface ProductModel {
  id: string;
  merchant_id: string | null;
  name: string;
  description?: string | null;
  status: ProductModelStatus;
  schema_version: number;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
  attributes: ProductModelAttribute[];
  linked_sources_count?: number;
  linked_products_count?: number;
}

export interface ProductModelAttributeInput {
  name: string;
  key?: string;
  description?: string | null;
  data_type: ProductModelAttributeDataType;
  is_required?: boolean;
  unit_type?: string | null;
  allowed_values?: string[];
  list_of_values?: string[];
  validation_rules?: AttributeValidationRules | null;
}

export interface ProductModelVersion {
  id?: string;
  version: number;
  snapshot?: ProductModel | null;
  created_at?: string;
  created_by?: string | null;
}

export interface ModelUsageSource {
  id: string;
  name: string;
  protocol?: string;
  status?: string;
  model_version?: number | null;
}

export interface ModelUsageProduct {
  id: string;
  name?: string | null;
  supplier_sku?: string | null;
  state?: string | null;
  model_version_id?: string | null;
  model_version?: number | null;
}

export interface ProductModelUsage {
  sources: ModelUsageSource[];
  products: ModelUsageProduct[];
  sourceCount: number;
  productCount: number;
}

export interface CreateProductModelInput {
  name: string;
  description?: string | null;
}

export interface UpdateProductModelInput {
  name?: string;
  description?: string | null;
  status?: ProductModelStatus;
  attributes?: ProductModelAttributeInput[];
}

export async function listProductModels(options?: {
  status?: ProductModelStatus;
  signal?: AbortSignal;
}): Promise<ProductModel[]> {
  const params = new URLSearchParams();
  if (options?.status) {
    params.set('status', options.status);
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(`${API_BASE_URL}/models${query}`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (Array.isArray(data)) return data as ProductModel[];
  if (Array.isArray(data?.models)) return data.models as ProductModel[];
  return [];
}

export async function getProductModel(
  modelId: string,
  options?: { version?: number; signal?: AbortSignal }
): Promise<ProductModel> {
  const query =
    typeof options?.version === 'number' ? `?version=${options.version}` : '';
  const res = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}${query}`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return (data?.model ?? data) as ProductModel;
}

export async function listModelAttributes(
  modelId: string,
  options?: { signal?: AbortSignal }
): Promise<ProductModelAttribute[]> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}/attributes`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (Array.isArray(data)) return data as ProductModelAttribute[];
  if (Array.isArray(data?.attributes)) return data.attributes as ProductModelAttribute[];
  return [];
}

export async function listProductModelVersions(
  modelId: string,
  options?: { signal?: AbortSignal }
): Promise<ProductModelVersion[]> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}/versions`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (Array.isArray(data)) return data as ProductModelVersion[];
  if (Array.isArray(data?.versions)) return data.versions as ProductModelVersion[];
  return [];
}

interface RawProductSummary {
  id: string;
  name?: string | null;
  supplier_sku?: string | null;
  state?: string | null;
  model_id?: string | null;
  model_version_id?: string | null;
  model_version?: number | null;
}

export async function getProductModelUsage(
  modelId: string,
  options?: {
    versions?: ProductModelVersion[];
    signal?: AbortSignal;
  }
): Promise<ProductModelUsage> {
  const usageRes = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}/usage`, {
    method: 'GET',
    headers: buildSourceHeaders(false),
    signal: options?.signal,
  });

  if (usageRes.ok) {
    const data = await usageRes.json();
    const sources: ModelUsageSource[] = Array.isArray(data?.sources)
      ? data.sources
      : [];
    const products: ModelUsageProduct[] = Array.isArray(data?.products)
      ? data.products
      : [];
    return {
      sources,
      products,
      sourceCount:
        typeof data?.source_count === 'number'
          ? data.source_count
          : sources.length,
      productCount:
        typeof data?.product_count === 'number'
          ? data.product_count
          : products.length,
    };
  }

  if (usageRes.status !== 404) {
    throw await parseErrorResponse(usageRes);
  }

  // Fallback when B2 does not yet expose GET /api/models/:id/usage:
  // derive linked sources and products from existing live endpoints.
  const versionMap = new Map<string, number>();
  for (const v of options?.versions ?? []) {
    if (v.id) versionMap.set(v.id, v.version);
    if (v.snapshot?.id && v.snapshot.id !== modelId) {
      versionMap.set(v.snapshot.id, v.version);
    }
  }

  const [allSources, productsRes] = await Promise.all([
    listIngestionSources({ signal: options?.signal }),
    fetchWithTimeout(`${API_BASE_URL}/products?limit=100`, {
      method: 'GET',
      headers: buildSourceHeaders(false),
      signal: options?.signal,
    }),
  ]);

  const linkedSources: ModelUsageSource[] = allSources
    .filter((src) => src.default_model_id === modelId)
    .map((src) => ({
      id: src.id,
      name: src.name,
      protocol: src.protocol,
      status: src.status,
      model_version: null,
    }));

  let linkedProducts: ModelUsageProduct[] = [];
  if (productsRes.ok) {
    const prodData = await productsRes.json();
    const rows: RawProductSummary[] = Array.isArray(prodData?.data)
      ? prodData.data
      : Array.isArray(prodData)
        ? prodData
        : [];
    linkedProducts = rows
      .filter(
        (p) =>
          p.model_id === modelId ||
          (p.model_version_id ? versionMap.has(p.model_version_id) : false)
      )
      .map((p) => ({
        id: p.id,
        name: p.name ?? null,
        supplier_sku: p.supplier_sku ?? null,
        state: p.state ?? null,
        model_version_id: p.model_version_id ?? null,
        model_version:
          p.model_version ??
          (p.model_version_id ? versionMap.get(p.model_version_id) ?? null : null),
      }));
  }

  return {
    sources: linkedSources,
    products: linkedProducts,
    sourceCount: linkedSources.length,
    productCount: linkedProducts.length,
  };
}

export async function createProductModel(
  input: CreateProductModelInput
): Promise<ProductModel> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/models`, {
    method: 'POST',
    headers: buildSourceHeaders(true),
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return (data?.model ?? data) as ProductModel;
}

export async function updateProductModel(
  modelId: string,
  input: UpdateProductModelInput
): Promise<ProductModel> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}`, {
    method: 'PUT',
    headers: buildSourceHeaders(true),
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return (data?.model ?? data) as ProductModel;
}

export async function archiveProductModel(modelId: string): Promise<{
  message: string;
  id: string;
  status: ProductModelStatus;
}> {
  const res = await fetchWithTimeout(`${API_BASE_URL}/models/${modelId}`, {
    method: 'DELETE',
    headers: buildSourceHeaders(false),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return (await res.json()) as {
    message: string;
    id: string;
    status: ProductModelStatus;
  };
}

export const DUMMY_SNAPSHOT: WorkspaceSnapshot = {
  isConnected: false,
  products: [
    {
      id: 'prod-01',
      sku: 'REY-933-M8X40',
      title: 'Hexagon head screw M8 × 40',
      templateName: 'REYHER · webshop product template',
      totalRequiredFields: 9,
      status: 'In review',
      fields: [
        {
          id: 'title',
          label: 'Product title',
          found: true,
          proposedValue: 'Hexagon head screw M8 × 40',
          confidence: 0.98,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 160 · printed p. 158',
          excerpt: 'ISO 4017 (DIN 933) Hexagon head screws with thread up to head — M8 × 40',
          approved: false,
        },
        {
          id: 'category',
          label: 'Category',
          found: true,
          proposedValue: 'Fasteners / Hexagon screws',
          confidence: 0.94,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 160 · printed p. 158',
          excerpt: 'Section 01 · Hexagon head screws and bolts',
          approved: false,
        },
        {
          id: 'material',
          label: 'Material / grade',
          found: false,
          proposedValue: '',
          confidence: 0.12,
          emptyReason: 'No material grade is stated in the cited REYHER pages.',
          approved: false,
        },
        {
          id: 'standard',
          label: 'Standard',
          found: true,
          proposedValue: 'ISO 4017 (DIN 933)',
          confidence: 0.99,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 160 · printed p. 158',
          excerpt: 'Standard specification: ISO 4017 / DIN 933 full thread',
          approved: false,
        },
        {
          id: 'thread-pitch',
          label: 'Thread pitch',
          found: true,
          proposedValue: '1.25 mm (Metric coarse)',
          confidence: 0.84,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 160 · printed p. 158',
          excerpt: 'Nominal diameter d = M8, pitch P = 1.25 mm',
          approved: false,
        },
        {
          id: 'head-height',
          label: 'Head height (k)',
          found: true,
          proposedValue: '5.3 mm',
          confidence: 0.78,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 160 · printed p. 158',
          excerpt: 'Dimension table: k max = 5.45 mm, k nom = 5.3 mm',
          approved: false,
        },
      ],
    },
    {
      id: 'prod-02',
      sku: 'REY-912-M6X25',
      title: 'Socket head cap screw M6 × 25',
      templateName: 'REYHER · webshop product template',
      totalRequiredFields: 9,
      status: 'Awaiting review',
      fields: [
        {
          id: 'title',
          label: 'Product title',
          found: true,
          proposedValue: 'Socket head cap screw M6 × 25',
          confidence: 0.96,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 214 · printed p. 212',
          excerpt: 'ISO 4762 (DIN 912) Hexagon socket head cap screws M6 × 25',
          approved: false,
        },
        {
          id: 'standard',
          label: 'Standard',
          found: true,
          proposedValue: 'ISO 4762 (DIN 912)',
          confidence: 0.99,
          sourceFile: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
          sourcePage: 'PDF p. 214 · printed p. 212',
          excerpt: 'ISO 4762 / DIN 912 cylindrical head',
          approved: false,
        },
      ],
    },
    {
      id: 'prod-03',
      sku: 'MAR-125-M10',
      title: 'Plain washer Form A M10',
      templateName: 'REYHER · webshop product template',
      totalRequiredFields: 9,
      status: 'Awaiting review',
      fields: [],
    },
    {
      id: 'prod-04',
      sku: 'SP-985-M8',
      title: 'Prevailing torque hexagon nut M8',
      templateName: 'REYHER · webshop product template',
      totalRequiredFields: 9,
      status: 'Awaiting review',
      fields: [],
    },
    {
      id: 'prod-05',
      sku: 'REY-7991-M10X30',
      title: 'Countersunk head screw M10 × 30',
      templateName: 'REYHER · webshop product template',
      totalRequiredFields: 9,
      status: 'Awaiting review',
      fields: [],
    },
  ],
  sources: [
    {
      id: 'src-1',
      filename: 'REYHER_Catalogue_2020_04_EN_Web_ks.pdf',
      supplier: 'REYHER',
      edition: '2020 / 04 EN edition',
      dateLabel: '12 Nov 2026',
      size: '48.2 MB',
      status: 'active',
      linkedEvidenceCount: 18,
    },
    {
      id: 'src-2',
      filename: 'Marintech_Fasteners_2026_EN.pdf',
      supplier: 'Marintech',
      edition: '2026 edition',
      dateLabel: '08 Nov 2026',
      size: '31.5 MB',
      status: 'active',
      linkedEvidenceCount: 7,
    },
    {
      id: 'src-3',
      filename: 'SP_Industrial_Bolts_2025.pdf',
      supplier: 'S+P',
      edition: '2025 edition',
      dateLabel: '03 Nov 2026',
      size: '19.4 MB',
      status: 'active',
      linkedEvidenceCount: 5,
    },
    {
      id: 'src-4',
      filename: 'DIN_ISO_Technical_Reference_2024.pdf',
      supplier: 'Standards Ledger',
      edition: '2024 edition',
      dateLabel: '28 Oct 2026',
      size: '14.1 MB',
      status: 'active',
      linkedEvidenceCount: 9,
    },
    {
      id: 'src-5',
      filename: 'REYHER_Stainless_Supplement_2023.pdf',
      supplier: 'REYHER',
      edition: '2023 supplement',
      dateLabel: '21 Oct 2026',
      size: '12.0 MB',
      status: 'active',
      linkedEvidenceCount: 4,
    },
    {
      id: 'src-arch-1',
      filename: 'Indexverzeichnis_MT_2024_25_WEB.pdf',
      supplier: 'Marintech',
      edition: '2024 / 25 edition',
      dateLabel: '14 Oct 2026',
      size: '22.4 MB',
      status: 'archived',
      linkedEvidenceCount: 6,
    },
    {
      id: 'src-arch-2',
      filename: 'REYHER_Catalogue_2018_10_EN.pdf',
      supplier: 'REYHER',
      edition: 'October 2018 edition',
      dateLabel: '29 Sep 2026',
      size: '18.6 MB',
      status: 'archived',
      linkedEvidenceCount: 11,
    },
    {
      id: 'src-arch-3',
      filename: 'S+P_Fasteners_2021.pdf',
      supplier: 'S+P',
      edition: '2021 edition',
      dateLabel: '02 Sep 2026',
      size: '10.8 MB',
      status: 'archived',
      linkedEvidenceCount: 3,
    },
  ],
  runs: [
    {
      id: 'run-005',
      runCode: 'CATALOG-005',
      timeLabel: 'Current preview',
      scope: '5 attached supplier catalogs',
      sourcesCount: 5,
      resultSummary: '5 PDFs staged · 5 catalog records ready',
      status: 'Completed',
    },
  ],
  preferences: {
    displayName: 'Mila van Dijk',
    email: 'mila.vandijk@qurated.example',
    role: 'Catalog editor',
    showEvidenceSnippets: true,
    flagLowConfidence: true,
    autoAdvanceApproved: false,
    requireDualCitation: false,
    readingMode: 'light',
  },
};

export async function fetchWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  return DUMMY_SNAPSHOT;
}

export async function syncBackendAction(endpoint: string, payload: unknown): Promise<boolean> {
  try {
    const normalizedEndpoint = endpoint.startsWith('/api')
      ? endpoint
      : `/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const res = await fetchWithTimeout(`${ROOT_API_URL}${normalizedEndpoint}`, {
      method: 'POST',
      headers: buildSourceHeaders(true),
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}