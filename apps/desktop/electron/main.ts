import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElectronDataStore, looksLikeSqlite, replaceFile, type ElectronDataStore } from '@life-manager/db/src/electronDriver';
import { toLocalDateKey, unusedBookFiles, type Book, type BookLocalFile, type MindMap, type StorageUse } from '@life-manager/shared';
import type { DeviceSettings, OpenRequest } from '@life-manager/core/src/api';
import { createSyncEngine, type SyncEngine, type SyncResolution } from '@life-manager/core/src/sync/syncEngine';
import { createDriveSync, writeDriveSyncState } from './driveSync';
import { createBackups, type Backups } from './backups';
import { openSecretStore } from './secretStore';
import { createUpdates } from './updates';
import { createPictures, type DesktopPictures } from './pictures';
import { pictureType, tidyPictures } from '@life-manager/db/src/pictures';
import type { SecretStore } from '@life-manager/db/src/secrets';
import { isLockedBackup, lockBackup, LOCKED_BACKUP_EXTENSION, unlockBackup } from '@life-manager/core/src/backupFile';
import { createDeviceSettings } from './deviceSettings';
import { keepFile, readFiles, unusedMapFolders } from './files';
import { findLocalPaths } from './localPaths';
import { createVault, knownVaults } from './vault';
import { createReminders } from './reminders';
import { fetchNewsForCategory, fetchNewsForRssCategory, summarizeBlogDigest } from './ai/news';
import { generateEntertainmentVerdict } from './ai/entertainment';
import { generateEarningWayGuide, suggestEarningWays } from './ai/earningWays';
import { fetchJobsForSearch } from './ai/jobs';
import { generateFoodInfo } from './ai/food';
import { callAIWithFallback, describeLastAiError, getLastAiError, isCliProvider, listModels, type AiProviderId } from './ai/providers';
import { modelSettingKey, OLLAMA_URL } from '@life-manager/core/src/ai/apiProviders';
import { checkAiHealth, type AiHealthResult } from './ai/health';

// Without this, Electron derives the app name from package.json's "main"
// field ("@life-manager/desktop"), which puts userData in a messy nested
// "@life-manager/desktop" folder. Set it explicitly before any app.getPath() call.
app.setName('PakCyberbot Life Manager');
// Windows shows notifications only from an app it can name; the installer's shortcut carries this id.
app.setAppUserModelId('com.pakcyberbot.lifemanager');

// The whole database lives in this process's memory, so a second copy of the app would save over
// this one's changes (and the other way round). Opening it again just brings this window forward.
const isOnlyInstance = app.requestSingleInstanceLock();
if (!isOnlyInstance) app.quit();
app.on('second-instance', () => showMainWindow());

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

let store: ElectronDataStore | undefined;
let mainWindow: BrowserWindow | undefined;
/** The app is on its way out, so closing the window must not just hide it. */
let reallyQuitting = false;
let syncEngine: SyncEngine | undefined;

/** Background work (sync, AI status) can finish after the window is gone, where sending would throw. */
function sendToWindow(channel: string, ...args: unknown[]) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args);
}

/** Open and Save windows start in the folder used last; Electron would start in Downloads each time. */
let lastFolder: string | undefined;
async function askOpen(options: Electron.OpenDialogOptions) {
  const win = BrowserWindow.getFocusedWindow();
  const start = { defaultPath: lastFolder, ...options };
  const result = win ? await dialog.showOpenDialog(win, start) : await dialog.showOpenDialog(start);
  if (result.filePaths[0]) lastFolder = path.dirname(result.filePaths[0]);
  return result;
}
async function askSave(options: Electron.SaveDialogOptions & { defaultPath: string }) {
  const win = BrowserWindow.getFocusedWindow();
  const start = { ...options, defaultPath: path.join(lastFolder ?? app.getPath('documents'), options.defaultPath) };
  const result = win ? await dialog.showSaveDialog(win, start) : await dialog.showSaveDialog(start);
  if (result.filePath) lastFolder = path.dirname(result.filePath);
  return result;
}

/** Restarts without the usual save-on-quit: used after the database file was replaced, when what's
 * still in memory is the old data and must not be written over it. */
function restartWithoutSaving() {
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
  app.exit(0);
}

/** Opens the database. If the file is damaged, sets it aside (never deletes it) and falls back to
 * the newest local backup that opens, so the app always starts. */
async function openStore(
  dbPath: string,
  backups: Backups,
  secrets: SecretStore,
  pictures: DesktopPictures
): Promise<{ store: ElectronDataStore; notice: string | null }> {
  try {
    return { store: await createElectronDataStore(dbPath, secrets, pictures), notice: null };
  } catch (err) {
    console.error('[main] could not open the database:', err);
  }
  const damagedPath = dbPath.replace(/\.sqlite$/, `.damaged-${Date.now()}.sqlite`);
  replaceFile(dbPath, damagedPath);
  for (const backup of backups.list()) {
    try {
      fs.copyFileSync(backups.pathOf(backup.id)!, dbPath);
      const restored = await createElectronDataStore(dbPath, secrets, pictures);
      return {
        store: restored,
        notice: `Your data file was damaged, so the backup from ${new Date(backup.createdAt).toLocaleString()} was opened instead. The damaged file was kept: ${damagedPath}`,
      };
    } catch {
      fs.rmSync(dbPath, { force: true });
    }
  }
  return {
    store: await createElectronDataStore(dbPath, secrets, pictures),
    notice: `Your data file was damaged and there was no backup to open, so the app started empty. The damaged file was kept: ${damagedPath}. If you use Google Drive sync, reconnect it in Settings to get your data back.`,
  };
}

// --- AI status tracking -------------------------------------------------------
// Neither Gemini, OpenAI, nor Anthropic expose a real "remaining credits"
// number for their free/pay-as-you-go tiers, so this tracks the closest
// honest equivalent: whether the last known interaction with the active
// provider succeeded, updated two ways — an explicit check (Settings'
// "Check now") and ambiently, right after any real AI feature call, by
// consulting providers.ts's getLastAiError() for that call. Pushed to the
// renderer via 'ai:statusChanged' so Settings and the Sidebar warning both
// stay in sync without polling.

export interface AiStatus {
  provider: AiProviderId;
  ok: boolean;
  rateLimited: boolean;
  error?: string;
  checkedAt: string;
}

