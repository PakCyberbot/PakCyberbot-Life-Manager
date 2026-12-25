import { create } from 'zustand';
import type { UpdateStatus } from '@life-manager/shared';
import { getApi } from '../api';

interface UpdateState {
  status: UpdateStatus | null;
  init: () => Promise<void>;
  check: () => Promise<void>;
}

let started = false;

export const useUpdateStore = create<UpdateState>((set) => ({
  status: null,
  async init() {
    if (started) return;
    started = true;
    getApi().updates.onChange((status) => set({ status }));
    set({ status: await getApi().updates.status() });
  },
  check: async () => set({ status: await getApi().updates.check() }),
}));
