// Decides *when* to sync and *what* to do about it. The same engine runs on both platforms; each
// supplies a SyncAdapter that knows how to reach Drive and its own database (desktop: driveSync.ts
// in the main process, mobile: mobileDriveSync.ts).
//
// Never blocks startup and never throws: every outcome ends up in the published SyncState.

export type SyncPhase =
  /** Auto Sync is off, or Drive isn't connected. */
  | 'off'
  | 'synced'
  /** Changes made here haven't been uploaded yet. */
  | 'waiting'
  | 'syncing'
  | 'offline'
  | 'failed'
  /** Google no longer accepts the saved sign-in. */
  | 'reconnect'
  /** Needs a decision before anything is overwritten. */
  | 'conflict';

export interface SyncState {
  phase: SyncPhase;
  message: string | null;
  lastSyncedAt: string | null;
}

export type SyncErrorKind = 'offline' | 'reconnect' | 'other';

export class SyncError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    message: string
  ) {
    super(message);
  }
}

export interface RemoteFile {
  id: string;
  modifiedTime: string;
  size?: string;
}

/** What this device believes about its last sync. Kept outside the synced database, which a pull
 * replaces. */
export interface DeviceSyncState {
  lastPushedAt?: string;
  lastPulledAt?: string;
  lastSyncedAt?: string;
  /** Drive's own timestamp for the version this device last uploaded or merged. */
  driveFileModifiedTime?: string;
  /** Something changed here since the last upload. */
  dirty?: boolean;
  /** Set after restoring a backup or importing a file: the data was replaced on purpose, so merging
   * Drive's newer rows back in would silently undo it. */
  needsDecision?: boolean;
}

export interface SyncAdapter {
  isConnected(): Promise<boolean>;
  isAutoSyncOn(): Promise<boolean>;
  readState(): DeviceSyncState;
  writeState(patch: DeviceSyncState): void;
  /** The database file in Drive, or null if nothing was ever uploaded. */
  findRemote(): Promise<RemoteFile | null>;
  /** Downloads Drive's copy and merges it into the live database. */
  mergeRemote(file: RemoteFile, lastSyncAt: string | null): Promise<{ changed: number; localAhead: boolean; replace: 'local' | 'remote' | null }>;
  /** Uploads this device's database, returning Drive's new modifiedTime. */
  upload(existing: RemoteFile | null): Promise<{ modifiedTime?: string }>;
  /** Replaces this device's database with Drive's copy (keeping a backup), then restarts the app. */
  replaceLocal(file: RemoteFile): Promise<void>;
  /** Saves Drive's copy into the local backups list before it gets overwritten. */
  backupRemote(file: RemoteFile): Promise<void>;
  /** Marks this device's data as the master copy, see DATA_EPOCH_KEY in packages/db's merge.ts. */
  markAsMaster(): Promise<void>;
  /** Gets pictures the database refers to that aren't here yet. Returns how many arrived. */
  fetchPictures(): Promise<number>;
  /** Merged rows have landed in the live database: anything showing data should reload it. */
  onDataChanged(): void;
  onStateChange(state: SyncState): void;
}

export interface SyncOutcome {
  ok: boolean;
  error?: string;
  /** Drive has changes this device hasn't seen, or a restored backup needs a decision. */
  conflict?: boolean;
}

export type SyncResolution = 'merge' | 'keep-local' | 'keep-drive';

const DEBOUNCE_MS = 3_000;
const POLL_MS = 5 * 60_000;
const RETRY_MS = [30_000, 60_000, 5 * 60_000];

const CONFLICT_MESSAGE = 'Google Drive has changes this device has not seen yet.';
const RESTORED_MESSAGE = 'You restored older data here, and Google Drive holds a different version.';

export type SyncEngine = ReturnType<typeof createSyncEngine>;

