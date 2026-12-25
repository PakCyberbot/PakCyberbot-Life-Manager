import { describe, expect, it } from 'vitest';
import {
  autoRangeKey, datedItems, eventsToIcs, moveEventPatch, noticesBetween, occurrencesBetween, parseIcs, placeSideBySide, slotsOverlapping, tableOn, toLocalDateKey,
  type CalendarEvent, type ReminderData, type ReminderKind, type TimeSlot, type TimeTable,
} from './index';

const row = { createdAt: '', updatedAt: '', deletedAt: null };
const event = (p: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'e', title: 'Event', description: null, startAt: new Date(2026, 9, 5, 9).toISOString(), endAt: null, allDay: 0, color: 'blue',
  linkedGoalId: null, linkedTaskId: null, repeat: 'none', repeatUntil: null, skipDates: null, reminders: null, ...row, ...p,
} as CalendarEvent);
const slot = (id: string, dayOfWeek: number, startTime: string, endTime: string, tableId = 'default'): TimeSlot =>
  ({ id, tableId, dayOfWeek, startTime, endTime, label: id, notes: null, color: 'blue', ...row });
const table = (id: string, autoFrom?: string, autoTo?: string): TimeTable => ({ id, name: id, autoFrom, autoTo, ...row });

describe('side by side', () => {
  it('shares the width only among things that overlap', () => {
    const p = placeSideBySide([
      { id: 'a', start: 60, end: 120 }, { id: 'b', start: 90, end: 180 }, { id: 'c', start: 120, end: 150 }, { id: 'd', start: 200, end: 210 },
    ]);
    expect(p.get('a')).toEqual({ column: 0, columns: 2 });
    expect(p.get('b')).toEqual({ column: 1, columns: 2 });
    expect(p.get('c')).toEqual({ column: 0, columns: 2 });
    expect(p.get('d')).toEqual({ column: 0, columns: 1 });
  });
});

describe('dragging an event', () => {
  it('moves the whole repeat, with its cancelled days and last day', () => {
    const e = event({ repeat: 'weekly', repeatUntil: '2026-11-30', skipDates: '2026-10-12' });
    const third = occurrencesBetween([e], new Date(2026, 9, 18), new Date(2026, 9, 24))[0];
    const patch = moveEventPatch(e, third, new Date(2026, 9, 21, 14), new Date(2026, 9, 21, 15, 30));
    expect(new Date(patch.startAt!)).toEqual(new Date(2026, 9, 7, 14));
    expect(new Date(patch.endAt!)).toEqual(new Date(2026, 9, 7, 15, 30));
    expect(patch.skipDates).toBe('2026-10-14');
    expect(patch.repeatUntil).toBe('2026-12-02');
  });
});

describe('time slots', () => {
  it('finds overlaps past midnight and across the week, but not between routines or when just touching', () => {
    const night = slot('night', 6, '23:00', '07:00');
    const all = [night, slot('early', 0, '06:00', '08:00'), slot('late', 0, '07:00', '08:00'), slot('other', 0, '06:00', '08:00', 'holiday')];
    expect(slotsOverlapping(night, all).map((s) => s.id)).toEqual(['early']);
    expect(slotsOverlapping(all[1], all).map((s) => s.id)).toEqual(['night', 'late']);
  });
  it('switches table by date unless the user chose another', () => {
    const tables = [table('default'), table('work'), table('holiday', '2026-12-20', '2026-12-31')];
    expect(tableOn(tables, 'work', null, '2026-12-19')).toBe('work');
    expect(tableOn(tables, 'work', null, '2026-12-20')).toBe('holiday');
    expect(tableOn(tables, 'work', null, '2026-12-31')).toBe('holiday');
    expect(tableOn(tables, 'work', autoRangeKey(tables[2]), '2026-12-25')).toBe('work');
    expect(tableOn(tables, 'gone', null, '2027-01-01')).toBe('default');
  });
});

const ALL: Record<ReminderKind, boolean> = { events: true, slots: true, tasks: true, appointments: true, birthdays: true, money: true, people: true };
const empty: ReminderData = { events: [], slots: [], tables: [], usualTableId: null, skippedAutoTable: null, tasks: [], goals: [], appointments: [], birthdays: [], bills: [], loans: [], people: [] };

