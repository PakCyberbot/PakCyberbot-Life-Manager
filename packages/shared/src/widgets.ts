// What the phone's home-screen widgets are given: enough for a week, since they work out from the
// clock what to show and may not hear from the app for days.

import { parseLocalDate, toLocalDateKey, type Task, type TimeSlot, type TimeTable } from './index';
import { addDaysKey } from './planner';
import { tableOn } from './timegrid';

export interface WidgetData {
  /** With a due date, soonest first. */
  tasks: { title: string; due: string }[];
  /** In order; times in milliseconds. */
  slots: { label: string; start: number; end: number }[];
}

const DAYS = 8;
const MAX_TASKS = 60;

export function buildWidgetData(
  data: { tasks: Task[]; slots: TimeSlot[]; tables: TimeTable[]; usualTableId: string | null; skippedAutoTable: string | null },
  now: Date
): WidgetData {
  const today = toLocalDateKey(now);
  const last = addDaysKey(today, DAYS);
  const tasks = data.tasks
    .filter((t) => t.status !== 'done' && t.dueDate)
    .map((t) => ({ title: t.title, due: toLocalDateKey(parseLocalDate(t.dueDate!)) }))
    .filter((t) => t.due <= last)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, MAX_TASKS);

  const slots: WidgetData['slots'] = [];
  // From yesterday, whose last slot can run past midnight.
  for (let i = -1; i < DAYS; i++) {
    const key = addDaysKey(today, i);
    const day = parseLocalDate(key);
    const table = tableOn(data.tables, data.usualTableId, data.skippedAutoTable, key);
    const at = (time: string, plusDays: number) => {
      const [h, m] = time.split(':').map(Number);
      return new Date(day.getFullYear(), day.getMonth(), day.getDate() + plusDays, h, m).getTime();
    };
    for (const s of data.slots) {
      if (s.tableId !== table || s.dayOfWeek !== day.getDay()) continue;
      const end = at(s.endTime, s.endTime <= s.startTime ? 1 : 0);
      if (end > now.getTime()) slots.push({ label: s.label, start: at(s.startTime, 0), end });
    }
  }
  return { tasks, slots: slots.sort((a, b) => a.start - b.start) };
}
