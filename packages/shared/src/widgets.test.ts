import { expect, it } from 'vitest';
import { buildWidgetData } from './widgets';
import type { Task, TimeSlot, TimeTable } from './index';

const now = new Date(2026, 11, 25, 1, 0); // a Friday
const task = (title: string, dueDate: string | null, status = 'todo') => ({ title, dueDate, status }) as Task;
const slot = (label: string, dayOfWeek: number, startTime: string, endTime: string, tableId = 'default') => ({ label, dayOfWeek, startTime, endTime, tableId }) as TimeSlot;
const base = { tasks: [], slots: [], tables: [{ id: 'default' }] as TimeTable[], usualTableId: null, skippedAutoTable: null };

it('gives open tasks with a date, soonest first', () => {
  const tasks = [task('b', '2026-12-26'), task('a', '2026-12-20'), task('done', '2026-12-25', 'done'), task('no date', null), task('far', '2027-03-01')];
  expect(buildWidgetData({ ...base, tasks }, now).tasks).toEqual([
    { title: 'a', due: '2026-12-20' },
    { title: 'b', due: '2026-12-26' },
  ]);
});

it("keeps yesterday's slot that runs past midnight, and drops what's over", () => {
  const slots = [slot('Sleep', 4, '23:00', '07:00'), slot('Early', 5, '00:10', '00:40'), slot('Study', 5, '09:00', '10:00')];
  const out = buildWidgetData({ ...base, slots }, now).slots;
  expect(out.slice(0, 3).map((s) => s.label)).toEqual(['Sleep', 'Study', 'Sleep']);
  expect(new Date(out[0].end)).toEqual(new Date(2026, 11, 25, 7, 0));
});

it('follows a routine that switches itself on', () => {
  const tables = [{ id: 'default' }, { id: 'holiday', autoFrom: '2026-12-26', autoTo: '2026-12-26' }] as TimeTable[];
  const slots = [slot('Work', 6, '09:00', '17:00'), slot('Rest', 6, '10:00', '12:00', 'holiday')];
  expect(buildWidgetData({ ...base, tables, slots }, now).slots.map((s) => s.label)).toEqual(['Rest']);
});
