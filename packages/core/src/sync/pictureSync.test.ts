import { describe, expect, it } from 'vitest';
import { createPictureSync, type PictureSyncAdapter } from './pictureSync';
import { SyncError } from './syncEngine';

function device(drive: Set<string>, inUse: string[], here: string[], extra: Partial<PictureSyncAdapter> = {}) {
  const state = { here: new Set(here), removed: [] as string[], lists: 0 };
  const sync = createPictureSync({
    inUse: async () => new Set(inUse),
    onDevice: async () => state.here,
    readRemoved: async () => state.removed,
    clearRemoved: async () => void (state.removed = []),
    list: async () => (state.lists++, new Map([...drive].map((n) => [n, `id-${n}`]))),
    upload: async (n) => void drive.add(n),
    download: async (_id, n) => (state.here.add(n), true),
    remove: async (id) => void drive.delete(id.slice(3)),
    ...extra,
  });
  return { sync, state };
}

describe('picture sync', () => {
  it('uploads each picture once, and asks Drive once', async () => {
    const drive = new Set(['a']);
    const d = device(drive, ['a', 'b', 'c', 'missing'], ['a', 'b', 'c', 'unused']);
    await d.sync.send();
    await d.sync.send();
    expect([...drive].sort()).toEqual(['a', 'b', 'c']);
    expect(d.state.lists).toBe(1);
  });

  it('gets what is missing here, and copes with what Drive lacks too', async () => {
    const d = device(new Set(['a', 'b']), ['a', 'b', 'gone'], ['a']);
    expect(await d.sync.fetch()).toBe(1);
    expect(d.state.here.has('b')).toBe(true);
  });

  it('one bad picture does not stop the rest, no internet does', async () => {
    const bad = device(new Set(['a', 'b']), ['a', 'b'], [], {
      download: async (_id, n) => {
        if (n === 'a') throw new SyncError('other', '403');
        return true;
      },
    });
    expect(await bad.sync.fetch()).toBe(1);
    const offline = device(new Set(['a']), ['a'], [], { download: async () => Promise.reject(new SyncError('offline', 'x')) });
    await expect(offline.sync.fetch()).rejects.toThrow('x');
  });

  it('deletes cleaned-up pictures from Drive unless something uses them again', async () => {
    const drive = new Set(['old', 'back']);
    const d = device(drive, ['back'], ['back']);
    d.state.removed = ['old', 'back'];
    await d.sync.send();
    expect([...drive]).toEqual(['back']);
    expect(d.state.removed).toEqual([]);
  });
});
