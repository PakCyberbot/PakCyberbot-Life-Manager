// When an event happens: its real start and end, its repeats, and when to remind about it.
// Everything is computed from local calendar parts, never from UTC, so days don't shift by timezone.

import { parseLocalDate, toLocalDateKey, type CalendarEvent } from './index';

export type EventRepeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export const REPEAT_LABEL: Record<EventRepeat, string> = {
  none: 'Does not repeat',
  daily: 'Every day',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
};

/** Minutes before the start. */
export const REMINDER_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'At the time' },
  { minutes: 10, label: '10 min before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 1440, label: '1 day before' },
];
export const DEFAULT_REMINDERS = '0,1440';

/** An all-day event has no hour to count back from, so its reminders count from 9 in the morning. */
const ALL_DAY_REMINDER_HOUR = 9;
/** A timed event with no end is treated as lasting this long. */
const DEFAULT_LENGTH_MS = 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export interface EventOccurrence {
  event: CalendarEvent;
  start: Date;
  end: Date;
}

export function eventStart(e: Pick<CalendarEvent, 'startAt'>): Date {
  return parseLocalDate(e.startAt);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function endFor(e: CalendarEvent, start: Date): Date {
  const firstStart = eventStart(e);
  const firstEnd = e.endAt ? parseLocalDate(e.endAt) : null;
  const hasEnd = firstEnd && firstEnd.getTime() >= firstStart.getTime();
  if (e.allDay) {
    const extraDays = hasEnd ? Math.round((endOfDay(firstEnd).getTime() - endOfDay(firstStart).getTime()) / DAY_MS) : 0;
    return endOfDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + extraDays));
  }
  return new Date(start.getTime() + (hasEnd ? firstEnd.getTime() - firstStart.getTime() : DEFAULT_LENGTH_MS));
}

/** The nth repeat's start. A day that a month doesn't have (the 31st, 29 Feb) falls on its last day. */
function nthStart(e: CalendarEvent, n: number): Date {
  const s = eventStart(e);
  const [y, m, d] = [s.getFullYear(), s.getMonth(), s.getDate()];
  const at = (yy: number, mm: number, dd: number) => new Date(yy, mm, dd, s.getHours(), s.getMinutes(), s.getSeconds());
  switch (e.repeat) {
    case 'daily':
      return at(y, m, d + n);
    case 'weekly':
      return at(y, m, d + n * 7);
    case 'monthly':
      return at(y, m + n, Math.min(d, new Date(y, m + n + 1, 0).getDate()));
    case 'yearly':
      return at(y + n, m, Math.min(d, new Date(y + n, m + 1, 0).getDate()));
    default:
      return s;
  }
}

const APPROX_PERIOD_DAYS: Record<EventRepeat, number> = { none: 0, daily: 1, weekly: 7, monthly: 31, yearly: 366 };

export function skippedDates(e: Pick<CalendarEvent, 'skipDates'>): string[] {
  return e.skipDates ? e.skipDates.split(',') : [];
}

function* occurrencesFrom(e: CalendarEvent, from: Date): Generator<EventOccurrence> {
  const first = eventStart(e);
  if (Number.isNaN(first.getTime())) return;
  const period = APPROX_PERIOD_DAYS[e.repeat ?? 'none'] ?? 0;
  if (period === 0) {
    const end = endFor(e, first);
    if (end >= from) yield { event: e, start: first, end };
    return;
  }
  const skipped = new Set(skippedDates(e));
  const length = endFor(e, first).getTime() - first.getTime();
  // Jump close to `from` rather than walking years of repeats; dividing by the longest period undershoots.
  let n = Math.max(0, Math.floor((from.getTime() - length - first.getTime()) / DAY_MS / period) - 1);
  for (; ; n++) {
    const start = nthStart(e, n);
    const key = toLocalDateKey(start);
    if (e.repeatUntil && key > e.repeatUntil) return;
    const end = endFor(e, start);
    if (end >= from && !skipped.has(key)) yield { event: e, start, end };
  }
}

