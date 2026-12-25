// Pictures live next to the database as files named by their contents (packages/db/src/pictures.ts),
// so each is uploaded once and never changes. Order matters: a database only goes up after the
// pictures it refers to.

import { SyncError } from './syncEngine';

export interface PictureSyncAdapter {
  /** Names the database refers to, and names of the files on this device. */
  inUse(): Promise<ReadonlySet<string>>;
  onDevice(): Promise<ReadonlySet<string>>;
  /** Unused pictures cleaned up here that Drive may still have. */
  readRemoved(): Promise<string[]>;
  clearRemoved(): Promise<void>;
  /** Drive's Pictures folder: name to file id. */
  list(): Promise<Map<string, string>>;
  upload(name: string): Promise<void>;
  /** Stores the picture here; false if what arrived isn't what the name promises. */
  download(id: string, name: string): Promise<boolean>;
  remove(id: string): Promise<void>;
}

const AT_ONCE = 4;

async function eachOf<T>(items: T[], job: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await job(item);
    })
  );
}

export function createPictureSync(adapter: PictureSyncAdapter) {
  /** What Drive has, as far as this run of the app knows. */
  let inDrive: Map<string, string> | null = null;

  return {
    /** Before uploading the database. */
    async send(): Promise<void> {
      const [inUse, here, removed] = [await adapter.inUse(), await adapter.onDevice(), await adapter.readRemoved()];
      const needed = [...inUse].filter((name) => here.has(name));
      if (needed.every((name) => inDrive?.has(name)) && removed.length === 0) return;
      const there = (inDrive ??= await adapter.list());
      await eachOf(needed.filter((name) => !there.has(name)), async (name) => {
        await adapter.upload(name);
        there.set(name, '');
      });
      if (removed.length === 0) return;
      const fresh = await adapter.list();
      for (const name of removed) {
        const id = fresh.get(name);
        if (id && !inUse.has(name)) await adapter.remove(id);
        there.delete(name);
      }
      await adapter.clearRemoved();
    },

    /** Gets pictures the database refers to that aren't on this device. Returns how many arrived. */
    async fetch(): Promise<number> {
      const [inUse, here] = [await adapter.inUse(), await adapter.onDevice()];
      const missing = [...inUse].filter((name) => !here.has(name));
      if (missing.length === 0) return 0;
      inDrive = await adapter.list();
      let arrived = 0;
      await eachOf(missing, async (name) => {
        const id = inDrive?.get(name);
        if (!id) return;
        try {
          if (await adapter.download(id, name)) arrived++;
        } catch (err) {
          // One bad file must not stop everything else from syncing.
          if (err instanceof SyncError && err.kind !== 'other') throw err;
        }
      });
      return arrived;
    },

    /** Another Google account may be next. */
    forget() {
      inDrive = null;
    },
  };
}