export function createSyncEngine(adapter: SyncAdapter) {
  let state: SyncState = { phase: 'off', message: null, lastSyncedAt: adapter.readState().lastSyncedAt ?? null };
  let running: Promise<SyncOutcome> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let failures = 0;
  /** Counts local changes, so one made *during* an upload isn't mistaken for part of it. */
  let changeCount = 0;

  function publish(phase: SyncPhase, message: string | null = null) {
    state = { phase, message, lastSyncedAt: adapter.readState().lastSyncedAt ?? null };
    adapter.onStateChange(state);
  }

  const isActive = async () => (await adapter.isAutoSyncOn()) && (await adapter.isConnected());

  function schedule(ms: number) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void autoSync();
    }, ms);
  }

  const isUnseen = (remote: RemoteFile, device: DeviceSyncState) =>
    !device.driveFileModifiedTime || Date.parse(remote.modifiedTime) > Date.parse(device.driveFileModifiedTime);

  /** Runs one job at a time: two overlapping syncs would read and write the same file. */
  async function exclusive(job: () => Promise<SyncOutcome>): Promise<SyncOutcome> {
    while (running) await running;
    publish('syncing');
    running = job().catch((err: unknown): SyncOutcome => {
      const kind = err instanceof SyncError ? err.kind : 'other';
      const message = err instanceof Error ? err.message : String(err);
      publish(kind === 'offline' ? 'offline' : kind === 'reconnect' ? 'reconnect' : 'failed', message);
      return { ok: false, error: message };
    });
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  async function uploadNow(remote: RemoteFile | null, startedAt: string, changesAtStart: number) {
    const uploaded = await adapter.upload(remote);
    adapter.writeState({
      lastPushedAt: new Date().toISOString(),
      ...(uploaded.modifiedTime ? { driveFileModifiedTime: uploaded.modifiedTime } : {}),
    });
    finish(startedAt, changesAtStart);
  }

  function finish(startedAt: string, changesAtStart: number) {
    const changedMeanwhile = changeCount !== changesAtStart;
    adapter.writeState({ lastSyncedAt: startedAt, dirty: changedMeanwhile, needsDecision: false });
    failures = 0;
    publish(changedMeanwhile ? 'waiting' : 'synced');
    if (changedMeanwhile) schedule(DEBOUNCE_MS);
  }

  function conflict(message: string): SyncOutcome {
    publish('conflict', message);
    return { ok: false, conflict: true, error: message };
  }

  /** Merge whatever Drive has, then upload whatever Drive lacks. */
  async function mergeAndUpload(): Promise<SyncOutcome> {
    const startedAt = new Date().toISOString();
    const changesAtStart = changeCount;
    const device = adapter.readState();
    const remote = await adapter.findRemote();
    let mustUpload = !remote || !!device.dirty;

    if (remote && isUnseen(remote, device)) {
      const result = await adapter.mergeRemote(remote, device.lastSyncedAt ?? null);
      if (result.replace === 'local') {
        await adapter.replaceLocal(remote);
        return { ok: true };
      }
      adapter.writeState({ driveFileModifiedTime: remote.modifiedTime, lastPulledAt: new Date().toISOString() });
      if (result.changed > 0) adapter.onDataChanged();
      mustUpload = mustUpload || result.localAhead;
    }
    if (remote && (await adapter.fetchPictures()) > 0) adapter.onDataChanged();

    if (mustUpload) await uploadNow(remote, startedAt, changesAtStart);
    else finish(startedAt, changesAtStart);
    return { ok: true };
  }

  async function autoSync(): Promise<SyncOutcome> {
    if (!(await isActive())) {
      publish('off');
      return { ok: true };
    }
    const outcome = await exclusive(async () => {
      if (adapter.readState().needsDecision && (await adapter.findRemote())) return conflict(RESTORED_MESSAGE);
      return mergeAndUpload();
    });
    if (!outcome.ok && (state.phase === 'offline' || state.phase === 'failed')) {
      schedule(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      failures++;
    }
    return outcome;
  }

  return {
    getState: () => state,

    /** Call once at startup. Returns immediately; the first sync happens in the background. */
    start() {
      void (async () => {
        await autoSync();
        // After a manual pull with Auto Sync off, the pictures still have to come.
        if ((await isActive()) || !(await adapter.isConnected())) return;
        if ((await adapter.fetchPictures()) > 0) adapter.onDataChanged();
      })().catch(() => {}); // the next sync tries again
      if (!poll) poll = setInterval(() => void this.poke(), POLL_MS);
    },

    /** The app came back to the front, or the periodic check fired: look for changes in Drive. */
    async poke() {
      if (running || state.phase === 'conflict' || state.phase === 'reconnect') return;
      await autoSync();
    },

    /** Call after every local change. */
    markChanged() {
      changeCount++;
      if (!adapter.readState().dirty) adapter.writeState({ dirty: true });
      void isActive().then((active) => {
        if (!active || running) return; // a running sync notices the change itself when it finishes
        if (state.phase === 'conflict' || state.phase === 'reconnect') return;
        if (state.phase !== 'offline') publish('waiting');
        failures = 0;
        schedule(DEBOUNCE_MS);
      });
    },

    /** The app is closing or going to the background: upload now rather than after the delay. */
    async flush() {
      if (!adapter.readState().dirty || state.phase === 'conflict' || !(await isActive())) return;
      if (timer) clearTimeout(timer);
      timer = null;
      await autoSync();
    },

    hasUnsavedChanges: () => !!adapter.readState().dirty,

    /** Auto Sync was switched on or off, or Drive was connected or disconnected. */
    async refresh() {
      if (timer) clearTimeout(timer);
      timer = null;
      failures = 0;
      await autoSync();
    },

    /** Settings' "Sync now". Works with Auto Sync off. */
    syncNow: () =>
      exclusive(async () => {
        if (adapter.readState().needsDecision && (await adapter.findRemote())) return conflict(RESTORED_MESSAGE);
        return mergeAndUpload();
      }),

    /** Settings' "Push": this device's copy only, and never over something it hasn't seen. */
    push: () =>
      exclusive(async () => {
        const [startedAt, changesAtStart, device] = [new Date().toISOString(), changeCount, adapter.readState()];
        const remote = await adapter.findRemote();
        if (remote && device.needsDecision) return conflict(RESTORED_MESSAGE);
        if (remote && isUnseen(remote, device)) return conflict(CONFLICT_MESSAGE);
        await uploadNow(remote, startedAt, changesAtStart);
        return { ok: true };
      }),

    /** The answer to a conflict (and Settings' "Pull", which is 'keep-drive'). The copy that loses
     * is saved to the backups list first. */
    resolve: (choice: SyncResolution) =>
      exclusive(async () => {
        const [startedAt, changesAtStart] = [new Date().toISOString(), changeCount];
        if (choice === 'merge') {
          adapter.writeState({ needsDecision: false });
          return mergeAndUpload();
        }
        const remote = await adapter.findRemote();
        if (choice === 'keep-drive') {
          if (!remote) throw new SyncError('other', 'Nothing in Drive yet. Sync from a device first.');
          await adapter.replaceLocal(remote);
          return { ok: true };
        }
        if (remote) await adapter.backupRemote(remote);
        await adapter.markAsMaster();
        await uploadNow(remote, startedAt, changesAtStart);
        return { ok: true };
      }),
  };
}
