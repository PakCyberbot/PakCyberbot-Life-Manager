import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  File,
  Flag,
  FolderOpen,
  Globe,
  HardDrive,
  Link2,
  Play,
  Target,
  Youtube,
} from 'lucide-react';
import clsx from 'clsx';
import {
  getApi,
  useBooksStore,
  useCalendarStore,
  useFileManagerStore,
  useGoalsStore,
  useMilestonesStore,
  pathHere,
  useLocalPathsStore,
  useTasksStore,
  useVideosStore,
  useWebLinksStore,
} from '@life-manager/core';
import { formatDate, nextOccurrence, occurrenceTimeLabel, relativeDayLabel, toLocalDateKey, type MindMapNode, type MindMapRefType } from '@life-manager/shared';
import { ProgressBar } from '../ui/ProgressBar';
import { prepareImage } from './mindmapGeometry';

// Mind maps can hold live cards for things that live elsewhere in the app (goals, milestones,
// tasks, Library items, File Manager links, calendar events, a local file/folder) and web-page
// link cards with a real fetched preview. A `ref` node stores only refType/refId plus a text
// snapshot — every render resolves it against the live stores, so a card always shows the item's
// current title/status/progress/cover, and Library images aren't duplicated into the map. The
// snapshot is only shown when the live item can't be found (deleted, or not loaded/synced yet).

export const REF_META: Record<MindMapRefType, { label: string; icon: typeof Target; accent: string }> = {
  goal: { label: 'Goal', icon: Target, accent: 'text-accentGoals' },
  milestone: { label: 'Milestone', icon: Flag, accent: 'text-accentGoals' },
  task: { label: 'Task', icon: CheckSquare, accent: 'text-accentGoals' },
  book: { label: 'Book', icon: BookOpen, accent: 'text-accentLibrary' },
  video: { label: 'Video', icon: Play, accent: 'text-accentLibrary' },
  webLink: { label: 'Saved link', icon: Link2, accent: 'text-accentLibrary' },
  fileLink: { label: 'File Manager', icon: FolderOpen, accent: 'text-accentTasks' },
  localPath: { label: 'On this computer', icon: HardDrive, accent: 'text-accentTasks' },
  event: { label: 'Event', icon: CalendarDays, accent: 'text-accentCalendar' },
};

export interface ResolvedRef {
  title: string;
  subtitle?: string;
  image?: string | null;
  progress?: number;
  done?: boolean;
  /** The item no longer exists (deleted) — the card falls back to its saved snapshot. */
  missing: boolean;
  /** Exists, but can't be opened from this device (a File Manager/local path from another computer). */
  unavailableHere?: string;
  /** File Manager / local path: whether it's a folder (vs a file). */
  isFolder?: boolean;
}

/** Live store data every ref card resolves against. Stores are loaded lazily — only the ones a
 * map's own ref types (or the open picker, `loadAll`) actually need. */
