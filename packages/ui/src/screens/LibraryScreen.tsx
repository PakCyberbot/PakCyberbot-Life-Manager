import { useEffect, useMemo, useState } from 'react';
import { BookOpen, BookOpenText, Cloud, CloudOff, Download, ExternalLink, FileWarning, FileX, FolderOpen, Globe, Pencil, Play, Plus, Shuffle, Trash2 } from 'lucide-react';
import { getApi, showToast, useBooksStore, useUiFocusStore, useVideosStore, useWebLinksStore } from '@life-manager/core';
import {
  formatDate,
  joinTags,
  type Book,
  type BookStatus,
  type Video,
  type VideoKind,
  type VideoStatus,
  type WebLink,
  type WebLinkReadLength,
  type WebLinkStatus,
} from '@life-manager/shared';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../components/ui/FormControls';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { base64ToBytes, readPdfInfo } from '../lib/pdfCover';
import { ArticleReader } from '../library/ArticleReader';
import { BookProgress, NothingFound, PickDialog, ReadingStrip, TagList, TagsField, useLibraryView, useReadingPace } from '../library/LibraryBits';
import { PdfReader } from '../library/PdfReader';
import { useRemembered } from '../lib/useRemembered';
import clsx from 'clsx';

type Tab = 'books' | 'videos' | 'webLinks';

const TAB_LABEL: Record<Tab, string> = { books: 'books', videos: 'videos', webLinks: 'web links' };
const NEW_ITEM_LABEL: Record<Tab, string> = { books: 'New book', videos: 'New video', webLinks: 'New web link' };

const READ_LENGTH_LABEL: Record<WebLinkReadLength, string> = { short: 'Short read', long: 'Long read' };

