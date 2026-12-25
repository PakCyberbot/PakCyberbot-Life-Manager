import { create } from 'zustand';
import { newId, nowIso, resolveBookLocalPath, type Book, type BookLocalFile } from '@life-manager/shared';
import { getApi } from '../api';
import { logReading, useHighlightsStore } from './libraryStores';
import { announceDeleted } from './useFeedbackStore';
import { useLocalPathsStore } from './useLocalPathsStore';
import { useSettingsStore } from './useSettingsStore';

export interface NewBookInput {
  title: string;
  tags?: string | null;
  pageCount?: number | null;
  filePath?: string | null;
}

interface BooksState {
  books: Book[];
  loading: boolean;
  loaded: boolean;
  subscribed: boolean;
  /** This device's own name, cached once — the same value every per-device resolution below needs. */
  hostname: string | null;
  /** Every device's own local copy of every book — see resolveBookLocalPath in packages/shared. */
  localFiles: BookLocalFile[];
  fetchBooks: () => Promise<void>;
  addBook: (input: NewBookInput) => Promise<Book>;
  updateBook: (id: string, patch: Partial<Book>) => Promise<void>;
  setBookmark: (id: string, page: number) => Promise<void>;
  /** The bookmark moved by reading, so the pages in between count towards today. */
  readTo: (id: string, page: number) => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  /** Where (if anywhere) this device can open `book` from right now — null means no local copy
   * here, so the UI should offer a Drive download instead when book.driveFileId is set. */
  resolveLocalPath: (book: Book) => string | null;
  /** Looks for books added on another computer that a cloud drive has here as well. */
  locateFiles: () => Promise<void>;
  /** Moves a "to read" book to "reading". */
  markOpened: (book: Book) => Promise<void>;
  /** Links or replaces the PDF this device opens for a book. A copy already on Drive is replaced too. */
  attachFile: (id: string, filePath: string) => Promise<{ ok: boolean; error?: string }>;
  /** Uploads this device's copy so other devices can download it. */
  uploadToDrive: (id: string) => Promise<{ ok: boolean; error?: string }>;
  /** Opens the in-app viewer; bookmark updates on close arrive via the subscription below. */
  openBook: (book: Book) => Promise<{ ok: boolean; error?: string }>;
  /** Opens the configured external reader (or OS default) instead — no automatic bookmark tracking. */
  openBookExternally: (book: Book) => Promise<{ ok: boolean; error?: string }>;
  /** Downloads this book's synced PDF from Drive into this device's own local storage and records
   * it as this device's own bookLocalFiles entry — never touches the book's own filePath/hostname
   * columns, so it can never clobber another device's ability to open its own copy (the bug this
   * whole per-device table exists to fix: a mobile download used to overwrite those shared columns
   * outright, silently breaking desktop's own already-working copy). */
  downloadFromDrive: (book: Book) => Promise<{ ok: boolean; error?: string }>;
  /** Wires up the main-process push channel that reports bookmarks captured by the in-app viewer. Call once. */
  subscribeToBookmarkUpdates: () => void;
}

