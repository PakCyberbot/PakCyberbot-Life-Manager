// Mobile's Google Drive push/pull — deliberately the same technique as
// apps/desktop/electron/driveSync.ts (a pasted Google Cloud OAuth "Desktop
// app" Client ID + Secret, loopback redirect, drive.file scope), per the
// user's explicit ask to reuse it rather than a different mobile-specific
// OAuth pattern. See CLAUDE.md's Mobile app section for the full research
// behind why this (and not a custom URL scheme, which Google has blocked
// for Android) is what actually works, and the one honest caveat: a
// Desktop-app-type client's loopback flow staying usable from an Android
// app is a side effect of Google's deprecation being keyed to client type
// rather than device, not Google's prescribed mobile pattern.
//
// What differs from desktop, and why: a WebView/JS context can't bind a raw
// listening socket, so the loopback capture itself runs through the
// app-local native LoopbackAuthPlugin (see native/loopbackAuth.ts) instead
// of node:http. Push/pull use @capacitor/file-transfer's uploadFile/
// downloadFile against the live database file's real path (see
// capacitorDriver.ts's getDatabaseFilePath()) rather than a hand-built
// multipart body — CapacitorHttp (the fetch/XHR patch used for every other
// REST call here) has documented problems with binary/Blob request bodies,
// which is exactly why Capacitor ships file-transfer as a separate,
// purpose-built plugin.

