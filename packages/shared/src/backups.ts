// Local safety copies of the database: which kinds exist, and which old ones to delete.

export type BackupKind = 'daily' | 'before-sync' | 'before-pull' | 'before-import' | 'before-restore' | 'drive-copy' | 'manual';

export interface BackupInfo {
  /** The backup's file name, which is also how it's asked for when restoring. */
  id: string;
  kind: BackupKind;
  createdAt: string;
  size: number;
}

export const BACKUP_KIND_LABEL: Record<BackupKind, string> = {
  daily: 'Automatic',
  'before-sync': 'Before a sync',
  'before-pull': 'Before replacing with Drive',
  'before-import': 'Before an import',
  'before-restore': 'Before a restore',
  'drive-copy': "Drive's version, before it was replaced",
  manual: 'Made by you',
};

/** e.g. "daily_2026-12-25T09-30-00-000Z.sqlite" (no colons, which Windows doesn't allow). */
export function backupFileName(kind: BackupKind, at: Date): string {
  return `${kind}_${at.toISOString().replace(/[:.]/g, '-')}.sqlite`;
}

export function parseBackupFileName(name: string): { kind: BackupKind; createdAt: string } | null {
  const m = name.match(/^([a-z-]+)_(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z\.sqlite$/);
  if (!m || !(m[1] in BACKUP_KIND_LABEL)) return null;
  return { kind: m[1] as BackupKind, createdAt: `${m[2]}T${m[3]}:${m[4]}:${m[5]}.${m[6]}Z` };
}

export interface BackupLimits {
  days: number;
  weeks: number;
  /** How many to keep of each other kind. */
  perEvent: number;
}

/** Keeps the newest automatic copy of each of the last `days` days and of each of the last `weeks`
 * weeks that have one, plus the newest `perEvent` of every other kind. */
export function backupsToDelete(backups: BackupInfo[], limits: BackupLimits): string[] {
  const newestFirst = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const keep = new Set<string>();
  const days = new Set<string>();
  const weeks = new Set<number>();
  const perKind = new Map<BackupKind, number>();

  for (const b of newestFirst) {
    if (b.kind !== 'daily') {
      const count = perKind.get(b.kind) ?? 0;
      if (count < limits.perEvent) keep.add(b.id);
      perKind.set(b.kind, count + 1);
      continue;
    }
    const day = b.createdAt.slice(0, 10);
    if (!days.has(day) && days.size < limits.days) {
      days.add(day);
      keep.add(b.id);
    }
    const week = Math.floor((Date.parse(day) / 86_400_000 + 3) / 7); // weeks starting on Monday
    if (!weeks.has(week) && weeks.size < limits.weeks) {
      weeks.add(week);
      keep.add(b.id);
    }
  }
  return backups.filter((b) => !keep.has(b.id)).map((b) => b.id);
}
