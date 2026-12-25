import { create } from 'zustand';
import { emptyMindMapData, newId, nowIso, type MindMap, type MindMapData } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

// Each map's whole canvas is one JSON document (MindMap.data) — see packages/shared's Mind Maps
// section for why it's not a table per node/edge/stroke.

interface MindMapsState {
  maps: MindMap[];
  loading: boolean;
  loaded: boolean;
  fetchMaps: () => Promise<void>;
  createMap: (title?: string, data?: MindMapData) => Promise<MindMap>;
  renameMap: (id: string, title: string) => Promise<void>;
  /** `touch: false` saves without bumping updatedAt — used for viewport-only changes (panning or
   * zooming around a map isn't "editing" it, so it shouldn't reorder the list's "last edited"). */
  saveData: (id: string, data: MindMapData, opts?: { touch?: boolean }) => Promise<void>;
  duplicateMap: (id: string) => Promise<MindMap | null>;
  removeMap: (id: string) => Promise<void>;
}

export const useMindMapsStore = create<MindMapsState>((set, get) => ({
  maps: [],
  loading: false,
  loaded: false,

  async fetchMaps() {
    set({ loading: true });
    const maps = await getApi().db.list<MindMap>('mindMaps');
    set({ maps, loading: false, loaded: true });
  },

  async createMap(title, data) {
    const map: MindMap = {
      id: newId(),
      title: title?.trim() || 'Untitled mind map',
      data: JSON.stringify(data ?? emptyMindMapData()),
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('mindMaps', map);
    set({ maps: [map, ...get().maps] });
    return map;
  },

  async renameMap(id, title) {
    const trimmed = title.trim();
    if (!trimmed) return;
    const updatedAt = nowIso();
    await getApi().db.update('mindMaps', id, { title: trimmed, updatedAt });
    set({ maps: get().maps.map((m) => (m.id === id ? { ...m, title: trimmed, updatedAt } : m)) });
  },

  async saveData(id, data, opts) {
    const serialized = JSON.stringify(data);
    const patch: Partial<MindMap> = opts?.touch === false ? { data: serialized } : { data: serialized, updatedAt: nowIso() };
    await getApi().db.update('mindMaps', id, patch);
    set({ maps: get().maps.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  },

  async duplicateMap(id) {
    const source = get().maps.find((m) => m.id === id);
    if (!source) return null;
    const copy: MindMap = {
      id: newId(),
      title: `${source.title} (copy)`,
      data: source.data,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('mindMaps', copy);
    set({ maps: [copy, ...get().maps] });
    return copy;
  },

  async removeMap(id) {
    const removed = get().maps.find((m) => m.id === id);
    await getApi().db.remove('mindMaps', id);
    if (removed) announceDeleted('mindMaps', id, removed.title);
    set({ maps: get().maps.filter((m) => m.id !== id) });
  },
}));
