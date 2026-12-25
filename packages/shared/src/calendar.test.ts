import { describe, expect, it } from 'vitest';
import {
  daysCovered,
  dueInfo,
  isPastEvent,
  nextOccurrence,
  occurrencesBetween,
  remindersBetween,
  toLocalDateKey,
  weightChange,
  type CalendarEvent,
} from './index';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

function event(over: Partial<CalendarEvent> & { start: Date; end?: Date }): CalendarEvent {
  const { start, end, ...rest } = over;
  return {
    id: 'e1',
    title: 'Event',
    description: null,
    startAt: start.toISOString(),
    endAt: end?.toISOString() ?? null,
    allDay: 0,
    color: 'blue',
    linkedGoalId: null,
    linkedTaskId: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    ...rest,
  } as CalendarEvent;
}
const days = (e: CalendarEvent, from: Date, to: Date) => occurrencesBetween([e], from, to).map((o) => toLocalDateKey(o.start));

describe('when an event is over', () => {
  it('an all-day event lasts until its day ends', () => {
    const e = event({ start: at(2026, 3, 10), allDay: 1 });
    expect(isPastEvent(e, at(2026, 3, 10, 23, 30))).toBe(false);
    expect(isPastEvent(e, at(2026, 3, 11, 0, 1))).toBe(true);
  });

  it('a timed event with no end lasts an hour', () => {
    const e = event({ start: at(2026, 3, 10, 9) });
    expect(isPastEvent(e, at(2026, 3, 10, 9, 30))).toBe(false);
    expect(isPastEvent(e, at(2026, 3, 10, 10, 1))).toBe(true);
  });

  it('a repeating event is over only after its last repeat', () => {
    const e = event({ start: at(2026, 3, 1, 9), repeat: 'daily', repeatUntil: '2026-03-05' });
    expect(isPastEvent(e, at(2026, 3, 5, 8))).toBe(false);
    expect(isPastEvent(e, at(2026, 3, 5, 11))).toBe(true);
  });
});