describe('reminders', () => {
  const from = new Date(2026, 9, 5, 0);
  const to = new Date(2026, 9, 6, 23, 59);
  it('covers tasks, birthdays, appointments, bills and the right routine', () => {
    const data = {
      ...empty,
      tables: [table('default'), table('holiday', '2026-10-06', '2026-10-06')],
      slots: [slot('work', 1, '08:00', '09:00'), slot('work2', 2, '08:00', '09:00'), slot('rest', 2, '10:00', '11:00', 'holiday')],
      tasks: [{ id: 't', title: 'Task', status: 'todo', dueDate: '2026-10-05', ...row }, { id: 'd', title: 'Done', status: 'done', dueDate: '2026-10-05', ...row }],
      birthdays: [{ id: 'b', name: 'Sam', month: 10, day: 6, year: 2000, ...row }],
      appointments: [{ id: 'a', doctorName: 'Dr', appointmentAt: new Date(2026, 9, 6, 15).toISOString(), ...row }],
      bills: [{ id: 'n', name: 'Net', active: 1, nextDate: '2026-10-08', remindDays: 3, ...row }],
    } as unknown as ReminderData;
    const got = noticesBetween(data, from, to, ALL, 9).map((n) => `${toLocalDateKey(n.at).slice(8)} ${n.at.getHours()} ${n.title}`);
    expect(got).toEqual(['05 8 work', '05 9 Task', '05 9 Net', '05 15 Dr', "06 9 Sam's birthday", '06 10 rest', '06 14 Dr']);
    expect(noticesBetween(data, from, to, { ...ALL, slots: false, tasks: false }, 9)).toHaveLength(4);
  });
  it('follows a loan from the day before until it is settled', () => {
    const loan = (id: string, more: object) => ({ id, person: 'Ali', direction: 'lent', amount: 5, date: '2026-09-01', dueDate: '2026-10-06', ...more, ...row });
    const data = { ...empty, loans: [loan('l', {}), loan('b', { direction: 'borrowed', person: 'Sara', dueDate: '2026-09-22' }), loan('s', { settledAt: '2026-10-01' }), loan('n', { dueDate: null })] } as unknown as ReminderData;
    const got = noticesBetween(data, from, new Date(2026, 9, 14), ALL, 9).map((n) => `${toLocalDateKey(n.at).slice(8)} ${n.title}: ${n.body}`);
    expect(got).toEqual([
      '05 Ali owes you money: Due back tomorrow',
      '06 Ali owes you money: Due back today',
      '06 You owe Sara money: Was due back 2 weeks ago',
      '13 Ali owes you money: Was due back a week ago',
      '13 You owe Sara money: Was due back 3 weeks ago',
    ]);
  });
  it('never gives the same reminder to two neighbouring checks', () => {
    const data = { ...empty, tables: [table('default')], slots: [slot('x', 1, '08:00', '09:00')] };
    const eight = new Date(2026, 9, 5, 8);
    expect(noticesBetween(data, from, eight, ALL, 9)).toHaveLength(1);
    expect(noticesBetween(data, eight, to, ALL, 9)).toHaveLength(0);
  });
});

describe('dated items', () => {
  it('leaves out hidden kinds, paid loans and milestones of deleted goals', () => {
    const input = {
      tasks: [{ id: 't', title: 'T', status: 'done', dueDate: '2026-10-05', ...row }],
      goals: [{ id: 'g', title: 'G', status: 'active', targetDate: '2026-10-04', ...row }],
      milestones: [{ id: 'm', goalId: 'gone', title: 'M', dueDate: '2026-10-05', ...row }],
      appointments: [], bills: [], loans: [{ id: 'l', person: 'P', dueDate: '2026-10-01', settledAt: 'x', ...row }],
    } as never;
    expect(datedItems(input).map((i) => i.id)).toEqual(['g', 't']);
    expect(datedItems(input, ['goal']).map((i) => i.id)).toEqual(['t']);
  });
});

describe('.ics files', () => {
  it('gives back exactly what was exported', () => {
    const events = [
      event({ id: '1', title: 'Lunch, with; "Ali" \\ co', description: 'Line one\nLine two — ' + 'سلام '.repeat(30).trim(), endAt: new Date(2026, 9, 5, 10).toISOString(), reminders: '10' }),
      event({ id: '2', title: 'Trip', allDay: 1, startAt: '2026-10-05', endAt: '2026-10-07', reminders: '' }),
      event({ id: '3', title: 'Class', repeat: 'weekly', repeatUntil: '2026-12-01', skipDates: '2026-10-12', reminders: '0,1440' }),
    ];
    const text = eventsToIcs(events, [{ id: 'b', name: 'Sam', month: 2, day: 3, ...row }], new Date());
    expect(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const back = parseIcs(text)!;
    expect(back.events).toHaveLength(3);
    back.events.forEach((e, i) => {
      const { id, title, description, startAt, endAt, allDay, repeat, repeatUntil, skipDates } = events[i];
      expect(e).toMatchObject({ id, title, description, startAt, endAt, allDay, repeat, repeatUntil, skipDates });
    });
    expect(back.events[0].reminders).toBe('10');
    expect(back.events[2].reminders).toBe('0,1440');
  });
  it('reads what Google Calendar writes', () => {
    const ics = (body: string) => `BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nTZID:America/New_York\r\nEND:VTIMEZONE\r\n${body}\r\nEND:VCALENDAR`;
    const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
    const r = parseIcs(ics([
      ev('UID:a@google.com', 'SUMMARY:Gym', 'DTSTART;TZID=America/New_York:20261005T090000', 'DTEND;TZID=America/New_York:20261005T100000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE'),
      ev('UID:a@google.com', 'SUMMARY:Gym late', 'RECURRENCE-ID;TZID=America/New_York:20261012T090000', 'DTSTART;TZID=America/New_York:20261012T120000'),
      ev('UID:b', 'SUMMARY:Pay', 'DTSTART;VALUE=DATE:20261005', 'RRULE:FREQ=WEEKLY;INTERVAL=2'),
      ev('UID:c', 'SUMMARY:Gone', 'STATUS:CANCELLED', 'DTSTART:20261005T090000Z'),
      ev('UID:d', 'SUMMARY:Five', 'DTSTART:20261005T090000Z', 'DURATION:PT90M', 'RRULE:FREQ=DAILY;COUNT=5'),
    ].join('\r\n')))!;
    expect(r.events.map((e) => e.title)).toEqual(['Gym', 'Gym', 'Gym late', 'Pay', 'Five']);
    expect(r.events[0].startAt).toBe('2026-10-05T13:00:00.000Z');
    expect(new Set(r.events.map((e) => e.id)).size).toBe(5);
    expect(r.events[0].skipDates).toBe(toLocalDateKey(new Date('2026-10-12T13:00:00Z')));
    expect(r.simplified).toEqual(['Pay']);
    expect(r.events[4].endAt).toBe('2026-10-05T10:30:00.000Z');
    expect(r.events[4].repeatUntil).toBe(toLocalDateKey(new Date('2026-10-09T09:00:00Z')));
    expect(parseIcs('hello')).toBeNull();
  });
});
