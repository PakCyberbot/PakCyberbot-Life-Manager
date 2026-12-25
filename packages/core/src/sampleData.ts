import { toLocalDateKey } from '@life-manager/shared';
import { getApi } from './api';
import { useCalendarStore } from './stores/useCalendarStore';
import { useGoalsStore } from './stores/useGoalsStore';
import { useMilestonesStore } from './stores/useMilestonesStore';
import { useMoneyStore } from './stores/useMoneyStore';
import { useTasksStore } from './stores/useTasksStore';

const KEY = 'sampleData';

interface SampleIds {
  goals: string[];
  tasks: string[];
  events: string[];
  entries: string[];
}

/** A few believable rows for trying the app out. What was added is remembered so it can be taken
 * away again without touching anything the user made. */
export async function addSampleData(now = new Date()): Promise<void> {
  const day = (offset: number, hour = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hour);
  const key = (offset: number) => toLocalDateKey(day(offset));
  const ids: SampleIds = { goals: [], tasks: [], events: [], entries: [] };

  const goal = await useGoalsStore.getState().addGoal({ title: 'Learn Spanish', description: 'Hold a ten-minute conversation.', category: 'Learning', type: 'long-term', targetDate: key(90) });
  ids.goals.push(goal.id);
  for (const [title, due] of [['Learn 300 common words', 14], ['Finish a beginner course', 45], ['First conversation', 80]] as const) {
    await useMilestonesStore.getState().addMilestone(goal.id, title, key(due));
  }
  const { addTask } = useTasksStore.getState();
  ids.tasks.push(
    (await addTask({ title: 'Practise 20 words', linkedGoalId: goal.id, dueDate: key(0), priority: 'medium' })).id,
    (await addTask({ title: 'Find a language partner', linkedGoalId: goal.id, dueDate: key(3), priority: 'high' })).id,
    (await addTask({ title: 'Book a dentist appointment', dueDate: key(1), priority: 'medium' })).id
  );
  const before = new Set(useCalendarStore.getState().events.map((e) => e.id));
  const { addEvent } = useCalendarStore.getState();
  await addEvent({ title: 'Weekly review', startAt: day(1, 18).toISOString(), endAt: day(1, 19).toISOString(), allDay: false, color: 'violet', repeat: 'weekly' });
  await addEvent({ title: 'Coffee with a friend', startAt: day(2, 16).toISOString(), endAt: null, allDay: false, color: 'emerald' });
  ids.events = useCalendarStore.getState().events.filter((e) => !before.has(e.id)).map((e) => e.id);
  const { addEntry } = useMoneyStore.getState();
  for (const [offset, amount, type, note] of [[-62, 800, 'add', 'Salary'], [-55, 150, 'expense', 'Groceries'], [-32, 800, 'add', 'Salary'], [-20, 260, 'expense', 'New shoes'], [-2, 800, 'add', 'Salary'], [-1, 90, 'expense', 'Groceries']] as const) {
    ids.entries.push((await addEntry({ amount, type, note, date: key(offset) })).id);
  }
  await getApi().settings.set(KEY, JSON.stringify(ids));
}

export async function hasSampleData(): Promise<boolean> {
  return !!(await getApi().settings.get(KEY));
}

/** Everything goes to Trash. Tasks the user added to the sample goal stay, as quick tasks. */
export async function removeSampleData(): Promise<void> {
  const raw = await getApi().settings.get(KEY);
  if (!raw) return;
  const ids = JSON.parse(raw) as SampleIds;
  const [goals, tasks, calendar, money] = [useGoalsStore, useTasksStore, useCalendarStore, useMoneyStore].map((s) => s.getState()) as [
    ReturnType<typeof useGoalsStore.getState>,
    ReturnType<typeof useTasksStore.getState>,
    ReturnType<typeof useCalendarStore.getState>,
    ReturnType<typeof useMoneyStore.getState>,
  ];
  await Promise.all([goals.loaded || goals.fetchGoals(), tasks.loaded || tasks.fetchTasks(), calendar.loaded || calendar.fetchEvents(), money.loaded || money.fetchAll()]);
  const present = <T extends { id: string }>(rows: T[], wanted: string[]) => wanted.filter((id) => rows.some((r) => r.id === id));
  await tasks.removeTasks(present(useTasksStore.getState().tasks, ids.tasks));
  for (const id of present(useGoalsStore.getState().goals, ids.goals)) await goals.removeGoal(id, 'keep');
  for (const id of present(useCalendarStore.getState().events, ids.events)) await calendar.removeEvent(id);
  for (const id of present(useMoneyStore.getState().entries, ids.entries)) await money.removeEntry(id);
  await getApi().settings.set(KEY, '');
}
