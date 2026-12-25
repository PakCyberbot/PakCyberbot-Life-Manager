// The maths behind the week and day grids, for dated events and for weekly time slots.

import { DEFAULT_TIME_TABLE_ID, toLocalDateKey, type CalendarEvent, type TimeSlot, type TimeTable } from './index';
import { eventStart, skippedDates, type EventOccurrence } from './calendar';
import { addDaysKey, daysBetweenKeys } from './planner';

export const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;

export const toMinutesOfDay = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
export const fromMinutesOfDay = (min: number) => {
  const m = ((Math.round(min) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export interface Placed {
  /** Which of `columns` side-by-side places it takes. */
  column: number;
  columns: number;
}

/** Puts things that overlap in time side by side. */
export function placeSideBySide<T extends { id: string; start: number; end: number }>(items: T[]): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: { item: T; column: number }[] = [];
  let columnEnds: number[] = [];
  const close = () => {
    for (const g of group) out.set(g.item.id, { column: g.column, columns: columnEnds.length });
    group = [];
    columnEnds = [];
  };
  for (const item of sorted) {
    if (group.length > 0 && columnEnds.every((end) => end <= item.start)) close();
    const free = columnEnds.findIndex((end) => end <= item.start);
    const column = free === -1 ? columnEnds.length : free;
    columnEnds[column] = item.end;
    group.push({ item, column });
  }
  close();
  return out;
}

/** The change to save when one occurrence was dragged to a new start and end. A repeating event moves
 * as a whole, keeping its cancelled days and last day in step. */
export function moveEventPatch(e: CalendarEvent, from: EventOccurrence, start: Date, end: Date): Partial<CalendarEvent> {
  const shift = daysBetweenKeys(toLocalDateKey(from.start), toLocalDateKey(start));
  const first = eventStart(e);
  const newFirst = new Date(first.getFullYear(), first.getMonth(), first.getDate() + shift, start.getHours(), start.getMinutes());
  const length = end.getTime() - start.getTime();
  // Moving an event that never had an end shouldn't give it one; making it longer does.
  const stillOpenEnded = !e.endAt && length === from.end.getTime() - from.start.getTime();
  return {
    startAt: newFirst.toISOString(),
    endAt: stillOpenEnded ? null : new Date(newFirst.getTime() + length).toISOString(),
    repeatUntil: e.repeatUntil ? addDaysKey(e.repeatUntil, shift) : e.repeatUntil ?? null,
    skipDates: e.skipDates ? skippedDates(e).map((d) => addDaysKey(d, shift)).join(',') : e.skipDates ?? null,
  };
}

function slotSpan(s: Pick<TimeSlot, 'dayOfWeek' | 'startTime' | 'endTime'>) {
  const start = s.dayOfWeek * DAY_MINUTES + toMinutesOfDay(s.startTime);
  const length = (toMinutesOfDay(s.endTime) - toMinutesOfDay(s.startTime) + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES;
  return { start, length };
}

/** The slots that share time with this one, also past midnight and from Saturday into Sunday. */
export function slotsOverlapping<T extends Pick<TimeSlot, 'id' | 'tableId' | 'dayOfWeek' | 'startTime' | 'endTime'>>(
  slot: Pick<TimeSlot, 'tableId' | 'dayOfWeek' | 'startTime' | 'endTime'> & { id?: string },
  all: T[]
): T[] {
  const a = slotSpan(slot);
  return all.filter((other) => {
    if (other.id === slot.id || other.tableId !== slot.tableId) return false;
    const b = slotSpan(other);
    const bAfterA = (b.start - a.start + WEEK_MINUTES) % WEEK_MINUTES;
    const aAfterB = (a.start - b.start + WEEK_MINUTES) % WEEK_MINUTES;
    return bAfterA < a.length || aAfterB < b.length;
  });
}

/** Marks one table's date range as ignored, after the user picked another table during it. */
export const autoRangeKey = (t: Pick<TimeTable, 'id' | 'autoFrom'>) => `${t.id}:${t.autoFrom}`;

/** The table whose dates include this day, if any. Of two, the one that began last. */
export function autoTableOn(tables: TimeTable[], day: string): TimeTable | null {
  return (
    tables
      .filter((t) => t.autoFrom && t.autoTo && t.autoFrom <= day && day <= t.autoTo)
      .sort((a, b) => b.autoFrom!.localeCompare(a.autoFrom!))[0] ?? null
  );
}

/** Which table is in use on a day: one switched on by its dates, or else the usual one. */
export function tableOn(tables: TimeTable[], usualId: string | null, skipped: string | null, day: string): string {
  const auto = autoTableOn(tables, day);
  if (auto && autoRangeKey(auto) !== skipped) return auto.id;
  return usualId && tables.some((t) => t.id === usualId) ? usualId : DEFAULT_TIME_TABLE_ID;
}
