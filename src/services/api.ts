import {
  ProductRecord,
  SourceDocument,
  EnrichmentRun,
  TemplateFieldSpec,
  UserPreferences,
} from '../types/catalog';

const RAW_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const ROOT_API_URL = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const API_BASE_URL = `${ROOT_API_URL}/api`;

export const DEFAULT_API_KEY = import.meta.env.VITE_API_KEY || '';
export const DEFAULT_MERCHANT_ID = import.meta.env.VITE_MERCHANT_ID || '';

// Cloud Run scales to zero when idle and can take ~2-3s to wake up on the first request.
export const REQUEST_TIMEOUT_MS = 15_000;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  schedule_cron?: string;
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
}

export interface FriendlyFetchError {
  title: string;
  hint: string;
  raw?: string;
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
  templateFields: TemplateFieldSpec[];
  preferences: UserPreferences;
}

export function buildSourceHeaders(
  merchantId = DEFAULT_MERCHANT_ID,
  apiKey = DEFAULT_API_KEY,
  includeJsonContentType = true
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }
  if (merchantId) {
    headers['x-merchant-id'] = merchantId;
  }
  return headers;
}

function assertSourceRequestConfig(merchantId: string, apiKey: string): void {
  if (!apiKey.trim()) {
    throw new SourceApiError(
      'Missing API key (VITE_API_KEY). Configure VITE_API_KEY in .env.',
      401,
      {},
      'Missing API key (VITE_API_KEY).',
      'MISSING_API_KEY'
    );
  }
  if (!merchantId.trim() || !UUID_REGEX.test(merchantId.trim())) {
    throw new SourceApiError(
      'Invalid or missing tenant UUID (x-merchant-id / VITE_MERCHANT_ID).',
      400,
      {},
      'Invalid or missing tenant UUID.',
      'INVALID_MERCHANT_ID'
    );
  }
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

  if (msg.includes('530') || msg.includes('login incorrect') || msg.includes('authentication')) {
    return {
      title: 'Wrong username or password',
      hint: 'Check your FTP login credentials in source settings and try again.',
      raw: rawMessage,
    };
  }
  if (msg.includes('550') || msg.includes('no such file') || msg.includes('failed to open')) {
    return {
      title: 'File not found on FTP server',
      hint: 'Verify the remote file path (paths are case-sensitive, e.g. /exports/catalog.csv).',
      raw: rawMessage,
    };
  }
  if (msg.includes('enotfound') || msg.includes('eai_again')) {
    return {
      title: 'Server not found',
      hint: 'Check the URL or FTP hostname for spelling mistakes.',
      raw: rawMessage,
    };
  }
  if (msg.includes('econnrefused') || msg.includes('econnreset')) {
    return {
      title: 'Connection refused',
      hint: 'Verify the host and port, and ensure the supplier server accepts incoming connections.',
      raw: rawMessage,
    };
  }
  if (msg.includes('abort') || msg.includes('timeout') || msg.includes('etimedout')) {
    return {
      title: 'Connection timed out',
      hint: 'The supplier server took longer than 15 seconds to respond. Retry in a few moments.',
      raw: rawMessage,
    };
  }
  if (msg.includes('http error: 401') || msg.includes('http error: 403')) {
    return {
      title: 'Access denied by supplier URL',
      hint: 'Confirm the URL includes any required query token and is publicly reachable.',
      raw: rawMessage,
    };
  }
  if (msg.includes('http error: 404')) {
    return {
      title: 'File not found at URL (404)',
      hint: 'Check that the supplier URL points directly to an existing file.',
      raw: rawMessage,
    };
  }
  if (/http error: 5\d\d/.test(msg)) {
    return {
      title: 'Supplier server unavailable',
      hint: 'The supplier server returned an internal error. Wait a few minutes and retry.',
      raw: rawMessage,
    };
  }
  if (msg.includes('html page instead of a csv')) {
    return {
      title: 'Link points to a web page instead of a CSV',
      hint: 'Use a direct raw CSV download link rather than a web portal or login page URL.',
      raw: rawMessage,
    };
  }
  if (msg.includes('blocked for security')) {
    return {
      title: 'Address blocked for security',
      hint: 'Only public HTTP, HTTPS, or FTP addresses are allowed (localhost and private IPs are blocked).',
      raw: rawMessage,
    };
  }
  if (msg.includes('unable to determine transport protocol')) {
    return {
      title: 'Incomplete connection configuration',
      hint: 'Choose HTTP or FTP and supply a valid URL or FTP host.',
      raw: rawMessage,
    };
  }
  if (msg.includes('server restart')) {
    return {
      title: 'Sync was interrupted',
      hint: 'The backend restarted mid-download. Click Retry Sync to download again.',
      raw: rawMessage,
    };
  }

  return {
    title: 'Download failed',
    hint: rawMessage,
    raw: rawMessage,
  };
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
        : 'Unauthorized: Check your VITE_API_KEY configuration.';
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
  merchantId = DEFAULT_MERCHANT_ID,
  options?: { status?: SourceLifecycleStatus; apiKey?: string; signal?: AbortSignal }
): Promise<IngestionSource[]> {
  const effectiveKey = options?.apiKey ?? DEFAULT_API_KEY;
  assertSourceRequestConfig(merchantId, effectiveKey);

  const params = new URLSearchParams();
  if (options?.status) {
    params.set('status', options.status);
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(`${API_BASE_URL}/sources${query}`, {
    method: 'GET',
    headers: buildSourceHeaders(merchantId, effectiveKey, false),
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
  input: CreateIngestionSourceInput,
  merchantId = DEFAULT_MERCHANT_ID,
  apiKey = DEFAULT_API_KEY
): Promise<IngestionSource> {
  assertSourceRequestConfig(merchantId, apiKey);

  const res = await fetchWithTimeout(`${API_BASE_URL}/sources`, {
    method: 'POST',
    headers: buildSourceHeaders(merchantId, apiKey, true),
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
  input: UpdateIngestionSourceInput,
  merchantId = DEFAULT_MERCHANT_ID,
  apiKey = DEFAULT_API_KEY
): Promise<IngestionSource> {
  assertSourceRequestConfig(merchantId, apiKey);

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
    headers: buildSourceHeaders(merchantId, apiKey, true),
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
  merchantId = DEFAULT_MERCHANT_ID,
  apiKey = DEFAULT_API_KEY,
  signal?: AbortSignal
): Promise<IngestionRun[]> {
  assertSourceRequestConfig(merchantId, apiKey);

  const res = await fetchWithTimeout(`${API_BASE_URL}/sources/${sourceId}/runs`, {
    method: 'GET',
    headers: buildSourceHeaders(merchantId, apiKey, false),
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
  merchantId = DEFAULT_MERCHANT_ID,
  onUpdate?: (run: IngestionRun) => void,
  signal?: AbortSignal,
  apiKey = DEFAULT_API_KEY
): Promise<IngestionRun | null> {
  assertSourceRequestConfig(merchantId, apiKey);

  const headers = buildSourceHeaders(merchantId, apiKey, true);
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
    const runs = await getSourceRuns(sourceId, merchantId, apiKey, signal);
    runId = runs.find((r) => r.status === 'PROCESSING')?.id;
    if (!runId) return null;
  } else {
    throw await parseErrorResponse(syncRes);
  }

  while (!signal?.aborted) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (signal?.aborted) break;

    const runRes = await fetchWithTimeout(`${API_BASE_URL}/sources/runs/${runId}`, {
      method: 'GET',
      headers: buildSourceHeaders(merchantId, apiKey, false),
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
  templateFields: [
    { key: 'product_title', label: 'Product title', type: 'Text', required: true },
    { key: 'category_path', label: 'Category', type: 'Taxonomy', required: true },
    { key: 'material_grade', label: 'Material / grade', type: 'Specification', required: true },
    { key: 'norm_standard', label: 'Standard', type: 'Specification', required: true },
    { key: 'thread_diameter', label: 'Nominal diameter', type: 'Numeric', required: true },
    { key: 'nominal_length', label: 'Nominal length', type: 'Numeric', required: true },
    { key: 'thread_pitch', label: 'Thread pitch', type: 'Numeric', required: true },
    { key: 'head_height', label: 'Head height (k)', type: 'Numeric', required: true },
    { key: 'drive_type', label: 'Drive / wrench size', type: 'Specification', required: true },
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
  if (!RAW_API_URL) return false;
  try {
    const normalizedEndpoint = endpoint.startsWith('/api')
      ? endpoint
      : `/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const res = await fetchWithTimeout(`${ROOT_API_URL}${normalizedEndpoint}`, {
      method: 'POST',
      headers: buildSourceHeaders(DEFAULT_MERCHANT_ID, DEFAULT_API_KEY, true),
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}