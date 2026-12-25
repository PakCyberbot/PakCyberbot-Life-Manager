import { useMemo, useState, type ReactNode } from 'react';
import { Check, File, FolderOpen, Globe, Plus, Search } from 'lucide-react';
import clsx from 'clsx';
import { getApi } from '@life-manager/core';
import { formatDate, isPastEvent, relativeDayLabel, type MindMapRefType } from '@life-manager/shared';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/FormControls';
import { domainOf, LinkCard, REF_META, useLinkPreview, type LinkPreview, type MindMapRefData } from './mindmapRefs';

export interface PickedRef {
  refType: MindMapRefType;
  refId?: string;
  refParentId?: string;
  title: string;
  subtitle?: string;
  url?: string;
}

type Tab = 'web' | 'goals' | 'tasks' | 'library' | 'calendar' | 'files';

const TABS: { id: Tab; label: string }[] = [
  { id: 'web', label: 'Web link' },
  { id: 'goals', label: 'Goals' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'library', label: 'Library' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'files', label: 'Files' },
];

interface Row {
  key: string;
  ref: PickedRef;
  thumb?: string | null;
  indent?: boolean;
  section?: string;
}

/** "Add from your app": puts a live card for a goal, milestone, task, Library item, calendar event,
 * File Manager link, or local file/folder onto the map — or a web link card with a real fetched
 * preview. Stays open so several things can be added in a row; each lands slightly offset from the
 * last. */
