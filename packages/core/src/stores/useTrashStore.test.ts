import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useFeedbackStore } from './useFeedbackStore';
import { useGoalsStore } from './useGoalsStore';
import { useMilestonesStore } from './useMilestonesStore';
import { useMoneyStore } from './useMoneyStore';
import { useTasksStore } from './useTasksStore';
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';
import { useTrashStore } from './useTrashStore';

const goals = () => useGoalsStore.getState();
const tasks = () => useTasksStore.getState();
const milestones = () => useMilestonesStore.getState();
const trash = () => useTrashStore.getState();

beforeEach(() => {
  const api = createFakeApi();
  api.media = { ...api.media, fetchWikipediaThumbnail: async () => null };
  (globalThis as unknown as { window: { api: typeof api } }).window.api = api;
  useGoalsStore.setState({ goals: [], loaded: true });
  useTasksStore.setState({ tasks: [], loaded: true });
  useTaskSlotLinksStore.setState({ links: [], loaded: true });
  useMilestonesStore.setState({ byGoalId: {} });
  useMoneyStore.setState({ entries: [], wishlist: [], loaded: true });
  useTrashStore.setState({ items: [] });
  useFeedbackStore.setState({ toasts: [] });
});

/** What pressing Undo on the newest message does. */
async function undo() {
  const { undo: target } = useFeedbackStore.getState().toasts.at(-1)!;
  await trash().restore(target!.table, target!.id);
  await target!.afterRestore?.();
}

async function goalWithWork() {
  const goal = await goals().addGoal({ title: 'Learn Arabic', type: 'long-term' });
  await milestones().addMilestone(goal.id, 'Alphabet');
  const milestoneId = milestones().byGoalId[goal.id][0].id;
  const nested = await tasks().addTask({ title: 'Write letters', priority: 'low', linkedGoalId: goal.id, linkedMilestoneId: milestoneId });
  const direct = await tasks().addTask({ title: 'Buy a book', priority: 'low', linkedGoalId: goal.id });
  return { goal, milestoneId, nested, direct };
}

describe('deleting a goal', () => {
  it("'delete' trashes its tasks and milestones as one item, and undo brings everything back", async () => {
    const { goal, nested } = await goalWithWork();
    await goals().removeGoal(goal.id, 'delete');
    expect(tasks().tasks).toEqual([]);

    await trash().fetchTrash();
    expect(trash().items.map((i) => [i.kind, i.label, i.childCount])).toEqual([['Goal', 'Learn Arabic', 3]]);

    await undo();
    expect(goals().goals.map((g) => g.id)).toEqual([goal.id]);
    expect(tasks().tasks).toHaveLength(2);
    expect(tasks().tasks.find((t) => t.id === nested.id)!.linkedMilestoneId).toBe(nested.linkedMilestoneId);
    expect(milestones().byGoalId[goal.id]).toHaveLength(1);
  });

  it("'keep' turns its tasks into quick tasks, and undo files them again", async () => {
    const { goal, nested, milestoneId } = await goalWithWork();
    await goals().removeGoal(goal.id, 'keep');
    expect(tasks().tasks.map((t) => [t.linkedGoalId, t.linkedMilestoneId])).toEqual([[null, null], [null, null]]);

    await undo();
    expect(tasks().tasks.find((t) => t.id === nested.id)).toMatchObject({ linkedGoalId: goal.id, linkedMilestoneId: milestoneId });
  });
});

describe('restoring', () => {
  it('detaches a task from a goal that is still deleted, so it is visible again', async () => {
    const { goal, direct } = await goalWithWork();
    await tasks().removeTask(direct.id);
    await goals().removeGoal(goal.id, 'keep');
    await trash().restore('tasks', direct.id);
    expect(tasks().tasks.find((t) => t.id === direct.id)!.linkedGoalId).toBeNull();
  });

  it('deleting a milestone leaves its tasks in the goal', async () => {
    const { goal, milestoneId, nested } = await goalWithWork();
    await milestones().removeMilestone(goal.id, milestoneId);
    expect(tasks().tasks.find((t) => t.id === nested.id)).toMatchObject({ linkedGoalId: goal.id, linkedMilestoneId: null });
    await undo();
    expect(tasks().tasks.find((t) => t.id === nested.id)!.linkedMilestoneId).toBe(milestoneId);
  });
});

describe('cost of an already bought wishlist item', () => {
  const edit = (estimatedCost: number | null) =>
    useMoneyStore.getState().editWishlistItem(useMoneyStore.getState().wishlist[0].id, {
      title: 'Laptop',
      category: 'purchase',
      priority: 'need',
      estimatedCost,
    });
  const amounts = () => useMoneyStore.getState().entries.map((e) => e.amount);

  it('adding, changing and clearing it always updates the expense', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'Laptop', category: 'purchase', priority: 'need' });
    await useMoneyStore.getState().setWishlistStatus(useMoneyStore.getState().wishlist[0].id, 'done');
    expect(amounts()).toEqual([]);
    await edit(900);
    expect(amounts()).toEqual([900]);
    await edit(750);
    expect(amounts()).toEqual([750]);
    await edit(null);
    expect(amounts()).toEqual([]);
    expect(useMoneyStore.getState().wishlist[0].purchaseEntryId).toBeNull();
  });
});
