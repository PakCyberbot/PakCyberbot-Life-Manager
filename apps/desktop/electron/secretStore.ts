// API keys and the Google sign-in, in a file next to the database, encrypted by Windows for this
// user account. Copied to another computer or account, it can't be read.

import { safeStorage } from 'electron';
import fs from 'node:fs';
import { replaceFile } from '@life-manager/db/src/electronDriver';
import type { SecretStore } from '@life-manager/db/src/secrets';

export async function openSecretStore(filePath: string): Promise<SecretStore> {
  let stored: Record<string, string> = {};
  try {
    stored = JSON.parse(fs.readFileSync(filePath, 'utf8')) ?? {};
  } catch {
    // Not made yet, or unreadable: the keys have to be entered again.
  }
  const values = new Map<string, string>();
  for (const [key, value] of Object.entries(stored)) {
    try {
      values.set(key, value.startsWith('plain:') ? value.slice(6) : (await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))).result);
    } catch {
      // From another computer or Windows account: treated as never set.
    }
  }

  let lastSave: Promise<void> = Promise.resolve();
  const save = async (key: string, value: string) => {
    // Windows always has encryption. If some system doesn't, still not in the database.
    const encrypted = value !== '' && (await safeStorage.isAsyncEncryptionAvailable());
    stored = { ...stored, [key]: encrypted ? (await safeStorage.encryptStringAsync(value)).toString('base64') : `plain:${value}` };
    fs.writeFileSync(`${filePath}.saving`, JSON.stringify(stored), { mode: 0o600, flush: true });
    replaceFile(`${filePath}.saving`, filePath);
  };
  return {
    get: (key) => values.get(key) ?? null,
    set(key, value) {
      if (values.get(key) === value) return lastSave;
      values.set(key, value);
      lastSave = lastSave.catch(() => {}).then(() => save(key, value)); // in order: the newest value is saved last
      return lastSave;
    },
  };
}
