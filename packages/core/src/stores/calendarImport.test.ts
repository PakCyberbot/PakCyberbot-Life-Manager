import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { addDaysKey, toLocalDateKey, type ImportedEvent } from '@life-manager/shared';
import { useCalendarStore } from './useCalendarStore';
import { useTimeTableStore } from './useTimeTableStore';

beforeEach(() => {
  (globalThis as unknown as { window: unknown }).window = { api: createFakeApi() };
});

const item = (id: string, title: string): ImportedEvent => ({
  id, title, description: null, startAt: '2026-10-05', endAt: null, allDay: 1, repeat: 'none', repeatUntil: null, skipDates: null,
});

describe('importing a calendar file', () => {
  it('updates on a second import, keeps the chosen colour, and takes deleted events out of Trash', async () => {
    const store = useCalendarStore.getState();
    expect(await store.importEvents([item('a', 'One'), item('b', 'Two')])).toEqual({ added: 2, updated: 0 });
    await store.updateEvent('a', { color: 'rose' });
    await store.removeEvent('b');
    expect(await store.importEvents([item('a', 'One, moved'), item('b', 'Two')])).toEqual({ added: 0, updated: 2 });
    const events = useCalendarStore.getState().events;
    expect(events).toHaveLength(2);
    expect(events.find((e) => e.id === 'a')).toMatchObject({ title: 'One, moved', color: 'rose' });
  });
});

describe('a routine with dates', () => {
  it('switches itself on, gives way to the user, and leaves the usual one in place', async () => {
    const store = useTimeTableStore.getState();
    await store.fetchAll();
    const holiday = await store.createTable('Holiday');
    const work = await store.createTable('Work');
    await store.setActiveTable(work.id);
    const today = toLocalDateKey(new Date());
    const active = () => useTimeTableStore.getState().activeTableId;
    await store.setTableDates(holiday.id, { from: today, to: addDaysKey(today, 3) });
    expect(active()).toBe(holiday.id);
    await store.setActiveTable(work.id);
    expect(active()).toBe(work.id);
    await store.fetchAll();
    expect(active()).toBe(work.id);
    await store.setActiveTable(holiday.id);
    expect(active()).toBe(holiday.id);
    await store.setTableDates(holiday.id, null);
    expect(active()).toBe(work.id);
  });
});
