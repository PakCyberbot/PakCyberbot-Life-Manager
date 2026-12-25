import { create } from 'zustand';
import { newId, nowIso, type Task, type TaskLinkType } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted, showToast } from './useFeedbackStore';
import { useBooksStore } from './useBooksStore';
import { useVideosStore } from './useVideosStore';
// Two-way import with useMilestonesStore (which imports useTasksStore back) — safe under ESM live
// bindings since both sides only ever call the other's getState()/exported function from inside an
// async function body, never at module-eval time. See useMilestonesStore's syncGoalProgressForGoal
// doc comment for the full reasoning.
import { syncGoalProgressForGoal, useMilestonesStore } from './useMilestonesStore';
// Same cross-store cleanup pattern as useMilestonesStore above — only ever called via getState()
// from inside an async function body, never at module-eval time.
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';
import { useTrashStore } from './useTrashStore';

// Tasks are primarily created inside a Goal's detail view, but a task can also
// exist with no goal at all — a "quick task" (see GoalsScreen's Quick Tasks
// section) — and be assigned into a goal, or one specific milestone within
// it, at any point later. A task can optionally carry one link: a local
// file/folder path, or a reference to a Library book/video (jump-to-item in
// Library).

export interface NewTaskInput {
  title: string;
  notes?: string | null;
  dueDate?: string | null;
  priority: Task['priority'];
  linkedGoalId?: string | null;
  linkedMilestoneId?: string | null;
  linkType?: TaskLinkType | null;
  linkPath?: string | null;
  linkHostname?: string | null;
  linkTargetId?: string | null;
}

/** Re-syncs a goal's progress after a change to a milestone-linked task — a no-op if `goalId`/
 * `milestoneId` is null (goal-level and quick tasks don't affect progress). */
async function syncMilestoneProgressIfNeeded(goalId: string | null | undefined, milestoneId: string | null | undefined) {
  if (!goalId || !milestoneId) return;
  const milestones = useMilestonesStore.getState().byGoalId[goalId] ?? [];
  await syncGoalProgressForGoal(goalId, milestones);
}

/** Clears a Book/Video's goal-tone `category` badge (see structure.md's Goals/Tasks section) once the
 * task that set it is gone or relinked elsewhere — but only if no *other* task still references that
 * same target, since `category` is a single shared value. `remainingTasks` should already exclude (or
 * reflect the post-change state of) the task being removed/edited. */
async function clearStaleLibraryBadge(
  oldLinkType: TaskLinkType | null | undefined,
  oldLinkTargetId: string | null | undefined,
  newLinkType: TaskLinkType | null | undefined,
  newLinkTargetId: string | null | undefined,
  remainingTasks: Task[]
) {
  if (!oldLinkTargetId) return;
  if (oldLinkType !== 'book' && oldLinkType !== 'video') return;
  if (oldLinkType === newLinkType && oldLinkTargetId === newLinkTargetId) return; // unchanged, nothing to clear

  const stillReferenced = remainingTasks.some((t) => t.linkType === oldLinkType && t.linkTargetId === oldLinkTargetId);
  if (stillReferenced) return;

  if (oldLinkType === 'book') {
    await useBooksStore.getState().updateBook(oldLinkTargetId, { category: null });
  } else {
    await useVideosStore.getState().updateVideo(oldLinkTargetId, { category: null });
  }
}

interface TasksState {
  tasks: Task[];
  loading: boolean;
  loaded: boolean;
  fetchTasks: () => Promise<void>;
  addTask: (input: NewTaskInput) => Promise<Task>;
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>;
  setStatus: (id: string, status: Task['status']) => Promise<void>;
  removeTask: (id: string) => Promise<void>;
  /** Deletes several tasks with one message, whose Undo brings them all back. */
  removeTasks: (ids: string[]) => Promise<void>;
  /** Files an existing task (quick task, or one under a different goal/milestone) into a goal and,
   * optionally, one specific milestone within it — pass `linkedMilestoneId: null` for goal-level. */
  assignTask: (id: string, target: { linkedGoalId: string | null; linkedMilestoneId?: string | null }) => Promise<void>;
  /** Pins/unpins a goal/milestone task to the Goals screen's "Assigned Tasks" watchlist. */
  pinToAssignedWatchlist: (id: string) => Promise<void>;
  unpinFromAssignedWatchlist: (id: string) => Promise<void>;
}

