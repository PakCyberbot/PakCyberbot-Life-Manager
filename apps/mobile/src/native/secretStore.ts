import { registerPlugin } from '@capacitor/core';
import { SECRET_SETTING_KEYS, type SecretStore } from '@life-manager/db/src/secrets';

/** android/.../SecretStorePlugin.java */
const Secrets = registerPlugin<{
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
}>('SecretStore');

export async function openSecretStore(): Promise<SecretStore> {
  const values = new Map<string, string>();
  for (const key of SECRET_SETTING_KEYS) {
    const { value } = await Secrets.get({ key });
    if (typeof value === 'string') values.set(key, value);
  }
  return {
    get: (key) => values.get(key) ?? null,
    async set(key, value) {
      await Secrets.set({ key, value });
      values.set(key, value);
    },
  };
}
