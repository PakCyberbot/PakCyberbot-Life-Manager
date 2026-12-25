// The renderer-side seam: a thin, generic CRUD shape that the Electron preload
// script exposes on `window.api`. Stores below only ever talk to this shape,
// never to Electron/IPC directly — that's what keeps this package platform-agnostic
// and reusable once a mobile/web shell exists (they'd just implement the same shape
// differently, e.g. calling into @capacitor-community/sqlite instead of IPC).

import type { AiProviderId, BackupInfo, ToggleableSectionId, StorageUse, UpdateStatus } from '@life-manager/shared';
import type { AiModel } from './ai/apiProviders';
import type { SyncOutcome, SyncResolution, SyncState } from './sync/syncEngine';

export interface DbApi {
  list<T>(table: string, where?: Record<string, unknown>): Promise<T[]>;
  get<T>(table: string, id: string): Promise<T | null>;
  create<T>(table: string, row: T): Promise<T>;
  update(table: string, id: string, patch: Record<string, unknown>): Promise<void>;
  /** Soft delete: sets deletedAt, row stays in the DB (recoverable in principle, used everywhere by default). */
  remove(table: string, id: string): Promise<void>;
  /** Genuinely deletes the row — used where nothing should linger after an explicit delete (e.g. Library books/videos,
   * which can carry a sizable data: URI cover/thumbnail). */
  hardRemove(table: string, id: string): Promise<void>;
  /** Rows in Trash (soft-deleted within the last 30 days), most recently deleted first. */
  listDeleted<T>(table: string): Promise<T[]>;
  /** Takes a row back out of Trash. */
  restore(table: string, id: string): Promise<void>;
}

