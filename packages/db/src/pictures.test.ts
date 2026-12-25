import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { createElectronDataStore } from './electronDriver';
import { fillPictures, inlinePictures, memoryPictures, tidyPictures } from './pictures';
import { memorySecrets } from './secrets';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const base64 = (seed: string) => hash(seed).repeat(200);
const uri = (seed: string, type = 'webp') => `data:image/${type};base64,${base64(seed)}`;
const at = { createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null };
const goal = (id: string, imageUrl: string | null) => ({ id, title: id, type: 'short-term', status: 'active', progressPct: 0, imageUrl, ...at });

let dir: string;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-pictures-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const open = async (name = 'db', folder = memoryPictures(hash)) => {
  const file = path.join(dir, `${name}.sqlite`);
  return { file, folder, store: await createElectronDataStore(file, memorySecrets(), folder) };
};
type Goal = { id: string; imageUrl: string | null };

describe('pictures', () => {
  it('stay out of the file but come back whole', async () => {
    const { store, file, folder } = await open();
    const map = JSON.stringify({ nodes: [{ src: uri('a') }, { src: uri('b', 'svg+xml') }, { src: uri('a') }], note: 'img: hello' });
    store.create('goals', goal('g', uri('a')));
    store.create('mindMaps', { id: 'm', title: 'M', data: map, ...at });
    store.update('goals', 'g', { imageUrl: uri('c') });
    store.flush();
    expect(store.get<Goal>('goals', 'g')?.imageUrl).toBe(uri('c'));
    expect(store.list<{ data: string }>('mindMaps')[0].data).toBe(map);
    expect(fs.readFileSync(file, 'latin1')).not.toContain('data:image/');
    expect(folder.files.size).toBe(3); // the same picture twice is one file
    expect([...(await store.picturesInUse())].length).toBe(3);
  });

  it('move out of an older database on opening, without looking like an edit', async () => {
    const { store, file, folder } = await open();
    store.create('goals', goal('g', null));
    store.flush();
    const SQL = await initSqlJs();
    const old = new SQL.Database(fs.readFileSync(file));
    old.run("UPDATE goals SET imageUrl = ? WHERE id = 'g'", [`data:image/jpeg;charset=utf-8;base64,${base64('old')}`]);
    fs.writeFileSync(file, old.export());

    const again = await createElectronDataStore(file, memorySecrets(), folder);
    expect(again.cleanedOnOpen).toBe(true);
    expect(again.get('goals', 'g')).toMatchObject({ imageUrl: uri('old', 'jpeg'), updatedAt: '2026-01-01' });
    expect(fs.readFileSync(file, 'latin1')).not.toContain(base64('old'));
    expect((await createElectronDataStore(file, memorySecrets(), folder)).cleanedOnOpen).toBe(false);
  });

  it('travel inside an exported file to a device that has none of them', async () => {
    const a = await open('a');
    a.store.create('goals', goal('g', uri('a')));
    const file = path.join(dir, 'b.sqlite');
    fs.writeFileSync(file, await a.store.exportComplete());
    const b = await open('b');
    expect(b.store.get<Goal>('goals', 'g')?.imageUrl).toBe(uri('a'));
    expect(fs.readFileSync(file, 'latin1')).not.toContain(base64('a'));
  });

  it('from an older version of the app are taken out after a merge', async () => {
    const [a, b] = [await open('a'), await open('b')];
    b.store.create('goals', goal('g', null));
    b.store.flush();
    const SQL = await initSqlJs();
    const old = new SQL.Database(fs.readFileSync(b.file));
    old.run('UPDATE goals SET imageUrl = ?', [uri('x')]);
    await a.store.mergeFrom(old.export(), null);
    expect(a.store.get<Goal>('goals', 'g')?.imageUrl).toBe(uri('x'));
    expect(a.folder.files.size).toBe(1);
  });

  it('that have not arrived read as none, and are not lost by saving again', async () => {
    const { store, folder } = await open();
    store.create('goals', goal('g', uri('a')));
    store.create('mindMaps', { id: 'm', title: 'M', data: JSON.stringify({ src: uri('a') }), ...at });
    const [[name, data]] = folder.files;
    folder.files.clear();
    expect(store.get<Goal>('goals', 'g')?.imageUrl).toBeNull();
    store.update('mindMaps', 'm', { data: store.get<{ data: string }>('mindMaps', 'm')!.data });
    folder.files.set(name, data);
    expect(store.get<{ data: string }>('mindMaps', 'm')!.data).toBe(JSON.stringify({ src: uri('a') }));
  });

  it('stay in the database when the folder cannot be written', async () => {
    const folder = memoryPictures(hash);
    folder.save = () => {
      throw new Error('disk full');
    };
    const { store } = await open('db', folder);
    store.create('goals', goal('g', uri('a')));
    expect(store.get<Goal>('goals', 'g')?.imageUrl).toBe(uri('a'));
  });

  it('small icons and ordinary text are left alone', () => {
    expect(inlinePictures('data:image/png;base64,AAAA')).toEqual([]);
    expect(fillPictures('see img:nothing here', () => null)).toBe('see img:nothing here');
  });

  it('unused ones are deleted only after 60 days', async () => {
    const folder = memoryPictures(hash);
    const [used, unused] = [await folder.save('webp', 'u'), await folder.save('webp', 'n')];
    const inUse = new Set([used]);
    expect(await tidyPictures(folder, inUse, new Date('2026-01-01'))).toBe(0);
    expect(await tidyPictures(folder, inUse, new Date('2026-02-20'))).toBe(0);
    expect(await tidyPictures(folder, inUse, new Date('2026-03-10'))).toBe(1);
    expect([...folder.files.keys()]).toEqual([used]);
    expect(folder.readNotes().removed).toEqual([unused]);
  });
});
