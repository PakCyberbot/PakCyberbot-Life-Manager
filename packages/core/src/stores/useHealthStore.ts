import { create } from 'zustand';
import {
  newId,
  nowIso,
  type Exercise,
  type ExerciseCategory,
  type DoctorAppointment,
  type Food,
  type BodyMetric,
} from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

// One combined store for the whole Health section (Exercise Schedule, Doctor
// Appointments, Food & Nutrition, Body Metrics) — same precedent as
// useMoneyStore combining accounts/transactions/budgets. Food gets the same
// fire-and-forget AI-enrichment-on-add pattern as useEntertainmentStore.

interface HealthState {
  exercises: Exercise[];
  appointments: DoctorAppointment[];
  foods: Food[];
  metrics: BodyMetric[];
  loading: boolean;
  loaded: boolean;
  /** food ids currently waiting on AI nutrition info — lets the UI show a per-card "thinking" state. */
  pendingFoodIds: Set<string>;
  /** Why the last nutrition lookup for a food failed. */
  foodErrors: Record<string, string>;
  /** Always stored in kg, whatever unit is shown; null when no target is set. */
  weightTargetKg: number | null;

  fetchAll: () => Promise<void>;

  addExercise: (input: {
    name: string;
    category: ExerciseCategory;
    daysOfWeek: string;
    durationMinutes?: number | null;
    sets?: number | null;
    reps?: number | null;
    notes?: string | null;
    videoUrl?: string | null;
  }) => Promise<void>;
  updateExercise: (id: string, patch: Partial<Exercise>) => Promise<void>;
  removeExercise: (id: string) => Promise<void>;

  addAppointment: (input: {
    doctorName: string;
    specialty?: string | null;
    appointmentAt: string;
    reason?: string | null;
    notes?: string | null;
  }) => Promise<void>;
  updateAppointment: (id: string, patch: Partial<DoctorAppointment>) => Promise<void>;
  removeAppointment: (id: string) => Promise<void>;

  /** Creates the row immediately, then fills in AI nutrition info asynchronously once it lands. */
  addFood: (name: string, quantity: string, price: number | null) => Promise<void>;
  /** Asks the AI about a food (again). */
  fetchFoodInfo: (id: string) => Promise<void>;
  removeFood: (id: string) => Promise<void>;

  addMetric: (date: string, weight: number, unit: string, notes?: string | null) => Promise<void>;
  updateMetric: (id: string, patch: Partial<BodyMetric>) => Promise<void>;
  removeMetric: (id: string) => Promise<void>;
  setWeightTarget: (kg: number | null) => Promise<void>;
}

const WEIGHT_TARGET_KEY = 'weightTargetKg';

