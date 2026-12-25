import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BookOpen, CalendarDays, Eye, NotebookPen, Pencil, Pin, Plus, Search, Target, X, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { getApi, useBooksStore, useCalendarStore, useGoalsStore, useNotesStore, useUiFocusStore } from '@life-manager/core';
import { parseNoteLinks, type Note, type NoteLink, type NoteLinkType, type ToggleableSectionId } from '@life-manager/shared';
import { plainFirstLine, renderMindMapMarkdown } from '../components/mindmap/mindmapMarkdown';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog, useBackButton } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/FormControls';
import { useRemembered } from '../lib/useRemembered';
import { VaultView } from '../vault/VaultView';
import { Page, RowActions, Tabs, useSaveSoon } from './bits';

const LINK_ICON: Record<NoteLinkType, LucideIcon> = { goal: Target, book: BookOpen, event: CalendarDays, note: NotebookPen };

function useLinkTargets(): { type: NoteLinkType; id: string; title: string }[] {
  const { goals, loaded: g, fetchGoals } = useGoalsStore();
  const { books, loaded: b, fetchBooks } = useBooksStore();
  const { events, loaded: e, fetchEvents } = useCalendarStore();
  const notes = useNotesStore((s) => s.items);
  useEffect(() => {
    if (!g) void fetchGoals();
    if (!b) void fetchBooks();
    if (!e) void fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return useMemo(
    () => [
      ...goals.map((x) => ({ type: 'goal' as const, id: x.id, title: x.title })),
      ...books.map((x) => ({ type: 'book' as const, id: x.id, title: x.title })),
      ...events.map((x) => ({ type: 'event' as const, id: x.id, title: x.title })),
      ...notes.map((x) => ({ type: 'note' as const, id: x.id, title: x.title || 'Untitled note' })),
    ],
    [goals, books, events, notes]
  );
}

/** The user's own notes and, on the desktop, their Obsidian vault. */
export function NotesPage(props: { onBack?: () => void; onNavigate: (s: ToggleableSectionId) => void }) {
  const hasVault = !props.onBack && !!getApi().vault;
  const [tab, setTab] = useRemembered<'mine' | 'vault'>('notesTab', 'mine', ['mine', 'vault']);
  const noteFocus = useUiFocusStore((s) => s.noteFocus);
  useEffect(() => {
    if (noteFocus) setTab('mine');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteFocus]);
  if (!hasVault) return <OwnNotes {...props} />;
  const tabs = <Tabs tabs={[{ id: 'mine', label: 'My notes' }, { id: 'vault', label: 'Obsidian vault' }]} value={tab} onChange={setTab} />;
  return tab === 'mine' ? (
    <OwnNotes {...props} tabs={tabs} />
  ) : (
    <Page title="Notes" subtitle="Your Obsidian vault, straight from its folder.">
      {tabs}
      <VaultView />
    </Page>
  );
}

function OwnNotes({ onBack, onNavigate, tabs }: { onBack?: () => void; onNavigate: (s: ToggleableSectionId) => void; tabs?: ReactNode }) {
  const { items: notes, loaded, fetch, add, update, remove } = useNotesStore();
  const { noteFocus, setNoteFocus } = useUiFocusStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const targets = useLinkTargets();

  useEffect(() => {
    if (!loaded) void fetch();
  }, [loaded, fetch]);
  useEffect(() => {
    if (!noteFocus) return;
    setOpenId(noteFocus);
    setNoteFocus(null);
  }, [noteFocus, setNoteFocus]);

  const q = query.trim().toLowerCase();
  const shown = notes
    .filter((n) => !q || `${n.title}\n${n.body}`.toLowerCase().includes(q))
    .sort((a, b) => b.pinned - a.pinned || b.updatedAt.localeCompare(a.updatedAt));
  const open = notes.find((n) => n.id === openId) ?? null;
  const create = async () => setOpenId((await add({ title: '', body: '', links: '[]', pinned: 0 })).id);

  const follow = (link: NoteLink) => {
    const focus = useUiFocusStore.getState();
    if (link.type === 'note') return setOpenId(link.id);
    if (link.type === 'goal') focus.setGoalFocus(link.id);
    else if (link.type === 'book') focus.setLibraryFocus({ type: 'book', id: link.id });
    else focus.setEventFocus(link.id);
    onNavigate(link.type === 'goal' ? 'goals' : link.type === 'book' ? 'library' : 'calendar');
  };

  const list = (
    <div className="space-y-2">
      {notes.length > 4 && (
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="!pl-8" />
        </div>
      )}
      {shown.map((n) => (
        <button
          key={n.id}
          onClick={() => setOpenId(n.id)}
          className={clsx('w-full rounded-xl border p-3 text-left', openId === n.id ? 'border-primary bg-surface' : 'border-border bg-surface/60 hover:bg-surface')}
        >
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <span className="min-w-0 flex-1 truncate">{n.title || 'Untitled note'}</span>
            {!!n.pinned && <Pin size={12} className="shrink-0 text-primary" />}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted">{plainFirstLine(n.body) || 'Empty'}</span>
        </button>
      ))}
      {shown.length === 0 && <p className="text-sm text-muted">No notes match.</p>}
    </div>
  );

  // The phone shows either the list or one note; its Back returns to the list first.
  const phoneNote = !!onBack && !!open;
  useBackButton(phoneNote ? () => setOpenId(null) : null);
  return (
    <Page
      title={phoneNote ? 'Note' : 'Notes'}
      subtitle="Markdown notes, linked to your goals, books, events and each other."
      onBack={phoneNote ? () => setOpenId(null) : onBack}
      action={
        !phoneNote && (
          <Button onClick={() => void create()}>
            <Plus size={16} /> New note
          </Button>
        )
      }
    >
      {tabs}
      {loaded && notes.length === 0 ? (
        <EmptyState icon={<NotebookPen size={28} />} title="No notes yet" description="Headings, lists and checklists work with Markdown." />
      ) : onBack ? (
        open ? (
          <NoteEditor key={open.id} note={open} notes={notes} targets={targets} onChange={(p) => update(open.id, p)} onRemove={() => (setOpenId(null), void remove(open.id))} onFollow={follow} />
        ) : (
          list
        )
      ) : (
        <div className="grid grid-cols-[minmax(220px,300px)_1fr] items-start gap-5">
          {list}
          {open ? (
            <NoteEditor key={open.id} note={open} notes={notes} targets={targets} onChange={(p) => update(open.id, p)} onRemove={() => (setOpenId(null), void remove(open.id))} onFollow={follow} />
          ) : (
            <p className="py-16 text-center text-sm text-muted">Pick a note, or start a new one.</p>
          )}
        </div>
      )}
    </Page>
  );
}

function NoteEditor({
  note,
  notes,
  targets,
  onChange,
  onRemove,
  onFollow,
}: {
  note: Note;
  notes: Note[];
  targets: { type: NoteLinkType; id: string; title: string }[];
  onChange: (patch: Partial<Note>) => Promise<void>;
  onRemove: () => void;
  onFollow: (link: NoteLink) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [reading, setReading] = useState(!!note.body);
  const [picking, setPicking] = useState(false);
  const saveSoon = useSaveSoon<Note>(onChange);

  const links = parseNoteLinks(note.links);
  const setLinks = (next: NoteLink[]) => void onChange({ links: JSON.stringify(next) });
  const backlinks = notes.filter((n) => n.id !== note.id && parseNoteLinks(n.links).some((l) => l.type === 'note' && l.id === note.id));

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center gap-1">
        <input
          autoFocus={!note.title && !note.body}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            saveSoon({ title: e.target.value });
          }}
          placeholder="Title"
          aria-label="Title"
          className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-muted"
        />
        <button onClick={() => void onChange({ pinned: note.pinned ? 0 : 1 })} aria-label="Pin to top" aria-pressed={!!note.pinned} title="Pin to top" className={clsx('rounded-lg p-2', note.pinned ? 'text-primary' : 'text-muted')}>
          <Pin size={15} />
        </button>
        <button onClick={() => setReading(!reading)} aria-label={reading ? 'Edit' : 'Read'} title={reading ? 'Edit' : 'Read'} className="rounded-lg p-2 text-muted hover:text-foreground">
          {reading ? <Pencil size={15} /> : <Eye size={15} />}
        </button>
        <RowActions name={title || 'note'} onRemove={onRemove} />
      </div>
      {reading ? (
        <div
          className="min-h-[14rem] cursor-text break-words text-sm leading-relaxed"
          onClick={(e) => {
            const url = (e.target as HTMLElement).closest<HTMLElement>('[data-url]')?.dataset.url;
            if (url) void getApi().system.openExternal(url);
            else if (!window.getSelection()?.toString()) setReading(false);
          }}
        >
          {body.trim() ? renderMindMapMarkdown(body) : <span className="text-muted">Empty note</span>}
        </div>
      ) : (
        <textarea
          autoFocus={!!note.title || !!note.body}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            saveSoon({ body: e.target.value });
          }}
          placeholder={'Write here. "# " makes a heading, "- [ ] " a checkbox.'}
          aria-label="Note text"
          className="min-h-[22rem] w-full resize-y bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted"
        />
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {links.map((l) => {
          const Icon = LINK_ICON[l.type] ?? NotebookPen;
          const target = targets.find((t) => t.type === l.type && t.id === l.id);
          return (
            <span key={`${l.type}:${l.id}`} className="flex items-center rounded-full border border-border text-xs">
              <button disabled={!target} onClick={() => onFollow(l)} className="flex items-center gap-1.5 py-1.5 pl-3 pr-1 hover:text-primary disabled:text-muted">
                <Icon size={13} /> <span className="max-w-[14rem] truncate">{target?.title ?? 'Deleted'}</span>
              </button>
              <button onClick={() => setLinks(links.filter((x) => x !== l))} aria-label="Remove link" className="py-1.5 pl-1 pr-2.5 text-muted hover:text-red-500">
                <X size={12} />
              </button>
            </span>
          );
        })}
        <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
          <Plus size={13} /> Link something
        </Button>
      </div>
      {backlinks.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          Linked from{' '}
          {backlinks.map((n, i) => (
            <span key={n.id}>
              {i > 0 && ', '}
              <button className="text-foreground underline underline-offset-2" onClick={() => onFollow({ type: 'note', id: n.id })}>
                {n.title || 'Untitled note'}
              </button>
            </span>
          ))}
        </p>
      )}
      {picking && (
        <LinkPicker
          targets={targets.filter((t) => t.id !== note.id && !links.some((l) => l.id === t.id))}
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setLinks([...links, { type: t.type, id: t.id }]);
            setPicking(false);
          }}
        />
      )}
    </Card>
  );
}

function LinkPicker<T extends { type: NoteLinkType; id: string; title: string }>({ targets, onPick, onClose }: { targets: T[]; onPick: (t: T) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const shown = targets.filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 40);
  return (
    <Dialog open savesAsYouGo onClose={onClose} title="Link to">
      <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search goals, books, events and notes" aria-label="Search" />
      <div className="mt-3 max-h-80 space-y-0.5 overflow-y-auto">
        {shown.map((t) => {
          const Icon = LINK_ICON[t.type];
          return (
            <button key={`${t.type}:${t.id}`} onClick={() => onPick(t)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm hover:bg-background">
              <Icon size={15} className="shrink-0 text-muted" /> <span className="truncate">{t.title}</span>
            </button>
          );
        })}
        {shown.length === 0 && <p className="p-2 text-sm text-muted">Nothing found.</p>}
      </div>
    </Dialog>
  );
}
