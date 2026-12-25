import { describe, expect, it } from 'vitest';
import { axisTicks, savingsOverTime, spendingByMonth, tasksFinishedByWeek, weightTrend, type BodyMetric, type SavingsEntry, type Task } from './index';

const now = new Date(2026, 2, 11, 10); // Wednesday 11 March 2026
const entry = (date: string, amount: number, type: 'add' | 'expense' = 'add') => ({ date, amount, type }) as SavingsEntry;

describe('chart numbers', () => {
  const entries = [entry('2026-01-31', 100), entry('2026-02-01', 50), entry('2026-02-10', 30, 'expense'), entry('2026-03-01', 10)];
  it('savings run up month by month from the first entry to the current total', () => {
    expect(savingsOverTime(entries, now).map((p) => [p.date, p.value])).toEqual([
      ['2026-01-01', 100],
      ['2026-02-01', 120],
      ['2026-03-01', 130],
    ]);
    expect(savingsOverTime([], now)).toEqual([]);
  });
  it('spending counts only expenses, in their own month', () => {
    expect(spendingByMonth(entries, now, 3).map((p) => p.value)).toEqual([0, 30, 0]);
  });
  it('finished tasks fall in the Monday-to-Sunday week they were finished', () => {
    const done = (d: Date) => ({ status: 'done', completedAt: d.toISOString() }) as Task;
    const points = tasksFinishedByWeek([done(new Date(2026, 2, 9, 0, 30)), done(new Date(2026, 2, 8, 23, 30)), { status: 'done' } as Task], now, 2);
    expect(points).toEqual([
      { date: '2026-03-02', value: 1 },
      { date: '2026-03-09', value: 1 },
    ]);
  });
  it('weights in mixed units become one line', () => {
    const m = (date: string, weight: number, unit: string) => ({ date, weight, unit }) as BodyMetric;
    expect(weightTrend([m('2026-02-01', 70, 'kg'), m('2026-01-01', 154.3, 'lb')])).toEqual({
      unit: 'kg',
      points: [
        { date: '2026-01-01', value: 70 },
        { date: '2026-02-01', value: 70 },
      ],
    });
  });
  it.each([
    [[0, 3], true, true, [0, 1, 2, 3]],
    [[0, 0], true, true, [0, 1]],
    [[70, 70], false, false, [69, 70, 71]],
    [[-50, 130], true, false, [-100, 0, 100, 200]],
  ])('axis for %j', (values, fromZero, whole, expected) => {
    expect(axisTicks(values as number[], fromZero as boolean, whole as boolean)).toEqual(expected);
  });
});
