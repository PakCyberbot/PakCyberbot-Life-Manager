import { describe, expect, it } from 'vitest';
import { backupFileName, backupsToDelete, parseBackupFileName, type BackupInfo, type BackupKind } from './backups';

const at = (kind: BackupKind, date: Date): BackupInfo => ({ id: backupFileName(kind, date), kind, createdAt: date.toISOString(), size: 1 });
const daysAgo = (n: number, hour = 9) => new Date(Date.UTC(2026, 11, 25 - n, hour));

describe('backups', () => {
  it('round-trips a file name, and ignores files that are not backups', () => {
    const d = daysAgo(0);
    expect(parseBackupFileName(backupFileName('before-pull', d))).toEqual({ kind: 'before-pull', createdAt: d.toISOString() });
    expect(parseBackupFileName('life-manager.sqlite')).toBeNull();
    expect(parseBackupFileName('..\\daily_2026-12-25T09-00-00-000Z.sqlite')).toBeNull();
  });

  it('keeps 7 days and 4 weeks of automatic copies out of 60 days', () => {
    const all = Array.from({ length: 60 }, (_, i) => at('daily', daysAgo(i)));
    const gone = new Set(backupsToDelete(all, { days: 7, weeks: 4, perEvent: 5 }));
    const kept = all.filter((b) => !gone.has(b.id)).map((b) => b.createdAt.slice(0, 10));
    expect(kept.slice(0, 7)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23', '2026-12-22', '2026-12-21', '2026-12-20', '2026-12-19']);
    expect(kept.slice(7)).toEqual(['2026-12-13', '2026-12-06']); // the newest of each older week
  });

  it('limits every other kind separately, newest first', () => {
    const all = [...Array(8)].map((_, i) => at('before-pull', daysAgo(i))).concat(at('manual', daysAgo(50)));
    expect(backupsToDelete(all, { days: 7, weeks: 4, perEvent: 5 })).toEqual(all.slice(5, 8).map((b) => b.id));
  });
});
