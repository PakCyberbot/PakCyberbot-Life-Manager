// Habits, reviews, inbox, notes, people, bills, loans and saving targets: their row types and the
// rules that go with them.

import { parseLocalDate, toLocalDateKey, type BaseRow, type Book, type Goal, type ID, type SavingsEntry, type Task, type TimeSlot } from './index';

/** Rows of day-by-day records use `${refId}:${date}` as their id, so ticking the same habit on two
 * devices gives one row, not two. They're switched on and off, never deleted. */
export interface DailyLog extends BaseRow {
  /** A habit or an exercise. */
  refId: ID;
  /** Local YYYY-MM-DD. */
  date: string;
  done: number;
}

export interface Habit extends BaseRow {
  title: string;
  color: string;
  /** Comma-separated weekdays, 0 = Sunday. Ignored when timesPerWeek is set. */
  daysOfWeek: string;
  /** "3 times a week, any day". */
  timesPerWeek?: number | null;
  goalId?: ID | null;
  areaId?: ID | null;
  archived: number;
}

export interface LifeArea extends BaseRow {
  name: string;
  color: string;
}

export interface InboxItem extends BaseRow {
  text: string;
}

export type NoteLinkType = 'goal' | 'book' | 'event' | 'note';
export interface NoteLink {
  type: NoteLinkType;
  id: ID;
}
export interface Note extends BaseRow {
  title: string;
  body: string;
  /** JSON NoteLink[]; read it with parseNoteLinks. */
  links: string;
  pinned: number;
}

export interface Person extends BaseRow {
  name: string;
  relation?: string | null;
  phone?: string | null;
  email?: string | null;
  /** Row in `birthdays`, so it also shows on the Calendar. */
  birthdayId?: ID | null;
  giftIdeas?: string | null;
  notes?: string | null;
  lastTalked?: string | null;
  contactEveryDays?: number | null;
}

export type BillCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export interface Bill extends BaseRow {
  name: string;
  amount: number;
  cycle: BillCycle;
  /** Local YYYY-MM-DD of the next charge. */
  nextDate: string;
  /** Day of the month it's really due, so 31 Jan → 28 Feb → 31 Mar doesn't drift to the 28th. */
  anchorDay: number;
  remindDays: number;
  active: number;
  notes?: string | null;
}

export interface Loan extends BaseRow {
  person: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  date: string;
  dueDate?: string | null;
  settledAt?: string | null;
  notes?: string | null;
}

export interface SavingTarget extends BaseRow {
  title: string;
  targetAmount: number;
  wishlistItemId?: ID | null;
  goalId?: ID | null;
  targetDate?: string | null;
}
export interface TargetDeposit extends BaseRow {
  targetId: ID;
  /** Negative when money is taken back out. */
  amount: number;
  date: string;
}

export interface TopItem {
  text: string;
  done: boolean;
  /** Picked from the task list: then the task's own status is what counts. */
  taskId?: ID | null;
}

export type ReviewType = 'day' | 'week';
export interface Review extends BaseRow {
  /** `day:2026-03-11` or `week:<its Monday>`, the same on every device. */
  type: ReviewType;
  date: string;
  /** JSON TopItem[] of up to three; read it with parseTopThree. */
  topThree: string;
  wentWell?: string | null;
  improve?: string | null;
  notes?: string | null;
  /** The AI's comments, if asked for. */
  aiSummary?: string | null;
}

const DAY_MS = 86_400_000;
export const addDaysKey = (key: string, days: number): string => {
  const d = parseLocalDate(key);
  return toLocalDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
};
/** Whole calendar days from a to b, unaffected by clock changes. */
export const daysBetweenKeys = (a: string, b: string): number => {
  const [x, y] = [parseLocalDate(a), parseLocalDate(b)];
  return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) - Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / DAY_MS);
};
export const mondayOf = (key: string): string => addDaysKey(key, -((parseLocalDate(key).getDay() + 6) % 7));

// --- Habits ---------------------------------------------------------------------------------

export interface HabitStats {
  /** Days in a row, or weeks for "x times a week". */
  current: number;
  best: number;
  unit: 'day' | 'week';
  /** The last one was missed: doing it now keeps the streak. */
  atRisk: boolean;
  /** Is today one of its days (and, for weekly ones, is the week's target still open)? */
  dueToday: boolean;
  doneThisWeek: number;
}

const isDay = (daysOfWeek: string, key: string) => daysOfWeek.split(',').includes(String(parseLocalDate(key).getDay()));

/** "Never miss twice": one missed day is forgiven and simply doesn't count; two in a row end the
 * streak. Today isn't missed until it's over. */
