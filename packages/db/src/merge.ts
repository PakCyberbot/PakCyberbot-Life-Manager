// Row-by-row merge of two copies of the database, used by Drive sync on both platforms.
//
// Sync used to replace the whole file in whichever direction it ran, so two devices edited between
// syncs meant one side's edits vanished. This compares the copies row by row instead: the newest
// version of each row wins, and a deletion counts as an edit made at the time of deleting.
//
// It only *plans*. The caller runs the returned statements in one transaction against the local
// database, which keeps this file free of sql.js/Capacitor and easy to test.

import { EPHEMERAL_TABLES } from './schema';
import { SECRET_SETTING_KEYS } from './secrets';

export type SqlRow = Record<string, unknown>;
export type SqlReader = (sql: string, params?: unknown[]) => Promise<SqlRow[]>;

export interface SqlStatement {
  sql: string;
  params: unknown[];
}

export interface MergePlan {
  /** Changes to make to the local database. */
  statements: SqlStatement[];
  /** True when this device has something the other copy lacks, so the result needs uploading. */
  localAhead: boolean;
  /** Set when one side was deliberately made the master copy (see DATA_EPOCH_KEY): merging would
   * undo that choice, so the older side has to be replaced outright. */
  replace: 'local' | 'remote' | null;
}

export interface MergeResult {
  changed: number;
  localAhead: boolean;
  replace: 'local' | 'remote' | null;
}

/** Stamped when someone picks "keep this device" (e.g. after restoring an old backup). A merge would
 * otherwise bring every newer row straight back from the other device. */
export const DATA_EPOCH_KEY = 'dataEpoch';

/** Facts about one device, never merged: signing out or switching a PDF reader here must not change
 * the other device. */
const DEVICE_LOCAL_SETTINGS: ReadonlySet<string> = new Set([
  // An app from before 1.5 still puts its keys in the copy it uploads.
  ...SECRET_SETTING_KEYS,
  'googleConnectedEmail',
  'autoSyncEnabled',
  'readerPath',
  'readerType',
  DATA_EPOCH_KEY,
]);

/** Rows every install seeds for itself under random ids. Two devices set up separately hold the same
 * row twice, so these are also matched by what they are, not only by id. */
const NATURAL_KEYS: Record<string, string[]> = {
  daySchedules: ['tableId', 'dayOfWeek'],
  quotes: ['text'],
  newsCategories: ['type', 'name'],
};
const SEEDED_TABLES: ReadonlySet<string> = new Set([...Object.keys(NATURAL_KEYS), 'timeTables']);

/** Whole documents, where "newest wins" could discard a lot of work. If both sides changed since the
 * last sync, the losing version is kept as a copy. */
const COPY_ON_CONFLICT: ReadonlySet<string> = new Set(['mindMaps', 'notes']);

const GROUP_COLUMN: Record<string, string> = { newsItems: 'categoryId', jobListings: 'searchId' };

const text = (value: unknown) => (value == null ? '' : String(value));

/** When a row last changed. An untouched seeded row counts as oldest, so a fresh install's defaults
 * never beat the times someone actually set on their other device. */
function stampOf(table: string, row: SqlRow): string {
  const updated = text(row.updatedAt);
  const deleted = text(row.deletedAt);
  if (!deleted && SEEDED_TABLES.has(table) && updated === text(row.createdAt)) return '';
  return deleted > updated ? deleted : updated;
}

async function columnsOf(read: SqlReader, table: string): Promise<string[]> {
  return (await read(`PRAGMA table_info(${table})`)).map((c) => text(c.name));
}

