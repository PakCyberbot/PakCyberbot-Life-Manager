import { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { AppWindow, Bookmark, BookmarkCheck, Copy, Highlighter, List, NotebookPen, RotateCw, Sparkles, StickyNote, X, ZoomIn, ZoomOut } from 'lucide-react';
import clsx from 'clsx';
import { showToast, useBooksStore, useHighlightsStore, useNotesStore } from '@life-manager/core';
import {
  HIGHLIGHT_COLORS,
  highlightsToText,
  joinRects,
  parseRects,
  turnRect,
  type Book,
  type Highlight,
  type HighlightColor,
  type PageRect,
} from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Dialog, useBackButton } from '../components/ui/Dialog';
import { Field, Textarea } from '../components/ui/FormControls';
import { PageNumberDial } from '../components/ui/PageNumberDial';
import { BookSummary } from './BookSummary';
import '../lib/pdfCover'; // points pdf.js at its worker

/** Pages drawn on each side of the current one. All of a long book at once would exhaust a phone. */
const RENDER_WINDOW = 2;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;
/** Pages stop growing with the window here, so a book isn't stretched across a wide screen. */
const MAX_PAGE_WIDTH = 900;
/** How long a page must stay on screen before the bookmark follows it. */
const SETTLE_MS = 3000;

type Rotation = 0 | 90 | 180 | 270;

export const HIGHLIGHT_CLASS: Record<HighlightColor, string> = {
  yellow: 'bg-yellow-300',
  green: 'bg-green-400',
  blue: 'bg-sky-400',
  pink: 'bg-pink-400',
};

interface Selected {
  parts: { page: number; text: string; rects: PageRect[] }[];
  /** Where to show the toolbar, in window pixels. */
  x: number;
  y: number;
}

/** Reads the current text selection, split by page. */
function readSelection(root: HTMLElement, rotation: Rotation): Selected | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const parts: Selected['parts'] = [];
  for (const layer of root.querySelectorAll<HTMLElement>('.pdf-text')) {
    if (!range.intersectsNode(layer)) continue;
    const own = range.cloneRange();
    if (!layer.contains(range.startContainer)) own.setStart(layer, 0);
    if (!layer.contains(range.endContainer)) own.setEnd(layer, layer.childNodes.length);
    const box = layer.parentElement!.getBoundingClientRect();
    const words = own.cloneContents();
    words.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    const text = (words.textContent ?? '').replace(/\s+/g, ' ').trim();
    const rects = [...own.getClientRects()]
      .map((r) => ({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height }))
      .map((r) => turnRect(r, 360 - rotation));
    if (text) parts.push({ page: Number(layer.parentElement!.dataset.page), text, rects: joinRects(rects) });
  }
  const at = range.getBoundingClientRect();
  return parts.length ? { parts, x: at.left + at.width / 2, y: at.bottom } : null;
}

/** The in-app PDF reader of both apps.
 *
 * `followBookmark` moves the bookmark along with reading. The phone leaves it off: a stray swipe
 * once moved a real bookmark there, so it only ever moves when asked. */