export const useHealthStore = create<HealthState>((set, get) => ({
  exercises: [],
  appointments: [],
  foods: [],
  metrics: [],
  loading: false,
  loaded: false,
  pendingFoodIds: new Set(),
  foodErrors: {},
  weightTargetKg: null,

  async fetchAll() {
    set({ loading: true });
    const [exercises, appointments, foods, metrics, target] = await Promise.all([
      getApi().db.list<Exercise>('exercises'),
      getApi().db.list<DoctorAppointment>('doctorAppointments'),
      getApi().db.list<Food>('foods'),
      getApi().db.list<BodyMetric>('bodyMetrics'),
      getApi().settings.get(WEIGHT_TARGET_KEY),
    ]);
    set({ exercises, appointments, foods, metrics, weightTargetKg: Number(target) || null, loading: false, loaded: true });
  },

  async addExercise(input) {
    // Best-effort — if the lookup fails (offline, unsupported host, etc.) the
    // exercise still gets added with the URL but no thumbnail preview.
    const meta = input.videoUrl ? await getApi().media.fetchYouTubeThumbnail(input.videoUrl).catch(() => null) : null;
    const exercise: Exercise = {
      id: newId(),
      name: input.name,
      category: input.category,
      daysOfWeek: input.daysOfWeek,
      durationMinutes: input.durationMinutes ?? null,
      sets: input.sets ?? null,
      reps: input.reps ?? null,
      notes: input.notes ?? null,
      videoUrl: input.videoUrl ?? null,
      videoThumbnail: meta?.thumbnail ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('exercises', exercise);
    set({ exercises: [...get().exercises, exercise] });
  },

  async updateExercise(id, patch) {
    const before = get().exercises.find((e) => e.id === id);
    if (patch.videoUrl !== undefined && patch.videoUrl !== before?.videoUrl) {
      const meta = patch.videoUrl ? await getApi().media.fetchYouTubeThumbnail(patch.videoUrl).catch(() => null) : null;
      patch = { ...patch, videoThumbnail: meta?.thumbnail ?? null };
    }
    const updatedAt = nowIso();
    await getApi().db.update('exercises', id, { ...patch, updatedAt });
    set({ exercises: get().exercises.map((e) => (e.id === id ? { ...e, ...patch, updatedAt } : e)) });
  },

  async removeExercise(id) {
    const removed = get().exercises.find((e) => e.id === id);
    await getApi().db.remove('exercises', id);
    if (removed) announceDeleted('exercises', id, removed.name);
    set({ exercises: get().exercises.filter((e) => e.id !== id) });
  },

  async addAppointment(input) {
    const appointment: DoctorAppointment = {
      id: newId(),
      doctorName: input.doctorName,
      specialty: input.specialty ?? null,
      appointmentAt: input.appointmentAt,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('doctorAppointments', appointment);
    set({ appointments: [...get().appointments, appointment] });
  },

  async updateAppointment(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('doctorAppointments', id, { ...patch, updatedAt });
    set({ appointments: get().appointments.map((a) => (a.id === id ? { ...a, ...patch, updatedAt } : a)) });
  },

  async removeAppointment(id) {
    const removed = get().appointments.find((a) => a.id === id);
    await getApi().db.remove('doctorAppointments', id);
    if (removed) announceDeleted('doctorAppointments', id, removed.doctorName);
    set({ appointments: get().appointments.filter((a) => a.id !== id) });
  },

  async addFood(name, quantity, price) {
    const food: Food = {
      id: newId(),
      name,
      quantity,
      price,
      benefits: null,
      caloriesEstimate: null,
      considerations: null,
      aiGeneratedAt: null,
      aiProvider: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('foods', food);
    set({ foods: [food, ...get().foods] });

    void get().fetchFoodInfo(food.id);
  },

  async fetchFoodInfo(id) {
    const food = get().foods.find((f) => f.id === id);
    if (!food || get().pendingFoodIds.has(id)) return;
    const { [id]: _old, ...foodErrors } = get().foodErrors;
    set({ pendingFoodIds: new Set(get().pendingFoodIds).add(id), foodErrors });
    const result = await getApi()
      .food.generateInfo(food.name, food.quantity)
      .catch((e: Error) => ({ ok: false as const, error: e.message, info: undefined, provider: undefined }));
    if (result.ok && result.info) {
      const patch: Partial<Food> = {
        benefits: result.info.benefits,
        caloriesEstimate: result.info.caloriesEstimate,
        considerations: result.info.considerations,
        aiGeneratedAt: nowIso(),
        aiProvider: result.provider ?? null,
        updatedAt: nowIso(),
      };
      await getApi().db.update('foods', id, patch);
      set({ foods: get().foods.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
    } else {
      set({ foodErrors: { ...get().foodErrors, [id]: result.error ?? 'The AI did not answer.' } });
    }
    const pendingFoodIds = new Set(get().pendingFoodIds);
    pendingFoodIds.delete(id);
    set({ pendingFoodIds });
  },

  async removeFood(id) {
    const removed = get().foods.find((f) => f.id === id);
    await getApi().db.remove('foods', id);
    if (removed) announceDeleted('foods', id, removed.name);
    set({ foods: get().foods.filter((f) => f.id !== id) });
  },

  async addMetric(date, weight, unit, notes) {
    const metric: BodyMetric = {
      id: newId(),
      date,
      weight,
      unit,
      notes: notes ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('bodyMetrics', metric);
    set({ metrics: [metric, ...get().metrics] });
  },

  async updateMetric(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('bodyMetrics', id, { ...patch, updatedAt });
    set({ metrics: get().metrics.map((m) => (m.id === id ? { ...m, ...patch, updatedAt } : m)) });
  },

  async setWeightTarget(kg) {
    await getApi().settings.set(WEIGHT_TARGET_KEY, kg ? String(kg) : '');
    set({ weightTargetKg: kg });
  },

  async removeMetric(id) {
    const removed = get().metrics.find((m) => m.id === id);
    await getApi().db.remove('bodyMetrics', id);
    if (removed) announceDeleted('bodyMetrics', id, `${removed.weight} ${removed.unit}`);
    set({ metrics: get().metrics.filter((m) => m.id !== id) });
  },
}));