let lastAiStatus: AiStatus | null = null;

function broadcastAiStatus() {
  sendToWindow('ai:statusChanged', lastAiStatus);
}

function setAiStatus(provider: AiProviderId, result: AiHealthResult) {
  lastAiStatus = { provider, ok: result.ok, rateLimited: result.rateLimited, error: result.error, checkedAt: new Date().toISOString() };
  broadcastAiStatus();
}

interface AiChoice {
  provider: AiProviderId;
  apiKey: string;
  model?: string;
}

/** A provider with what it needs to be used, or null if it isn't set up. A CLI signs in by itself,
 * and Ollama needs only an address. */
function aiChoice(provider: AiProviderId): AiChoice | null {
  const apiKey = isCliProvider(provider) ? '' : provider === 'ollama' ? store!.getSetting('ollamaUrl') || OLLAMA_URL : (store!.getSetting(`${provider}ApiKey`) ?? '');
  if (!isCliProvider(provider) && !apiKey) return null;
  return { provider, apiKey, model: store!.getSetting(modelSettingKey(provider)) || undefined };
}

const activeProvider = () => (store!.getSetting('aiProvider') as AiProviderId | null) || 'gemini';

/** The provider every AI feature uses, and the one to try when it fails. */
function resolveAiConfig(): (AiChoice & { fallback: AiChoice | null }) | null {
  const first = aiChoice(activeProvider());
  if (!first) return null;
  const second = store!.getSetting('aiFallbackProvider') as AiProviderId | '' | null;
  return { ...first, fallback: second && second !== first.provider ? aiChoice(second) : null };
}

/** Whether an address is this computer itself. */
function isThisComputer(address: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname);
  } catch {
    return false;
  }
}

/** Call right after any real AI feature request completes, to passively keep the status fresh without a separate check call. */
function syncAiStatusFromLastCall(provider: AiProviderId) {
  const err = getLastAiError();
  if (err && err.provider === provider) {
    setAiStatus(provider, { ok: false, rateLimited: err.rateLimited, error: err.message });
  } else if (!err && lastAiStatus?.provider === provider && !lastAiStatus.ok) {
    // The last call for this provider succeeded — clear a previously-recorded failure.
    setAiStatus(provider, { ok: true, rateLimited: false });
  }
}

// Same two-candidate resolution as readFrameworkFile() in ai/framework.ts, for
// the same reason: a window icon loaded via BrowserWindow's `icon` option
// needs a real path on disk, and __dirname's "../../resources/icon.ico"
// traversal only reaches a real file in dev — inside a packaged app it
// resolves to a path still nested inside the virtual asar namespace, where
// native icon-loading can silently fail (confirmed live: "Failed to load
// image from path ...app.asar\resources\icon.ico" the first time this was
// packaged). The electron-builder "extraResources" entry for resources/
// copies the real file to process.resourcesPath/resources/icon.ico instead.
function resolveIconPath(): string {
  const packaged = path.join(process.resourcesPath ?? '', 'resources', 'icon.ico');
  if (fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '../../resources/icon.ico');
}