export const useBooksStore = create<BooksState>((set, get) => {
  /** Remembers where this device keeps its copy, without touching any other device's. */
  async function recordLocalFile(bookId: string, hostname: string, filePath: string) {
    const existing = get().localFiles.find((f) => f.bookId === bookId && f.hostname === hostname);
    const updatedAt = nowIso();
    if (existing) {
      await getApi().db.update('bookLocalFiles', existing.id, { filePath, updatedAt });
      set({ localFiles: get().localFiles.map((f) => (f.id === existing.id ? { ...f, filePath, updatedAt } : f)), hostname });
      return;
    }
    const row: BookLocalFile = { id: newId(), bookId, hostname, filePath, createdAt: updatedAt, updatedAt, deletedAt: null };
    await getApi().db.create('bookLocalFiles', row);
    set({ localFiles: [...get().localFiles, row], hostname });
  }

  return {
  books: [],
  loading: false,
  loaded: false,
  subscribed: false,
  hostname: null,
  localFiles: [],

  async fetchBooks() {
    set({ loading: true });
    const [books, localFiles, hostname] = await Promise.all([
      getApi().db.list<Book>('books'),
      getApi().db.list<BookLocalFile>('bookLocalFiles'),
      get().hostname ? Promise.resolve(get().hostname) : getApi().system.hostname(),
    ]);
    set({ books, localFiles, hostname, loading: false, loaded: true });
    void get().locateFiles();
  },

  async addBook(input) {
    const hostname = input.filePath ? await getApi().system.hostname() : null;
    const book: Book = {
      id: newId(),
      title: input.title,
      filePath: input.filePath ?? null,
      hostname,
      coverImage: null,
      bookmarkPage: 1,
      status: 'to-read',
      tags: input.tags ?? null,
      pageCount: input.pageCount ?? null,
      notes: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('books', book);
    set({ books: [book, ...get().books] });
    return book;
  },

  async updateBook(id, patch) {
    const updatedAt = nowIso();
    if (patch.status && patch.status !== get().books.find((b) => b.id === id)?.status) {
      patch = { ...patch, finishedAt: patch.status === 'finished' ? updatedAt : null };
    }
    await getApi().db.update('books', id, { ...patch, updatedAt });
    set({ books: get().books.map((b) => (b.id === id ? { ...b, ...patch, updatedAt } : b)) });
  },

  async setBookmark(id, page) {
    await get().updateBook(id, { bookmarkPage: Math.max(1, Math.round(page)) });
  },

  async readTo(id, page) {
    const from = get().books.find((b) => b.id === id)?.bookmarkPage ?? page;
    if (from === page) return;
    await get().setBookmark(id, page);
    await logReading(id, from, page);
  },

  async removeBook(id) {
    const removed = get().books.find((b) => b.id === id);
    await getApi().db.remove('books', id);
    const files = get().localFiles.filter((f) => f.bookId === id);
    await Promise.all(files.map((f) => getApi().db.remove('bookLocalFiles', f.id)));
    await Promise.all((await getApi().db.list<{ id: string }>('highlights', { bookId: id })).map((h) => getApi().db.remove('highlights', h.id)));
    if (useHighlightsStore.getState().loaded) await useHighlightsStore.getState().fetch();
    if (removed) announceDeleted('books', id, removed.title);
    set({ books: get().books.filter((b) => b.id !== id), localFiles: get().localFiles.filter((f) => f.bookId !== id) });
  },

  resolveLocalPath(book) {
    const own = resolveBookLocalPath(book, get().hostname, get().localFiles);
    const { found } = useLocalPathsStore.getState();
    // Its own path first; the drive may have another letter by now.
    if (own) return found[own] ?? own;
    const elsewhere = [book.filePath, ...get().localFiles.filter((f) => f.bookId === book.id).map((f) => f.filePath)];
    return elsewhere.map((p) => (p ? found[p] : undefined)).find(Boolean) ?? null;
  },

  async locateFiles() {
    try {
      await useLocalPathsStore.getState().locate([...get().books.map((b) => b.filePath), ...get().localFiles.map((f) => f.filePath)]);
      // Cards ask resolveLocalPath while drawing, so they have to draw again.
      set({ books: [...get().books] });
    } catch (err) {
      console.error('[books] could not look for files:', err);
    }
  },

  async markOpened(book) {
    // Opening a book for the first time means you've started it. A finished one stays finished.
    if (book.status === 'to-read') await get().updateBook(book.id, { status: 'reading' });
  },

  async attachFile(id, filePath) {
    const hostname = get().hostname ?? (await getApi().system.hostname());
    await recordLocalFile(id, hostname, filePath);
    const book = get().books.find((b) => b.id === id);
    if (book && (!book.filePath || book.hostname === hostname)) await get().updateBook(id, { filePath, hostname });
    return book?.syncedToDrive ? get().uploadToDrive(id) : { ok: true };
  },

  async uploadToDrive(id) {
    const book = get().books.find((b) => b.id === id);
    const filePath = book && get().resolveLocalPath(book);
    if (!filePath) return { ok: false, error: 'No local copy of this book on this device.' };
    const base64 = await getApi().system.readFileAsBase64(filePath);
    if (!base64) return { ok: false, error: 'Could not read this book’s file to sync it.' };
    const result = await getApi().drive.uploadBookFile?.(base64, `${id}.pdf`);
    if (!result?.ok) return { ok: false, error: result?.error ?? 'Could not sync this book to Drive.' };
    await get().updateBook(id, { syncedToDrive: 1, driveFileId: result.fileId ?? book.driveFileId ?? null });
    return { ok: true };
  },

  async openBook(book) {
    const filePath = get().resolveLocalPath(book);
    if (!filePath) return { ok: false, error: 'No local copy of this book on this device.' };
    await get().markOpened(book);
    return getApi().system.openBookInApp({ id: book.id, filePath, page: book.bookmarkPage });
  },

  async openBookExternally(book) {
    const filePath = get().resolveLocalPath(book);
    if (!filePath) return { ok: false, error: 'No local copy of this book on this device.' };
    await get().markOpened(book);
    const { readerPath } = useSettingsStore.getState();
    return getApi().system.openBookExternally({ filePath, page: book.bookmarkPage, readerPath });
  },

  async downloadFromDrive(book) {
    if (!book.driveFileId) return { ok: false, error: 'This book has never been synced to Drive.' };
    const hostname = get().hostname ?? (await getApi().system.hostname());
    const result = await getApi().drive.downloadBookFile(book.driveFileId, book.id);
    if (!result.ok || !result.filePath) return { ok: false, error: result.error ?? 'Could not download this book.' };

    await recordLocalFile(book.id, hostname, result.filePath);
    return { ok: true };
  },

  subscribeToBookmarkUpdates() {
    if (get().subscribed) return;
    set({ subscribed: true });
    getApi().system.onBookmarkUpdate(({ id, page }) => {
      const from = get().books.find((b) => b.id === id)?.bookmarkPage;
      if (from) void logReading(id, from, page);
      // The main process already wrote this to the DB — just reflect it locally.
      set({
        books: get().books.map((b) => (b.id === id ? { ...b, bookmarkPage: page, updatedAt: nowIso() } : b)),
      });
    });
  },
  };
});
