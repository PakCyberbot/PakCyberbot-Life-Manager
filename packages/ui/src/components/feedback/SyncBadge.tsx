import { AlertTriangle, Cloud, CloudOff, CloudUpload, GitMerge, RefreshCw, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useSyncStore, type SyncPhase } from '@life-manager/core';

const PHASES: Record<Exclude<SyncPhase, 'off'>, { icon: LucideIcon; label: string; tone: string }> = {
  synced: { icon: Cloud, label: 'Synced', tone: 'text-emerald-500' },
  waiting: { icon: CloudUpload, label: 'Waiting to sync', tone: 'text-muted' },
  syncing: { icon: RefreshCw, label: 'Syncing…', tone: 'text-primary' },
  offline: { icon: CloudOff, label: 'Offline', tone: 'text-muted' },
  failed: { icon: AlertTriangle, label: 'Sync failed', tone: 'text-red-500' },
  reconnect: { icon: AlertTriangle, label: 'Reconnect Drive', tone: 'text-amber-500' },
  conflict: { icon: GitMerge, label: 'Choose a version', tone: 'text-amber-500' },
};

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** The always-visible sync state. Clicking does whatever that state calls for. Renders nothing until
 * Google Drive is connected. */
export function SyncBadge({ onOpenSettings, compact }: { onOpenSettings: () => void; compact?: boolean }) {
  const { sync, drive, syncNow, setConflictOpen } = useSyncStore();
  if (!drive?.connected && sync.phase !== 'reconnect') return null;

  const { icon: Icon, label, tone } =
    sync.phase === 'off' ? { icon: CloudOff, label: 'Auto Sync is off', tone: 'text-muted' } : PHASES[sync.phase];
  const onClick = () => {
    if (sync.phase === 'conflict') setConflictOpen(true);
    else if (sync.phase === 'reconnect' || sync.phase === 'off') onOpenSettings();
    else if (sync.phase !== 'syncing') void syncNow();
  };
  const detail = [label, sync.message, `Last synced ${timeAgo(sync.lastSyncedAt)}`].filter(Boolean).join('\n');

  return (
    <button
      onClick={onClick}
      title={detail}
      aria-label={detail}
      className={clsx(
        'flex items-center gap-2 rounded-lg text-xs transition-colors hover:bg-background',
        compact ? 'p-2' : 'w-full px-3 py-1.5'
      )}
    >
      <Icon size={compact ? 18 : 14} className={clsx('shrink-0', tone, sync.phase === 'syncing' && 'animate-spin')} />
      {!compact && <span className="truncate text-muted">{label}</span>}
    </button>
  );
}
