/**
 * Campaign sending windows: emails only go out on the chosen weekdays, between two times of day,
 * in the campaign's time zone. A campaign can also be scheduled to start at a set date and time.
 */
export interface SendSchedule {
  /** ISO weekdays, comma separated: 1 = Monday ... 7 = Sunday. */
  sendDays: string;
  /** Minutes after midnight, local time. */
  sendFrom: number;
  sendTo: number;
  timezone: string;
  startAt?: Date | null;
}

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function localParts(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    weekday: WEEKDAYS[parts.weekday!] ?? 1,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
  };
}

/** The UTC instant of a wall-clock time in a time zone (handles daylight saving). */
function zonedTime(y: number, m: number, d: number, minutes: number, timeZone: string) {
  const wall = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), timeZone);
    const shown = Date.UTC(p.y, p.m - 1, p.d, Math.floor(p.minutes / 60), p.minutes % 60);
    guess += wall - shown;
  }
  return new Date(guess);
}

function days(s: SendSchedule) {
  const set = new Set(s.sendDays.split(',').map(Number).filter((n) => n >= 1 && n <= 7));
  return set.size ? set : new Set([1, 2, 3, 4, 5, 6, 7]);
}

/** `at` itself if it falls inside the sending window, otherwise the next moment the window opens. */
export function nextSendTime(at: Date, s: SendSchedule): Date {
  const tz = isValidTimeZone(s.timezone) ? s.timezone : 'UTC';
  const allowed = days(s);
  const from = Math.max(0, Math.min(s.sendFrom, 1439));
  const to = Math.max(from + 1, Math.min(s.sendTo, 1440));
  const now = localParts(at, tz);
  if (allowed.has(now.weekday) && now.minutes >= from && now.minutes < to) return at;
  for (let i = 0; i < 8; i++) {
    const day = localParts(new Date(at.getTime() + i * DAY), tz);
    if (!allowed.has(day.weekday)) continue;
    if (i === 0 && now.minutes >= to) continue;
    const open = zonedTime(day.y, day.m, day.d, from, tz);
    if (open.getTime() > at.getTime()) return open;
  }
  return at;
}

/** When a contact's first step is due: after the scheduled start (if later than now) plus the step's wait. */
export function firstRunAt(s: SendSchedule, delayDays: number, now = new Date()) {
  const base = s.startAt && s.startAt.getTime() > now.getTime() ? s.startAt : now;
  return new Date(base.getTime() + delayDays * DAY);
}
