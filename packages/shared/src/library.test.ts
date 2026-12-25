import { describe, expect, it } from 'vitest';
import {
  arrangeLibrary, bookProgress, daysToFinish, EMPTY_LIBRARY_VIEW, joinRects, joinTags, moveReading, pickCandidates, readingStats, splitTags, turnRect,
  type ReadingLog,
} from './library';
import type { Book, Video, WebLink } from './index';

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null };
const book = (p: Partial<Book>): Book => ({ ...base, id: 'b', title: 'Book', bookmarkPage: 1, status: 'reading', ...p });
const link = (p: Partial<WebLink>): WebLink => ({ ...base, id: 'l', title: 'Link', url: 'https://a.b', status: 'to-explore', readLength: 'short', ...p });
const video = (p: Partial<Video>): Video => ({ ...base, id: 'v', title: 'Video', url: 'https://y.t', kind: 'video', status: 'to-watch', ...p });
const log = (date: string, fromPage: number, toPage: number): ReadingLog => ({ ...base, id: `b:${date}`, bookId: 'b', date, fromPage, toPage });

it('tags are trimmed and never repeated', () => {
  expect(splitTags(' ai, work ,,ai')).toEqual(['ai', 'work']);
  expect(joinTags([])).toBeNull();
});

it('search needs every word, anywhere in the item; filters add up', () => {
  const items = [link({ id: '1', title: 'Deep work', tags: 'focus' }), link({ id: '2', title: 'Focus tips', status: 'explored' }), link({ id: '3', title: 'Cooking' })];
  const ids = (v: object) => arrangeLibrary(items, { ...EMPTY_LIBRARY_VIEW, ...v }).map((i) => i.id);
  expect(ids({ query: 'FOCUS' })).toEqual(['1', '2']);
  expect(ids({ query: 'focus work' })).toEqual(['1']);
  expect(ids({ query: 'focus', status: 'explored' })).toEqual(['2']);
  expect(ids({ tag: 'focus' })).toEqual(['1']);
  expect(ids({ sort: 'title' })).toEqual(['3', '1', '2']);
});

describe('reading', () => {
  it('an unopened book is 0%, a finished one 100%, one with no page count unknown', () => {
    expect(bookProgress(book({ pageCount: 200 }))).toBe(0);
    expect(bookProgress(book({ pageCount: 200, bookmarkPage: 50 }))).toBe(0.25);
    expect(bookProgress(book({ status: 'finished' }))).toBe(1);
    expect(bookProgress(book({ bookmarkPage: 9 }))).toBeNull();
  });
  it('counts pages read in a day once, even after going back', () => {
    let row = { ...log('2026-03-10', 0, 0), ...moveReading(undefined, 10, 25) };
    row = { ...row, ...moveReading(row, 25, 12) };
    row = { ...row, ...moveReading(row, 12, 30) };
    expect(row).toMatchObject({ fromPage: 10, toPage: 30 });
  });
  it('averages over the days since the first reading', () => {
    const stats = readingStats([log('2026-03-01', 1, 21), log('2026-03-10', 21, 31), log('2025-01-01', 1, 900)], [{ status: 'finished', finishedAt: '2026-02-01' }, { status: 'finished', finishedAt: '2025-12-31' }], '2026-03-10');
    expect(stats).toEqual({ pagesToday: 10, pagesPerDay: 3, finishedThisYear: 1 });
    expect(daysToFinish(book({ pageCount: 40, bookmarkPage: 31 }), 3)).toBe(3);
    expect(daysToFinish(book({ pageCount: 40 }), 0)).toBeNull();
  });
});

describe('highlights', () => {
  it('turning a page back returns the same place', () => {
    const r = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };
    for (const d of [90, 180, 270]) {
      const back = turnRect(turnRect(r, d), 360 - d);
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(back[k]).toBeCloseTo(r[k]);
    }
    expect(turnRect({ x: 0, y: 0, w: 0.1, h: 0.2 }, 90)).toEqual({ x: 0.8, y: 0, w: 0.2, h: 0.1 });
  });
  it('joins pieces of one line but keeps lines and columns apart', () => {
    expect(joinRects([{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }, { x: 0.3, y: 0.101, w: 0.2, h: 0.02 }, { x: 0.1, y: 0.13, w: 0.2, h: 0.02 }, { x: 0.7, y: 0.1, w: 0.1, h: 0.02 }])).toHaveLength(3);
  });
});

it('picks only what fits the time, known lengths first', () => {
  const input = {
    webLinks: [link({ id: 'guess' }), link({ id: 'six', minutes: 6 }), link({ id: 'long', readLength: 'long' }), link({ id: 'read', status: 'explored' })],
    videos: [video({ id: 'v40', minutes: 40 }), video({ id: 'v8', minutes: 8 }), video({ id: 'list', kind: 'playlist' })],
    books: [book({ id: 'now', bookmarkPage: 30 }), book({ id: 'new', status: 'to-read' }), book({ id: 'old', status: 'finished' })],
  };
  expect(pickCandidates(15, input).map((p) => p.id)).toEqual(['six', 'v8', 'now', 'guess']);
  expect(pickCandidates(5, input).map((p) => p.id)).toEqual(['now', 'guess']);
  expect(pickCandidates(60, input).map((p) => p.id)).toEqual(expect.arrayContaining(['long', 'v40', 'new']));
});