export function PdfReader({
  book,
  load,
  onClose,
  followBookmark = false,
  onOpenWindow,
}: {
  book: Book;
  load: () => Promise<Uint8Array>;
  onClose: () => void;
  followBookmark?: boolean;
  /** Opens the book in a plain PDF window instead, which can search and print. */
  onOpenWindow?: () => void;
}) {
  const { updateBook, readTo } = useBooksStore();
  const { items: allHighlights, loaded: highlightsLoaded, fetch: fetchHighlights, add: addHighlight } = useHighlightsStore();
  const highlights = useMemo(() => allHighlights.filter((h) => h.bookId === book.id), [allHighlights, book.id]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  // The scrolling area only appears once the document is open, after the first effects have run.
  // Effects that need it depend on this, or they would never attach.
  const [containerReady, setContainerReady] = useState(false);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const hasScrolledToBookmark = useRef(false);
  /** Set before a zoom, turn or resize, so the current page is brought back into place after it. */
  const shouldRecenterRef = useRef(false);

  const start = Math.max(1, book.bookmarkPage || 1);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const numPages = pdf?.numPages ?? 0;
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null);
  const [currentPage, setCurrentPage] = useState(start);
  const [savedBookmark, setSavedBookmark] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'pages' | 'highlights' | null>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [rotation, setRotation] = useState<Rotation>(0);
  const [askOnClose, setAskOnClose] = useState(false);
  /** While two fingers are down the page is only stretched; it is redrawn sharply when they lift. */
  const [pinchScale, setPinchScale] = useState(1);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [editing, setEditing] = useState<Highlight | null>(null);
  const [summarising, setSummarising] = useState(false);

  useEffect(() => {
    if (!highlightsLoaded) void fetchHighlights();
  }, [highlightsLoaded, fetchHighlights]);

  useEffect(() => {
    let task: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    let cancelled = false;
    (async () => {
      try {
        const data = await load();
        if (cancelled) return;
        task = pdfjsLib.getDocument({ data });
        const doc = await task.promise;
        if (cancelled) return;
        setPdf(doc);
        if (book.pageCount !== doc.numPages) void updateBook(book.id, { pageCount: doc.numPages });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  // Page size: worked out again after a zoom or a turn, and whenever the area's width changes,
  // which is also how turning the phone is noticed.
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    const measure = async () => {
      const page = await pdf.getPage(1);
      if (cancelled) return;
      const width = Math.min(MAX_PAGE_WIDTH, containerRef.current?.clientWidth || 360) * zoom;
      const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
      setPageSize({ width, height: (width * base.height) / base.width });
    };
    void measure();
    const el = containerRef.current;
    if (!el) return () => void (cancelled = true);
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - lastWidth) < 1) return;
      lastWidth = el.clientWidth;
      shouldRecenterRef.current = true;
      void measure();
    });
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [pdf, zoom, rotation, containerReady]);

  const changeZoom = (next: number) => {
    shouldRecenterRef.current = true;
    setZoom(Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) * 100) / 100);
  };

  // Pinching, and Ctrl with the wheel. Attached by hand because React's own touch and wheel
  // handlers can't stop the page from scrolling underneath.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let startDistance = 0;
    let live = 1;
    const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) startDistance = distance(e.touches);
    };
    const onMove = (e: TouchEvent) => {
      if (!startDistance || e.touches.length !== 2) return;
      e.preventDefault();
      live = distance(e.touches) / startDistance;
      setPinchScale(live);
    };
    const onEnd = () => {
      if (!startDistance) return;
      if (live !== 1) changeZoom(zoomRef.current * live);
      startDistance = 0;
      live = 1;
      setPinchScale(1);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      changeZoom(zoomRef.current - Math.sign(e.deltaY) * 0.1);
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [containerReady]);

  // Open at the bookmark, once every page has its real height.
  useEffect(() => {
    if (!pageSize || !numPages) return;
    if (!hasScrolledToBookmark.current) {
      hasScrolledToBookmark.current = true;
      const target = Math.min(numPages, start);
      setCurrentPage(target);
      if (target > 1) requestAnimationFrame(() => pageRefs.current.get(target)?.scrollIntoView({ block: 'start' }));
    } else if (shouldRecenterRef.current) {
      shouldRecenterRef.current = false;
      requestAnimationFrame(() => pageRefs.current.get(currentPage)?.scrollIntoView({ block: 'start' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSize, numPages]);

  // The page with the most of itself on screen is the current one.
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !pageSize || !numPages) return;
    const visible = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(Number((entry.target as HTMLElement).dataset.page), entry.isIntersecting ? entry.intersectionRect.height : 0);
        const best = [...visible].reduce((a, b) => (b[1] > a[1] ? b : a));
        if (best[1] > 0) setCurrentPage(best[0]);
      },
      { root, threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] }
    );
    for (const el of pageRefs.current.values()) observer.observe(el);
    return () => observer.disconnect();
  }, [pageSize, numPages, containerReady]);

  const saveBookmark = async (page: number) => {
    setSavedBookmark(page);
    await readTo(book.id, page);
  };

  // While the document is still opening, page 1 would look like the current page.
  const followRef = useRef({ page: start, saved: start });
  followRef.current = { page: currentPage, saved: savedBookmark };
  useEffect(() => {
    if (!followBookmark || !pdf || currentPage === savedBookmark) return;
    const timer = setTimeout(() => void saveBookmark(currentPage), SETTLE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, savedBookmark, pdf, followBookmark]);

  const close = async (bookmark: boolean) => {
    if (bookmark && pdf) await saveBookmark(followRef.current.page);
    onClose();
  };
  const requestClose = () => {
    if (askOnClose) onClose();
    else if (!pdf || currentPage === savedBookmark) onClose();
    else if (followBookmark) void close(true);
    else setAskOnClose(true);
  };
  useBackButton(requestClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role=dialog]')) return;
      if (selected) window.getSelection()?.removeAllRanges();
      else requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The toolbar appears once the selection stops changing, on a phone after the handles are let go.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setSelected(containerRef.current ? readSelection(containerRef.current, rotation) : null), 250);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [rotation]);

  const highlight = async (color: HighlightColor, withNote: boolean) => {
    if (!selected) return;
    let first: Highlight | null = null;
    for (const part of selected.parts) {
      const row = await addHighlight({ bookId: book.id, page: part.page, text: part.text, note: null, color, rects: JSON.stringify(part.rects) });
      first ??= row;
    }
    window.getSelection()?.removeAllRanges();
    setSelected(null);
    if (withNote) setEditing(first);
  };

  const noteOnPage = async () => setEditing(await addHighlight({ bookId: book.id, page: currentPage, text: '', note: null, color: 'yellow', rects: '[]' }));

  const jumpToPage = (page: number) => {
    setCurrentPage(page);
    pageRefs.current.get(page)?.scrollIntoView({ block: 'start' });
  };

  const tool = 'rounded-lg p-2 hover:bg-background hover:text-foreground disabled:opacity-30';
  const bookmarked = currentPage === savedBookmark;

  return (
    <div className="fixed inset-0 z-50 !m-0 flex flex-col bg-background pt-[env(safe-area-inset-top)]">
      <div className="flex items-center gap-1 border-b border-border bg-surface px-2 py-1 text-muted">
        <button onClick={requestClose} aria-label="Close" title="Close" className={tool}>
          <X size={18} />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{book.title}</p>
        {onOpenWindow && (
          <button onClick={onOpenWindow} title="Open in a plain window, to search or print" aria-label="Open in a plain window" className={tool}>
            <AppWindow size={17} />
          </button>
        )}
        <button onClick={() => setSummarising(true)} disabled={!pdf} title="Summarise a chapter" aria-label="Summarise a chapter" className={tool}>
          <Sparkles size={17} />
        </button>
        <button onClick={() => setPanel(panel === 'highlights' ? null : 'highlights')} disabled={!pdf} title="Highlights and notes" aria-label="Highlights and notes" className={clsx(tool, panel === 'highlights' && 'text-primary')}>
          <Highlighter size={17} />
        </button>
        <button onClick={() => setPanel(panel === 'pages' ? null : 'pages')} disabled={!pdf} title="Jump to page" aria-label="Jump to page" className={clsx(tool, panel === 'pages' && 'text-primary')}>
          <List size={18} />
        </button>
      </div>

      {pdf && (
        <div className="flex items-center gap-1 border-b border-border bg-surface px-2 py-1 text-muted">
          <button
            onClick={() => void saveBookmark(currentPage)}
            title={bookmarked ? `Bookmarked here (page ${savedBookmark})` : `Bookmark page ${currentPage}`}
            className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs hover:bg-background hover:text-foreground"
          >
            {bookmarked ? <BookmarkCheck size={16} className="text-primary" /> : <Bookmark size={16} />}
            Page {savedBookmark}
          </button>
          <button onClick={() => void noteOnPage()} title="Add a note to this page" aria-label="Add a note to this page" className={tool}>
            <StickyNote size={16} />
          </button>
          <div className="ml-auto flex shrink-0 items-center">
            <button onClick={() => changeZoom(zoom - ZOOM_STEP)} disabled={zoom <= MIN_ZOOM} title="Zoom out" aria-label="Zoom out" className={tool}>
              <ZoomOut size={16} />
            </button>
            <span className="w-10 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button onClick={() => changeZoom(zoom + ZOOM_STEP)} disabled={zoom >= MAX_ZOOM} title="Zoom in" aria-label="Zoom in" className={tool}>
              <ZoomIn size={16} />
            </button>
            <button
              onClick={() => {
                shouldRecenterRef.current = true;
                setRotation((r) => ((r + 90) % 360) as Rotation);
              }}
              title="Turn the page"
              aria-label="Turn the page"
              className={tool}
            >
              <RotateCw size={16} />
            </button>
          </div>
        </div>
      )}

      {!pdf && <div className={clsx('flex flex-1 items-center justify-center px-8 text-center text-sm', error ? 'text-red-500' : 'text-muted')}>{error ?? 'Opening…'}</div>}

      {pdf && pageSize && (
        <div className="relative flex min-h-0 flex-1">
          <div
            ref={(el) => {
              containerRef.current = el;
              setContainerReady(!!el);
            }}
            tabIndex={-1}
            className="h-full min-w-0 flex-1 overflow-auto outline-none"
          >
            <div style={{ transform: pinchScale !== 1 ? `scale(${pinchScale})` : undefined, transformOrigin: 'center top' }}>
              {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => (
                <div
                  key={n}
                  data-page={n}
                  ref={(el) => {
                    if (el) pageRefs.current.set(n, el);
                    else pageRefs.current.delete(n);
                  }}
                  style={{ height: pageSize.height, width: pageSize.width }}
                  className="relative mx-auto mb-2 bg-white"
                >
                  {Math.abs(n - currentPage) <= RENDER_WINDOW && (
                    // A new canvas for every size: pdf.js can't draw on one whose last drawing is still stopping.
                    <PdfPage key={`${rotation}-${Math.round(pageSize.width)}`} pdf={pdf} pageNumber={n} width={pageSize.width} rotation={rotation} />
                  )}
                  {highlights
                    .filter((h) => h.page === n)
                    .flatMap((h) =>
                      parseRects(h.rects).map((rect, i) => {
                        const r = turnRect(rect, rotation);
                        return (
                          <button
                            key={`${h.id}-${i}`}
                            data-highlight={h.id}
                            onClick={() => setEditing(h)}
                            title={h.note || 'Highlight'}
                            aria-label={`Highlight: ${h.text}`}
                            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                            className={clsx('absolute z-[3] opacity-40 mix-blend-multiply', HIGHLIGHT_CLASS[h.color] ?? HIGHLIGHT_CLASS.yellow)}
                          />
                        );
                      })
                    )}
                </div>
              ))}
            </div>
          </div>

          <span className="pointer-events-none absolute bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">
            {currentPage} / {numPages}
          </span>

          {panel === 'pages' && (
            <div className="absolute inset-y-0 right-0 z-10 flex items-center rounded-l-2xl bg-surface/95 px-2 shadow-xl">
              <PageNumberDial totalPages={numPages} page={currentPage} onChange={jumpToPage} />
            </div>
          )}
          {panel === 'highlights' && <HighlightsPanel book={book} highlights={highlights} onOpen={(h) => jumpToPage(h.page)} onEdit={setEditing} />}
        </div>
      )}

      {selected && !editing && (
        <div
          style={{ left: Math.min(window.innerWidth - 130, Math.max(130, selected.x)), top: Math.min(window.innerHeight - 60, selected.y + 10) }}
          // Keeps the selection while its buttons are pressed.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="animate-pop fixed z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-surface p-1.5 shadow-xl"
        >
          {HIGHLIGHT_COLORS.map((c) => (
            <button key={c} onClick={() => void highlight(c, false)} title={`Highlight in ${c}`} aria-label={`Highlight in ${c}`} className="p-1.5">
              <span className={clsx('block h-5 w-5 rounded-full', HIGHLIGHT_CLASS[c])} />
            </button>
          ))}
          <button onClick={() => void highlight('yellow', true)} title="Highlight with a note" aria-label="Highlight with a note" className={clsx(tool, 'text-muted')}>
            <NotebookPen size={16} />
          </button>
          <button
            onClick={() => {
              void navigator.clipboard.writeText(selected.parts.map((p) => p.text).join('\n'));
              window.getSelection()?.removeAllRanges();
              showToast('Copied.', { tone: 'success' });
            }}
            title="Copy"
            aria-label="Copy"
            className={clsx(tool, 'text-muted')}
          >
            <Copy size={16} />
          </button>
        </div>
      )}

      {editing && <HighlightDialog highlight={editing} onClose={() => setEditing(null)} />}

      {summarising && pdf && <BookSummary book={book} pdf={pdf} page={currentPage} onClose={() => setSummarising(false)} />}

      {askOnClose && (
        <Dialog open onClose={() => setAskOnClose(false)} title={`Bookmark page ${currentPage}?`} className="max-w-xs">
          <p className="text-sm text-muted">Your bookmark is on page {savedBookmark}.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              No, just close
            </Button>
            <Button size="sm" onClick={() => void close(true)}>
              Yes, bookmark
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function HighlightsPanel({ book, highlights, onOpen, onEdit }: { book: Book; highlights: Highlight[]; onOpen: (h: Highlight) => void; onEdit: (h: Highlight) => void }) {
  const sorted = [...highlights].sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt));
  const asText = () => highlightsToText(book.title, highlights);
  return (
    <aside className="absolute inset-y-0 right-0 z-10 flex w-80 max-w-[85vw] flex-col border-l border-border bg-surface shadow-xl md:static md:shadow-none">
      <p className="px-4 pb-2 pt-3 text-sm font-medium">Highlights and notes</p>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2">
        {sorted.length === 0 && <p className="px-2 text-xs text-muted">Select some text on a page to highlight it or add a note.</p>}
        {sorted.map((h) => (
          <div key={h.id} className="flex items-start gap-2 rounded-lg p-2 hover:bg-background">
            <button onClick={() => onOpen(h)} className="flex min-w-0 flex-1 gap-2 text-left">
              <span className={clsx('w-1 shrink-0 self-stretch rounded-full', HIGHLIGHT_CLASS[h.color] ?? HIGHLIGHT_CLASS.yellow)} />
              <span className="min-w-0 text-xs">
                {h.text && <span className="line-clamp-3">{h.text}</span>}
                {h.note && <span className="mt-0.5 block whitespace-pre-wrap text-muted">{h.note}</span>}
                <span className="mt-0.5 block text-muted">Page {h.page}</span>
              </span>
            </button>
            <button onClick={() => onEdit(h)} title="Edit" aria-label="Edit" className="shrink-0 p-1 text-muted hover:text-foreground">
              <NotebookPen size={14} />
            </button>
          </div>
        ))}
      </div>
      {sorted.length > 0 && (
        <div className="flex gap-2 border-t border-border p-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void navigator.clipboard.writeText(asText());
              showToast('All highlights copied.', { tone: 'success' });
            }}
          >
            Copy all
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await useNotesStore.getState().add({ title: `${book.title}: highlights`, body: asText(), links: '[]', pinned: 0 });
              showToast('Saved in Notes.', { tone: 'success' });
            }}
          >
            Save as a note
          </Button>
        </div>
      )}
    </aside>
  );
}

