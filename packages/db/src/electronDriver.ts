// Desktop (Electron main process) implementation of DataStore, backed by sql.js.
//
// Why sql.js instead of better-sqlite3: better-sqlite3 is a native module that
// has to be rebuilt against Electron's ABI (via node-gyp/MSBuild on Windows),
// and that toolchain is known to choke on paths containing spaces/apostrophes —
// exactly what this project's folder name has. sql.js is SQLite compiled to
// WebAssembly: zero native compilation, works identically regardless of path,
// and runs unmodified in a browser too (handy once a web app target exists).
//
// Trade-off: the whole DB lives in memory and is explicitly exported to disk
// after writes. Fine for a personal app's data volume; debounced + flushed on
// quit so we're not thrashing disk on every keystroke.

import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';
import { COLUMN_MIGRATIONS, EPHEMERAL_TABLES, SCHEMA_STATEMENTS, TRASH_DAYS } from './schema';
import { planMerge, type MergeResult, type SqlReader } from './merge';
import type { DataStore } from './DataStore';
import { fillPictures, inlinePictures, movePicturesOut, packPictures, picturesInUse, replacePicture, type SyncPictureFolder } from './pictures';
import { moveSecretsOut, SECRET_SETTING_KEYS, type SecretStore } from './secrets';

const SAVE_DEBOUNCE_MS = 250;

// Seeded once, on first-ever launch only — two are yours, three are ours,
// none are attributed to a real person (safer than guessing/misattributing
// a famous "quote" that person never actually said).
const DEFAULT_QUOTES: string[] = [
  "Never waste time on entertainment that won't move your life forward.",
  "Someone else's story isn't yours to live.",
  'Discipline today is freedom tomorrow.',
  'A goal without a deadline is just a wish.',
  "You don't find time, you make it.",
];

function seedDefaultQuotes(db: Database) {
  const now = new Date().toISOString();
  for (const text of DEFAULT_QUOTES) {
    db.run('INSERT INTO quotes (id, text, author, createdAt, updatedAt, deletedAt) VALUES (?, ?, NULL, ?, ?, NULL)', [
      crypto.randomUUID(),
      text,
      now,
      now,
    ]);
  }
}

// One editable custom category (seeded with Cybersecurity, per the user's own
// example) plus three fixed built-ins. Country/city start with no
// locationValue set — News & Updates shows them as "set a location in
// Settings" until configured, rather than guessing one.
const DEFAULT_NEWS_CATEGORIES: { type: string; name: string; prompt: string | null }[] = [
  {
    type: 'custom',
    name: 'Cybersecurity',
    prompt: 'Latest news, techniques, threats, and updates in the field of cybersecurity.',
  },
  {
    type: 'global-politics',
    name: 'Global Politics',
    prompt: 'Major global political and policy developments that matter to people everywhere, not tied to one country.',
  },
  { type: 'country', name: 'Country News', prompt: null },
  { type: 'city', name: 'City News', prompt: null },
];

function seedDefaultNewsCategories(db: Database) {
  const now = new Date().toISOString();
  for (const cat of DEFAULT_NEWS_CATEGORIES) {
    db.run(
      'INSERT INTO newsCategories (id, type, name, prompt, locationValue, lastFetchedAt, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL)',
      [crypto.randomUUID(), cat.type, cat.name, cat.prompt, now, now]
    );
  }
}

const DEFAULT_TIME_TABLE_ID = 'default';

function seedDefaultTimeTable(db: Database) {
  const now = new Date().toISOString();
  db.run('INSERT INTO timeTables (id, name, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, NULL)', [
    DEFAULT_TIME_TABLE_ID,
    'Normal routine',
    now,
    now,
  ]);
}

// Exactly 7 rows per table (0=Sun..6=Sat) — seeded once per table and only
// ever updated from the UI afterward, never added to or removed from individually.
function seedDefaultDaySchedules(db: Database, tableId: string) {
  const now = new Date().toISOString();
  for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
    db.run(
      'INSERT INTO daySchedules (id, tableId, dayOfWeek, wakeTime, sleepTime, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
      [crypto.randomUUID(), tableId, dayOfWeek, '07:00', '23:00', now, now]
    );
  }
}

/** The desktop store adds a few methods beyond the generic DataStore shape:
 * - getSetting/setSetting: `settings` is keyed by `key`, not `id`, and
 *   keeps anything in SECRET_SETTING_KEYS in the device's SecretStore, not in the database.
 * - replaceNewsItems: `newsItems` holds only the latest fetch per category
 *   (hard-deleted and reinserted on refresh) rather than an ever-growing
 *   history, so it doesn't go through the soft-delete generic `remove()`. */