export function LibraryScreen() {
  const [tab, setTab] = useRemembered<Tab>('library', 'books', ['books', 'videos', 'webLinks']);
  const { books, fetchBooks, loaded: booksLoaded } = useBooksStore();
  const { videos, fetchVideos, loaded: videosLoaded } = useVideosStore();
  const { webLinks, fetchWebLinks, loaded: webLinksLoaded } = useWebLinksStore();
  const [bookDialogOpen, setBookDialogOpen] = useState(false);
  const [videoDialogOpen, setVideoDialogOpen] = useState(false);
  const [webLinkDialogOpen, setWebLinkDialogOpen] = useState(false);
  const [hostFilter, setHostFilter] = useState<string>('all');
  const [readLengthFilter, setReadLengthFilter] = useState<'all' | WebLinkReadLength>('all');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const { libraryFocus, clearLibraryFocus } = useUiFocusStore();
  const [picking, setPicking] = useState(false);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [readingLinkId, setReadingLinkId] = useState<string | null>(null);
  const readingLink = webLinks.find((l) => l.id === readingLinkId);

  useEffect(() => {
    if (!booksLoaded) fetchBooks();
    else void useBooksStore.getState().locateFiles();
    if (!videosLoaded) fetchVideos();
    if (!webLinksLoaded) fetchWebLinks();
    useBooksStore.getState().subscribeToBookmarkUpdates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A Task's linked book/video sets this (see GoalsScreen) to jump straight
  // to that item — switch to its tab, remember its id to scroll+highlight it,
  // then clear the signal so it only fires once per navigation.
  useEffect(() => {
    if (!libraryFocus) return;
    setTab(libraryFocus.type === 'book' ? 'books' : libraryFocus.type === 'video' ? 'videos' : 'webLinks');
    setHighlightId(libraryFocus.id);
    clearLibraryFocus();
  }, [libraryFocus, clearLibraryFocus]);

  // Distinct machines that have added at least one book with a real file path.
  // A book with no path at all is visible regardless of which host is
  // selected (there's nowhere for it to "belong" — see BooksGrid's filter).
  const bookHosts = useMemo(
    () => [...new Set(books.map((b) => b.hostname).filter((h): h is string => Boolean(h)))].sort(),
    [books]
  );
  const filteredBooks = useMemo(
    () => (hostFilter === 'all' ? books : books.filter((b) => !b.hostname || b.hostname === hostFilter)),
    [books, hostFilter]
  );
  const filteredWebLinks = useMemo(
    () => (readLengthFilter === 'all' ? webLinks : webLinks.filter((l) => l.readLength === readLengthFilter)),
    [webLinks, readLengthFilter]
  );

  const bookView = useLibraryView('books', filteredBooks);
  const videoView = useLibraryView('videos', videos);
  const linkView = useLibraryView('webLinks', filteredWebLinks);
  const view = tab === 'books' ? bookView : tab === 'videos' ? videoView : linkView;

  const openBook = (book: Book) => {
    void useBooksStore.getState().markOpened(book);
    setReadingBook(book);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
            <p className="mt-1 text-sm text-muted">Books to read, videos to watch, links to explore.</p>
          </div>
          {tab === 'books' && bookHosts.length > 1 && (
            <div className="w-40 shrink-0">
            <Select
              value={hostFilter}
              onChange={(e) => setHostFilter(e.target.value)}
              className="h-8 !py-1 !text-xs"
              title="Filter books by which machine they were added from"
            >
              <option value="all">All hosts</option>
              {bookHosts.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </Select>
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
        <Button variant="outline" onClick={() => setPicking(true)}>
          <Shuffle size={15} /> Pick for me
        </Button>
        <Button
          onClick={() =>
            tab === 'books' ? setBookDialogOpen(true) : tab === 'videos' ? setVideoDialogOpen(true) : setWebLinkDialogOpen(true)
          }
        >
          <Plus size={16} />
          {NEW_ITEM_LABEL[tab]}
        </Button>
        </div>
      </div>

      <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
        {(['books', 'videos', 'webLinks'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={clsx(
              'rounded-md px-3.5 py-1.5 text-sm font-medium capitalize transition-colors',
              tab === t ? 'bg-surface text-accentLibrary shadow-sm' : 'text-muted hover:text-foreground'
            )}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>

      {tab === 'webLinks' && (
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
          {(['all', 'short', 'long'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setReadLengthFilter(r)}
              className={clsx(
                'rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
                readLengthFilter === r ? 'bg-surface text-accentLibrary shadow-sm' : 'text-muted hover:text-foreground'
              )}
            >
              {r === 'all' ? 'All' : READ_LENGTH_LABEL[r]}
            </button>
          ))}
        </div>
      )}

      {tab === 'books' && <ReadingStrip />}
      {view.bar}

      {view.nothingFound ? (
        <NothingFound onClear={view.clear} />
      ) : tab === 'books' ? (
        <BooksGrid books={bookView.shown} onRead={openBook} highlightId={highlightId} onEmptyAdd={() => setBookDialogOpen(true)} />
      ) : tab === 'videos' ? (
        <VideosGrid videos={videoView.shown} highlightId={highlightId} onEmptyAdd={() => setVideoDialogOpen(true)} />
      ) : (
        <WebLinksGrid highlightId={highlightId} webLinks={linkView.shown} onRead={setReadingLinkId} onEmptyAdd={() => setWebLinkDialogOpen(true)} />
      )}

      {picking && (
        <PickDialog
          onClose={() => setPicking(false)}
          onOpen={({ kind, id }) => {
            const link = webLinks.find((l) => l.id === id);
            const book = books.find((b) => b.id === id);
            if (link?.article) setReadingLinkId(id);
            else if (link) void getApi().system.openExternal(link.url);
            else if (kind === 'video') void getApi().system.openExternal(videos.find((v) => v.id === id)!.url);
            else if (book && useBooksStore.getState().resolveLocalPath(book)) openBook(book);
            else {
              setTab('books');
              setHighlightId(id);
            }
          }}
        />
      )}
      {readingLink && <ArticleReader link={readingLink} onClose={() => setReadingLinkId(null)} />}
      {readingBook && (
        <PdfReader
          book={readingBook}
          followBookmark
          load={async () => {
            const path = useBooksStore.getState().resolveLocalPath(readingBook);
            const data = path && (await getApi().system.readFileAsBase64(path));
            if (!data) throw new Error('This PDF is no longer where it was. Edit the book to point at it again.');
            return base64ToBytes(data);
          }}
          onOpenWindow={() => {
            const book = useBooksStore.getState().books.find((b) => b.id === readingBook.id);
            setReadingBook(null);
            if (book) void useBooksStore.getState().openBook(book);
          }}
          onClose={() => setReadingBook(null)}
        />
      )}
      {bookDialogOpen && <BookDialog onClose={() => setBookDialogOpen(false)} />}
      <NewVideoDialog open={videoDialogOpen} onClose={() => setVideoDialogOpen(false)} />
      <NewWebLinkDialog open={webLinkDialogOpen} onClose={() => setWebLinkDialogOpen(false)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

function BooksGrid({
  books,
  onRead,
  highlightId,
  onEmptyAdd,
}: {
  books: Book[];
  onRead: (book: Book) => void;
  highlightId: string | null;
  onEmptyAdd: () => void;
}) {
  const { removeBook, updateBook, openBookExternally, downloadFromDrive, resolveLocalPath, uploadToDrive } = useBooksStore();
  const pace = useReadingPace();
  const [editing, setEditing] = useState<Book | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const downloadBookTapped = async (book: Book) => {
    setOpenError(null);
    setDownloadingId(book.id);
    try {
      const result = await downloadFromDrive(book);
      if (!result.ok) setOpenError(result.error ?? 'Could not download this book.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Turning this on reads the PDF's bytes and uploads them to a Books/ subfolder in Drive (the
  // same folder database sync uses), so mobile can later download its own copy — see
  // MobileLibraryScreen.tsx's "Download" affordance. Turning it back off only stops tracking
  // (driveFileId stays set); it never deletes the Drive copy, same "no surprise data loss"
  // reasoning as every other sync toggle in this app.
  const toggleSyncToMobile = async (book: Book) => {
    const localPath = resolveLocalPath(book);
    if (!localPath) return;
    if (book.syncedToDrive) {
      await updateBook(book.id, { syncedToDrive: 0 });
      return;
    }
    setSyncingId(book.id);
    setOpenError(null);
    try {
      const result = await uploadToDrive(book.id);
      if (!result.ok) setOpenError(result.error ?? 'Could not sync this book to Drive.');
    } finally {
      setSyncingId(null);
    }
  };

  useEffect(() => {
    if (!highlightId) return;
    document.getElementById(`library-book-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightId, books]);

  if (books.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen size={28} />}
        title="No books yet"
        description="Add a title, and optionally point it at a PDF — opens in-app with your bookmark tracked automatically."
        action={
          <Button size="sm" onClick={onEmptyAdd}>
            <Plus size={14} /> New book
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {openError && (
        <div className="flex items-center gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">
          <FileWarning size={15} />
          {openError}
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-7">
        {books.map((b) => {
          const openPath = resolveLocalPath(b);
          const openable = !!openPath;
          // A book with no local copy *here* but a Drive-synced one elsewhere is one Download tap
          // away, not permanently stuck "on {other hostname}" — this is the actual fix for books
          // downloaded on mobile becoming unopenable on desktop (mobile's download used to
          // overwrite the single shared filePath/hostname pair; each device now tracks its own).
          const downloadable = !openable && !!b.driveFileId;
          return (
            <Card
              key={b.id}
              id={`library-book-${b.id}`}
              className={clsx(
                'group flex flex-col overflow-hidden',
                highlightId === b.id && 'ring-2 ring-accentLibrary'
              )}
            >
              <button
                onClick={async () => {
                  if (downloadable) {
                    await downloadBookTapped(b);
                    return;
                  }
                  setOpenError(null);
                  onRead(b);
                }}
                disabled={!openable && !downloadable}
                className="relative aspect-[3/4] w-full overflow-hidden bg-background disabled:cursor-default"
                title={openable ? 'Read (your place is remembered)' : downloadable ? 'Download from Drive to open here' : 'No file linked'}
              >
                {b.coverImage ? (
                  <img src={b.coverImage} alt="" className="h-full w-full object-cover" />
                ) : (
                  <BookCoverFallback title={b.title} />
                )}
                {downloadable ? (
                  <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/70 px-2 py-1 text-[10px] text-white">
                    {downloadingId === b.id ? <Download size={11} className="animate-pulse" /> : <Download size={11} />}
                    {downloadingId === b.id ? 'Downloading…' : 'Download from Drive'}
                  </div>
                ) : !openable ? (
                  b.hostname ? (
                    <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/70 px-2 py-1 text-[10px] text-white">
                      <FileWarning size={11} /> on {b.hostname}
                    </div>
                  ) : (
                    <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/70 px-2 py-1 text-[10px] text-white">
                      <FileX size={11} /> No file linked
                    </div>
                  )
                ) : null}
              </button>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <p className="line-clamp-2 text-sm font-medium leading-snug">{b.title}</p>
                <div className="flex flex-wrap items-center gap-1">
                  <select
                    value={b.status}
                    aria-label="Reading status"
                    onChange={(e) => updateBook(b.id, { status: e.target.value as BookStatus })}
                    className="w-fit rounded-md border border-border bg-background px-1.5 py-0.5 text-xs"
                  >
                    <option value="to-read">To read</option>
                    <option value="reading">Reading</option>
                    <option value="finished">Finished</option>
                  </select>
                  {b.category && (
                    <Badge tone="goals" className="w-fit" title="Linked to this goal via a Task">
                      {b.category}
                    </Badge>
                  )}
                </div>
                <TagList tags={b.tags} />
                <div className="mt-auto pt-1">{(openable || !!b.pageCount) && <BookProgress book={b} pace={pace} />}</div>
                <div className="mt-1 flex items-center gap-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                  {openable && (
                    <button
                      onClick={async () => {
                        setOpenError(null);
                        const result = await openBookExternally(b);
                        if (!result.ok) setOpenError(result.error ?? 'Could not open this book.');
                      }}
                      title="Open with external reader (no auto-bookmark)"
                      className="text-muted hover:text-foreground"
                    >
                      <ExternalLink size={13} />
                    </button>
                  )}
                  {openable && (
                    <button
                      onClick={() => toggleSyncToMobile(b)}
                      disabled={syncingId === b.id}
                      title={b.syncedToDrive ? 'Synced to mobile — click to stop tracking (keeps the Drive copy)' : 'Sync to mobile via Drive'}
                      className={clsx('disabled:opacity-50', b.syncedToDrive ? 'text-accentLibrary' : 'text-muted hover:text-foreground')}
                    >
                      {b.syncedToDrive ? <Cloud size={13} /> : <CloudOff size={13} />}
                    </button>
                  )}
                  <button onClick={() => setEditing(b)} title="Rename or change the PDF" className="text-muted hover:text-foreground">
                    <Pencil size={13} />
                  </button>
                  <button onClick={() => removeBook(b.id)} title="Delete" className="text-muted hover:text-red-500">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {editing && <BookDialog book={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BookCoverFallback({ title }: { title: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-accentLibrary/25 via-accentLibrary/10 to-transparent p-4 text-center">
      <BookOpen size={22} className="text-accentLibrary" />
      <span className="line-clamp-3 text-xs font-medium text-foreground/80">{title}</span>
    </div>
  );
}

/** Renders the PDF's first page as the book's cover. */
async function renderCover(bookId: string, filePath: string) {
  const base64 = await getApi().system.readFileAsBase64(filePath);
  const info = base64 && (await readPdfInfo(base64));
  if (info) await useBooksStore.getState().updateBook(bookId, { coverImage: info.cover, pageCount: info.pages });
}

function BookDialog({ book, onClose }: { book?: Book; onClose: () => void }) {
  const { addBook, updateBook, attachFile, resolveLocalPath } = useBooksStore();
  const currentPath = book ? resolveLocalPath(book) : null;
  const [title, setTitle] = useState(book?.title ?? '');
  const [tags, setTags] = useState(book?.tags ?? '');
  const [pages, setPages] = useState(book?.pageCount ? String(book.pageCount) : '');
  const [filePath, setFilePath] = useState<string | null>(currentPath);
  const [saving, setSaving] = useState(false);

  const browse = async () => {
    const picked = await getApi().dialog.pickPdf();
    if (picked) {
      setFilePath(picked);
      if (!title.trim()) {
        const base = picked.split(/[\\/]/).pop() ?? picked;
        setTitle(base.replace(/\.pdf$/i, ''));
      }
    }
  };

  const submit = async () => {
    if (!title.trim()) return;
    const fields = { title: title.trim(), tags: joinTags([tags]), pageCount: Math.round(Number(pages)) || null };
    if (!book) {
      const added = await addBook({ ...fields, filePath });
      onClose();
      if (filePath) await renderCover(added.id, filePath);
      return;
    }
    setSaving(true);
    await updateBook(book.id, fields);
    if (filePath && filePath !== currentPath) {
      const result = await attachFile(book.id, filePath);
      if (!result.ok) showToast(`The new PDF is linked here, but the copy on Drive is still the old one: ${result.error}`, { tone: 'error' });
      await renderCover(book.id, filePath);
    }
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={book ? 'Edit book' : 'New book'}>
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Deep Work" autoFocus />
        </Field>
        <TagsField value={tags} onChange={setTags} />
        {!filePath && (
          <Field label="Pages (for a printed book)">
            <Input type="number" min={1} value={pages} onChange={(e) => setPages(e.target.value)} />
          </Field>
        )}
        <Field label="PDF file (optional, custom path)">
          <div className="flex gap-2">
            <Input value={filePath ?? ''} readOnly placeholder="No file selected" className="flex-1" />
            <Button variant="outline" size="sm" onClick={browse} type="button">
              <FolderOpen size={14} /> Browse
            </Button>
          </div>
          {filePath && (
            <p className="mt-1 text-[11px] text-muted">
              Linked to this machine — the cover renders from page 1 once added.
            </p>
          )}
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim() || saving}>
            {saving ? 'Saving…' : book ? 'Save' : 'Add book'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Videos
// ---------------------------------------------------------------------------

function VideosGrid({
  videos,
  highlightId,
  onEmptyAdd,
}: {
  videos: Video[];
  highlightId: string | null;
  onEmptyAdd: () => void;
}) {
  const { removeVideo, updateVideo } = useVideosStore();
  const [editing, setEditing] = useState<Video | null>(null);

  useEffect(() => {
    if (!highlightId) return;
    document.getElementById(`library-video-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightId, videos]);

  if (videos.length === 0) {
    return (
      <EmptyState
        icon={<Play size={28} />}
        title="No videos yet"
        description="Paste a YouTube video or playlist URL — the thumbnail is fetched automatically."
        action={
          <Button size="sm" onClick={onEmptyAdd}>
            <Plus size={14} /> New video
          </Button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
      {videos.map((v) => (
        <Card
          key={v.id}
          id={`library-video-${v.id}`}
          className={clsx('group flex flex-col overflow-hidden', highlightId === v.id && 'ring-2 ring-accentLibrary')}
        >
          <button
            onClick={() => getApi().system.openExternal(v.url)}
            title="Open in browser"
            className="relative block aspect-video w-full overflow-hidden bg-background"
          >
            {v.thumbnail ? (
              <img src={v.thumbnail} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accentLibrary/25 to-transparent">
                <Play size={22} className="text-accentLibrary" />
              </div>
            )}
            <Badge tone="library" className="absolute left-2 top-2 capitalize">
              {v.minutes ? `${v.minutes} min` : v.kind}
            </Badge>
          </button>
          <div className="flex flex-1 flex-col gap-1.5 p-3">
            <p className="line-clamp-2 text-sm font-medium leading-snug">{v.title}</p>
            <div className="flex flex-wrap items-center gap-1">
              <select
                value={v.status}
                onChange={(e) => updateVideo(v.id, { status: e.target.value as VideoStatus })}
                className="w-fit rounded-md border border-border bg-background px-1.5 py-0.5 text-xs"
              >
                <option value="to-watch">To watch</option>
                <option value="watching">Watching</option>
                <option value="watched">Watched</option>
              </select>
              {v.category && (
                <Badge tone="goals" className="w-fit" title="Linked to this goal via a Task">
                  {v.category}
                </Badge>
              )}
            </div>
            <TagList tags={v.tags} />
            <div className="mt-auto flex items-center justify-between pt-1">
              <span className="text-[11px] text-muted">{formatDate(v.createdAt)}</span>
              <div className="flex gap-2 text-muted opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                <button onClick={() => setEditing(v)} title="Edit" className="hover:text-foreground">
                  <Pencil size={13} />
                </button>
                <button onClick={() => removeVideo(v.id)} title="Delete" className="hover:text-red-500">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          </div>
        </Card>
      ))}
      {editing && <EditSavedDialog kind="video" item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Edits a saved video or web link. Changing the address fetches its picture again. */
function EditSavedDialog(props: { onClose: () => void } & ({ kind: 'video'; item: Video } | { kind: 'webLink'; item: WebLink })) {
  const { kind, item, onClose } = props;
  const [title, setTitle] = useState(item.title);
  const [url, setUrl] = useState(item.url);
  const [notes, setNotes] = useState(item.notes ?? '');
  const [tags, setTags] = useState(item.tags ?? '');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!title.trim() || !url.trim()) return;
    setSaving(true);
    const fields = { title: title.trim(), url: url.trim(), notes: notes.trim() || null, tags: joinTags([tags]) };
    const moved = fields.url !== item.url;
    if (kind === 'video') {
      const meta = moved ? await getApi().media.fetchYouTubeThumbnail(fields.url).catch(() => null) : null;
      await useVideosStore.getState().updateVideo(item.id, { ...fields, ...(moved && { thumbnail: meta?.thumbnail ?? null, minutes: null }) });
    } else {
      const preview = moved ? await getApi().media.fetchWebPreview(fields.url).catch(() => null) : null;
      await useWebLinksStore
        .getState()
        .updateWebLink(item.id, { ...fields, ...(moved && { previewImage: preview?.image ?? null, favicon: preview?.favicon ?? null, article: null, minutes: null }) });
      if (moved) void useWebLinksStore.getState().saveArticle(item.id);
    }
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={kind === 'video' ? 'Edit video' : 'Edit web link'}>
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <Field label="Address">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <TagsField value={tags} onChange={setTags} />
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim() || !url.trim() || saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function NewVideoDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addVideo } = useVideosStore();
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<VideoKind>('video');
  const [fetching, setFetching] = useState(false);

  const submit = async () => {
    if (!url.trim()) return;
    setFetching(true);
    await addVideo({ url: url.trim(), kind });
    setFetching(false);
    setUrl('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="New video">
      <div className="space-y-3">
        <Field label="YouTube URL (video or playlist)">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://youtube.com/watch?v=..." autoFocus />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as VideoKind)}>
            <option value="video">Single video</option>
            <option value="playlist">Playlist</option>
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!url.trim() || fetching}>
            {fetching ? 'Fetching thumbnail…' : 'Add video'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Web Links
// ---------------------------------------------------------------------------

function WebLinksGrid({ webLinks, highlightId, onEmptyAdd, onRead }: { webLinks: WebLink[]; onRead: (id: string) => void; highlightId: string | null; onEmptyAdd: () => void }) {
  const { removeWebLink, updateWebLink, pendingPreviewIds, savingArticleIds, saveArticle } = useWebLinksStore();
  const [editing, setEditing] = useState<WebLink | null>(null);

  useEffect(() => {
    if (highlightId) document.getElementById(`library-link-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightId, webLinks]);

  if (webLinks.length === 0) {
    return (
      <EmptyState
        icon={<Globe size={28} />}
        title="No web links yet"
        description="Save an article or page URL to explore later — a preview thumbnail is fetched automatically."
        action={
          <Button size="sm" onClick={onEmptyAdd}>
            <Plus size={14} /> New web link
          </Button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
      {webLinks.map((link) => {
        const fetching = pendingPreviewIds.has(link.id);
        let domain = link.url;
        try {
          domain = new URL(link.url).hostname.replace(/^www\./, '');
        } catch {
          // leave domain as the raw url if it doesn't parse
        }
        return (
          <Card
            key={link.id}
            id={`library-link-${link.id}`}
            className={clsx('group flex flex-col overflow-hidden transition-shadow', highlightId === link.id && 'ring-2 ring-accentLibrary')}
          >
            <button
              onClick={() => getApi().system.openExternal(link.url)}
              title="Open in browser"
              className="relative block aspect-video w-full overflow-hidden bg-background"
            >
              {link.previewImage ? (
                <img src={link.previewImage} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accentLibrary/25 to-transparent">
                  {link.favicon ? (
                    <img src={link.favicon} alt="" className="h-7 w-7" />
                  ) : (
                    <Globe size={22} className="text-accentLibrary" />
                  )}
                </div>
              )}
              {fetching && (
                <div className="absolute inset-x-0 bottom-0 bg-black/70 px-2 py-1 text-[10px] text-white">
                  Fetching preview…
                </div>
              )}
            </button>
            <div className="flex flex-1 flex-col gap-1.5 p-3">
              <div className="flex items-center gap-1.5">
                {link.favicon && <img src={link.favicon} alt="" className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate text-[11px] text-muted">{domain}</span>
              </div>
              <p className="line-clamp-2 text-sm font-medium leading-snug">{link.title}</p>
              <div className="flex flex-wrap gap-1.5">
                <select
                  value={link.status}
                  onChange={(e) => updateWebLink(link.id, { status: e.target.value as WebLinkStatus })}
                  className="w-fit rounded-md border border-border bg-background px-1.5 py-0.5 text-xs"
                >
                  <option value="to-explore">To explore</option>
                  <option value="explored">Explored</option>
                </select>
                <select
                  value={link.readLength}
                  onChange={(e) => updateWebLink(link.id, { readLength: e.target.value as WebLinkReadLength })}
                  className="w-fit rounded-md border border-border bg-background px-1.5 py-0.5 text-xs"
                >
                  <option value="short">Short read</option>
                  <option value="long">Long read</option>
                </select>
              </div>
              <TagList tags={link.tags} />
              {link.article ? (
                <Button size="sm" variant="outline" onClick={() => onRead(link.id)}>
                  <BookOpenText size={14} /> Read{link.minutes ? `, ${link.minutes} min` : ''}
                </Button>
              ) : (
                <button
                  onClick={async () => {
                    if (!(await saveArticle(link.id))) showToast("Couldn't find an article on that page to save.", { tone: 'error' });
                  }}
                  disabled={savingArticleIds.has(link.id)}
                  className="w-fit text-xs font-medium text-primary disabled:opacity-50"
                >
                  {savingArticleIds.has(link.id) ? 'Saving the text…' : 'Save text to read offline'}
                </button>
              )}
              <div className="mt-auto flex items-center justify-between pt-1">
                <span className="text-[11px] text-muted">{formatDate(link.createdAt)}</span>
                <div className="flex gap-2 text-muted opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                <button onClick={() => setEditing(link)} title="Edit" className="hover:text-foreground">
                  <Pencil size={13} />
                </button>
                <button onClick={() => removeWebLink(link.id)} title="Delete" className="hover:text-red-500">
                  <Trash2 size={13} />
                </button>
              </div>
              </div>
            </div>
          </Card>
        );
      })}
      {editing && <EditSavedDialog kind="webLink" item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function NewWebLinkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addWebLink } = useWebLinksStore();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [readLength, setReadLength] = useState<WebLinkReadLength>('short');
  const [fetching, setFetching] = useState(false);

  const submit = async () => {
    if (!url.trim()) return;
    setFetching(true);
    await addWebLink(url.trim(), title.trim(), notes.trim() || null, readLength);
    setFetching(false);
    setUrl('');
    setTitle('');
    setNotes('');
    setReadLength('short');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="New web link">
      <div className="space-y-3">
        <Field label="URL">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." autoFocus />
        </Field>
        <Field label="Title (optional — fetched automatically if left blank)">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Deep Work: a summary" />
        </Field>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why you saved this…" />
        </Field>
        <Field label="How long a read is this?">
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
            {(['short', 'long'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReadLength(r)}
                className={clsx(
                  'rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
                  readLength === r ? 'bg-surface text-accentLibrary shadow-sm' : 'text-muted hover:text-foreground'
                )}
              >
                {READ_LENGTH_LABEL[r]}
              </button>
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!url.trim() || fetching}>
            {fetching ? 'Fetching preview…' : 'Add web link'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
