// Local safety copies on the phone, in the app's private storage. The same idea as desktop's
// backups.ts, but fewer are kept: phone storage is tighter.

import { Directory, Filesystem } from '@capacitor/filesystem';
import type { MobileDataStore } from '@life-manager/db/src/capacitorDriver';
import { backupFileName, backupsToDelete, parseBackupFileName, toLocalDateKey, type BackupInfo, type BackupKind } from '@life-manager/shared';

const DIR = 'backups';
const LIMITS = { days: 3, weeks: 2, perEvent: 2 };

export type MobileBackups = ReturnType<typeof createMobileBackups>;

export function createMobileBackups(store: MobileDataStore) {
  async function list(): Promise<BackupInfo[]> {
    try {
      const { files } = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
      return files
        .flatMap((f) => {
          const parsed = parseBackupFileName(f.name);
          return parsed ? [{ id: f.name, ...parsed, size: f.size }] : [];
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      return []; // no backup made yet
    }
  }

  async function create(kind: BackupKind, sourcePath?: string): Promise<BackupInfo | null> {
    const from = sourcePath ?? (await store.getDatabaseFilePath());
    if (!from) return null;
    if (!sourcePath) await store.checkpoint(); // merge pending writes into the main file first
    await Filesystem.mkdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {});
    const now = new Date();
    const id = backupFileName(kind, now);
    await Filesystem.copy({ from, to: `${DIR}/${id}`, toDirectory: Directory.Data });
    for (const old of backupsToDelete(await list(), LIMITS)) {
      await Filesystem.deleteFile({ path: `${DIR}/${old}`, directory: Directory.Data }).catch(() => {});
    }
    return { id, kind, createdAt: now.toISOString(), size: 0 };
  }

  return {
    list,
    create,
    async createDailyIfDue() {
      const today = toLocalDateKey(new Date());
      const existing = await list();
      if (!existing.some((b) => b.kind === 'daily' && toLocalDateKey(new Date(b.createdAt)) === today)) await create('daily');
    },
    /** Absolute path of a backup from list(), or null if it's gone. */
    async pathOf(id: string): Promise<string | null> {
      if (!(await list()).some((b) => b.id === id)) return null;
      const { uri } = await Filesystem.getUri({ path: `${DIR}/${id}`, directory: Directory.Data });
      return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri;
    },
  };
}
