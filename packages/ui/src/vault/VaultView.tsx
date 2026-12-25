import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, ChevronsDownUp, ExternalLink, FilePlus2, FileText, Folder, FolderOpen, FolderPlus, Image, Lock, LockOpen, Paperclip, Pencil, RefreshCw, Search, Trash2, Unplug, Vault as VaultIcon, X } from 'lucide-react';
import clsx from 'clsx';
import { askConfirm, getApi, showToast, type VaultStatus } from '@life-manager/core';
import { buildVaultTree, countVaultNotes, createVaultLinks, isVaultNote, splitLongNote, splitProperties, vaultFolderOf, vaultTitle, type VaultFolder } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input } from '../components/ui/FormControls';
import { Switch } from '../components/ui/Switch';
import { useSaveSoon } from '../planner/bits';
import { headingKey, noteHeadings, VaultMarkdown } from './VaultMarkdown';

const OPEN_FOLDERS_KEY = 'life-manager:remember:vaultFolders';
const LAST_FILE_KEY = 'life-manager:remember:vaultFile';
const vault = () => getApi().vault!;

const readSet = (key: string): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

/** The Obsidian vault in Notes: folders on the left, the note on the right. Desktop only. */
export function VaultView() {
  const [status, setStatus] = useState<VaultStatus | null | undefined>(undefined);
  const [listing, setListing] = useState<{ files: string[]; folders: string[] } | null>(null);
  const [openFolders, setOpenFolders] = useState(() => readSet(OPEN_FOLDERS_KEY));
  const [query, setQuery] = useState('');
  /** Where the user has been, for Back and Forward. */
  const [trail, setTrail] = useState<{ files: { file: string; heading?: string }[]; at: number }>({ files: [], at: -1 });
  const [naming, setNaming] = useState<'note' | 'folder' | null>(null);
  const at = trail.files[trail.at] ?? null;
  /** Saves what is being typed right now; set while a note is open for editing. */
  const saveNow = useRef<(() => Promise<void>) | null>(null);

  const refresh = useCallback(async () => {
    const next = await vault().status();
    setStatus(next);
    if (next && !next.missing) setListing(await vault().list());
    else setListing(null);
  }, []);
  useEffect(() => {
    void refresh();
    // Back from Obsidian: show what changed there.
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const tree = useMemo(() => listing && buildVaultTree(listing.files, listing.folders), [listing]);
  const find = useMemo(() => createVaultLinks(listing?.files ?? []), [listing]);

  const go = useCallback((file: string, heading?: string) => {
    if (!isVaultNote(file)) {
      void vault()
        .open(file)
        .then((r) => !r.ok && showToast(r.error ?? "That file couldn't be opened.", { tone: 'error' }));
      return;
    }
    localStorage.setItem(LAST_FILE_KEY, file);
    setTrail((t) => (t.files[t.at]?.file === file && !heading ? t : { files: [...t.files.slice(0, t.at + 1), { file, heading }], at: t.at + 1 }));
    setOpenFolders((open) => {
      const next = new Set(open);
      for (let f = vaultFolderOf(file); f; f = vaultFolderOf(f)) next.add(f);
      return next;
    });
  }, []);
  useEffect(() => localStorage.setItem(OPEN_FOLDERS_KEY, JSON.stringify([...openFolders])), [openFolders]);

  const findTag = useCallback((tag: string) => setQuery(tag.slice(1)), []);

  // Start where the user left off.
  const started = useRef(false);
  useEffect(() => {
    if (!listing || started.current) return;
    started.current = true;
    const last = localStorage.getItem(LAST_FILE_KEY);
    if (last && listing.files.includes(last)) go(last);
  }, [listing, go]);

  if (status === undefined) return null;
  if (!status) {
    return (
      <VaultSetup
        onChosen={() => {
          setTrail({ files: [], at: -1 });
          setOpenFolders(new Set());
          void refresh();
        }}
      />
    );
  }

  const disconnect = async () => {
    if (!(await askConfirm({ title: 'Stop showing this vault?', message: 'Its files stay exactly as they are. You can add it again at any time.', confirmLabel: 'Stop showing' }))) return;
    await saveNow.current?.();
    await vault().forget();
    setListing(null);
    void refresh();
  };
  const toggleEditing = async (on: boolean) => {
    if (on && !(await askConfirm({ title: 'Allow editing?', message: 'What you type here is saved into the same files Obsidian uses.', confirmLabel: 'Allow editing' }))) return;
    await saveNow.current?.();
    setStatus(await vault().setEditable(on));
  };

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <VaultIcon size={16} className="shrink-0 text-primary" />
      <span className="min-w-0 truncate text-sm font-semibold" title={status.path}>
        {status.name}
      </span>
      <span className="ml-auto flex items-center gap-1">
        <span className="mr-2 flex items-center gap-2 text-xs text-muted">
          {status.editable ? <LockOpen size={13} /> : <Lock size={13} />}
          {status.editable ? 'Editing allowed' : 'Read-only'}
          <Switch checked={status.editable} onChange={(on) => void toggleEditing(on)} label="Allow editing" />
        </span>
        <IconButton label="Look for changes" onClick={() => void refresh()} icon={RefreshCw} />
        <IconButton label="Stop showing this vault" onClick={() => void disconnect()} icon={Unplug} />
      </span>
    </div>
  );
  if (status.missing || !tree) {
    return (
      <div className="space-y-4">
        {header}
        {status.missing && <EmptyState icon={<Unplug size={28} />} title="The vault isn't there right now" description={`${status.path} can't be found. If it's on a drive or in Google Drive, connect that and look again.`} action={<Button size="sm" onClick={() => void refresh()}>Look again</Button>} />}
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const found = q ? listing!.files.filter((f) => f.toLowerCase().includes(q)).sort((a, b) => Number(!isVaultNote(a)) - Number(!isVaultNote(b)) || Number(!vaultTitle(a).toLowerCase().includes(q)) - Number(!vaultTitle(b).toLowerCase().includes(q)) || a.localeCompare(b)) : null;
  const toggle = (path: string) =>
    setOpenFolders((open) => {
      const next = new Set(open);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <div className="space-y-4">
      {header}
      <div className="grid grid-cols-[minmax(220px,300px)_minmax(0,1fr)] items-start gap-5">
        <Card className="sticky top-0 flex max-h-[calc(100vh-7rem)] flex-col p-2">
          <div className="relative m-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a note" aria-label="Find a note" className="!px-8" />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-foreground">
                <X size={13} />
              </button>
            )}
          </div>
          <div className="flex items-center px-2 pb-1 text-xs text-muted">
            <span className="flex-1">{countVaultNotes(tree).toLocaleString()} notes</span>
            {status.editable && (
              <>
                <IconButton label="New note" onClick={() => setNaming('note')} icon={FilePlus2} />
                <IconButton label="New folder" onClick={() => setNaming('folder')} icon={FolderPlus} />
              </>
            )}
            <IconButton label="Close all folders" onClick={() => setOpenFolders(new Set())} icon={ChevronsDownUp} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-1" role={found ? undefined : 'tree'} aria-label="Folders">
            {found ? (
              <>
                {found.slice(0, 200).map((f) => (
                  <FileRow key={f} file={f} depth={0} active={at?.file === f} onOpen={go} where={vaultFolderOf(f)} />
                ))}
                {found.length === 0 && <p className="p-2 text-sm text-muted">Nothing found.</p>}
              </>
            ) : (
              <FolderContents folder={tree} depth={0} open={openFolders} onToggle={toggle} active={at?.file ?? null} onOpen={go} />
            )}
          </div>
        </Card>
        {at ? (
          <VaultNote
            key={at.file}
            file={at.file}
            heading={at.heading}
            editable={status.editable}
            find={find}
            version={listing!}
            saveNow={saveNow}
            onOpen={go}
            onTag={findTag}
            onGone={() => {
              localStorage.removeItem(LAST_FILE_KEY);
              setTrail({ files: [], at: -1 });
              void refresh();
            }}
            back={trail.at > 0 ? () => setTrail((t) => ({ ...t, at: t.at - 1 })) : null}
            forward={trail.at < trail.files.length - 1 ? () => setTrail((t) => ({ ...t, at: t.at + 1 })) : null}
          />
        ) : (
          <p className="py-16 text-center text-sm text-muted">Pick a note to read it.</p>
        )}
      </div>
      {naming && (
        <NameDialog
          kind={naming}
          folder={at ? vaultFolderOf(at.file) : ''}
          folders={listing!.folders}
          onClose={() => setNaming(null)}
          onMade={async (file) => {
            setNaming(null);
            await refresh();
            if (naming === 'note') go(file);
            else setOpenFolders((open) => new Set([...open, vaultFolderOf(file), file]));
          }}
        />
      )}
    </div>
  );
}

function IconButton({ label, onClick, icon: Icon, disabled, active }: { label: string; onClick: () => void; icon: typeof Lock; disabled?: boolean; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active} className={clsx('rounded-lg p-2 hover:text-foreground disabled:opacity-30', active ? 'text-primary' : 'text-muted')}>
      <Icon size={15} />
    </button>
  );
}

function VaultSetup({ onChosen }: { onChosen: () => void }) {
  const [known, setKnown] = useState<{ name: string; path: string }[]>([]);
  useEffect(() => void vault().known().then(setKnown), []);
  const choose = async (path?: string) => {
    if (await vault().choose(path)) onChosen();
  };
  return (
    <EmptyState
      icon={<VaultIcon size={28} />}
      title="Read your Obsidian vault here"
      description="It opens read-only. Your files stay where they are and aren't copied or synced by this app."
      action={
        <div className="flex max-w-lg flex-wrap justify-center gap-2">
          {known.map((v) => (
            <Button key={v.path} size="sm" variant="outline" title={v.path} onClick={() => void choose(v.path)}>
              <FolderOpen size={14} /> {v.name}
            </Button>
          ))}
          <Button size="sm" onClick={() => void choose()}>
            {known.length ? 'Another folder' : 'Choose the vault folder'}
          </Button>
        </div>
      }
    />
  );
}

// --- Folders ----------------------------------------------------------------------------------

const indent = (depth: number) => ({ paddingLeft: 8 + depth * 14 });

function FolderContents({ folder, depth, open, onToggle, active, onOpen }: { folder: VaultFolder; depth: number; open: Set<string>; onToggle: (path: string) => void; active: string | null; onOpen: (file: string) => void }) {
  return (
    <>
      {folder.folders.map((f) => {
        const isOpen = open.has(f.path);
        return (
          <div key={f.path} role="none">
            <button role="treeitem" aria-expanded={isOpen} aria-selected={false} title={f.path} onClick={() => onToggle(f.path)} style={indent(depth)} className="flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-sm hover:bg-background">
              <ChevronRight size={13} className={clsx('shrink-0 text-muted transition-transform', isOpen && 'rotate-90')} />
              {isOpen ? <FolderOpen size={15} className="shrink-0 text-primary" /> : <Folder size={15} className="shrink-0 text-primary" />}
              <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              <span className="text-[11px] tabular-nums text-muted">{countVaultNotes(f) || ''}</span>
            </button>
            {isOpen && (
              <div role="group">
                <FolderContents folder={f} depth={depth + 1} open={open} onToggle={onToggle} active={active} onOpen={onOpen} />
                {f.folders.length + f.files.length === 0 && (
                  <p style={indent(depth + 1)} className="py-1 text-xs text-muted">
                    Empty
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
      {folder.files.map((f) => (
        <FileRow key={f} file={f} depth={depth} active={active === f} onOpen={onOpen} inTree />
      ))}
    </>
  );
}

function FileRow({ file, depth, active, onOpen, where, inTree }: { file: string; depth: number; active: boolean; onOpen: (file: string) => void; where?: string; inTree?: boolean }) {
  const note = isVaultNote(file);
  const Icon = note ? FileText : /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file) ? Image : Paperclip;
  return (
    <button
      role={inTree ? 'treeitem' : undefined}
      aria-selected={inTree ? active : undefined}
      onClick={() => onOpen(file)}
      title={note ? file : `${file} (opens in its own app)`}
      style={{ paddingLeft: 8 + depth * 14 + (inTree ? 18 : 0) }}
      className={clsx('flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-sm', active ? 'bg-primary/10 text-primary' : note ? 'hover:bg-background' : 'text-muted hover:bg-background')}
    >
      <Icon size={14} className="shrink-0 opacity-70" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{vaultTitle(file)}</span>
        {where && <span className="block truncate text-[11px] text-muted">{where}</span>}
      </span>
    </button>
  );
}

// --- One note ---------------------------------------------------------------------------------

type Loaded = { text: string; modified: number };
type SaveNow = MutableRefObject<(() => Promise<void>) | null>;

function VaultNote({
  file,
  heading,
  editable,
  find,
  version,
  saveNow,
  onOpen,
  onTag,
  onGone,
  back,
  forward,
}: {
  file: string;
  heading?: string;
  editable: boolean;
  find: (link: string, from: string) => string | null;
  /** Changes when the vault was looked through again. */
  version: object;
  saveNow: SaveNow;
  onOpen: (file: string, heading?: string) => void;
  onTag: (tag: string) => void;
  onGone: () => void;
  back: (() => void) | null;
  forward: (() => void) | null;
}) {
  const [note, setNote] = useState<Loaded | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => setNote(await vault().read(file)), [file]);
  useEffect(() => {
    if (!editing) void load();
  }, [load, version, editing]);
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);

  const { properties, body } = useMemo(() => splitProperties(note?.text ?? ''), [note?.text]);
  const parts = useMemo(() => splitLongNote(body), [body]);
  const [shown, setShown] = useState(1);
  const headings = useMemo(() => parts.slice(0, shown).flatMap(noteHeadings), [parts, shown]);
  const jump = useCallback((key: string) => {
    [...(top.current?.querySelectorAll<HTMLElement>('[data-heading]') ?? [])].find((h) => h.dataset.heading === key)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);
  const loaded = !!note;
  useEffect(() => {
    if (!loaded) return;
    if (heading) jump(headingKey(heading));
    else top.current?.scrollIntoView({ block: 'nearest' });
  }, [loaded, heading, jump]);

  const remove = async () => {
    if (!(await askConfirm({ title: `Delete “${vaultTitle(file)}”?`, message: 'The file goes to the Recycle Bin, and disappears from Obsidian too.', confirmLabel: 'Delete', danger: true }))) return;
    const result = await vault().remove(file);
    if (!result.ok) return showToast("The note couldn't be deleted.", { tone: 'error' });
    onGone();
  };
  const openOutside = async () => {
    const result = await vault().open(file);
    if (!result.ok) showToast(result.error ?? "The note couldn't be opened.", { tone: 'error' });
  };

  return (
    <Card className="min-w-0 p-5">
      <div ref={top} className="mb-4 flex scroll-mt-24 items-center gap-0.5 border-b border-border pb-3">
        <IconButton label="Back" icon={ArrowLeft} disabled={!back} onClick={() => back?.()} />
        <IconButton label="Forward" icon={ArrowRight} disabled={!forward} onClick={() => forward?.()} />
        <p className="min-w-0 flex-1 truncate px-2 text-xs text-muted" title={file}>
          {vaultFolderOf(file).split('/').filter(Boolean).join(' › ')}
        </p>
        {editable && note && <IconButton label={editing ? 'Read' : 'Edit'} active={editing} icon={Pencil} onClick={() => setEditing(!editing)} />}
        <IconButton label="Open in Obsidian" icon={ExternalLink} onClick={() => void openOutside()} />
        {editable && <IconButton label="Delete" icon={Trash2} onClick={() => void remove()} />}
      </div>
      {note === null ? (
        <p className="py-10 text-center text-sm text-muted">This note is no longer there.</p>
      ) : (
        note && (
          <div className="mx-auto max-w-3xl">
            <h2 className="mb-4 break-words text-2xl font-bold tracking-tight">{vaultTitle(file)}</h2>
            {editing ? (
              <NoteText file={file} note={note} onSaved={setNote} saveNow={saveNow} />
            ) : (
              <>
                {properties.length > 0 && (
                  <dl className="mb-5 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-background p-4 text-sm">
                    {properties.map((p, i) => (
                      <div key={i} className="contents">
                        <dt className="text-muted">{p.name}</dt>
                        <dd className="flex min-w-0 flex-wrap gap-1 break-words">
                          {p.values.map((v, n) =>
                            /^tags?$/i.test(p.name) ? (
                              <button key={n} onClick={() => onTag(`#${v.replace(/^#/, '')}`)} className="rounded-full bg-primary/10 px-2 text-xs leading-5 text-primary">
                                {v}
                              </button>
                            ) : (
                              <span key={n}>
                                {v.replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, '$1')}
                                {n < p.values.length - 1 && ','}
                              </span>
                            )
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {headings.length > 2 && (
                  <details className="mb-5 rounded-xl border border-border px-4 py-2.5 text-sm">
                    <summary className="cursor-pointer text-muted">On this page</summary>
                    <div className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
                      {headings.map((h, i) => (
                        <button key={i} onClick={() => jump(h.key)} style={{ paddingLeft: (h.depth - 1) * 14 }} className="block w-full truncate py-0.5 text-left hover:text-primary">
                          {h.text}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                <div className="select-text break-words text-[15px] leading-relaxed">
                  {body.trim() ? parts.slice(0, shown).map((p, i) => <div key={i} className="mb-3"><VaultMarkdown body={p} file={file} find={find} open={onOpen} onTag={onTag} /></div>) : <p className="text-muted">Empty note</p>}
                </div>
                {shown < parts.length && (
                  <div className="mt-6 flex items-center justify-center gap-3 text-sm text-muted">
                    This is a very long note.
                    <Button size="sm" variant="outline" onClick={() => setShown(shown + 1)}>
                      Show more ({shown} of {parts.length})
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )
      )}
    </Card>
  );
}

/** Saves while typing. If Obsidian or another computer changed the file meanwhile, asks instead. */
function NoteText({ file, note, onSaved, saveNow }: { file: string; note: Loaded; onSaved: (note: Loaded) => void; saveNow: SaveNow }) {
  const [text, setText] = useState(() => note.text.replace(/\r\n/g, '\n'));
  const [state, setState] = useState<'saved' | 'saving' | 'changed' | 'failed'>('saved');
  const modified = useRef(note.modified);
  const stored = useRef(text);
  const latest = useRef(text);
  const blocked = useRef(false);
  const queue = useRef(Promise.resolve());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    saveNow.current = () => {
      save(latest.current);
      return queue.current;
    };
    return () => {
      mounted.current = false;
      saveNow.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = (value: string) => {
    queue.current = queue.current.then(async () => {
      // While the question is open nothing is written; leaving then keeps one copy, below.
      if (blocked.current || value === stored.current) return;
      const result = await vault().write(file, value, modified.current);
      if (result.ok) {
        modified.current = result.modified;
        stored.current = value;
        onSaved({ text: value, modified: result.modified });
        if (mounted.current) setState(latest.current === value ? 'saved' : 'saving');
      } else if (mounted.current) {
        blocked.current = true;
        setState(result.reason === 'changed' ? 'changed' : 'failed');
      } else {
        await keepCopy(value);
      }
    });
  };
  /** Nothing typed is ever thrown away. */
  const keepCopy = async (value: string) => {
    const copy = await vault().create(vaultFolderOf(file), `${vaultTitle(file)} (from Life Manager)`, 'note', value);
    showToast(copy.ok ? `“${vaultTitle(file)}” had changed, so your text was saved as “${vaultTitle(copy.file)}”.` : `“${vaultTitle(file)}” couldn't be saved.`, { tone: 'error' });
  };
  const saveSoon = useSaveSoon<{ text: string }>((patch) => save(patch.text!));
  // Left while the question below was still open.
  useEffect(
    () => () => {
      if (blocked.current) void queue.current.then(() => keepCopy(latest.current));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const settle = async (mine: boolean) => {
    const now = await vault().read(file);
    if (!now) return setState('failed');
    modified.current = now.modified;
    blocked.current = false;
    stored.current = now.text.replace(/\r\n/g, '\n');
    if (mine && latest.current !== stored.current) return save(latest.current);
    latest.current = now.text.replace(/\r\n/g, '\n');
    setText(latest.current);
    setState('saved');
    onSaved(now);
  };

  return (
    <div>
      {(state === 'changed' || state === 'failed') && (
        <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 p-3 text-sm">
          <span className="flex-1">{state === 'changed' ? 'This note was changed somewhere else since you opened it.' : "This note can't be saved right now."}</span>
          {state === 'changed' && (
            <Button size="sm" variant="outline" onClick={() => void settle(false)}>
              Use the other version
            </Button>
          )}
          <Button size="sm" onClick={() => void settle(true)}>
            {state === 'changed' ? 'Keep mine' : 'Try again'}
          </Button>
        </div>
      )}
      <textarea
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          latest.current = e.target.value;
          if (!blocked.current) setState('saving');
          saveSoon({ text: e.target.value });
        }}
        spellCheck
        aria-label="Note text"
        className="min-h-[60vh] w-full resize-y rounded-xl bg-background p-4 font-mono text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary"
      />
      <p className="mt-1 text-right text-xs text-muted">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Not saved'}</p>
    </div>
  );
}

function NameDialog({ kind, folder, folders, onClose, onMade }: { kind: 'note' | 'folder'; folder: string; folders: string[]; onClose: () => void; onMade: (file: string) => void }) {
  const [name, setName] = useState('');
  const [where, setWhere] = useState(folder);
  return (
    <Dialog open onClose={onClose} title={kind === 'note' ? 'New note' : 'New folder'}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const result = await vault().create(where, name.trim(), kind);
          if (result.ok) onMade(result.file);
          else showToast(`The ${kind} couldn't be made.`, { tone: 'error' });
        }}
      >
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="In">
          <select value={where} onChange={(e) => setWhere(e.target.value)} aria-label="In" className="select-arrow w-full appearance-none rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <option value="">The top of the vault</option>
            {[...folders].sort((a, b) => a.localeCompare(b)).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim()}>
            Create
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
