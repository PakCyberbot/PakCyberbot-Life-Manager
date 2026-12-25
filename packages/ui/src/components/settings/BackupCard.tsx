import { useEffect, useState } from 'react';
import { Download, History, Save, Upload } from 'lucide-react';
import { askConfirm, getApi, MIN_BACKUP_PASSWORD, showToast } from '@life-manager/core';
import { BACKUP_KIND_LABEL, type BackupInfo } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { Field, Input } from '../ui/FormControls';
import { Switch } from '../ui/Switch';

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Used by both apps. */
export function BackupCard() {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'export' | 'unlock' | null>(null);

  const refresh = async () => setBackups(await getApi().backup.list());
  useEffect(() => void refresh(), []);

  const working = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    working(async () => {
      await getApi().backup.create();
      await refresh();
      showToast('Backup saved.', { tone: 'success' });
    });

  const restore = (backup: BackupInfo) =>
    working(async () => {
      const yes = await askConfirm({
        title: 'Restore this backup?',
        message: `Everything in the app goes back to how it was on ${new Date(backup.createdAt).toLocaleString()}, and the app restarts. What you have now is saved as a backup first.`,
        confirmLabel: 'Restore',
        danger: true,
      });
      if (!yes) return;
      const result = await getApi().backup.restore(backup.id);
      if (!result.ok) showToast(result.error ?? 'Could not restore that backup.', { tone: 'error' });
    });

  const exportFile = (password: string) =>
    working(async () => {
      const result = await getApi().backup.exportDatabase(password || undefined);
      if (result.cancelled) return;
      setDialog(null);
      if (result.ok) showToast(result.path ? `Exported to ${result.path}` : 'Exported.', { tone: 'success' });
      else showToast(result.error ?? 'Export failed.', { tone: 'error' });
    });

  const importFile = () =>
    working(async () => {
      const yes = await askConfirm({
        title: 'Import a data file?',
        message: 'The file you pick replaces everything in the app, and the app restarts. What you have now is saved as a backup first.',
        confirmLabel: 'Choose a file',
        danger: true,
      });
      if (!yes) return;
      const result = await getApi().backup.importDatabase();
      if (result.needsPassword) setDialog('unlock');
      else if (!result.ok && !result.cancelled) showToast(result.error ?? 'Import failed.', { tone: 'error' });
    });

  const shown = showAll ? backups : backups.slice(0, 4);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Backups</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-muted">
          <History size={16} className="mt-0.5 shrink-0" />
          A copy is kept on this device every day, and before anything replaces your data. Book PDFs, API keys and sign-ins are not included.
        </p>
        <div className="space-y-1.5">
          {shown.map((b) => (
            <div key={b.id} className="flex items-center gap-3 rounded-lg bg-background px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {new Date(b.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </p>
                <p className="truncate text-xs text-muted">
                  {BACKUP_KIND_LABEL[b.kind]} · {formatSize(b.size)}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void restore(b)} disabled={busy}>
                Restore
              </Button>
            </div>
          ))}
          {backups.length > shown.length && (
            <button onClick={() => setShowAll(true)} className="text-xs font-medium text-primary hover:underline">
              Show all {backups.length}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void create()} disabled={busy}>
            <Save size={14} /> Back up now
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('export')} disabled={busy}>
            <Upload size={14} /> Export a file
          </Button>
          <Button size="sm" variant="outline" onClick={() => void importFile()} disabled={busy}>
            <Download size={14} /> Import a file
          </Button>
        </div>
      </CardContent>
      {dialog === 'export' && <ExportDialog busy={busy} onExport={(p) => void exportFile(p)} onClose={() => setDialog(null)} />}
      {dialog === 'unlock' && <UnlockDialog onClose={() => setDialog(null)} />}
    </Card>
  );
}

function ExportDialog({ busy, onExport, onClose }: { busy: boolean; onExport: (password: string) => void; onClose: () => void }) {
  const [locked, setLocked] = useState(true);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const submit = () => {
    if (locked && password.length < MIN_BACKUP_PASSWORD) return setError(`Use at least ${MIN_BACKUP_PASSWORD} characters.`);
    if (locked && password !== again) return setError("The two don't match.");
    onExport(locked ? password : '');
  };
  return (
    <Dialog open onClose={onClose} title="Export a file" savesAsYouGo>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm">
            Lock it with a password
            <span className="block text-xs text-muted">
              {locked ? "If you forget it, the file can't be opened by anyone, you included." : 'Anyone who gets the file can read everything in it.'}
            </span>
          </p>
          <Switch checked={locked} onChange={setLocked} label="Lock it with a password" />
        </div>
        {locked && (
          <>
            <Field label="Password">
              <Input type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Again">
              <Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            </Field>
          </>
        )}
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Exporting…' : 'Export'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function UnlockDialog({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const result = await getApi().backup.unlockImport(password);
    if (result.ok) return; // the app restarts
    setBusy(false);
    setError(result.error ?? 'Import failed.');
  };
  return (
    <Dialog open onClose={onClose} title="This backup is locked" savesAsYouGo>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void open();
        }}
      >
        <Field label="Its password">
          <Input type="password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !password}>
            {busy ? 'Opening…' : 'Import'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
