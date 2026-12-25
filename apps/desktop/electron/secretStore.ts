// API keys and the Google sign-in, in a file next to the database, encrypted by Windows for this
// user account. Copied to another computer or account, it can't be read.

import { safeStorage } from 'electron';
import fs from 'node:fs';
import { replaceFile } from '@life-manager/db/src/electronDriver';
import type { SecretStore } from '@life-manager/db/src/secrets';

export function createSecretStore(filePath: string): SecretStore {
  let stored: Record<string, string> = {};
  try {
    stored = JSON.parse(fs.readFileSync(filePath, 'utf8')) ?? {};
  } catch {
    // Not made yet, or unreadable: the keys have to be entered again.
  }
  const read = (key: string): string | null => {
    const value = stored[key];
    if (typeof value !== 'string') return null;
    if (value.startsWith('plain:')) return value.slice(6);
    try {
      return safeStorage.decryptString(Buffer.from(value, 'base64'));
    } catch {
      return null;
    }
  };
  return {
    get: read,
    set(key, value) {
      if (read(key) === value) return;
      // Windows always has encryption. If some system doesn't, still not in the database.
      const next = value && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value).toString('base64') : `plain:${value}`;
      const all = { ...stored, [key]: next };
      fs.writeFileSync(`${filePath}.saving`, JSON.stringify(all), { mode: 0o600, flush: true });
      replaceFile(`${filePath}.saving`, filePath);
      stored = all;
    },
  };
}
