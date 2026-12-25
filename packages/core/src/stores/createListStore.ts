import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { newId, nowIso, type BaseRow } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

export interface ListState<T extends BaseRow> {
  items: T[];
  loaded: boolean;
  fetch: () => Promise<void>;
  /** Give an `id` only when it must be the same on every device. */
  add: (input: Omit<T, keyof BaseRow> & { id?: string }) => Promise<T>;
  update: (id: string, patch: Partial<T>) => Promise<void>;
  /** To Trash, with an Undo message. */
  remove: (id: string) => Promise<void>;
}

/** A store for a table that only needs plain add, change and delete. */
export function createListStore<T extends BaseRow>(table: string, label: (row: T) => string): UseBoundStore<StoreApi<ListState<T>>> {
  return create<ListState<T>>((set, get) => ({
    items: [],
    loaded: false,

    async fetch() {
      set({ items: await getApi().db.list<T>(table), loaded: true });
    },

    async add(input) {
      const now = nowIso();
      const row = { id: newId(), ...input, createdAt: now, updatedAt: now, deletedAt: null } as unknown as T;
      await getApi().db.create(table, row);
      set({ items: [...get().items, row] });
      return row;
    },

    async update(id, patch) {
      const updatedAt = nowIso();
      await getApi().db.update(table, id, { ...patch, updatedAt });
      set({ items: get().items.map((i) => (i.id === id ? { ...i, ...patch, updatedAt } : i)) });
    },

    async remove(id) {
      const removed = get().items.find((i) => i.id === id);
      await getApi().db.remove(table, id);
      set({ items: get().items.filter((i) => i.id !== id) });
      if (removed) announceDeleted(table, id, label(removed));
    },
  }));
}
