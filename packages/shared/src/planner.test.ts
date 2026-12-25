import { describe, expect, it } from 'vitest';
import { areaReports, yearReview, parseTopThree, type Book, type Goal, type Habit, type LifeArea, type Task, type TimeSlot, type SavingsEntry, daysSinceTouchDue, habitStats, monthlyCost, nextBillDate, parseNoteLinks, targetProgress, type Bill, type SavingTarget, type TargetDeposit } from './index';

const every = { daysOfWeek: '0,1,2,3,4,5,6' };
const today = '2026-03-11'; // Wednesday
const march = (...days: number[]) => new Set(days.map((d) => `2026-03-${String(d).padStart(2, '0')}`));

describe('habitStats', () => {
  it('counts days in a row, and today only once it is done', () => {
    expect(habitStats(every, march(8, 9, 10), today)).toMatchObject({ current: 3, best: 3, atRisk: false, dueToday: true });
    expect(habitStats(every, march(8, 9, 10, 11), today)).toMatchObject({ current: 4 });
  });
  it('one missed day is forgiven, but warns; two in a row end the streak', () => {
    expect(habitStats(every, march(6, 7, 8, 9), today)).toMatchObject({ current: 4, atRisk: true });
    expect(habitStats(every, march(5, 6, 7, 8), today)).toMatchObject({ current: 0, best: 4, atRisk: false });
    expect(habitStats(every, march(7, 8, 10), today)).toMatchObject({ current: 3 });
  });
  it('days off do not count as missed, and extra days count', () => {
    const weekdays = { daysOfWeek: '1,3,5' };
    expect(habitStats(weekdays, march(4, 6, 9), today)).toMatchObject({ current: 3, atRisk: false, dueToday: true });
    expect(habitStats(weekdays, march(4, 5, 6, 9), today)).toMatchObject({ current: 4 });
    expect(habitStats({ daysOfWeek: '1' }, march(9), today).dueToday).toBe(false);
  });
  it('weekly targets run in weeks, and this week is open until it ends', () => {
    const twice = { ...every, timesPerWeek: 2 };
    expect(habitStats(twice, march(3, 5, 9), today)).toMatchObject({ current: 1, unit: 'week', doneThisWeek: 1, dueToday: true });
    expect(habitStats(twice, march(3, 5, 9, 10), today)).toMatchObject({ current: 2, dueToday: false });
  });
  it('no history is no streak', () => {
    expect(habitStats(every, new Set(), today)).toMatchObject({ current: 0, best: 0, atRisk: false });
  });
});

describe('bills', () => {
  const next = (cycle: Bill['cycle'], nextDate: string, anchorDay: number) => nextBillDate({ cycle, nextDate, anchorDay });
  it('end-of-month bills come back to the 31st after a short month', () => {
    expect(next('monthly', '2026-01-31', 31)).toBe('2026-02-28');
    expect(next('monthly', '2026-02-28', 31)).toBe('2026-03-31');
  });
  it('other cycles, across the year end and leap years', () => {
    expect(next('monthly', '2026-12-05', 5)).toBe('2027-01-05');
    expect(next('quarterly', '2026-11-30', 30)).toBe('2027-02-28');
    expect(next('yearly', '2028-02-29', 29)).toBe('2029-02-28');
    expect(next('weekly', '2026-12-28', 28)).toBe('2027-01-04');
  });
  it('monthly cost', () => {
    expect(monthlyCost({ cycle: 'yearly', amount: 120 })).toBe(10);
    expect(monthlyCost({ cycle: 'weekly', amount: 12 })).toBe(52);
  });
});

