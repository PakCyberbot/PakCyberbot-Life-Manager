import { useEffect, useState } from 'react';
import { Download, RefreshCw, RotateCw } from 'lucide-react';
import { getApi, showToast, useUpdateStore, type DeviceSettings } from '@life-manager/core';
import { LATEST_RELEASE_URL } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Switch } from '../ui/Switch';

const openDownload = () => void getApi().system.openExternal(LATEST_RELEASE_URL);
const install = () => void getApi().updates.install();

/** Used by both apps. */
export function UpdateCard() {
  const { status, init, check } = useUpdateStore();
  const [device, setDevice] = useState<DeviceSettings | null>(null);
  useEffect(() => {
    void init();
    void getApi().system.getDeviceSettings().then(setDevice);
  }, [init]);
  if (!status) return null;
  const { current, latest, phase, error } = status;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Updates</CardTitle>
        <span className="text-sm text-muted">v{current}</span>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {phase === 'ready'
              ? `Version ${latest} is ready. It installs when you restart.`
              : phase === 'downloading'
                ? `Downloading version ${latest}…`
                : latest
                  ? `Version ${latest} is available.`
                  : (error ?? 'New versions show up here.')}
          </p>
          {phase === 'ready' ? (
            <Button size="sm" onClick={install}>
              <RotateCw size={14} /> Restart now
            </Button>
          ) : latest ? (
            <Button size="sm" onClick={openDownload} disabled={phase === 'downloading'}>
              <Download size={14} /> Download
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={phase === 'checking'}
              onClick={async () => {
                await check();
                const now = useUpdateStore.getState().status;
                if (now && !now.latest && !now.error) showToast('You have the latest version.', { tone: 'success' });
              }}
            >
              <RefreshCw size={14} /> {phase === 'checking' ? 'Checking…' : 'Check now'}
            </Button>
          )}
        </div>
        {device && (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm">
              Install updates automatically
              <span className="block text-xs text-muted">Downloads in the background and installs when you close the app.</span>
            </p>
            <Switch
              checked={device.autoUpdate}
              label="Install updates automatically"
              onChange={async (autoUpdate) => setDevice(await getApi().system.setDeviceSettings({ autoUpdate }))}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Says once per start that there is a new version. */
export function UpdateNotice() {
  const { status, init } = useUpdateStore();
  const latest = status?.latest;
  const phase = status?.phase;
  const [told, setTold] = useState('');
  useEffect(() => void init(), [init]);
  useEffect(() => {
    if (!latest || (phase !== 'idle' && phase !== 'ready')) return;
    const news = `${latest} ${phase}`;
    if (told === news) return;
    // A download that is about to start gets its own message when it's done.
    const timer = setTimeout(() => {
      setTold(news);
      if (phase === 'ready') showToast(`Version ${latest} is ready to install.`, { actionLabel: 'Restart now', onAction: install, durationMs: 20_000 });
      else showToast(`Version ${latest} is available.`, { actionLabel: 'Download', onAction: openDownload, durationMs: 20_000 });
    }, 1500);
    return () => clearTimeout(timer);
  }, [latest, phase, told]);
  return null;
}