/** Every time these events happen between two moments, soonest first. */
export function occurrencesBetween(events: CalendarEvent[], from: Date, to: Date): EventOccurrence[] {
  const out: EventOccurrence[] = [];
  for (const e of events) {
    for (const o of occurrencesFrom(e, from)) {
      if (o.start > to) break;
      out.push(o);
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** The one happening now or next, or null once the event is over for good. */
export function nextOccurrence(e: CalendarEvent, now: Date): EventOccurrence | null {
  for (const o of occurrencesFrom(e, now)) return o;
  return null;
}

/** "Archived" is computed every time, never stored, so it can't drift. An all-day event is over when
 * its day ends; a timed one when it finishes; a repeating one after its last repeat. */
export function isPastEvent(e: CalendarEvent, now: Date): boolean {
  return nextOccurrence(e, now) === null;
}

/** What's still to come, soonest first: one entry per event, at its next occurrence. */
export function upcomingOccurrences(events: CalendarEvent[], now: Date): EventOccurrence[] {
  return events
    .map((e) => nextOccurrence(e, now))
    .filter((o): o is EventOccurrence => o !== null)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Local day keys an occurrence covers, so a three-day trip shows on all three days. */
export function daysCovered(o: EventOccurrence): string[] {
  const keys: string[] = [];
  const last = toLocalDateKey(o.end > o.start ? new Date(o.end.getTime() - 1) : o.end);
  for (let i = 0; i < 366; i++) {
    const key = toLocalDateKey(new Date(o.start.getFullYear(), o.start.getMonth(), o.start.getDate() + i));
    keys.push(key);
    if (key >= last) break;
  }
  return keys;
}

export interface EventReminder {
  /** Stable for the same event, occurrence and lead time, so it's never delivered twice. */
  key: string;
  event: CalendarEvent;
  start: Date;
  at: Date;
  minutesBefore: number;
}

/** null means never chosen (the default); an empty string means no reminders. */
export function reminderMinutes(e: Pick<CalendarEvent, 'reminders'>): number[] {
  return (e.reminders ?? DEFAULT_REMINDERS)
    .split(',')
    .filter((s) => s.trim() !== '')
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0);
}

/** Reminders due after `from` and up to `to`, soonest first. */
export function remindersBetween(events: CalendarEvent[], from: Date, to: Date): EventReminder[] {
  const out: EventReminder[] = [];
  for (const event of events) {
    const minutes = reminderMinutes(event);
    if (minutes.length === 0) continue;
    const lead = Math.max(...minutes) * 60_000;
    for (const { start } of occurrencesBetween([event], new Date(from.getTime() - DAY_MS), new Date(to.getTime() + lead))) {
      const base = event.allDay
        ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), ALL_DAY_REMINDER_HOUR)
        : start;
      for (const minutesBefore of minutes) {
        const at = new Date(base.getTime() - minutesBefore * 60_000);
        if (at > from && at <= to) {
          out.push({ key: `${event.id}:${toLocalDateKey(start)}:${minutesBefore}`, event, start, at, minutesBefore });
        }
      }
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** "3:00 PM", "3:00 PM – 4:30 PM", "All day" or a date range. */
export function occurrenceTimeLabel(o: EventOccurrence): string {
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const sameDay = toLocalDateKey(o.start) === toLocalDateKey(o.end);
  if (o.event.allDay) return sameDay ? 'All day' : `Until ${day(o.end)}`;
  if (!o.event.endAt) return time(o.start);
  return sameDay ? `${time(o.start)} – ${time(o.end)}` : `${time(o.start)} – ${day(o.end)}, ${time(o.end)}`;
}

export type DueTone = 'late' | 'soon' | 'normal';

/** A due date in plain words, and how urgent it is: "6 days late", "Today", "In 5 days". */
export function dueInfo(date: string, now: Date): { label: string; tone: DueTone; days: number } {
  const due = parseLocalDate(date);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime() - today.getTime()) / DAY_MS);
  if (days < 0) return { label: days === -1 ? '1 day late' : `${-days} days late`, tone: 'late', days };
  if (days === 0) return { label: 'Due today', tone: 'soon', days };
  if (days === 1) return { label: 'Due tomorrow', tone: 'soon', days };
  if (days <= 14) return { label: `Due in ${days} days`, tone: days <= 3 ? 'soon' : 'normal', days };
  return { label: `Due ${due.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`, tone: 'normal', days };
}