function HighlightDialog({ highlight, onClose }: { highlight: Highlight; onClose: () => void }) {
  const { update, remove } = useHighlightsStore();
  const [note, setNote] = useState(highlight.note ?? '');
  const [color, setColor] = useState(highlight.color);
  const save = async () => {
    // A page note left empty was never written.
    if (!highlight.text && !note.trim()) await remove(highlight.id);
    else await update(highlight.id, { note: note.trim() || null, color });
    onClose();
  };
  return (
    <Dialog open onClose={() => (highlight.text || highlight.note ? onClose() : void save())} title={`Page ${highlight.page}`}>
      <div className="space-y-3">
        {highlight.text && <p className="max-h-40 overflow-y-auto border-l-2 border-border pl-3 text-sm text-muted">{highlight.text}</p>}
        <Field label="Note">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} autoFocus rows={4} />
        </Field>
        {highlight.text && (
          <div className="flex gap-1">
            {HIGHLIGHT_COLORS.map((c) => (
              <button key={c} onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c} className="p-1">
                <span className={clsx('block h-6 w-6 rounded-full', HIGHLIGHT_CLASS[c], color === c && 'ring-2 ring-foreground ring-offset-2 ring-offset-surface')} />
              </button>
            ))}
          </div>
        )}
        <div className="flex justify-between gap-2 pt-2">
          <Button
            variant="ghost"
            onClick={() => {
              void remove(highlight.id);
              onClose();
            }}
          >
            Delete
          </Button>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </div>
    </Dialog>
  );
}

/** One page: its picture, and on top the same words as invisible text that can be selected. */
function PdfPage({ pdf, pageNumber, width, rotation }: { pdf: PDFDocumentProxy; pageNumber: number; width: number; rotation: Rotation }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | null = null;
    let text: pdfjsLib.TextLayer | null = null;
    (async () => {
      const page = await pdf.getPage(pageNumber);
      const canvas = canvasRef.current;
      const layer = textRef.current;
      const ctx = canvas?.getContext('2d');
      if (cancelled || !canvas || !layer || !ctx) return;
      const turn = (page.rotate + rotation) % 360;
      const scale = width / page.getViewport({ scale: 1, rotation: turn }).width;
      // Drawn at the screen's real density, or text looks blurry on any phone.
      const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1), rotation: turn });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      try {
        task = page.render({ canvasContext: ctx, viewport });
        await task.promise;
        if (cancelled) return;
        layer.style.setProperty('--scale-factor', String(scale));
        text = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: page.getViewport({ scale, rotation: turn }) });
        await text.render();
      } catch {
        // Stopped because the page left the screen.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      text?.cancel();
    };
  }, [pdf, pageNumber, width, rotation]);

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div ref={textRef} className="pdf-text" />
    </>
  );
}