async function createWindow(hidden = false) {
  const win = new BrowserWindow({
    show: !hidden,
    width: 1320,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0f0f14',
    icon: resolveIconPath(),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // "Full screen" here means maximized (fills the screen but keeps window
  // chrome — title bar, minimize/close, taskbar access), not OS-level kiosk
  // fullscreen, which would hide those controls entirely. Maximized is what
  // most desktop apps mean by "opens full screen" and stays easy to get out of.
  win.once('ready-to-show', () => {
    if (hidden) {
      win.once('show', () => win.maximize());
      return;
    }
    win.maximize();
    win.show();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    // Dev-mode only: surface renderer console output (including uncaught
    // React/module errors) in this process's stdout, since it otherwise
    // only goes to DevTools where nothing outside the app can see it.
    win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${lineNumber})`);
    });
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    await win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return win;
}

// --- In-app PDF viewer with automatic bookmark tracking ---------------------
// Rather than shelling out to Edge/Adobe/Foxit — none of which expose any way
// to ask "what page is the user looking at" from outside the process — this
// opens the PDF in a plain Electron BrowserWindow with Chromium's own built-in
// PDF viewer (webPreferences.plugins: true). The page being read is asked from
// that viewer every second (its address does not follow scrolling), and on close
// the last one becomes the book's bookmark.

const openReaderWindows = new Map<number, { bookId: string; currentPage: number }>();

/** The page showing in Chromium's PDF viewer, or null while it loads. */
async function pageInViewer(contents: Electron.WebContents): Promise<number | null> {
  try {
    const viewer = contents.mainFrame.framesInSubtree.find((f) => f.url.startsWith('chrome-extension://'));
    const page: unknown = await viewer?.executeJavaScript(`document.querySelector('pdf-viewer').viewport.getMostVisiblePage() + 1`);
    return typeof page === 'number' && page > 0 ? page : null;
  } catch {
    return null;
  }
}

function openBookInAppWindow(input: { id: string; filePath: string; page: number }) {
  const { id, filePath, page } = input;
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: 'File not found on this machine.' };
  }

  const viewer = new BrowserWindow({
    width: 900,
    height: 1000,
    backgroundColor: '#525659',
    icon: resolveIconPath(),
    webPreferences: {
      plugins: true, // enables Chromium's built-in PDF viewer for file:// PDFs
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const windowId = viewer.id; // still readable once the window is gone
  openReaderWindows.set(windowId, { bookId: id, currentPage: Math.max(1, page) });

  const fileUrl = `${pathToFileURL(filePath).href}#page=${Math.max(1, page)}`;
  viewer.loadURL(fileUrl);

  // Until the viewer has gone to the saved page it reports page 1, which must not replace the bookmark.
  let arrived = false;
  const asking = setInterval(async () => {
    const now = await pageInViewer(viewer.webContents);
    const entry = openReaderWindows.get(windowId);
    if (!entry || !now) return;
    if (now === entry.currentPage) arrived = true;
    if (arrived || now > 1) entry.currentPage = now;
  }, 1000);

  viewer.on('closed', () => {
    clearInterval(asking);
    const entry = openReaderWindows.get(windowId);
    openReaderWindows.delete(windowId);
    if (!entry || !store) return;
    const updatedAt = new Date().toISOString();
    store.update('books', entry.bookId, { bookmarkPage: entry.currentPage, updatedAt });
    syncEngine?.markChanged();
    sendToWindow('book:bookmarkUpdated', { id: entry.bookId, page: entry.currentPage });
  });

  return { ok: true };
}

// --- Live website preview window ---------------------------------------------
// For News & Updates' "Blogs & Websites" and Library's Web Links: showing a
// real external page *inside* the app can't be done with an <iframe> (this
// app's CSP has no frame-src, so it falls back to default-src 'self' and
// blocks any iframe outright) or <webview> (not enabled, and would need its
// own security hardening) — and even without those restrictions, most real
// news/blog sites set X-Frame-Options/frame-ancestors and would refuse to be
// framed anyway. A plain top-level BrowserWindow doing a real loadURL() is
// not "framing" and is unaffected by either restriction — same trick as the
// PDF reader above (Chromium's own viewer in a dedicated window rather than
// reimplementing rendering). Kept deliberately as minimal as that window too:
// default frame, no custom chrome.

/** Links come from web pages, feeds and AI-ranked results. Handing any other scheme (file:, or a
 * program's own ms-…: links) to Windows could start something on this computer. */
function isWebUrl(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

function openWebsitePreviewWindow(url: string, title?: string | null) {
  if (!isWebUrl(url)) return { ok: false, error: 'Only web links (http or https) can be opened.' };
  const viewer = new BrowserWindow({
    width: 1000,
    height: 800,
    backgroundColor: '#0f0f14',
    icon: resolveIconPath(),
    title: title || url,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  viewer.webContents.on('will-navigate', (event, next) => {
    if (!isWebUrl(next)) event.preventDefault();
  });
  viewer.webContents.setWindowOpenHandler(({ url: next }) => {
    if (isWebUrl(next)) void viewer.loadURL(next);
    return { action: 'deny' };
  });
  viewer.loadURL(url);
  return { ok: true };
}

// --- External reader (optional) --------------------------------------------
// For anyone who'd rather read in their own Adobe/Foxit/Edge instead of the
// in-app viewer above. Trade-off: no automatic bookmark tracking here — we
// have no way to observe another process's state. Still jumps to the saved
// page: Adobe/Foxit via "/A page=N", or via the file://...#page=N fragment
// for whatever the OS default handler is (Edge/Chrome honor it; others just
// ignore the fragment and open normally).

const CANDIDATE_READERS: { type: 'adobe' | 'foxit'; path: string }[] = [
  { type: 'adobe', path: 'C:\\Program Files (x86)\\Adobe\\Acrobat Reader DC\\Reader\\AcroRd32.exe' },
  { type: 'adobe', path: 'C:\\Program Files\\Adobe\\Acrobat Reader DC\\Reader\\AcroRd32.exe' },
  { type: 'adobe', path: 'C:\\Program Files\\Adobe\\Acrobat DC\\Acrobat\\Acrobat.exe' },
  { type: 'foxit', path: 'C:\\Program Files (x86)\\Foxit Software\\Foxit PDF Reader\\FoxitPDFReader.exe' },
  { type: 'foxit', path: 'C:\\Program Files\\Foxit Software\\Foxit PDF Reader\\FoxitPDFReader.exe' },
  { type: 'foxit', path: 'C:\\Program Files (x86)\\Foxit Software\\Foxit Reader\\FoxitReader.exe' },
];

function detectPdfReader(): { type: 'adobe' | 'foxit'; path: string } | null {
  if (process.platform !== 'win32') return null;
  return CANDIDATE_READERS.find((r) => fs.existsSync(r.path)) ?? null;
}

function openBookExternally(input: { filePath: string; page: number; readerPath?: string | null }) {
  const { filePath, page, readerPath } = input;
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: 'File not found on this machine.' };
  }
  if (readerPath && fs.existsSync(readerPath)) {
    execFile(readerPath, ['/A', `page=${Math.max(1, page)}`, filePath], (err) => {
      if (err) void shell.openExternal(`${pathToFileURL(filePath).href}#page=${Math.max(1, page)}`);
    });
    return { ok: true };
  }
  void shell.openExternal(`${pathToFileURL(filePath).href}#page=${Math.max(1, page)}`);
  return { ok: true, viaDefault: true };
}

// --- Image fetching -----------------------------------------------------------
// Fetches image bytes and inlines them as a data: URI so the renderer never
// needs a live network call (and CSP stays locked to 'self'). Shared by the
// YouTube thumbnail lookup below and by any feature that takes a plain
// user-pasted image URL (e.g. Entertainment posters) — the URL is always
// something the user typed themselves, never something asked of an AI.

const FETCH_TIMEOUT_MS = 20_000;
/** Previews are stored inside the database, so a huge one would slow down every save and sync. */
const MAX_PREVIEW_IMAGE_BYTES = 4 * 1024 * 1024;

function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

async function fetchImageAsDataUri(imageUrl: string): Promise<string | null> {
  try {
    const imgRes = await fetchWithTimeout(imageUrl);
    if (!imgRes.ok || Number(imgRes.headers.get('content-length') ?? 0) > MAX_PREVIEW_IMAGE_BYTES) return null;
    const buf = Buffer.from(await imgRes.arrayBuffer());
    if (buf.length > MAX_PREVIEW_IMAGE_BYTES) return null;
    const type = pictureType(imgRes.headers.get('content-type'));
    if (!type) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// --- YouTube thumbnail lookup -----------------------------------------------
// Uses YouTube's public oEmbed endpoint (no API key needed) for the title,
// then fetchImageAsDataUri for the thumbnail itself.

async function fetchYouTubeThumbnail(url: string): Promise<{ title: string | null; thumbnail: string | null } | null> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetchWithTimeout(oembedUrl);
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; thumbnail_url?: string };
    const thumbnail = data.thumbnail_url ? await fetchImageAsDataUri(data.thumbnail_url) : null;
    return { title: data.title ?? null, thumbnail };
  } catch {
    return null;
  }
}

// --- Wikipedia poster/thumbnail lookup ---------------------------------------
// For Entertainment (movies/shows/anime/games/books/other): rather than
// asking the user to manually hunt down and paste a poster URL, or asking an
// AI for one (the "never ask AI for a URL" lesson from News/Jobs — it can't
// be trusted to reproduce a real image link), this queries Wikipedia's own
// free, keyless REST API using the title (+ a type-specific hint word to
// disambiguate, e.g. "film"/"video game") as the search term — a real search
// against a real source, same discipline as Google News RSS elsewhere.

const ENTERTAINMENT_TYPE_HINT: Record<string, string> = {
  movie: 'film',
  show: 'TV series',
  anime: 'anime',
  game: 'video game',
  book: 'book',
  other: '',
};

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

async function fetchWikipediaThumbnail(title: string, type: string): Promise<string | null> {
  const hint = ENTERTAINMENT_TYPE_HINT[type] ?? '';
  const query = hint ? `${title} ${hint}` : title;

  // Try the raw title first (fast path — works whenever the title itself is
  // already the Wikipedia page's exact title, e.g. "Elden Ring").
  let imageUrl = await fetchWikipediaSummaryThumbnail(title);

  // Otherwise resolve the best-matching page via opensearch (handles
  // disambiguation, e.g. "Inception" the word vs. "Inception (film)") using
  // the type-hinted query, then fetch that resolved title's summary.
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

// --- Web page preview lookup (og:image/og:title/favicon) --------------------
// Shared by Library's Web Links tab and News & Updates' "Blogs & Websites":
// fetches the page's own HTML and pulls its Open Graph title/image plus a
// favicon — a real preview of that real page, same "never ask an AI for a
// URL/image" discipline as the Wikipedia lookup above, just sourced directly
// from the page itself instead of a third-party API. No HTML parser
// dependency — regex extraction, consistent with how ai/news.ts already
// regex-parses RSS XML rather than pulling in a full parser for a handful of
// tags. A realistic User-Agent is set since a lot of sites silently reject
// (or serve a stripped-down page to) Node's default fetch UA.

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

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

const MAX_PAGE_BYTES = 5 * 1024 * 1024;

/** A page's own HTML, or null if it isn't a web page, is huge or can't be reached. */
async function fetchPageHtml(url: string): Promise<string | null> {
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) return null;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' } });
    if (!res.ok || !(res.headers.get('content-type') ?? 'text/html').includes('html')) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_PAGE_BYTES) return null;
    const html = await res.text();
    return html.length > MAX_PAGE_BYTES ? null : html;
  } catch {
    return null;
  }
}

interface WebPreview {
  title: string | null;
  image: string | null;
  favicon: string | null;
}

async function fetchWebPreview(url: string): Promise<WebPreview | null> {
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

interface NewsCategoryRow {
  id: string;
  type: string;
  name: string;
  prompt: string | null;
  locationValue: string | null;
  url: string | null;
}

/** Maps a category to (Google News RSS search query, AI relevance framing). 'blog' categories never
 * reach this — the news:fetch handler branches to fetchWebPreview() for them before calling this. */
function buildNewsQuery(category: NewsCategoryRow): { query: string; framing: string } | { error: string } {
  switch (category.type) {
    case 'custom':
      return { query: category.name, framing: category.prompt ?? category.name };
    case 'global-politics':
      return {
        query: 'global politics international relations',
        framing: category.prompt ?? 'Major global political and policy developments that matter to everyone.',
      };
    case 'country':
      if (!category.locationValue) return { error: 'Set a country for this category in Settings first.' };
      return { query: `${category.locationValue} news`, framing: `Most important recent news in ${category.locationValue}.` };
    case 'city':
      if (!category.locationValue) return { error: 'Set a city for this category in Settings first.' };
      return {
        query: `${category.locationValue} news`,
        framing: `Most important recent local news in ${category.locationValue}.`,
      };
    default:
      return { error: `Unknown category type: ${category.type}` };
  }
}

app.whenReady().then(async () => {
  if (!isOnlyInstance) return;
  const dbPath = path.join(app.getPath('userData'), 'life-manager.sqlite');
  const backups = createBackups(dbPath);
  const pictures = createPictures(path.join(app.getPath('userData'), 'pictures'));
  const opened = await openStore(dbPath, backups, await openSecretStore(path.join(app.getPath('userData'), 'secrets.json')), pictures);
  store = opened.store;
  if (store.cleanedOnOpen) writeDriveSyncState({ dirty: true });

  // --- Automatic backups ---
  // One copy a day. Checked hourly too, for a computer that stays on for weeks.
  const dailyBackup = () => {
    try {
      store!.flush();
      backups.createDailyIfDue();
      void store!.picturesInUse().then((inUse) => tidyPictures(pictures, inUse));
    } catch (err) {
      console.error('[main] daily backup failed:', err);
    }
  };
  dailyBackup();
  setInterval(dailyBackup, 60 * 60_000);

  // --- Drive sync ---
  // Runs entirely in the background, after the window is up: starting the app never waits for the
  // internet. Changes merged from another device are announced so open screens can reload.
  let onMerged = () => {};
  const driveSync = createDriveSync(store, backups, pictures);
  const engine = createSyncEngine(
    driveSync.createAdapter(dbPath, {
      onDataChanged: () => {
        onMerged();
        sendToWindow('drive:dataChanged');
      },
      onStateChange: (state) => sendToWindow('drive:syncState', state),
      restart: restartWithoutSaving,
    })
  );
  syncEngine = engine;

  // Closing the app within a few seconds of an edit used to lose the pending upload. Finish it
  // first, but never hold up quitting for more than 8 seconds; anything still waiting is remembered
  // and uploaded on the next launch.
  let quitting = false;
  app.on('before-quit', (event) => {
    reallyQuitting = true;
    if (quitting || !engine.hasUnsavedChanges()) return;
    event.preventDefault();
    quitting = true;
    const giveUp = new Promise((resolve) => setTimeout(resolve, 8000));
    void Promise.race([engine.flush(), giveUp]).finally(() => app.quit());
  });

  // --- Reminders and the tray ---
  const device = createDeviceSettings(path.join(app.getPath('userData'), 'device-settings.json'));
  const openInApp = (request: OpenRequest) => {
    showMainWindow();
    sendToWindow('app:open', request);
  };
  const reminders = createReminders(store, device, (notice) => openInApp(notice ? { section: notice.section, refId: notice.refId } : {}));
  const markChanged = engine.markChanged;
  engine.markChanged = () => {
    markChanged();
    reminders.changed();
  };
  onMerged = () => reminders.changed();
  // --- The Obsidian vault in Notes ---
  const vault = createVault({ get: device.get, save: device.save, toRecycleBin: (file) => shell.trashItem(file) });
  ipcMain.handle('vault:status', () => vault.status());
  ipcMain.handle('vault:known', () => knownVaults(app.getPath('appData')));
  ipcMain.handle('vault:choose', async (_e, folder?: string) => {
    if (folder) return knownVaults(app.getPath('appData')).some((v) => v.path === folder) ? vault.use(folder) : vault.status();
    const picked = await askOpen({ title: 'Choose your Obsidian vault', properties: ['openDirectory'] });
    return picked.canceled || !picked.filePaths[0] ? vault.status() : vault.use(picked.filePaths[0]);
  });
  ipcMain.handle('vault:forget', async () => void (await vault.use(null)));
  ipcMain.handle('vault:setEditable', (_e, editable: boolean) => vault.setEditable(editable === true));
  ipcMain.handle('vault:list', () => vault.list());
  ipcMain.handle('vault:read', (_e, file: string) => vault.read(file));
  ipcMain.handle('vault:readAsset', (_e, file: string) => vault.readAsset(file));
  ipcMain.handle('vault:write', (_e, file: string, text: string, modified: number) => vault.write(file, text, modified));
  ipcMain.handle('vault:create', (_e, folder: string, name: string, kind: 'note' | 'folder', text?: string) => vault.create(folder, name, kind, text));
  ipcMain.handle('vault:remove', (_e, file: string) => vault.remove(file));
  ipcMain.handle('vault:open', async (_e, file: string) => {
    const full = await vault.inside(file);
    if (!full || !fs.existsSync(full)) return { ok: false, error: 'That file is no longer there.' };
    if (/\.md$/i.test(full)) {
      const opened = await shell.openExternal(`obsidian://open?path=${encodeURIComponent(full)}`).then(() => true, () => false);
      return opened ? { ok: true } : { ok: false, error: "Obsidian isn't installed on this computer." };
    }
    const error = await shell.openPath(full);
    return error ? { ok: false, error } : { ok: true };
  });

  ipcMain.handle('device:get', () => device.forWindows());
  ipcMain.handle('device:set', (_e, patch: Partial<DeviceSettings>) => {
    const next = device.change(patch);
    updateTray(next.closeToTray);
    return next;
  });

  // Only there while the app can live without its window; a second icon nobody asked for is clutter.
  let tray: Tray | null = null;
  function updateTray(wanted: boolean) {
    if (!wanted) {
      tray?.destroy();
      tray = null;
      return;
    }
    if (tray) return;
    tray = new Tray(nativeImage.createFromPath(resolveIconPath()));
    tray.setToolTip('PakCyberbot Life Manager');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open', click: () => showMainWindow() },
        { label: 'Quick add', click: () => openInApp({ quickAdd: true }) },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ])
    );
    tray.on('click', () => showMainWindow());
  }
  updateTray(device.get().closeToTray);

  const hideInsteadOfClosing = (win: BrowserWindow) =>
    win.on('close', (event) => {
      if (reallyQuitting || !device.get().closeToTray) return;
      event.preventDefault();
      win.hide();
      if (!device.get().trayExplained) {
        new Notification({ title: 'Still running', body: 'Life Manager is in the tray next to the clock, so reminders keep coming. Right-click it to quit.' }).show();
        device.save({ trayExplained: true });
      }
    });

  ipcMain.handle('db:list', (_e, table: string, where?: Record<string, unknown>) => store!.list(table, where));
  ipcMain.handle('db:get', (_e, table: string, id: string) => store!.get(table, id));
  ipcMain.handle('db:create', async (_e, table: string, row: Record<string, unknown>) => {
    const result = await store!.create(table, row);
    engine.markChanged();
    return result;
  });
  ipcMain.handle('db:update', async (_e, table: string, id: string, patch: Record<string, unknown>) => {
    const result = await store!.update(table, id, patch);
    engine.markChanged();
    return result;
  });
  ipcMain.handle('db:remove', async (_e, table: string, id: string) => {
    const result = await store!.remove(table, id);
    engine.markChanged();
    return result;
  });
  ipcMain.handle('db:hardRemove', async (_e, table: string, id: string) => {
    const result = await store!.hardRemove(table, id);
    engine.markChanged();
    return result;
  });

  ipcMain.handle('db:listDeleted', (_e, table: string) => store!.listDeleted(table));
  ipcMain.handle('db:restore', (_e, table: string, id: string) => {
    store!.restore(table, id);
    engine.markChanged();
  });

  ipcMain.handle('settings:get', (_e, key: string) => store!.getSetting(key));
  ipcMain.handle('settings:set', async (_e, key: string, value: string) => {
    await store!.setSetting(key, value);
    engine.markChanged();
    if (key === 'autoSyncEnabled') void engine.refresh();
  });

  ipcMain.handle('system:hostname', () => os.hostname());
  ipcMain.handle('system:readFileAsBase64', (_e, filePath: string) => {
    try {
      return fs.readFileSync(filePath).toString('base64');
    } catch {
      return null;
    }
  });
  ipcMain.handle('system:findLocalPaths', (_e, paths: string[]) => findLocalPaths(paths));
  ipcMain.handle('system:readFiles', (_e, target: string, maxBytes: number) => readFiles(target, maxBytes));
  ipcMain.handle('system:keepFile', (_e, file: { folder: string; path: string[]; base64: string }) => keepFile(app.getPath('userData'), file));
  ipcMain.handle('system:detectPdfReader', () => detectPdfReader());
  ipcMain.handle('system:openBookInApp', (_e, input) => openBookInAppWindow(input));
  ipcMain.handle('system:openBookExternally', (_e, input) => openBookExternally(input));
  ipcMain.handle('system:openExternal', async (_e, url: string) => {
    if (isWebUrl(url) || /^mailto:/i.test(url) || /^tel:\+?\d+$/i.test(url)) await shell.openExternal(url);
  });
  ipcMain.handle('system:startupNotice', () => opened.notice);
  ipcMain.handle('system:openWebsite', (_e, url: string, title?: string) => openWebsitePreviewWindow(url, title));
  ipcMain.handle('system:printPage', async (e, size: { width: number; height: number }) => {
    const pdf = await e.sender.printToPDF({
      printBackground: true,
      pageSize: { width: size.width / 96, height: size.height / 96 },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageRanges: '1',
    });
    return pdf.toString('base64');
  });
  ipcMain.handle('system:saveFile', async (_e, file: { name: string; base64: string }) => {
    const name = path.basename(file.name);
    const extension = path.extname(name).slice(1);
    const options = { defaultPath: name, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] };
    const result = await askSave(options);
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    try {
      await fs.promises.writeFile(result.filePath, Buffer.from(file.base64, 'base64'));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('system:openLocalPath', async (_e, targetPath: string) => {
    if (!fs.existsSync(targetPath)) return { ok: false, error: 'This path does not exist on this machine.' };
    // shell.openPath opens a folder in the OS file browser or a file with its
    // default app, either way — no need to branch on file vs. folder here.
    // It resolves to '' on success, or an error string on failure.
    const errorMessage = await shell.openPath(targetPath);
    return errorMessage ? { ok: false, error: errorMessage } : { ok: true };
  });

  ipcMain.handle('dialog:pickPdf', async () => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    };
    const result = await askOpen(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
  ipcMain.handle('dialog:pickExecutable', async () => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Executable', extensions: ['exe'] }] : [],
    };
    const result = await askOpen(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
  ipcMain.handle('dialog:pickFileOrFolder', async (_e, kind: 'file' | 'folder') => {
    // Electron's own docs: on Windows/Linux, combining ['openFile', 'openDirectory']
    // in one dialog silently collapses to a directory-only picker — there is no
    // single native dialog offering a real choice between the two on those
    // platforms, so the caller declares intent up front and gets exactly one
    // property here. (macOS is the one platform where combining them works as
    // a toggle, but a single-property dialog works fine there too.)
    const options: Electron.OpenDialogOptions = { properties: [kind === 'folder' ? 'openDirectory' : 'openFile'] };
    const result = await askOpen(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    const picked = result.filePaths[0];
    return { path: picked, isFolder: fs.statSync(picked).isDirectory() };
  });

  ipcMain.handle('media:fetchPageHtml', (_e, url: string) => fetchPageHtml(url));
  ipcMain.handle('media:fetchYouTubeThumbnail', (_e, url: string) => fetchYouTubeThumbnail(url));
  ipcMain.handle('media:fetchImageAsDataUri', (_e, url: string) => fetchImageAsDataUri(url));
  ipcMain.handle('media:fetchWikipediaThumbnail', (_e, title: string, type: string) => fetchWikipediaThumbnail(title, type));
  ipcMain.handle('media:fetchWebPreview', (_e, url: string) => fetchWebPreview(url));

  ipcMain.handle('news:fetch', async (_e, categoryId: string) => {
    const result = await refreshNewsCategory(categoryId);
    if (result.ok) engine.markChanged();
    return result;
  });

  async function refreshNewsCategory(categoryId: string) {
    const category = store!.get<NewsCategoryRow>('newsCategories', categoryId);
    if (!category) return { ok: false, error: 'Category not found.' };

    // 'blog' categories are primarily a live site preview, not an RSS/AI digest — fetch
    // og:title/og:image/favicon straight from the site itself. Alongside that (only when an AI
    // provider is actually configured), also run the AI blog digest: read the page's own content
    // and pull out whatever looks like a genuinely recent update, stored as real newsItems rows
    // exactly like every other category type — see summarizeBlogDigest's own comment for why this
    // degrades to simply doing nothing (not an error) whenever there's nothing recent to show.
    if (category.type === 'blog') {
      if (!category.url) return { ok: false, error: 'Set a URL for this blog/website in Settings first.' };
      const preview = await fetchWebPreview(category.url);
      if (!preview) return { ok: false, error: 'Could not load a preview for this URL — it may be blocking automated requests.' };
      const now = new Date().toISOString();
      const patch: Record<string, unknown> = {
        previewImage: preview.image,
        previewFavicon: preview.favicon,
        lastFetchedAt: now,
        updatedAt: now,
      };
      // Only overwrite the name if the user never set a real one (still the placeholder URL).
      if (preview.title && category.name === category.url) patch.name = preview.title;
      store!.update('newsCategories', categoryId, patch);

      const ai = resolveAiConfig();
      if (ai) {
        const blogDigestPrompt = store!.getSetting('blogDigestPrompt');
        const digest = await summarizeBlogDigest(category.url, patch.name ? String(patch.name) : category.name, ai, blogDigestPrompt);
        syncAiStatusFromLastCall(ai.provider);
        store!.replaceNewsItems(
          categoryId,
          digest.items.map((item) => ({
            id: crypto.randomUUID(),
            title: item.title,
            summary: item.summary,
            url: item.url,
            source: item.source,
            publishedAt: item.publishedAt,
            category: item.category,
          }))
        );
      }

      return { ok: true, items: store!.list('newsItems', { categoryId }), category: store!.get('newsCategories', categoryId) };
    }

    // 'rss' categories read a user-supplied feed URL directly instead of a Google News search —
    // same AI ranking/formatting as every other digest type, just a different real item source.
    if (category.type === 'rss') {
      if (!category.url) return { ok: false, error: 'Set a feed URL for this RSS category in Settings first.' };
      const ai = resolveAiConfig();
      const result = await fetchNewsForRssCategory(category.url, category.prompt ?? category.name, ai);
      if (ai) syncAiStatusFromLastCall(ai.provider);
      if (result.error) return { ok: false, error: result.error };

      const now = new Date().toISOString();
      store!.replaceNewsItems(
        categoryId,
        result.items.map((item) => ({
          id: crypto.randomUUID(),
          title: item.title,
          summary: item.summary,
          url: item.url,
          source: item.source,
          publishedAt: item.publishedAt,
        }))
      );
      store!.update('newsCategories', categoryId, { lastFetchedAt: now, updatedAt: now });
      return { ok: true, items: store!.list('newsItems', { categoryId }), category: store!.get('newsCategories', categoryId) };
    }

    const built = buildNewsQuery(category);
    if ('error' in built) return { ok: false, error: built.error };

    const ai = resolveAiConfig();
    const result = await fetchNewsForCategory(built.query, built.framing, ai);
    if (ai) syncAiStatusFromLastCall(ai.provider);
    if (result.error) return { ok: false, error: result.error };

    const now = new Date().toISOString();
    store!.replaceNewsItems(
      categoryId,
      result.items.map((item) => ({
        id: crypto.randomUUID(),
        title: item.title,
        summary: item.summary,
        url: item.url,
        source: item.source,
        publishedAt: item.publishedAt,
      }))
    );
    store!.update('newsCategories', categoryId, { lastFetchedAt: now, updatedAt: now });

    return { ok: true, items: store!.list('newsItems', { categoryId }), category: store!.get('newsCategories', categoryId) };
  }

  ipcMain.handle('entertainment:generateVerdict', async (_e, input: { title: string; type: string }) => {
    const aiConfig = resolveAiConfig();
    if (!aiConfig) return { ok: false, error: 'No AI provider configured — set one up in Settings.' };
    const { provider, apiKey, model, fallback } = aiConfig;
    const customPrompt = store!.getSetting('entertainmentPrompt');
    const verdict = await generateEntertainmentVerdict(provider, apiKey, input.title, input.type, customPrompt, fallback, model);
    syncAiStatusFromLastCall(provider);
    if (!verdict) return { ok: false, error: describeLastAiError() ?? 'The AI did not give a usable answer.' };
    return { ok: true, verdict, provider };
  });

  ipcMain.handle('earningWays:suggest', async () => {
    const aiConfig = resolveAiConfig();
    if (!aiConfig) return { ok: false, error: 'No AI provider configured — set one up in Settings.' };
    const { provider, apiKey, model, fallback } = aiConfig;
    const activeGoals = store!.list<{ title: string; status: string }>('goals', { status: 'active' });
    const suggestions = await suggestEarningWays(
      provider,
      apiKey,
      activeGoals.map((g) => g.title),
      fallback,
      model
    );
    syncAiStatusFromLastCall(provider);
    if (!suggestions) return { ok: false, error: 'Could not get suggestions — check your API key/quota and try again.' };
    return { ok: true, suggestions };
  });

  ipcMain.handle('earningWays:generateGuide', async (_e, input: { title: string; category: string }) => {
    const aiConfig = resolveAiConfig();
    if (!aiConfig) return { ok: false, error: 'No AI provider configured — set one up in Settings.' };
    const { provider, apiKey, model, fallback } = aiConfig;
    const guide = await generateEarningWayGuide(provider, apiKey, input.title, input.category, fallback, model);
    syncAiStatusFromLastCall(provider);
    if (!guide) return { ok: false, error: 'Could not generate a guide — check your API key/quota and try again.' };
    return { ok: true, guide, provider };
  });

  ipcMain.handle('jobs:fetch', async (_e, searchId: string) => {
    const search = store!.get<{ id: string; keywords: string; prompt: string | null }>('jobSearches', searchId);
    if (!search) return { ok: false, error: 'Search not found.' };

    const ai = resolveAiConfig();
    const result = await fetchJobsForSearch(search.keywords, search.prompt ?? search.keywords, ai);
    if (ai) syncAiStatusFromLastCall(ai.provider);
    if (result.error) return { ok: false, error: result.error };

    const now = new Date().toISOString();
    store!.replaceJobListings(
      searchId,
      result.jobs.map((job) => ({
        id: crypto.randomUUID(),
        title: job.title,
        company: job.company,
        location: job.location,
        url: job.url,
        source: job.source,
        tags: job.tags.join(', ') || null,
        aiNote: job.aiNote,
        postedAt: job.postedAt,
      }))
    );
    store!.update('jobSearches', searchId, { lastFetchedAt: now, updatedAt: now });
    engine.markChanged();

    return { ok: true, jobs: store!.list('jobListings', { searchId }) };
  });

  ipcMain.handle('food:generateInfo', async (_e, input: { name: string; quantity: string }) => {
    const aiConfig = resolveAiConfig();
    if (!aiConfig) return { ok: false, error: 'No AI provider configured — set one up in Settings.' };
    const { provider, apiKey, model, fallback } = aiConfig;
    const info = await generateFoodInfo(provider, apiKey, input.name, input.quantity, fallback, model);
    syncAiStatusFromLastCall(provider);
    if (!info) return { ok: false, error: describeLastAiError() ?? 'The AI did not give a usable answer.' };
    return { ok: true, info, provider };
  });

  ipcMain.handle('ai:getStatus', () => lastAiStatus);
  ipcMain.handle('ai:checkStatus', async () => {
    const provider = activeProvider();
    const choice = aiChoice(provider);
    setAiStatus(provider, choice ? await checkAiHealth(provider, choice.apiKey, choice.model) : { ok: false, rateLimited: false, error: 'No API key yet for this provider.' });
    return lastAiStatus;
  });
  ipcMain.handle('ai:listModels', (_e, provider: AiProviderId) => {
    const choice = aiChoice(provider);
    return choice ? listModels(provider, choice.apiKey) : { models: [], error: 'Add the API key first.' };
  });
  ipcMain.handle('ai:target', () => {
    const ai = resolveAiConfig();
    if (!ai) return null;
    const local = (c: AiChoice | null) => !c || (c.provider === 'ollama' && isThisComputer(c.apiKey));
    return { provider: ai.provider, fallback: ai.fallback?.provider ?? null, local: local(ai) && local(ai.fallback) };
  });
  ipcMain.handle('ai:ask', async (_e, prompt: string) => {
    const ai = resolveAiConfig();
    if (!ai) return { ok: false, error: 'No AI provider configured. Set one up in Settings.' };
    const text = await callAIWithFallback(ai.provider, ai.apiKey, ai.fallback?.provider ?? null, ai.fallback?.apiKey ?? '', prompt, ai.model, ai.fallback?.model);
    syncAiStatusFromLastCall(ai.provider);
    return text ? { ok: true, text } : { ok: false, error: describeLastAiError() ?? 'The AI did not give a usable answer.' };
  });

  ipcMain.handle('drive:status', () => driveSync.status());
  ipcMain.handle('drive:connect', async () => {
    const result = await driveSync.connect();
    if (result.ok) void engine.refresh();
    return result;
  });
  ipcMain.handle('drive:disconnect', () => {
    driveSync.disconnect();
    void engine.refresh();
  });
  ipcMain.handle('drive:push', () => engine.push());
  ipcMain.handle('drive:pull', () => engine.resolve('keep-drive'));
  ipcMain.handle('drive:syncNow', () => engine.syncNow());
  ipcMain.handle('drive:resolve', (_e, choice: SyncResolution) => engine.resolve(choice));
  ipcMain.handle('drive:syncState', () => engine.getState());
  ipcMain.handle('drive:uploadBookFile', (_e, base64: string, filename: string) => driveSync.uploadBookFile(base64, filename));
  ipcMain.handle('drive:downloadBookFile', (_e, driveFileId: string, bookId: string) => driveSync.downloadBookFile(driveFileId, bookId));
  ipcMain.handle('db:export', async (_e, password?: string) => {
    const options = {
      defaultPath: `life-manager-backup-${toLocalDateKey(new Date())}.${password ? LOCKED_BACKUP_EXTENSION : 'sqlite'}`,
      filters: [password ? { name: 'Locked backup', extensions: [LOCKED_BACKUP_EXTENSION] } : { name: 'SQLite database', extensions: ['sqlite'] }],
    };
    const result = await askSave(options);
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    try {
      const bytes = await store!.exportComplete();
      fs.writeFileSync(result.filePath, password ? await lockBackup(bytes, password) : bytes);
      return { ok: true, path: result.filePath };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  /** A picked file waiting for its password. */
  let lockedImport: Uint8Array | null = null;
  ipcMain.handle('db:import', async () => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: 'Life Manager data', extensions: ['sqlite', 'db', LOCKED_BACKUP_EXTENSION] }],
    };
    const result = await askOpen(options);
    if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true };

    const picked = result.filePaths[0];
    try {
      const bytes = fs.readFileSync(picked);
      if (isLockedBackup(bytes)) {
        lockedImport = bytes;
        return { ok: false, needsPassword: true };
      }
      if (!looksLikeSqlite(bytes)) return { ok: false, error: "That file isn't a Life Manager backup." };
      replaceDatabase(picked, 'before-import');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('db:unlockImport', async (_e, password: string) => {
    if (!lockedImport) return { ok: false, error: 'Choose the file again.' };
    try {
      const bytes = await unlockBackup(lockedImport, password);
      if (!bytes) return { ok: false, needsPassword: true, error: 'Wrong password, or the file is damaged.' };
      if (!looksLikeSqlite(bytes)) return { ok: false, error: "That file isn't a Life Manager backup." };
      replaceDatabase(bytes, 'before-import');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  /** Puts another file in place of the live database (keeping a backup) and restarts. The next sync
   * will ask which version to keep instead of merging Drive's newer rows back in. */
  function replaceDatabase(source: string | Uint8Array, backupKind: 'before-import' | 'before-restore') {
    const incoming = `${dbPath}.incoming`;
    if (typeof source !== 'string') fs.writeFileSync(incoming, source);
    else fs.copyFileSync(source, incoming); // first: making a backup can prune the one being restored
    store!.flush();
    backups.create(backupKind);
    replaceFile(incoming, dbPath);
    writeDriveSyncState({ dirty: true, needsDecision: true });
    restartWithoutSaving();
  }

  // --- Updates ---
  const updates = createUpdates({
    installByItself: () => device.get().autoUpdate,
    onChange: (status) => sendToWindow('updates:changed', status),
    beforeInstall: async () => {
      reallyQuitting = true;
      if (engine.hasUnsavedChanges()) await Promise.race([engine.flush(), new Promise((resolve) => setTimeout(resolve, 8000))]);
      store!.flush();
    },
  });
  updates.start();
  ipcMain.handle('updates:status', () => updates.status());
  ipcMain.handle('updates:check', () => updates.check());
  ipcMain.handle('updates:install', () => updates.install());

  // --- Storage ---
  const booksDir = path.join(app.getPath('userData'), 'Books');
  const bookFiles = () =>
    fs.existsSync(booksDir) ? fs.readdirSync(booksDir).map((name) => ({ name, size: fs.statSync(path.join(booksDir, name)).size })) : [];
  const unusedPdfs = () => {
    const all = <T,>(table: string) => [...store!.list<T>(table), ...store!.listDeleted<T>(table)];
    return unusedBookFiles(bookFiles(), all<Book>('books'), all<BookLocalFile>('bookLocalFiles'));
  };
  const unusedMapFiles = () => unusedMapFolders(app.getPath('userData'), [...store!.list<MindMap>('mindMaps'), ...store!.listDeleted<MindMap>('mindMaps')]);
  const sum = (files: { size: number }[]) => files.reduce((total, f) => total + f.size, 0);
  ipcMain.handle('storage:usage', async (): Promise<StorageUse> => {
    const inUse = await store!.picturesInUse();
    const [images, books, copies] = [pictures.list(), bookFiles(), backups.list()];
    return {
      parts: [
        { id: 'database', bytes: fs.statSync(dbPath).size },
        { id: 'pictures', bytes: sum(images), count: images.length },
        { id: 'books', bytes: sum(books), count: books.length },
        { id: 'backups', bytes: sum(copies), count: copies.length },
      ],
      unusedBytes: sum(images.filter((p) => !inUse.has(p.name))) + sum(unusedPdfs()) + sum(unusedMapFiles()),
    };
  });
  ipcMain.handle('storage:cleanUp', async () => {
    await tidyPictures(pictures, await store!.picturesInUse(), new Date(), 0);
    for (const { name } of unusedPdfs()) fs.rmSync(path.join(booksDir, name), { force: true });
    for (const folder of unusedMapFiles()) fs.rmSync(folder.path, { recursive: true, force: true });
    store!.shrink();
    engine.markChanged();
  });

  ipcMain.handle('backup:list', () => backups.list());
  ipcMain.handle('backup:create', () => {
    store!.flush();
    return backups.create('manual');
  });
  ipcMain.handle('backup:restore', (_e, id: string) => {
    const source = backups.pathOf(id);
    if (!source) return { ok: false, error: 'That backup no longer exists.' };
    try {
      replaceDatabase(source, 'before-restore');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  // Started with Windows: wait in the tray, if it's there to come back from.
  mainWindow = await createWindow(process.argv.includes('--hidden') && device.get().closeToTray);
  hideInsteadOfClosing(mainWindow);

  engine.start();
  // Coming back to the window is when another device's changes matter most.
  let lastFocusSync = Date.now();
  app.on('browser-window-focus', () => {
    if (Date.now() - lastFocusSync < 60_000) return;
    lastFocusSync = Date.now();
    void engine.poke();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow().then((win) => (mainWindow = win));
  });
});

app.on('window-all-closed', () => {
  store?.close();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  store?.close();
});
