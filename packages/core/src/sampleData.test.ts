import { beforeEach, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { addSampleData, hasSampleData, removeSampleData } from './sampleData';
import { useCalendarStore } from './stores/useCalendarStore';
import { useGoalsStore } from './stores/useGoalsStore';
import { useMilestonesStore } from './stores/useMilestonesStore';
import { useMoneyStore } from './stores/useMoneyStore';
import { useTasksStore } from './stores/useTasksStore';

beforeEach(() => {
  const api = createFakeApi();
  api.media = { fetchWikipediaThumbnail: async () => null } as unknown as typeof api.media;
  (globalThis as unknown as { window: { api: typeof api } }).window.api = api;
  useMilestonesStore.setState({ byGoalId: {} });
  useGoalsStore.setState({ goals: [], loaded: true });
  useTasksStore.setState({ tasks: [], loaded: true });
  useCalendarStore.setState({ events: [], loaded: true });
  useMoneyStore.setState({ entries: [], wishlist: [], loaded: true });
});

it('sample data can be removed again, keeping what the user added, even inside the sample goal', async () => {
  await useTasksStore.getState().addTask({ title: 'Mine', priority: 'medium' });
  await addSampleData();
  const goalId = useGoalsStore.getState().goals[0].id;
  await useTasksStore.getState().addTask({ title: 'Mine too', priority: 'medium', linkedGoalId: goalId });
  await useMoneyStore.getState().addEntry({ amount: 5, type: 'add', date: '2026-01-01' });
  expect(await hasSampleData()).toBe(true);

  await removeSampleData();
  expect(await hasSampleData()).toBe(false);
  expect(useGoalsStore.getState().goals).toEqual([]);
  expect(useCalendarStore.getState().events).toEqual([]);
  expect(useMoneyStore.getState().entries.map((e) => e.amount)).toEqual([5]);
  const tasks = useTasksStore.getState().tasks;
  expect(tasks.map((t) => t.title).sort()).toEqual(['Mine', 'Mine too']);
  expect(tasks.every((t) => !t.linkedGoalId)).toBe(true);
});
