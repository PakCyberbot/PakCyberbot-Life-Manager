// The mobile equivalent of apps/desktop/electron/preload.ts — builds the
// window.api object packages/core's stores call into. Where desktop's
// preload forwards to ipcMain handlers in a separate Node process, mobile
// implements everything directly in this same JS context: CapacitorHttp
// (enabled in capacitor.config.ts) patches fetch/XHR to route through native
// networking, so the same "pure REST" logic desktop runs in its main process
// (YouTube oEmbed, Wikipedia lookup, og:image scraping, Drive's API) works
// here too without hitting WebView CORS restrictions.
//
// Phase 1 scope: db/settings, a working subset of system+media, local
// backup (export/import), Drive sync, and News refresh (see buildNews below)
// are real. Everything else desktop-only (native file dialogs, other AI
// provider calls, Jobs refresh) is a deliberate stub — but the full
// LifeManagerApi shape is still implemented so the type contract stays
// honest rather than silently narrowed.

import { rescheduleReminders } from '../notifications/reminders';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Device } from '@capacitor/device';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AiApi,
  BackupApi,
  BackupResult,
  DbApi,
  DialogApi,
  DriveApi,
  EarningWaysApi,
  EntertainmentApi,
  FoodApi,
  JobsApi,
  LifeManagerApi,
  MediaApi,
  NewsApi,
  NewsFetchResult,
  SettingsApi,
  SystemApi, StorageApi, UpdatesApi } from '@life-manager/core';
import { isLockedBackup, lockBackup, LOCKED_BACKUP_EXTENSION, unlockBackup } from '@life-manager/core';
import { base64ToBytes } from '@life-manager/ui';
import { DB_RECOVERY_NOTICE_KEY, type MobileDataStore } from '@life-manager/db/src/capacitorDriver';
import { toLocalDateKey, type NewsCategory, type NewsItem, unusedBookFiles, LATEST_RELEASE_API, newerRelease, type UpdateStatus, type Book, type BookLocalFile } from '@life-manager/shared';
import { createMobileDriveSync, writeDriveSyncState } from '../drive/mobileDriveSync';
import rootPackage from '../../../../package.json';
import { pictureType, tidyPictures } from '@life-manager/db/src/pictures';
import type { MobilePictures } from '../native/pictures';
import { createMobileBackups, type MobileBackups } from './mobileBackups';
import { LocalFileOpener } from '../native/localFileOpener';
import { buildNewsQuery, fetchNewsForCategory, summarizeBlogDigest } from '../news/mobileNewsFetch';
import { askMobileAi, mobileAis } from '../news/mobileAiProviders';

const NOT_AVAILABLE = 'Not available on mobile in this version.';

// Cached once — a device doesn't change identity between calls, and this
// value fills the same role os.hostname() plays on desktop for Books'
// hostname field (which host a file-backed row belongs to).
let cachedHostname: string | null = null;
async function getHostname(): Promise<string> {
  if (cachedHostname) return cachedHostname;
  const info = await Device.getId();
  const deviceInfo = await Device.getInfo();
  // Short and human-readable (e.g. "Pixel 9"), with enough of the device's
  // stable identifier appended to disambiguate two phones of the same model.
  cachedHostname = `${deviceInfo.model ?? 'Android device'} (${info.identifier.slice(0, 6)})`;
  return cachedHostname;
}

function buildDb(store: MobileDataStore, markChanged: () => void): DbApi {
  return {
    // Each generic parameter has to be forwarded explicitly (store.list<T>(...),
    // not store.list(...)) — without it, TS can't infer T from the arguments
    // alone and silently narrows the inner call to T=unknown, which then
    // fails to satisfy DbApi's own T at the outer call site.
    list: <T,>(table: string, where?: Record<string, unknown>) => store.list<T>(table, where),
    get: <T,>(table: string, id: string) => store.get<T>(table, id),
    create: async <T,>(table: string, row: T) => {
      const result = (await store.create(table, row as Record<string, unknown>)) as T;
      markChanged();
      return result;
    },
    update: async (table, id, patch) => {
      const result = await store.update(table, id, patch);
      markChanged();
      return result;
    },
    remove: async (table, id) => {
      const result = await store.remove(table, id);
      markChanged();
      return result;
    },
    hardRemove: async (table, id) => {
      const result = await store.hardRemove(table, id);
      markChanged();
      return result;
    },
    listDeleted: <T,>(table: string) => store.listDeleted<T>(table),
    restore: async (table, id) => {
      await store.restore(table, id);
      markChanged();
    },
  };
}

