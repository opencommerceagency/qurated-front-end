import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Info,
  Loader2,
  Server,
  X,
} from 'lucide-react';
import {
  ApiAuthType,
  ApiHttpMethod,
  CreateIngestionSourceInput,
  HttpSourceConnectionConfig,
  IngestionSource,
  SourceApiError,
  UpdateIngestionSourceInput,
  createIngestionSource,
  updateIngestionSource,
} from '../services/api';

type SourceKind = 'ftp' | 'api';
type FtpProtocolChoice = 'SFTP';
type SchedulePreset = 'manual' | 'hourly' | 'every_6h' | 'daily' | 'custom';
type CsvDelimiter = 'auto' | ',' | ';' | '\t';
type CsvEncoding = 'utf-8' | 'latin1' | 'win1252';

interface SourceFormModalProps {
  isOpen: boolean;
  initialSource?: IngestionSource | null;
  onClose: () => void;
  onSaved: (source: IngestionSource, triggerSync: boolean) => Promise<void> | void;
}

interface FormValues {
  name: string;
  sourceKind: SourceKind;
  ftpProtocol: FtpProtocolChoice;
  host: string;
  port: string;
  ftpUser: string;
  ftpPassword: string;
  remotePath: string;
  url: string;
  httpMethod: ApiHttpMethod;
  authType: ApiAuthType;
  apiKeyHeader: string;
  apiKey: string;
  bearerToken: string;
  apiUser: string;
  apiPassword: string;
  schedulePreset: SchedulePreset;
  dailyHour: string;
  customCron: string;
  delimiter: CsvDelimiter;
  encoding: CsvEncoding;
  skipRows: string;
}

type FieldKey = keyof FormValues;

const DEFAULT_VALUES: FormValues = {
  name: '',
  sourceKind: 'ftp',
  ftpProtocol: 'SFTP',
  host: '',
  port: '22',
  ftpUser: '',
  ftpPassword: '',
  remotePath: '',
  url: '',
  httpMethod: 'GET',
  authType: 'none',
  apiKeyHeader: 'x-api-key',
  apiKey: '',
  bearerToken: '',
  apiUser: '',
  apiPassword: '',
  schedulePreset: 'manual',
  dailyHour: '4',
  customCron: '',
  delimiter: 'auto',
  encoding: 'utf-8',
  skipRows: '0',
};

const LOCAL_OR_PRIVATE_IPV4_RE =
  /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/;

const NON_CSV_URL_EXT_RE =
  /\.(pdf|xlsx|xls|xlsm|doc|docx|json|xml|zip|tar|gz|rar|7z|png|jpg|jpeg|svg|html|htm)$/i;

function inferAuthType(cfg: Record<string, unknown>): ApiAuthType {
  if (
    cfg.auth_type === 'none' ||
    cfg.auth_type === 'api_key' ||
    cfg.auth_type === 'bearer' ||
    cfg.auth_type === 'basic'
  ) {
    return cfg.auth_type;
  }
  if (typeof cfg.api_key === 'string' && cfg.api_key.length > 0) return 'api_key';
  if (typeof cfg.token === 'string' && cfg.token.length > 0) return 'bearer';
  if (
    (typeof cfg.user === 'string' && cfg.user.length > 0) ||
    (typeof cfg.password === 'string' && cfg.password.length > 0)
  ) {
    return 'basic';
  }
  return 'none';
}

function parseScheduleFromCron(cron?: string | null): {
  schedulePreset: SchedulePreset;
  dailyHour: string;
  customCron: string;
} {
  const c = (cron || '').trim();
  if (!c) {
    return { schedulePreset: 'manual', dailyHour: '4', customCron: '' };
  }
  if (c === '0 * * * *') {
    return { schedulePreset: 'hourly', dailyHour: '4', customCron: '' };
  }
  if (c === '0 */6 * * *') {
    return { schedulePreset: 'every_6h', dailyHour: '4', customCron: '' };
  }
  const dailyMatch = /^0\s+(\d{1,2})\s+\*\s+\*\s+\*$/.exec(c);
  if (dailyMatch) {
    const hourNum = Number(dailyMatch[1]);
    if (hourNum >= 0 && hourNum <= 23) {
      return { schedulePreset: 'daily', dailyHour: String(hourNum), customCron: '' };
    }
  }
  return { schedulePreset: 'custom', dailyHour: '4', customCron: c };
}

function buildCronFromSchedule(v: FormValues): string | null {
  switch (v.schedulePreset) {
    case 'hourly':
      return '0 * * * *';
    case 'every_6h':
      return '0 */6 * * *';
    case 'daily':
      return `0 ${Number(v.dailyHour)} * * *`;
    case 'custom':
      return v.customCron.trim() || null;
    default:
      return null;
  }
}

