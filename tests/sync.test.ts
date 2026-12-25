// The real desktop and phone sync code, each with its own database, against a Drive in memory.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSyncEngine, type SyncEngine } from '@life-manager/core';
import { createElectronDataStore, type ElectronDataStore } from '@life-manager/db/src/electronDriver';
import { createCapacitorDataStore, type MobileDataStore } from '@life-manager/db/src/capacitorDriver';
import { memorySecrets } from '@life-manager/db/src/secrets';
import { createBackups } from '../apps/desktop/electron/backups';
import { createDriveSync } from '../apps/desktop/electron/driveSync';
import { createPictures } from '../apps/desktop/electron/pictures';
import { createMobileBackups } from '../apps/mobile/src/api/mobileBackups';
import { createMobileDriveSync } from '../apps/mobile/src/drive/mobileDriveSync';
import { openPictures } from '../apps/mobile/src/native/pictures';
import { createFakeGoogle } from './fakeGoogle';
import { phone } from './fakePhone';
import { memoryStorage } from './memoryStorage';

const desktop = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => desktop.dir }, shell: {} }));
vi.mock('@capacitor/filesystem', async () => (await import('./fakePhone')).filesystem);
vi.mock('@capacitor/file-transfer', async () => (await import('./fakePhone')).fileTransfer);
vi.mock('@capacitor/browser', () => ({ Browser: {} }));
vi.mock('@capacitor/core', async () => ({ CapacitorHttp: (await import('./fakePhone')).http, registerPlugin: () => ({}) }));
vi.mock('@capacitor-community/sqlite', async () => (await import('./fakePhone')).sqlite);
vi.mock('@life-manager/ui', () => ({ base64ToBytes: (text: string) => new Uint8Array(Buffer.from(text, 'base64')) }));
vi.mock('sql.js/dist/sql-wasm-browser.wasm?url', async () => {
  const { createRequire } = await import('node:module');
  return { default: createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm') };
});

const PICTURE = `data:image/webp;base64,${'QUJD'.repeat(3000)}`;
const OTHER_PICTURE = `data:image/png;base64,${'REVG'.repeat(3000)}`;

let clock = Date.parse('2026-05-01T00:00:00Z');
const goal = (id: string, extra: object = {}) => {
  const now = new Date((clock += 1000)).toISOString();
  return { id, title: id, type: 'short-term', status: 'active', progressPct: 0, createdAt: now, updatedAt: now, deletedAt: null, ...extra };
};
const later = () => new Date((clock += 1000)).toISOString();

let root: string;
let google: ReturnType<typeof createFakeGoogle>;
let computer: { store: ElectronDataStore; engine: SyncEngine; restarted: () => boolean; dbPath: string };
let mobile: { store: MobileDataStore; engine: SyncEngine };

const signIn = async (store: { setSetting(key: string, value: string): unknown }) => {
  for (const key of ['googleClientId', 'googleClientSecret', 'googleRefreshToken']) await store.setSetting(key, 'x');
  await store.setSetting('autoSyncEnabled', 'on');
};

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-sync-'));
  google = createFakeGoogle();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { status, body } = google.answer(url, init.method, init.body instanceof Uint8Array ? Buffer.from(init.body) : Buffer.from(String(init.body ?? '')));
    return new Response(status === 204 ? null : (body as never), { status });
  });
  vi.stubGlobal('localStorage', memoryStorage());

  desktop.dir = path.join(root, 'computer');
  fs.mkdirSync(desktop.dir);
  const dbPath = path.join(desktop.dir, 'life.sqlite');
  const pictures = createPictures(path.join(desktop.dir, 'pictures'));
  const store = await createElectronDataStore(dbPath, memorySecrets(), pictures);
  await signIn(store);
  let restarted = false;
  const engine = createSyncEngine(
    createDriveSync(store, createBackups(dbPath), pictures).createAdapter(dbPath, { onDataChanged() {}, onStateChange() {}, restart: () => void (restarted = true) })
  );
  computer = { store, engine, restarted: () => restarted, dbPath };

  phone.dir = path.join(root, 'phone');
  phone.google = google;
  fs.mkdirSync(path.join(phone.dir, 'data'), { recursive: true });
  const phonePictures = await openPictures();
  const phoneStore = await createCapacitorDataStore(memorySecrets(), phonePictures);
  await signIn(phoneStore);
  mobile = { store: phoneStore, engine: createMobileDriveSync(phoneStore, createMobileBackups(phoneStore), phonePictures).engine };
});

