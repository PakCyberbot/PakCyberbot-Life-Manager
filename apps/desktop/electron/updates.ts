// Finds new versions on GitHub and, in the installed app, downloads and installs them.
// electron-updater reads latest.yml from the newest release and checks the download against the
// hash in it. A release without that file still gives a notice with a link.

import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { LATEST_RELEASE_API, newerRelease, type UpdateStatus } from '@life-manager/shared';

const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 12 * 60 * 60_000;

interface Options {
  installByItself: () => boolean;
  onChange: (status: UpdateStatus) => void;
  /** Saves everything. The installer closes the app soon after it starts. */
  beforeInstall: () => Promise<void>;
}

export function createUpdates({ installByItself, onChange, beforeInstall }: Options) {
  let status: UpdateStatus = { current: app.getVersion(), latest: null, phase: 'idle', error: null };
  const set = (patch: Partial<UpdateStatus>) => {
    status = { ...status, ...patch };
    onChange(status);
  };

  autoUpdater.autoDownload = true;
  autoUpdater.logger = null;
  autoUpdater.on('update-available', () => set({ phase: 'downloading' }));
  autoUpdater.on('update-downloaded', (info) => set({ phase: 'ready', latest: info.version, error: null }));
  // Without a listener an error would be thrown.
  autoUpdater.on('error', (err) => {
    console.warn('[updates]', err.message);
    set({ phase: 'idle' });
  });

  async function check(): Promise<UpdateStatus> {
    if (status.phase !== 'idle') return status;
    set({ phase: 'checking', error: null });
    try {
      const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      set({ latest: newerRelease(await res.json(), status.current), phase: 'idle' });
    } catch (err) {
      console.warn('[updates]', err);
      set({ phase: 'idle', error: "Couldn't check for updates." });
    }
    if (status.latest && app.isPackaged && installByItself()) {
      autoUpdater.autoInstallOnAppQuit = true;
      // Problems are reported through 'error'. The download has a promise of its own.
      void autoUpdater.checkForUpdates().then((found) => found?.downloadPromise).catch(() => {});
    }
    return status;
  }

  return {
    status: () => status,
    check,
    start() {
      if (!app.isPackaged) return;
      setTimeout(() => void check(), FIRST_CHECK_MS);
      setInterval(() => void check(), CHECK_EVERY_MS);
    },
    /** Turned off after a download: don't install it on quitting either. */
    settingChanged() {
      autoUpdater.autoInstallOnAppQuit = installByItself();
    },
    async install() {
      if (status.phase !== 'ready') return;
      await beforeInstall();
      autoUpdater.quitAndInstall(true, true);
    },
  };
}