function parseDelimiter(raw: unknown): CsvDelimiter {
  if (raw === ',' || raw === ';' || raw === '\t' || raw === 'auto') return raw;
  return 'auto';
}

function parseEncoding(raw: unknown): CsvEncoding {
  if (raw === 'utf-8' || raw === 'latin1' || raw === 'win1252') return raw;
  return 'utf-8';
}

function buildInitialValues(source?: IngestionSource | null): FormValues {
  if (!source) return DEFAULT_VALUES;

  const cfg = (source.connection_config || {}) as Record<string, unknown>;
  const dialect = (source.dialect_config || {}) as Record<string, unknown>;
  const isFtp =
    source.protocol === 'FTP' ||
    source.protocol === 'SFTP' ||
    (typeof cfg.host === 'string' && cfg.host.length > 0 && !cfg.url);

  const ftpProtocol: FtpProtocolChoice = 'SFTP';
  const defaultPort = '22';
  const parsedSchedule = parseScheduleFromCron(source.schedule_cron);
  const rawSkipRows = cfg.skip_rows ?? dialect.skip_rows;

  return {
    name: source.name || '',
    sourceKind: isFtp ? 'ftp' : 'api',
    ftpProtocol,
    host: typeof cfg.host === 'string' ? cfg.host : '',
    port: typeof cfg.port === 'number' ? String(cfg.port) : defaultPort,
    ftpUser: isFtp && typeof cfg.user === 'string' ? cfg.user : '',
    ftpPassword: '',
    remotePath:
      typeof cfg.remotePath === 'string'
        ? cfg.remotePath
        : typeof cfg.remote_path === 'string'
          ? cfg.remote_path
          : '',
    url: typeof cfg.url === 'string' ? cfg.url : '',
    httpMethod: cfg.http_method === 'POST' ? 'POST' : 'GET',
    authType: isFtp ? 'none' : inferAuthType(cfg),
    apiKeyHeader:
      typeof cfg.api_key_header === 'string' && cfg.api_key_header.trim()
        ? cfg.api_key_header
        : 'x-api-key',
    apiKey: '',
    bearerToken: '',
    apiUser: !isFtp && typeof cfg.user === 'string' ? cfg.user : '',
    apiPassword: '',
    ...parsedSchedule,
    delimiter: parseDelimiter(cfg.delimiter ?? dialect.delimiter),
    encoding: parseEncoding(cfg.encoding ?? dialect.encoding),
    skipRows:
      typeof rawSkipRows === 'number' && Number.isInteger(rawSkipRows) && rawSkipRows >= 0
        ? String(rawSkipRows)
        : '0',
  };
}

function hasStoredSecretForSource(
  source: IngestionSource | null | undefined,
  kind: SourceKind,
  authType: ApiAuthType
): boolean {
  if (!source) return false;
  const cfg = (source.connection_config || {}) as Record<string, unknown>;
  if (kind === 'ftp') {
    return cfg.password === '********';
  }
  if (authType === 'api_key') return cfg.api_key === '********';
  if (authType === 'bearer') return cfg.token === '********';
  if (authType === 'basic') return cfg.password === '********';
  return false;
}

function hasConnectionChanged(v: FormValues, source: IngestionSource): boolean {
  const initial = buildInitialValues(source);
  if (v.sourceKind !== initial.sourceKind) return true;

  const csvChanged =
    v.delimiter !== initial.delimiter ||
    v.encoding !== initial.encoding ||
    v.skipRows.trim() !== initial.skipRows.trim();
  if (csvChanged) return true;

  if (v.sourceKind === 'ftp') {
    return (
      v.ftpProtocol !== initial.ftpProtocol ||
      v.host.trim() !== initial.host.trim() ||
      v.port.trim() !== initial.port.trim() ||
      v.ftpUser.trim() !== initial.ftpUser.trim() ||
      v.remotePath.trim() !== initial.remotePath.trim() ||
      v.ftpPassword.length > 0
    );
  }

  return (
    v.url.trim() !== initial.url.trim() ||
    v.httpMethod !== initial.httpMethod ||
    v.authType !== initial.authType ||
    (v.authType === 'api_key' &&
      (v.apiKeyHeader.trim() !== initial.apiKeyHeader.trim() ||
        v.apiKey.trim().length > 0)) ||
    (v.authType === 'bearer' && v.bearerToken.trim().length > 0) ||
    (v.authType === 'basic' &&
      (v.apiUser.trim() !== initial.apiUser.trim() || v.apiPassword.length > 0))
  );
}

function isPrivateOrLocalHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  return LOCAL_OR_PRIVATE_IPV4_RE.test(host);
}