afterEach(() => {
  vi.unstubAllGlobals();
  computer.store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const sync = async (device: { engine: SyncEngine }) => {
  device.engine.markChanged();
  const outcome = await device.engine.syncNow();
  expect(outcome).toEqual({ ok: true });
};
const titles = async (device: { store: { list<T>(table: string): T[] | Promise<T[]> } }) =>
  (await device.store.list<{ title: string }>('goals')).map((g) => g.title).sort();

describe('computer and phone through Drive', () => {
  it('combine what was added on both, and carry deletions across', async () => {
    computer.store.create('goals', goal('from computer'));
    await mobile.store.create('goals', goal('from phone'));
    await sync(computer);
    await sync(mobile);
    await sync(computer);
    expect(await titles(computer)).toEqual(['from computer', 'from phone']);
    expect(await titles(mobile)).toEqual(['from computer', 'from phone']);

    await mobile.store.remove('goals', 'from computer');
    await sync(mobile);
    await sync(computer);
    expect(await titles(computer)).toEqual(['from phone']);
  });

  it('keep the newest edit of the same item', async () => {
    computer.store.create('goals', goal('g'));
    await sync(computer);
    await sync(mobile);
    computer.store.update('goals', 'g', { title: 'older edit', updatedAt: later() });
    await mobile.store.update('goals', 'g', { title: 'newer edit', updatedAt: later() });
    await sync(mobile);
    await sync(computer);
    await sync(mobile);
    expect(await titles(computer)).toEqual(['newer edit']);
    expect(await titles(mobile)).toEqual(['newer edit']);
  });

  it('exchange pictures both ways, each uploaded once and never inside the database', async () => {
    computer.store.create('goals', goal('a', { imageUrl: PICTURE }));
    await mobile.store.create('goals', goal('b', { imageUrl: OTHER_PICTURE }));
    computer.store.create('goals', goal('c', { imageUrl: PICTURE.replace('QUJD', 'QUJE') }));
    await sync(computer);
    await sync(mobile);
    await sync(computer);
    const picture = async (device: { store: { get<T>(table: string, id: string): T | null | Promise<T | null> } }, id: string) =>
      (await device.store.get<{ imageUrl: string }>('goals', id))?.imageUrl;
    expect(await picture(mobile, 'a')).toBe(PICTURE);
    expect(await picture(computer, 'b')).toBe(OTHER_PICTURE);

    computer.store.update('goals', 'a', { title: 'edited', updatedAt: later() });
    await sync(computer);
    const uploads = google.state.contentUploads.filter((name) => name !== 'life-manager.sqlite');
    expect(uploads).toHaveLength(3);
    expect(new Set(uploads).size).toBe(3);
    expect(google.named('life-manager.sqlite')!.bytes.includes('QUJDQUJD')).toBe(false);
  });

  it('keep keys and the Google sign-in out of Drive', async () => {
    await computer.store.setSetting('geminiApiKey', 'VERY-SECRET');
    await sync(computer);
    const uploaded = google.named('life-manager.sqlite')!.bytes;
    expect(uploaded.includes('VERY-SECRET')).toBe(false);
    expect(uploaded.includes('googleRefreshToken')).toBe(false);
  });

  it('say what is wrong, change nothing, and carry on afterwards', async () => {
    computer.store.create('goals', goal('g'));
    for (const [problem, phase] of [['offline', 'offline'], ['revoked', 'reconnect']] as const) {
      google.state[problem] = true;
      for (const device of [computer, mobile]) {
        device.engine.markChanged();
        expect((await device.engine.syncNow()).ok).toBe(false);
        expect(device.engine.getState().phase).toBe(phase);
      }
      google.state[problem] = false;
    }
    await sync(computer);
    await sync(mobile);
    expect(await titles(mobile)).toEqual(['g']);
  });

  it('refuse a damaged copy in Drive', async () => {
    computer.store.create('goals', goal('g'));
    await sync(computer);
    await sync(mobile);
    const file = google.named('life-manager.sqlite')!;
    file.bytes = Buffer.from('not a database at all '.repeat(20));
    file.modifiedTime = '2027-01-01T00:00:00.000Z';
    for (const device of [computer, mobile]) {
      device.engine.markChanged();
      expect((await device.engine.syncNow()).ok).toBe(false);
      expect(await titles(device)).toEqual(['g']);
    }
  });

  it('replace this computer with Drive only after keeping a copy', async () => {
    await mobile.store.create('goals', goal('on the phone'));
    await sync(mobile);
    computer.store.create('goals', goal('only here'));
    expect(await computer.engine.resolve('keep-drive')).toMatchObject({ ok: true });
    expect(computer.restarted()).toBe(true);
    expect(fs.readdirSync(path.join(desktop.dir, 'backups')).some((name) => name.startsWith('before-pull'))).toBe(true);
    const replaced = await createElectronDataStore(computer.dbPath, memorySecrets(), createPictures(path.join(desktop.dir, 'pictures')));
    expect(await titles({ store: replaced })).toEqual(['on the phone']);
    replaced.close();
  });
});