export function MindMapInsertDialog({
  data,
  allowLocalPaths,
  onClose,
  onPickRef,
  onPickLink,
}: {
  data: MindMapRefData;
  allowLocalPaths: boolean;
  onClose: () => void;
  onPickRef: (ref: PickedRef) => void;
  onPickLink: (link: { url: string } & LinkPreview) => void;
}) {
  const [tab, setTab] = useState<Tab>('web');
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [urlInput, setUrlInput] = useState('');
  const { url, loading, preview } = useLinkPreview(urlInput);

  const markAdded = (key: string) => setAdded((prev) => new Set(prev).add(key));

  const rows = useMemo((): Row[] => {
    switch (tab) {
      case 'goals':
        return data.goals.flatMap((g): Row[] => [
          {
            key: `goal:${g.id}`,
            thumb: g.imageUrl,
            ref: { refType: 'goal', refId: g.id, title: g.title, subtitle: `${g.status} · ${g.progressPct}%` },
          },
          ...(data.milestonesByGoalId[g.id] ?? []).map(
            (m): Row => ({
              key: `milestone:${m.id}`,
              indent: true,
              ref: { refType: 'milestone', refId: m.id, refParentId: g.id, title: m.title, subtitle: `Milestone of ${g.title}` },
            })
          ),
        ]);
      case 'tasks':
        return data.tasks.map((t): Row => {
          const goal = t.linkedGoalId ? data.goals.find((g) => g.id === t.linkedGoalId) : null;
          return {
            key: `task:${t.id}`,
            ref: {
              refType: 'task',
              refId: t.id,
              title: t.title,
              subtitle: [t.status.replace('-', ' '), goal?.title ?? 'Quick task'].join(' · '),
            },
          };
        });
      case 'library':
        return [
          ...data.books.map((b): Row => ({
            key: `book:${b.id}`,
            section: 'Books',
            thumb: b.coverImage,
            ref: { refType: 'book', refId: b.id, title: b.title, subtitle: b.status.replace('-', ' ') },
          })),
          ...data.videos.map((v): Row => ({
            key: `video:${v.id}`,
            section: 'Videos',
            thumb: v.thumbnail,
            ref: { refType: 'video', refId: v.id, title: v.title, subtitle: v.status.replace('-', ' ') },
          })),
          ...data.webLinks.map((l): Row => ({
            key: `webLink:${l.id}`,
            section: 'Web links',
            thumb: l.previewImage,
            ref: { refType: 'webLink', refId: l.id, title: l.title, subtitle: domainOf(l.url) },
          })),
        ];
      case 'calendar': {
        const now = new Date();
        const sorted = [...data.events].sort((a, b) => {
          const pa = isPastEvent(a, now);
          const pb = isPastEvent(b, now);
          if (pa !== pb) return pa ? 1 : -1;
          const diff = new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
          return pa ? -diff : diff;
        });
        return sorted.map((e): Row => ({
          key: `event:${e.id}`,
          section: isPastEvent(e, now) ? 'Past' : 'Upcoming',
          ref: { refType: 'event', refId: e.id, title: e.title, subtitle: `${relativeDayLabel(e.startAt, now)} · ${formatDate(e.startAt)}` },
        }));
      }
      case 'files':
        return data.fileLinks.map((l): Row => {
          const category = data.fileCategories.find((c) => c.id === l.categoryId);
          return {
            key: `fileLink:${l.id}`,
            ref: { refType: 'fileLink', refId: l.id, title: l.label, subtitle: [category?.name, l.path].filter(Boolean).join(' · ') },
          };
        });
      default:
        return [];
    }
  }, [tab, data]);

  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => `${r.ref.title} ${r.ref.subtitle ?? ''}`.toLowerCase().includes(q)) : rows;

  const pickRow = (row: Row) => {
    onPickRef(row.ref);
    markAdded(row.key);
  };

  const browseLocal = async (kind: 'file' | 'folder') => {
    const picked = await getApi().dialog.pickFileOrFolder(kind);
    if (!picked) return;
    const hostname = await getApi().system.hostname();
    const name = picked.path.split(/[\\/]/).filter(Boolean).pop() ?? picked.path;
    onPickRef({ refType: 'localPath', refParentId: hostname, title: name, subtitle: picked.isFolder ? 'folder' : 'file', url: picked.path });
    markAdded(`local:${picked.path}`);
  };

  const addLink = () => {
    if (!url) return;
    onPickLink({ url, title: preview?.title ?? null, image: preview?.image ?? null, favicon: preview?.favicon ?? null });
    markAdded(`url:${url}`);
    setUrlInput('');
  };

  let lastSection: string | undefined;

  return (
    <Dialog open onClose={onClose} title="Add from your app" className="max-w-xl" savesAsYouGo>
      <div className="space-y-3">
        <div className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-background p-0.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={clsx(
                'shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === t.id ? 'bg-surface text-primary shadow-sm' : 'text-muted hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'web' ? (
          <div className="space-y-3">
            <Input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addLink()}
              placeholder="Paste a web page or YouTube link"
              autoFocus
            />
            {url ? (
              <div className="mx-auto max-w-xs">
                <LinkCard url={url} title={preview?.title} image={preview?.image} favicon={preview?.favicon} pending={loading} />
                {!loading && !preview && (
                  <p className="mt-1.5 text-center text-[11px] text-muted">No preview available — it'll be added as a plain link card.</p>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-2 rounded-lg bg-background px-3 py-2.5 text-xs text-muted">
                <Globe size={14} className="shrink-0" />
                A preview (title, image, site icon) is fetched from the page itself. You can also paste or drop a link straight onto the canvas.
              </p>
            )}
            <div className="flex justify-end">
              <Button size="sm" onClick={addLink} disabled={!url}>
                <Plus size={14} /> Add link card
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="!pl-8" />
            </div>

            {tab === 'files' && allowLocalPaths && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-3 py-2">
                <span className="text-xs text-muted">Or link something on this computer:</span>
                <Button variant="outline" size="sm" onClick={() => browseLocal('file')}>
                  <File size={13} /> File
                </Button>
                <Button variant="outline" size="sm" onClick={() => browseLocal('folder')}>
                  <FolderOpen size={13} /> Folder
                </Button>
              </div>
            )}

            <div className="max-h-[50vh] space-y-1 overflow-y-auto">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">{q ? 'Nothing matches.' : 'Nothing here yet.'}</p>
              ) : (
                filtered.map((row) => {
                  const header = row.section && row.section !== lastSection ? row.section : null;
                  lastSection = row.section;
                  return (
                    <div key={row.key}>
                      {header && <p className="px-1 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{header}</p>}
                      <PickRow row={row} added={added.has(row.key)} onPick={() => pickRow(row)} />
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        <div className="flex items-center justify-between border-t border-border pt-3">
          <p className="text-[11px] text-muted">{added.size > 0 ? `${added.size} added to the map` : 'Cards stay in sync with the real item.'}</p>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function PickRow({ row, added, onPick }: { row: Row; added: boolean; onPick: () => void }) {
  const meta = REF_META[row.ref.refType];
  const Icon = meta.icon;
  let thumb: ReactNode = (
    <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-background', meta.accent)}>
      <Icon size={16} />
    </span>
  );
  if (row.thumb) thumb = <img src={row.thumb} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />;
  return (
    <button
      type="button"
      onClick={onPick}
      className={clsx(
        'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-background',
        row.indent && 'pl-8'
      )}
    >
      {thumb}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{row.ref.title}</span>
        {row.ref.subtitle && <span className="block truncate text-[11px] capitalize text-muted">{row.ref.subtitle}</span>}
      </span>
      <span className={clsx('flex shrink-0 items-center gap-1 text-xs', added ? 'text-emerald-500' : 'text-muted')}>
        {added ? <Check size={14} /> : <Plus size={14} />}
        {added ? 'Added' : 'Add'}
      </span>
    </button>
  );
}