function validateHostname(rawHost: string): string | undefined {
  const host = rawHost.trim();
  if (!host) return 'Hostname is required.';
  if (/\s/.test(host)) return 'Hostname cannot contain spaces.';
  if (/^[a-z]+:\/\//i.test(host) || host.includes('/') || host.includes('\\')) {
    return 'Enter only the hostname (e.g. ftp.supplier.com), without protocol or path.';
  }
  if (isPrivateOrLocalHost(host)) {
    return `Access to private or local host "${host}" is blocked for security.`;
  }
  if (!/^[a-z0-9.-]+$/i.test(host) || host.startsWith('.') || host.endsWith('.')) {
    return 'Enter a valid hostname or IP address.';
  }
  return undefined;
}

function validatePort(rawPort: string): string | undefined {
  const trimmed = rawPort.trim();
  if (!trimmed) return 'Port is required.';
  if (!/^\d+$/.test(trimmed)) return 'Port must be a number between 1 and 65535.';
  const num = Number(trimmed);
  if (num < 1 || num > 65535) return 'Port must be between 1 and 65535.';
  return undefined;
}

function validateRemotePath(rawPath: string): string | undefined {
  const path = rawPath.trim();
  if (!path) return 'File path or pattern is required.';
  if (path.includes('\0')) return 'File path contains invalid null characters.';
  if (path.includes('\\')) return 'Use forward slashes (/) for remote SFTP paths.';
  if (/(^|\/)\.\.(\/|$)/.test(path) || path.includes('..')) {
    return 'Directory traversal (..) is not allowed in file paths.';
  }
  if (/[<>:"|?]/.test(path) || /\s/.test(path)) {
    return 'File path contains illegal characters or spaces.';
  }
  if (path.endsWith('/')) {
    return 'Specify a .csv filename or wildcard pattern (e.g. /exports/catalog_*.csv).';
  }
  const segments = path.split('/').filter(Boolean);
  if (segments.length === 0) {
    return 'Specify a .csv filename or wildcard pattern.';
  }
  const folderSegments = segments.slice(0, -1);
  if (folderSegments.some((seg) => seg.includes('*'))) {
    return 'Wildcards (*) are only supported in the filename segment.';
  }
  const filename = segments[segments.length - 1];
  const hasCsvExt = filename.toLowerCase().endsWith('.csv');
  const endsWithWildcard = filename.endsWith('*');
  if (!hasCsvExt && !endsWithWildcard) {
    return 'Only CSV files (.csv) are supported (e.g. /exports/catalog_*.csv).';
  }
  return undefined;
}

function validateApiUrl(rawUrl: string): string | undefined {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'Endpoint URL is required.';
  if (/\s/.test(trimmed)) return 'Endpoint URL cannot contain spaces.';
  if (/^file:\/\//i.test(trimmed) || /^[a-z]:\\/i.test(trimmed) || trimmed.startsWith('/')) {
    return 'Local file paths and file:// schemes are prohibited.';
  }
  if (!/^https:\/\//i.test(trimmed)) {
    return 'URL must start with https:// (unencrypted http:// connections are not supported).';
  }
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname) return 'Enter a valid endpoint URL.';
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return `Access to private or local host "${parsed.hostname}" is blocked for security.`;
    }
    if (NON_CSV_URL_EXT_RE.test(parsed.pathname)) {
      return 'Only CSV feeds (.csv) are supported. Non-CSV file URLs cannot be processed.';
    }
    return undefined;
  } catch {
    return 'Enter a valid absolute URL (e.g. https://supplier.example.com/catalog.csv).';
  }
}

