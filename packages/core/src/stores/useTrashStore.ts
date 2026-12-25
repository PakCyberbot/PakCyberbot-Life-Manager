import { create } from 'zustand';
import type { BaseRow } from '@life-manager/shared';
import { getApi } from '../api';
import { refreshLoadedStores } from './refreshStores';
import { syncGoalProgressForGoal, useMilestonesStore } from './useMilestonesStore';

type Row = BaseRow & Record<string, unknown>;

interface TrashKind {
  kind: string;
  label: (row: Row) => string;
  /** Rows deleted along with this one, which come back with it. */
  children?: { table: string; key: string }[];
  /** What this row hangs off. Restoring it while the parent is still deleted would leave it
   * invisible, so either bring the parent back too or let go of it. */
  parent?: { table: string; key: string; ifDeleted: 'restore' | 'detach'; alsoClear?: string[] };
}

const text = (key: string) => (row: Row) => String(row[key] ?? '') || 'Untitled';

export const TRASH_KINDS: Record<string, TrashKind> = {
  goals: {
    kind: 'Goal',
    label: text('title'),
    children: [
      { table: 'milestones', key: 'goalId' },
      { table: 'tasks', key: 'linkedGoalId' },
    ],
  },
  milestones: {
    kind: 'Milestone',
    label: text('title'),
    children: [{ table: 'tasks', key: 'linkedMilestoneId' }],
    parent: { table: 'goals', key: 'goalId', ifDeleted: 'restore' },
  },
  tasks: {
    kind: 'Task',
    label: text('title'),
    children: [{ table: 'taskSlotLinks', key: 'taskId' }],
    parent: { table: 'goals', key: 'linkedGoalId', ifDeleted: 'detach', alsoClear: ['linkedMilestoneId'] },
  },
  events: { kind: 'Event', label: text('title') },
  habits: { kind: 'Habit', label: text('title') },
  inboxItems: { kind: 'Inbox item', label: text('text') },
  notes: { kind: 'Note', label: (r) => String(r.title || 'Untitled note') },
  people: { kind: 'Person', label: text('name') },
  lifeAreas: { kind: 'Life area', label: text('name') },
  bills: { kind: 'Bill', label: text('name') },
  loans: { kind: 'Loan', label: text('person') },
  savingTargets: { kind: 'Saving target', label: text('title') },
  targetDeposits: { kind: 'Saving deposit', label: (r) => String(r.amount), parent: { table: 'savingTargets', key: 'targetId', ifDeleted: 'restore' } },
  birthdays: { kind: 'Birthday', label: text('name') },
  savingsEntries: { kind: 'Savings entry', label: (r) => String(r.note || (r.type === 'add' ? 'Added' : 'Expense')) },
  wishlistItems: { kind: 'Wishlist item', label: text('title') },
  books: { kind: 'Book', label: text('title'), children: [{ table: 'bookLocalFiles', key: 'bookId' }, { table: 'highlights', key: 'bookId' }] },
  highlights: { kind: 'Highlight', label: (r) => String(r.text || r.note || `Page ${r.page}`), parent: { table: 'books', key: 'bookId', ifDeleted: 'restore' } },
  videos: { kind: 'Video', label: text('title') },
  webLinks: { kind: 'Web link', label: text('title') },
  mindMaps: { kind: 'Mind map', label: text('title') },
  quotes: { kind: 'Quote', label: text('text') },
  entertainment: { kind: 'Entertainment', label: text('title') },
  earningWays: { kind: 'Earning way', label: text('title') },
  exercises: { kind: 'Exercise', label: text('name') },
  doctorAppointments: { kind: 'Appointment', label: text('doctorName') },
  foods: { kind: 'Food', label: text('name') },
  bodyMetrics: { kind: 'Weight entry', label: (r) => `${r.weight} ${r.unit}` },
  timeTables: {
    kind: 'Time table',
    label: text('name'),
    children: [
      { table: 'daySchedules', key: 'tableId' },
      { table: 'timeSlots', key: 'tableId' },
    ],
  },
  timeSlots: {
    kind: 'Time slot',
    label: text('label'),
    children: [{ table: 'taskSlotLinks', key: 'slotId' }],
    parent: { table: 'timeTables', key: 'tableId', ifDeleted: 'restore' },
  },
  fileCategories: {
    kind: 'File category',
    label: text('name'),
    children: [
      { table: 'fileCategories', key: 'parentId' },
      { table: 'fileLinks', key: 'categoryId' },
    ],
    parent: { table: 'fileCategories', key: 'parentId', ifDeleted: 'detach' },
  },
  fileLinks: {
    kind: 'File link',
    label: text('label'),
    parent: { table: 'fileCategories', key: 'categoryId', ifDeleted: 'restore' },
  },
  newsCategories: { kind: 'News category', label: text('name') },
  jobSearches: { kind: 'Job search', label: text('label') },
};