function buildSettings(store: MobileDataStore, markChanged: () => void, onAutoSyncToggled: () => void): SettingsApi {
  return {
    get: (key) => store.getSetting(key),
    set: async (key, value) => {
      await store.setSetting(key, value);
      markChanged();
      if (key === 'autoSyncEnabled') onAutoSyncToggled();
    },
  };
}

// --- Media: og:image/title/favicon + YouTube/Wikipedia lookups, ported from
// apps/desktop/electron/main.ts's logic (see CLAUDE.md's Library/News
// sections) — same regex-based extraction, same fetch-and-inline-as-data:URI
// discipline, just running in this JS context instead of a Node main process.

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

// A real-world og:image/favicon fetch has no upper bound on the other end — some sites' hero
// images run several MB — and a hung request (slow host, a redirect chain that never resolves)
// has no natural timeout either. Neither mattered on desktop (Node's fetch has no default
// timeout either, but Buffer handles even a large arraybuffer fine), but both are real hazards
// in a memory-constrained mobile WebView, and are the most likely explanation for a second real
// bug found live on a user's device: saving a web link first "had an issue" (this fetch hanging
// or the WebView struggling on a large image), and shortly after, the local database was found
// corrupted the next time the app opened (see capacitorDriver.ts's own notes on that failure
// mode) — a WebView OOM/crash partway through this same call's own db.update() write landing on
// the native SQLite bridge is a very plausible way to interrupt a write mid-transaction. Capped
// and given a timeout here so a huge or hanging fetch is skipped outright instead of risking
// either, even though this isn't provable as *the* cause with certainty.
const FETCH_TIMEOUT_MS = 20000;
const MAX_PREVIEW_IMAGE_BYTES = 4 * 1024 * 1024;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageAsDataUri(imageUrl: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(imageUrl);
    if (!res.ok) return null;

    // Bail before downloading anything if the server told us upfront — not every host sends
    // Content-Length (chunked transfer omits it), so this is a best-effort early exit, not the
    // only guard; the byteLength check below after download is the real backstop.
    const declaredLength = Number(res.headers.get('content-length') ?? 'NaN');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PREVIEW_IMAGE_BYTES) return null;

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_PREVIEW_IMAGE_BYTES) return null;

    const type = pictureType(res.headers.get('content-type'));
    if (!type) return null;
    const bytes = new Uint8Array(buf);
    // Building the binary string one byte at a time (the previous version's
    // `for (...) binary += String.fromCharCode(bytes[i])`) is O(n²) in effect for a large
    // buffer — each += re-copies the whole string so far — and was a real risk of janking or
    // OOMing the WebView well before the 4MB cap above would even matter for a merely
    // "sizable, not huge" image. Chunking keeps each concatenation bounded and linear overall.
    let binary = '';
    const CHUNK = 8192;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

const MAX_PAGE_BYTES = 5 * 1024 * 1024;

/** A page's own HTML, or null if it isn't a web page, is huge or can't be reached. */
async function fetchPageHtml(url: string): Promise<string | null> {
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) return null;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'text/html' } });
    if (!res.ok || !(res.headers.get('content-type') ?? 'text/html').includes('html')) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_PAGE_BYTES) return null;
    const html = await res.text();
    return html.length > MAX_PAGE_BYTES ? null : html;
  } catch {
    return null;
  }
}

async function fetchYouTubeThumbnail(url: string): Promise<{ title: string | null; thumbnail: string | null } | null> {
  try {
    const res = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; thumbnail_url?: string };
    const thumbnail = data.thumbnail_url ? await fetchImageAsDataUri(data.thumbnail_url) : null;
    return { title: data.title ?? null, thumbnail };
  } catch {
    return null;
  }
}

