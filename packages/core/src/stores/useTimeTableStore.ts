import { create } from 'zustand';
import { autoRangeKey, autoTableOn, DEFAULT_TIME_TABLE_ID, newId, nowIso, tableOn, toLocalDateKey, type DaySchedule, type TimeSlot, type TimeTable } from '@life-manager/shared';
import { getApi } from '../api';
import { ACTIVE_TABLE_SETTING_KEY, SKIPPED_AUTO_TABLE_SETTING_KEY } from '../timeTableKeys';
import { announceDeleted } from './useFeedbackStore';
// Same cross-store cleanup pattern as useTasksStore/useMilestonesStore — only ever called via
// getState() from inside an async function body, never at module-eval time.
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';

interface TimeTableState {
  tables: TimeTable[]; // every named time table (Normal routine, Holiday, ...)
  activeTableId: string; // the one in use today, which the UI shows and edits
  usualTableId: string | null;
  skippedAutoTable: string | null;
  schedules: DaySchedule[]; // every table's schedules at once — cheap at this scale, avoids a fetch per table switch
  slots: TimeSlot[]; // every table's slots at once, same reasoning
  loaded: boolean;

  fetchAll: () => Promise<void>;
  setActiveTable: (id: string) => Promise<void>;
  /** Works out the table in use again, once a new day may have started. */
  refreshActiveTable: () => void;
  /** The days this table switches itself on; null for never. */
  setTableDates: (id: string, dates: { from: string; to: string } | null) => Promise<void>;
  createTable: (name: string) => Promise<TimeTable>;
  renameTable: (id: string, name: string) => Promise<void>;
  /** The 'default' table can never be removed — there must always be at least one. Falls back to
   * it if the removed table was the active one. */
  removeTable: (id: string) => Promise<void>;
  updateSchedule: (dayOfWeek: number, patch: { wakeTime?: string; sleepTime?: string }) => Promise<void>;
  /** Copies wakeTime/sleepTime onto every day in `days` at once — the "apply to selected days" bulk action. */
  applyScheduleToDays: (days: number[], wakeTime: string, sleepTime: string) => Promise<void>;
  addSlot: (dayOfWeek: number, startTime: string, endTime: string, label: string, notes: string | null, color: string, areaId?: string | null) => Promise<void>;
  updateSlot: (id: string, patch: Partial<TimeSlot>) => Promise<void>;
  removeSlot: (id: string) => Promise<void>;
  /** Copies one slot's time/label/notes/color onto the same time on each day in `days` — "clone to other days." */
  cloneSlotToDays: (slotId: string, days: number[]) => Promise<void>;
}