describe('targetProgress', () => {
  const target = { id: 't', targetAmount: 1000, targetDate: null } as SavingTarget;
  const put = (date: string, amount: number) => ({ targetId: 't', date, amount }) as TargetDeposit;
  it('projects from the recent pace', () => {
    // 300 in 60 days leaves 700: 140 days.
    expect(targetProgress(target, [put('2026-01-10', 200), put('2026-02-10', 100)], today)).toMatchObject({ saved: 300, pct: 30, reachedOn: '2026-07-29' });
  });
  it('gives no date without a pace, or once reached', () => {
    expect(targetProgress(target, [], today).reachedOn).toBeNull();
    expect(targetProgress(target, [put('2025-01-01', 300)], today).reachedOn).toBeNull();
    expect(targetProgress(target, [put('2026-03-01', 1200)], today)).toMatchObject({ pct: 100, reachedOn: null });
  });
  it('says what a deadline needs', () => {
    expect(Math.round(targetProgress({ ...target, targetDate: '2026-05-11' }, [], today).neededPerMonth!)).toBe(499);
  });
});

it('getting in touch counts from the last talk, or from when they were added', () => {
  const p = { createdAt: new Date(2026, 2, 1).toISOString(), contactEveryDays: 7 };
  expect(daysSinceTouchDue(p, today)).toBe(3);
  expect(daysSinceTouchDue({ ...p, lastTalked: '2026-03-10' }, today)).toBe(-6);
  expect(daysSinceTouchDue({ ...p, contactEveryDays: null }, today)).toBeNull();
});

it('damaged note links read as none', () => {
  expect(parseNoteLinks('{oops')).toEqual([]);
  expect(parseNoteLinks('[{"type":"goal","id":"g"},null,5]')).toEqual([{ type: 'goal', id: 'g' }]);
});

describe('areaReports', () => {
  const areas = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as LifeArea[];
  const input = {
    areas,
    goals: [{ id: 'g', areaId: 'a', status: 'active' }] as Goal[],
    tasks: [{ status: 'done', completedAt: new Date(2026, 2, 9, 12).toISOString(), linkedGoalId: 'g' }] as Task[],
    habits: [{ id: 'h', areaId: 'b', archived: 0 }] as Habit[],
    slots: [{ areaId: 'c', startTime: '23:00', endTime: '01:00' }] as TimeSlot[],
    doneByRef: { h: new Set(['2026-02-20']) },
  };
  it('flags only the area nothing happens in', () => {
    const [a, b, c] = areaReports(input, today);
    expect(a).toMatchObject({ actions: 1, daysSinceLast: 2, neglected: false });
    expect(b).toMatchObject({ actions: 1, daysSinceLast: 19, neglected: true });
    expect(c).toMatchObject({ minutesPerWeek: 120, daysSinceLast: null, neglected: false });
  });
});

it('yearReview counts only that year, and dates old records by their last change', () => {
  const review = yearReview(
    {
      goals: [
        { id: '1', status: 'completed', completedAt: '2025-12-30T10:00:00Z', updatedAt: '2026-02-01T10:00:00Z' },
        { id: '2', status: 'completed', updatedAt: '2026-02-01T10:00:00Z' },
        { id: '3', status: 'active', updatedAt: '2026-02-01T10:00:00Z' },
      ] as Goal[],
      books: [{ status: 'finished', finishedAt: '2026-01-05T10:00:00Z', updatedAt: '2026-01-05T10:00:00Z' }] as Book[],
      tasks: [{ status: 'done', completedAt: null }] as Task[],
      entries: [{ amount: 50, type: 'add', date: '2026-01-02' }, { amount: 20, type: 'expense', date: '2026-01-03' }, { amount: 9, type: 'add', date: '2025-01-03' }] as SavingsEntry[],
      habits: [{ id: 'h', title: 'Read', ...every }] as Habit[],
      doneByRef: { h: new Set(['2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03']) },
    },
    2026,
    today
  );
  expect(review).toMatchObject({ goals: [{ id: '2' }], tasksDone: 0, saved: 30, habitDays: 3, bestHabit: { title: 'Read', streak: 3 } });
  expect(review.books).toHaveLength(1);
});

it('damaged top three reads as none', () => {
  expect(parseTopThree('["x",{"text":"a","done":false}]')).toEqual([{ text: 'a', done: false }]);
});
