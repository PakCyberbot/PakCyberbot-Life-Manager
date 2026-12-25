import { create } from 'zustand';
import { getApi, type DriveStatus } from '../api';
import type { SyncOutcome, SyncResolution, SyncState } from '../sync/syncEngine';
import { refreshLoadedStores } from './refreshStores';

interface SyncStoreState {
  sync: SyncState;
  /** Null until loaded. */
  drive: DriveStatus | null;
  /** The conflict dialog, opened by the user from the sync icon or by an action that hit one. */
  conflictOpen: boolean;
  subscribed: boolean;
  /** Starts listening. Safe to call more than once. */
  init: () => Promise<void>;
  refreshDrive: () => Promise<void>;
  run: (action: () => Promise<SyncOutcome>) => Promise<SyncOutcome>;
  syncNow: () => Promise<SyncOutcome>;
  resolve: (choice: SyncResolution) => Promise<SyncOutcome>;
  setConflictOpen: (open: boolean) => void;
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  sync: { phase: 'off', message: null, lastSyncedAt: null },
  drive: null,
  conflictOpen: false,
  subscribed: false,

  async init() {
    if (get().subscribed) return;
    set({ subscribed: true });
    const { drive } = getApi();
    drive.onSyncState((sync) => {
      set({ sync });
      if (sync.phase !== 'syncing') void get().refreshDrive();
    });
    drive.onDataChanged(() => void refreshLoadedStores());
    set({ sync: await drive.getSyncState() });
    await get().refreshDrive();
  },

  async refreshDrive() {
    set({ drive: await getApi().drive.status() });
  },

  async run(action) {
    const outcome = await action();
    if (outcome.conflict) set({ conflictOpen: true });
    await get().refreshDrive();
    return outcome;
  },
  syncNow: () => get().run(() => getApi().drive.syncNow()),
  async resolve(choice) {
    const outcome = await get().run(() => getApi().drive.resolveConflict(choice));
    if (outcome.ok) set({ conflictOpen: false });
    return outcome;
  },
  setConflictOpen: (conflictOpen) => set({ conflictOpen }),
}));
