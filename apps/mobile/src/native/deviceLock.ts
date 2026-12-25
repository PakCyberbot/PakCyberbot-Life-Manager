import { registerPlugin } from '@capacitor/core';
import { setBiometrics, useLockStore } from '@life-manager/core';

/** android/.../DeviceLockPlugin.java */
const DeviceLock = registerPlugin<{
  isAvailable(): Promise<{ available: boolean }>;
  ask(): Promise<{ ok: boolean }>;
  hideFromRecents(options: { hide: boolean }): Promise<void>;
}>('DeviceLock');

export function setUpDeviceLock() {
  setBiometrics({ isAvailable: async () => (await DeviceLock.isAvailable()).available, ask: async () => (await DeviceLock.ask()).ok });
  const hide = (on: boolean) => void DeviceLock.hideFromRecents({ hide: on }).catch(() => {});
  if (useLockStore.getState().enabled) hide(true);
  useLockStore.subscribe((now, before) => {
    if (now.enabled !== before.enabled) hide(now.enabled);
  });
}
