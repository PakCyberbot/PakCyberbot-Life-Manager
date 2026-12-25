// Rules behind the Library: finding things, reading pace, highlights, saved articles and
// "pick something for me".

import { addDaysKey } from './planner';
import type { BaseRow, Book, Video, WebLink } from './index';

// --- Tags -------------------------------------------------------------------

/** Tags are stored as one comma-separated text. */
export const splitTags = (tags: string | null | undefined): string[] => [
  ...new Set((tags ?? '').split(',').map((t) => t.trim()).filter(Boolean)),
];
export const joinTags = (tags: string[]): string | null => splitTags(tags.join(',')).join(', ') || null;

// --- Search, filter, sort ---------------------------------------------------

export type LibrarySort = 'newest' | 'oldest' | 'title' | 'progress';

export interface LibraryView {
  query: string;
  status: string;
  tag: string;
  sort: LibrarySort;
}
export const EMPTY_LIBRARY_VIEW: LibraryView = { query: '', status: 'all', tag: 'all', sort: 'newest' };

type LibraryRow = Pick<BaseRow, 'createdAt'> & { title: string; status: string; tags?: string | null; notes?: string | null; url?: string } & Partial<Pick<Book, 'bookmarkPage' | 'pageCount'>>;

export function arrangeLibrary<T extends LibraryRow>(items: T[], view: LibraryView): T[] {
  const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
  const kept = items.filter((item) => {
    if (view.status !== 'all' && item.status !== view.status) return false;
    if (view.tag !== 'all' && !splitTags(item.tags).includes(view.tag)) return false;
    const text = `${item.title} ${item.tags ?? ''} ${item.notes ?? ''} ${item.url ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const progress = (i: T) => bookProgress(i) ?? -1;
  return kept.sort((a, b) => {
    if (view.sort === 'title') return a.title.localeCompare(b.title);
    if (view.sort === 'progress') return progress(b) - progress(a);
    return view.sort === 'oldest' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt);
  });
}

// --- Reading progress -------------------------------------------------------

/** One book on one day. The id is `<bookId>:<date>`, so two devices share the row. */
export interface ReadingLog extends BaseRow {
  bookId: string;
  date: string;
  fromPage: number;
  toPage: number;
}

/** 0 to 1, or null when the number of pages isn't known. */
export function bookProgress(book: Partial<Pick<Book, 'bookmarkPage' | 'pageCount'>> & { status?: string }): number | null {
  if (book.status === 'finished') return 1;
  if (!book.pageCount) return null;
  // Every book starts with its bookmark on page 1, which means nothing has been read.
  return (book.bookmarkPage ?? 1) <= 1 ? 0 : Math.min(1, book.bookmarkPage! / book.pageCount);
}

/** The day's row after the bookmark moved. Going back a few pages never takes away what was read. */
export function moveReading(today: ReadingLog | undefined, from: number, to: number): { fromPage: number; toPage: number } {
  if (!today) return { fromPage: from, toPage: Math.max(from, to) };
  return { fromPage: today.fromPage, toPage: Math.max(today.toPage, to) };
}

export interface ReadingStats {
  pagesToday: number;
  /** Average over the days since the first reading, 30 at most. */
  pagesPerDay: number;
  finishedThisYear: number;
}

export function readingStats(logs: ReadingLog[], books: Pick<Book, 'status' | 'finishedAt'>[], today: string): ReadingStats {
  const from = addDaysKey(today, -29);
  const recent = logs.filter((l) => l.date >= from && l.date <= today && l.toPage > l.fromPage);
  const pages = (rows: ReadingLog[]) => rows.reduce((sum, l) => sum + l.toPage - l.fromPage, 0);
  const first = recent.reduce((min, l) => (l.date < min ? l.date : min), today);
  const days = Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000) + 1;
  return {
    pagesToday: pages(recent.filter((l) => l.date === today)),
    pagesPerDay: pages(recent) / days,
    finishedThisYear: books.filter((b) => b.status === 'finished' && b.finishedAt?.startsWith(today.slice(0, 4))).length,
  };
}

/** Days left at the current pace, or null when there's no pace or page count to go on. */
export function daysToFinish(book: Pick<Book, 'bookmarkPage' | 'pageCount' | 'status'>, pagesPerDay: number): number | null {
  if (!book.pageCount || book.status !== 'reading' || pagesPerDay < 0.5) return null;
  return Math.max(1, Math.ceil((book.pageCount - book.bookmarkPage) / pagesPerDay));
}

// --- Highlights -------------------------------------------------------------

/** Fractions of an upright page, so they fit at any zoom, screen and rotation. */
export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export interface Highlight extends BaseRow {
  bookId: string;
  page: number;
  /** The highlighted words; empty for a plain note about the page. */
  text: string;
  note?: string | null;
  color: HighlightColor;
  /** JSON PageRect[]. */
  rects: string;
}

export function parseRects(json: string): PageRect[] {
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/** Where a rectangle on an upright page lands once the page is turned clockwise. */
export function turnRect({ x, y, w, h }: PageRect, degrees: number): PageRect {
  switch (((degrees % 360) + 360) % 360) {
    case 90:
      return { x: 1 - y - h, y: x, w: h, h: w };
    case 180:
      return { x: 1 - x - w, y: 1 - y - h, w, h };
    case 270:
      return { x: y, y: 1 - x - w, w: h, h: w };
    default:
      return { x, y, w, h };
  }
}

/** A selection reports a box per piece of text, often overlapping. Joins the ones on one line. */
export function joinRects(rects: PageRect[]): PageRect[] {
  const out: PageRect[] = [];
  for (const r of rects.filter((r) => r.w > 0.001 && r.h > 0.001).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = out.find((o) => {
      const overlap = Math.min(o.y + o.h, r.y + r.h) - Math.max(o.y, r.y);
      return overlap > 0.6 * Math.min(o.h, r.h) && r.x <= o.x + o.w + 0.02 && o.x <= r.x + r.w + 0.02;
    });
    if (!line) {
      out.push({ ...r });
      continue;
    }
    const [right, bottom] = [Math.max(line.x + line.w, r.x + r.w), Math.max(line.y + line.h, r.y + r.h)];
    line.x = Math.min(line.x, r.x);
    line.y = Math.min(line.y, r.y);
    line.w = right - line.x;
    line.h = bottom - line.y;
  }
  return out;
}

/** All of a book's highlights as Markdown, for copying or a note. */
export function highlightsToText(title: string, highlights: Highlight[]): string {
  const lines = [...highlights]
    .sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt))
    .map((h) => [h.text && `> ${h.text}`, h.note, `(page ${h.page})`].filter(Boolean).join('\n'));
  return [`# ${title}`, ...lines].join('\n\n');
}

// --- Saved articles ---------------------------------------------------------

export type ArticleBlock = { kind: 'heading' | 'text' | 'item' | 'quote' | 'code'; text: string };
export interface SavedArticle {
  title: string;
  byline: string | null;
  blocks: ArticleBlock[];
}

export function parseArticle(json: string | null | undefined): SavedArticle | null {
  if (!json) return null;
  try {
    const a = JSON.parse(json) as SavedArticle;
    return Array.isArray(a.blocks) && a.blocks.length ? a : null;
  } catch {
    return null;
  }
}

const WORDS_PER_MINUTE = 220;
export function readingMinutes(article: SavedArticle): number {
  const words = article.blocks.reduce((sum, b) => sum + b.text.split(/\s+/).filter(Boolean).length, 0);
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// --- Pick something for me --------------------------------------------------

export interface LibraryPick {
  kind: 'book' | 'video' | 'webLink';
  id: string;
  title: string;
  image: string | null;
  /** Why it fits: "6 min read", "About 12 pages". */
  why: string;
}

const MINUTES_PER_PAGE = 2;
/** What a link without a saved article is taken to need. */
const GUESS = { short: 5, long: 20 } as const;

/** Everything unfinished that fits in the time, best fit first: known lengths before guesses. */
export function pickCandidates(minutes: number, input: { books: Book[]; videos: Video[]; webLinks: WebLink[] }): LibraryPick[] {
  const out: (LibraryPick & { rank: number })[] = [];
  for (const l of input.webLinks) {
    if (l.status !== 'to-explore') continue;
    const need = l.minutes ?? GUESS[l.readLength];
    if (need > minutes) continue;
    out.push({ kind: 'webLink', id: l.id, title: l.title, image: l.previewImage ?? null, why: l.minutes ? `${need} min read` : l.readLength === 'short' ? 'Short read' : 'Long read', rank: l.minutes ? 0 : 1 });
  }
  for (const v of input.videos) {
    if (v.status === 'watched' || v.kind === 'playlist') continue;
    if (v.minutes ? v.minutes > minutes : minutes < 15) continue;
    out.push({ kind: 'video', id: v.id, title: v.title, image: v.thumbnail ?? null, why: v.minutes ? `${v.minutes} min video` : 'Video, length unknown', rank: v.minutes ? 0 : 2 });
  }
  for (const b of input.books) {
    if (b.status === 'finished' || (b.status === 'to-read' && minutes < 30)) continue;
    const pages = Math.max(1, Math.round(minutes / MINUTES_PER_PAGE));
    out.push({ kind: 'book', id: b.id, title: b.title, image: b.coverImage ?? null, why: b.status === 'reading' ? `Carry on from page ${b.bookmarkPage}: about ${pages} pages` : 'Start a new book', rank: b.status === 'reading' ? 0 : 1 });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...p }) => p);
}
