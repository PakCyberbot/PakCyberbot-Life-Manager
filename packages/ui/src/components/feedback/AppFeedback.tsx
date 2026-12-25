import { useEffect, useState } from 'react';
import { getApi, showToast, useFeedbackStore, useSettingsStore, useSyncStore, type SyncResolution } from '@life-manager/core';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { QuickAddHost } from '../quick/QuickAddDialog';
import { UpdateNotice } from '../settings/UpdateCard';
import { Celebration } from './Celebration';
import { Toaster } from './Toaster';

/** Mounted once by each app: messages, yes/no questions, the sync conflict dialog, and anything
 * that went wrong while starting up. */
export function AppFeedback() {
  const [notice, setNotice] = useState<string | null>(null);
  const privacyMode = useSettingsStore((s) => s.prefs.privacyMode);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-privacy', privacyMode);
  }, [privacyMode]);

  useEffect(() => {
    void useSyncStore.getState().init();
    void getApi().system.startupNotice().then(setNotice);
  }, []);

  return (
    <>
      <QuickAddHost />
      <SyncConflictDialog />
      <Dialog open={!!notice} onClose={() => setNotice(null)} title="Your data was recovered">
        <p className="break-words text-sm">{notice}</p>
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setNotice(null)}>OK</Button>
        </div>
      </Dialog>
      <ConfirmHost />
      <UpdateNotice />
      <Celebration />
      <Toaster />
    </>
  );
}

function ConfirmHost() {
  const request = useFeedbackStore((s) => s.confirmRequest);
  return (
    <Dialog open={!!request} onClose={() => request?.answer(false)} title={request?.title ?? ''}>
      <p className="text-sm text-muted">{request?.message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => request?.answer(false)}>
          {request?.cancelLabel ?? 'Cancel'}
        </Button>
        <Button variant={request?.danger ? 'danger' : 'primary'} onClick={() => request?.answer(true)} autoFocus>
          {request?.confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

const CHOICES: { id: SyncResolution; title: string; detail: string; button: string }[] = [
  {
    id: 'merge',
    title: 'Combine both',
    detail: 'Keeps everything from this device and from Drive. Where the same item was changed in both, the newer change wins.',
    button: 'Combine',
  },
  {
    id: 'keep-local',
    title: 'Keep this device',
    detail: "Replaces Drive's copy with what is on this device. Your other devices will follow.",
    button: 'Keep this device',
  },
  {
    id: 'keep-drive',
    title: 'Keep Google Drive',
    detail: "Replaces this device's data with Drive's copy, then restarts the app.",
    button: 'Keep Drive',
  },
];

function SyncConflictDialog() {
  const { conflictOpen, setConflictOpen, resolve, sync } = useSyncStore();
  const [busy, setBusy] = useState<SyncResolution | null>(null);

  const choose = async (choice: SyncResolution) => {
    setBusy(choice);
    const outcome = await resolve(choice);
    setBusy(null);
    if (outcome.ok) showToast('Synced with Google Drive.', { tone: 'success' });
    else if (!outcome.conflict) showToast(outcome.error ?? 'Sync failed.', { tone: 'error' });
  };

  return (
    <Dialog open={conflictOpen} onClose={() => setConflictOpen(false)} title="Which version do you want?">
      <p className="text-sm text-muted">{sync.message ?? 'This device and Google Drive hold different data.'}</p>
      <div className="mt-4 space-y-2">
        {CHOICES.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-xl bg-background p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{c.title}</p>
              <p className="mt-0.5 text-xs text-muted">{c.detail}</p>
            </div>
            <Button
              size="sm"
              variant={c.id === 'merge' ? 'primary' : 'outline'}
              className="shrink-0"
              disabled={busy !== null}
              onClick={() => void choose(c.id)}
            >
              {busy === c.id ? 'Working…' : c.button}
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        The version you replace is saved first, under Settings → Backups, so you can go back.
      </p>
    </Dialog>
  );
}
