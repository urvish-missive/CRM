import { clsx, type ClassValue } from 'clsx';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import type { SerializedError } from '@reduxjs/toolkit';

export const cn = (...inputs: ClassValue[]) => clsx(inputs);

interface ApiErrorBody {
  error?: { message?: string; details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } };
}

/** Human-readable message from an RTK Query error. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (!error) return fallback;
  const e = error as FetchBaseQueryError | SerializedError;
  if ('status' in e) {
    if (e.status === 'FETCH_ERROR') return 'Cannot reach the server. Is the API running?';
    const body = e.data as ApiErrorBody | undefined;
    const details = body?.error?.details;
    const firstField = details?.fieldErrors && Object.entries(details.fieldErrors)[0];
    if (firstField) return `${firstField[0]}: ${firstField[1]?.[0]}`;
    if (details?.formErrors?.[0]) return details.formErrors[0];
    return body?.error?.message ?? fallback;
  }
  return e.message ?? fallback;
}

export const formatDate = (iso: string | null | undefined, withTime = true) =>
  iso
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        ...(withTime ? { timeStyle: 'short' } : {}),
      }).format(new Date(iso))
    : '—';

export const formatNumber = (n: number) => new Intl.NumberFormat().format(n);

export const formatPercent = (ratio: number) =>
  `${(ratio * 100).toFixed(ratio > 0 && ratio < 0.1 ? 1 : 0)}%`;

export const contactName = (c: { firstName: string | null; lastName: string | null }) =>
  [c.firstName, c.lastName].filter(Boolean).join(' ');

export function formatDelay(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** Value for <input type="datetime-local"> in the user's timezone. */
export function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