import { Browser } from '@capacitor/browser';
import { CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { FileTransfer } from '@capacitor/file-transfer';
import {
  createPictureSync,
  createSyncEngine,
  SyncError,
  type DeviceSyncState,
  type DriveApi,
  type DriveConnectResult,
  type DriveStatus,
  type DriveSyncResult,
  type RemoteFile,
  type SyncEngine,
  type SyncState,
} from '@life-manager/core';
import { DATA_EPOCH_KEY } from '@life-manager/db/src/merge';
import type { MobileDataStore } from '@life-manager/db/src/capacitorDriver';
import { isPictureName } from '@life-manager/db/src/pictures';
import type { MobilePictures } from '../native/pictures';
import type { MobileBackups } from '../api/mobileBackups';
import { LoopbackAuth } from '../native/loopbackAuth';
import { base64ToBytes } from '@life-manager/ui';
import { openDatabaseFile } from './readDatabase';

const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email';
const DRIVE_FOLDER_NAME = 'PakCyberbot Life Manager';
const PICTURES_FOLDER_NAME = 'Pictures';
const DB_FILE_NAME = 'life-manager.sqlite';
const OAUTH_TIMEOUT_MS = 120_000;

// Real bug found in the field, in two rounds: Pull got stuck indefinitely on "Pulling…" with no
// error and no crash, confirmed still true after capping every one of this file's own calls with
// a plain AbortController-based fetch() timeout (the same fix already applied to mobileApi.ts's
// image fetches) — this device sat well past that timeout window with zero change. The actual
// cause: this file's REST calls went through the global `fetch()` that `CapacitorHttp.enabled:
// true` patches to route through native networking (see capacitor.config.ts) — and that patched
// fetch does not reliably honor an AbortSignal the way a real browser's fetch does, so
// controller.abort() was a silent no-op against it; the underlying native HTTP call just kept
// running with no way for JS to detect or cancel it. `FileTransfer.downloadFile/uploadFile`
// elsewhere in this file were never affected, because that's a separate, purpose-built native
// plugin with its own genuine connectTimeout/readTimeout support — confirmed by reading its own
// type definitions, not assumed. Fixed by calling `CapacitorHttp.request()` directly instead of
// the patched global fetch for every REST call in this file: the exact same native plugin
// FileTransfer already proven to respect timeouts correctly, just its generic HTTP sibling.
const HTTP_TIMEOUT_MS = 20_000;

async function driveFetch(options: HttpOptions): Promise<HttpResponse> {
  return CapacitorHttp.request({ connectTimeout: HTTP_TIMEOUT_MS, readTimeout: HTTP_TIMEOUT_MS, ...options });
}

const OFFLINE_MESSAGE = "Can't reach Google Drive. Changes stay on this device and will sync later.";

function errorForStatus(status: number, body: unknown): SyncError {
  if (status === 401) return new SyncError('reconnect', 'Google needs you to sign in again.');
  const detail = (typeof body === 'string' ? body : JSON.stringify(body ?? '')).slice(0, 200);
  return new SyncError(status >= 500 ? 'offline' : 'other', `Google Drive returned an error (${status}): ${detail}`);
}

/** driveFetch for calls that must succeed: always fails as a SyncError that says whether to wait for
 * the internet, sign in again, or neither. */
async function request(options: HttpOptions): Promise<HttpResponse> {
  let res: HttpResponse;
  try {
    res = await driveFetch(options);
  } catch {
    throw new SyncError('offline', OFFLINE_MESSAGE);
  }
  if (res.status < 200 || res.status >= 300) throw errorForStatus(res.status, res.data);
  return res;
}

// lastPushedAt/lastPulledAt/driveFileModifiedTime are genuinely per-device facts ("what does THIS
// device believe about its last sync"), but used to be stored as rows in the synced SQLite
// database itself via store.setSetting — which pull() then wholesale-overwrote on every single
// pull, right after this same function had already tried to correct it (see the old comment this
// replaced: "the file gets overwritten wholesale right after ... same known non-issue already
// accepted on desktop"). That framing was wrong — it wasn't a cosmetic non-issue, it silently
// broke pullIfNewer's own newer-check: the freshly-downloaded database always carried a stale
// driveFileModifiedTime (whatever the pushing device had written into it one version ago), so the
// very next launch's pullIfNewer saw "remote is newer" again and pulled the identical content
// forever — confirmed live as an infinite pull-and-reload loop. Fixed by moving all three out of
// the synced database into localStorage, the same "this is per-device, not synced data" storage
// this codebase already uses for theme — a plain synchronous write the database swap can never
// touch, whatever order it happens relative to the download.
const DRIVE_SYNC_STATE_KEY = 'driveSyncState';

export function readDriveSyncState(): DeviceSyncState {
  try {
    const raw = localStorage.getItem(DRIVE_SYNC_STATE_KEY);
    return raw ? (JSON.parse(raw) as DeviceSyncState) : {};
  } catch {
    return {};
  }
}

export function writeDriveSyncState(patch: DeviceSyncState): void {
  try {
    localStorage.setItem(DRIVE_SYNC_STATE_KEY, JSON.stringify({ ...readDriveSyncState(), ...patch }));
  } catch {
    // Best-effort — worst case pullIfNewer treats the next check as "maybe newer" again, the same
    // degraded-but-safe fallback the old design always had, not a new failure mode.
  }
}

export function createMobileDriveSync(store: MobileDataStore, backups: MobileBackups, pictures: MobilePictures): DriveApi & { engine: SyncEngine } {
  let stateListeners: Array<(state: SyncState) => void> = [];
  let dataListeners: Array<() => void> = [];

  async function credentials() {
    return {
      clientId: await store.getSetting('googleClientId'),
      clientSecret: await store.getSetting('googleClientSecret'),
    };
  }

  async function getAccessToken(): Promise<string> {
    const { clientId, clientSecret } = await credentials();
    const refreshToken = await store.getSetting('googleRefreshToken');
    if (!clientId || !clientSecret || !refreshToken) {
      throw new SyncError('reconnect', 'Not connected to Google Drive. Connect in Settings first.');
    }

    let res: HttpResponse;
    try {
      res = await driveFetch({
        url: 'https://oauth2.googleapis.com/token',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        data: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      });
    } catch {
      throw new SyncError('offline', OFFLINE_MESSAGE);
    }
    if (res.status >= 500) throw new SyncError('offline', 'Google sign-in is not responding right now.');
    // A 4xx here means Google revoked or expired the saved sign-in. Retrying can't fix that.
    const token = (res.data as { access_token?: string } | undefined)?.access_token;
    if (res.status < 200 || res.status >= 300 || !token) throw new SyncError('reconnect', 'Google needs you to sign in again.');
    return token;
  }

  async function status(): Promise<DriveStatus> {
    const syncState = readDriveSyncState();
    return {
      connected: !!(await store.getSetting('googleRefreshToken')),
      email: await store.getSetting('googleConnectedEmail'),
      lastPushedAt: syncState.lastPushedAt ?? null,
      lastPulledAt: syncState.lastPulledAt ?? null,
    };
  }

  async function disconnect(): Promise<void> {
    await store.setSetting('googleRefreshToken', '');
    await store.setSetting('googleConnectedEmail', '');
    // The next account's Drive has its own history. Comparing against this one's could hide changes.
    writeDriveSyncState({ driveFileModifiedTime: undefined, lastSyncedAt: undefined });
    pictureSync.forget();
    void engine.refresh();
  }

  function connect(): Promise<DriveConnectResult> {
    return new Promise((resolve) => {
      (async () => {
        const { clientId, clientSecret } = await credentials();
        if (!clientId || !clientSecret) {
          resolve({ ok: false, error: 'Add your Google Client ID and Secret in Settings first.' });
          return;
        }

        let settled = false;
        let listenerHandle: { remove: () => Promise<void> } | null = null;
        const finish = (result: DriveConnectResult) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          void listenerHandle?.remove();
          void LoopbackAuth.stop();
          resolve(result);
        };

        const timeout = setTimeout(() => finish({ ok: false, error: 'Timed out waiting for Google sign-in.' }), OAUTH_TIMEOUT_MS);

        let port: number;
        try {
          ({ port } = await LoopbackAuth.start());
        } catch (err) {
          finish({ ok: false, error: `Could not start the local sign-in listener: ${String(err)}` });
          return;
        }
        // Reused byte-for-byte for both the authorization request and the token
        // exchange below — the same requirement (and the same bug class, already
        // fixed once on desktop) as driveSync.ts's own redirectUri handling.
        const redirectUri = `http://127.0.0.1:${port}/`;

        listenerHandle = await LoopbackAuth.addListener('redirect', async (event) => {
          if (settled) return;
          void Browser.close().catch(() => {});

          if (event.error) {
            finish({ ok: false, error: 'Sign-in was cancelled.' });
            return;
          }
          if (!event.code) {
            finish({ ok: false, error: 'No authorization code received.' });
            return;
          }

          try {
            const tokenRes = await driveFetch({
              url: 'https://oauth2.googleapis.com/token',
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              data: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                code: event.code,
                grant_type: 'authorization_code',
                redirect_uri: redirectUri,
              }).toString(),
            });
            const tokenData = (tokenRes.data ?? {}) as {
              refresh_token?: string;
              access_token?: string;
              error_description?: string;
            };

            if (tokenRes.status < 200 || tokenRes.status >= 300 || !tokenData.refresh_token) {
              finish({
                ok: false,
                error:
                  tokenData.error_description ??
                  "Google didn't return a refresh token. If you've connected before, revoke access at myaccount.google.com/permissions and try again.",
              });
              return;
            }
            await store.setSetting('googleRefreshToken', tokenData.refresh_token);

            let email: string | undefined;
            try {
              const userRes = await driveFetch({
                url: 'https://www.googleapis.com/oauth2/v2/userinfo',
                headers: { Authorization: `Bearer ${tokenData.access_token}` },
              });
              if (userRes.status >= 200 && userRes.status < 300) email = (userRes.data as { email?: string } | undefined)?.email;
            } catch {
              // Non-fatal — connection still succeeded even if we can't show an email.
            }
            if (email) await store.setSetting('googleConnectedEmail', email);

            finish({ ok: true, email });
            void engine.refresh();
          } catch (err) {
            finish({ ok: false, error: String(err) });
          }
        });

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        await Browser.open({ url: authUrl.toString() });
      })();
    });
  }

  async function findOrCreateFolder(accessToken: string, name = DRIVE_FOLDER_NAME, parentId?: string): Promise<string> {
    const q = encodeURIComponent(
      `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentId ? ` and '${parentId}' in parents` : ''}`
    );
    const listRes = await request({
      url: `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)`,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const listData = (listRes.data ?? {}) as { files?: { id: string }[] };
    if (listData.files?.length) return listData.files[0].id;
    return createFile(accessToken, {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    });
  }

  /** Makes an empty file or a folder in Drive and returns its id. */
  async function createFile(accessToken: string, metadata: object): Promise<string> {
    const res = await request({
      url: 'https://www.googleapis.com/drive/v3/files',
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      data: JSON.stringify(metadata),
    });
    const id = (res.data as { id?: string } | undefined)?.id;
    if (!id) throw new SyncError('other', 'Could not create the Drive file.');
    return id;
  }

  /** Sends a file's contents to an existing Drive file, returning Drive's answer. */
  async function sendContents(accessToken: string, fileId: string, path: string): Promise<string | undefined> {
    let result: Awaited<ReturnType<typeof FileTransfer.uploadFile>>;
    try {
      result = await FileTransfer.uploadFile({
        url: `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id,modifiedTime`,
        path,
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/octet-stream' },
        connectTimeout: 30_000,
        readTimeout: 30_000,
      });
    } catch {
      throw new SyncError('offline', OFFLINE_MESSAGE);
    }
    const code = Number(result.responseCode);
    if (code < 200 || code >= 300) throw errorForStatus(code, result.response);
    return result.response;
  }

  const picturesFolder = async (accessToken: string) =>
    findOrCreateFolder(accessToken, PICTURES_FOLDER_NAME, await findOrCreateFolder(accessToken));

  const pictureSync = createPictureSync({
    inUse: () => store.picturesInUse(),
    onDevice: async () => new Set((await pictures.list()).map((p) => p.name)),
    readRemoved: async () => pictures.readNotes().removed ?? [],
    clearRemoved: async () => pictures.writeNotes({ ...pictures.readNotes(), removed: [] }),
    async list() {
      const accessToken = await getAccessToken();
      const q = encodeURIComponent(`'${await picturesFolder(accessToken)}' in parents and trashed=false`);
      const found = new Map<string, string>();
      let page = '';
      do {
        const res = await request({
          url: `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&pageSize=1000&fields=nextPageToken,files(id,name,size)${page && `&pageToken=${encodeURIComponent(page)}`}`,
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const data = (res.data ?? {}) as { files?: { id: string; name: string; size?: string }[]; nextPageToken?: string };
        // An empty one is an upload that was cut off: it counts as not there.
        for (const { id, name, size } of data.files ?? []) if (isPictureName(name) && Number(size) > 0) found.set(name, id);
        page = data.nextPageToken ?? '';
      } while (page);
      return found;
    },
    async upload(name) {
      const accessToken = await getAccessToken();
      const fileId = await createFile(accessToken, { name, parents: [await picturesFolder(accessToken)] });
      await sendContents(accessToken, fileId, await pictures.pathOf(name));
    },
    async download(id, name) {
      const accessToken = await getAccessToken();
      const temp = `${await pictures.pathOf(name)}.download`;
      try {
        await FileTransfer.downloadFile({
          url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media`,
          path: temp,
          headers: { Authorization: `Bearer ${accessToken}` },
          connectTimeout: 30_000,
          readTimeout: 30_000,
        });
        const { data } = await Filesystem.readFile({ path: temp });
        return (await pictures.save(name.slice(65), String(data))) === name;
      } catch {
        throw new SyncError('offline', OFFLINE_MESSAGE);
      } finally {
        await discard(temp);
      }
    },
    async remove(id) {
      const accessToken = await getAccessToken();
      await request({ url: `https://www.googleapis.com/drive/v3/files/${id}`, method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } });
    },
  });

  async function findRemote(): Promise<RemoteFile | null> {
    const accessToken = await getAccessToken();
    const folderId = await findOrCreateFolder(accessToken);
    const q = encodeURIComponent(`name='${DB_FILE_NAME}' and '${folderId}' in parents and trashed=false`);
    const res = await request({
      url: `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime,size)`,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (res.data ?? {}) as { files?: RemoteFile[] };
    return data.files?.[0] ?? null;
  }

  async function databasePath(): Promise<string> {
    const path = await store.getDatabaseFilePath();
    if (!path) throw new SyncError('other', 'Could not locate the database file on this device.');
    return path;
  }

  async function upload(existing: RemoteFile | null): Promise<{ modifiedTime?: string }> {
    await pictureSync.send();
    const accessToken = await getAccessToken();
    const dbFilePath = await databasePath();

    // The native connection stays open and writes to a side file (WAL) first. Without this, the
    // newest changes could be missing from the file about to be uploaded.
    await store.checkpoint();
    // Drive's uploadType=media endpoint only sets file *content*, so a brand new file needs its
    // name and folder created first.
    const fileId = existing?.id ?? (await createFile(accessToken, { name: DB_FILE_NAME, parents: [await findOrCreateFolder(accessToken)] }));
    const answer = await sendContents(accessToken, fileId, dbFilePath);
    try {
      return JSON.parse(answer ?? '{}') as { modifiedTime?: string };
    } catch {
      return {}; // uploaded fine; the next check just treats Drive's copy as "maybe newer"
    }
  }

  // Real bug found in the field (v1.2.0, a ~9 MB database after books were synced from desktop):
  // pull() used to close the connection and then FileTransfer.downloadFile straight over the live
  // database file — the native downloader opens the target with a plain truncating
  // FileOutputStream and streams into it, no temp file. The app process died partway through that
  // download (logs show the old process replaced by a fresh one with no JS error in between), so
  // the next launch found a half-written file: "database disk image is malformed" on the very
  // first PRAGMA, and the app could never boot again. Drive's own copy was confirmed byte-identical
  // to desktop's and healthy — the damage was purely this in-place overwrite. Now: download to a
  // separate temp file while the live database stays untouched and open, verify it's complete
  // (byte size must match Drive's metadata), and only then close the connection, keep the old file
  // as a `.prev` backup (capacitorDriver.ts restores it automatically if the new one ever fails to
  // open), and swap the new one in with a rename. Any interruption before the rename now leaves
  // only a stray temp file behind, never a broken database.
  async function download(file: RemoteFile): Promise<string> {
    const accessToken = await getAccessToken();
    const tempPath = `${await databasePath()}.download`;
    try {
      await FileTransfer.downloadFile({
        url: `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
        path: tempPath,
        headers: { Authorization: `Bearer ${accessToken}` },
        connectTimeout: 30_000,
        readTimeout: 30_000,
      });
    } catch {
      await discard(tempPath);
      throw new SyncError('offline', OFFLINE_MESSAGE);
    }
    const { size } = await Filesystem.stat({ path: tempPath });
    const expected = file.size ? Number(file.size) : null;
    if (size < 100 || (expected !== null && size !== expected)) {
      await discard(tempPath);
      throw new SyncError(
        'offline',
        `The download from Drive was incomplete (${size} of ${expected ?? '?'} bytes). Your data here was left untouched.`
      );
    }
    return tempPath;
  }

  const discard = (path: string) => Filesystem.deleteFile({ path }).catch(() => {});

  async function readBytes(path: string): Promise<Uint8Array> {
    const { data } = await Filesystem.readFile({ path });
    return base64ToBytes(data as string);
  }

  /** Puts another file in place of the live database, then reloads the app against it. The old file
   * stays next to it as `.prev`, which capacitorDriver.ts restores if the new one won't open. */
  async function replaceDatabase(sourcePath: string): Promise<void> {
    const dbFilePath = await databasePath();
    // From here on the live database is closed, so even a failure has to end in a reload rather
    // than leave the app talking to a closed connection.
    await store.close();
    try {
      await discard(`${dbFilePath}.prev`);
      await Filesystem.copy({ from: dbFilePath, to: `${dbFilePath}.prev` }).catch(() => {});
      await Filesystem.rename({ from: sourcePath, to: dbFilePath });
    } finally {
      setTimeout(() => window.location.reload(), 400);
    }
  }

  const engine = createSyncEngine({
    isConnected: async () => !!(await store.getSetting('googleRefreshToken')),
    isAutoSyncOn: async () => (await store.getSetting('autoSyncEnabled')) === 'on',
    readState: readDriveSyncState,
    writeState: writeDriveSyncState,
    findRemote,
    upload,
    async mergeRemote(file, lastSyncAt) {
      const tempPath = await download(file);
      try {
        const other = await openDatabaseFile(await readBytes(tempPath));
        try {
          return await store.mergeFrom(other.read, lastSyncAt, async () => void (await backups.create('before-sync')));
        } finally {
          other.close();
        }
      } finally {
        await discard(tempPath);
      }
    },
    fetchPictures: () => pictureSync.fetch(),
    async replaceLocal(file) {
      const tempPath = await download(file);
      await backups.create('before-pull');
      await replaceDatabase(tempPath);
      const now = new Date().toISOString();
      writeDriveSyncState({ lastPulledAt: now, lastSyncedAt: now, driveFileModifiedTime: file.modifiedTime, dirty: false, needsDecision: false });
    },
    async backupRemote(file) {
      const tempPath = await download(file);
      try {
        await backups.create('drive-copy', tempPath);
      } finally {
        await discard(tempPath);
      }
    },
    markAsMaster: () => store.setSetting(DATA_EPOCH_KEY, new Date().toISOString()),
    onDataChanged: () => dataListeners.forEach((cb) => cb()),
    onStateChange: (state) => stateListeners.forEach((cb) => cb(state)),
  });

  /** Downloads a book PDF desktop synced to Drive's Books/ subfolder into this device's own
   * app-private storage — same Directory.Data convention MobileLibraryScreen's NewBookDialog
   * already uses for a locally-picked PDF, so the result behaves identically to a normally-added
   * book from here on (Library just sets its filePath/hostname to this device's own). */
  async function downloadBookFile(driveFileId: string, bookId: string): Promise<DriveSyncResult & { filePath?: string }> {
    try {
      const accessToken = await getAccessToken();
      const filename = `book-drive-${bookId}.pdf`;
      const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Data });
      const filePath = uri.startsWith('file://') ? uri.slice('file://'.length) : uri;

      const result = await FileTransfer.downloadFile({
        url: `https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`,
        path: filePath,
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!result.path) return { ok: false, error: 'Download did not complete.' };
      return { ok: true, filePath: result.path };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  return {
    engine,
    connect,
    disconnect,
    status,
    downloadBookFile,
    push: () => engine.push(),
    pull: () => engine.resolve('keep-drive'),
    syncNow: () => engine.syncNow(),
    resolveConflict: (choice) => engine.resolve(choice),
    getSyncState: async () => engine.getState(),
    onSyncState(callback) {
      stateListeners.push(callback);
      return () => {
        stateListeners = stateListeners.filter((cb) => cb !== callback);
      };
    },
    onDataChanged(callback) {
      dataListeners.push(callback);
      return () => {
        dataListeners = dataListeners.filter((cb) => cb !== callback);
      };
    },
  };
}
