import { create } from 'zustand';
import { newId, nowIso, type Goal, type Milestone, type Task } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted, celebrate } from './useFeedbackStore';
// Two-way import with useTasksStore (through useMilestonesStore): only ever used inside functions.
import { useTasksStore } from './useTasksStore';

export interface NewGoalInput {
  title: string;
  description?: string | null;
  category?: string | null;
  type: Goal['type'];
  targetDate?: string | null;
  areaId?: string | null;
}

interface GoalsState {
  goals: Goal[];
  loading: boolean;
  loaded: boolean;
  fetchGoals: () => Promise<void>;
  addGoal: (input: NewGoalInput) => Promise<Goal>;
  updateGoal: (id: string, patch: Partial<Goal>) => Promise<void>;
  /** Milestones go with the goal. Its tasks either go too, or become quick tasks. */
  removeGoal: (id: string, tasks: 'delete' | 'keep') => Promise<void>;
}

export const useGoalsStore = create<GoalsState>((set, get) => ({
  goals: [],
  loading: false,
  loaded: false,

  async fetchGoals() {
    set({ loading: true });
    const goals = await getApi().db.list<Goal>('goals');
    set({ goals, loading: false, loaded: true });
  },

  async addGoal(input) {
    const goal: Goal = {
      id: newId(),
      title: input.title,
      description: input.description ?? null,
      category: input.category ?? null,
      type: input.type,
      targetDate: input.targetDate ?? null,
      areaId: input.areaId ?? null,
      completedAt: null,
      status: 'active',
      progressPct: 0,
      imageUrl: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('goals', goal);
    set({ goals: [goal, ...get().goals] });

    // Non-blocking enrichment, same pattern as Entertainment's poster lookup — the goal shows up
    // immediately, an image patches in a moment later if Wikipedia has a real match for the title.
    // Personal/abstract goal titles often won't match anything; that's fine, not an error, and the
    // user can remove/replace it manually either way.
    getApi()
      .media.fetchWikipediaThumbnail(goal.title, '')
      .then((imageUrl) => {
        if (imageUrl) void get().updateGoal(goal.id, { imageUrl });
      })
      .catch(() => {});

    return goal;
  },

  async updateGoal(id, patch) {
    const before = get().goals.find((g) => g.id === id);
    const justFinished = !!before && patch.status === 'completed' && before.status !== 'completed';
    const updatedAt = nowIso();
    if (patch.status && patch.status !== before?.status) patch = { ...patch, completedAt: patch.status === 'completed' ? updatedAt : null };
    await getApi().db.update('goals', id, { ...patch, updatedAt });
    set({ goals: get().goals.map((g) => (g.id === id ? { ...g, ...patch, updatedAt } : g)) });
    if (justFinished) celebrate(`Goal finished: ${before.title}`);
  },

  async removeGoal(id, taskChoice) {
    const goal = get().goals.find((g) => g.id === id);
    const { db } = getApi();
    const [milestones, tasks] = await Promise.all([
      db.list<Milestone>('milestones', { goalId: id }),
      db.list<Task>('tasks', { linkedGoalId: id }),
    ]);
    const updatedAt = nowIso();
    if (taskChoice === 'delete') await Promise.all(tasks.map((t) => db.remove('tasks', t.id)));
    else {
      const detached = { linkedGoalId: null, linkedMilestoneId: null, assignedWatchlist: 0, updatedAt };
      await Promise.all(tasks.map((t) => db.update('tasks', t.id, detached)));
    }
    await Promise.all(milestones.map((m) => db.remove('milestones', m.id)));
    await db.remove('goals', id);
    if (useTasksStore.getState().loaded) await useTasksStore.getState().fetchTasks();

    announceDeleted('goals', id, goal?.title ?? 'goal', async () => {
      if (taskChoice === 'delete') return; // they came back from Trash with the goal
      for (const { id: taskId, linkedGoalId, linkedMilestoneId, assignedWatchlist } of tasks) {
        await useTasksStore.getState().updateTask(taskId, { linkedGoalId, linkedMilestoneId, assignedWatchlist });
      }
    });
    set({ goals: get().goals.filter((g) => g.id !== id) });
  },
}));