function validateField(
  field: FieldKey,
  v: FormValues,
  initialSource?: IngestionSource | null
): string | undefined {
  const isEditMode = Boolean(initialSource);
  const connectionDirty = initialSource ? hasConnectionChanged(v, initialSource) : true;

  switch (field) {
    case 'name': {
      const trimmed = v.name.trim();
      if (!trimmed) return 'Source name is required.';
      if (trimmed.length > 255) return 'Source name must be 255 characters or fewer.';
      return undefined;
    }
    case 'host':
      return v.sourceKind === 'ftp' ? validateHostname(v.host) : undefined;
    case 'port':
      return v.sourceKind === 'ftp' ? validatePort(v.port) : undefined;
    case 'ftpUser':
      return v.sourceKind === 'ftp' && !v.ftpUser.trim()
        ? 'Username is required.'
        : undefined;
    case 'ftpPassword': {
      if (v.sourceKind !== 'ftp') return undefined;
      if (isEditMode && !connectionDirty) return undefined;
      if (!v.ftpPassword) {
        return hasStoredSecretForSource(initialSource, 'ftp', 'none')
          ? 'Re-enter your saved password when replacing the file or updating connection settings.'
          : 'Password is required.';
      }
      return undefined;
    }
    case 'remotePath':
      return v.sourceKind === 'ftp' ? validateRemotePath(v.remotePath) : undefined;
    case 'url':
      return v.sourceKind === 'api' ? validateApiUrl(v.url) : undefined;
    case 'apiKeyHeader':
      if (v.sourceKind !== 'api' || v.authType !== 'api_key') return undefined;
      if (!v.apiKeyHeader.trim()) return 'Header name is required.';
      if (/[\s:]/.test(v.apiKeyHeader.trim())) {
        return 'Header name cannot contain spaces or colons.';
      }
      return undefined;
    case 'apiKey': {
      if (v.sourceKind !== 'api' || v.authType !== 'api_key') return undefined;
      if (isEditMode && !connectionDirty) return undefined;
      if (!v.apiKey.trim()) {
        return hasStoredSecretForSource(initialSource, 'api', 'api_key')
          ? 'Re-enter your saved API key when updating the URL or connection settings.'
          : 'API key value is required.';
      }
      return undefined;
    }
    case 'bearerToken': {
      if (v.sourceKind !== 'api' || v.authType !== 'bearer') return undefined;
      if (isEditMode && !connectionDirty) return undefined;
      if (!v.bearerToken.trim()) {
        return hasStoredSecretForSource(initialSource, 'api', 'bearer')
          ? 'Re-enter your saved bearer token when updating the URL or connection settings.'
          : 'Bearer token is required.';
      }
      return undefined;
    }
    case 'apiUser':
      return v.sourceKind === 'api' && v.authType === 'basic' && !v.apiUser.trim()
        ? 'Username is required.'
        : undefined;
    case 'apiPassword': {
      if (v.sourceKind !== 'api' || v.authType !== 'basic') return undefined;
      if (isEditMode && !connectionDirty) return undefined;
      if (!v.apiPassword) {
        return hasStoredSecretForSource(initialSource, 'api', 'basic')
          ? 'Re-enter your saved password when updating the URL or connection settings.'
          : 'Password is required.';
      }
      return undefined;
    }
    case 'skipRows': {
      const trimmed = v.skipRows.trim();
      if (!trimmed) return 'Skip rows must be 0 or greater.';
      if (!/^\d+$/.test(trimmed)) return 'Skip rows must be a whole number (0 or greater).';
      if (Number(trimmed) > 1000) return 'Skip rows cannot exceed 1000.';
      return undefined;
    }
    default:
      return undefined;
  }
}

function getVisibleFields(v: FormValues): FieldKey[] {
  const fields: FieldKey[] = ['name', 'skipRows'];
  if (v.sourceKind === 'ftp') {
    fields.push('host', 'port', 'ftpUser', 'ftpPassword', 'remotePath');
    return fields;
  }
  fields.push('url');
  if (v.authType === 'api_key') fields.push('apiKeyHeader', 'apiKey');
  if (v.authType === 'bearer') fields.push('bearerToken');
  if (v.authType === 'basic') fields.push('apiUser', 'apiPassword');
  return fields;
}

interface SecretInputProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  autoComplete?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}

