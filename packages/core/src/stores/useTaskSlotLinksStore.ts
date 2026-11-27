import { create } from 'zustand';
import { newId, nowIso, type TaskSlotLink } from '@life-manager/shared';
import { getApi } from '../api';

// Links a Goals/Milestone task (on the Assigned Tasks watchlist — see Task.assignedWatchlist) to a
// specific Time Table slot, so the task shows up on that slot and "what do I need to do right now"
// is visible from Time Table itself, not just from Goals. A thin, dedicated store (rather than
// folding this into useTasksStore or useTimeTableStore) since both Goals and Time Table need to
// read/write it and neither store is a natural owner of a pure join table between the two.

interface TaskSlotLinksState {
  links: TaskSlotLink[];
  loading: boolean;
  loaded: boolean;
  fetchLinks: () => Promise<void>;
  linkTaskToSlot: (taskId: string, slotId: string) => Promise<void>;
  unlinkTaskFromSlot: (linkId: string) => Promise<void>;
  /** Called by useTasksStore.removeTask so a deleted task doesn't leave orphaned links pointing at
   * nothing — mirrors the existing useMilestonesStore/useTasksStore cross-store cleanup pattern. */
  removeLinksForTask: (taskId: string) => Promise<void>;
  /** Called by useTimeTableStore.removeSlot for the same reason, in the other direction. */
  removeLinksForSlot: (slotId: string) => Promise<void>;
}

export const useTaskSlotLinksStore = create<TaskSlotLinksState>((set, get) => ({
  links: [],
  loading: false,
  loaded: false,

  async fetchLinks() {
    set({ loading: true });
    const links = await getApi().db.list<TaskSlotLink>('taskSlotLinks');
    set({ links, loading: false, loaded: true });
  },

  async linkTaskToSlot(taskId, slotId) {
    // A task already linked to this exact slot shouldn't get a silent duplicate row.
    if (get().links.some((l) => l.taskId === taskId && l.slotId === slotId)) return;
    const link: TaskSlotLink = {
      id: newId(),
      taskId,
      slotId,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('taskSlotLinks', link);
    set({ links: [...get().links, link] });
  },

  async unlinkTaskFromSlot(linkId) {
    await getApi().db.remove('taskSlotLinks', linkId);
    set({ links: get().links.filter((l) => l.id !== linkId) });
  },

  async removeLinksForTask(taskId) {
    const toRemove = get().links.filter((l) => l.taskId === taskId);
    await Promise.all(toRemove.map((l) => getApi().db.remove('taskSlotLinks', l.id)));
    set({ links: get().links.filter((l) => l.taskId !== taskId) });
  },

  async removeLinksForSlot(slotId) {
    const toRemove = get().links.filter((l) => l.slotId === slotId);
    await Promise.all(toRemove.map((l) => getApi().db.remove('taskSlotLinks', l.id)));
    set({ links: get().links.filter((l) => l.slotId !== slotId) });
  },
}));
