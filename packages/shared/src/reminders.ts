// Every reminder either app can show, worked out in one place: Windows notifications check it as the
// minutes pass, the phone hands the next weeks of it to Android.

import {
  ageAtOccurrence,
  parseLocalDate,
  toLocalDateKey,
  type Birthday,
  type CalendarEvent,
  type DoctorAppointment,
  type Goal,
  type Task,
  type TimeSlot,
  type TimeTable,
  type ToggleableSectionId,
} from './index';
import { remindersBetween } from './calendar';
import { addDaysKey, daysBetweenKeys, daysSinceTouchDue, type Bill, type Loan, type Person } from './planner';
import { tableOn } from './timegrid';

export type ReminderKind = 'events' | 'slots' | 'tasks' | 'appointments' | 'birthdays' | 'money' | 'people';

export const REMINDER_KINDS: { id: ReminderKind; label: string; hint: string; section: ToggleableSectionId }[] = [
  { id: 'events', label: 'Calendar events', hint: 'At the times chosen on each event', section: 'calendar' },
  { id: 'slots', label: 'Time Table slots', hint: 'When a slot starts', section: 'timeTable' },
  { id: 'tasks', label: 'Tasks and goals', hint: 'On the morning they are due', section: 'goals' },
  { id: 'appointments', label: 'Doctor appointments', hint: 'A day and an hour before', section: 'health' },
  { id: 'birthdays', label: 'Birthdays', hint: 'On the morning', section: 'calendar' },
  { id: 'money', label: 'Bills and loans', hint: 'As early as each bill asks; for loans the day before, on the day, and weekly until settled', section: 'money' },
  { id: 'people', label: 'Keeping in touch', hint: "When it's been longer than you wanted", section: 'people' },
];

export interface ReminderData {
  events: CalendarEvent[];
  slots: TimeSlot[];
  tables: TimeTable[];
  usualTableId: string | null;
  skippedAutoTable: string | null;
  tasks: Task[];
  goals: Goal[];
  appointments: DoctorAppointment[];
  birthdays: Birthday[];
  bills: Bill[];
  loans: Loan[];
  people: Person[];
}

export interface Notice {
  /** The same for the same reminder every time it's worked out. */
  key: string;
  kind: ReminderKind;
  title: string;
  body: string;
  at: Date;
  section: ToggleableSectionId;
  refId: string;
  /** A task can be ticked off straight from its notification. */
  isTask?: boolean;
}

const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Reminders due after `from` and up to `to`, soonest first. `hour` is when the once-a-day ones come. */
export function noticesBetween(data: ReminderData, from: Date, to: Date, on: Record<ReminderKind, boolean>, hour: number): Notice[] {
  const out: Notice[] = [];
  const add = (n: Notice) => {
    if (n.at > from && n.at <= to) out.push(n);
  };

  if (on.events) {
    for (const { key, event, start, at, minutesBefore } of remindersBetween(data.events, from, to)) {
      const day = toLocalDateKey(start) === toLocalDateKey(at) ? 'Today' : 'Tomorrow';
      const body = event.allDay ? day : minutesBefore === 0 ? 'Starting now' : `${day} at ${clock(start)}`;
      add({ key: `event:${key}`, kind: 'events', title: event.title, body, at, section: 'calendar', refId: event.id });
    }
  }

  if (on.appointments) {
    for (const a of data.appointments) {
      const start = parseLocalDate(a.appointmentAt);
      for (const [minutesBefore, day] of [[1440, 'Tomorrow'], [60, 'Today']] as const) {
        const at = new Date(start.getTime() - minutesBefore * 60_000);
        const body = `${toLocalDateKey(start) === toLocalDateKey(at) ? 'Today' : day} at ${clock(start)}${a.reason ? `: ${a.reason}` : ''}`;
        add({ key: `appointment:${a.id}:${a.appointmentAt}:${minutesBefore}`, kind: 'appointments', title: a.doctorName, body, at, section: 'health', refId: a.id });
      }
    }
  }

  for (let d = new Date(from.getFullYear(), from.getMonth(), from.getDate()); d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const day = toLocalDateKey(d);
    const morning = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour);
    const isDay = (date?: string | null) => !!date && toLocalDateKey(parseLocalDate(date)) === day;

    if (on.slots) {
      const table = tableOn(data.tables, data.usualTableId, data.skippedAutoTable, day);
      for (const s of data.slots) {
        if (s.tableId !== table || s.dayOfWeek !== d.getDay()) continue;
        const [h, m] = s.startTime.split(':').map(Number);
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
        add({ key: `slot:${s.id}:${day}`, kind: 'slots', title: s.label, body: s.notes?.trim() || `Until ${s.endTime}`, at, section: 'timeTable', refId: s.id });
      }
    }
    if (on.tasks) {
      for (const t of data.tasks) {
        if (t.status !== 'done' && isDay(t.dueDate)) {
          add({ key: `task:${t.id}:${day}`, kind: 'tasks', title: t.title, body: 'Due today', at: morning, section: 'goals', refId: t.id, isTask: true });
        }
      }
      for (const g of data.goals) {
        if (g.status === 'active' && isDay(g.targetDate)) {
          add({ key: `goal:${g.id}:${day}`, kind: 'tasks', title: g.title, body: "Today is this goal's target date", at: morning, section: 'goals', refId: g.id });
        }
      }
    }
    if (on.birthdays) {
      for (const b of data.birthdays) {
        const thisYear = new Date(d.getFullYear(), b.month - 1, b.day);
        if (toLocalDateKey(thisYear) !== day) continue;
        const age = ageAtOccurrence(b, thisYear);
        add({ key: `birthday:${b.id}:${day}`, kind: 'birthdays', title: `${b.name}'s birthday`, body: age ? `Turning ${age} today` : 'Today', at: morning, section: 'calendar', refId: b.id });
      }
    }
    if (on.money) {
      for (const b of data.bills) {
        if (!b.active) continue;
        const early = b.remindDays > 0 && addDaysKey(b.nextDate, -b.remindDays) === day;
        if (!early && b.nextDate !== day) continue;
        const body = early ? `Due in ${b.remindDays} day${b.remindDays === 1 ? '' : 's'}` : 'Due today';
        add({ key: `bill:${b.id}:${day}`, kind: 'money', title: b.name, body, at: morning, section: 'money', refId: b.id });
      }
      for (const l of data.loans) {
        if (l.settledAt || !l.dueDate) continue;
        // The day before, on the day, then once a week while it's still open.
        const late = daysBetweenKeys(l.dueDate, day);
        if (late < -1 || (late > 0 && late % 7 !== 0)) continue;
        const title = l.direction === 'lent' ? `${l.person} owes you money` : `You owe ${l.person} money`;
        const when = late < 0 ? 'Due back tomorrow' : late === 0 ? 'Due back today' : `Was due back ${late / 7 === 1 ? 'a week' : `${late / 7} weeks`} ago`;
        add({ key: `loan:${l.id}:${day}`, kind: 'money', title, body: l.notes ? `${when} · ${l.notes}` : when, at: morning, section: 'money', refId: l.id });
      }
    }
    if (on.people) {
      for (const p of data.people) {
        if (daysSinceTouchDue(p, day) !== 0) continue;
        add({ key: `person:${p.id}:${day}`, kind: 'people', title: `Get in touch with ${p.name}`, body: "It's been a while", at: morning, section: 'people', refId: p.id });
      }
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