export const useTasksStore = create<TasksState>((set, get) => {
  async function deleteOne(id: string) {
    const removed = get().tasks.find((t) => t.id === id);
    await getApi().db.remove('tasks', id);
    const remaining = get().tasks.filter((t) => t.id !== id);
    set({ tasks: remaining });
    if (!removed) return;
    await clearStaleLibraryBadge(removed.linkType, removed.linkTargetId, null, null, remaining);
    await syncMilestoneProgressIfNeeded(removed.linkedGoalId, removed.linkedMilestoneId);
    await useTaskSlotLinksStore.getState().removeLinksForTask(id);
  }

  return {
  tasks: [],
  loading: false,
  loaded: false,

  async fetchTasks() {
    set({ loading: true });
    const tasks = await getApi().db.list<Task>('tasks');
    set({ tasks, loading: false, loaded: true });
  },

  async addTask(input) {
    const task: Task = {
      id: newId(),
      title: input.title,
      notes: input.notes ?? null,
      dueDate: input.dueDate ?? null,
      priority: input.priority,
      status: 'todo',
      linkedGoalId: input.linkedGoalId ?? null,
      linkedMilestoneId: input.linkedMilestoneId ?? null,
      linkType: input.linkType ?? null,
      linkPath: input.linkPath ?? null,
      linkHostname: input.linkHostname ?? null,
      linkTargetId: input.linkTargetId ?? null,
      assignedWatchlist: 0,
      completedAt: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('tasks', task);
    set({ tasks: [task, ...get().tasks] });
    await syncMilestoneProgressIfNeeded(task.linkedGoalId, task.linkedMilestoneId);
    return task;
  },

  async updateTask(id, patch) {
    const before = get().tasks.find((t) => t.id === id);
    const updatedAt = nowIso();
    if (patch.status && patch.status !== before?.status) {
      patch = { ...patch, completedAt: patch.status === 'done' ? updatedAt : null };
    }
    await getApi().db.update('tasks', id, { ...patch, updatedAt });
    const nextTasks = get().tasks.map((t) => (t.id === id ? { ...t, ...patch, updatedAt } : t));
    set({ tasks: nextTasks });
    const after = nextTasks.find((t) => t.id === id);

    if (before && ('linkType' in patch || 'linkTargetId' in patch)) {
      await clearStaleLibraryBadge(before.linkType, before.linkTargetId, after?.linkType, after?.linkTargetId, nextTasks);
    }

    // Any status/goal/milestone change can affect either the old milestone's goal, the new one, or
    // both (a reassignment moves a completed checkbox from one goal's tally to another's).
    if (before) await syncMilestoneProgressIfNeeded(before.linkedGoalId, before.linkedMilestoneId);
    if (after && (after.linkedGoalId !== before?.linkedGoalId || after.linkedMilestoneId !== before?.linkedMilestoneId)) {
      await syncMilestoneProgressIfNeeded(after.linkedGoalId, after.linkedMilestoneId);
    }
  },

  async setStatus(id, status) {
    await get().updateTask(id, { status });
  },

  async removeTask(id) {
    const removed = get().tasks.find((t) => t.id === id);
    await deleteOne(id);
    if (removed) announceDeleted('tasks', id, removed.title);
  },

  async removeTasks(ids) {
    if (ids.length === 1) return get().removeTask(ids[0]);
    for (const id of ids) await deleteOne(id);
    if (ids.length === 0) return;
    showToast(`Deleted ${ids.length} tasks`, {
      durationMs: 8000,
      actionLabel: 'Undo',
      onAction: async () => {
        for (const id of ids) await useTrashStore.getState().restore('tasks', id);
      },
    });
  },

  async assignTask(id, target) {
    await get().updateTask(id, { linkedGoalId: target.linkedGoalId, linkedMilestoneId: target.linkedMilestoneId ?? null });
  },

  async pinToAssignedWatchlist(id) {
    await get().updateTask(id, { assignedWatchlist: 1 });
  },

  async unpinFromAssignedWatchlist(id) {
    await get().updateTask(id, { assignedWatchlist: 0 });
    // Unpinning drops it from the watchlist entirely, so any Time Table slot links it had no
    // longer make sense to keep around — they'd otherwise linger invisibly (no watchlist row left
    // to manage them from) until the task was deleted outright.
    await useTaskSlotLinksStore.getState().removeLinksForTask(id);
  },
  };
});