describe('repeats', () => {
  it('monthly on the 31st uses the last day of shorter months, then returns to the 31st', () => {
    const e = event({ start: at(2026, 1, 31, 9), repeat: 'monthly' });
    expect(days(e, at(2026, 1, 1), at(2026, 5, 31, 23))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('yearly on 29 February uses the 28th in other years', () => {
    const e = event({ start: at(2024, 2, 29, 9), repeat: 'yearly' });
    expect(days(e, at(2025, 1, 1), at(2028, 12, 31))).toEqual(['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });

  it('leaves out skipped days and stops at the end date', () => {
    const e = event({ start: at(2026, 3, 2, 9), repeat: 'weekly', repeatUntil: '2026-03-23', skipDates: '2026-03-09' });
    expect(days(e, at(2026, 1, 1), at(2026, 12, 31))).toEqual(['2026-03-02', '2026-03-16', '2026-03-23']);
  });

  it.each(['daily', 'weekly', 'monthly', 'yearly'] as const)('%s: jumping ahead years finds the same days as walking there', (repeat) => {
    const e = event({ start: at(2016, 1, 31, 9), repeat });
    const from = at(2026, 2, 1);
    const to = at(2027, 3, 1);
    const walked = days(e, at(2016, 1, 1), to).filter((d) => d >= '2026-02-01');
    expect(days(e, from, to)).toEqual(walked);
    expect(walked.length).toBeGreaterThan(0);
  });

  it('nextOccurrence gives the one in progress, then the following one', () => {
    const e = event({ start: at(2026, 3, 2, 9), end: at(2026, 3, 2, 11), repeat: 'daily' });
    expect(nextOccurrence(e, at(2026, 3, 4, 10))!.start).toEqual(at(2026, 3, 4, 9));
    expect(nextOccurrence(e, at(2026, 3, 4, 12))!.start).toEqual(at(2026, 3, 5, 9));
  });
});

describe('days covered', () => {
  it('a three-day trip shows on all three days', () => {
    const [o] = occurrencesBetween([event({ start: at(2026, 3, 30), end: at(2026, 4, 1), allDay: 1 })], at(2026, 3, 1), at(2026, 4, 30));
    expect(daysCovered(o)).toEqual(['2026-03-30', '2026-03-31', '2026-04-01']);
  });

  it('an event ending exactly at midnight does not spill into the next day', () => {
    const [o] = occurrencesBetween([event({ start: at(2026, 3, 10, 22), end: at(2026, 3, 11) })], at(2026, 3, 1), at(2026, 3, 30));
    expect(daysCovered(o)).toEqual(['2026-03-10']);
  });
});

describe('reminders', () => {
  it('uses at-the-time and one-day-before until something else is chosen', () => {
    const e = event({ start: at(2026, 3, 10, 9) });
    expect(remindersBetween([e], at(2026, 3, 1), at(2026, 3, 31)).map((r) => r.at)).toEqual([at(2026, 3, 9, 9), at(2026, 3, 10, 9)]);
  });

  it('none chosen means none', () => {
    const e = event({ start: at(2026, 3, 10, 9), reminders: '' });
    expect(remindersBetween([e], at(2026, 3, 1), at(2026, 3, 31))).toEqual([]);
  });

  it('all-day reminders count from 9 in the morning', () => {
    const e = event({ start: at(2026, 3, 10), allDay: 1, reminders: '0,60' });
    expect(remindersBetween([e], at(2026, 3, 1), at(2026, 3, 31)).map((r) => r.at)).toEqual([at(2026, 3, 10, 8), at(2026, 3, 10, 9)]);
  });

  it('finds a day-before reminder whose event is past the end of the window', () => {
    const e = event({ start: at(2026, 3, 10, 9), reminders: '1440' });
    expect(remindersBetween([e], at(2026, 3, 9, 8), at(2026, 3, 9, 10))).toHaveLength(1);
  });

  it('back-to-back windows deliver each reminder exactly once', () => {
    const e = event({ start: at(2026, 3, 1, 9), repeat: 'daily', reminders: '0' });
    const whole = remindersBetween([e], at(2026, 3, 1), at(2026, 3, 8)).map((r) => r.key);
    const pieces = Array.from({ length: 7 * 24 }, (_, h) => remindersBetween([e], at(2026, 3, 1, h), at(2026, 3, 1, h + 1)).map((r) => r.key)).flat();
    expect(pieces).toEqual(whole);
    expect(new Set(whole).size).toBe(7);
  });
});

describe('dueInfo', () => {
  const now = at(2026, 3, 10, 22);
  it.each([
    ['2026-03-04', '6 days late', 'late'],
    ['2026-03-09', '1 day late', 'late'],
    ['2026-03-10', 'Due today', 'soon'],
    ['2026-03-11', 'Due tomorrow', 'soon'],
    ['2026-03-15', 'Due in 5 days', 'normal'],
  ])('%s reads as "%s"', (date, label, tone) => {
    expect(dueInfo(date, now)).toMatchObject({ label, tone });
  });
});

describe('weightChange', () => {
  it('compares entries in different units', () => {
    expect(weightChange({ weight: 70, unit: 'kg' }, { weight: 154.3236, unit: 'lb' }, null)).toBeNull();
    expect(weightChange({ weight: 150, unit: 'lb' }, { weight: 70, unit: 'kg' }, null)!.delta).toBeCloseTo(-4.32, 1);
  });
  it('judges the direction by the target, so gaining can be good', () => {
    expect(weightChange({ weight: 62, unit: 'kg' }, { weight: 60, unit: 'kg' }, 70)!.towardTarget).toBe(true);
    expect(weightChange({ weight: 82, unit: 'kg' }, { weight: 80, unit: 'kg' }, 70)!.towardTarget).toBe(false);
  });
});
