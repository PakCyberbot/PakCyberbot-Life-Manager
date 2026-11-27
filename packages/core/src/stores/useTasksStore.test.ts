import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useTasksStore } from './useTasksStore';
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';
import { useMilestonesStore } from './useMilestonesStore';

beforeEach(() => {
  (globalThis as unknown as { window: { api: ReturnType<typeof createFakeApi> } }).window.api = createFakeApi();
  useTasksStore.setState({ tasks: [], loading: false, loaded: false });
  useTaskSlotLinksStore.setState({ links: [], loading: false, loaded: false });
  useMilestonesStore.setState({ byGoalId: {} });
});

describe('useTasksStore — Assigned Tasks watchlist', () => {
  it('a new task starts off the watchlist (assignedWatchlist: 0)', async () => {
    const task = await useTasksStore.getState().addTask({ title: 'Write landing page copy', priority: 'medium', linkedGoalId: 'goal-1' });
    expect(task.assignedWatchlist).toBe(0);
  });

  it('pinToAssignedWatchlist sets assignedWatchlist to 1', async () => {
    const task = await useTasksStore.getState().addTask({ title: 'Ship MVP', priority: 'high', linkedGoalId: 'goal-1' });

    await useTasksStore.getState().pinToAssignedWatchlist(task.id);

    expect(useTasksStore.getState().tasks.find((t) => t.id === task.id)!.assignedWatchlist).toBe(1);
  });

  it('unpinFromAssignedWatchlist clears the flag and removes any Time Table slot links it had', async () => {
    const task = await useTasksStore.getState().addTask({ title: 'Deep work', priority: 'medium', linkedGoalId: 'goal-1' });
    await useTasksStore.getState().pinToAssignedWatchlist(task.id);
    await useTaskSlotLinksStore.getState().linkTaskToSlot(task.id, 'slot-monday-9am');

    await useTasksStore.getState().unpinFromAssignedWatchlist(task.id);

    expect(useTasksStore.getState().tasks.find((t) => t.id === task.id)!.assignedWatchlist).toBe(0);
    expect(useTaskSlotLinksStore.getState().links).toHaveLength(0);
  });
});

describe('useTasksStore — removeTask cleans up its Time Table slot links', () => {
  it('deleting a pinned, slot-linked task removes its slot links too, not just the task', async () => {
    const task = await useTasksStore.getState().addTask({ title: 'Book flight tickets', priority: 'low', linkedGoalId: 'goal-1' });
    await useTasksStore.getState().pinToAssignedWatchlist(task.id);
    await useTaskSlotLinksStore.getState().linkTaskToSlot(task.id, 'slot-monday-9am');
    await useTaskSlotLinksStore.getState().linkTaskToSlot(task.id, 'slot-tuesday-9am');

    await useTasksStore.getState().removeTask(task.id);

    expect(useTasksStore.getState().tasks).toHaveLength(0);
    expect(useTaskSlotLinksStore.getState().links).toHaveLength(0);
  });

  it('deleting one task never touches another task\'s slot links', async () => {
    const taskA = await useTasksStore.getState().addTask({ title: 'Task A', priority: 'medium', linkedGoalId: 'goal-1' });
    const taskB = await useTasksStore.getState().addTask({ title: 'Task B', priority: 'medium', linkedGoalId: 'goal-1' });
    await useTaskSlotLinksStore.getState().linkTaskToSlot(taskA.id, 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot(taskB.id, 'slot-2');

    await useTasksStore.getState().removeTask(taskA.id);

    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].taskId).toBe(taskB.id);
  });
});
