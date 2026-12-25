import { parseLocalDate, toLocalDateKey, type Goal, type Milestone } from './index';

const dayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const keyOf = (iso: string) => toLocalDateKey(parseLocalDate(iso));

export interface TimelineRow {
  goal: Goal;
  start: string;
  end: string;
  /** No target date: the bar runs to today or its last milestone. */
  open: boolean;
  late: boolean;
  marks: { milestone: Milestone; date: string; late: boolean }[];
}

/** Goals with their dated milestones, soonest finish first. Abandoned goals are left out. */
export function buildTimeline(goals: Goal[], milestones: Milestone[], today: string): TimelineRow[] {
  return goals
    .filter((g) => g.status !== 'abandoned')
    .map((goal) => {
      const marks = milestones
        .filter((m) => m.goalId === goal.id && m.dueDate)
        .map((milestone) => {
          const date = keyOf(milestone.dueDate!);
          return { milestone, date, late: !milestone.completed && date < today && goal.status === 'active' };
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      const done = goal.status === 'completed';
      const last = marks.at(-1)?.date;
      const due = goal.targetDate ? keyOf(goal.targetDate) : null;
      // Goals finished before the app noted when: no later than today.
      const target = !done ? due : goal.completedAt ? keyOf(goal.completedAt) : due && due < today ? due : today;
      const start = [toLocalDateKey(new Date(goal.createdAt)), ...marks.map((m) => m.date), ...(target ? [target] : [])].sort()[0];
      const end = target ?? [today, start, ...(last ? [last] : [])].sort().at(-1)!;
      return { goal, start, end, open: !target, late: goal.status === 'active' && !!target && target < today, marks };
    })
    .sort((a, b) => Number(a.open) - Number(b.open) || a.end.localeCompare(b.end));
}

/** How far along `from`–`to` a date sits, 0 to 1 (outside that range when the date is). */
export function placeOnTimeline(date: string, from: string, to: string): number {
  return (dayNumber(date) - dayNumber(from)) / Math.max(1, dayNumber(to) - dayNumber(from));
}

/** First days of the months to label between two dates, thinned to at most `most`. */
export function monthTicks(from: string, to: string, most = 14): string[] {
  const [y, m] = from.split('-').map(Number);
  const months: string[] = [];
  for (let i = 0; ; i++) {
    const key = toLocalDateKey(new Date(y, m - 1 + i, 1));
    if (key > to) break;
    if (key >= from) months.push(key);
  }
  const step = [1, 2, 3, 6, 12].find((s) => months.length / s <= most) ?? 24;
  return months.filter((k) => (Number(k.slice(5, 7)) - 1 + Number(k.slice(0, 4)) * 12) % step === 0);
}
