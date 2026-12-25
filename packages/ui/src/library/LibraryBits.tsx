import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Flame, Search, Shuffle, Target } from 'lucide-react';
import clsx from 'clsx';
import { useBooksStore, useReadingLogsStore, useSettingsStore, useVideosStore, useWebLinksStore } from '@life-manager/core';
import {
  arrangeLibrary,
  bookProgress,
  daysToFinish,
  EMPTY_LIBRARY_VIEW,
  pickCandidates,
  readingStats,
  splitTags,
  toLocalDateKey,
  type Book,
  type LibraryPick,
  type LibrarySort,
  type LibraryView,
  type Video,
  type WebLink,
} from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/FormControls';
import { ProgressBar } from '../components/ui/ProgressBar';

type Tab = 'books' | 'videos' | 'webLinks';

const STATUSES: Record<Tab, [string, string][]> = {
  books: [['to-read', 'To read'], ['reading', 'Reading'], ['finished', 'Finished']],
  videos: [['to-watch', 'To watch'], ['watching', 'Watching'], ['watched', 'Watched']],
  webLinks: [['to-explore', 'To explore'], ['explored', 'Explored']],
};

/** The search box, filters and order of one Library tab, and the items they leave. */
export function useLibraryView<T extends Book | Video | WebLink>(tab: Tab, items: T[]) {
  const [views, setViews] = useState<Partial<Record<Tab, LibraryView>>>({});
  const view = views[tab] ?? EMPTY_LIBRARY_VIEW;
  const change = (patch: Partial<LibraryView>) => setViews({ ...views, [tab]: { ...view, ...patch } });
  const tags = useMemo(() => [...new Set(items.flatMap((i) => splitTags(i.tags)))].sort((a, b) => a.localeCompare(b)), [items]);
  const shown = useMemo(() => arrangeLibrary(items, view), [items, view]);
  const filtered = !!view.query.trim() || view.status !== 'all' || view.tag !== 'all';
  const box = 'h-9 !py-1 !text-xs';
  const bar = items.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-40 flex-1 sm:max-w-xs">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input value={view.query} onChange={(e) => change({ query: e.target.value })} placeholder="Search" aria-label="Search the library" className="h-9 !pl-8" />
      </div>
      <div className="w-28">
        <Select value={view.status} onChange={(e) => change({ status: e.target.value })} aria-label="Status" className={box}>
          <option value="all">Any status</option>
          {STATUSES[tab].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {tags.length > 0 && (
        <div className="w-28">
          <Select value={view.tag} onChange={(e) => change({ tag: e.target.value })} aria-label="Tag" className={box}>
            <option value="all">Any tag</option>
            {tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </div>
      )}
      <div className="w-32">
        <Select value={view.sort} onChange={(e) => change({ sort: e.target.value as LibrarySort })} aria-label="Order" className={box}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="title">By title</option>
          {tab === 'books' && <option value="progress">Most read</option>}
        </Select>
      </div>
    </div>
  );
  return {
    shown,
    bar,
    nothingFound: filtered && shown.length === 0,
    clear: () => change({ query: '', status: 'all', tag: 'all' }),
  };
}

export function NothingFound({ onClear }: { onClear: () => void }) {
  return (
    <p className="py-10 text-center text-sm text-muted">
      Nothing matches.{' '}
      <button onClick={onClear} className="font-medium text-primary">
        Clear filters
      </button>
    </p>
  );
}

/** Comma-separated tags, with the ones already in use offered to tap. */
export function TagsField({ value, onChange }: { value: string; onChange: (tags: string) => void }) {
  const { books } = useBooksStore();
  const { videos } = useVideosStore();
  const { webLinks } = useWebLinksStore();
  const used = splitTags(value);
  const others = [...new Set([...books, ...videos, ...webLinks].flatMap((i) => splitTags(i.tags)))].filter((t) => !used.includes(t)).slice(0, 8);
  return (
    <Field label="Tags (separate with commas)">
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. security, focus" />
      {others.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {others.map((t) => (
            <button key={t} type="button" onClick={() => onChange([...used, t].join(', '))} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted hover:text-foreground">
              {t}
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}

export function TagList({ tags }: { tags?: string | null }) {
  const list = splitTags(tags);
  return list.length ? <p className="truncate text-[11px] text-muted">{list.map((t) => `#${t}`).join(' ')}</p> : null;
}

/** A page number saved when you finish typing, not at every digit. */
function PageInput({ value, max, onSave }: { value: number; max?: number | null; onSave: (page: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const save = () => {
    const page = Math.min(max || Infinity, Math.max(1, Math.round(Number(text)) || value));
    setText(String(page));
    if (page !== value) onSave(page);
  };
  return (
    <input
      inputMode="numeric"
      aria-label="Current page"
      value={text}
      onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className="h-6 w-11 rounded border border-border bg-background px-1 text-center text-xs"
    />
  );
}

export function useReadingPace(): number {
  const { items: logs } = useReadingLogsStore();
  return useMemo(() => readingStats(logs, [], toLocalDateKey(new Date())).pagesPerDay, [logs]);
}

/** Page, share read and days left. */
export function BookProgress({ book, pace }: { book: Book; pace: number }) {
  const { setBookmark } = useBooksStore();
  const share = bookProgress(book);
  const days = daysToFinish(book, pace);
  if (book.status === 'finished') return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 text-[11px] text-muted">
        <PageInput value={book.bookmarkPage} max={book.pageCount} onSave={(page) => void setBookmark(book.id, page)} />
        {book.pageCount ? <span>of {book.pageCount}</span> : <span>page</span>}
        {share !== null && share > 0 && <span className="ml-auto tabular-nums">{Math.round(share * 100)}%</span>}
      </div>
      {share !== null && share > 0 && <ProgressBar value={share * 100} />}
      {days !== null && <p className="text-[11px] text-muted">About {days === 1 ? 'a day' : `${days} days`} left</p>}
    </div>
  );
}

/** Today's pages, the usual pace and the year's goal. */
export function ReadingStrip() {
  const { books } = useBooksStore();
  const { items: logs, loaded, fetch } = useReadingLogsStore();
  const { prefs, setPref } = useSettingsStore();
  const [goalOpen, setGoalOpen] = useState(false);
  useEffect(() => {
    if (!loaded) void fetch();
  }, [loaded, fetch]);
  const stats = useMemo(() => readingStats(logs, books, toLocalDateKey(new Date())), [logs, books]);
  if (!books.length) return null;
  const goal = prefs.yearlyBooks;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm">
      <span className="flex items-center gap-1.5">
        <Flame size={15} className={stats.pagesToday ? 'text-orange-500' : 'text-muted'} />
        {stats.pagesToday ? `${stats.pagesToday} page${stats.pagesToday === 1 ? '' : 's'} today` : 'Nothing read today yet'}
      </span>
      {stats.pagesPerDay >= 0.5 && <span className="text-muted">Usually {Math.round(stats.pagesPerDay)} a day</span>}
      <button onClick={() => setGoalOpen(true)} className="ml-auto flex min-w-40 items-center gap-2 text-left hover:text-primary">
        <Target size={15} className="shrink-0 text-muted" />
        {goal ? (
          <span className="flex-1">
            {stats.finishedThisYear} of {goal} books this year
            <ProgressBar value={Math.min(100, (stats.finishedThisYear / goal) * 100)} />
          </span>
        ) : (
          'Set a yearly goal'
        )}
      </button>
      {goalOpen && <GoalDialog current={goal} onClose={() => setGoalOpen(false)} onSave={(n) => void setPref('yearlyBooks', n)} />}
    </div>
  );
}

function GoalDialog({ current, onClose, onSave }: { current: number; onClose: () => void; onSave: (books: number) => void }) {
  const [text, setText] = useState(String(current || 12));
  return (
    <Dialog open onClose={onClose} title="Books this year" className="max-w-xs">
      <Field label="How many do you want to finish?">
        <Input type="number" min={0} max={999} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </Field>
      <div className="flex justify-end gap-2 pt-4">
        {current > 0 && (
          <Button
            variant="ghost"
            onClick={() => {
              onSave(0);
              onClose();
            }}
          >
            Remove goal
          </Button>
        )}
        <Button
          onClick={() => {
            onSave(Math.min(999, Math.max(0, Math.round(Number(text)) || 0)));
            onClose();
          }}
        >
          Save
        </Button>
      </div>
    </Dialog>
  );
}

const TIMES = [5, 15, 30, 60];

/** "I have 15 minutes": one unfinished thing that fits. */
export function PickDialog({ onOpen, onClose }: { onOpen: (pick: LibraryPick) => void; onClose: () => void }) {
  const { books } = useBooksStore();
  const { videos } = useVideosStore();
  const { webLinks } = useWebLinksStore();
  const [minutes, setMinutes] = useState(15);
  /** Which of the fitting items is showing. The seed makes each visit start somewhere new. */
  const [turn, setTurn] = useState(0);
  const [seed] = useState(() => Math.random());
  const picks = useMemo(() => pickCandidates(minutes, { books, videos, webLinks }), [minutes, books, videos, webLinks]);
  const pick = picks.length ? picks[(Math.floor(seed * Math.min(3, picks.length)) + turn) % picks.length] : null;
  return (
    <Dialog open savesAsYouGo onClose={onClose} title="I have…" className="max-w-sm">
      <div className="flex gap-1.5">
        {TIMES.map((t) => (
          <button
            key={t}
            onClick={() => {
              setMinutes(t);
              setTurn(0);
            }}
            aria-pressed={minutes === t}
            className={clsx('flex-1 rounded-lg border py-2 text-sm font-medium', minutes === t ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted')}
          >
            {t === 60 ? '1 hour' : `${t} min`}
          </button>
        ))}
      </div>
      {pick ? (
        <div className="mt-4">
          <div className="flex items-center gap-3 rounded-xl border border-border p-3">
            {pick.image && <img src={pick.image} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0">
              <p className="line-clamp-2 text-sm font-medium">{pick.title}</p>
              <p className="mt-0.5 text-xs text-muted">{pick.why}</p>
            </div>
          </div>
          <div className="mt-4 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setTurn(turn + 1)} disabled={picks.length < 2}>
              <Shuffle size={14} /> Another
            </Button>
            <Button
              onClick={() => {
                onClose();
                onOpen(pick);
              }}
            >
              Open <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-6 text-center text-sm text-muted">Nothing unfinished fits in that time.</p>
      )}
    </Dialog>
  );
}