async function seedTableSchedules(tableId: string): Promise<DaySchedule[]> {
  const now = nowIso();
  const rows: DaySchedule[] = [];
  for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
    rows.push({
      id: newId(),
      tableId,
      dayOfWeek,
      wakeTime: '07:00',
      sleepTime: '23:00',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }
  await Promise.all(rows.map((row) => getApi().db.create('daySchedules', row)));
  return rows;
}

export const useTimeTableStore = create<TimeTableState>((set, get) => ({
  tables: [],
  activeTableId: DEFAULT_TIME_TABLE_ID,
  usualTableId: null,
  skippedAutoTable: null,
  schedules: [],
  slots: [],
  loaded: false,

  async fetchAll() {
    const [tables, schedules, slots, usualTableId, skippedAutoTable] = await Promise.all([
      getApi().db.list<TimeTable>('timeTables'),
      getApi().db.list<DaySchedule>('daySchedules'),
      getApi().db.list<TimeSlot>('timeSlots'),
      getApi().settings.get(ACTIVE_TABLE_SETTING_KEY),
      getApi().settings.get(SKIPPED_AUTO_TABLE_SETTING_KEY),
    ]);
    set({ tables, schedules, slots, usualTableId, skippedAutoTable, loaded: true });
    get().refreshActiveTable();
  },

  async setActiveTable(id) {
    const auto = autoTableOn(get().tables, toLocalDateKey(new Date()));
    if (auto) {
      const skippedAutoTable = auto.id === id ? '' : autoRangeKey(auto);
      await getApi().settings.set(SKIPPED_AUTO_TABLE_SETTING_KEY, skippedAutoTable);
      set({ skippedAutoTable });
    }
    if (auto?.id !== id) {
      await getApi().settings.set(ACTIVE_TABLE_SETTING_KEY, id);
      set({ usualTableId: id });
    }
    get().refreshActiveTable();
  },

  refreshActiveTable() {
    const { tables, usualTableId, skippedAutoTable, activeTableId } = get();
    const next = tableOn(tables, usualTableId, skippedAutoTable, toLocalDateKey(new Date()));
    if (next !== activeTableId) set({ activeTableId: next });
  },

  async setTableDates(id, dates) {
    const patch = { autoFrom: dates?.from ?? null, autoTo: dates?.to ?? null, updatedAt: nowIso() };
    await getApi().db.update('timeTables', id, patch);
    set({ tables: get().tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    get().refreshActiveTable();
  },

  async createTable(name) {
    const now = nowIso();
    const table: TimeTable = { id: newId(), name, createdAt: now, updatedAt: now, deletedAt: null };
    await getApi().db.create('timeTables', table);
    const schedules = await seedTableSchedules(table.id);
    set({ tables: [...get().tables, table], schedules: [...get().schedules, ...schedules] });
    return table;
  },

  async renameTable(id, name) {
    const updatedAt = nowIso();
    await getApi().db.update('timeTables', id, { name, updatedAt });
    set({ tables: get().tables.map((t) => (t.id === id ? { ...t, name, updatedAt } : t)) });
  },

  async removeTable(id) {
    if (id === DEFAULT_TIME_TABLE_ID) return;
    const schedulesToRemove = get().schedules.filter((s) => s.tableId === id);
    const slotsToRemove = get().slots.filter((s) => s.tableId === id);
    await Promise.all([
      ...schedulesToRemove.map((s) => getApi().db.remove('daySchedules', s.id)),
      ...slotsToRemove.map((s) => getApi().db.remove('timeSlots', s.id)),
      ...slotsToRemove.map((s) => useTaskSlotLinksStore.getState().removeLinksForSlot(s.id)),
      getApi().db.remove('timeTables', id),
    ]);
    announceDeleted('timeTables', id, get().tables.find((t) => t.id === id)?.name ?? 'time table');
    set({
      tables: get().tables.filter((t) => t.id !== id),
      schedules: get().schedules.filter((s) => s.tableId !== id),
      slots: get().slots.filter((s) => s.tableId !== id),
    });
    get().refreshActiveTable();
  },

  async updateSchedule(dayOfWeek, patch) {
    const activeTableId = get().activeTableId;
    const target = get().schedules.find((s) => s.dayOfWeek === dayOfWeek && s.tableId === activeTableId);
    if (!target) return;
    const updatedAt = nowIso();
    await getApi().db.update('daySchedules', target.id, { ...patch, updatedAt });
    set({
      schedules: get().schedules.map((s) => (s.id === target.id ? { ...s, ...patch, updatedAt } : s)),
    });
  },

  async applyScheduleToDays(days, wakeTime, sleepTime) {
    await Promise.all(days.map((d) => get().updateSchedule(d, { wakeTime, sleepTime })));
  },

  async addSlot(dayOfWeek, startTime, endTime, label, notes, color, areaId = null) {
    const slot: TimeSlot = {
      id: newId(),
      tableId: get().activeTableId,
      dayOfWeek,
      startTime,
      endTime,
      label,
      notes,
      color,
      areaId,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('timeSlots', slot);
    set({ slots: [...get().slots, slot] });
  },

  async updateSlot(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('timeSlots', id, { ...patch, updatedAt });
    set({ slots: get().slots.map((s) => (s.id === id ? { ...s, ...patch, updatedAt } : s)) });
  },

  async removeSlot(id) {
    const removed = get().slots.find((s) => s.id === id);
    await getApi().db.remove('timeSlots', id);
    if (removed) announceDeleted('timeSlots', id, removed.label);
    set({ slots: get().slots.filter((s) => s.id !== id) });
    await useTaskSlotLinksStore.getState().removeLinksForSlot(id);
  },

  async cloneSlotToDays(slotId, days) {
    const source = get().slots.find((s) => s.id === slotId);
    if (!source) return;
    await Promise.all(
      days.map((d) => get().addSlot(d, source.startTime, source.endTime, source.label, source.notes ?? null, source.color, source.areaId))
    );
  },
}));