async function fetchWikipediaSummaryThumbnail(title: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { thumbnail?: { source?: string } };
    return data.thumbnail?.source ?? null;
  } catch {
    return null;
  }
}

const ENTERTAINMENT_TYPE_HINT: Record<string, string> = {
  movie: 'film',
  show: 'TV series',
  anime: 'anime',
  game: 'video game',
  book: 'book',
  other: '',
};

async function fetchWikipediaThumbnail(title: string, type: string): Promise<string | null> {
  const hint = ENTERTAINMENT_TYPE_HINT[type] ?? '';
  const query = hint ? `${title} ${hint}` : title;
  let imageUrl = await fetchWikipediaSummaryThumbnail(title);
  if (!imageUrl) {
    try {
      const searchRes = await fetchWithTimeout(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&format=json`
      );
      if (searchRes.ok) {
        const [, titles] = (await searchRes.json()) as [string, string[]];
        if (titles?.[0]) imageUrl = await fetchWikipediaSummaryThumbnail(titles[0]);
      }
    } catch {
      // fall through to null below
    }
  }
  return imageUrl ? fetchImageAsDataUri(imageUrl) : null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function extractMetaContent(html: string, property: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`,
    'i'
  );
  const match = html.match(pattern);
  const value = match?.[1] ?? match?.[2];
  return value ? decodeHtmlEntities(value) : null;
}

async function fetchWebPreview(url: string): Promise<{ title: string | null; image: string | null; favicon: string | null } | null> {
  try {
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' } });
    if (!res.ok) return null;
    const html = await res.text();

    const ogTitle = extractMetaContent(html, 'og:title');
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = ogTitle ?? (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]) : null);

    const ogImage = extractMetaContent(html, 'og:image');
    const iconMatch = html.match(/<link[^>]+rel=["'](?:shortcut icon|icon|apple-touch-icon)["'][^>]+href=["']([^"']+)["']/i);

    const origin = new URL(url).origin;
    const resolvedImage = ogImage ? new URL(ogImage, url).href : null;
    const resolvedFavicon = iconMatch ? new URL(iconMatch[1], url).href : `${origin}/favicon.ico`;

    const [image, favicon] = await Promise.all([
      resolvedImage ? fetchImageAsDataUri(resolvedImage) : Promise.resolve(null),
      fetchImageAsDataUri(resolvedFavicon).catch(() => null),
    ]);

    return { title, image, favicon };
  } catch {
    return null;
  }
}

const media: MediaApi = {
  fetchPageHtml,
  fetchYouTubeThumbnail,
  fetchImageAsDataUri,
  fetchWikipediaThumbnail,
  fetchWebPreview,
};

// A book added on mobile (MobileLibraryScreen.tsx's NewBookDialog) or via
// share-intent always has no in-app reader to speak of — both openBookInApp
// and openBookExternally just hand the file to whatever app the user picks,
// via the native LocalFileOpenerPlugin (FileProvider + ACTION_VIEW, the
// mobile equivalent of desktop's shell.openPath "let the OS decide").
async function openBookWithSystemViewer(filePath: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await LocalFileOpener.openFile({ path: filePath, mimeType: 'application/pdf' });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function buildSystem(): SystemApi {
  return {
    hostname: getHostname,
    // capacitorDriver.ts leaves this behind when it had to repair a damaged database.
    startupNotice: async () => {
      const notice = localStorage.getItem(DB_RECOVERY_NOTICE_KEY);
      localStorage.removeItem(DB_RECOVERY_NOTICE_KEY);
      return notice;
    },
    // Reading an arbitrary already-on-disk path by string (as opposed to a
    // freshly user-picked File object, which NewBookDialog's own
    // readFileAsBase64(file: File) helper below already handles) is a
    // desktop-only need (native file dialogs hand back a path first).
    readFileAsBase64: async () => null,
    findLocalPaths: async () => ({}),
    readFiles: async () => ({ ok: false, reason: 'missing' }),
    keepFile: async () => null,
    detectPdfReader: async () => null,
    openBookInApp: async (input) => openBookWithSystemViewer(input.filePath),
    openBookExternally: async (input) => openBookWithSystemViewer(input.filePath),
    openExternal: async (url) => {
      // Custom Tabs only open web pages; Android hands tel: and mailto: to the right app.
      if (/^(tel|mailto):/i.test(url)) window.location.href = url;
      else await Browser.open({ url });
    },
    // No dedicated-window equivalent to Electron's BrowserWindow on mobile —
    // the system browser (Custom Tabs) is the closest "real page, not this
    // app's WebView" experience available.
    openWebsite: async (url) => {
      await Browser.open({ url });
      return { ok: true };
    },
    onBookmarkUpdate: () => () => {},
    openLocalPath: async () => ({ ok: false, error: NOT_AVAILABLE }),
    getDeviceSettings: async () => null,
    setDeviceSettings: async () => ({ closeToTray: false, startWithWindows: false, autoUpdate: false }),
    onOpenRequest: () => () => {},
    printPage: async () => null,
    saveFile: async ({ name, base64 }) => {
      try {
        const { uri } = await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache });
        await Share.share({ title: name, files: [uri] });
        return { ok: true };
      } catch (err) {
        // Closing the Share sheet is reported as an error too.
        const error = err instanceof Error ? err.message : String(err);
        return /cancel/i.test(error) ? { ok: false, cancelled: true } : { ok: false, error };
      }
    },
  };
}

const dialog: DialogApi = {
  pickPdf: async () => null,
  pickExecutable: async () => null,
  pickFileOrFolder: async (_kind) => null,
};

// The literal 16-byte SQLite header, byte-for-byte — same check, same exact
// string (not a space or other whitespace where the null byte goes) as
// desktop's db:import handler in main.ts, verified against a real DB file's
// actual bytes there. A picked file that doesn't start with this is rejected
// up front rather than handed to importRawDatabase and failing confusingly
// deep inside the native plugin.
const SQLITE_MAGIC = 'SQLite format 3\0';

async function looksLikeSqlite(file: Blob): Promise<boolean> {
  const header = await file.slice(0, SQLITE_MAGIC.length).text();
  return header === SQLITE_MAGIC;
}

// Exported so MobileLibraryScreen's NewBookDialog can reuse it for the same
// picked-File-to-base64 step, rather than duplicating this FileReader wrapper.
export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Mobile's local backup — the exact same raw .sqlite file format desktop's
// db:export/db:import use (see capacitorDriver.ts's getDatabaseFilePath/
// importRawDatabase), so a backup is interchangeable between the two apps.
// Export copies the live database file to the cache dir (a plain file copy —
// no JS-side byte handling) then hands it to the native Share sheet (there's
// no "Save As" dialog concept on Android) so the user picks where it actually
// ends up — Drive, Files, email. Import uses a plain HTML file input: a
// Capacitor WebView is real Chromium, so this already opens the native
// document picker with no extra plugin needed.
function buildBackup(store: MobileDataStore, backups: MobileBackups): BackupApi {
  /** A picked file waiting for its password. */
  let lockedImport: Uint8Array | null = null;
  return {
    list: () => backups.list(),
    create: () => backups.create('manual'),
    async restore(id): Promise<BackupResult> {
      const source = await backups.pathOf(id);
      if (!source) return { ok: false, error: 'That backup no longer exists.' };
      try {
        const { data } = await Filesystem.readFile({ path: source });
        await replaceWith(data as string, 'before-restore');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },

    async exportDatabase(password): Promise<BackupResult> {
      try {
        const dbFilePath = await store.getDatabaseFilePath();
        if (!dbFilePath) return { ok: false, error: 'Could not locate the database file on this device.' };
        const name = `life-manager-backup-${toLocalDateKey(new Date())}`;
        const fileName = `${name}.sqlite`;
        const copied = await store.withPicturesInside(async () => {
          await store.checkpoint(); // recent changes can still be in a file next to it
          return Filesystem.copy({ from: dbFilePath, to: fileName, toDirectory: Directory.Cache });
        });
        if (password) {
          const { data } = await Filesystem.readFile({ path: copied.uri });
          await Filesystem.deleteFile({ path: copied.uri }).catch(() => {});
          const locked = await lockBackup(base64ToBytes(data as string), password);
          return await buildSystem().saveFile({ name: `${name}.${LOCKED_BACKUP_EXTENSION}`, base64: await readFileAsBase64(new Blob([locked])) });
        }
        await Share.share({ title: 'PakCyberbot Life Manager backup', url: copied.uri });
        return { ok: true, path: fileName };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },

    importDatabase(): Promise<BackupResult> {
      return new Promise<BackupResult>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.style.display = 'none';
        const cleanup = () => input.remove();

        input.addEventListener('cancel', () => {
          cleanup();
          resolve({ ok: false, cancelled: true });
        });

        input.addEventListener('change', () => {
          const file = input.files?.[0];
          cleanup();
          if (!file) {
            resolve({ ok: false, cancelled: true });
            return;
          }
          (async () => {
            const start = new Uint8Array(await file.slice(0, 100).arrayBuffer());
            if (isLockedBackup(start)) {
              lockedImport = new Uint8Array(await file.arrayBuffer());
              resolve({ ok: false, needsPassword: true });
              return;
            }
            if (!(await looksLikeSqlite(file))) {
              resolve({ ok: false, error: "That file isn't a Life Manager backup." });
              return;
            }
            const base64 = await readFileAsBase64(file);
            await replaceWith(base64, 'before-import');
            resolve({ ok: true, path: file.name });
          })().catch((err) => resolve({ ok: false, error: String(err) }));
        });

        document.body.appendChild(input);
        input.click();
      });
    },

    async unlockImport(password): Promise<BackupResult> {
      if (!lockedImport) return { ok: false, error: 'Choose the file again.' };
      try {
        const bytes = await unlockBackup(lockedImport, password);
        if (!bytes) return { ok: false, needsPassword: true, error: 'Wrong password, or the file is damaged.' };
        const file = new Blob([bytes]);
        if (!(await looksLikeSqlite(file))) return { ok: false, error: "That file isn't a Life Manager backup." };
        await replaceWith(await readFileAsBase64(file), 'before-import');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
  };

  /** Replaces the live database (keeping a backup) and reloads. The next sync will ask which version
   * to keep instead of merging Drive's newer rows back in. */
  async function replaceWith(base64: string, backupKind: 'before-import' | 'before-restore') {
    await backups.create(backupKind);
    writeDriveSyncState({ dirty: true, needsDecision: true });
    try {
      await store.importRawDatabase(base64);
    } finally {
      setTimeout(() => window.location.reload(), 400);
    }
  }
}

// News/Jobs/Entertainment/EarningWays/Food all involve either an AI provider
// call or a live-fetch pipeline (RSS, job APIs) — mobile is read-mostly and
// never triggers these itself in Phase 1; it only ever displays whatever the
// synced DB already has. Stubs keep the type contract intact.
// Real port of main.ts's news:fetch handler + ai/news.ts/ai/providers.ts (see mobileNewsFetch.ts's
// own header comment) — the one deliberate exception to Phase 1's "mobile never runs its own AI/RSS
// fetches" boundary, since refreshing an EXISTING category from the phone is genuinely useful and the
// underlying fetch/regex logic is already 100% portable. Adding a NEW category stays desktop-only —
// nothing here creates a newsCategories row, only refreshes one that already exists.
function buildNews(store: MobileDataStore, markChanged: () => void): NewsApi {
  return {
    async fetch(categoryId) {
      const result = await refreshCategory(categoryId);
      if (result.ok) markChanged();
      return result;
    },
  };

  async function refreshCategory(categoryId: string): Promise<NewsFetchResult> {
      const category = await store.get<NewsCategory>('newsCategories', categoryId);
      if (!category) return { ok: false, error: 'Category not found.' };

      // 'blog' categories are primarily a live site preview, not an RSS/AI digest — same branch as
      // desktop's news:fetch handler, reusing the already-ported fetchWebPreview above. Alongside
      // that (only when an API-key AI provider is actually configured — no CLI-provider concept
      // on mobile), also runs the AI blog digest (summarizeBlogDigest), same as desktop.
      if (category.type === 'blog') {
        if (!category.url) return { ok: false, error: 'Set a URL for this blog/website in Settings first.' };
        const preview = await fetchWebPreview(category.url);
        if (!preview) return { ok: false, error: 'Could not load a preview for this URL — it may be blocking automated requests.' };
        const now = new Date().toISOString();
        const patch: Record<string, unknown> = { previewImage: preview.image, previewFavicon: preview.favicon, lastFetchedAt: now, updatedAt: now };
        if (preview.title && category.name === category.url) patch.name = preview.title;
        await store.update('newsCategories', categoryId, patch);

        const ais = await mobileAis((key) => store.getSetting(key));
        if (ais.length) {
          const blogName = typeof patch.name === 'string' ? patch.name : category.name;
          const blogDigestPrompt = await store.getSetting('blogDigestPrompt');
          const digest = await summarizeBlogDigest(category.url, blogName, ais, blogDigestPrompt);
          const existing = await store.list<NewsItem>('newsItems', { categoryId });
          await Promise.all(existing.map((item) => store.hardRemove('newsItems', item.id)));
          await Promise.all(
            digest.items.map((item) =>
              store.create('newsItems', {
                id: crypto.randomUUID(),
                categoryId,
                title: item.title,
                summary: item.summary,
                url: item.url,
                source: item.source,
                publishedAt: item.publishedAt,
                category: item.category,
                createdAt: now,
                updatedAt: now,
                deletedAt: null,
              })
            )
          );
        }

        return { ok: true, items: await store.list('newsItems', { categoryId }), category: await store.get('newsCategories', categoryId) };
      }

      const built = buildNewsQuery(category);
      if ('error' in built) return { ok: false, error: built.error };

      const ais = await mobileAis((key) => store.getSetting(key));

      const result = await fetchNewsForCategory(built.query, built.framing, ais);
      if (result.error) return { ok: false, error: result.error };

      // No replaceNewsItems driver method on mobile (only list/create/hardRemove exist generically)
      // — do the hard-delete-then-reinsert at this layer instead of adding one, smaller surface area.
      const existing = await store.list<NewsItem>('newsItems', { categoryId });
      await Promise.all(existing.map((item) => store.hardRemove('newsItems', item.id)));
      const now = new Date().toISOString();
      await Promise.all(
        result.items.map((item) =>
          store.create('newsItems', {
            id: crypto.randomUUID(),
            categoryId,
            title: item.title,
            summary: item.summary,
            url: item.url,
            source: item.source,
            publishedAt: item.publishedAt,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          })
        )
      );
      await store.update('newsCategories', categoryId, { lastFetchedAt: now, updatedAt: now });

      return { ok: true, items: await store.list('newsItems', { categoryId }), category: await store.get('newsCategories', categoryId) };
  }
}
const entertainment: EntertainmentApi = { generateVerdict: async () => ({ ok: false, error: NOT_AVAILABLE }) };
const earningWays: EarningWaysApi = {
  suggest: async () => ({ ok: false, error: NOT_AVAILABLE }),
  generateGuide: async () => ({ ok: false, error: NOT_AVAILABLE }),
};
const jobs: JobsApi = { fetch: async () => ({ ok: false, error: NOT_AVAILABLE }) };
const food: FoodApi = { generateInfo: async () => ({ ok: false, error: NOT_AVAILABLE }) };
function buildAi(store: MobileDataStore): AiApi {
  const ais = () => mobileAis((key) => store.getSetting(key));
  return {
    getStatus: async () => null,
    checkStatus: async () => null,
    onStatusChanged: () => () => {},
    listModels: async () => ({ models: [], error: NOT_AVAILABLE }),
    target: async () => {
      const [first, second] = await ais();
      return first ? { provider: first.provider, fallback: second?.provider ?? null, local: false } : null;
    },
    ask: async (prompt) => {
      const reply = await askMobileAi(await ais(), prompt);
      return reply.text === null ? { ok: false, error: reply.error } : { ok: true, text: reply.text };
    },
  };
}

let updateStatus: UpdateStatus = { current: rootPackage.version, latest: null, phase: 'idle', error: null };
const updateListeners = new Set<(status: UpdateStatus) => void>();
const updates: UpdatesApi = {
  status: async () => updateStatus,
  async check() {
    updateStatus = { ...updateStatus, error: null };
    try {
      const res = await fetchWithTimeout(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      updateStatus = { ...updateStatus, latest: newerRelease(await res.json(), updateStatus.current) };
      localStorage.setItem(UPDATE_CHECKED_KEY, String(Date.now()));
    } catch (err) {
      console.warn('[updates]', err);
      updateStatus = { ...updateStatus, error: "Couldn't check for updates." };
    }
    updateListeners.forEach((listener) => listener(updateStatus));
    return updateStatus;
  },
  install: async () => {}, // Android installs the downloaded file itself
  onChange(callback) {
    updateListeners.add(callback);
    return () => updateListeners.delete(callback);
  },
};
const UPDATE_CHECKED_KEY = 'updateCheckedAt';
const checkForUpdateDaily = () => {
  if (Date.now() - Number(localStorage.getItem(UPDATE_CHECKED_KEY) ?? 0) > 20 * 60 * 60_000) void updates.check();
};

function buildStorage(store: MobileDataStore, backups: MobileBackups, pictures: MobilePictures, markChanged: () => void): StorageApi {
  const directory = Directory.Data;
  const bookFiles = async () => (await Filesystem.readdir({ path: '', directory })).files.filter((f) => /\.pdf$/i.test(f.name));
  const unusedPdfs = async () => {
    const all = async <T,>(table: string) => [...(await store.list<T>(table)), ...(await store.listDeleted<T>(table))];
    return unusedBookFiles(await bookFiles(), await all<Book>('books'), await all<BookLocalFile>('bookLocalFiles'));
  };
  const sum = (files: { size: number }[]) => files.reduce((total, f) => total + f.size, 0);
  return {
    async usage() {
      await store.checkpoint();
      const inUse = await store.picturesInUse();
      const [images, books, copies] = [await pictures.list(), await bookFiles(), await backups.list()];
      const { size } = await Filesystem.stat({ path: await store.getDatabaseFilePath() });
      return {
        parts: [
          { id: 'database', bytes: size },
          { id: 'pictures', bytes: sum(images), count: images.length },
          { id: 'books', bytes: sum(books), count: books.length },
          { id: 'backups', bytes: sum(copies), count: copies.length },
        ],
        unusedBytes: sum(images.filter((p) => !inUse.has(p.name))) + sum(await unusedPdfs()),
      };
    },
    async cleanUp() {
      await tidyPictures(pictures, await store.picturesInUse(), new Date(), 0);
      for (const { name } of await unusedPdfs()) await Filesystem.deleteFile({ path: name, directory });
      await store.shrink();
      markChanged();
    },
  };
}

export function buildMobileApi(store: MobileDataStore, pictures: MobilePictures): LifeManagerApi {
  const backups = createMobileBackups(store);
  const { engine, ...drive } = createMobileDriveSync(store, backups, pictures);
  const markChanged = () => {
    engine.markChanged();
    rescheduleReminders();
  };

  // Android may suspend or kill the app soon after it leaves the screen, so finish a pending upload
  // right away. Coming back is when another device's changes matter most.
  void CapacitorApp.addListener('pause', () => void engine.flush());
  void CapacitorApp.addListener('resume', () => {
    void engine.poke();
    checkForUpdateDaily();
  });
  setTimeout(checkForUpdateDaily, 10_000);

  void backups
    .createDailyIfDue()
    .then(async () => void (await tidyPictures(pictures, await store.picturesInUse())))
    .catch((err) => console.warn('[backup] daily copy failed:', err))
    .finally(() => engine.start());

  return {
    db: buildDb(store, markChanged),
    settings: buildSettings(store, markChanged, () => void engine.refresh()),
    system: buildSystem(),
    dialog,
    media,
    drive,
    backup: buildBackup(store, backups),
    updates,
    storage: buildStorage(store, backups, pictures, markChanged),
    news: buildNews(store, markChanged),
    entertainment,
    earningWays,
    jobs,
    food,
    ai: buildAi(store),
  };
}
