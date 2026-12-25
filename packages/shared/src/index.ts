// Shared types + tiny utils used by every package/app in the monorepo.
// Kept dependency-free on purpose so it can be imported from main process,
// renderer, and (later) mobile/web without pulling in platform-specific code.

import type { EventRepeat } from './calendar';

export type ID = string;

/** Every row in the database carries these three fields (see structure.md §8). */
export interface BaseRow {
  id: ID;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

export type GoalType = 'short-term' | 'long-term' | 'okr';
export type GoalStatus = 'active' | 'completed' | 'paused' | 'abandoned';

export interface Goal extends BaseRow {
  title: string;
  description?: string | null;
  category?: string | null;
  type: GoalType;
  targetDate?: string | null;
  status: GoalStatus;
  progressPct: number;
  /** data: URI — auto-fetched from Wikipedia by title on creation, or manually uploaded; null if
   * removed/unavailable. See structure.md's Goals section. */
  imageUrl?: string | null;
  areaId?: ID | null;
  completedAt?: string | null;
}

export interface Milestone extends BaseRow {
  goalId: ID;
  title: string;
  dueDate?: string | null;
  /** Order within the goal; null on ones from before they could be reordered. */
  position?: number | null;
  completed: number; // 0 | 1 (SQLite has no boolean type)
}

// ---------------------------------------------------------------------------
// Tasks — live inside a Goal, not a standalone module (see structure.md).
// ---------------------------------------------------------------------------

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in-progress' | 'done';
/** What a task's optional single link points at: a local path, or a Library item. */
export type TaskLinkType = 'file' | 'folder' | 'book' | 'video' | 'url';

export interface Task extends BaseRow {
  title: string;
  notes?: string | null;
  dueDate?: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  /** When it was last marked done; null while open, or if finished before this was recorded. */
  completedAt?: string | null;
  /** Optional — a task with no goal is a "quick task" (see GoalsScreen's Quick Tasks section),
   * assignable into a goal (and optionally one of its milestones) at any point later. */
  linkedGoalId?: ID | null;
  /** Nests this task under one specific milestone of linkedGoalId (rather than the goal directly).
   * Only meaningful when linkedGoalId is also set. Milestone-linked tasks contribute to that goal's
   * auto-computed progress alongside its milestones — see useMilestonesStore's syncGoalProgress. */
  linkedMilestoneId?: ID | null;
  linkType?: TaskLinkType | null;
  /** For linkType 'file'/'folder': the local path. */
  linkPath?: string | null;
  /** For linkType 'file'/'folder': the machine it was added from — same hostname-gating as File Manager. */
  linkHostname?: string | null;
  /** For linkType 'book'/'video': the linked Book/Video's id — jump to it in Library. */
  linkTargetId?: ID | null;
  /** 1 once pinned to the Goals screen's "Assigned Tasks" watchlist — a curated shortlist of
   * goal/milestone tasks (never quick tasks, which have no goal to begin with), separate from
   * simply having a linkedGoalId. Only meaningful alongside a non-null linkedGoalId. See
   * TaskSlotLink below for how a watchlisted task can also show up on a Time Table slot. */
  assignedWatchlist: number;
}

/** Links one Task (expected to be on the Assigned Tasks watchlist, though not enforced) to one
 * TimeSlot, so the task shows up on that slot in Time Table — many-to-many: a task can link to
 * several slots (e.g. Monday AND Tuesday, even across different named routines). */
export interface TaskSlotLink extends BaseRow {
  taskId: ID;
  slotId: ID;
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export interface CalendarEvent extends BaseRow {
  title: string;
  description?: string | null;
  startAt: string; // ISO date or date-time
  endAt?: string | null;
  allDay: number; // 0 | 1
  color: string;
  linkedGoalId?: ID | null;
  linkedTaskId?: ID | null;
  repeat?: EventRepeat;
  /** Last local day (YYYY-MM-DD) it may repeat on; null repeats forever. */
  repeatUntil?: string | null;
  /** Comma-separated local days on which a repeating event doesn't happen. */
  skipDates?: string | null;
  /** Comma-separated minutes before the start; null means the default, '' means none. */
  reminders?: string | null;
}

/** "Today"/"Tomorrow"/"Yesterday" read far more naturally in a dated list than a bare date,
 * falling back to the weekday name within the next week and a plain formatted date beyond that.
 * Both dates are first reduced to local day-keys (never raw instants) before diffing, so this
 * can't be thrown off by time-of-day — only the calendar day itself matters here. Shared by both
 * apps' Calendar screens for the Upcoming/Archived event lists. */
export function relativeDayLabel(iso: string, now: Date): string {
  const eventKey = toLocalDateKey(parseLocalDate(iso));
  const todayKey = toLocalDateKey(now);
  const diffDays = Math.round((new Date(eventKey).getTime() - new Date(todayKey).getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return parseLocalDate(iso).toLocaleDateString(undefined, { weekday: 'long' });
  return formatDate(iso);
}

/** A person's birthday — deliberately *not* a CalendarEvent: a dated event is one occurrence,
 * while a birthday recurs on the same month/day every year with no end, so there's no single
 * startAt to store. `year` here is the birth year (optional, only for showing an age) — never the
 * year it next falls on, since it falls on every year. */
export interface Birthday extends BaseRow {
  name: string;
  month: number; // 1-12
  day: number; // 1-31
  year?: number | null;
  notes?: string | null;
}

/** This birthday's next real calendar date from `from` — today if it falls today, otherwise the
 * next upcoming one, rolling into next year once this year's has already passed. Comparison is by
 * local calendar day only (never time-of-day), same discipline as toLocalDateKey/isPastEvent. */
export function nextBirthdayOccurrence(b: Pick<Birthday, 'month' | 'day'>, from: Date): Date {
  const todayStart = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let next = new Date(from.getFullYear(), b.month - 1, b.day);
  if (next < todayStart) next = new Date(from.getFullYear() + 1, b.month - 1, b.day);
  return next;
}

/** The age this birthday turns on `occurrence` — null if no birth year was given. */
export function ageAtOccurrence(b: Pick<Birthday, 'year'>, occurrence: Date): number | null {
  return b.year ? occurrence.getFullYear() - b.year : null;
}

// ---------------------------------------------------------------------------
// Money — a personal savings total + a wishlist, not full bookkeeping.
// (Account/Transaction/Budget below are the original accounts/transactions/
// budgets model — kept as dormant types/tables, no longer surfaced in the
// UI. See structure.md's Money section for why.)
// ---------------------------------------------------------------------------

export type AccountType = 'cash' | 'bank' | 'credit' | 'investment';

export interface Account extends BaseRow {
  name: string;
  type: AccountType;
  currency: string;
  startingBalance: number;
}

export type TransactionType = 'income' | 'expense' | 'transfer';

export interface Transaction extends BaseRow {
  accountId: ID;
  amount: number; // always positive; `type` determines sign
  type: TransactionType;
  category?: string | null;
  date: string; // ISO date
  note?: string | null;
}

export interface Budget extends BaseRow {
  category: string;
  monthlyLimit: number;
}

export type SavingsEntryType = 'add' | 'expense';

export interface SavingsEntry extends BaseRow {
  amount: number; // always positive; `type` determines sign
  type: SavingsEntryType;
  note?: string | null;
  date: string; // ISO date
}

export type WishlistCategory = 'purchase' | 'trip' | 'subscription' | 'investment' | 'other';
export type WishlistStatus = 'planned' | 'done' | 'cancelled';
/** A separate axis from WishlistCategory ("what kind of thing is this") — lets the Wishlist UI
 * split into "Needs" and "Wants" sections. Defaults to 'want' at the DB column level too, so every
 * item added before this shipped backfills as a want rather than silently becoming a need. */
export type WishlistPriority = 'need' | 'want';

export interface WishlistItem extends BaseRow {
  title: string;
  category: WishlistCategory;
  priority: WishlistPriority;
  estimatedCost?: number | null;
  notes?: string | null;
  status: WishlistStatus;
  /** The SavingsEntry created when this item was marked 'done', so undoing removes exactly that
   * transaction. Null until purchased, cleared again when un-done. */
  purchaseEntryId?: ID | null;
}

// ---------------------------------------------------------------------------
// Library (Books & Videos)
// ---------------------------------------------------------------------------

export type BookStatus = 'to-read' | 'reading' | 'finished';

export interface Book extends BaseRow {
  title: string;
  filePath?: string | null;
  /** Machine the filePath was added from — see structure.md's Library section. */
  hostname?: string | null;
  /** data: URI of the rendered first page, or null if not yet rendered. */
  coverImage?: string | null;
  bookmarkPage: number;
  status: BookStatus;
  notes?: string | null;
  finishedAt?: string | null;
  pageCount?: number | null;
  /** Comma-separated; see splitTags. */
  tags?: string | null;
  /** Set automatically to a goal's title when a Task links this book — see structure.md's Goals/Tasks section. */
  category?: string | null;
  /** 1 once the desktop user has turned on "Sync to mobile" for this book — the PDF's bytes were
   * uploaded to a Books/ subfolder in the same Drive folder the database syncs through. Turning it
   * back off only stops tracking (leaves driveFileId set); it never deletes the Drive copy. */
  syncedToDrive?: number;
  /** The Drive file id of this book's uploaded PDF, once synced — lets mobile download its own
   * local copy via Drive's alt=media endpoint. Null until the first successful sync. */
  driveFileId?: string | null;
}

/** One device's own local copy of a book's PDF, beyond the book's own filePath/hostname (which
 * only ever records where it was *originally* added) — see resolveBookLocalPath below. */
export interface BookLocalFile extends BaseRow {
  bookId: string;
  hostname: string;
  filePath: string;
}

/** Which local file path (if any) a book can actually be opened from on `hostname` — checks this
 * device's own entry in bookLocalFiles first, falling back to the book's legacy filePath/hostname
 * pair (covers books added before per-device tracking existed, or never downloaded elsewhere).
 * Returns null if nothing is local here; the caller should offer a Drive download instead when
 * book.driveFileId is set, rather than just showing "on {other hostname}" forever. */
export function resolveBookLocalPath(
  book: Pick<Book, 'id' | 'filePath' | 'hostname'>,
  hostname: string | null,
  localFiles: BookLocalFile[]
): string | null {
  if (!hostname) return null;
  const perDevice = localFiles.find((f) => f.bookId === book.id && f.hostname === hostname);
  if (perDevice) return perDevice.filePath;
  if (book.filePath && book.hostname === hostname) return book.filePath;
  return null;
}

export interface Quote extends BaseRow {
  text: string;
  author?: string | null;
}

/** Library — saved article/web-page links, distinct from Books/Videos: just a URL worth exploring
 * later, with a preview image/favicon fetched once at add time (same fetch-and-inline convention
 * as everything else's thumbnails — see structure.md's Library section). */
export type WebLinkStatus = 'to-explore' | 'explored';

/** A quick personal read-time estimate the user picks (or is asked to pick on a mobile share) —
 * not measured, just "do I need 5 minutes or a real sitting for this". Column defaults to 'short'
 * at the database level (see schema.ts/ensureColumn), so every web link that existed before this
 * field was added reads as 'short' automatically — never an unset/undefined state to handle. */
export type WebLinkReadLength = 'short' | 'long';

export interface WebLink extends BaseRow {
  title: string;
  url: string;
  /** data: URI of the fetched og:image (or similar), or null if unavailable. */
  previewImage?: string | null;
  /** data: URI of the fetched favicon, or null if unavailable. */
  favicon?: string | null;
  notes?: string | null;
  status: WebLinkStatus;
  readLength: WebLinkReadLength;
  tags?: string | null;
  /** The page's text for reading offline: a JSON SavedArticle. */
  article?: string | null;
  /** How long the saved article takes to read. */
  minutes?: number | null;
}

// ---------------------------------------------------------------------------
// News & Updates
// ---------------------------------------------------------------------------

/** 'blog' is a live-preview site (no RSS/AI digest) — see structure.md's News section. 'rss' is a
 * user-supplied feed URL fetched and AI-ranked the same way the other digest types are, just from
 * a real feed instead of a Google News search — reuses the same `url` column 'blog' already has. */
export type NewsCategoryType = 'custom' | 'global-politics' | 'country' | 'city' | 'blog' | 'rss';
/** The *-cli ones run a tool installed on this computer; `ollama` is a model on this computer. */
export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'claude-cli' | 'codex-cli' | 'opencode-cli';
export const CLI_PROVIDER_IDS: AiProviderId[] = ['claude-cli', 'codex-cli', 'opencode-cli'];
export function isCliProviderId(id: AiProviderId): boolean {
  return CLI_PROVIDER_IDS.includes(id);
}
export const AI_PROVIDER_LABEL: Record<AiProviderId, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic (Claude)',
  ollama: 'Ollama (this computer)',
  'claude-cli': 'Claude Code CLI',
  'codex-cli': 'Codex CLI',
  'opencode-cli': 'opencode CLI',
};

export interface NewsCategory extends BaseRow {
  type: NewsCategoryType;
  name: string;
  /** Only meaningful for 'custom' — how the AI should judge relevance/write summaries. */
  prompt?: string | null;
  /** The country or city name — only meaningful for 'country'/'city'. */
  locationValue?: string | null;
  /** The blog/site's address ('blog'), or the feed's own URL ('rss'). */
  url?: string | null;
  /** data: URI of the fetched og:image, or null if unavailable — only meaningful for 'blog'. */
  previewImage?: string | null;
  /** data: URI of the fetched favicon, or null if unavailable — only meaningful for 'blog'. */
  previewFavicon?: string | null;
  lastFetchedAt?: string | null;
}

export interface NewsItem extends BaseRow {
  categoryId: ID;
  title: string;
  summary?: string | null;
  url: string;
  source?: string | null;
  publishedAt?: string | null;
  /** A short AI-assigned topic label ("AI & ML", "Security", "Engineering", ...) — only populated
   * for items from the blog AI digest (summarizeBlogDigest), which groups its Dashboard section by
   * this field; null for every other item type (RSS/Google-News digest items aren't categorized). */
  category?: string | null;
}

// ---------------------------------------------------------------------------
// Entertainment / Leisure
// ---------------------------------------------------------------------------

export type EntertainmentType = 'movie' | 'show' | 'anime' | 'game' | 'book' | 'other';
export type EntertainmentStatus = 'considering' | 'in-progress' | 'completed' | 'dropped';
export type EntertainmentVerdict = 'Worth It' | 'Mixed' | 'Skip';
export type AddictivenessLevel = 'low' | 'medium' | 'high';

export interface Entertainment extends BaseRow {
  title: string;
  type: EntertainmentType;
  status: EntertainmentStatus;
  /** Everything below is AI-generated shortly after creation — all nullable until it lands. */
  verdict?: EntertainmentVerdict | null;
  reasoning?: string | null;
  skillsImproved?: string | null;
  benefits?: string | null;
  timeCostEstimate?: string | null;
  addictiveness?: AddictivenessLevel | null;
  mentalEffects?: string | null;
  aiGeneratedAt?: string | null;
  aiProvider?: string | null;
  /** The user's own take — always available regardless of what the AI said. */
  notes?: string | null;
  /** data: URI of a user-supplied poster/thumbnail image, fetched and inlined once at add time. */
  thumbnail?: string | null;
}

// ---------------------------------------------------------------------------
// Earning Ways
// ---------------------------------------------------------------------------

export type EarningWayCategory = 'freelance' | 'job' | 'business' | 'investment' | 'passive' | 'other';
export type EarningWayStatus = 'idea' | 'exploring' | 'active' | 'paused' | 'stopped';
export type EarningWaySource = 'user' | 'ai';

export interface EarningWay extends BaseRow {
  title: string;
  category: EarningWayCategory;
  status: EarningWayStatus;
  source: EarningWaySource;
  notes?: string | null;
  /** Generated on first detail-view open, cached until "Regenerate". Multi-item fields are newline-separated. */
  guideOverview?: string | null;
  guideSteps?: string | null;
  guideSkillsNeeded?: string | null;
  guideTools?: string | null;
  guideTimeline?: string | null;
  guideIncomePotential?: string | null;
  guidePitfalls?: string | null;
  guideResources?: string | null;
  guideGeneratedAt?: string | null;
  guideProvider?: string | null;
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export interface JobSearch extends BaseRow {
  label: string;
  /** Comma-separated keywords, e.g. "penetration testing, security engineer". */
  keywords: string;
  /** How the AI should judge fit among matching listings. */
  prompt?: string | null;
  lastFetchedAt?: string | null;
}

export interface JobListing extends BaseRow {
  searchId: ID;
  title: string;
  company?: string | null;
  location?: string | null;
  url: string;
  source: string;
  tags?: string | null;
  aiNote?: string | null;
  postedAt?: string | null;
}

// ---------------------------------------------------------------------------
// File Manager (optional module — see structure.md)
// ---------------------------------------------------------------------------

export interface FileCategory extends BaseRow {
  name: string;
  /** null = top-level category. */
  parentId?: ID | null;
}

export interface FileLink extends BaseRow {
  categoryId: ID;
  label: string;
  path: string;
  isFolder: number; // 0 | 1
  /** Machine the path was added from — opening is only attempted when this matches the current machine. */
  hostname: string;
}

export type VideoStatus = 'to-watch' | 'watching' | 'watched';
export type VideoKind = 'video' | 'playlist';

export interface Video extends BaseRow {
  title: string;
  url: string;
  kind: VideoKind;
  /** data: URI of the fetched thumbnail, or null if unavailable. */
  thumbnail?: string | null;
  tags?: string | null;
  minutes?: number | null;
  status: VideoStatus;
  notes?: string | null;
  /** Set automatically to a goal's title when a Task links this video — see structure.md's Goals/Tasks section. */
  category?: string | null;
}

// ---------------------------------------------------------------------------
// Utils
// ---------------------------------------------------------------------------

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Reads a stored date. A bare "YYYY-MM-DD" means that day where the user is; `new Date()` would read
 * it as midnight UTC, which is 5am in Pakistan and the day before in America. */
export function parseLocalDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const d = parseLocalDate(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function isSameMonth(iso: string, reference: Date): boolean {
  const d = parseLocalDate(iso);
  return d.getFullYear() === reference.getFullYear() && d.getMonth() === reference.getMonth();
}

export function startOfMonth(reference: Date): Date {
  return new Date(reference.getFullYear(), reference.getMonth(), 1);
}

/** "YYYY-MM-DD" from a Date's own *local* calendar day — never use `toISOString().slice(0,10)`
 * for this, which converts to UTC first and silently shifts the date by a day for any non-UTC
 * timezone. Confirmed as the real cause of a family of Calendar bugs: the wrong day highlighted
 * as "today", a newly-added timed event saving under the day *before* the one actually clicked,
 * and an event's displayed time showing its UTC hour instead of its local one — see CLAUDE.md's
 * Calendar section. Use this (or a real Date's own local getters) anywhere "what calendar day is
 * this instant on, for the viewer" is the actual question. */
export function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ---------------------------------------------------------------------------
// Time Table — a recurring weekly routine, distinct from Calendar's
// date-specific events (see structure.md)
// ---------------------------------------------------------------------------

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** A named weekly routine — 'default' (Normal routine) always exists; the user can add more
 * (Holiday, Leave, Resting, ...) and switch between them. See structure.md's Time Table section. */
export interface TimeTable extends BaseRow {
  name: string;
  /** Local days between which this table switches itself on. */
  autoFrom?: string | null;
  autoTo?: string | null;
}

export const DEFAULT_TIME_TABLE_ID = 'default';

export interface DaySchedule extends BaseRow {
  tableId: string;
  /** 0 = Sunday .. 6 = Saturday. */
  dayOfWeek: number;
  wakeTime: string; // 'HH:MM'
  sleepTime: string; // 'HH:MM'
}

export interface TimeSlot extends BaseRow {
  tableId: string;
  dayOfWeek: number;
  startTime: string; // 'HH:MM'
  endTime: string; // 'HH:MM'
  label: string;
  notes?: string | null;
  color: string;
  areaId?: ID | null;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes from `start` to `end`, wrapping past midnight if `end` is numerically earlier (e.g. sleeping at 01:00). */
export function minutesBetween(start: string, end: string): number {
  const startMin = toMinutes(start);
  let endMin = toMinutes(end);
  if (endMin <= startMin) endMin += 24 * 60;
  return endMin - startMin;
}

export function formatMinutes(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// ---------------------------------------------------------------------------
// Health — Exercise Schedule, Doctor Appointments, Food & Nutrition, Body Metrics
// ---------------------------------------------------------------------------

export type ExerciseCategory = 'strength' | 'cardio' | 'flexibility' | 'other';

export interface Exercise extends BaseRow {
  name: string;
  category: ExerciseCategory;
  /** Comma-separated day-of-week numbers, e.g. "1,3,5" — repeats weekly, like Time Table. */
  daysOfWeek: string;
  durationMinutes?: number | null;
  sets?: number | null;
  reps?: number | null;
  notes?: string | null;
  /** Optional reference video (e.g. a YouTube demo) to look up proper form — never required. */
  videoUrl?: string | null;
  /** data: URI of the fetched thumbnail, or null if unavailable/not a video with one. */
  videoThumbnail?: string | null;
}

export interface DoctorAppointment extends BaseRow {
  doctorName: string;
  specialty?: string | null;
  appointmentAt: string; // ISO datetime
  reason?: string | null;
  notes?: string | null;
}

export interface Food extends BaseRow {
  name: string;
  quantity: string;
  price?: number | null;
  /** Everything below is AI-generated shortly after creation, same async pattern as Entertainment. */
  benefits?: string | null;
  caloriesEstimate?: string | null;
  considerations?: string | null;
  aiGeneratedAt?: string | null;
  aiProvider?: string | null;
}

export interface BodyMetric extends BaseRow {
  date: string; // ISO date
  weight: number;
  unit: string; // 'kg' | 'lb', free text so either works
  notes?: string | null;
}

// ---------------------------------------------------------------------------
// Mind Maps — a free-form canvas (text/image nodes, connections between them,
// freehand drawing). The whole canvas lives as one JSON document in a single
// `data` TEXT column rather than a table per element: a map is always loaded,
// edited, and saved as one unit, and that keeps it inside the same generic
// CRUD path every other table uses (no new IPC, no per-element rows to sync).
// ---------------------------------------------------------------------------

export interface MindMap extends BaseRow {
  title: string;
  /** JSON-serialized MindMapData — parse with parseMindMapData(), never JSON.parse directly. */
  data: string;
}

/** Named palette keys (not raw hex) so every element follows the light/dark theme's own accent
 * colors — see MINDMAP_COLORS in packages/ui's mindmap editor for the key → CSS-variable mapping. */
export type MindMapColor = 'default' | 'violet' | 'blue' | 'amber' | 'emerald' | 'rose' | 'teal' | 'ink';
/** Only for `text` nodes — the box style around the text. */
export type MindMapNodeShape = 'rounded' | 'pill' | 'plain';
export type MindMapFontSize = 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
/** Horizontal text alignment inside a `text`/`shape` label. Unset keeps the original heuristic
 * (left for Markdown-rich or plain-style text, center otherwise, per node type — see
 * MindMapEditor's `alignClasses`). */
export type MindMapAlign = 'left' | 'center' | 'right';
/** `shape` nodes only. 'none' leaves just the outline — the shape's interior (and anything behind
 * it, including connector lines) shows through, which is the point of using it as a boundary. */
export type MindMapFill = 'solid' | 'none';
/** `shape` nodes only — where the label sits. 'center' (the default) uses the shape's own usable-
 * interior inset (see SHAPE_LABEL_INSET); anything else pins a small label badge to that edge/
 * corner of the shape's bounding box instead, for things like a diagram's corner tag. */
export type MindMapLabelPosition = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type MindMapNodeType = 'text' | 'image' | 'emoji' | 'shape' | 'drawing' | 'link' | 'ref';
/** What a `ref` node points at elsewhere in the app. `localPath` is a raw file/folder on one
 * computer (desktop only to open, same hostname gating as File Manager). */
export type MindMapRefType = 'goal' | 'milestone' | 'task' | 'book' | 'video' | 'webLink' | 'fileLink' | 'localPath' | 'event';
/** Only for `shape` nodes — the geometric outline drawn (see packages/ui's mindmapShapes.tsx). */
export type MindMapShapeKind =
  | 'rectangle'
  | 'rounded'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'hexagon'
  | 'star'
  | 'parallelogram'
  | 'arrow'
  | 'heart'
  | 'speech';

export interface MindMapNode {
  id: ID;
  /** text: a self-sizing idea box. image: an inlined picture. emoji: a single emoji glyph scaled
   * to the node's height. shape: a geometric outline with an optional label (`text`). drawing: a
   * group of pen strokes that moves/resizes as one object — see `strokes` below. link: a web page
   * card (`url`, title in `text`, preview image in `src`, `favicon`). ref: a live card for
   * something elsewhere in the app (`refType`/`refId`) — `text`/`subtitle` are a snapshot shown
   * only if the live item can't be found (deleted, or not on this device). */
  type: MindMapNodeType;
  refType?: MindMapRefType;
  refId?: ID;
  /** milestone → its goal's id; localPath → the hostname it was picked on. */
  refParentId?: string;
  subtitle?: string;
  /** link → the page URL; localPath ref → the file/folder path. */
  url?: string;
  favicon?: string | null;
  /** Top-left corner, in world (canvas) coordinates. */
  x: number;
  y: number;
  width: number;
  /** For text nodes (and link/ref cards without `fixedHeight`) this is the last *measured* rendered
   * height — they size their own height to their content. For every other type it's the real
   * display height. */
  height: number;
  /** link/ref cards only: true once the user has resized the card's height by hand — it then keeps
   * that height (content clipped to fit) instead of following its content. */
  fixedHeight?: boolean;
  text?: string;
  /** data: URI, downscaled on insert so a dropped photo can't bloat the database. */
  src?: string;
  color: MindMapColor;
  shape?: MindMapNodeShape;
  shapeKind?: MindMapShapeKind;
  fontSize?: MindMapFontSize;
  /** Unset keeps the existing content-based heuristic — see MindMapAlign. */
  align?: MindMapAlign;
  /** `shape` nodes only — see MindMapFill. Unset behaves as 'solid' (the original, only, behavior). */
  fill?: MindMapFill;
  /** `shape` nodes only — see MindMapLabelPosition. Unset behaves as 'center' (the original, only,
   * behavior). */
  labelPosition?: MindMapLabelPosition;
  /** `drawing` nodes only: strokes in the drawing's own native coordinate space (0,0 = the
   * drawing's top-left as first drawn), plus that native size — the node's current width/height
   * scale them, so a drawing resizes as one object. */
  strokes?: MindMapStroke[];
  drawingWidth?: number;
  drawingHeight?: number;
  /** Free-form details shown in the object's details popup — any node type can carry them. */
  notes?: string;
  /** An optional URL attached to the object, openable from its details popup. */
  link?: string;
}

export interface MindMapEdge {
  id: ID;
  from: ID;
  to: ID;
  color: MindMapColor;
  /** Draw an arrowhead at the `from` end. */
  arrowStart?: boolean;
  /** Draw an arrowhead at the `to` end. */
  arrowEnd?: boolean;
}

export interface MindMapStroke {
  id: ID;
  /** Flat [x0, y0, x1, y1, …] world-coordinate list. */
  points: number[];
  color: MindMapColor;
  width: number;
}

export interface MindMapViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface MindMapData {
  version: 1;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  /** Loose pen strokes — only exist while a drawing is still in progress (or in maps made before
   * drawings were grouped). Finishing a pen session groups them into one `drawing` node. */
  strokes: MindMapStroke[];
  viewport: MindMapViewport;
}

export function emptyMindMapData(): MindMapData {
  return { version: 1, nodes: [], edges: [], strokes: [], viewport: { x: 0, y: 0, zoom: 1 } };
}

/** Tolerant parse — a malformed/empty `data` column yields an empty canvas rather than throwing,
 * and missing arrays/viewport (e.g. a future or partially-written document) are filled in. */
export function parseMindMapData(raw: string | null | undefined): MindMapData {
  const empty = emptyMindMapData();
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<MindMapData>;
    const edges = Array.isArray(parsed.edges) ? parsed.edges : [];
    return {
      version: 1,
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      // A map saved before arrowStart/arrowEnd existed stores a single legacy `arrow: boolean`
      // (always meaning "at the `to` end") — carry it forward as arrowEnd so old maps don't
      // silently lose their arrowheads the first time they're reopened.
      edges: edges.map((e) => {
        const legacy = e as MindMapEdge & { arrow?: boolean };
        return legacy.arrowStart === undefined && legacy.arrowEnd === undefined && legacy.arrow
          ? { ...legacy, arrowEnd: true }
          : legacy;
      }),
      strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [],
      viewport:
        parsed.viewport && typeof parsed.viewport.zoom === 'number' && parsed.viewport.zoom > 0 ? parsed.viewport : empty.viewport,
    };
  } catch {
    return empty;
  }
}

// ---------------------------------------------------------------------------
// Toggleable sections
// ---------------------------------------------------------------------------

/** Every module screen that can be individually shown/hidden from Settings.
 * Dashboard and Settings itself are deliberately excluded — always-on, since
 * disabling Settings would leave no way back in to re-enable anything.
 * 'tasks' isn't listed — tasks live inside Goals now, not a standalone screen. */
export const TOGGLEABLE_SECTIONS = [
  'goals',
  'calendar',
  'timeTable',
  'money',
  'library',
  'news',
  'entertainment',
  'earningWays',
  'jobs',
  'fileManager',
  'health',
  'mindMaps',
  'inbox',
  'habits',
  'review',
  'notes',
  'people',
] as const;

export type ToggleableSectionId = (typeof TOGGLEABLE_SECTIONS)[number];

export * from './library';
export * from './mindmap';
export * from './timeline';
export * from './backups';
export * from './calendar';
export * from './health';
export * from './today';
export * from './quickParse';
export * from './charts';
export * from './planner';
export * from './timegrid';
export * from './widgets';
export * from './dated';
export * from './reminders';
export * from './ics';
export * from './lenientJson';
export * from './ask';
export * from './aiHelp';
export * from './storage';
export * from './version';
export * from './localPaths';
export * from './safeFiles';
export * from './vault';