/** Simple key-value app settings (reader path, etc.) — see structure.md. */
export interface SettingsApi {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface DetectedReader {
  type: 'adobe' | 'foxit';
  path: string;
}

export interface OpenBookResult {
  ok: boolean;
  error?: string;
}

export interface BookmarkUpdate {
  id: string;
  page: number;
}

/** Choices for this computer alone; they don't sync. */
export interface DeviceSettings {
  closeToTray: boolean;
  startWithWindows: boolean;
  autoUpdate: boolean;
}

/** Something outside the window asked for a place in the app: a clicked notification or the tray menu. */
export interface OpenRequest {
  section?: ToggleableSectionId;
  refId?: string;
  quickAdd?: boolean;
}

/** `path` is relative to the folder, with `/`; for a single file it's its name. */
export type FilesRead = { ok: true; isFolder: boolean; files: { path: string; base64: string }[] } | { ok: false; reason: 'missing' | 'too-big' };

/** Main-process only capabilities: filesystem, native dialogs, launching external apps. */
export interface SystemApi {
  hostname(): Promise<string>;
  /** Something the user should know about how startup went (e.g. a damaged database was replaced by
   * a backup), or null. */
  startupNotice(): Promise<string | null>;
  /** Reads a file as base64, or null if it doesn't exist on this machine. */
  readFileAsBase64(path: string): Promise<string | null>;
  /** Files and folders added on another computer that are on this one too (Google Drive, OneDrive…):
   * their path → where they are here. Ones that aren't here are left out. */
  findLocalPaths(paths: string[]): Promise<Record<string, string>>;
  /** A file, or everything inside a folder, unless it's more than `maxBytes` together. */
  readFiles(path: string, maxBytes: number): Promise<FilesRead>;
  /** Saves a file that came with an imported mind map in the app's own folder: `books`, or
   * `maps/<id>`. Answers its path, or null if it can't be saved or isn't safe to. */
  keepFile(file: { folder: string; path: string[]; base64: string }): Promise<string | null>;
  /** null where there's no such thing (the phone). */
  getDeviceSettings(): Promise<DeviceSettings | null>;
  setDeviceSettings(patch: Partial<DeviceSettings>): Promise<DeviceSettings>;
  onOpenRequest(callback: (request: OpenRequest) => void): () => void;
  /** Best-effort scan of common install locations for Adobe/Foxit. */
  detectPdfReader(): Promise<DetectedReader | null>;
  /**
   * Opens the PDF in an in-app viewer window (Chromium's built-in PDF
   * renderer). Tracks the page the user scrolls to and, on close, writes it
   * back as the book's bookmark automatically — an `onBookmarkUpdate` event
   * follows so the UI reflects it without a manual refetch.
   */
  openBookInApp(input: { id: string; filePath: string; page: number }): Promise<OpenBookResult>;
  /**
   * Opens the PDF in the configured external reader (or the OS default).
   * Jumps to `page` where the reader supports it, but bookmark tracking is
   * NOT automatic here — there's no way to observe another process's state.
   */
  openBookExternally(input: { filePath: string; page: number; readerPath?: string | null }): Promise<OpenBookResult>;
  /** Opens a URL in the system's default browser. */
  openExternal(url: string): Promise<void>;
  /**
   * Opens a real, scrollable, live page in a dedicated app-controlled window —
   * a genuine top-level navigation, not an embedded iframe (this app's CSP
   * has no frame-src, and most real sites set X-Frame-Options anyway, so
   * neither embedding approach works). Used by News & Updates' "Blogs &
   * Websites" live preview.
   */
  openWebsite(url: string, title?: string | null): Promise<{ ok: boolean; error?: string }>;
  /** Fires whenever an in-app PDF viewer window closes and updates a bookmark. Returns an unsubscribe function. */
  onBookmarkUpdate(callback: (update: BookmarkUpdate) => void): () => void;
  /** Opens a folder in the OS file browser, or a file with its default app. Only ever call this after confirming the path's hostname matches the current one. */
  openLocalPath(path: string): Promise<{ ok: boolean; error?: string }>;
  /** This window printed as a one-page PDF of that size in CSS pixels (base64), or null where it can't be. */
  printPage(size: { width: number; height: number }): Promise<string | null>;
  /** Hands the user a file the app made: a Save dialog on desktop, the Share sheet on the phone. */
  saveFile(file: { name: string; base64: string }): Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
}

export interface PickedFileOrFolder {
  path: string;
  isFolder: boolean;
}

export interface DialogApi {
  pickPdf(): Promise<string | null>;
  pickExecutable(): Promise<string | null>;
  /** `kind` picks a single-purpose native dialog — required because Windows/Linux can't combine
   * openFile+openDirectory into one picker (it silently collapses to directory-only if you try). */
  pickFileOrFolder(kind: 'file' | 'folder'): Promise<PickedFileOrFolder | null>;
}

export interface YouTubeMeta {
  title: string | null;
  /** data: URI, already fetched and inlined so nothing needs a live network call to render. */
  thumbnail: string | null;
}

/** Network calls that must happen in the main process (renderer CSP has no external connect-src). */
export interface MediaApi {
  /** A web page's own HTML, for pulling out the article. */
  fetchPageHtml(url: string): Promise<string | null>;
  fetchYouTubeThumbnail(url: string): Promise<YouTubeMeta | null>;
  /** Fetches any image URL and inlines it as a data: URI — always a URL the user pasted themselves, never AI-supplied. */
  fetchImageAsDataUri(url: string): Promise<string | null>;
  /** Looks up a real poster/cover image from Wikipedia's own free API by title (+ type hint) — a real search, never an AI-guessed URL. */
  fetchWikipediaThumbnail(title: string, type: string): Promise<string | null>;
  /** Fetches a page's own og:title/og:image/favicon directly from its HTML — used by Library's Web Links tab
   * and News & Updates' Blogs & Websites, never an AI-guessed preview. */
  fetchWebPreview(url: string): Promise<{ title: string | null; image: string | null; favicon: string | null } | null>;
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

/** Google Drive push/pull — see structure.md §9. Requires a Google Client ID/Secret in Settings. */
export interface DriveApi {
  status(): Promise<DriveStatus>;
  connect(): Promise<DriveConnectResult>;
  disconnect(): Promise<void>;
  /** Uploads this device's copy. Returns `conflict` instead of overwriting anything newer in Drive. */
  push(): Promise<SyncOutcome>;
  /** Replaces this device's data with Drive's copy, after saving a backup. The app then restarts. */
  pull(): Promise<SyncOutcome>;
  /** Merges Drive's changes in, then uploads this device's. */
  syncNow(): Promise<SyncOutcome>;
  resolveConflict(choice: SyncResolution): Promise<SyncOutcome>;
  getSyncState(): Promise<SyncState>;
  onSyncState(callback: (state: SyncState) => void): () => void;
  /** Rows from another device were merged into the live database: reload whatever is on screen. */
  onDataChanged(callback: () => void): () => void;
  /** Desktop only: per-book "Sync to mobile" — uploads a PDF's already-base64-encoded bytes into
   * a Books/ subfolder inside the main Drive folder, returning the Drive file id to store on the
   * book row. Undefined on mobile (nothing there ever uploads a book, only downloads one). */
  uploadBookFile?(base64: string, filename: string): Promise<DriveSyncResult & { fileId?: string }>;
  /** Downloads a synced book's PDF bytes (by its Drive file id) into this device's own local
   * storage, returning the path to record as this device's bookLocalFiles entry (see
   * resolveBookLocalPath in packages/shared). Implemented on both platforms — a book can need
   * downloading on *either* one: mobile downloading a book first added on desktop, or vice versa,
   * or any device that's lost its own local copy (reinstall, moved profile) but still has the
   * Drive file id. */
  downloadBookFile(driveFileId: string, bookId: string): Promise<DriveSyncResult & { filePath?: string }>;
}

export interface BackupResult {
  ok: boolean;
  path?: string;
  error?: string;
  cancelled?: boolean;
  /** The picked file is locked: call unlockImport with its password. */
  needsPassword?: boolean;
}

/** Manual local export/import — a Google-account-free alternative/complement to Drive sync. */
export interface BackupApi {
  /** Opens a native save dialog; copies the live (freshly flushed) database there, locked if a
   * password is given. API keys and sign-ins are never in it. */
  exportDatabase(password?: string): Promise<BackupResult>;
  /** Opens a native open dialog; validates the file looks like SQLite, then overwrites the local DB. On success, the app relaunches itself. */
  importDatabase(): Promise<BackupResult>;
  unlockImport(password: string): Promise<BackupResult>;
  /** Automatic and manual safety copies kept on this device, newest first. */
  list(): Promise<BackupInfo[]>;
  create(): Promise<BackupInfo | null>;
  /** Replaces everything with a backup (saving a copy of the current data first), then restarts. */
  restore(id: string): Promise<BackupResult>;
}

export interface UpdatesApi {
  status(): Promise<UpdateStatus>;
  check(): Promise<UpdateStatus>;
  /** Restarts into a downloaded update (desktop only). */
  install(): Promise<void>;
  onChange(callback: (status: UpdateStatus) => void): () => void;
}

export interface StorageApi {
  usage(): Promise<StorageUse>;
  /** Deletes pictures and app-kept PDFs that nothing refers to (Trash counts), and shrinks the database file. */
  cleanUp(): Promise<void>;
}

export interface NewsFetchResult {
  ok: boolean;
  items?: unknown[];
  /** The category row after the fetch — for 'blog' categories this carries the freshly-fetched
   * previewImage/previewFavicon/name, which the store merges into local state. */
  category?: unknown;
  error?: string;
}

/** News & Updates digest fetch — RSS-sourced links + AI ranking, see structure.md. */
export interface NewsApi {
  fetch(categoryId: string): Promise<NewsFetchResult>;
}

export interface EntertainmentVerdictPayload {
  verdict: 'Worth It' | 'Mixed' | 'Skip';
  reasoning: string;
  skillsImproved: string;
  benefits: string;
  timeCostEstimate: string;
  addictiveness: 'low' | 'medium' | 'high';
  mentalEffects: string;
}

export interface EntertainmentVerdictResponse {
  ok: boolean;
  verdict?: EntertainmentVerdictPayload;
  provider?: string;
  error?: string;
}

/** Entertainment "worth it" verdicts, grounded in framework.md §6 — see structure.md. */
export interface EntertainmentApi {
  generateVerdict(title: string, type: string): Promise<EntertainmentVerdictResponse>;
}

export interface EarningWaySuggestionPayload {
  title: string;
  category: string;
  rationale: string;
}

export interface EarningWaySuggestResponse {
  ok: boolean;
  suggestions?: EarningWaySuggestionPayload[];
  error?: string;
}

export interface EarningWayGuidePayload {
  overview: string;
  gettingStartedSteps: string;
  skillsNeeded: string;
  toolsPlatforms: string;
  timelineExpectation: string;
  incomePotential: string;
  commonPitfalls: string;
  resources: string;
}

export interface EarningWayGuideResponse {
  ok: boolean;
  guide?: EarningWayGuidePayload;
  provider?: string;
  error?: string;
}

/** Earning Ways: AI-suggested income ideas + an on-demand A-Z guide per idea — see structure.md. */
export interface EarningWaysApi {
  suggest(): Promise<EarningWaySuggestResponse>;
  generateGuide(title: string, category: string): Promise<EarningWayGuideResponse>;
}

export interface JobsFetchResult {
  ok: boolean;
  jobs?: unknown[];
  error?: string;
}

/** Jobs: real listings from free job APIs/feeds, ranked by the configured AI provider — see structure.md. */
export interface JobsApi {
  fetch(searchId: string): Promise<JobsFetchResult>;
}

export interface FoodInfoPayload {
  benefits: string;
  caloriesEstimate: string;
  considerations: string;
}

export interface FoodInfoResponse {
  ok: boolean;
  info?: FoodInfoPayload;
  provider?: string;
  error?: string;
}

/** Health → Food & Nutrition: AI-generated benefits/calories/considerations on add — see structure.md. */
export interface FoodApi {
  generateInfo(name: string, quantity: string): Promise<FoodInfoResponse>;
}

export interface AiStatus {
  /** Any configured provider, API-key or CLI — a status check runs against whichever one is
   * actually active, and that's just as often a CLI provider (claude-cli/codex-cli/opencode-cli)
   * as an API-key one. Real bug found in review: this was typed as only the three API providers,
   * even though main.ts's setAiStatus() legitimately passes a CLI provider id here too — harmless
   * at runtime (every consumer just looks the id up by string, e.g. Settings' AiProvidersCard),
   * but a real type-safety gap that could silently mislead a future switch/pattern-match over
   * this field. */
  provider: AiProviderId;
  ok: boolean;
  /** True specifically for a quota/rate-limit-shaped failure, vs. a bad key or network issue. */
  rateLimited: boolean;
  error?: string;
  checkedAt: string;
}

/** Tracks whether the active AI provider is currently usable — no provider exposes a real "remaining credits"
 * number, so this is the honest equivalent: last known success/failure, updated by an explicit check or ambiently
 * after any real AI feature call. See structure.md. */
export interface AiApi {
  /** Cached last-known status, no new network call — cheap to call on mount. */
  getStatus(): Promise<AiStatus | null>;
  /** Makes a fresh (cheap, metadata-only) request to the active provider and updates the cached status. */
  checkStatus(): Promise<AiStatus | null>;
  /** Fires whenever the cached status changes (explicit check, or ambiently after any AI feature call). Returns an unsubscribe function. */
  onStatusChanged(callback: (status: AiStatus | null) => void): () => void;
  /** What can be picked for a provider right now, asked of the provider itself. */
  listModels(provider: AiProviderId): Promise<{ models: AiModel[]; error?: string }>;
  /** Who a question would go to, or null if no AI is set up. */
  target(): Promise<AiTarget | null>;
  ask(prompt: string): Promise<{ ok: true; text: string } | { ok: false; error: string }>;
}

export interface AiTarget {
  provider: AiProviderId;
  /** Asked instead when the first one fails. */
  fallback: AiProviderId | null;
  /** Nothing leaves this computer. */
  local: boolean;
}

export interface VaultStatus {
  name: string;
  path: string;
  editable: boolean;
  /** The folder isn't there right now, e.g. a drive that isn't connected. */
  missing: boolean;
}

export type VaultChange = { ok: true; file: string; modified: number } | { ok: false; reason: 'read-only' | 'changed' | 'failed' };

/** An Obsidian vault on this computer. Paths are relative to it, with `/`. */
export interface VaultApi {
  /** null until a vault is chosen. */
  status(): Promise<VaultStatus | null>;
  /** Vaults Obsidian knows on this computer. */
  known(): Promise<{ name: string; path: string }[]>;
  /** Uses one of the known vaults, or asks for a folder. Always starts read-only. */
  choose(path?: string): Promise<VaultStatus | null>;
  /** Stops showing the vault; its files stay as they are. */
  forget(): Promise<void>;
  setEditable(editable: boolean): Promise<VaultStatus | null>;
  list(): Promise<{ files: string[]; folders: string[] }>;
  read(file: string): Promise<{ text: string; modified: number } | null>;
  /** A picture as base64. */
  readAsset(file: string): Promise<string | null>;
  /** Answers `changed` and writes nothing if the file is no longer as it was read (`modified`). */
  write(file: string, text: string, modified: number): Promise<VaultChange>;
  create(folder: string, name: string, kind: 'note' | 'folder', text?: string): Promise<VaultChange>;
  /** To the Recycle Bin. */
  remove(file: string): Promise<VaultChange>;
  /** In Obsidian, or for anything that isn't a note in its usual app. */
  open(file: string): Promise<{ ok: boolean; error?: string }>;
}

export interface LifeManagerApi {
  db: DbApi;
  settings: SettingsApi;
  system: SystemApi;
  dialog: DialogApi;
  media: MediaApi;
  drive: DriveApi;
  backup: BackupApi;
  storage: StorageApi;
  updates: UpdatesApi;
  news: NewsApi;
  entertainment: EntertainmentApi;
  earningWays: EarningWaysApi;
  jobs: JobsApi;
  food: FoodApi;
  ai: AiApi;
  /** Desktop only. */
  vault?: VaultApi;
}

declare global {
  interface Window {
    api: LifeManagerApi;
  }
}

export function getApi(): LifeManagerApi {
  if (typeof window === 'undefined' || !window.api) {
    throw new Error(
      'LifeManagerApi is not available on window — is this running inside the Electron renderer with preload wired up?'
    );
  }
  return window.api;
}