export interface ElectronDataStore extends DataStore {
  /** API keys or pictures were just moved out of the database, so Drive's copy still has them. */
  cleanedOnOpen: boolean;
  /** Names of the pictures the database refers to. */
  picturesInUse(): Promise<Set<string>>;
  /** Gives back the space of deleted rows, and saves. */
  shrink(): void;
  /** The whole database with its pictures inside, as a file to hand out. */
  exportComplete(): Promise<Uint8Array>;
  getSetting(key: string): string | null;
  /** A promise only for a secret: it's done once that is safely stored. */
  setSetting(key: string, value: string): void | Promise<void>;
  /** Forces an immediate synchronous write to disk, without closing the store — use before copying the DB file out. */
  flush(): void;
  /** Genuinely deletes the row (unlike `remove`, which only sets deletedAt). Used where soft-delete's "keep it around
   * for potential recovery" trade-off doesn't apply — e.g. Library books/videos, which can also carry a sizable
   * data: URI cover/thumbnail that shouldn't linger in the DB forever after the user explicitly deletes the item. */
  hardRemove(table: string, id: string): void;
  /** Rows currently in Trash for one table, most recently deleted first. */
  listDeleted<T>(table: string): T[];
  /** Brings a soft-deleted row back. */
  restore(table: string, id: string): void;
  /** Merges another copy of the database (raw file bytes) into this one, row by row. Calls
   * `beforeApply` only if there is something to change, so the caller can take a backup first. */
  mergeFrom(bytes: Uint8Array, lastSyncAt: string | null, beforeApply?: () => void): Promise<MergeResult>;
  replaceNewsItems(
    categoryId: string,
    items: Array<{
      id: string;
      title: string;
      summary: string | null;
      url: string;
      source: string | null;
      publishedAt: string | null;
      category?: string | null;
    }>
  ): void;
  replaceJobListings(
    searchId: string,
    items: Array<{
      id: string;
      title: string;
      company: string | null;
      location: string | null;
      url: string;
      source: string;
      tags: string | null;
      aiNote: string | null;
      postedAt: string | null;
    }>
  ): void;
}

/** Every SQLite file starts with these 16 bytes. */
export function looksLikeSqlite(bytes: Uint8Array): boolean {
  return bytes.length >= 100 && Buffer.from(bytes.subarray(0, 16)).toString('latin1') === 'SQLite format 3\0';
}

/** Renames `from` over `to`. Windows refuses while another program (antivirus, a backup tool) has the
 * target open, usually for a few milliseconds, so this retries briefly before giving up. */
export function replaceFile(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 10 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt);
    }
  }
}

