// "What do I do now?" worked out in one place for both dashboards, the phone's widgets and reminders.

import {
  ageAtOccurrence,
  nextBirthdayOccurrence,
  parseLocalDate,
  toLocalDateKey,
  type Birthday,
  type CalendarEvent,
  type DoctorAppointment,
  type Exercise,
  type Goal,
  type Milestone,
  type Task,
  type TimeSlot,
} from './index';
import { occurrencesBetween, type EventOccurrence } from './calendar';
import { addDaysKey, daysSinceTouchDue, parseTopThree, type Bill, type Loan, type Person, type Review, type TopItem } from './planner';

export interface TodayInput {
  tasks: Task[];
  goals: Goal[];
  milestones: Milestone[];
  events: CalendarEvent[];
  birthdays: Birthday[];
  exercises: Exercise[];
  appointments: DoctorAppointment[];
  /** Every day's slots of the routine in use. */
  slots: TimeSlot[];
  bills?: Bill[];
  loans?: Loan[];
  people?: Person[];
  reviews?: Review[];
}

export interface DueItem {
  kind: 'task' | 'milestone' | 'goal';
  id: string;
  title: string;
  dueDate: string;
  goalId: string | null;
}

export interface Today {
  currentSlot: { slot: TimeSlot; minutesLeft: number } | null;
  nextSlot: { slot: TimeSlot; minutesUntil: number } | null;
  overdue: DueItem[];
  dueToday: DueItem[];
  events: EventOccurrence[];
  appointments: DoctorAppointment[];
  birthdays: { birthday: Birthday; age: number | null }[];
  exercises: Exercise[];
  topThree: TopItem[];
  /** Inside their reminder window, or late. */
  bills: Bill[];
  /** Due today or late. */
  loans: Loan[];
  /** Not talked to for longer than wanted. */
  people: Person[];
}

const DAY_MIN = 24 * 60;
const WEEK_MIN = 7 * DAY_MIN;
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Which slot is running and which comes next, across midnight and across the week. */
export function slotsNow(slots: TimeSlot[], now: Date): Pick<Today, 'currentSlot' | 'nextSlot'> {
  const nowMin = now.getDay() * DAY_MIN + now.getHours() * 60 + now.getMinutes();
  let currentSlot: Today['currentSlot'] = null;
  let nextSlot: Today['nextSlot'] = null;
  for (const slot of slots) {
    const start = slot.dayOfWeek * DAY_MIN + minutes(slot.startTime);
    const length = (minutes(slot.endTime) - minutes(slot.startTime) + DAY_MIN) % DAY_MIN || DAY_MIN;
    const since = (nowMin - start + WEEK_MIN) % WEEK_MIN;
    if (since < length) {
      const minutesLeft = length - since;
      // Overlapping slots: the one that started last is what you're doing.
      if (!currentSlot || minutesLeft < currentSlot.minutesLeft) currentSlot = { slot, minutesLeft };
    } else {
      const minutesUntil = WEEK_MIN - since;
      if (!nextSlot || minutesUntil < nextSlot.minutesUntil) nextSlot = { slot, minutesUntil };
    }
  }
  return { currentSlot, nextSlot };
}

export function buildToday(input: TodayInput, now: Date): Today {
  const todayKey = toLocalDateKey(now);
  const goalIds = new Set(input.goals.filter((g) => g.status === 'active').map((g) => g.id));

  const due: DueItem[] = [
    ...input.tasks
      .filter((t) => t.status !== 'done' && t.dueDate)
      .map((t) => ({ kind: 'task' as const, id: t.id, title: t.title, dueDate: t.dueDate!, goalId: t.linkedGoalId ?? null })),
    ...input.milestones
      .filter((m) => !m.completed && m.dueDate && goalIds.has(m.goalId))
      .map((m) => ({ kind: 'milestone' as const, id: m.id, title: m.title, dueDate: m.dueDate!, goalId: m.goalId })),
    ...input.goals
      .filter((g) => g.status === 'active' && g.targetDate)
      .map((g) => ({ kind: 'goal' as const, id: g.id, title: g.title, dueDate: g.targetDate!, goalId: g.id })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const dayOf = (d: string) => toLocalDateKey(parseLocalDate(d));

  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  return {
    ...slotsNow(input.slots, now),
    overdue: due.filter((d) => dayOf(d.dueDate) < todayKey),
    dueToday: due.filter((d) => dayOf(d.dueDate) === todayKey),
    events: occurrencesBetween(input.events, dayStart, dayEnd),
    appointments: input.appointments
      .filter((a) => dayOf(a.appointmentAt) === todayKey)
      .sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt)),
    birthdays: input.birthdays
      .filter((b) => toLocalDateKey(nextBirthdayOccurrence(b, now)) === todayKey)
      .map((birthday) => ({ birthday, age: ageAtOccurrence(birthday, now) })),
    exercises: input.exercises.filter((e) => e.daysOfWeek.split(',').includes(String(now.getDay()))),
    topThree: parseTopThree(input.reviews?.find((r) => r.id === `day:${todayKey}`)?.topThree),
    bills: (input.bills ?? []).filter((b) => b.active && b.nextDate <= addDaysKey(todayKey, b.remindDays)).sort((a, b) => a.nextDate.localeCompare(b.nextDate)),
    loans: (input.loans ?? []).filter((l) => !l.settledAt && l.dueDate && l.dueDate <= todayKey),
    people: (input.people ?? []).filter((p) => (daysSinceTouchDue(p, todayKey) ?? -1) >= 0),
  };
}
