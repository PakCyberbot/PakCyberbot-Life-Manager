// Things outside the calendar that still have a date, so the calendar can show them next to events.

import { parseLocalDate, toLocalDateKey, type DoctorAppointment, type Goal, type Milestone, type Task, type ToggleableSectionId } from './index';
import type { Bill, Loan } from './planner';

export type DatedKind = 'task' | 'milestone' | 'goal' | 'appointment' | 'bill' | 'loan';

export const DATED_KINDS: { id: DatedKind; label: string; section: ToggleableSectionId }[] = [
  { id: 'task', label: 'Tasks', section: 'goals' },
  { id: 'milestone', label: 'Milestones', section: 'goals' },
  { id: 'goal', label: 'Goals', section: 'goals' },
  { id: 'appointment', label: 'Doctor', section: 'health' },
  { id: 'bill', label: 'Bills', section: 'money' },
  { id: 'loan', label: 'Loans', section: 'money' },
];

export interface DatedItem {
  kind: DatedKind;
  id: string;
  title: string;
  /** Local day. */
  day: string;
  /** Only an appointment has an hour. */
  at: Date | null;
  goalId: string | null;
  done: boolean;
}

export interface DatedInput {
  tasks: Task[];
  milestones: Milestone[];
  goals: Goal[];
  appointments: DoctorAppointment[];
  bills: Bill[];
  loans: Loan[];
}

export function datedItems(input: DatedInput, hidden: readonly string[] = []): DatedItem[] {
  const day = (d: string) => toLocalDateKey(parseLocalDate(d));
  const liveGoals = new Set(input.goals.map((g) => g.id));
  const all: DatedItem[] = [
    ...input.tasks
      .filter((t) => t.dueDate)
      .map((t) => ({ kind: 'task' as const, id: t.id, title: t.title, day: day(t.dueDate!), at: null, goalId: t.linkedGoalId ?? null, done: t.status === 'done' })),
    ...input.milestones
      .filter((m) => m.dueDate && liveGoals.has(m.goalId))
      .map((m) => ({ kind: 'milestone' as const, id: m.id, title: m.title, day: day(m.dueDate!), at: null, goalId: m.goalId, done: !!m.completed })),
    ...input.goals
      .filter((g) => g.targetDate)
      .map((g) => ({ kind: 'goal' as const, id: g.id, title: g.title, day: day(g.targetDate!), at: null, goalId: g.id, done: g.status === 'completed' })),
    ...input.appointments.map((a) => ({
      kind: 'appointment' as const,
      id: a.id,
      title: a.doctorName,
      day: day(a.appointmentAt),
      at: parseLocalDate(a.appointmentAt),
      goalId: null,
      done: false,
    })),
    ...input.bills
      .filter((b) => b.active)
      .map((b) => ({ kind: 'bill' as const, id: b.id, title: b.name, day: b.nextDate, at: null, goalId: null, done: false })),
    ...input.loans
      .filter((l) => l.dueDate && !l.settledAt)
      .map((l) => ({ kind: 'loan' as const, id: l.id, title: `Loan: ${l.person}`, day: l.dueDate!, at: null, goalId: null, done: false })),
  ];
  return all.filter((i) => !hidden.includes(i.kind)).sort((a, b) => a.day.localeCompare(b.day) || Number(a.done) - Number(b.done));
}
