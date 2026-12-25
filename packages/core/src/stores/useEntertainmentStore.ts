import { create } from 'zustand';
import { newId, nowIso, type Entertainment, type EntertainmentType } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

interface EntertainmentState {
  items: Entertainment[];
  loading: boolean;
  loaded: boolean;
  /** ids currently waiting on an AI verdict — lets the UI show a per-card "thinking" state. */
  pendingVerdictIds: Set<string>;
  /** Why the last verdict for an item failed. Gone after a restart, when only Retry is offered. */
  verdictErrors: Record<string, string>;

  fetchItems: () => Promise<void>;
  /** Creates the row immediately, then fills in the AI verdict asynchronously once it lands. */
  addItem: (title: string, type: EntertainmentType, thumbnailUrl?: string | null) => Promise<void>;
  /** Asks for the verdict (again). */
  fetchVerdict: (id: string) => Promise<void>;
  updateStatus: (id: string, status: Entertainment['status']) => Promise<void>;
  updateNotes: (id: string, notes: string) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
}

export const useEntertainmentStore = create<EntertainmentState>((set, get) => ({
  items: [],
  loading: false,
  loaded: false,
  pendingVerdictIds: new Set(),
  verdictErrors: {},

  async fetchItems() {
    set({ loading: true });
    const items = await getApi().db.list<Entertainment>('entertainment');
    set({ items, loading: false, loaded: true });
  },

  async addItem(title, type, thumbnailUrl) {
    const item: Entertainment = {
      id: newId(),
      title,
      type,
      status: 'considering',
      verdict: null,
      reasoning: null,
      skillsImproved: null,
      benefits: null,
      timeCostEstimate: null,
      addictiveness: null,
      mentalEffects: null,
      aiGeneratedAt: null,
      aiProvider: null,
      notes: null,
      thumbnail: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('entertainment', item);
    set({ items: [item, ...get().items] });

    // The card is already visible; the verdict and the picture each fill in whenever they land.
    const verdictPromise = get().fetchVerdict(item.id);

    // A manually pasted URL (rare — most people won't bother) wins; otherwise
    // looked up automatically from Wikipedia by title, so a thumbnail shows
    // up without the user having to go find and paste one themselves.
    const thumbnailPromise = (
      thumbnailUrl ? getApi().media.fetchImageAsDataUri(thumbnailUrl) : getApi().media.fetchWikipediaThumbnail(title, type)
    )
      .catch(() => null)
      .then((thumbnail) => {
        if (!thumbnail) return;
        const updatedAt = nowIso();
        return getApi()
          .db.update('entertainment', item.id, { thumbnail, updatedAt })
          .then(() => set({ items: get().items.map((i) => (i.id === item.id ? { ...i, thumbnail, updatedAt } : i)) }));
      });

    await Promise.all([verdictPromise, thumbnailPromise]);
  },

  async fetchVerdict(id) {
    const item = get().items.find((i) => i.id === id);
    if (!item || get().pendingVerdictIds.has(id)) return;
    const { [id]: _old, ...verdictErrors } = get().verdictErrors;
    set({ pendingVerdictIds: new Set(get().pendingVerdictIds).add(id), verdictErrors });
    const result = await getApi()
      .entertainment.generateVerdict(item.title, item.type)
      .catch((e: Error) => ({ ok: false as const, error: e.message, verdict: undefined, provider: undefined }));
    if (result.ok && result.verdict) {
      const v = result.verdict;
      const patch: Partial<Entertainment> = {
        verdict: v.verdict,
        reasoning: v.reasoning,
        skillsImproved: v.skillsImproved,
        benefits: v.benefits,
        timeCostEstimate: v.timeCostEstimate,
        addictiveness: v.addictiveness,
        mentalEffects: v.mentalEffects,
        aiGeneratedAt: nowIso(),
        aiProvider: result.provider ?? null,
        updatedAt: nowIso(),
      };
      await getApi().db.update('entertainment', id, patch);
      set({ items: get().items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
    } else {
      set({ verdictErrors: { ...get().verdictErrors, [id]: result.error ?? 'The AI did not answer.' } });
    }
    const pendingVerdictIds = new Set(get().pendingVerdictIds);
    pendingVerdictIds.delete(id);
    set({ pendingVerdictIds });
  },

  async updateStatus(id, status) {
    const updatedAt = nowIso();
    await getApi().db.update('entertainment', id, { status, updatedAt });
    set({ items: get().items.map((i) => (i.id === id ? { ...i, status, updatedAt } : i)) });
  },

  async updateNotes(id, notes) {
    const updatedAt = nowIso();
    await getApi().db.update('entertainment', id, { notes, updatedAt });
    set({ items: get().items.map((i) => (i.id === id ? { ...i, notes, updatedAt } : i)) });
  },

  async removeItem(id) {
    const removed = get().items.find((i) => i.id === id);
    await getApi().db.remove('entertainment', id);
    if (removed) announceDeleted('entertainment', id, removed.title);
    set({ items: get().items.filter((i) => i.id !== id) });
  },
}));
