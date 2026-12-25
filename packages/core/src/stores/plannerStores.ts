import { create } from 'zustand';
import {
  nextBillDate,
  nowIso,
  toLocalDateKey,
  USUAL_AREAS,
  type Bill,
  type DailyLog,
  type Habit,
  type InboxItem,
  type LifeArea,
  type Loan,
  type Note,
  type Person,
  type Review,
  type ReviewType,
  type SavingTarget,
  type TargetDeposit,
} from '@life-manager/shared';
import { getApi } from '../api';
import { createListStore } from './createListStore';
import { showToast } from './useFeedbackStore';
import { useMoneyStore } from './useMoneyStore';

export const useHabitsStore = createListStore<Habit>('habits', (h) => h.title);
export const useAreasStore = createListStore<LifeArea>('lifeAreas', (a) => a.name);
export const useInboxStore = createListStore<InboxItem>('inboxItems', (i) => i.text);
export const useNotesStore = createListStore<Note>('notes', (n) => n.title || 'Untitled note');
export const usePeopleStore = createListStore<Person>('people', (p) => p.name);
export const useBillsStore = createListStore<Bill>('bills', (b) => b.name);
export const useLoansStore = createListStore<Loan>('loans', (l) => l.person);
export const useSavingTargetsStore = createListStore<SavingTarget>('savingTargets', (t) => t.title);
export const useTargetDepositsStore = createListStore<TargetDeposit>('targetDeposits', (d) => String(d.amount));

/** Only the areas that aren't there yet; one deleted earlier comes back from Trash. */
export async function addUsualAreas(): Promise<void> {
  const { db } = getApi();
  const deleted = new Set((await db.listDeleted<LifeArea>('lifeAreas')).map((a) => a.id));
  for (const area of USUAL_AREAS) {
    if (useAreasStore.getState().items.some((a) => a.id === area.id)) continue;
    if (deleted.has(area.id)) await db.update('lifeAreas', area.id, { deletedAt: null, updatedAt: nowIso() });
    else await useAreasStore.getState().add(area);
  }
  await useAreasStore.getState().fetch();
}

/** Moves a bill to its next date. Recording the expense is the user's choice each time. */
export async function payBill(bill: Bill, recordExpense: boolean): Promise<void> {
  if (recordExpense) {
    const money = useMoneyStore.getState();
    if (!money.loaded) await money.fetchAll();
    await money.addEntry({ amount: bill.amount, type: 'expense', note: bill.name, date: toLocalDateKey(new Date()) });
  }
  const next = nextBillDate(bill);
  await useBillsStore.getState().update(bill.id, { nextDate: next });
  showToast(`${bill.name} paid. Next: ${next}.`, { tone: 'success' });
}

interface DailyLogsState {
  /** Done dates by habit or exercise id. */
  doneByRef: Record<string, ReadonlySet<string>>;
  loaded: boolean;
  fetch: () => Promise<void>;
  setDone: (refId: string, date: string, done: boolean) => Promise<void>;
}

const NONE: ReadonlySet<string> = new Set();
export const doneDates = (doneByRef: DailyLogsState['doneByRef'], refId: string): ReadonlySet<string> => doneByRef[refId] ?? NONE;

/** One queue, so quick taps on the same box are saved in the order they were made. */
let logWrites: Promise<unknown> = Promise.resolve();

export const useDailyLogsStore = create<DailyLogsState>((set, get) => ({
  doneByRef: {},
  loaded: false,

  async fetch() {
    const doneByRef: Record<string, Set<string>> = {};
    for (const log of await getApi().db.list<DailyLog>('dailyLogs')) if (log.done) (doneByRef[log.refId] ??= new Set()).add(log.date);
    set({ doneByRef, loaded: true });
  },

  async setDone(refId, date, done) {
    const dates = new Set(doneDates(get().doneByRef, refId));
    if (done) dates.add(date);
    else dates.delete(date);
    set({ doneByRef: { ...get().doneByRef, [refId]: dates } });
    const write = logWrites.then(async () => {
      const { db } = getApi();
      const id = `${refId}:${date}`;
      const now = nowIso();
      if (await db.get('dailyLogs', id)) await db.update('dailyLogs', id, { done: done ? 1 : 0, updatedAt: now });
      else await db.create('dailyLogs', { id, refId, date, done: done ? 1 : 0, createdAt: now, updatedAt: now, deletedAt: null });
    });
    logWrites = write.catch(() => {});
    await write;
  },
}));

interface ReviewsState {
  reviews: Review[];
  loaded: boolean;
  fetch: () => Promise<void>;
  save: (type: ReviewType, date: string, patch: Partial<Review>) => Promise<void>;
}

let reviewWrites: Promise<unknown> = Promise.resolve();

export const useReviewsStore = create<ReviewsState>((set, get) => ({
  reviews: [],
  loaded: false,

  async fetch() {
    set({ reviews: await getApi().db.list<Review>('reviews'), loaded: true });
  },

  async save(type, date, patch) {
    const id = `${type}:${date}`;
    const write = reviewWrites.then(async () => {
      const now = nowIso();
      if (get().reviews.some((r) => r.id === id) || (await getApi().db.get('reviews', id))) {
        await getApi().db.update('reviews', id, { ...patch, updatedAt: now });
        set({ reviews: get().reviews.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now } : r)) });
      } else {
        const row: Review = { topThree: '[]', wentWell: null, improve: null, notes: null, aiSummary: null, ...patch, id, type, date, createdAt: now, updatedAt: now, deletedAt: null };
        await getApi().db.create('reviews', row);
        set({ reviews: [...get().reviews, row] });
      }
    });
    reviewWrites = write.catch(() => {});
    await write;
  },
}));