/** Deleting a parent and its children happens in several writes, so their times differ slightly. */
const SAME_DELETE_MS = 5_000;
const deletedTogether = (a: Row, b: Row) =>
  Math.abs(Date.parse(String(a.deletedAt)) - Date.parse(String(b.deletedAt))) <= SAME_DELETE_MS;

export interface TrashItem {
  table: string;
  id: string;
  kind: string;
  label: string;
  deletedAt: string;
  /** How many other items (milestones, tasks, links…) come back with it. */
  childCount: number;
}

interface TrashState {
  items: TrashItem[];
  loading: boolean;
  fetchTrash: () => Promise<void>;
  /** Brings a row back together with everything that was deleted with it. */
  restore: (table: string, id: string) => Promise<void>;
  deleteForever: (table: string, id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
}

/** Every row that was deleted in the same action as this one, the row itself included. */
async function deletedGroup(table: string, id: string, listDeleted: (table: string) => Promise<Row[]>) {
  const root = (await listDeleted(table)).find((r) => r.id === id);
  const group = new Map<string, { table: string; row: Row }>();
  const visit = async (t: string, row: Row) => {
    if (group.has(`${t}:${row.id}`)) return;
    group.set(`${t}:${row.id}`, { table: t, row });
    for (const child of TRASH_KINDS[t]?.children ?? []) {
      for (const candidate of await listDeleted(child.table)) {
        if (candidate[child.key] === row.id && deletedTogether(candidate, row)) await visit(child.table, candidate);
      }
    }
  };
  if (root) await visit(table, root);
  return [...group.values()];
}

/** listDeleted, remembering each table for the length of one operation. */
function cachedLister() {
  const cache = new Map<string, Promise<Row[]>>();
  return (table: string) => {
    if (!cache.has(table)) cache.set(table, getApi().db.listDeleted<Row>(table));
    return cache.get(table)!;
  };
}

export const useTrashStore = create<TrashState>((set, get) => ({
  items: [],
  loading: false,

  async fetchTrash() {
    set({ loading: true });
    const lister = cachedLister();
    const items: TrashItem[] = [];
    const childKeys = new Set<string>();
    for (const [table, { kind, label }] of Object.entries(TRASH_KINDS)) {
      for (const row of await lister(table)) {
        const group = await deletedGroup(table, row.id, lister);
        for (const member of group) if (member.row.id !== row.id) childKeys.add(`${member.table}:${member.row.id}`);
        items.push({ table, id: row.id, kind, label: label(row), deletedAt: String(row.deletedAt), childCount: group.length - 1 });
      }
    }
    set({
      items: items.filter((i) => !childKeys.has(`${i.table}:${i.id}`)).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
      loading: false,
    });
  },

  async restore(table, id) {
    const { db } = getApi();
    const lister = cachedLister();
    const group = await deletedGroup(table, id, lister);
    const root = group[0];
    if (!root) return;

    const parent = TRASH_KINDS[table]?.parent;
    const parentId = parent && (root.row[parent.key] as string | null | undefined);
    if (parent && parentId && !(await db.list<Row>(parent.table)).some((r) => r.id === parentId)) {
      if (parent.ifDeleted === 'restore') await db.restore(parent.table, parentId);
      else {
        const cleared = Object.fromEntries([parent.key, ...(parent.alsoClear ?? [])].map((key) => [key, null]));
        await db.update(table, id, cleared);
      }
    }
    for (const member of group) await db.restore(member.table, member.row.id);

    await refreshLoadedStores();
    const goalIds = new Set(
      group.map((m) => (m.table === 'milestones' ? m.row.goalId : m.table === 'tasks' ? m.row.linkedGoalId : null)).filter(Boolean)
    );
    for (const goalId of goalIds as Set<string>) {
      const milestones = useMilestonesStore.getState().byGoalId[goalId];
      if (milestones) await syncGoalProgressForGoal(goalId, milestones);
    }
    set({ items: get().items.filter((i) => !(i.table === table && i.id === id)) });
  },

  async deleteForever(table, id) {
    for (const member of await deletedGroup(table, id, cachedLister())) await getApi().db.hardRemove(member.table, member.row.id);
    set({ items: get().items.filter((i) => !(i.table === table && i.id === id)) });
  },

  async emptyTrash() {
    for (const item of get().items) await get().deleteForever(item.table, item.id);
  },
}));
