import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createElectronDataStore, type ElectronDataStore } from './electronDriver';
import { DATA_EPOCH_KEY } from './merge';
import { memorySecrets } from './secrets';
import { memoryPictures } from './pictures';

const noPictures = memoryPictures(() => '');

// Two real databases standing in for a PC and a phone, merged through the real desktop driver.

const dirs: string[] = [];
async function device(): Promise<{ store: ElectronDataStore; file: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-merge-'));
  dirs.push(dir);
  const file = path.join(dir, 'db.sqlite');
  return { store: await createElectronDataStore(file, memorySecrets(), noPictures), file };
}
const bytesOf = (d: { store: ElectronDataStore; file: string }) => {
  d.store.flush();
  return fs.readFileSync(d.file);
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const T = (n: number) => new Date(Date.UTC(2030, 0, 1, 0, n)).toISOString();
const goal = (id: string, title: string, at: string) => ({
  id, title, type: 'short-term', status: 'active', progressPct: 0, createdAt: T(0), updatedAt: at, deletedAt: null,
});
type Titled = { id: string; title: string };
const titles = (s: ElectronDataStore, table = 'goals') => s.list<Titled>(table).map((g) => g.title).sort();

/** Same starting data on both devices, as after a normal sync. */
async function pair(...rows: ReturnType<typeof goal>[]) {
  const pc = await device();
  for (const r of rows) pc.store.create('goals', r);
  const phoneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-merge-'));
  dirs.push(phoneDir);
  const file = path.join(phoneDir, 'db.sqlite');
  fs.writeFileSync(file, bytesOf(pc));
  return { pc, phone: { store: await createElectronDataStore(file, memorySecrets(), noPictures), file } };
}

describe('merge sync', () => {
  it('keeps edits made on both devices', async () => {
    const { pc, phone } = await pair(goal('a', 'A', T(1)), goal('b', 'B', T(1)));
    pc.store.update('goals', 'a', { title: 'A from PC', updatedAt: T(5) });
    phone.store.update('goals', 'b', { title: 'B from phone', updatedAt: T(6) });
    phone.store.create('goals', goal('c', 'New on phone', T(7)));

    const result = await pc.store.mergeFrom(bytesOf(phone), T(2));
    expect(titles(pc.store)).toEqual(['A from PC', 'B from phone', 'New on phone']);
    expect(result.localAhead).toBe(true); // the PC's own edit still has to be uploaded

    const back = await phone.store.mergeFrom(bytesOf(pc), T(2));
    expect(titles(phone.store)).toEqual(titles(pc.store));
    expect(back.localAhead).toBe(false);
    expect((await phone.store.mergeFrom(bytesOf(pc), T(2))).changed).toBe(0); // settled, no ping-pong
  });

  it('the newest edit of one row wins, whichever side merges', async () => {
    const { pc, phone } = await pair(goal('a', 'A', T(1)));
    pc.store.update('goals', 'a', { title: 'older', updatedAt: T(5) });
    phone.store.update('goals', 'a', { title: 'newer', updatedAt: T(6) });
    const pcBytes = bytesOf(pc);
    await pc.store.mergeFrom(bytesOf(phone), null);
    await phone.store.mergeFrom(pcBytes, null);
    expect(titles(pc.store)).toEqual(['newer']);
    expect(titles(phone.store)).toEqual(['newer']);
  });

  it('carries soft deletes and permanent deletes across, and does not bring rows back', async () => {
    const { pc, phone } = await pair(goal('soft', 'Soft', T(-9)), goal('hard', 'Hard', '2020-01-01T00:00:00.000Z'));
    pc.store.update('goals', 'soft', { updatedAt: '2020-01-01T00:00:00.000Z' });
    phone.store.update('goals', 'soft', { updatedAt: '2020-01-01T00:00:00.000Z' });
    phone.store.remove('goals', 'soft');
    phone.store.hardRemove('goals', 'hard');
    const phoneBytes = bytesOf(phone);

    // Merging the *other* way first must not resurrect anything on the phone.
    await phone.store.mergeFrom(bytesOf(pc), null);
    expect(titles(phone.store)).toEqual([]);

    await pc.store.mergeFrom(phoneBytes, null);
    expect(titles(pc.store)).toEqual([]);
    expect(pc.store.get('goals', 'hard')).toBeNull();
  });

  it('an edit made after a delete on the other device survives', async () => {
    const { pc, phone } = await pair(goal('a', 'A', T(1)));
    phone.store.hardRemove('goals', 'a'); // tombstone is stamped "now", which is before T(5) in 2030
    pc.store.update('goals', 'a', { title: 'edited later', updatedAt: T(5) });
    const result = await pc.store.mergeFrom(bytesOf(phone), null);
    expect(titles(pc.store)).toEqual(['edited later']);
    expect(result.localAhead).toBe(true);
  });

  it('two separate installs do not end up with duplicate default rows', async () => {
    const pc = await device();
    const phone = await device();
    const monday = pc.store.list<{ id: string; dayOfWeek: number }>('daySchedules').find((d) => d.dayOfWeek === 1)!;
    pc.store.update('daySchedules', monday.id, { wakeTime: '05:15', updatedAt: T(1) });

    // Renamed long before the phone's copy was installed: still a real edit, still wins.
    pc.store.update('timeTables', 'default', { name: 'University', updatedAt: '2021-01-01T00:00:00.000Z' });

    for (let round = 0; round < 2; round++) {
      await phone.store.mergeFrom(bytesOf(pc), null);
      await pc.store.mergeFrom(bytesOf(phone), null);
    }
    for (const { store } of [pc, phone]) {
      const days = store.list<{ dayOfWeek: number; wakeTime: string }>('daySchedules');
      expect(days).toHaveLength(7);
      expect(days.find((d) => d.dayOfWeek === 1)!.wakeTime).toBe('05:15'); // beats the fresh default
      expect(store.get<{ name: string }>('timeTables', 'default')!.name).toBe('University');
      expect(store.list('quotes')).toHaveLength(5);
      expect(store.list('newsCategories')).toHaveLength(4);
    }
    const ids = (s: ElectronDataStore) => s.list<{ id: string }>('daySchedules').map((d) => d.id).sort();
    expect(ids(phone.store)).toEqual(ids(pc.store));
    expect(await phone.store.mergeFrom(bytesOf(pc), null)).toEqual({ changed: 0, localAhead: false, replace: null });
  });

  it('merges settings key by key but leaves per-device ones alone', async () => {
    const { pc, phone } = await pair();
    pc.store.setSetting('currency', 'PKR');
    pc.store.setSetting('googleRefreshToken', 'pc-token');
    phone.store.setSetting('timeTableClockStyle', 'liveRotating');
    phone.store.setSetting('googleRefreshToken', '');
    await pc.store.mergeFrom(bytesOf(phone), null);
    expect(pc.store.getSetting('currency')).toBe('PKR');
    expect(pc.store.getSetting('timeTableClockStyle')).toBe('liveRotating');
    expect(pc.store.getSetting('googleRefreshToken')).toBe('pc-token');
  });

  it('keeps both versions of a mind map edited on both devices', async () => {
    const { pc, phone } = await pair();
    const map = { id: 'm', title: 'Plan', data: '{}', createdAt: T(0), updatedAt: T(1), deletedAt: null };
    pc.store.create('mindMaps', { ...map, data: '{"v":"pc"}', updatedAt: T(5) });
    phone.store.create('mindMaps', { ...map, data: '{"v":"phone"}', updatedAt: T(6) });
    await pc.store.mergeFrom(bytesOf(phone), T(2));
    expect(titles(pc.store, 'mindMaps')).toEqual(['Plan', "Plan (other device's version)"]);
    expect(pc.store.get<{ data: string }>('mindMaps', 'm')!.data).toBe('{"v":"phone"}');
  });

  it('takes a whole news refresh from the device that refreshed last', async () => {
    const { pc, phone } = await pair();
    const item = (id: string, at: string) => ({ id, categoryId: 'c', title: id, url: 'https://x', createdAt: at, updatedAt: at, deletedAt: null });
    pc.store.create('newsItems', item('old1', T(1)));
    pc.store.create('newsItems', item('old2', T(1)));
    phone.store.create('newsItems', item('new1', T(9)));
    await pc.store.mergeFrom(bytesOf(phone), null);
    expect(titles(pc.store, 'newsItems')).toEqual(['new1']);
  });

  it('asks for a full replace when one side was made the master copy', async () => {
    const { pc, phone } = await pair(goal('a', 'A', T(1)));
    pc.store.setSetting(DATA_EPOCH_KEY, T(3));
    expect((await phone.store.mergeFrom(bytesOf(pc), null)).replace).toBe('local');
    expect((await pc.store.mergeFrom(bytesOf(phone), null)).replace).toBe('remote');
  });

  it('refuses a file that is not a Life Manager database, and changes nothing', async () => {
    const { pc } = await pair(goal('a', 'A', T(1)));
    await expect(pc.store.mergeFrom(new Uint8Array([1, 2, 3, 4]), null)).rejects.toThrow();
    expect(titles(pc.store)).toEqual(['A']);
  });
});

describe('desktop store', () => {
  it('restores a deleted row, and leaves no temporary file after saving', async () => {
    const d = await device();
    d.store.create('goals', goal('a', 'A', T(1)));
    d.store.remove('goals', 'a');
    expect(d.store.listDeleted<Titled>('goals').map((g) => g.id)).toEqual(['a']);
    d.store.restore('goals', 'a');
    expect(titles(d.store)).toEqual(['A']);
    d.store.flush();
    expect(fs.readdirSync(path.dirname(d.file))).toEqual(['db.sqlite']);
  });

  it('empties trash older than 30 days on startup but keeps recent deletions', async () => {
    const d = await device();
    d.store.create('goals', { ...goal('old', 'Old', T(1)), deletedAt: new Date(Date.now() - 31 * 86_400_000).toISOString() });
    d.store.create('goals', { ...goal('new', 'New', T(1)), deletedAt: new Date(Date.now() - 86_400_000).toISOString() });
    d.store.flush();
    const reopened = await createElectronDataStore(d.file, memorySecrets(), noPictures);
    expect(reopened.listDeleted<Titled>('goals').map((g) => g.id)).toEqual(['new']);
    expect(reopened.list<{ id: string }>('tombstones').map((t) => t.id)).toEqual(['goals:old']);
  });
});
