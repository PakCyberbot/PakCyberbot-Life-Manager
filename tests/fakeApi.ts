// A minimal in-memory stand-in for window.api, just enough to exercise packages/core's Zustand
// stores the same way the real Electron preload / mobile api layer would: list() filters out
// soft-deleted rows (deletedAt set), update()/remove() mutate a row in place, hardRemove() deletes
// it outright — the same DataStore contract every real driver (electronDriver.ts/
// capacitorDriver.ts) implements. Only `db` and `settings` are fleshed out for real, since that's
// all the store logic under test here actually calls; every other LifeManagerApi surface is a
// stub that throws if a test path accidentally reaches it — a loud failure beats a silent wrong
// answer if a future store starts calling something new.

import type { LifeManagerApi } from '@life-manager/core';

function notImplemented(name: string) {
  return (..._args: unknown[]) => {
    throw new Error(`fakeApi: "${name}" was called but this test's fake only implements db/settings`);
  };
}

export function createFakeApi(): LifeManagerApi {
  const tables = new Map<string, Map<string, Record<string, unknown>>>();
  const settingsStore = new Map<string, string>();

  function tableFor(name: string) {
    let t = tables.get(name);
    if (!t) {
      t = new Map();
      tables.set(name, t);
    }
    return t;
  }

  const db: LifeManagerApi['db'] = {
    async list<T>(table: string, where?: Record<string, unknown>) {
      let rows = [...tableFor(table).values()].filter((r) => r.deletedAt == null);
      if (where) {
        rows = rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v));
      }
      return rows as T[];
    },
    async get<T>(table: string, id: string) {
      const row = tableFor(table).get(id);
      return row && row.deletedAt == null ? (row as T) : null;
    },
    async create<T>(table: string, row: T) {
      tableFor(table).set((row as Record<string, unknown>).id as string, { ...(row as Record<string, unknown>) });
      return row;
    },
    async update(table: string, id: string, patch: Record<string, unknown>) {
      const row = tableFor(table).get(id);
      if (row) tableFor(table).set(id, { ...row, ...patch });
    },
    async remove(table: string, id: string) {
      const row = tableFor(table).get(id);
      if (row) tableFor(table).set(id, { ...row, deletedAt: new Date().toISOString() });
    },
    async hardRemove(table: string, id: string) {
      tableFor(table).delete(id);
    },
    async listDeleted<T>(table: string) {
      return [...tableFor(table).values()].filter((r) => r.deletedAt != null) as T[];
    },
    async restore(table: string, id: string) {
      const row = tableFor(table).get(id);
      if (row) tableFor(table).set(id, { ...row, deletedAt: null });
    },
  };

  const settings: LifeManagerApi['settings'] = {
    async get(key: string) {
      return settingsStore.get(key) ?? null;
    },
    async set(key: string, value: string) {
      settingsStore.set(key, value);
    },
  };

  return {
    db,
    settings,
    system: new Proxy({}, { get: (_t, p) => notImplemented(`system.${String(p)}`) }) as LifeManagerApi['system'],
    dialog: new Proxy({}, { get: (_t, p) => notImplemented(`dialog.${String(p)}`) }) as LifeManagerApi['dialog'],
    media: new Proxy({}, { get: (_t, p) => notImplemented(`media.${String(p)}`) }) as LifeManagerApi['media'],
    drive: new Proxy({}, { get: (_t, p) => notImplemented(`drive.${String(p)}`) }) as LifeManagerApi['drive'],
    backup: new Proxy({}, { get: (_t, p) => notImplemented(`backup.${String(p)}`) }) as LifeManagerApi['backup'],
    updates: new Proxy({}, { get: (_t, p) => notImplemented(`updates.${String(p)}`) }) as LifeManagerApi['updates'],
    storage: new Proxy({}, { get: (_t, p) => notImplemented(`storage.${String(p)}`) }) as LifeManagerApi['storage'],
    news: new Proxy({}, { get: (_t, p) => notImplemented(`news.${String(p)}`) }) as LifeManagerApi['news'],
    entertainment: new Proxy({}, { get: (_t, p) => notImplemented(`entertainment.${String(p)}`) }) as LifeManagerApi['entertainment'],
    earningWays: new Proxy({}, { get: (_t, p) => notImplemented(`earningWays.${String(p)}`) }) as LifeManagerApi['earningWays'],
    jobs: new Proxy({}, { get: (_t, p) => notImplemented(`jobs.${String(p)}`) }) as LifeManagerApi['jobs'],
    food: new Proxy({}, { get: (_t, p) => notImplemented(`food.${String(p)}`) }) as LifeManagerApi['food'],
    ai: new Proxy({}, { get: (_t, p) => notImplemented(`ai.${String(p)}`) }) as LifeManagerApi['ai'],
  };
}
