import { useEffect, useState } from 'react';
import { Cloud, CloudOff, Download, ExternalLink, RefreshCw, Upload } from 'lucide-react';
import { askConfirm, getApi, showToast, useSyncStore, type SyncOutcome } from '@life-manager/core';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Field, Input } from '../ui/FormControls';
import { Switch } from '../ui/Switch';
import { timeAgo } from '../feedback/SyncBadge';

const SETUP_STEPS = [
  'In Google Cloud Console, create a project (any name).',
  'Under APIs & Services → Library, find "Google Drive API" and enable it.',
  'Under OAuth consent screen, choose External, fill in the app name and your email, and add yourself as a test user.',
  'On its Scopes (Data access) page, add ".../auth/drive.file".',
  'Under Credentials → Create credentials → OAuth client ID, choose "Desktop app" (on the phone too).',
  'Copy the Client ID and Client Secret into the boxes below, then press Connect.',
];

/** Used by both apps. */
export function DriveSyncCard() {
  const { sync, drive, init, refreshDrive, run, syncNow } = useSyncStore();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [autoSync, setAutoSync] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'sync' | 'push' | 'pull' | null>(null);

  useEffect(() => {
    const { settings } = getApi();
    void init();
    void Promise.all([settings.get('googleClientId'), settings.get('googleClientSecret'), settings.get('autoSyncEnabled')]).then(
      ([id, secret, auto]) => {
        setClientId(id ?? '');
        setClientSecret(secret ?? '');
        setAutoSync(auto === 'on');
      }
    );
  }, [init]);

  const saveCredentials = async () => {
    await getApi().settings.set('googleClientId', clientId.trim());
    await getApi().settings.set('googleClientSecret', clientSecret.trim());
  };

  const connect = async () => {
    setBusy('connect');
    await saveCredentials();
    const result = await getApi().drive.connect();
    setBusy(null);
    if (result.ok) showToast(`Connected${result.email ? ` as ${result.email}` : ''}.`, { tone: 'success' });
    else showToast(result.error ?? 'Could not connect.', { tone: 'error' });
    await refreshDrive();
  };

  const act = async (name: 'sync' | 'push' | 'pull', action: () => Promise<SyncOutcome>) => {
    setBusy(name);
    const outcome = await action();
    setBusy(null);
    if (outcome.ok) showToast(name === 'push' ? 'Uploaded to Google Drive.' : 'Synced with Google Drive.', { tone: 'success' });
    else if (!outcome.conflict) showToast(outcome.error ?? 'Sync failed.', { tone: 'error' });
  };

  const pull = async () => {
    const yes = await askConfirm({
      title: "Replace this device's data?",
      message:
        "Everything on this device is replaced with Google Drive's copy, and the app restarts. A backup of what is here now is saved first.",
      confirmLabel: 'Replace',
      danger: true,
    });
    if (yes) await act('pull', () => run(() => getApi().drive.pull()));
  };

  const connected = !!drive?.connected;
  const needsSignIn = sync.phase === 'reconnect';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Drive sync</CardTitle>
        <Badge tone={needsSignIn ? 'warning' : connected ? 'success' : 'default'}>
          {needsSignIn ? 'Sign in again' : connected ? 'Connected' : 'Not connected'}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-muted">
          {connected ? <Cloud size={16} className="mt-0.5 shrink-0" /> : <CloudOff size={16} className="mt-0.5 shrink-0" />}
          Keeps your computer and phone in step through your own Google Drive. Changes from both are combined, item by
          item. The app can only see the files it creates there, nothing else in your Drive.
        </p>

        {(!connected || needsSignIn) && (
          <div className="space-y-3 rounded-lg bg-background p-3">
            {!clientId && (
              <div className="text-xs text-muted">
                <p className="font-medium text-foreground">One-time setup, free. Already done it on another device? Paste the same two values.</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  {SETUP_STEPS.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Client ID">
                <Input value={clientId} onChange={(e) => setClientId(e.target.value)} onBlur={saveCredentials} placeholder="…apps.googleusercontent.com" />
              </Field>
              <Field label="Client Secret">
                <Input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  onBlur={saveCredentials}
                  placeholder="GOCSPX-…"
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={connect} disabled={busy !== null || !clientId.trim() || !clientSecret.trim()}>
                {busy === 'connect' ? 'Waiting for sign-in…' : needsSignIn ? 'Sign in again' : 'Connect Google Drive'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => getApi().system.openExternal('https://console.cloud.google.com/apis/credentials')}>
                <ExternalLink size={14} /> Google Cloud Console
              </Button>
            </div>
          </div>
        )}

        {connected && (
          <>
            <div className="rounded-lg bg-background px-3 py-2 text-sm">
              <p className="font-medium">{drive?.email || 'Connected'}</p>
              <p className="text-xs text-muted">
                Last synced {timeAgo(sync.lastSyncedAt)} · uploaded {timeAgo(drive?.lastPushedAt)} · downloaded {timeAgo(drive?.lastPulledAt)}
              </p>
              {sync.message && <p className="mt-1 text-xs text-amber-500">{sync.message}</p>}
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg bg-background px-3 py-2.5">
              <span className="text-sm">
                <span className="font-medium">Auto Sync</span>
                <span className="block text-xs text-muted">Sync by itself a few seconds after any change, and look for changes from your other device.</span>
              </span>
              <Switch
                checked={autoSync}
                label="Auto Sync"
                onChange={(next) => {
                  setAutoSync(next);
                  void getApi().settings.set('autoSyncEnabled', next ? 'on' : 'off');
                }}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void act('sync', syncNow)} disabled={busy !== null}>
                <RefreshCw size={14} className={busy === 'sync' ? 'animate-spin' : undefined} /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void act('push', () => run(() => getApi().drive.push()))} disabled={busy !== null}>
                <Upload size={14} /> {busy === 'push' ? 'Uploading…' : 'Upload only'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void pull()} disabled={busy !== null}>
                <Download size={14} /> {busy === 'pull' ? 'Downloading…' : 'Replace with Drive'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void getApi().drive.disconnect().then(refreshDrive)}
                disabled={busy !== null}
              >
                Disconnect
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