export function habitStats(schedule: { daysOfWeek: string; timesPerWeek?: number | null }, doneDates: ReadonlySet<string>, today: string): HabitStats {
  const dates = [...doneDates].filter((d) => d <= today).sort();
  const monday = mondayOf(today);
  const doneThisWeek = dates.filter((d) => d >= monday).length;
  const weekly = !!schedule.timesPerWeek;
  const dueToday = weekly ? !doneDates.has(today) && doneThisWeek < schedule.timesPerWeek! : isDay(schedule.daysOfWeek, today);
  if (dates.length === 0) return { current: 0, best: 0, unit: weekly ? 'week' : 'day', atRisk: false, dueToday, doneThisWeek };

  // One entry per day (or week) that counted, oldest first; the current one only if already met.
  const results: boolean[] = [];
  if (weekly) {
    for (let week = mondayOf(dates[0]); week <= monday; week = addDaysKey(week, 7)) {
      const end = addDaysKey(week, 7);
      const met = dates.filter((d) => d >= week && d < end).length >= schedule.timesPerWeek!;
      if (met || week < monday) results.push(met);
    }
  } else {
    for (let day = dates[0]; day <= today; day = addDaysKey(day, 1)) {
      const done = doneDates.has(day);
      // Doing it on an extra day counts; skipping an unscheduled day doesn't count against you.
      if (done || (day < today && isDay(schedule.daysOfWeek, day))) results.push(done);
    }
  }
  let run = 0;
  let best = 0;
  let missed = 0;
  for (const done of results) {
    if (done) {
      run++;
      missed = 0;
    } else if (++missed === 2) run = 0;
    best = Math.max(best, run);
  }
  return { current: run, best, unit: weekly ? 'week' : 'day', atRisk: run > 0 && missed === 1, dueToday, doneThisWeek };
}

// --- Bills, loans and saving targets --------------------------------------------------------

const MONTHS_IN: Record<BillCycle, number> = { weekly: 0, monthly: 1, quarterly: 3, yearly: 12 };

export function nextBillDate(bill: Pick<Bill, 'cycle' | 'nextDate' | 'anchorDay'>): string {
  if (bill.cycle === 'weekly') return addDaysKey(bill.nextDate, 7);
  const d = parseLocalDate(bill.nextDate);
  const month = d.getMonth() + MONTHS_IN[bill.cycle];
  const lastDay = new Date(d.getFullYear(), month + 1, 0).getDate();
  return toLocalDateKey(new Date(d.getFullYear(), month, Math.min(bill.anchorDay, lastDay)));
}

export const monthlyCost = (bill: Pick<Bill, 'cycle' | 'amount'>): number =>
  bill.cycle === 'weekly' ? (bill.amount * 52) / 12 : bill.amount / MONTHS_IN[bill.cycle];

export interface TargetProgress {
  saved: number;
  pct: number;
  /** When it'll be reached at the recent pace, or null when there's no pace to go by. */
  reachedOn: string | null;
  /** Needed per month to make the target date. */
  neededPerMonth: number | null;
}

/** Pace is the last 90 days' deposits, or since the first one if that's more recent (at least a
 * month, so one early deposit doesn't promise the moon). */
export function targetProgress(target: SavingTarget, deposits: TargetDeposit[], today: string): TargetProgress {
  const own = deposits.filter((d) => d.targetId === target.id);
  const saved = own.reduce((sum, d) => sum + d.amount, 0);
  const left = target.targetAmount - saved;
  const pct = target.targetAmount > 0 ? Math.max(0, Math.min(100, Math.round((saved / target.targetAmount) * 100))) : 0;
  let reachedOn: string | null = null;
  if (left > 0 && own.length > 0) {
    const from = addDaysKey(today, -90);
    const recent = own.filter((d) => d.date >= from).reduce((sum, d) => sum + d.amount, 0);
    const first = own.map((d) => d.date).sort()[0];
    const window = Math.max(30, Math.min(90, daysBetweenKeys(first, today)));
    const days = recent > 0 ? Math.ceil(left / (recent / window)) : Infinity;
    if (days < 365 * 50) reachedOn = addDaysKey(today, days);
  }
  const daysLeft = target.targetDate ? daysBetweenKeys(today, target.targetDate) : 0;
  return { saved, pct, reachedOn, neededPerMonth: left > 0 && daysLeft > 0 ? left / Math.max(1, daysLeft / 30.44) : null };
}

// --- Notes, people --------------------------------------------------------------------------

export function parseNoteLinks(raw: string | null | undefined): NoteLink[] {
  try {
    const value: unknown = JSON.parse(raw || '[]');
    return Array.isArray(value) ? value.filter((l): l is NoteLink => !!l && typeof l.id === 'string' && typeof l.type === 'string') : [];
  } catch {
    return [];
  }
}

export function parseTopThree(raw: string | null | undefined): TopItem[] {
  try {
    const value: unknown = JSON.parse(raw || '[]');
    return Array.isArray(value) ? value.filter((v): v is TopItem => !!v && typeof v.text === 'string').slice(0, 3) : [];
  } catch {
    return [];
  }
}

