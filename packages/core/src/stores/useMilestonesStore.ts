import { create } from 'zustand';
import { newId, nowIso, type Milestone } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';
import { useGoalsStore } from './useGoalsStore';
import { useTasksStore } from './useTasksStore';

interface MilestonesState {
  byGoalId: Record<string, Milestone[]>;
  fetchForGoal: (goalId: string) => Promise<void>;
  /** Every goal's milestones in one go. */
  fetchAll: () => Promise<void>;
  addMilestone: (goalId: string, title: string, dueDate?: string | null) => Promise<void>;
  toggleMilestone: (goalId: string, id: string) => Promise<void>;
  updateMilestone: (goalId: string, id: string, patch: Partial<Pick<Milestone, 'title' | 'dueDate'>>) => Promise<void>;
  /** Moves a milestone to `toIndex` in its goal's list. */
  moveMilestone: (goalId: string, id: string, toIndex: number) => Promise<void>;
  removeMilestone: (goalId: string, id: string) => Promise<void>;
}

/** By position, with ones from before reordering existed first, oldest to newest. */
export function sortMilestones(milestones: Milestone[]): Milestone[] {
  return [...milestones].sort(
    (a, b) => (a.position ?? -1) - (b.position ?? -1) || a.createdAt.localeCompare(b.createdAt)
  );
}

/** Once a goal has milestones and/or milestone-linked tasks, its progress is derived from them
 * (completed units / total units) rather than set by hand. A "unit" is either a milestone or a task
 * nested under one (see Task.linkedMilestoneId) — both get an equal-weight checkbox. Called after
 * every milestone add/toggle/remove, and by useTasksStore after any create/status-change/removal/
 * reassignment touching a milestone-linked task (see that file — this creates a two-way import
 * between useMilestonesStore and useTasksStore, safe under ESM live bindings since both sides only
 * ever call the other's `getState()`/exported function from inside an async function body, never at
 * module-eval time). A goal with zero of either unit is left alone; its progress stays whatever the
 * user set manually. */
export async function syncGoalProgressForGoal(goalId: string, milestones: Milestone[]) {
  const milestoneTasks = useTasksStore.getState().tasks.filter((t) => t.linkedGoalId === goalId && t.linkedMilestoneId);
  const totalUnits = milestones.length + milestoneTasks.length;
  if (totalUnits === 0) return;
  const completedUnits = milestones.filter((m) => m.completed).length + milestoneTasks.filter((t) => t.status === 'done').length;
  const progressPct = Math.round((completedUnits / totalUnits) * 100);
  await useGoalsStore.getState().updateGoal(goalId, { progressPct });
}

export const useMilestonesStore = create<MilestonesState>((set, get) => ({
  byGoalId: {},

  async fetchForGoal(goalId) {
    const milestones = await getApi().db.list<Milestone>('milestones', { goalId });
    set({ byGoalId: { ...get().byGoalId, [goalId]: sortMilestones(milestones) } });
  },

  async fetchAll() {
    const byGoalId: Record<string, Milestone[]> = Object.fromEntries(Object.keys(get().byGoalId).map((id) => [id, []]));
    for (const m of sortMilestones(await getApi().db.list<Milestone>('milestones'))) (byGoalId[m.goalId] ??= []).push(m);
    set({ byGoalId });
  },

  async addMilestone(goalId, title, dueDate) {
    const existing = get().byGoalId[goalId] ?? [];
    const milestone: Milestone = {
      id: newId(),
      goalId,
      title,
      dueDate: dueDate ?? null,
      completed: 0,
      position: Math.max(existing.length - 1, ...existing.map((m) => m.position ?? -1)) + 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('milestones', milestone);
    const next = [...existing, milestone];
    set({ byGoalId: { ...get().byGoalId, [goalId]: next } });
    await syncGoalProgressForGoal(goalId, next);
  },

  async toggleMilestone(goalId, id) {
    const existing = get().byGoalId[goalId] ?? [];
    const target = existing.find((m) => m.id === id);
    if (!target) return;
    const completed = target.completed ? 0 : 1;
    const updatedAt = nowIso();
    await getApi().db.update('milestones', id, { completed, updatedAt });
    const next = existing.map((m) => (m.id === id ? { ...m, completed, updatedAt } : m));
    set({ byGoalId: { ...get().byGoalId, [goalId]: next } });
    await syncGoalProgressForGoal(goalId, next);
  },

  async updateMilestone(goalId, id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('milestones', id, { ...patch, updatedAt });
    const next = (get().byGoalId[goalId] ?? []).map((m) => (m.id === id ? { ...m, ...patch, updatedAt } : m));
    set({ byGoalId: { ...get().byGoalId, [goalId]: next } });
  },

  async moveMilestone(goalId, id, toIndex) {
    const existing = get().byGoalId[goalId] ?? [];
    const moved = existing.find((m) => m.id === id);
    if (!moved || existing[toIndex]?.id === id) return;
    const order = existing.filter((m) => m.id !== id);
    order.splice(toIndex, 0, moved);
    const updatedAt = nowIso();
    const changed = order.filter((m, i) => m.position !== i).map((m) => m.id);
    const next = order.map((m, i) => (m.position === i ? m : { ...m, position: i, updatedAt }));
    set({ byGoalId: { ...get().byGoalId, [goalId]: next } });
    for (const m of next) {
      if (changed.includes(m.id)) await getApi().db.update('milestones', m.id, { position: m.position, updatedAt });
    }
  },

  async removeMilestone(goalId, id) {
    const existing = get().byGoalId[goalId] ?? [];
    await getApi().db.remove('milestones', id);
    // Its tasks stay in the goal. Left pointing at the deleted milestone, they'd show up nowhere.
    const strandedIds = useTasksStore.getState().tasks.filter((t) => t.linkedMilestoneId === id).map((t) => t.id);
    for (const taskId of strandedIds) await useTasksStore.getState().updateTask(taskId, { linkedMilestoneId: null });
    announceDeleted('milestones', id, existing.find((m) => m.id === id)?.title ?? 'milestone', async () => {
      for (const taskId of strandedIds) await useTasksStore.getState().updateTask(taskId, { linkedMilestoneId: id });
    });
    const next = existing.filter((m) => m.id !== id);
    set({ byGoalId: { ...get().byGoalId, [goalId]: next } });
    await syncGoalProgressForGoal(goalId, next);
  },
}));
