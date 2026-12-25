// Google Drive push/pull sync, implemented against the plain Drive REST API
// via fetch — no `googleapis` SDK dependency (it's tens of MB for a handful
// of calls we can make directly). Scope is `drive.file`: the app can only
// see files/folders IT creates, never the user's whole Drive — this keeps it
// out of Google's "sensitive scope" verification process, which would
// otherwise be a real barrier for a personal project like this one.
//
// Setup this needs from the user (documented in structure.md §9 and in the
// Settings UI): a free Google Cloud OAuth "Desktop app" client ID + secret,
// pasted into Settings once. Nothing here works without that — there's no
// way to provision Google credentials on someone's behalf.

import { app, shell } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { looksLikeSqlite, replaceFile, type ElectronDataStore } from '@life-manager/db/src/electronDriver';
import { DATA_EPOCH_KEY } from '@life-manager/db/src/merge';
import { SyncError, type DeviceSyncState, type RemoteFile, type SyncAdapter, type SyncState } from '@life-manager/core/src/sync/syncEngine';
import { createPictureSync } from '@life-manager/core/src/sync/pictureSync';
import { isPictureName } from '@life-manager/db/src/pictures';
import type { Backups } from './backups';
import type { DesktopPictures } from './pictures';

const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email';
const DRIVE_FOLDER_NAME = 'PakCyberbot Life Manager';
const BOOKS_FOLDER_NAME = 'Books';
const PICTURES_FOLDER_NAME = 'Pictures';
const DB_FILE_NAME = 'life-manager.sqlite';
const OAUTH_TIMEOUT_MS = 120_000;

// lastPushedAt/lastPulledAt/driveFileModifiedTime are all genuinely per-device facts ("what does
// THIS device believe about its last sync"), yet they used to live as rows in the synced SQLite
// database itself — the exact thing that gets overwritten wholesale on every pull and re-read
// fresh from disk on the very next launch. That's a real bug, not just an odd modeling choice:
// push() read dbFilePath's bytes for upload *before* recording the new driveFileModifiedTime, so
// every pushed snapshot's own embedded value was always one version stale; pull() then tried to
// correct it by writing to the *pre-pull* in-memory store, but that correction is an ElectronData-
// Store write, which is debounced (~250ms) before it reaches disk — and Auto Sync's pull-on-
// startup calls app.exit() immediately after a real pull, well before that debounce fires, so the
// correction was silently discarded every single time. The freshly-pulled file on disk therefore
// always carried the same stale value forever, so pullIfNewer's very next comparison saw "remote
// is newer" again on every subsequent launch — an infinite pull-and-relaunch loop, confirmed live.
// Fixed by moving all three out of the synced database into a small sidecar JSON file next to it,
// written with a plain synchronous fs call (no debounce, no dependency on the store's lifecycle or
// on process-exit timing) that the sync operation itself can never overwrite.
function driveSyncStatePath(): string {
  return path.join(app.getPath('userData'), 'drive-sync-state.json');
}

export function readDriveSyncState(): DeviceSyncState {
  try {
    return JSON.parse(fs.readFileSync(driveSyncStatePath(), 'utf-8')) as DeviceSyncState;
  } catch {
    return {}; // no sidecar yet (fresh install, or never synced) — every field reads as unset
  }
}

export function writeDriveSyncState(patch: DeviceSyncState): void {
  try {
    const next = { ...readDriveSyncState(), ...patch };
    fs.writeFileSync(driveSyncStatePath(), JSON.stringify(next));
  } catch {
    // Best-effort — worst case pullIfNewer treats the next check as "maybe newer" again, the same
    // degraded-but-safe fallback the old design always had, not a new failure mode.
  }
}

export interface DriveUploadBookResult extends DriveSyncResult {
  fileId?: string;
}

export interface DriveSyncResult {
  ok: boolean;
  error?: string;
}

export interface DriveConnectResult extends DriveSyncResult {
  email?: string;
}

export interface DriveStatus {
  connected: boolean;
  email: string | null;
  lastPushedAt: string | null;
  lastPulledAt: string | null;
}

/** Every call to Google goes through here: it always times out, and always fails as a SyncError that
 * says whether to wait for the internet, sign in again, or neither. */
async function request(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new SyncError('offline', "Can't reach Google Drive. Changes stay on this device and will sync later.");
  }
  if (res.ok) return res;
  if (res.status === 401) throw new SyncError('reconnect', 'Google needs you to sign in again.');
  const body = (await res.text().catch(() => '')).slice(0, 200);
  throw new SyncError(res.status >= 500 ? 'offline' : 'other', `Google Drive returned an error (${res.status}): ${body}`);
}

const TRANSFER_TIMEOUT_MS = 5 * 60_000;