function insertRow(table: string, columns: string[], row: SqlRow): SqlStatement {
  return {
    sql: `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    params: columns.map((c) => row[c] ?? null),
  };
}

export async function planMerge(
  local: SqlReader,
  remote: SqlReader,
  options: { lastSyncAt?: string | null; newId?: () => string } = {}
): Promise<MergePlan> {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const statements: SqlStatement[] = [];
  let localAhead = false;

  const tableNames = async (read: SqlReader) =>
    new Set((await read("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => text(r.name)));
  const [localTables, remoteTables] = [await tableNames(local), await tableNames(remote)];
  if (!remoteTables.has('settings') || !remoteTables.has('goals')) {
    throw new Error("The file in Drive isn't a Life Manager database.");
  }

  // --- Settings, and whether to merge at all ---------------------------------------------------
  const readSettings = async (read: SqlReader) => {
    const hasStamp = (await columnsOf(read, 'settings')).includes('updatedAt');
    const rows = await read(`SELECT key, value${hasStamp ? ', updatedAt' : ''} FROM settings`);
    return new Map(rows.map((r) => [text(r.key), r]));
  };
  const localSettings = await readSettings(local);
  const remoteSettings = await readSettings(remote);

  const localEpoch = text(localSettings.get(DATA_EPOCH_KEY)?.value);
  const remoteEpoch = text(remoteSettings.get(DATA_EPOCH_KEY)?.value);
  if (localEpoch !== remoteEpoch) {
    const replace = remoteEpoch > localEpoch ? 'local' : 'remote';
    return { statements: [], localAhead: replace === 'remote', replace };
  }

  const setSetting = (row: SqlRow) =>
    statements.push({
      sql: 'INSERT OR REPLACE INTO settings (key, value, updatedAt) VALUES (?, ?, ?)',
      params: [row.key, row.value ?? null, row.updatedAt ?? null],
    });
  for (const [key, theirs] of remoteSettings) {
    if (DEVICE_LOCAL_SETTINGS.has(key)) continue;
    const ours = localSettings.get(key);
    if (!ours) {
      setSetting(theirs);
      continue;
    }
    if (text(ours.value) === text(theirs.value)) continue;
    const [a, b] = [text(ours.updatedAt), text(theirs.updatedAt)];
    // Settings saved before updatedAt existed tie at ''. Any fixed rule works as long as both
    // devices reach the same answer, otherwise they'd overwrite each other forever.
    const theirsWins = a === b ? text(theirs.value) > text(ours.value) : b > a;
    if (theirsWins) setSetting(theirs);
    else localAhead = true;
  }
  for (const [key, ours] of localSettings) {
    if (!DEVICE_LOCAL_SETTINGS.has(key) && !remoteSettings.has(key) && text(ours.value)) localAhead = true;
  }

  // --- Tombstones --------------------------------------------------------------------------------
  const readTombstones = async (read: SqlReader, tables: Set<string>) =>
    new Map(
      (tables.has('tombstones') ? await read('SELECT * FROM tombstones') : []).map((r) => [text(r.id), r])
    );
  const localTombs = await readTombstones(local, localTables);
  const remoteTombs = await readTombstones(remote, remoteTables);
  const tombStamp = (tombs: Map<string, SqlRow>, table: string, id: string) => {
    const tomb = tombs.get(`${table}:${id}`);
    return tomb ? text(tomb.updatedAt) : null;
  };
  for (const [id, tomb] of remoteTombs) {
    if (!localTombs.has(id)) {
      statements.push(insertRow('tombstones', ['id', 'tableName', 'rowId', 'createdAt', 'updatedAt', 'deletedAt'], tomb));
    }
  }
  if ([...localTombs.keys()].some((id) => !remoteTombs.has(id))) localAhead = true;

  // --- Ordinary tables ---------------------------------------------------------------------------
  // Table and column names below always come from the *local* schema, never from the downloaded file.
  for (const table of localTables) {
    if (table === 'settings' || table === 'tombstones' || table.startsWith('sqlite_') || table === 'android_metadata') continue;
    const localColumns = await columnsOf(local, table);
    if (!localColumns.includes('id')) continue;

    if (!remoteTables.has(table)) {
      if ((await local(`SELECT id FROM ${table} LIMIT 1`)).length > 0) localAhead = true;
      continue;
    }
    const remoteColumns = new Set(await columnsOf(remote, table));
    const columns = localColumns.filter((c) => remoteColumns.has(c));

    if (EPHEMERAL_TABLES.has(table)) {
      if (await mergeGroups(table, columns)) localAhead = true;
      continue;
    }

    const naturalKey = NATURAL_KEYS[table];
    // Only ids and dates here. Full rows can carry large inlined images, so they're read one at a
    // time, and only when they're actually going to be copied.
    const wanted = ['id', 'createdAt', 'updatedAt', 'deletedAt', ...(naturalKey ?? [])];
    const index = async (read: SqlReader, available: (c: string) => boolean) =>
      new Map(
        (await read(`SELECT ${wanted.filter(available).join(', ')} FROM ${table}`)).map((r) => [text(r.id), r])
      );
    const ours = await index(local, (c) => localColumns.includes(c));
    const theirs = await index(remote, (c) => remoteColumns.has(c));
    const full = async (read: SqlReader, id: string) => (await read(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0];

    const twinKey = (r: SqlRow) => JSON.stringify((naturalKey ?? []).map((c) => text(r[c])));
    const twins = new Map<string, SqlRow>();
    if (naturalKey) {
      for (const r of ours.values()) if (!text(r.deletedAt) && !theirs.has(text(r.id))) twins.set(twinKey(r), r);
    }
    const pairedLocalIds = new Set<string>();

    for (const [id, their] of theirs) {
      const theirStamp = stampOf(table, their);
      const our = ours.get(id);

      if (!our) {
        const deletedHere = tombStamp(localTombs, table, id);
        if (deletedHere !== null && deletedHere >= theirStamp) {
          localAhead = true;
          continue;
        }
        const twin = text(their.deletedAt) ? undefined : twins.get(twinKey(their));
        if (naturalKey && twin) {
          // Same seeded row under two ids: keep the newer contents under the lower id, which both
          // devices will agree on.
          const twinId = text(twin.id);
          twins.delete(twinKey(their));
          pairedLocalIds.add(twinId);
          const theirsWins = theirStamp > stampOf(table, twin);
          const keepId = twinId < id ? twinId : id;
          if (theirsWins || keepId !== twinId) {
            const contents = theirsWins ? await full(remote, id) : await full(local, twinId);
            statements.push({ sql: `DELETE FROM ${table} WHERE id = ?`, params: [twinId] });
            statements.push(insertRow(table, columns, { ...contents, id: keepId }));
            if (table === 'newsCategories' && keepId !== twinId) {
              statements.push({ sql: 'UPDATE newsItems SET categoryId = ? WHERE categoryId = ?', params: [keepId, twinId] });
            }
          }
          if (!theirsWins || keepId !== id) localAhead = true;
          continue;
        }
        statements.push(insertRow(table, columns, await full(remote, id)));
        continue;
      }

      const ourStamp = stampOf(table, our);
      if (ourStamp === theirStamp) continue;

      const since = options.lastSyncAt;
      const bothChanged = !!since && ourStamp > since && theirStamp > since && !text(our.deletedAt) && !text(their.deletedAt);
      if (bothChanged && COPY_ON_CONFLICT.has(table)) {
        const loser = ourStamp > theirStamp ? await full(remote, id) : await full(local, id);
        statements.push(insertRow(table, columns, { ...loser, id: newId(), title: `${text(loser.title)} (other device's version)` }));
        localAhead = true;
      }

      if (theirStamp > ourStamp) {
        const row = await full(remote, id);
        const set = columns.filter((c) => c !== 'id');
        statements.push({
          // Only if the row is still as it was read: protects an edit made here while planning.
          sql: `UPDATE ${table} SET ${set.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND updatedAt IS ? AND deletedAt IS ?`,
          params: [...set.map((c) => row[c] ?? null), id, our.updatedAt ?? null, our.deletedAt ?? null],
        });
      } else {
        localAhead = true;
      }
    }

    for (const [id, our] of ours) {
      if (theirs.has(id) || pairedLocalIds.has(id)) continue;
      const deletedThere = tombStamp(remoteTombs, table, id);
      if (deletedThere !== null && deletedThere >= stampOf(table, our)) {
        statements.push({ sql: `DELETE FROM ${table} WHERE id = ?`, params: [id] });
      } else {
        localAhead = true;
      }
    }
  }

  return { statements, localAhead, replace: null };

  /** News and job results: whichever device refreshed a category last provides all of its rows. */
  async function mergeGroups(table: string, columns: string[]): Promise<boolean> {
    const group = GROUP_COLUMN[table];
    const latest = async (read: SqlReader) =>
      new Map(
        (await read(`SELECT ${group} AS g, MAX(createdAt) AS latest FROM ${table} GROUP BY ${group}`)).map((r) => [
          text(r.g),
          text(r.latest),
        ])
      );
    const ours = await latest(local);
    const theirs = await latest(remote);
    let ahead = false;
    for (const [id, theirLatest] of theirs) {
      const ourLatest = ours.get(id) ?? '';
      if (theirLatest > ourLatest) {
        statements.push({ sql: `DELETE FROM ${table} WHERE ${group} = ?`, params: [id] });
        for (const row of await remote(`SELECT * FROM ${table} WHERE ${group} = ?`, [id])) {
          statements.push(insertRow(table, columns, row));
        }
      } else if (ourLatest > theirLatest) {
        ahead = true;
      }
    }
    for (const id of ours.keys()) if (!theirs.has(id)) ahead = true;
    return ahead;
  }
}
