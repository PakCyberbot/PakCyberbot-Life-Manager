// Choices that belong to this computer alone, kept in a small file next to the database so they
// never sync to another device.

import fs from 'node:fs';
import { app } from 'electron';
import type { DeviceSettings } from '@life-manager/core/src/api';

interface Stored {
  closeToTray: boolean;
  /** When reminders were last checked, so ones missed while the app was closed can catch up. */
  lastReminderCheck: string | null;
  /** The "still running in the tray" explanation has been shown. */
  trayExplained: boolean;
  autoUpdate: boolean;
  /** The Obsidian vault shown in Notes. */
  vaultPath: string | null;
  vaultEditable: boolean;
}

const DEFAULTS: Stored = { closeToTray: false, lastReminderCheck: null, trayExplained: false, autoUpdate: true, vaultPath: null, vaultEditable: false };

export function createDeviceSettings(file: string) {
  let stored = DEFAULTS;
  try {
    stored = { ...DEFAULTS, ...(JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Stored>) };
  } catch {
    // First run, or an unreadable file: the defaults are fine.
  }
  const save = (patch: Partial<Stored>) => {
    stored = { ...stored, ...patch };
    try {
      fs.writeFileSync(file, JSON.stringify(stored));
    } catch (err) {
      console.error('[main] could not save device settings:', err);
    }
  };
  // In development this would register the bare electron.exe.
  const forWindows = (): DeviceSettings => ({
    closeToTray: stored.closeToTray,
    autoUpdate: stored.autoUpdate,
    startWithWindows: app.isPackaged && app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
  });
  return {
    get: () => stored,
    save,
    forWindows,
    change(patch: Partial<DeviceSettings>): DeviceSettings {
      if (patch.closeToTray !== undefined) save({ closeToTray: patch.closeToTray });
      if (patch.autoUpdate !== undefined) save({ autoUpdate: patch.autoUpdate });
      if (patch.startWithWindows !== undefined && app.isPackaged) app.setLoginItemSettings({ openAtLogin: patch.startWithWindows, args: ['--hidden'] });
      return forWindows();
    },
  };
}

export type DeviceSettingsFile = ReturnType<typeof createDeviceSettings>;