const SecretInput: React.FC<SecretInputProps> = ({
  id,
  label,
  value,
  placeholder,
  error,
  disabled,
  autoComplete = 'off',
  onChange,
  onBlur,
}) => {
  const [revealed, setRevealed] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-ink-900 mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={revealed ? 'text' : 'password'}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={Boolean(error)}
          className={`w-full pr-10 pl-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
            error ? 'border-danger-200 focus:border-danger-700' : 'border-line focus:border-sage-600'
          }`}
        />
        <button
          type="button"
          onClick={() => setRevealed((prev) => !prev)}
          aria-label={revealed ? `Hide ${label}` : `Show ${label}`}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-900"
        >
          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
      {error && (
        <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};

export const SourceFormModal: React.FC<SourceFormModalProps> = ({
  isOpen,
  initialSource,
  onClose,
  onSaved,
}) => {
  const isEditMode = Boolean(initialSource);
  const [values, setValues] = useState<FormValues>(() => buildInitialValues(initialSource));
  const [portCustomized, setPortCustomized] = useState(() => Boolean(initialSource));
  const [fetchAfterSave, setFetchAfterSave] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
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

  const updateField = <K extends FieldKey>(field: K, value: FormValues[K]) => {
    const next = { ...values, [field]: value };
    setValues(next);
    if (errors[field]) {
      setErrors((prev) => ({
        ...prev,
        [field]: validateField(field, next, initialSource),
      }));
    }
    if (serverError) setServerError(null);
  };

  const handleBlur = (field: FieldKey) => {
    const err = validateField(field, values, initialSource);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleSourceKindChange = (kind: SourceKind) => {
    setValues((prev) => ({ ...prev, sourceKind: kind }));
    setErrors({});
    setServerError(null);
  };

  const handleFtpProtocolChange = (protocol: FtpProtocolChoice) => {
    setValues((prev) => ({
      ...prev,
      ftpProtocol: protocol,
      port: portCustomized ? prev.port : '22',
    }));
    if (!portCustomized) {
      setErrors((prev) => ({ ...prev, port: undefined }));
    }
    setServerError(null);
  };

  const handleAuthTypeChange = (authType: ApiAuthType) => {
    setValues((prev) => ({ ...prev, authType }));
    setErrors((prev) => ({
      ...prev,
      apiKeyHeader: undefined,
      apiKey: undefined,
      bearerToken: undefined,
      apiUser: undefined,
      apiPassword: undefined,
    }));
    setServerError(null);
  };

  const buildCreatePayload = (): CreateIngestionSourceInput => {
    const skipRows = Number(values.skipRows.trim() || '0');
    const dialectConfig = {
      delimiter: values.delimiter,
      encoding: values.encoding,
      skip_rows: skipRows,
    };
    const scheduleCron = buildCronFromSchedule(values);

    if (values.sourceKind === 'ftp') {
      return {
        name: values.name.trim(),
        type: 'csv',
        protocol: values.ftpProtocol,
        connection_config: {
          host: values.host.trim(),
          port: Number(values.port.trim()),
          user: values.ftpUser.trim(),
          password: values.ftpPassword,
          remotePath: values.remotePath.trim(),
          secure: true,
          ...dialectConfig,
        },
        dialect_config: dialectConfig,
        schedule_cron: scheduleCron,
      };
    }

    const connectionConfig: HttpSourceConnectionConfig = {
      url: values.url.trim(),
      http_method: values.httpMethod,
      auth_type: values.authType,
      ...dialectConfig,
    };

    if (values.authType === 'api_key') {
      connectionConfig.api_key_header = values.apiKeyHeader.trim();
      connectionConfig.api_key = values.apiKey.trim();
    } else if (values.authType === 'bearer') {
      connectionConfig.token = values.bearerToken.trim();
    } else if (values.authType === 'basic') {
      connectionConfig.user = values.apiUser.trim();
      connectionConfig.password = values.apiPassword;
    }

    return {
      name: values.name.trim(),
      type: 'csv',
      protocol: 'HTTPS',
      connection_config: connectionConfig,
      dialect_config: dialectConfig,
      schedule_cron: scheduleCron,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const visibleFields = getVisibleFields(values);
    const nextErrors: Partial<Record<FieldKey, string>> = {};
    for (const field of visibleFields) {
      const err = validateField(field, values, initialSource);
      if (err) nextErrors[field] = err;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      let saved: IngestionSource;
      if (initialSource) {
        const connectionDirty = hasConnectionChanged(values, initialSource);
        const updatePayload: UpdateIngestionSourceInput = {
          name: values.name.trim(),
          schedule_cron: buildCronFromSchedule(values),
        };
        if (connectionDirty) {
          const full = buildCreatePayload();
          updatePayload.protocol = full.protocol;
          updatePayload.connection_config = full.connection_config;
          updatePayload.dialect_config = full.dialect_config;
        }
        saved = await updateIngestionSource(initialSource.id, updatePayload);
      } else {
        saved = await createIngestionSource(buildCreatePayload());
      }

      await onSaved(saved, fetchAfterSave);
      onClose();
    } catch (err) {
      if (err instanceof SourceApiError) {
        const mappedErrors: Partial<Record<FieldKey, string>> = {};
        if (err.fieldErrors.name) {
          mappedErrors.name = err.fieldErrors.name;
        }
        if (err.fieldErrors.connection_config) {
          if (values.sourceKind === 'api') {
            mappedErrors.url = err.fieldErrors.connection_config;
          } else {
            mappedErrors.host = err.fieldErrors.connection_config;
          }
        }
        if (Object.keys(mappedErrors).length > 0) {
          setErrors((prev) => ({ ...prev, ...mappedErrors }));
        }
        setServerError(err.message);
      } else {
        setServerError(
          err instanceof Error ? err.message : 'Unable to save source. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestClose = () => {
    if (isSubmitting) return;
    onClose();
  };

  const ftpSecretPlaceholder =
    isEditMode && hasStoredSecretForSource(initialSource, 'ftp', 'none')
      ? 'Saved — leave blank if only renaming, or re-enter when changing file'
      : 'Enter SFTP password';

  const apiKeyPlaceholder =
    isEditMode && hasStoredSecretForSource(initialSource, 'api', 'api_key')
      ? 'Saved — leave blank if only renaming, or re-enter when changing URL'
      : 'Enter API key';

  const bearerPlaceholder =
    isEditMode && hasStoredSecretForSource(initialSource, 'api', 'bearer')
      ? 'Saved — leave blank if only renaming, or re-enter when changing URL'
      : 'Enter bearer token';

  const basicPassPlaceholder =
    isEditMode && hasStoredSecretForSource(initialSource, 'api', 'basic')
      ? 'Saved — leave blank if only renaming, or re-enter when changing URL'
      : 'Enter password';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-form-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleRequestClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-line bg-card shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
                {isEditMode ? 'Update Connection or File Version' : 'Supplier Ingestion Setup'}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-100 text-sage-800 font-mono text-[10px] font-medium">
                <FileSpreadsheet className="w-3 h-3" />
                CSV only (.csv)
              </span>
            </div>
            <h2
              id="source-form-modal-title"
              className="font-serif text-2xl text-ink-900 mt-1"
            >
              {isEditMode ? 'Edit source or switch CSV file' : 'Add CSV supplier source'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-ink-400 hover:text-ink-900 hover:bg-well disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-5" noValidate>
          <div className="rounded-xl border border-line bg-well px-3.5 py-2.5 text-[11px] text-ink-600 flex items-start gap-2">
            <FileSpreadsheet className="w-3.5 h-3.5 text-sage-700 shrink-0 mt-0.5" />
            <span>
              <strong className="text-ink-900">CSV files only:</strong> Point this source to a{' '}
              <code className="font-mono">.csv</code> file via SFTP or an HTTPS URL.{' '}
              {isEditMode
                ? 'To switch to a newer CSV version, update the file path or endpoint URL below.'
                : 'PDF, Excel (.xlsx), and direct local file drops are not supported here.'}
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

          {/* Source Name */}
          <div>
            <label
              htmlFor="source-name"
              className="block text-xs font-medium text-ink-900 mb-1.5"
            >
              Source name
            </label>
            <input
              id="source-name"
              type="text"
              value={values.name}
              placeholder="e.g. REYHER Daily CSV Feed"
              disabled={isSubmitting}
              onChange={(e) => updateField('name', e.target.value)}
              onBlur={() => handleBlur('name')}
              aria-invalid={Boolean(errors.name)}
              className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                errors.name
                  ? 'border-danger-200 focus:border-danger-700'
                  : 'border-line focus:border-sage-600'
              }`}
            />
            {errors.name && (
              <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>{errors.name}</span>
              </p>
            )}
          </div>

          {/* Protocol / Source Type Selector */}
          <div>
            <span className="block text-xs font-medium text-ink-900 mb-1.5">
              Connection type
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl border border-line bg-well">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSourceKindChange('ftp')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  values.sourceKind === 'ftp'
                    ? 'bg-card text-ink-900 border border-line shadow-xs'
                    : 'text-ink-600 hover:text-ink-900'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                SFTP
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSourceKindChange('api')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  values.sourceKind === 'api'
                    ? 'bg-card text-ink-900 border border-line shadow-xs'
                    : 'text-ink-600 hover:text-ink-900'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                HTTPS API
              </button>
            </div>
          </div>

          {values.sourceKind === 'ftp' ? (
            <div className="space-y-4">
              {/* Protocol (SFTP) + Port */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="ftp-protocol"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    Protocol
                  </label>
                  <select
                    id="ftp-protocol"
                    value={values.ftpProtocol}
                    disabled={isSubmitting}
                    onChange={(e) =>
                      handleFtpProtocolChange(e.target.value as FtpProtocolChoice)
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                  >
                    <option value="SFTP">SFTP</option>
                  </select>
                </div>

                <div className="sm:col-span-2 grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label
                      htmlFor="ftp-host"
                      className="block text-xs font-medium text-ink-900 mb-1.5"
                    >
                      Hostname
                    </label>
                    <input
                      id="ftp-host"
                      type="text"
                      value={values.host}
                      placeholder="sftp.supplier.example.com"
                      disabled={isSubmitting}
                      onChange={(e) => updateField('host', e.target.value)}
                      onBlur={() => handleBlur('host')}
                      aria-invalid={Boolean(errors.host)}
                      className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                        errors.host
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {errors.host && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{errors.host}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="ftp-port"
                      className="block text-xs font-medium text-ink-900 mb-1.5"
                    >
                      Port
                    </label>
                    <input
                      id="ftp-port"
                      type="text"
                      inputMode="numeric"
                      value={values.port}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setPortCustomized(true);
                        updateField('port', e.target.value);
                      }}
                      onBlur={() => handleBlur('port')}
                      aria-invalid={Boolean(errors.port)}
                      className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                        errors.port
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {errors.port && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{errors.port}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {values.ftpProtocol === 'SFTP' && (
                <div className="rounded-lg border border-line bg-well px-3 py-2 text-[11px] text-ink-600 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-ink-400 shrink-0 mt-0.5" />
                  <span>
                    Saved with protocol <code className="font-mono">SFTP</code>. Note: current
                    B1 sync workers run FTP/FTPS via <code className="font-mono">basic-ftp</code>{' '}
                    (port 21).
                  </span>
                </div>
              )}

              {/* Username & Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ftp-user"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    Username
                  </label>
                  <input
                    id="ftp-user"
                    type="text"
                    value={values.ftpUser}
                    placeholder="qurated_readonly"
                    disabled={isSubmitting}
                    autoComplete="username"
                    onChange={(e) => updateField('ftpUser', e.target.value)}
                    onBlur={() => handleBlur('ftpUser')}
                    aria-invalid={Boolean(errors.ftpUser)}
                    className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                      errors.ftpUser
                        ? 'border-danger-200 focus:border-danger-700'
                        : 'border-line focus:border-sage-600'
                    }`}
                  />
                  {errors.ftpUser && (
                    <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{errors.ftpUser}</span>
                    </p>
                  )}
                </div>

                <SecretInput
                  id="ftp-password"
                  label="Password"
                  value={values.ftpPassword}
                  placeholder={ftpSecretPlaceholder}
                  error={errors.ftpPassword}
                  disabled={isSubmitting}
                  autoComplete="new-password"
                  onChange={(val) => updateField('ftpPassword', val)}
                  onBlur={() => handleBlur('ftpPassword')}
                />
              </div>

              {/* CSV File Path / Pattern */}
              <div>
                <label
                  htmlFor="ftp-remote-path"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  CSV file path / pattern
                </label>
                <input
                  id="ftp-remote-path"
                  type="text"
                  value={values.remotePath}
                  placeholder="/exports/catalog_*.csv"
                  disabled={isSubmitting}
                  onChange={(e) => updateField('remotePath', e.target.value)}
                  onBlur={() => handleBlur('remotePath')}
                  aria-invalid={Boolean(errors.remotePath)}
                  className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                    errors.remotePath
                      ? 'border-danger-200 focus:border-danger-700'
                      : 'border-line focus:border-sage-600'
                  }`}
                />
                {errors.remotePath && (
                  <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{errors.remotePath}</span>
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-ink-600">
                  Tip: Use * to match updated filenames (e.g., catalog_*.csv picks the most
                  recently modified matching file).
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Endpoint URL & HTTP Method */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label
                    htmlFor="api-url"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    CSV Endpoint URL
                  </label>
                  <input
                    id="api-url"
                    type="url"
                    value={values.url}
                    placeholder="https://supplier.example.com/exports/catalog.csv"
                    disabled={isSubmitting}
                    onChange={(e) => updateField('url', e.target.value)}
                    onBlur={() => handleBlur('url')}
                    aria-invalid={Boolean(errors.url)}
                    className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                      errors.url
                        ? 'border-danger-200 focus:border-danger-700'
                        : 'border-line focus:border-sage-600'
                    }`}
                  />
                  {errors.url && (
                    <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{errors.url}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="api-method"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    HTTP Method
                  </label>
                  <select
                    id="api-method"
                    value={values.httpMethod}
                    disabled={isSubmitting}
                    onChange={(e) =>
                      updateField('httpMethod', e.target.value as ApiHttpMethod)
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                  </select>
                </div>
              </div>

              {/* Auth Type */}
              <div>
                <label
                  htmlFor="api-auth-type"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  Authentication type
                </label>
                <select
                  id="api-auth-type"
                  value={values.authType}
                  disabled={isSubmitting}
                  onChange={(e) => handleAuthTypeChange(e.target.value as ApiAuthType)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                >
                  <option value="none">None</option>
                  <option value="api_key">API Key</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="basic">Basic Auth</option>
                </select>
              </div>

              {values.authType === 'api_key' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="api-key-header"
                      className="block text-xs font-medium text-ink-900 mb-1.5"
                    >
                      Header name
                    </label>
                    <input
                      id="api-key-header"
                      type="text"
                      value={values.apiKeyHeader}
                      placeholder="x-api-key"
                      disabled={isSubmitting}
                      onChange={(e) => updateField('apiKeyHeader', e.target.value)}
                      onBlur={() => handleBlur('apiKeyHeader')}
                      aria-invalid={Boolean(errors.apiKeyHeader)}
                      className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                        errors.apiKeyHeader
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {errors.apiKeyHeader && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{errors.apiKeyHeader}</span>
                      </p>
                    )}
                  </div>

                  <SecretInput
                    id="api-key-value"
                    label="API key"
                    value={values.apiKey}
                    placeholder={apiKeyPlaceholder}
                    error={errors.apiKey}
                    disabled={isSubmitting}
                    onChange={(val) => updateField('apiKey', val)}
                    onBlur={() => handleBlur('apiKey')}
                  />
                </div>
              )}

              {values.authType === 'bearer' && (
                <SecretInput
                  id="api-bearer-token"
                  label="Bearer token"
                  value={values.bearerToken}
                  placeholder={bearerPlaceholder}
                  error={errors.bearerToken}
                  disabled={isSubmitting}
                  onChange={(val) => updateField('bearerToken', val)}
                  onBlur={() => handleBlur('bearerToken')}
                />
              )}

              {values.authType === 'basic' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="api-basic-user"
                      className="block text-xs font-medium text-ink-900 mb-1.5"
                    >
                      Username
                    </label>
                    <input
                      id="api-basic-user"
                      type="text"
                      value={values.apiUser}
                      placeholder="api_user"
                      disabled={isSubmitting}
                      autoComplete="username"
                      onChange={(e) => updateField('apiUser', e.target.value)}
                      onBlur={() => handleBlur('apiUser')}
                      aria-invalid={Boolean(errors.apiUser)}
                      className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 focus:outline-none ${
                        errors.apiUser
                          ? 'border-danger-200 focus:border-danger-700'
                          : 'border-line focus:border-sage-600'
                      }`}
                    />
                    {errors.apiUser && (
                      <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{errors.apiUser}</span>
                      </p>
                    )}
                  </div>

                  <SecretInput
                    id="api-basic-password"
                    label="Password"
                    value={values.apiPassword}
                    placeholder={basicPassPlaceholder}
                    error={errors.apiPassword}
                    disabled={isSubmitting}
                    autoComplete="new-password"
                    onChange={(val) => updateField('apiPassword', val)}
                    onBlur={() => handleBlur('apiPassword')}
                  />
                </div>
              )}

              {(values.authType !== 'none' || values.httpMethod === 'POST') && (
                <div className="rounded-lg border border-line bg-well px-3 py-2 text-[11px] text-ink-600 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-ink-400 shrink-0 mt-0.5" />
                  <span>
                    Credentials are securely stored and masked by B1. Note: the current B1 HTTP
                    downloader executes unauthenticated <code className="font-mono">GET</code>{' '}
                    requests during sync.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Fetch Schedule */}
          <div className="pt-4 border-t border-line space-y-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-400">
              Fetch schedule & CSV parsing
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="source-schedule"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  Fetch schedule
                </label>
                <select
                  id="source-schedule"
                  value={values.schedulePreset}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    updateField('schedulePreset', e.target.value as SchedulePreset)
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                >
                  <option value="manual">Manual only</option>
                  <option value="hourly">Every hour</option>
                  <option value="every_6h">Every 6 hours</option>
                  <option value="daily">Daily at specific time</option>
                  {values.schedulePreset === 'custom' && (
                    <option value="custom">Custom ({values.customCron})</option>
                  )}
                </select>
              </div>

              {values.schedulePreset === 'daily' && (
                <div>
                  <label
                    htmlFor="source-daily-hour"
                    className="block text-xs font-medium text-ink-900 mb-1.5"
                  >
                    Daily run time (UTC)
                  </label>
                  <select
                    id="source-daily-hour"
                    value={values.dailyHour}
                    disabled={isSubmitting}
                    onChange={(e) => updateField('dailyHour', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 font-mono focus:outline-none focus:border-sage-600"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={String(h)}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Basic CSV Parsing Options */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="csv-delimiter"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  CSV delimiter
                </label>
                <select
                  id="csv-delimiter"
                  value={values.delimiter}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    updateField('delimiter', e.target.value as CsvDelimiter)
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                >
                  <option value="auto">Auto-detect</option>
                  <option value=",">Comma (,)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value={'\t'}>Tab (\t)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="csv-encoding"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  Encoding
                </label>
                <select
                  id="csv-encoding"
                  value={values.encoding}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    updateField('encoding', e.target.value as CsvEncoding)
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-card text-ink-900 focus:outline-none focus:border-sage-600"
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="latin1">Latin-1 (ISO-8859-1)</option>
                  <option value="win1252">Windows-1252</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="csv-skip-rows"
                  className="block text-xs font-medium text-ink-900 mb-1.5"
                >
                  Skip rows
                </label>
                <input
                  id="csv-skip-rows"
                  type="text"
                  inputMode="numeric"
                  value={values.skipRows}
                  disabled={isSubmitting}
                  onChange={(e) => updateField('skipRows', e.target.value)}
                  onBlur={() => handleBlur('skipRows')}
                  aria-invalid={Boolean(errors.skipRows)}
                  className={`w-full px-3 py-2 text-xs rounded-lg border bg-card text-ink-900 font-mono focus:outline-none ${
                    errors.skipRows
                      ? 'border-danger-200 focus:border-danger-700'
                      : 'border-line focus:border-sage-600'
                  }`}
                />
                {errors.skipRows && (
                  <p className="mt-1 text-[11px] text-danger-700 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{errors.skipRows}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {isEditMode && (
            <label className="flex items-center gap-2.5 text-xs text-ink-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={fetchAfterSave}
                disabled={isSubmitting}
                onChange={(e) => setFetchAfterSave(e.target.checked)}
                className="rounded border-line text-sage-600 focus:ring-sage-600"
              />
              <span>Fetch updated CSV file immediately after saving</span>
            </label>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-line flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleRequestClose}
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
              {isSubmitting
                ? 'Saving...'
                : isEditMode
                  ? fetchAfterSave
                    ? 'Save & fetch CSV'
                    : 'Save changes'
                  : 'Save source'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
