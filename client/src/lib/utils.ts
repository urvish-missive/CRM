import { clsx, type ClassValue } from 'clsx';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import type { SerializedError } from '@reduxjs/toolkit';
import type { ActivityType, LifecycleStage, Role } from '@/types';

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

/** "Today 3:00 PM", "Tomorrow", "Mon 12 Jan" — for due dates. */
export function formatDue(iso: string) {
  const d = new Date(iso);
  const today = startOfToday();
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(d);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Tomorrow ${time}`;
  if (diff === -1) return `Yesterday ${time}`;
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

/** "3 days ago", "in 2 hours". */
export function timeAgo(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour');
  if (abs < 30 * 86_400_000) return rtf.format(Math.round(diff / 86_400_000), 'day');
  return formatDate(iso, false);
}

export const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export const formatNumber = (n: number) => new Intl.NumberFormat().format(n);

export const formatPercent = (ratio: number | null | undefined) =>
  ratio === null || ratio === undefined ? '—' : `${(ratio * 100).toFixed(ratio > 0 && ratio < 0.1 ? 1 : 0)}%`;

export function formatMoney(value: number, currency = 'USD', compact = false) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: compact || Number.isInteger(value) ? 0 : 2,
      ...(compact && value >= 10000 ? { notation: 'compact' } : {}),
    }).format(value);
  } catch {
    return `${currency} ${formatNumber(value)}`;
  }
}

export const personName = (c: { firstName: string; lastName: string | null }) =>
  [c.firstName, c.lastName].filter(Boolean).join(' ');

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** Value for <input type="datetime-local"> in the user's timezone. */
export function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Value for <input type="date">. */
export const toDateInputValue = (iso: string | null | undefined) => (iso ? toLocalInputValue(new Date(iso)).slice(0, 10) : '');

/** Country code for mobile numbers saved without one (91 = India). */
const DEFAULT_COUNTRY_CODE = '91';
const LOCAL_MOBILE = /^[6-9]\d{9}$/;

/**
 * The number as WhatsApp wants it: country code first, digits only. A mobile number without a country code is taken as
 * DEFAULT_COUNTRY_CODE; null for any other number whose country is unknown or that is too short.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  // Only the first of several numbers, without an extension or the "(0)" in +44 (0)20...
  const first = (phone ?? '').replace(/\(0\)/g, '').split(/[,;/|]|ext|x/i)[0]!;
  let digits = first.replace(/\D/g, '');
  if (/^\D*00/.test(first)) digits = digits.slice(2);
  else if (!first.includes('+')) {
    const local = digits.replace(/^0/, '');
    if (LOCAL_MOBILE.test(local)) digits = DEFAULT_COUNTRY_CODE + local;
    else if (digits.startsWith('0') || digits.length < 11) return null;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** Opens the chat straight away: the app on a phone, WhatsApp Web on a computer. */
export const whatsappUrl = (number: string) =>
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? `https://wa.me/${number}` : `https://web.whatsapp.com/send?phone=${number}`;

export const roleLabels: Record<Role, string> = { ADMIN: 'Admin', MANAGER: 'Manager', REP: 'Sales rep' };

/** Contact stages (lead status), in the order they are listed everywhere. */
export const lifecycleLabels: Record<LifecycleStage, string> = {
  NEW_LEAD: 'New Lead',
  NOT_CONTACTED: 'Not Contacted',
  CONTACTED: 'Contacted',
  FOLLOW_UP_PENDING: 'Follow-up Pending',
  RESPONDED: 'Responded',
  INTERESTED: 'Interested',
  MEETING_SCHEDULED: 'Meeting Scheduled',
  PROPOSAL_SENT: 'Proposal Sent',
  NEGOTIATION: 'Negotiation',
  CONVERTED_WON: 'Converted – Won',
  NOT_INTERESTED: 'Not Interested',
  NO_RESPONSE: 'No Response',
  ON_HOLD: 'On Hold',
  LOST_NOT_CONVERTED: 'Lost – Not Converted',
  DISQUALIFIED: 'Disqualified',
};

/** The 15 stages, grouped by where the lead is in the sale. */
export const stageGroups: { title: string; stages: LifecycleStage[] }[] = [
  { title: 'New', stages: ['NEW_LEAD', 'NOT_CONTACTED'] },
  { title: 'In outreach', stages: ['CONTACTED', 'FOLLOW_UP_PENDING', 'RESPONDED', 'NO_RESPONSE'] },
  { title: 'In discussion', stages: ['INTERESTED', 'MEETING_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION', 'ON_HOLD'] },
  { title: 'Closed', stages: ['CONVERTED_WON', 'NOT_INTERESTED', 'LOST_NOT_CONVERTED', 'DISQUALIFIED'] },
];

/** What each stage means, shown as a tooltip. */
export const lifecycleHelp: Record<LifecycleStage, string> = {
  NEW_LEAD: 'Newly identified prospect.',
  NOT_CONTACTED: 'No outreach has been sent.',
  CONTACTED: 'Initial email or LinkedIn outreach sent.',
  FOLLOW_UP_PENDING: 'Waiting for the next follow-up.',
  RESPONDED: 'Prospect has replied.',
  INTERESTED: 'Prospect has shown interest.',
  MEETING_SCHEDULED: 'Meeting or discovery call booked.',
  PROPOSAL_SENT: 'Proposal or quotation shared.',
  NEGOTIATION: 'Discussing pricing or scope.',
  CONVERTED_WON: 'Successfully acquired as a client.',
  NOT_INTERESTED: 'Prospect declined.',
  NO_RESPONSE: 'No response after follow-ups.',
  ON_HOLD: 'Opportunity temporarily paused.',
  LOST_NOT_CONVERTED: 'Opportunity closed without a sale.',
  DISQUALIFIED: 'Not a suitable prospect.',
};

export const activityLabels: Record<ActivityType, string> = {
  NOTE: 'Note',
  CALL: 'Call',
  MEETING: 'Meeting',
  EMAIL: 'Email',
  TASK: 'Task',
  LINKEDIN: 'LinkedIn',
};
