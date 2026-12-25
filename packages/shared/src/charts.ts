// The numbers behind the charts, kept apart from drawing them.

import { parseLocalDate, toLocalDateKey, type BodyMetric, type SavingsEntry, type Task } from './index';

export interface ChartPoint {
  /** Local YYYY-MM-DD: the day, or the first day of the week or month. */
  date: string;
  value: number;
}

const total = (entries: SavingsEntry[]) => entries.reduce((sum, e) => sum + (e.type === 'expense' ? -e.amount : e.amount), 0);
const monthStart = (now: Date, back: number) => new Date(now.getFullYear(), now.getMonth() - back, 1);

/** The savings total at the end of each month, the last point being right now. */
export function savingsOverTime(entries: SavingsEntry[], now: Date, months = 12): ChartPoint[] {
  if (entries.length === 0) return [];
  const first = entries.map((e) => toLocalDateKey(parseLocalDate(e.date))).sort()[0];
  const points: ChartPoint[] = [];
  for (let back = months - 1; back >= 0; back--) {
    const start = monthStart(now, back);
    const next = toLocalDateKey(monthStart(now, back - 1));
    if (next <= first) continue;
    points.push({
      date: toLocalDateKey(start),
      // The current month counts everything recorded, so its last point always equals the total on screen.
      value: total(back === 0 ? entries : entries.filter((e) => toLocalDateKey(parseLocalDate(e.date)) < next)),
    });
  }
  return points;
}

export function spendingByMonth(entries: SavingsEntry[], now: Date, months = 6): ChartPoint[] {
  return Array.from({ length: months }, (_, i) => {
    const key = toLocalDateKey(monthStart(now, months - 1 - i));
    const value = entries
      .filter((e) => e.type === 'expense' && toLocalDateKey(parseLocalDate(e.date)).slice(0, 7) === key.slice(0, 7))
      .reduce((sum, e) => sum + e.amount, 0);
    return { date: key, value };
  });
}

/** Weeks start on Monday. */
export function tasksFinishedByWeek(tasks: Task[], now: Date, weeks = 8): ChartPoint[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return Array.from({ length: weeks }, (_, i) => {
    const offset = (weeks - 1 - i) * 7;
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - offset);
    const end = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - offset + 7);
    const value = tasks.filter((t) => t.status === 'done' && t.completedAt && new Date(t.completedAt) >= start && new Date(t.completedAt) < end).length;
    return { date: toLocalDateKey(start), value };
  });
}

const KG_PER_LB = 0.45359237;

/** One line in one unit, whichever the latest entry uses, even if entries mix kg and lb. */
export function weightTrend(metrics: BodyMetric[]): { points: ChartPoint[]; unit: string } {
  const sorted = [...metrics].sort((a, b) => a.date.localeCompare(b.date));
  const unit = sorted[sorted.length - 1]?.unit ?? 'kg';
  const isLb = (u: string) => /^(lb|pound)/i.test(u.trim());
  const convert = (m: BodyMetric) => (isLb(m.unit) === isLb(unit) ? m.weight : isLb(unit) ? m.weight / KG_PER_LB : m.weight * KG_PER_LB);
  return { unit, points: sorted.map((m) => ({ date: toLocalDateKey(parseLocalDate(m.date)), value: Math.round(convert(m) * 10) / 10 })) };
}

/** Three to five round axis values covering the data. Bars must include zero; lines needn't. */
export function axisTicks(values: number[], fromZero: boolean, wholeNumbers = false): number[] {
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (fromZero) {
    low = Math.min(0, low);
    high = Math.max(0, high);
  }
  if (low === high) {
    if (fromZero) high = low + 1;
    else {
      low -= 1;
      high += 1;
    }
  }
  const rough = (high - low) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  if (wholeNumbers) step = Math.max(1, Math.round(step));
  const ticks: number[] = [];
  for (let i = Math.floor(low / step); i <= Math.ceil(high / step - 1e-9); i++) ticks.push(Number((i * step).toPrecision(12)));
  return ticks;
}
