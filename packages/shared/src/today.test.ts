import { describe, expect, it } from 'vitest';
import { buildToday, slotsNow, type TimeSlot, type TodayInput } from './index';

// 2026-03-11 is a Wednesday (3).
const at = (h: number, m = 0, d = 11) => new Date(2026, 2, d, h, m);
const slot = (label: string, dayOfWeek: number, startTime: string, endTime: string) => ({ id: label, label, dayOfWeek, startTime, endTime }) as TimeSlot;
const empty: TodayInput = { tasks: [], goals: [], milestones: [], events: [], birthdays: [], exercises: [], appointments: [], slots: [] };
const as = <T,>(v: unknown) => v as T;

describe('slotsNow', () => {
  it('finds the running slot and the next one', () => {
    const { currentSlot, nextSlot } = slotsNow([slot('Work', 3, '09:00', '11:00'), slot('Gym', 3, '17:00', '18:00')], at(10));
    expect(currentSlot).toMatchObject({ slot: { label: 'Work' }, minutesLeft: 60 });
    expect(nextSlot).toMatchObject({ slot: { label: 'Gym' }, minutesUntil: 420 });
  });
  it('a slot that crosses midnight is still running the next morning', () => {
    expect(slotsNow([slot('Night shift', 2, '22:00', '06:00')], at(5)).currentSlot).toMatchObject({ minutesLeft: 60 });
  });
  it('Saturday night runs into Sunday, across the end of the week', () => {
    expect(slotsNow([slot('Sleep', 6, '23:00', '07:00')], at(1, 0, 15)).currentSlot).toMatchObject({ minutesLeft: 360 });
  });
  it('after the last slot of the day, next is tomorrow’s first', () => {
    const { currentSlot, nextSlot } = slotsNow([slot('Work', 3, '09:00', '11:00'), slot('Run', 4, '06:00', '07:00')], at(22));
    expect(currentSlot).toBeNull();
    expect(nextSlot).toMatchObject({ slot: { label: 'Run' }, minutesUntil: 480 });
  });
  it('the only slot, once over, comes round again next week', () => {
    expect(slotsNow([slot('Work', 3, '09:00', '11:00')], at(12)).nextSlot).toMatchObject({ minutesUntil: 7 * 1440 - 180 });
  });
});

describe('buildToday', () => {
  it('splits due work into overdue and today, leaving out finished and future items', () => {
    const today = buildToday(
      {
        ...empty,
        tasks: as([
          { id: 'late', title: 'late', dueDate: '2026-03-01', status: 'todo' },
          { id: 'now', title: 'now', dueDate: '2026-03-11', status: 'in-progress' },
          { id: 'done', title: 'done', dueDate: '2026-03-01', status: 'done' },
          { id: 'later', title: 'later', dueDate: '2026-03-12', status: 'todo' },
        ]),
        goals: as([
          { id: 'g', title: 'goal', targetDate: '2026-03-02', status: 'active' },
          { id: 'p', title: 'paused', targetDate: '2026-03-02', status: 'paused' },
        ]),
        milestones: as([
          { id: 'm', goalId: 'g', title: 'step', dueDate: '2026-03-11', completed: 0 },
          { id: 'm2', goalId: 'p', title: 'of a paused goal', dueDate: '2026-03-01', completed: 0 },
        ]),
      },
      at(23, 30)
    );
    expect(today.overdue.map((d) => d.id)).toEqual(['late', 'g']);
    expect(today.dueToday.map((d) => d.id)).toEqual(['now', 'm']);
  });

  it("shows today's exercises, birthdays with age, and appointments", () => {
    const today = buildToday(
      {
        ...empty,
        exercises: as([{ id: 'yes', daysOfWeek: '1,3' }, { id: 'no', daysOfWeek: '2' }]),
        birthdays: as([{ id: 'b', month: 3, day: 11, year: 2000 }, { id: 'x', month: 3, day: 12 }]),
        appointments: as([{ id: 'a', appointmentAt: at(16).toISOString() }, { id: 'z', appointmentAt: at(16, 0, 12).toISOString() }]),
      },
      at(9)
    );
    expect(today.exercises.map((e) => e.id)).toEqual(['yes']);
    expect(today.birthdays).toMatchObject([{ birthday: { id: 'b' }, age: 26 }]);
    expect(today.appointments.map((a) => a.id)).toEqual(['a']);
  });
});
