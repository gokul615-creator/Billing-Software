import type { ApiResult } from '@shared/types/api';
export {
  apiClient,
  configureWebTokenStore,
  getWebApiBaseUrl,
  isBrowserWebRuntime,
  isDesktopBridgeAvailable,
  setWebApiBaseUrl,
  subscribeNetworkStatus,
} from './api-client';

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.details = details;
  }
}

export async function unwrapApi<T>(promise: Promise<ApiResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) {
    throw new ApiClientError(result.error.code, result.error.message, result.error.details);
  }
  return result.data;
}

const IST_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const IST_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

export function formatLocalDateInput(date = new Date()): string {
  const parts = IST_DATE_FMT.formatToParts(date);
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  return `${y}-${m}-${d}`;
}

export function formatDateDDMMYYYY(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  // Pure calendar dates (YYYY-MM-DD) or midnight UTC markers (YYYY-MM-DDT00:00:00.000Z) preserve exact calendar date
  const pureMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/.exec(trimmed);
  if (pureMatch) {
    return `${pureMatch[3]}/${pureMatch[2]}/${pureMatch[1]}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && trimmed.includes('T')) {
    return IST_DATE_FMT.format(parsed);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return trimmed;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatDateTimeIST(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const parsed = new Date(isoOrDate.trim());
  if (Number.isNaN(parsed.getTime())) {
    return formatDateDDMMYYYY(isoOrDate);
  }
  return `${IST_DATE_FMT.format(parsed)}, ${IST_TIME_FMT.format(parsed).toUpperCase()} IST`;
}

export function parseDDMMYYYYToISO(display: string): string | null {
  const trimmed = display.trim();
  if (!trimmed) return '';
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}
