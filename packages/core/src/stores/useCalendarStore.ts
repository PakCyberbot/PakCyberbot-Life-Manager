import { create } from 'zustand';
import { newId, nowIso, skippedDates, type CalendarEvent, type EventRepeat, type ImportedEvent } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

export interface NewEventInput {
  title: string;
  description?: string | null;
  startAt: string;
  endAt?: string | null;
  allDay: boolean;
  color: string;
  repeat?: EventRepeat;
  repeatUntil?: string | null;
  reminders?: string | null;
}

interface CalendarState {
  events: CalendarEvent[];
  loading: boolean;
  loaded: boolean;
  fetchEvents: () => Promise<void>;
  addEvent: (input: NewEventInput) => Promise<void>;
  updateEvent: (id: string, patch: Partial<CalendarEvent>) => Promise<void>;
  removeEvent: (id: string) => Promise<void>;
  /** Adds events read from a calendar file, or updates the ones that came from it before. */
  importEvents: (list: ImportedEvent[]) => Promise<{ added: number; updated: number }>;
  /** Cancels one day (local YYYY-MM-DD) of a repeating event and keeps the rest. */
  skipOccurrence: (id: string, day: string) => Promise<void>;
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  events: [],
  loading: false,
  loaded: false,

  async fetchEvents() {
    set({ loading: true });
    const events = await getApi().db.list<CalendarEvent>('events');
    set({ events, loading: false, loaded: true });
  },

  async addEvent(input) {
    const event: CalendarEvent = {
      id: newId(),
      title: input.title,
      description: input.description ?? null,
      startAt: input.startAt,
      endAt: input.endAt ?? null,
      allDay: input.allDay ? 1 : 0,
      color: input.color,
      linkedGoalId: null,
      linkedTaskId: null,
      repeat: input.repeat ?? 'none',
      repeatUntil: input.repeatUntil ?? null,
      skipDates: null,
      reminders: input.reminders ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('events', event);
    set({ events: [event, ...get().events] });
  },

  async updateEvent(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('events', id, { ...patch, updatedAt });
    set({ events: get().events.map((e) => (e.id === id ? { ...e, ...patch, updatedAt } : e)) });
  },

  async removeEvent(id) {
    const removed = get().events.find((e) => e.id === id);
    await getApi().db.remove('events', id);
    if (removed) announceDeleted('events', id, removed.title);
    set({ events: get().events.filter((e) => e.id !== id) });
  },

  async importEvents(list) {
    const { db } = getApi();
    const trashed = new Set((await db.listDeleted<CalendarEvent>('events')).map((e) => e.id));
    const known = new Set((await db.list<CalendarEvent>('events')).map((e) => e.id));
    let updated = 0;
    for (const item of list) {
      const updatedAt = nowIso();
      if (trashed.delete(item.id)) {
        await db.restore('events', item.id);
        known.add(item.id);
      }
      if (known.has(item.id)) {
        await db.update('events', item.id, { ...item, updatedAt });
        updated++;
      } else {
        const row: CalendarEvent = { color: 'blue', linkedGoalId: null, linkedTaskId: null, reminders: null, ...item, createdAt: updatedAt, updatedAt, deletedAt: null };
        await db.create('events', row);
        known.add(item.id);
      }
    }
    await get().fetchEvents();
    return { added: list.length - updated, updated };
  },

  async skipOccurrence(id, day) {
    const event = get().events.find((e) => e.id === id);
    if (event) await get().updateEvent(id, { skipDates: [...new Set([...skippedDates(event), day])].join(',') });
  },
}));