/** Days past the "get in touch" date; negative while there's still time, null without a reminder. */
export function daysSinceTouchDue(person: Pick<Person, 'lastTalked' | 'contactEveryDays' | 'createdAt'>, today: string): number | null {
  if (!person.contactEveryDays) return null;
  const from = person.lastTalked ?? toLocalDateKey(new Date(person.createdAt));
  return daysBetweenKeys(from, today) - person.contactEveryDays;
}

// --- Life areas -----------------------------------------------------------------------------

/** Fixed ids, so adding the usual areas on two devices doesn't double them after a sync. */
export const USUAL_AREAS: { id: string; name: string; color: string }[] = [
  { id: 'area-health', name: 'Health', color: 'emerald' },
  { id: 'area-career', name: 'Career', color: 'blue' },
  { id: 'area-money', name: 'Money', color: 'amber' },
  { id: 'area-family', name: 'Family', color: 'rose' },
  { id: 'area-growth', name: 'Learning', color: 'violet' },
];

export interface AreaReport {
  area: LifeArea;
  goals: Goal[];
  habits: Habit[];
  /** In the current routine. */
  minutesPerWeek: number;
  /** Tasks finished and habits done in the last four weeks. */
  actions: number;
  daysSinceLast: number | null;
  /** Nothing done for two weeks and under an hour a week planned. */
  neglected: boolean;
}

const slotMinutes = (s: Pick<TimeSlot, 'startTime' | 'endTime'>) => {
  const at = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  return (at(s.endTime) - at(s.startTime) + 1440) % 1440 || 1440;
};

export function areaReports(
  input: { areas: LifeArea[]; goals: Goal[]; tasks: Task[]; habits: Habit[]; slots: TimeSlot[]; doneByRef: Record<string, ReadonlySet<string>> },
  today: string
): AreaReport[] {
  const since = addDaysKey(today, -27);
  return input.areas.map((area) => {
    const allGoals = input.goals.filter((g) => g.areaId === area.id);
    const goalIds = new Set(allGoals.map((g) => g.id));
    const habits = input.habits.filter((h) => h.areaId === area.id);
    const dates = [
      ...input.tasks.filter((t) => t.status === 'done' && t.completedAt && t.linkedGoalId && goalIds.has(t.linkedGoalId)).map((t) => toLocalDateKey(new Date(t.completedAt!))),
      ...habits.flatMap((h) => [...(input.doneByRef[h.id] ?? [])]),
    ]
      .filter((d) => d <= today)
      .sort();
    const last = dates[dates.length - 1];
    const minutesPerWeek = input.slots.filter((s) => s.areaId === area.id).reduce((sum, s) => sum + slotMinutes(s), 0);
    const daysSinceLast = last ? daysBetweenKeys(last, today) : null;
    return {
      area,
      goals: allGoals.filter((g) => g.status === 'active'),
      habits: habits.filter((h) => !h.archived),
      minutesPerWeek,
      actions: dates.filter((d) => d >= since).length,
      daysSinceLast,
      neglected: (daysSinceLast === null || daysSinceLast >= 14) && minutesPerWeek < 60,
    };
  });
}

// --- Year in review -------------------------------------------------------------------------

export interface YearReview {
  year: number;
  goals: Goal[];
  books: Book[];
  tasksDone: number;
  saved: number;
  habitDays: number;
  bestHabit: { title: string; streak: number; unit: 'day' | 'week' } | null;
}

export function yearReview(
  input: { goals: Goal[]; books: Book[]; tasks: Task[]; entries: SavingsEntry[]; habits: Habit[]; doneByRef: Record<string, ReadonlySet<string>> },
  year: number,
  today: string
): YearReview {
  const inYear = (iso: string | null | undefined) => !!iso && parseLocalDate(iso).getFullYear() === year;
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  let habitDays = 0;
  let bestHabit: YearReview['bestHabit'] = null;
  for (const h of input.habits) {
    const dates = new Set([...(input.doneByRef[h.id] ?? [])].filter((d) => d.startsWith(`${year}-`)));
    habitDays += dates.size;
    const { best, unit } = habitStats(h, dates, end);
    const days = (streak: number, u: string) => streak * (u === 'week' ? 7 : 1);
    if (best > 1 && (!bestHabit || days(best, unit) > days(bestHabit.streak, bestHabit.unit))) bestHabit = { title: h.title, streak: best, unit };
  }
  return {
    year,
    // Ones finished before the date was recorded go by when they last changed.
    goals: input.goals.filter((g) => g.status === 'completed' && inYear(g.completedAt ?? g.updatedAt)),
    books: input.books.filter((b) => b.status === 'finished' && inYear(b.finishedAt ?? b.updatedAt)),
    tasksDone: input.tasks.filter((t) => t.status === 'done' && inYear(t.completedAt)).length,
    saved: netSaved(input.entries.filter((e) => inYear(e.date))),
    habitDays,
    bestHabit,
  };
}

export const netSaved = (entries: Pick<SavingsEntry, 'amount' | 'type'>[]): number =>
  entries.reduce((sum, e) => sum + (e.type === 'expense' ? -e.amount : e.amount), 0);