export function createDriveSync(store: ElectronDataStore, backups: Backups, pictures: DesktopPictures) {
  function credentials() {
    return {
      clientId: store.getSetting('googleClientId'),
      clientSecret: store.getSetting('googleClientSecret'),
    };
  }

  async function getAccessToken(): Promise<string> {
    const { clientId, clientSecret } = credentials();
    const refreshToken = store.getSetting('googleRefreshToken');
    if (!clientId || !clientSecret || !refreshToken) {
      throw new SyncError('reconnect', 'Not connected to Google Drive. Connect in Settings first.');
    }

    let res: Response;
    try {
      res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new SyncError('offline', "Can't reach Google Drive. Changes stay on this device and will sync later.");
    }
    if (res.status >= 500) throw new SyncError('offline', 'Google sign-in is not responding right now.');
    const data = (await res.json().catch(() => ({}))) as { access_token?: string };
    // A 4xx here means Google revoked or expired the saved sign-in. Retrying can't fix that.
    if (!res.ok || !data.access_token) throw new SyncError('reconnect', 'Google needs you to sign in again.');
    return data.access_token;
  }

  function status(): DriveStatus {
    const syncState = readDriveSyncState();
    return {
      connected: !!store.getSetting('googleRefreshToken'),
      email: store.getSetting('googleConnectedEmail'),
      lastPushedAt: syncState.lastPushedAt ?? null,
      lastPulledAt: syncState.lastPulledAt ?? null,
    };
  }

  function disconnect(): void {
    void store.setSetting('googleRefreshToken', '');
    store.setSetting('googleConnectedEmail', '');
    // The next account's Drive has its own history. Comparing against this one's could hide changes.
    writeDriveSyncState({ driveFileModifiedTime: undefined, lastSyncedAt: undefined });
    pictureSync.forget();
  }

  /** Runs the installed-app OAuth loopback flow (RFC 8252): open the system
   * browser to Google's consent screen, catch the redirect on a temporary
   * localhost server, exchange the code for tokens. */
  function connect(): Promise<DriveConnectResult> {
    const { clientId, clientSecret } = credentials();
    if (!clientId || !clientSecret) {
      return Promise.resolve({ ok: false, error: 'Add your Google Client ID and Secret in Settings first.' });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: DriveConnectResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(result);
      };

      // Captured once, when the server starts listening, and reused for both
      // the authorization request AND the token exchange — they must be
      // byte-for-byte identical or Google rejects the exchange. Previously
      // this was *recomputed* from server.address() inside the request
      // handler, after server.close() had already been called; Node nulls
      // the server's internal handle synchronously inside close(), so
      // address() then returns null and the port silently fell back to 0
      // (`http://127.0.0.1:0/`) — a redirect_uri that could never match,
      // so the exchange failed even though the browser had already shown
      // "Connected" (that response is sent before the mismatched exchange
      // ever runs). Confirmed live: the browser reached the success page,
      // but the app never picked up a refresh token.
      let redirectUri = '';

      const server = http.createServer(async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          const errorParam = url.searchParams.get('error');
          const code = url.searchParams.get('code');

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

          if (errorParam) {
            res.end('<html><head><meta charset="utf-8"></head><body>Sign-in was cancelled. You can close this tab.</body></html>');
            server.close();
            finish({ ok: false, error: 'Sign-in was cancelled.' });
            return;
          }
          if (!code) {
            res.end('Missing authorization code.');
            return;
          }

          res.end(
            '<html><head><meta charset="utf-8"></head><body>Connected — you can close this tab and return to the app.</body></html>'
          );
          server.close();

          const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              code,
              grant_type: 'authorization_code',
              redirect_uri: redirectUri,
            }),
          });
          const tokenData = (await tokenRes.json()) as {
            refresh_token?: string;
            access_token?: string;
            error_description?: string;
          };

          if (!tokenRes.ok || !tokenData.refresh_token) {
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
            const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
              headers: { Authorization: `Bearer ${tokenData.access_token}` },
            });
            if (userRes.ok) email = ((await userRes.json()) as { email?: string }).email;
          } catch {
            // Non-fatal — connection still succeeded even if we can't show an email.
          }
          if (email) store.setSetting('googleConnectedEmail', email);

          finish({ ok: true, email });
        } catch (err) {
          finish({ ok: false, error: String(err) });
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        redirectUri = `http://127.0.0.1:${port}/`;

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        void shell.openExternal(authUrl.toString());
      });

      const timeout = setTimeout(() => {
        try {
          server.close();
        } catch {
          // already closed
        }
        finish({ ok: false, error: 'Timed out waiting for Google sign-in.' });
      }, OAUTH_TIMEOUT_MS);
    });
  }

  async function findOrCreateFolder(accessToken: string): Promise<string> {
    const q = encodeURIComponent(
      `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
    );
    const listRes = await request(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const listData = (await listRes.json()) as { files?: { id: string }[] };
    if (listData.files?.length) return listData.files[0].id;

    const createRes = await request('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    });
    const createData = (await createRes.json()) as { id: string };
    return createData.id;
  }

  /** Same find-or-create shape as findOrCreateFolder above, generalized to nest one folder inside
   * another — used to get/create the "Books" subfolder inside the main Drive folder. */
  async function findOrCreateSubfolder(accessToken: string, name: string, parentId: string): Promise<string> {
    const q = encodeURIComponent(
      `name='${name}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`
    );
    const listRes = await request(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const listData = (await listRes.json()) as { files?: { id: string }[] };
    if (listData.files?.length) return listData.files[0].id;

    const createRes = await request('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
    });
    const createData = (await createRes.json()) as { id: string };
    return createData.id;
  }

  const picturesFolder = async (accessToken: string) =>
    findOrCreateSubfolder(accessToken, PICTURES_FOLDER_NAME, await findOrCreateFolder(accessToken));

  const pictureSync = createPictureSync({
    inUse: () => store.picturesInUse(),
    onDevice: async () => new Set(pictures.list().map((p) => p.name)),
    readRemoved: async () => pictures.readNotes().removed ?? [],
    clearRemoved: async () => pictures.writeNotes({ ...pictures.readNotes(), removed: [] }),
    async list() {
      const accessToken = await getAccessToken();
      const q = encodeURIComponent(`'${await picturesFolder(accessToken)}' in parents and trashed=false`);
      const found = new Map<string, string>();
      let page = '';
      do {
        const res = await request(
          `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&pageSize=1000&fields=nextPageToken,files(id,name)${page && `&pageToken=${encodeURIComponent(page)}`}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const data = (await res.json()) as { files?: { id: string; name: string }[]; nextPageToken?: string };
        for (const { id, name } of data.files ?? []) if (isPictureName(name)) found.set(name, id);
        page = data.nextPageToken ?? '';
      } while (page);
      return found;
    },
    async upload(name) {
      const accessToken = await getAccessToken();
      const metadata = { name, parents: [await picturesFolder(accessToken)] };
      await uploadMultipart(accessToken, null, metadata, 'application/octet-stream', fs.readFileSync(pictures.pathOf(name)));
    },
    async download(id, name) {
      const res = await request(
        `https://www.googleapis.com/drive/v3/files/${id}?alt=media`,
        { headers: { Authorization: `Bearer ${await getAccessToken()}` } },
        TRANSFER_TIMEOUT_MS
      );
      const base64 = Buffer.from(await res.arrayBuffer()).toString('base64');
      return pictures.save(name.slice(65), base64) === name;
    },
    async remove(id) {
      await request(`https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await getAccessToken()}` } });
    },
  });

  async function findRemote(): Promise<RemoteFile | null> {
    const accessToken = await getAccessToken();
    const folderId = await findOrCreateFolder(accessToken);
    const q = encodeURIComponent(`name='${DB_FILE_NAME}' and '${folderId}' in parents and trashed=false`);
    const res = await request(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime,size)`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as { files?: RemoteFile[] };
    return data.files?.[0] ?? null;
  }

  async function upload(dbFilePath: string, existing: RemoteFile | null): Promise<{ modifiedTime?: string }> {
    await pictureSync.send();
    const accessToken = await getAccessToken();
    store.flush(); // saves are delayed by a moment; what's uploaded has to include the latest change
    const metadata = existing ? {} : { name: DB_FILE_NAME, parents: [await findOrCreateFolder(accessToken)] };
    const res = await uploadMultipart(accessToken, existing?.id ?? null, metadata, 'application/octet-stream', fs.readFileSync(dbFilePath));
    return (await res.json()) as { modifiedTime?: string };
  }

  function uploadMultipart(accessToken: string, fileId: string | null, metadata: object, mimeType: string, bytes: Buffer): Promise<Response> {
    const boundary = 'lifemanagersync';
    const head =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
    const body = Buffer.concat([Buffer.from(head, 'utf-8'), bytes, Buffer.from(`\r\n--${boundary}--`, 'utf-8')]);
    return request(
      `https://www.googleapis.com/upload/drive/v3/files${fileId ? `/${fileId}` : ''}?uploadType=multipart&fields=id,modifiedTime`,
      {
        method: fileId ? 'PATCH' : 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      },
      TRANSFER_TIMEOUT_MS
    );
  }

  /** Downloads the database file, refusing anything incomplete or not a database. */
  async function download(file: RemoteFile): Promise<Buffer> {
    const accessToken = await getAccessToken();
    const res = await request(
      `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      TRANSFER_TIMEOUT_MS
    );
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await res.arrayBuffer());
    } catch {
      throw new SyncError('offline', 'The download from Google Drive was interrupted.');
    }
    if (!looksLikeSqlite(bytes) || (file.size && bytes.length !== Number(file.size))) {
      throw new SyncError('other', 'The file downloaded from Drive was incomplete or not a database. Your data here was left untouched.');
    }
    return bytes;
  }

  /** Per-book "Sync to mobile" — uploads a PDF's bytes (already read/base64-encoded by the
   * caller, same as every other data: URI in this app) into a "Books" subfolder inside the main
   * Drive folder, distinct from the database's own uploadBookFile-free push above. Re-uploads
   * overwrite the existing file (found by name) rather than creating a duplicate, so toggling
   * "Sync to mobile" off then on again — or a real re-sync — replaces content in place. */
  async function uploadBookFile(base64: string, filename: string): Promise<DriveUploadBookResult> {
    try {
      const accessToken = await getAccessToken();
      const parentId = await findOrCreateFolder(accessToken);
      const booksFolderId = await findOrCreateSubfolder(accessToken, BOOKS_FOLDER_NAME, parentId);

      const q = encodeURIComponent(`name='${filename}' and '${booksFolderId}' in parents and trashed=false`);
      const listRes = await request(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id)`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const listData = (await listRes.json()) as { files?: { id: string }[] };
      const existingId = listData.files?.[0]?.id ?? null;

      const metadata = existingId ? {} : { name: filename, parents: [booksFolderId] };
      const res = await uploadMultipart(accessToken, existingId, metadata, 'application/pdf', Buffer.from(base64, 'base64'));
      const uploaded = (await res.json()) as { id?: string };
      if (!uploaded.id) return { ok: false, error: 'Drive did not return a file id.' };
      return { ok: true, fileId: uploaded.id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The desktop-side mirror of mobile's own downloadBookFile — fetches a synced book's PDF bytes
   * by Drive file id into this machine's own local storage, for the case this device never had
   * (or no longer has) a local copy of its own: e.g. a book added on another desktop, or one whose
   * per-device bookLocalFiles entry here was lost (reinstall, moved profile). Writes into a Books/
   * folder under userData — a real, stable path this device controls — rather than touching
   * anything inside apps/desktop itself. */
  async function downloadBookFile(driveFileId: string, bookId: string): Promise<DriveSyncResult & { filePath?: string }> {
    try {
      const accessToken = await getAccessToken();
      const res = await request(
        `https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
        TRANSFER_TIMEOUT_MS
      );
      const bytes = Buffer.from(await res.arrayBuffer());
      const booksDir = path.join(app.getPath('userData'), 'Books');
      fs.mkdirSync(booksDir, { recursive: true });
      const filePath = path.join(booksDir, `${bookId}.pdf`);
      fs.writeFileSync(filePath, bytes);
      return { ok: true, filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The desktop half of the sync engine (packages/core/src/sync). `restart` must quit without saving
   * the old data still in memory over the file that was just put in place. */
  function createAdapter(
    dbPath: string,
    events: { onDataChanged: () => void; onStateChange: (state: SyncState) => void; restart: () => void }
  ): SyncAdapter {
    return {
      isConnected: async () => status().connected,
      isAutoSyncOn: async () => store.getSetting('autoSyncEnabled') === 'on',
      readState: readDriveSyncState,
      writeState: writeDriveSyncState,
      findRemote,
      upload: (existing) => upload(dbPath, existing),
      async mergeRemote(file, lastSyncAt) {
        return store.mergeFrom(await download(file), lastSyncAt, () => {
          store.flush();
          backups.create('before-sync');
        });
      },
      fetchPictures: () => pictureSync.fetch(),
      async replaceLocal(file) {
        const bytes = await download(file);
        store.flush();
        backups.create('before-pull');
        const tempPath = `${dbPath}.download`;
        fs.writeFileSync(tempPath, bytes);
        replaceFile(tempPath, dbPath);
        const now = new Date().toISOString();
        writeDriveSyncState({ lastPulledAt: now, lastSyncedAt: now, driveFileModifiedTime: file.modifiedTime, dirty: false, needsDecision: false });
        events.restart();
      },
      async backupRemote(file) {
        backups.create('drive-copy', await download(file));
      },
      async markAsMaster() {
        store.setSetting(DATA_EPOCH_KEY, new Date().toISOString());
      },
      onDataChanged: events.onDataChanged,
      onStateChange: events.onStateChange,
    };
  }

  return { connect, disconnect, uploadBookFile, downloadBookFile, status, createAdapter };
}