export function useMindMapRefData(types: ReadonlySet<MindMapRefType>, loadAll: boolean) {
  const goals = useGoalsStore((s) => s.goals);
  const goalsLoaded = useGoalsStore((s) => s.loaded);
  const milestonesByGoalId = useMilestonesStore((s) => s.byGoalId);
  const tasks = useTasksStore((s) => s.tasks);
  const tasksLoaded = useTasksStore((s) => s.loaded);
  const books = useBooksStore((s) => s.books);
  const booksLoaded = useBooksStore((s) => s.loaded);
  const videos = useVideosStore((s) => s.videos);
  const videosLoaded = useVideosStore((s) => s.loaded);
  const webLinks = useWebLinksStore((s) => s.webLinks);
  const webLinksLoaded = useWebLinksStore((s) => s.loaded);
  const fileLinks = useFileManagerStore((s) => s.links);
  const fileCategories = useFileManagerStore((s) => s.categories);
  const hostname = useFileManagerStore((s) => s.hostname);
  const filesLoaded = useFileManagerStore((s) => s.loaded);
  const foundPaths = useLocalPathsStore((s) => s.found);
  const events = useCalendarStore((s) => s.events);
  const eventsLoaded = useCalendarStore((s) => s.loaded);

  const typesKey = [...types].sort().join(',');

  useEffect(() => {
    const need = (...ts: MindMapRefType[]) => loadAll || ts.some((t) => types.has(t));
    if (need('goal', 'milestone', 'task') && !useGoalsStore.getState().loaded) void useGoalsStore.getState().fetchGoals();
    if (need('task') && !useTasksStore.getState().loaded) void useTasksStore.getState().fetchTasks();
    if (need('book') && !useBooksStore.getState().loaded) void useBooksStore.getState().fetchBooks();
    if (need('video') && !useVideosStore.getState().loaded) void useVideosStore.getState().fetchVideos();
    if (need('webLink') && !useWebLinksStore.getState().loaded) void useWebLinksStore.getState().fetchWebLinks();
    if (need('fileLink', 'localPath') && !useFileManagerStore.getState().loaded) void useFileManagerStore.getState().fetchAll();
    if (need('event') && !useCalendarStore.getState().loaded) void useCalendarStore.getState().fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typesKey, loadAll]);

  // Milestones load per goal — fetch every goal's when they might be needed (picker open, or any
  // milestone/task ref on the map).
  useEffect(() => {
    if (!(loadAll || types.has('milestone'))) return;
    const loadedIds = useMilestonesStore.getState().byGoalId;
    for (const g of goals) if (!(g.id in loadedIds)) void useMilestonesStore.getState().fetchForGoal(g.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, typesKey, loadAll]);

  return useMemo(
    () => ({
      goals,
      goalsLoaded,
      milestonesByGoalId,
      tasks,
      tasksLoaded,
      books,
      booksLoaded,
      videos,
      videosLoaded,
      webLinks,
      webLinksLoaded,
      fileLinks,
      fileCategories,
      hostname,
      filesLoaded,
      foundPaths,
      events,
      eventsLoaded,
    }),
    [goals, goalsLoaded, milestonesByGoalId, tasks, tasksLoaded, books, booksLoaded, videos, videosLoaded, webLinks, webLinksLoaded, fileLinks, fileCategories, hostname, filesLoaded, foundPaths, events, eventsLoaded]
  );
}

export type MindMapRefData = ReturnType<typeof useMindMapRefData>;

export function domainOf(url: string | undefined | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function resolveRef(node: MindMapNode, data: MindMapRefData): ResolvedRef {
  const snapshot = (loaded: boolean): ResolvedRef => ({ title: node.text || REF_META[node.refType ?? 'goal'].label, subtitle: node.subtitle, missing: loaded });
  const id = node.refId;

  switch (node.refType) {
    case 'goal': {
      const g = data.goals.find((x) => x.id === id);
      if (!g) return snapshot(data.goalsLoaded);
      return {
        title: g.title,
        subtitle: [g.status, g.targetDate ? `target ${formatDate(g.targetDate)}` : null].filter(Boolean).join(' · '),
        image: g.imageUrl,
        progress: g.progressPct,
        done: g.status === 'completed',
        missing: false,
      };
    }
    case 'milestone': {
      const list = data.milestonesByGoalId[node.refParentId ?? ''];
      const m = list?.find((x) => x.id === id);
      if (!m) return snapshot(!!list);
      const goal = data.goals.find((g) => g.id === m.goalId);
      return {
        title: m.title,
        subtitle: [goal ? `Milestone of ${goal.title}` : null, m.dueDate ? `due ${formatDate(m.dueDate)}` : null].filter(Boolean).join(' · '),
        done: !!m.completed,
        missing: false,
      };
    }
    case 'task': {
      const t = data.tasks.find((x) => x.id === id);
      if (!t) return snapshot(data.tasksLoaded);
      const goal = t.linkedGoalId ? data.goals.find((g) => g.id === t.linkedGoalId) : null;
      return {
        title: t.title,
        subtitle: [t.status.replace('-', ' '), t.dueDate ? `due ${formatDate(t.dueDate)}` : null, goal ? goal.title : 'Quick task']
          .filter(Boolean)
          .join(' · '),
        done: t.status === 'done',
        missing: false,
      };
    }
    case 'book': {
      const b = data.books.find((x) => x.id === id);
      if (!b) return snapshot(data.booksLoaded);
      return {
        title: b.title,
        subtitle: [b.status.replace('-', ' '), b.filePath ? `page ${b.bookmarkPage}` : null].filter(Boolean).join(' · '),
        image: b.coverImage,
        done: b.status === 'finished',
        missing: false,
      };
    }
    case 'video': {
      const v = data.videos.find((x) => x.id === id);
      if (!v) return snapshot(data.videosLoaded);
      return { title: v.title, subtitle: [v.kind, v.status.replace('-', ' ')].join(' · '), image: v.thumbnail, done: v.status === 'watched', missing: false };
    }
    case 'webLink': {
      const l = data.webLinks.find((x) => x.id === id);
      if (!l) return snapshot(data.webLinksLoaded);
      return {
        title: l.title,
        subtitle: [domainOf(l.url), l.readLength === 'long' ? 'long read' : 'short read'].join(' · '),
        image: l.previewImage,
        done: l.status === 'explored',
        missing: false,
      };
    }
    case 'fileLink': {
      const l = data.fileLinks.find((x) => x.id === id);
      if (!l) return snapshot(data.filesLoaded);
      const category = data.fileCategories.find((c) => c.id === l.categoryId);
      return {
        title: l.label,
        subtitle: [category?.name, l.path].filter(Boolean).join(' · '),
        isFolder: !!l.isFolder,
        unavailableHere: data.hostname && !pathHere(l.path, l.hostname, data.hostname, data.foundPaths) ? `Only opens on ${l.hostname}` : undefined,
        missing: false,
      };
    }
    case 'localPath':
      return {
        title: node.text || baseName(node.url ?? ''),
        subtitle: node.url,
        isFolder: node.subtitle === 'folder',
        unavailableHere: data.hostname && !pathHere(node.url, node.refParentId, data.hostname, data.foundPaths) ? `Only opens on ${node.refParentId}` : undefined,
        missing: false,
      };
    case 'event': {
      const e = data.events.find((x) => x.id === id);
      if (!e) return snapshot(data.eventsLoaded);
      const now = new Date();
      const next = nextOccurrence(e, now);
      const when = next ? `${relativeDayLabel(toLocalDateKey(next.start), now)} · ${occurrenceTimeLabel(next)}` : formatDate(e.startAt);
      return { title: e.title, subtitle: when, done: !next, missing: false };
    }
    default:
      return snapshot(false);
  }
}

// --- Cards ---------------------------------------------------------------------------------------

/** `fill`: the card is filling a fixed-height node (the user resized its height) — it stretches to
 * that height, with the image taking whatever room the text doesn't need. Without it the card is
 * its natural content height. */
export function RefCard({ node, resolved, fill }: { node: MindMapNode; resolved: ResolvedRef; fill?: boolean }) {
  const type = node.refType ?? 'goal';
  const meta = REF_META[type];
  const Icon = type === 'fileLink' || type === 'localPath' ? (resolved.isFolder ? FolderOpen : File) : meta.icon;
  return (
    <div className={clsx('w-full overflow-hidden rounded-xl border border-border bg-surface shadow-sm', fill && 'flex h-full flex-col')}>
      {resolved.image && (
        <img
          src={resolved.image}
          alt=""
          draggable={false}
          className={clsx('pointer-events-none w-full object-cover', fill ? 'min-h-0 flex-1' : 'h-28')}
        />
      )}
      <div className={clsx('space-y-1 p-2.5 text-left', fill && (resolved.image ? 'shrink-0' : 'min-h-0 flex-1 overflow-hidden'))}>
        <div className={clsx('flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide', meta.accent)}>
          <Icon size={12} />
          {meta.label}
          {resolved.done && <span className="ml-auto rounded-full bg-emerald-500/15 px-1.5 text-[10px] normal-case text-emerald-500">done</span>}
        </div>
        <p className={clsx('line-clamp-3 text-sm font-medium leading-snug text-foreground', resolved.done && 'text-muted line-through')}>
          {resolved.title}
        </p>
        {resolved.subtitle && <p className="line-clamp-2 break-words text-[11px] text-muted">{resolved.subtitle}</p>}
        {resolved.progress != null && (
          <div className="flex items-center gap-2 pt-0.5">
            <ProgressBar value={resolved.progress} toneClassName="bg-accentGoals" />
            <span className="text-[10px] tabular-nums text-muted">{resolved.progress}%</span>
          </div>
        )}
        {resolved.missing && <p className="text-[11px] text-red-500">No longer exists — showing the saved copy</p>}
        {resolved.unavailableHere && <p className="text-[11px] text-amber-500">{resolved.unavailableHere}</p>}
      </div>
    </div>
  );
}

export function isYouTubeUrl(url: string | undefined | null): boolean {
  const host = domainOf(url);
  return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';
}

export function LinkCard({
  url,
  title,
  image,
  favicon,
  pending,
  fill,
}: {
  url: string;
  title?: string | null;
  image?: string | null;
  favicon?: string | null;
  pending?: boolean;
  /** See RefCard's `fill`. */
  fill?: boolean;
}) {
  const youtube = isYouTubeUrl(url);
  return (
    <div className={clsx('w-full overflow-hidden rounded-xl border border-border bg-surface shadow-sm', fill && 'flex h-full flex-col')}>
      {image ? (
        <div className={clsx('relative', fill && 'min-h-0 flex-1')}>
          <img
            src={image}
            alt=""
            draggable={false}
            className={clsx('pointer-events-none w-full object-cover', fill ? 'h-full' : youtube ? 'aspect-video' : 'aspect-[1.91/1]')}
          />
          {youtube && (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-9 w-12 items-center justify-center rounded-xl bg-red-600/90 text-white shadow">
                <Play size={16} fill="currentColor" />
              </span>
            </span>
          )}
        </div>
      ) : pending ? (
        <div
          className={clsx(
            'flex w-full animate-pulse items-center justify-center bg-background text-[11px] text-muted',
            fill ? 'min-h-0 flex-1' : 'aspect-[1.91/1]'
          )}
        >
          Fetching preview…
        </div>
      ) : null}
      <div className={clsx('space-y-1 p-2.5 text-left', fill && (image || pending ? 'shrink-0' : 'min-h-0 flex-1 overflow-hidden'))}>
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          {favicon ? (
            <img src={favicon} alt="" className="h-3.5 w-3.5 shrink-0" />
          ) : youtube ? (
            <Youtube size={13} className="shrink-0 text-red-500" />
          ) : (
            <Globe size={12} className="shrink-0" />
          )}
          <span className="truncate">{domainOf(url)}</span>
        </div>
        <p className="line-clamp-3 break-words text-sm font-medium leading-snug text-foreground">{title || url}</p>
      </div>
    </div>
  );
}

// --- Web previews --------------------------------------------------------------------------------

export interface LinkPreview {
  title: string | null;
  image: string | null;
  favicon: string | null;
}

/** "example.com/page" → "https://example.com/page"; null for anything that isn't a plausible web
 * address (no dot in the host, unparseable, or a non-http scheme). */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.href;
  } catch {
    return null;
  }
}

