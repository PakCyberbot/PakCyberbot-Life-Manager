import { create } from 'zustand';
import { newId, nowIso, type Birthday } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

export interface NewBirthdayInput {
  name: string;
  month: number;
  day: number;
  year?: number | null;
  notes?: string | null;
}

interface BirthdaysState {
  birthdays: Birthday[];
  loading: boolean;
  loaded: boolean;
  fetchBirthdays: () => Promise<void>;
  addBirthday: (input: NewBirthdayInput) => Promise<Birthday>;
  updateBirthday: (id: string, patch: Partial<Birthday>) => Promise<void>;
  removeBirthday: (id: string) => Promise<void>;
}

export const useBirthdaysStore = create<BirthdaysState>((set, get) => ({
  birthdays: [],
  loading: false,
  loaded: false,

  async fetchBirthdays() {
    set({ loading: true });
    const birthdays = await getApi().db.list<Birthday>('birthdays');
    set({ birthdays, loading: false, loaded: true });
  },

  async addBirthday(input) {
    const birthday: Birthday = {
      id: newId(),
      name: input.name,
      month: input.month,
      day: input.day,
      year: input.year ?? null,
      notes: input.notes ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('birthdays', birthday);
    set({ birthdays: [...get().birthdays, birthday] });
    return birthday;
  },

  async updateBirthday(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('birthdays', id, { ...patch, updatedAt });
    set({ birthdays: get().birthdays.map((b) => (b.id === id ? { ...b, ...patch, updatedAt } : b)) });
  },

  async removeBirthday(id) {
    const removed = get().birthdays.find((b) => b.id === id);
    await getApi().db.remove('birthdays', id);
    if (removed) announceDeleted('birthdays', id, removed.name);
    set({ birthdays: get().birthdays.filter((b) => b.id !== id) });
  },
}));
