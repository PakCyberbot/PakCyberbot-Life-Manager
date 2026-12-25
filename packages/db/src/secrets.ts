// API keys and Google sign-ins never go into the database: it's copied to Drive and into backups.
// Each device keeps them in its own protected place (desktop: electron/secretStore.ts, phone:
// native/secretStore.ts) and hands that to the driver, whose getSetting/setSetting use it for the
// keys below.

import type { SqlReader } from './merge';

export interface SecretStore {
  /** null: never set on this device. '' : cleared on purpose. */
  get(key: string): string | null;
  set(key: string, value: string): void | Promise<void>;
}

/** Settings that hold credentials. Add any new one here. */
export const SECRET_SETTING_KEYS: ReadonlySet<string> = new Set([
  'googleClientId',
  'googleClientSecret',
  'googleRefreshToken',
  'geminiApiKey',
  'openaiApiKey',
  'anthropicApiKey',
]);

/** For tests. */
export function memorySecrets(): SecretStore {
  const values = new Map<string, string>();
  return { get: (key) => values.get(key) ?? null, set: (key, value) => void values.set(key, value) };
}

/** Up to 1.4 the secrets were in the settings table, encrypted with a key that is in this source
 * code. Moves any found there (an update, or an old backup being restored) to this device's own
 * store and deletes them. What the device already has wins. Returns true if there were any; the
 * caller must then VACUUM, as deleted rows stay readable in the file until then. */
export async function moveSecretsOut(
  read: SqlReader,
  run: (sql: string, params: unknown[]) => void | Promise<unknown>,
  secrets: SecretStore
): Promise<boolean> {
  const keys = [...SECRET_SETTING_KEYS];
  const rows = await read(`SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`, keys);
  for (const row of rows) {
    const key = String(row.key);
    const value = row.value ? await decryptOld(String(row.value)) : '';
    if (value && secrets.get(key) === null) await secrets.set(key, value); // throws: the row stays for next time
    await run('DELETE FROM settings WHERE key = ?', [key]);
  }
  return rows.length > 0;
}

const OLD_KEY = '7270a0032eb7038563104c03a3c0dff385c8dc9c7c1fe0150756efb2734c51f9';
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16));

/** `enc:<iv>:<tag>:<data>` in hex, AES-256-GCM. '' if it can't be read. */
export async function decryptOld(stored: string): Promise<string> {
  if (!stored.startsWith('enc:')) return stored; // from before there was any encryption
  try {
    const [iv, tag, data] = stored.slice(4).split(':');
    const key = await crypto.subtle.importKey('raw', unhex(OLD_KEY), 'AES-GCM', false, ['decrypt']);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex(iv) }, key, unhex(data + tag)));
  } catch {
    return '';
  }
}