const previewCache = new Map<string, Promise<LinkPreview | null>>();

/** One real fetch per URL per session (cached), via the same media.* APIs Library uses — YouTube
 * oEmbed for videos, the page's own og:title/og:image/favicon otherwise. The preview image is
 * downscaled before it's ever stored in a map (a site's og:image can be several MB). */
export function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  const cached = previewCache.get(url);
  if (cached) return cached;
  const promise = (async (): Promise<LinkPreview | null> => {
    try {
      let raw: LinkPreview | null;
      if (isYouTubeUrl(url)) {
        const yt = await getApi().media.fetchYouTubeThumbnail(url);
        raw = yt ? { title: yt.title, image: yt.thumbnail, favicon: null } : null;
      } else {
        raw = await getApi().media.fetchWebPreview(url);
      }
      if (!raw) return null;
      let image = raw.image;
      if (image) {
        try {
          image = (await prepareImage(image, 640)).src;
        } catch {
          image = null;
        }
      }
      return { title: raw.title, image, favicon: raw.favicon };
    } catch {
      return null;
    }
  })();
  previewCache.set(url, promise);
  promise.then((r) => {
    if (!r) previewCache.delete(url); // let a failed lookup be retried later
  });
  return promise;
}

/** Debounced live preview of whatever URL is being typed — used by the insert dialog's Web tab and
 * the details popup's link field. */
export function useLinkPreview(input: string) {
  const url = normalizeUrl(input);
  const [state, setState] = useState<{ url: string | null; loading: boolean; preview: LinkPreview | null }>({
    url: null,
    loading: false,
    preview: null,
  });

  useEffect(() => {
    if (!url) {
      setState({ url: null, loading: false, preview: null });
      return;
    }
    let cancelled = false;
    setState({ url, loading: true, preview: null });
    const timer = setTimeout(() => {
      void fetchLinkPreview(url).then((preview) => {
        if (!cancelled) setState({ url, loading: false, preview });
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [url]);

  return { url, loading: state.url === url && state.loading, preview: state.url === url ? state.preview : null };
}
