import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSyncEngine, SyncError, type DeviceSyncState, type SyncAdapter, type SyncPhase } from './syncEngine';

function fake(overrides: Partial<SyncAdapter> = {}, initial: DeviceSyncState = {}) {
  let device: DeviceSyncState = initial;
  const phases: SyncPhase[] = [];
  const calls: string[] = [];
  const adapter: SyncAdapter = {
    isConnected: async () => true,
    isAutoSyncOn: async () => true,
    readState: () => device,
    writeState: (patch) => void (device = { ...device, ...patch }),
    findRemote: async () => ({ id: 'f', modifiedTime: '2026-01-02T00:00:00Z' }),
    mergeRemote: async () => (calls.push('merge'), { changed: 1, localAhead: false, replace: null }),
    upload: async () => (calls.push('upload'), { modifiedTime: '2026-01-03T00:00:00Z' }),
    fetchPictures: async () => 0,
    replaceLocal: async () => void calls.push('replaceLocal'),
    backupRemote: async () => void calls.push('backupRemote'),
    markAsMaster: async () => void calls.push('markAsMaster'),
    onDataChanged: () => void calls.push('dataChanged'),
    onStateChange: (s) => void phases.push(s.phase),
    ...overrides,
  };
  return { engine: createSyncEngine(adapter), phases, calls, device: () => device };
}
const seen = { driveFileModifiedTime: '2026-01-02T00:00:00Z' };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('sync engine', () => {
  it('opening the app offline ends in "offline", never a rejection, and retries later', async () => {
    let online = false;
    const f = fake({
      findRemote: async () => {
        if (!online) throw new SyncError('offline', 'No internet');
        return null;
      },
    });
    f.engine.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.engine.getState()).toMatchObject({ phase: 'offline', message: 'No internet' });
    online = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(f.engine.getState().phase).toBe('synced');
  });

  it('does nothing when Drive has nothing new and nothing changed here', async () => {
    const f = fake({}, seen);
    await f.engine.poke();
    expect(f.calls).toEqual([]);
    expect(f.engine.getState().phase).toBe('synced');
  });

  it('merges Drive\'s newer copy before uploading local edits, instead of overwriting it', async () => {
    const f = fake({}, { driveFileModifiedTime: '2026-01-01T00:00:00Z', dirty: true });
    await f.engine.poke();
    expect(f.calls).toEqual(['merge', 'dataChanged', 'upload']);
    expect(f.device()).toMatchObject({ dirty: false, driveFileModifiedTime: '2026-01-03T00:00:00Z' });
  });

  it('collapses a burst of edits into one upload', async () => {
    const f = fake({}, seen);
    for (let i = 0; i < 5; i++) {
      f.engine.markChanged();
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(f.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(f.calls).toEqual(['upload']);
  });

  it('an edit made during an upload is still uploaded afterwards', async () => {
    let uploads = 0;
    const f = fake(
      {
        upload: async () => {
          if (++uploads === 1) f.engine.markChanged();
          return { modifiedTime: `2026-01-0${3 + uploads}T00:00:00Z` };
        },
      },
      { ...seen, dirty: true }
    );
    await f.engine.poke();
    expect(f.device().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(uploads).toBe(2);
    expect(f.device().dirty).toBe(false);
  });

  it('a manual push refuses to overwrite changes this device has not seen', async () => {
    const f = fake({}, { driveFileModifiedTime: '2026-01-01T00:00:00Z' });
    expect(await f.engine.push()).toMatchObject({ ok: false, conflict: true });
    expect(f.calls).toEqual([]);
    expect(await f.engine.resolve('keep-local')).toEqual({ ok: true });
    expect(f.calls).toEqual(['backupRemote', 'markAsMaster', 'upload']);
  });

  it('a restored backup waits for a decision rather than merging newer rows back in', async () => {
    const f = fake({}, { ...seen, needsDecision: true, dirty: true });
    f.engine.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.engine.getState().phase).toBe('conflict');
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(f.calls).toEqual([]);
  });

  it('follows another device that was made the master copy', async () => {
    const f = fake({ mergeRemote: async () => ({ changed: 0, localAhead: false, replace: 'local' }) });
    await f.engine.poke();
    expect(f.calls).toEqual(['replaceLocal']);
  });

  it('stays off, and touches nothing, with Auto Sync off', async () => {
    const f = fake({ isAutoSyncOn: async () => false });
    f.engine.start();
    f.engine.markChanged();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(f.calls).toEqual([]);
    expect(f.engine.getState().phase).toBe('off');
    expect(f.device().dirty).toBe(true); // remembered for when it's switched on
  });

  it('never runs two syncs at once', async () => {
    let active = 0;
    let most = 0;
    const f = fake({
      findRemote: async () => {
        most = Math.max(most, ++active);
        await new Promise((r) => setTimeout(r, 100));
        active--;
        return null;
      },
    });
    const all = Promise.all([f.engine.syncNow(), f.engine.push(), f.engine.resolve('merge')]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await all).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(most).toBe(1);
  });
});
