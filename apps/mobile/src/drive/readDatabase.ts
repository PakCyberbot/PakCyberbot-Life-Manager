// Reads a database file that isn't the live one (Drive's copy, during a merge sync) using sql.js,
// the same SQLite build desktop runs on. The native plugin can only open databases by name from its
// own folder, and opening an untested download there is what damaged data in the past.

import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import type { SqlReader } from '@life-manager/db/src/merge';

export async function openDatabaseFile(bytes: Uint8Array): Promise<{ read: SqlReader; close: () => void }> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const db = new SQL.Database(bytes);
  return {
    async read(sql, params = []) {
      const stmt = db.prepare(sql);
      try {
        stmt.bind(params as never);
        const rows: Record<string, unknown>[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      } finally {
        stmt.free();
      }
    },
    close: () => db.close(),
  };
}