export async function createElectronDataStore(dbFilePath: string, secrets: SecretStore, pictures: SyncPictureFolder): Promise<ElectronDataStore> {
  const SQL = await initSqlJs();

  const isFreshDb = !fs.existsSync(dbFilePath);
  const existing = isFreshDb ? null : fs.readFileSync(dbFilePath);
  // sql.js opens an empty or truncated file as a brand new database without complaint. That would
  // quietly replace someone's data with an empty app, so treat it as the damage it is.
  if (existing && !looksLikeSqlite(existing)) throw new Error('The database file is damaged.');
  const db: Database = existing ? new SQL.Database(existing) : new SQL.Database();
  for (const statement of SCHEMA_STATEMENTS) db.run(statement);

  // Lightweight column migration: `CREATE TABLE IF NOT EXISTS` in SCHEMA_STATEMENTS
  // only affects fresh tables, so a column added to an *existing* table (e.g.
  // Exercise's videoUrl, added after exercises already shipped) needs an
  // explicit ALTER TABLE for anyone who already has that table on disk. No
  // formal migration system exists yet — this is the ad hoc equivalent,
  // idempotent via a PRAGMA table_info check first.
  function ensureColumn(table: string, column: string, definition: string) {
    const stmt = db.prepare(`PRAGMA table_info(${table})`);
    const existing = new Set<string>();
    while (stmt.step()) {
      const row = stmt.getAsObject() as { name: string };
      existing.add(row.name);
    }
    stmt.free();
    if (!existing.has(column)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  for (const [table, column, definition] of COLUMN_MIGRATIONS) ensureColumn(table, column, definition);

  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  // Written to a temporary file and then swapped in, so a crash or power cut mid-save leaves the
  // previous good file in place instead of half a database.
  function writeToDisk() {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    const tempPath = `${dbFilePath}.saving`;
    const fd = fs.openSync(tempPath, 'w');
    try {
      fs.writeFileSync(fd, Buffer.from(db.export()));
      fs.fsyncSync(fd); // the swap is only safe once the bytes are really on disk
    } finally {
      fs.closeSync(fd);
    }
    replaceFile(tempPath, dbFilePath);
  }

  purgeOldTrash();

  // Per-table emptiness check rather than isFreshDb alone: a table added in
  // a later app version (e.g. quotes/newsCategories, both added after this
  // project's DB already existed) would otherwise never get seeded for
  // anyone who installed before that version — isFreshDb is only true once,
  // on a device's very first launch ever.
  function tableIsEmpty(table: string): boolean {
    const stmt = db.prepare(`SELECT COUNT(*) as count FROM ${table}`);
    stmt.step();
    const { count } = stmt.getAsObject() as { count: number };
    stmt.free();
    return count === 0;
  }

  if (tableIsEmpty('quotes')) seedDefaultQuotes(db);
  if (tableIsEmpty('newsCategories')) seedDefaultNewsCategories(db);
  // timeTables is a brand-new table, so it's empty both for a genuinely fresh install *and* for
  // an existing install upgrading into this feature — in the latter case ensureColumn above has
  // already backfilled every pre-existing daySchedules/timeSlots row to tableId 'default', so this
  // seed just gives that id a real name to display; daySchedules' own emptiness check still
  // correctly skips seeding 7 new rows for an install that already has them.
  if (tableIsEmpty('timeTables')) seedDefaultTimeTable(db);
  if (tableIsEmpty('daySchedules')) seedDefaultDaySchedules(db, DEFAULT_TIME_TABLE_ID);

  // Write the file immediately on first launch so it exists on disk right
  // away (useful for backups/discoverability), rather than only appearing
  // after the user's first create/update/remove.
  if (isFreshDb) writeToDisk();

  function persist() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(writeToDisk, SAVE_DEBOUNCE_MS);
  }

  function flush() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    writeToDisk();
  }

  function queryAll<T>(sql: string, params: unknown[] = []): T[] {
    const stmt = db.prepare(sql);
    stmt.bind(params as never);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    stmt.free();
    return rows;
  }

  function recordTombstone(table: string, id: string, at: string) {
    if (EPHEMERAL_TABLES.has(table)) return;
    db.run('INSERT OR REPLACE INTO tombstones (id, tableName, rowId, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, NULL)', [
      `${table}:${id}`,
      table,
      id,
      at,
      at,
    ]);
  }

  function purgeOldTrash() {
    const now = new Date();
    const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000).toISOString();
    for (const { name } of queryAll<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")) {
      if (['settings', 'tombstones', 'pictures'].includes(name) || name.startsWith('sqlite_')) continue;
      for (const { id } of queryAll<{ id: string }>(`SELECT id FROM ${name} WHERE deletedAt IS NOT NULL AND deletedAt < ?`, [cutoff])) {
        db.run(`DELETE FROM ${name} WHERE id = ?`, [id]);
        recordTombstone(name, id, now.toISOString());
      }
    }
  }

  const readOurs: SqlReader = async (sql, params) => queryAll(sql, params);
  const run = (sql: string, params: unknown[]) => void db.run(sql, params as never);
  const movedSecrets = await moveSecretsOut(readOurs, run, secrets);
  const cleanedOnOpen = (await takePicturesOut()) || movedSecrets;
  if (cleanedOnOpen) {
    db.run('VACUUM');
    writeToDisk();
  }

  async function takePicturesOut(): Promise<boolean> {
    try {
      return await movePicturesOut(readOurs, run, pictures);
    } catch (err) {
      console.error('[pictures] left in the database for now:', err); // for example a full disk
      return false;
    }
  }

  /** A value as it goes into the database. */
  function stored(value: unknown): unknown {
    let text = value;
    for (const { uri, type, base64 } of inlinePictures(value)) {
      try {
        text = replacePicture(String(text), uri, pictures.save(type, base64));
      } catch (err) {
        console.error('[pictures] kept in the database:', err);
      }
    }
    return text;
  }

  /** Rows as the app sees them. */
  function readRows<T>(sql: string, params?: unknown[]): T[] {
    const rows = queryAll<Record<string, unknown>>(sql, params);
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (typeof value === 'string' && value.includes('img:')) row[column] = fillPictures(value, (name) => pictures.read(name));
      }
    }
    return rows as T[];
  }

  return {
    cleanedOnOpen,

    picturesInUse: () => picturesInUse(readOurs),

    shrink() {
      db.run('VACUUM');
      flush();
    },

    async exportComplete() {
      const copy = new SQL.Database(db.export());
      try {
        await packPictures(readOurs, (sql, params) => void copy.run(sql, params as never), pictures);
        return copy.export();
      } finally {
        copy.close();
      }
    },

    list<T>(table: string, where?: Record<string, unknown>): T[] {
      let sql = `SELECT * FROM ${table} WHERE deletedAt IS NULL`;
      const params: unknown[] = [];
      for (const [column, value] of Object.entries(where ?? {})) {
        sql += ` AND ${column} = ?`;
        params.push(value);
      }
      sql += ' ORDER BY createdAt DESC';
      return readRows<T>(sql, params);
    },

    get<T>(table: string, id: string): T | null {
      return readRows<T>(`SELECT * FROM ${table} WHERE id = ?`, [id])[0] ?? null;
    },

    create<T extends Record<string, unknown>>(table: string, row: T): T {
      const columns = Object.keys(row);
      const placeholders = columns.map(() => '?').join(', ');
      db.run(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
        columns.map((c) => stored(row[c]) as never)
      );
      persist();
      return row;
    },

    update(table: string, id: string, patch: Record<string, unknown>): void {
      const columns = Object.keys(patch);
      if (columns.length === 0) return;
      const setClause = columns.map((c) => `${c} = ?`).join(', ');
      db.run(`UPDATE ${table} SET ${setClause} WHERE id = ?`, [
        ...columns.map((c) => stored(patch[c]) as never),
        id as never,
      ]);
      persist();
    },

    remove(table: string, id: string): void {
      db.run(`UPDATE ${table} SET deletedAt = ? WHERE id = ?`, [new Date().toISOString(), id]);
      persist();
    },

    hardRemove(table: string, id: string): void {
      db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
      recordTombstone(table, id, new Date().toISOString());
      persist();
    },

    listDeleted<T>(table: string): T[] {
      return readRows<T>(`SELECT * FROM ${table} WHERE deletedAt IS NOT NULL ORDER BY deletedAt DESC`);
    },

    restore(table: string, id: string): void {
      db.run(`UPDATE ${table} SET deletedAt = NULL, updatedAt = ? WHERE id = ?`, [new Date().toISOString(), id]);
      persist();
    },

    async mergeFrom(bytes, lastSyncAt, beforeApply): Promise<MergeResult> {
      const other = new SQL.Database(bytes);
      const readerFor = (database: Database): SqlReader => async (sql, params = []) => {
        const stmt = database.prepare(sql);
        stmt.bind(params as never);
        const rows: Record<string, unknown>[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        stmt.free();
        return rows;
      };
      try {
        const plan = await planMerge(readerFor(db), readerFor(other), { lastSyncAt });
        if (plan.statements.length > 0) {
          beforeApply?.();
          db.run('BEGIN');
          try {
            for (const { sql, params } of plan.statements) db.run(sql, params as never);
            db.run('COMMIT');
          } catch (err) {
            db.run('ROLLBACK');
            throw err;
          }
          await takePicturesOut(); // the other device may still have an older version of the app
          flush();
        }
        return { changed: plan.statements.length, localAhead: plan.localAhead, replace: plan.replace };
      } finally {
        other.close();
      }
    },

    getSetting(key: string): string | null {
      if (SECRET_SETTING_KEYS.has(key)) return secrets.get(key);
      return queryAll<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])[0]?.value ?? null;
    },

    setSetting(key: string, value: string): void | Promise<void> {
      if (SECRET_SETTING_KEYS.has(key)) return secrets.set(key, value);
      db.run(
        'INSERT INTO settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt',
        [key, value, new Date().toISOString()]
      );
      persist();
    },

    replaceNewsItems(categoryId, items): void {
      db.run('DELETE FROM newsItems WHERE categoryId = ?', [categoryId]);
      const now = new Date().toISOString();
      for (const item of items) {
        db.run(
          'INSERT INTO newsItems (id, categoryId, title, summary, url, source, publishedAt, category, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
          [item.id, categoryId, item.title, item.summary, item.url, item.source, item.publishedAt, item.category ?? null, now, now]
        );
      }
      persist();
    },

    replaceJobListings(searchId, items): void {
      db.run('DELETE FROM jobListings WHERE searchId = ?', [searchId]);
      const now = new Date().toISOString();
      for (const item of items) {
        db.run(
          'INSERT INTO jobListings (id, searchId, title, company, location, url, source, tags, aiNote, postedAt, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
          [item.id, searchId, item.title, item.company, item.location, item.url, item.source, item.tags, item.aiNote, item.postedAt, now, now]
        );
      }
      persist();
    },

    /** Forces an immediate synchronous write, without shutting the store down — use before copying the file out (export). */
    flush,

    close: flush,
  };
}
