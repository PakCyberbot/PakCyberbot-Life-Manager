import { createCipheriv } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { createElectronDataStore } from './electronDriver';
import { memorySecrets } from './secrets';
import { memoryPictures } from './pictures';

const noPictures = memoryPictures(() => '');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-secrets-'));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** As versions up to 1.4 stored them. */
function oldEncrypted(text: string) {
  const key = Buffer.from('7270a0032eb7038563104c03a3c0dff385c8dc9c7c1fe0150756efb2734c51f9', 'hex');
  const iv = Buffer.alloc(12, 7);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `enc:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')}`;
}

describe('secrets', () => {
  it('leave the database, and the file, on the first start of the new version', async () => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'db.sqlite');
    const gemini = oldEncrypted('gemini-key');
    const token = oldEncrypted('someone-elses-token');
    (await createElectronDataStore(file, memorySecrets(), noPictures)).close();
    const SQL = await initSqlJs();
    const db = new SQL.Database(fs.readFileSync(file));
    db.run("INSERT INTO settings (key, value) VALUES ('geminiApiKey', ?), ('googleRefreshToken', ?), ('currency', 'PKR')", [gemini, token]);
    fs.writeFileSync(file, db.export());

    const secrets = memorySecrets();
    secrets.set('googleRefreshToken', ''); // signed out here: an old file must not sign back in
    const store = await createElectronDataStore(file, secrets, noPictures);
    expect(store.cleanedOnOpen).toBe(true);
    expect(store.getSetting('geminiApiKey')).toBe('gemini-key');
    expect(store.getSetting('googleRefreshToken')).toBe('');
    expect(store.getSetting('currency')).toBe('PKR');
    store.setSetting('openaiApiKey', 'openai-key');
    store.close();

    const bytes = fs.readFileSync(file).toString('latin1');
    for (const text of [gemini, token, 'openai-key', 'geminiApiKey', 'openaiApiKey']) expect(bytes).not.toContain(text);
    expect((await createElectronDataStore(file, secrets, noPictures)).cleanedOnOpen).toBe(false);
  });
});
