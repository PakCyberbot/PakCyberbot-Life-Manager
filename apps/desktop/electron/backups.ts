// Local safety copies of the database, in a "backups" folder next to it.

import fs from 'node:fs';
import path from 'node:path';
import { backupFileName, backupsToDelete, parseBackupFileName, toLocalDateKey, type BackupInfo, type BackupKind } from '@life-manager/shared';

const LIMITS = { days: 7, weeks: 4, perEvent: 5 };

export function createBackups(dbPath: string) {
  const dir = path.join(path.dirname(dbPath), 'backups');

  function list(): BackupInfo[] {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .flatMap((name) => {
        const parsed = parseBackupFileName(name);
        return parsed ? [{ id: name, ...parsed, size: fs.statSync(path.join(dir, name)).size }] : [];
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function prune() {
    for (const id of backupsToDelete(list(), LIMITS)) fs.rmSync(path.join(dir, id), { force: true });
  }

  /** Copies the database as it is on disk (flush the store first), or saves the given bytes. */
  function create(kind: BackupKind, bytes?: Uint8Array): BackupInfo | null {
    if (!bytes && !fs.existsSync(dbPath)) return null;
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date();
    const id = backupFileName(kind, now);
    const target = path.join(dir, id);
    if (bytes) fs.writeFileSync(target, bytes);
    else fs.copyFileSync(dbPath, target);
    prune();
    return { id, kind, createdAt: now.toISOString(), size: fs.statSync(target).size };
  }

  return {
    list,
    create,
    createDailyIfDue() {
      const today = toLocalDateKey(new Date());
      if (!list().some((b) => b.kind === 'daily' && toLocalDateKey(new Date(b.createdAt)) === today)) create('daily');
    },
    /** Full path of a backup from list(). Anything else, including a made-up path, gives null. */
    pathOf(id: string): string | null {
      return list().some((b) => b.id === id) ? path.join(dir, id) : null;
    },
  };
}

export type Backups = ReturnType<typeof createBackups>;
