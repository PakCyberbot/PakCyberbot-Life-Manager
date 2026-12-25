// Mobile (Capacitor/Android) implementation of DataStore, backed by
// @capacitor-community/sqlite's native SQLite binding — the seam both
// DataStore.ts's and api.ts's top-of-file comments already anticipated.
//
// Reuses SCHEMA_STATEMENTS from schema.ts verbatim (same tables, same column
// names) so the exact same sqlite file format round-trips through Drive sync
// between desktop and mobile — this driver is a different way of reading/
// writing the same schema, not a different schema.

import { Filesystem } from '@capacitor/filesystem';
import { SQLiteConnection, CapacitorSQLite, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { COLUMN_MIGRATIONS, EPHEMERAL_TABLES, SCHEMA_STATEMENTS, TRASH_DAYS } from './schema';
import { planMerge, type MergeResult, type SqlReader } from './merge';
import { fillPictures, inlinePictures, movePicturesOut, packPictures, picturesIn, picturesInUse, replacePicture, type PictureFolder } from './pictures';
import { moveSecretsOut, SECRET_SETTING_KEYS, type SecretStore } from './secrets';

const DB_NAME = 'life-manager';

/** localStorage key holding a one-shot message for the UI when startup had to repair the database. */
export const DB_RECOVERY_NOTICE_KEY = 'dbRecoveryNotice';

// Same seed data as electronDriver.ts — kept in sync manually since this file
// can't share code across a Node-vs-WebView boundary that cleanly.
const DEFAULT_QUOTES: string[] = [
  "Never waste time on entertainment that won't move your life forward.",
  "Someone else's story isn't yours to live.",
  'Discipline today is freedom tomorrow.',
  'A goal without a deadline is just a wish.',
  "You don't find time, you make it.",
];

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

function uuid(): string {
  return crypto.randomUUID();
}

// The base DataStore interface (list/get/create/update/remove/close) is
// synchronous, matching sql.js's in-memory API — @capacitor-community/sqlite
// is inherently async (a real native call per operation), so this driver's
// shape is deliberately its own async interface rather than DataStore
// itself, mirroring ElectronDataStore's extra methods (minus flush/replaceX,
// which mobile doesn't need in Phase 1 — it never fetches News/Jobs itself)
// but with every method returning a Promise. Written out explicitly (not
// derived from DataStore via a mapped type) so each generic method's type
// parameter is preserved — a mapped type over a generic method collapses its
// type parameter to `unknown`, which broke callers like apps/mobile's
// mobileApi.ts (`store.list<T>(...)` returning `Promise<unknown[]>`).
export interface MobileDataStore {
  list<T>(table: string, where?: Record<string, unknown>): Promise<T[]>;
  get<T>(table: string, id: string): Promise<T | null>;
  create<T extends Record<string, unknown>>(table: string, row: T): Promise<T>;
  update(table: string, id: string, patch: Record<string, unknown>): Promise<void>;
  remove(table: string, id: string): Promise<void>;
  hardRemove(table: string, id: string): Promise<void>;
  /** Rows currently in Trash for one table, most recently deleted first. */
  listDeleted<T>(table: string): Promise<T[]>;
  /** Brings a soft-deleted row back. */
  restore(table: string, id: string): Promise<void>;
  /** Merges another copy of the database into this one, row by row. `readOther` queries that copy
   * (see drive/readDatabase.ts). Calls `beforeApply` only if there is something to change. */
  mergeFrom(readOther: SqlReader, lastSyncAt: string | null, beforeApply?: () => Promise<void>): Promise<MergeResult>;
  /** API keys or pictures were just moved out of the database, so Drive's copy still has them. */
  cleanedOnOpen: boolean;
  /** Names of the pictures the database refers to. */
  picturesInUse(): Promise<Set<string>>;
  /** Gives back the space of deleted rows. */
  shrink(): Promise<void>;
  /** Runs `copy` while the database file has its pictures inside, for handing the file out. */
  withPicturesInside<T>(copy: () => Promise<T>): Promise<T>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  /** The real on-device path of the native SQLite file (via SQLiteDBConnection.getUrl()) — the exact same
   * raw .sqlite format desktop's electronDriver.ts produces/consumes (this connection is opened with
   * 'no-encryption', so it's a plain unencrypted SQLite3 file), used for both local backup and Drive
   * push/pull so a file moves freely between the two apps. Empty string if it couldn't be resolved. */
  getDatabaseFilePath(): Promise<string>;
  /** Closes the live connection and overwrites the database file with new raw bytes (base64) — used when
   * the new bytes arrive as in-memory data (e.g. a picked file's content) rather than another file already
   * on disk (Drive's pull instead downloads straight to getDatabaseFilePath(), skipping this). The caller
   * reloads the app afterward; a fresh createCapacitorDataStore() call opens a new connection against the
   * freshly-written file, no explicit reopen needed here. */
  importRawDatabase(base64: string): Promise<void>;
  /** Merges any pages sitting in the native WAL sidecar file back into the main database file,
   * without closing the connection — call this right before reading the raw file bytes off disk
   * for any reason (Drive push uploads getDatabaseFilePath() directly while the connection stays
   * open, unlike pull/import). Without it, a push could silently upload a main file missing
   * whatever was last written but not yet checkpointed, since this driver's native connection
   * defaults to WAL journal mode. Best-effort — a failure here isn't fatal to the caller. */
  checkpoint(): Promise<void>;
  close(): Promise<void>;
}

export async function createCapacitorDataStore(secrets: SecretStore, pictures: PictureFolder): Promise<MobileDataStore> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);

  const consistency = await sqlite.checkConnectionsConsistency();
  const isConn = (await sqlite.isConnection(DB_NAME, false)).result;
  let db: SQLiteDBConnection =
    consistency.result && isConn
      ? await sqlite.retrieveConnection(DB_NAME, false)
      : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);

  // Resolved before open() — the plugin's getUrl() only needs the connection object to exist
  // (Database.java just returns its File path), so this works even when the file won't open,
  // which is exactly when the recovery below needs it.
  const dbFilePath = (await db.getUrl()).url ?? '';

  // A genuinely corrupted on-disk file used to throw here and propagate all the way up to
  // main.tsx's bootstrap() with nothing catching it — the app just sat on its "Loading your
  // data…" splash forever. Confirmed happening for real: a device that hit the since-fixed Auto
  // Sync infinite-pull-loop bug (see driveSync's own notes) reloaded repeatedly mid pull(), and a
  // reload interrupting an in-flight FileTransfer.downloadFile writing straight over this same
  // file left a truncated/malformed sqlite database behind — Android's own SQLite layer then
  // fails on the very first `PRAGMA journal_mode` it runs against the file, before this driver
  // ever gets a chance to run its own schema/migration statements.
  //
  // Self-heal. The plugin's own db.delete() can't do this — Database.java's deleteDB() tries to
  // open() the file first, purely to close it cleanly, so it throws the identical corruption error
  // instead of deleting anything (confirmed in the field: the app then dead-ended on the startup
  // error screen until the user cleared app storage by hand). @capacitor/filesystem's deleteFile/
  // copy *can* touch the raw file directly, so recovery goes through that instead:
  //   1. If Drive pull's `.prev` backup exists (mobileDriveSync.ts keeps the pre-pull file there),
  //      restore it — the device is back exactly as it was before the bad pull, Drive connection
  //      and all.
  //   2. Otherwise unlink the corrupted file and start from an empty database — the app boots,
  //      and the user can reconnect Drive in Settings and Pull their data back.
  // Either way a one-shot notice is left in localStorage for App.tsx to show, so this never
  // happens silently. If even a fresh database won't open, the error still propagates to
  // main.tsx's StartupErrorScreen.
  try {
    await db.open();
  } catch (openError) {
    console.warn('[capacitorDriver] db.open() failed — attempting recovery:', openError);
    if (!dbFilePath) throw new Error(`Could not open the local database (${String(openError)}).`);
    try {
      await sqlite.closeConnection(DB_NAME, false);
    } catch {
      // The connection may not be registered as open — fine, we only need the file released.
    }
    const removeFile = async (path: string) => {
      try {
        await Filesystem.deleteFile({ path });
      } catch {
        // Fine if it doesn't exist.
      }
    };
    for (const suffix of ['', '-wal', '-shm', '-journal']) await removeFile(`${dbFilePath}${suffix}`);

    let restoredBackup = false;
    try {
      await Filesystem.copy({ from: `${dbFilePath}.prev`, to: dbFilePath });
      restoredBackup = true;
    } catch {
      // No backup to restore — continue with a fresh, empty database.
    }

    const reopen = async () => {
      db = await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
      await db.open();
    };
    try {
      await reopen();
    } catch (restoreError) {
      if (!restoredBackup) {
        throw new Error(`Could not open the local database, even after resetting it (${String(restoreError)}).`);
      }
      // The backup itself was bad too — fall back to a fresh database.
      try {
        await sqlite.closeConnection(DB_NAME, false);
      } catch {
        // As above.
      }
      for (const suffix of ['', '-wal', '-shm', '-journal']) await removeFile(`${dbFilePath}${suffix}`);
      restoredBackup = false;
      await reopen();
    }
    try {
      localStorage.setItem(
        DB_RECOVERY_NOTICE_KEY,
        restoredBackup
          ? 'Your local data was damaged and has been restored to how it was before the last Drive pull.'
          : 'Your local data was damaged and has been reset. Reconnect Google Drive in Settings and Pull to get your data back.'
      );
    } catch {
      // Best-effort notice only.
    }
  }

  for (const statement of SCHEMA_STATEMENTS) await db.execute(statement);

  // Same ad hoc column-migration helper as electronDriver.ts, same PRAGMA
  // table_info approach — just against the native plugin's query() method.
  async function ensureColumn(table: string, column: string, definition: string) {
    const info = await db.query(`PRAGMA table_info(${table})`);
    const existing = new Set((info.values ?? []).map((row) => row.name as string));
    if (!existing.has(column)) {
      await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  for (const [table, column, definition] of COLUMN_MIGRATIONS) await ensureColumn(table, column, definition);

  async function tableIsEmpty(table: string): Promise<boolean> {
    const result = await db.query(`SELECT COUNT(*) as count FROM ${table}`);
    return ((result.values?.[0]?.count as number) ?? 0) === 0;
  }

  if (await tableIsEmpty('quotes')) {
    const now = new Date().toISOString();
    for (const text of DEFAULT_QUOTES) {
      await db.run('INSERT INTO quotes (id, text, author, createdAt, updatedAt, deletedAt) VALUES (?, ?, NULL, ?, ?, NULL)', [
        uuid(),
        text,
        now,
        now,
      ]);
    }
  }
  if (await tableIsEmpty('newsCategories')) {
    const now = new Date().toISOString();
    for (const cat of DEFAULT_NEWS_CATEGORIES) {
      await db.run(
        'INSERT INTO newsCategories (id, type, name, prompt, locationValue, lastFetchedAt, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL)',
        [uuid(), cat.type, cat.name, cat.prompt, now, now]
      );
    }
  }
  // timeTables is brand new, so it's empty on an upgrading install too — ensureColumn above has
  // already backfilled every pre-existing daySchedules/timeSlots row to tableId 'default', so this
  // just gives that id a real name; daySchedules' own emptiness check still correctly skips
  // reseeding for an install that already has its 7 rows.
  if (await tableIsEmpty('timeTables')) {
    const now = new Date().toISOString();
    await db.run('INSERT INTO timeTables (id, name, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, NULL)', [
      'default',
      'Normal routine',
      now,
      now,
    ]);
  }
  if (await tableIsEmpty('daySchedules')) {
    const now = new Date().toISOString();
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
      await db.run(
        'INSERT INTO daySchedules (id, tableId, dayOfWeek, wakeTime, sleepTime, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
        [uuid(), 'default', dayOfWeek, '07:00', '23:00', now, now]
      );
    }
  }

  // Real bug found in the field: pulling a Drive-synced database onto a device reliably produced
  // the exact "database disk image is malformed" corruption on the very next open — not the
  // already-fixed infinite-loop scenario, a single ordinary pull. Root cause: this plugin's
  // native connection (SQLCipher-based even in 'no-encryption' mode) defaults to WAL journal
  // mode, which keeps a `<db>-wal`/`<db>-shm` sidecar pair alongside the main file for pages not
  // yet merged in. A plain `sqlite.closeConnection()` relies on SQLite's own implicit final
  // checkpoint to clean those up, which isn't guaranteed to fully succeed — and both Drive's
  // pull() and local backup's importRawDatabase() immediately overwrite *only* the main file
  // afterward (via FileTransfer.downloadFile / Filesystem.writeFile), never touching the sidecar
  // files at all. A leftover, now-stale WAL/SHM pair sitting next to a completely different main
  // file's bytes the instant the download lands is exactly the kind of inconsistency that
  // produces this failure on next open. Fixed two ways, belt and braces: explicitly switching to
  // `PRAGMA journal_mode=DELETE` before closing forces a real checkpoint and merges/removes the
  // WAL pair as a side effect of leaving WAL mode at all (not relying on an implicit one), and
  // the sidecar files are also explicitly deleted outright right before the overwrite regardless
  // of whether the checkpoint fully cleaned them up.
  async function checkpointAndClose(): Promise<void> {
    try {
      // Switching a WAL-mode connection to DELETE needs an exclusive lock, which — unlike a
      // missing table or a bad query — can genuinely just sit and wait rather than fail fast if
      // anything else has so much as a pending read against this connection. A hard timeout here
      // is deliberate insurance: this pragma is pure cleanup (the sidecar-file deletion below is
      // the real backstop for pull()/importRawDatabase() either way), so it must never be able to
      // turn a close() call into the operation that hangs forever.
      await Promise.race([
        db.execute('PRAGMA journal_mode=DELETE'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('journal_mode=DELETE timed out')), 3000)),
      ]);
    } catch {
      // Best-effort — if the pragma itself fails or times out, closing is still attempted below
      // rather than leaving the connection open.
    }
    await sqlite.closeConnection(DB_NAME, false);
    // Belt and braces, every time this connection closes (not just before importRawDatabase's own
    // overwrite): the pragma above should already remove these as a side effect of leaving WAL
    // mode, but that isn't guaranteed to fully succeed, and close() is also exactly what
    // mobileDriveSync.ts's pull() calls right before FileTransfer.downloadFile overwrites the
    // main file out from under whatever sidecar state is left — the same hazard, reached through
    // a different caller.
    if (dbFilePath) {
      for (const suffix of ['-wal', '-shm', '-journal']) {
        try {
          await Filesystem.deleteFile({ path: `${dbFilePath}${suffix}` });
        } catch {
          // Fine if it doesn't exist — this is pure cleanup, not a required step.
        }
      }
    }
  }

  async function recordTombstone(table: string, id: string, at: string) {
    if (EPHEMERAL_TABLES.has(table)) return;
    await db.run(
      'INSERT OR REPLACE INTO tombstones (id, tableName, rowId, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, NULL)',
      [`${table}:${id}`, table, id, at, at]
    );
  }

  const cutoff = new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
  const allTables = (await db.query("SELECT name FROM sqlite_master WHERE type = 'table'")).values ?? [];
  for (const { name } of allTables as { name: string }[]) {
    if (['settings', 'tombstones', 'pictures', 'android_metadata'].includes(name) || name.startsWith('sqlite_')) continue;
    const old = (await db.query(`SELECT id FROM ${name} WHERE deletedAt IS NOT NULL AND deletedAt < ?`, [cutoff])).values ?? [];
    for (const { id } of old as { id: string }[]) {
      await db.run(`DELETE FROM ${name} WHERE id = ?`, [id]);
      await recordTombstone(name, id, new Date().toISOString());
    }
  }

  const readOurs: SqlReader = async (sql, params = []) => (await db.query(sql, params as never[])).values ?? [];
  const run = (sql: string, params: unknown[]) => db.run(sql, params as never[]);
  const vacuum = () => db.execute('VACUUM', false); // not allowed inside a transaction
  const movedSecrets = await moveSecretsOut(readOurs, run, secrets);
  const cleanedOnOpen = (await takePicturesOut()) || movedSecrets;
  if (cleanedOnOpen) await vacuum();

  async function takePicturesOut(): Promise<boolean> {
    try {
      return await movePicturesOut(readOurs, run, pictures);
    } catch (err) {
      console.error('[pictures] left in the database for now:', err); // for example a full disk
      return false;
    }
  }

  /** A value as it goes into the database. */
  async function stored(value: unknown): Promise<unknown> {
    let text = value;
    for (const { uri, type, base64 } of inlinePictures(value)) {
      try {
        text = replacePicture(String(text), uri, await pictures.save(type, base64));
      } catch (err) {
        console.error('[pictures] kept in the database:', err);
      }
    }
    return text;
  }

  /** Rows as the app sees them. */
  async function readRows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const rows = await readOurs(sql, params);
    await Promise.all(
      rows.map(async (row) => {
        for (const [column, value] of Object.entries(row)) {
          if (typeof value !== 'string' || !value.includes('img:')) continue;
          const found = new Map<string, string | null>();
          for (const name of picturesIn(value)) found.set(name, await pictures.read(name));
          row[column] = fillPictures(value, (name) => found.get(name));
        }
      })
    );
    return rows as T[];
  }

  return {
    cleanedOnOpen,

    picturesInUse: () => picturesInUse(readOurs),

    shrink: async () => void (await vacuum()),

    async withPicturesInside(copy) {
      try {
        await packPictures(readOurs, run, pictures);
        return await copy();
      } finally {
        // If the app is closed before this, the next start empties the table.
        await db.run('DROP TABLE IF EXISTS pictures', []);
        await vacuum();
      }
    },

    async list<T>(table: string, where?: Record<string, unknown>): Promise<T[]> {
      let sql = `SELECT * FROM ${table} WHERE deletedAt IS NULL`;
      const params: unknown[] = [];
      for (const [column, value] of Object.entries(where ?? {})) {
        sql += ` AND ${column} = ?`;
        params.push(value);
      }
      sql += ' ORDER BY createdAt DESC';
      return readRows<T>(sql, params);
    },

    async get<T>(table: string, id: string): Promise<T | null> {
      return (await readRows<T>(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0] ?? null;
    },

    async create<T extends Record<string, unknown>>(table: string, row: T): Promise<T> {
      const columns = Object.keys(row);
      const placeholders = columns.map(() => '?').join(', ');
      await db.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`, (await Promise.all(columns.map((c) => stored(row[c])))) as never[]);
      return row;
    },

    async update(table: string, id: string, patch: Record<string, unknown>): Promise<void> {
      const columns = Object.keys(patch);
      if (columns.length === 0) return;
      const setClause = columns.map((c) => `${c} = ?`).join(', ');
      await db.run(`UPDATE ${table} SET ${setClause} WHERE id = ?`, [...(await Promise.all(columns.map((c) => stored(patch[c])))), id] as never[]);
    },

    async remove(table: string, id: string): Promise<void> {
      await db.run(`UPDATE ${table} SET deletedAt = ? WHERE id = ?`, [new Date().toISOString(), id]);
    },

    async hardRemove(table: string, id: string): Promise<void> {
      await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
      await recordTombstone(table, id, new Date().toISOString());
    },

    async listDeleted<T>(table: string): Promise<T[]> {
      return readRows<T>(`SELECT * FROM ${table} WHERE deletedAt IS NOT NULL ORDER BY deletedAt DESC`);
    },

    async restore(table: string, id: string): Promise<void> {
      await db.run(`UPDATE ${table} SET deletedAt = NULL, updatedAt = ? WHERE id = ?`, [new Date().toISOString(), id]);
    },

    async mergeFrom(readOther, lastSyncAt, beforeApply): Promise<MergeResult> {
      const plan = await planMerge(readOurs, readOther, { lastSyncAt });
      if (plan.statements.length > 0) {
        await beforeApply?.();
        // One transaction (the plugin's `true`): either every change lands or none do.
        await db.executeSet(
          plan.statements.map(({ sql, params }) => ({ statement: sql, values: params as never[] })),
          true
        );
        await takePicturesOut(); // the other device may still have an older version of the app
      }
      return { changed: plan.statements.length, localAhead: plan.localAhead, replace: plan.replace };
    },

    async getSetting(key: string): Promise<string | null> {
      if (SECRET_SETTING_KEYS.has(key)) return secrets.get(key);
      const result = await db.query('SELECT value FROM settings WHERE key = ?', [key]);
      return (result.values?.[0]?.value as string | undefined) ?? null;
    },

    async setSetting(key: string, value: string): Promise<void> {
      if (SECRET_SETTING_KEYS.has(key)) return secrets.set(key, value);
      await db.run(
        'INSERT INTO settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt',
        [key, value, new Date().toISOString()]
      );
    },

    async getDatabaseFilePath(): Promise<string> {
      return dbFilePath;
    },

    async importRawDatabase(base64: string): Promise<void> {
      if (!dbFilePath) throw new Error('Could not resolve the database file path.');
      await checkpointAndClose();
      await Filesystem.writeFile({ path: dbFilePath, data: base64 });
    },

    async checkpoint(): Promise<void> {
      try {
        await db.execute('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // Best-effort — the caller (Drive push) still uploads whatever's on disk either way.
      }
    },

    async close(): Promise<void> {
      await checkpointAndClose();
    },
  };
}
