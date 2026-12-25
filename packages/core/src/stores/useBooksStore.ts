import { create } from 'zustand';
import { newId, nowIso, resolveBookLocalPath, type Book, type BookLocalFile } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';
import { useSettingsStore } from './useSettingsStore';

export interface NewBookInput {
  title: string;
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
  removeBook: (id: string) => Promise<void>;
  /** Where (if anywhere) this device can open `book` from right now — null means no local copy
   * here, so the UI should offer a Drive download instead when book.driveFileId is set. */
  resolveLocalPath: (book: Book) => string | null;
  /** Opens the in-app viewer; bookmark updates on close arrive via the subscription below. */
  /** Moves a "to read" book to "reading". */
  markOpened: (book: Book) => Promise<void>;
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

export const useBooksStore = create<BooksState>((set, get) => ({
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
    await getApi().db.update('books', id, { ...patch, updatedAt });
    set({ books: get().books.map((b) => (b.id === id ? { ...b, ...patch, updatedAt } : b)) });
  },

  async setBookmark(id, page) {
    await get().updateBook(id, { bookmarkPage: Math.max(1, Math.round(page)) });
  },

  async removeBook(id) {
    const removed = get().books.find((b) => b.id === id);
    await getApi().db.remove('books', id);
    const files = get().localFiles.filter((f) => f.bookId === id);
    await Promise.all(files.map((f) => getApi().db.remove('bookLocalFiles', f.id)));
    if (removed) announceDeleted('books', id, removed.title);
    set({ books: get().books.filter((b) => b.id !== id), localFiles: get().localFiles.filter((f) => f.bookId !== id) });
  },

  resolveLocalPath(book) {
    return resolveBookLocalPath(book, get().hostname, get().localFiles);
  },

  async markOpened(book) {
    // Opening a book for the first time means you've started it. A finished one stays finished.
    if (book.status === 'to-read') await get().updateBook(book.id, { status: 'reading' });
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

    const existing = get().localFiles.find((f) => f.bookId === book.id && f.hostname === hostname);
    const updatedAt = nowIso();
    if (existing) {
      await getApi().db.update('bookLocalFiles', existing.id, { filePath: result.filePath, updatedAt });
      set({
        localFiles: get().localFiles.map((f) => (f.id === existing.id ? { ...f, filePath: result.filePath!, updatedAt } : f)),
        hostname,
      });
    } else {
      const row: BookLocalFile = {
        id: newId(),
        bookId: book.id,
        hostname,
        filePath: result.filePath,
        createdAt: updatedAt,
        updatedAt,
        deletedAt: null,
      };
      await getApi().db.create('bookLocalFiles', row);
      set({ localFiles: [...get().localFiles, row], hostname });
    }
    return { ok: true };
  },

  subscribeToBookmarkUpdates() {
    if (get().subscribed) return;
    set({ subscribed: true });
    getApi().system.onBookmarkUpdate(({ id, page }) => {
      // The main process already wrote this to the DB — just reflect it locally.
      set({
        books: get().books.map((b) => (b.id === id ? { ...b, bookmarkPage: page, updatedAt: nowIso() } : b)),
      });
    });
  },
}));
