import type { ApiResult } from '@shared/types/api';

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

export function formatLocalDateInput(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateDDMMYYYY(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoOrDate.trim());
  if (!match) return isoOrDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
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
