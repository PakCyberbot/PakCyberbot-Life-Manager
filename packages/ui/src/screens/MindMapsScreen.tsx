import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Copy, Download, FileUp, Network, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  getApi,
  packMindMap,
  showToast,
  unpackMindMap,
  useFileManagerStore,
  useLocalPathsStore,
  useMindMapsStore,
  useTasksStore,
  useUiFocusStore,
  useWebLinksStore,
} from '@life-manager/core';
import { formatDate, MIND_MAP_TEMPLATES, parseMindMapData, type MindMap, type MindMapNode } from '@life-manager/shared';
import type { ScreenId } from '../navigation';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input } from '../components/ui/FormControls';
import { MindMapEditor } from '../components/mindmap/MindMapEditor';
import { MindMapPreview } from '../components/mindmap/MindMapPreview';
import { useMindMapAutosave } from '../components/mindmap/useMindMapAutosave';

/** Where a mind map's reference card leads on desktop — the item's own screen (focused on it where
 * that screen supports it), the browser for a saved link, or the OS for a File Manager/local path. */
async function openReferenceOnDesktop(node: MindMapNode, onNavigate: (s: ScreenId) => void): Promise<string | void> {
  const focus = useUiFocusStore.getState();
  switch (node.refType) {
    case 'goal':
      if (node.refId) focus.setGoalFocus(node.refId);
      onNavigate('goals');
      return;
    case 'milestone':
      if (node.refParentId) focus.setGoalFocus(node.refParentId);
      onNavigate('goals');
      return;
    case 'task': {
      const task = useTasksStore.getState().tasks.find((t) => t.id === node.refId);
      if (task?.linkedGoalId) focus.setGoalFocus(task.linkedGoalId);
      onNavigate('goals');
      return;
    }
    case 'book':
    case 'video':
      if (node.refId) focus.setLibraryFocus({ type: node.refType, id: node.refId });
      onNavigate('library');
      return;
    case 'webLink': {
      const link = useWebLinksStore.getState().webLinks.find((l) => l.id === node.refId);
      if (link) await getApi().system.openExternal(link.url);
      return;
    }
    case 'fileLink': {
      const link = useFileManagerStore.getState().links.find((l) => l.id === node.refId);
      if (!link) return 'That File Manager link no longer exists.';
      const result = await useFileManagerStore.getState().openLink(link);
      return result.ok ? undefined : result.error;
    }
    case 'localPath': {
      if (!node.url) return;
      const result = await getApi().system.openLocalPath(useLocalPathsStore.getState().found[node.url] ?? node.url);
      return result.ok ? undefined : result.error;
    }
    case 'event':
      if (node.refId) focus.setEventFocus(node.refId);
      onNavigate('calendar');
      return;
  }
}

const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

async function exportAll(id: string) {
  const map = useMindMapsStore.getState().maps.find((m) => m.id === id);
  if (!map) return;
  showToast('Packing the map with its files…');
  // Lets that show before the work holds up the window.
  await new Promise((resolve) => setTimeout(resolve, 50));
  try {
    const { name, base64, left } = await packMindMap(map);
    const result = await getApi().system.saveFile({ name, base64 });
    if (result.cancelled) return;
    if (!result.ok) return showToast(result.error ?? "The file couldn't be saved.", { tone: 'error' });
    if (left.length) showToast(`Saved, but without ${listed(left)}.`, { tone: 'error' });
    else showToast('Saved the map with everything on it.', { tone: 'success' });
  } catch (err) {
    console.error('[mind maps] export:', err);
    showToast("The map couldn't be exported.", { tone: 'error' });
  }
}

/** The map a reference card navigated away from — coming back to Mind Maps reopens it directly
 * instead of dropping you on the list, so "check that goal, come back" stays one round trip. */
let returnToMapId: string | null = null;

export function MindMapsScreen({ onNavigate }: { onNavigate: (s: ScreenId) => void }) {
  const { maps, fetchMaps, createMap, duplicateMap, removeMap, loaded } = useMindMapsStore();
  const [openId, setOpenId] = useState<string | null>(() => {
    const id = returnToMapId;
    returnToMapId = null;
    return id;
  });
  const [renaming, setRenaming] = useState<MindMap | null>(null);
  const [deleting, setDeleting] = useState<MindMap | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!loaded) fetchMaps();
  }, [loaded, fetchMaps]);

  const { mindMapFocus, setMindMapFocus } = useUiFocusStore();
  useEffect(() => {
    if (!mindMapFocus) return;
    setOpenId(mindMapFocus);
    setMindMapFocus(null);
  }, [mindMapFocus, setMindMapFocus]);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...maps]
      .filter((m) => !q || m.title.toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [maps, query]);

  const openMap = maps.find((m) => m.id === openId) ?? null;

  const importInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    try {
      const { map, left, addedToLibrary } = await unpackMindMap(new Uint8Array(await file.arrayBuffer()));
      setOpenId(map.id);
      const added = addedToLibrary ? ` ${addedToLibrary} item${addedToLibrary === 1 ? '' : 's'} added to your Library.` : '';
      if (left.length) showToast(`Imported “${map.title}” without ${listed(left)}.${added}`, { tone: 'error' });
      else showToast(`Imported “${map.title}”.${added}`, { tone: 'success' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That file couldn't be imported.", { tone: 'error' });
    } finally {
      setImporting(false);
    }
  };

  const [choosing, setChoosing] = useState(false);
  const createAndOpen = () => setChoosing(true);
  const createFrom = async (template?: (typeof MIND_MAP_TEMPLATES)[number]) => {
    const map = await createMap(template?.name, template?.build());
    setChoosing(false);
    setOpenId(map.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mind Maps</h1>
          <p className="mt-1 text-sm text-muted">Free-form canvases for developing ideas — text, images, connections, and drawing.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" disabled={importing} title="Open a mind map someone exported as a ZIP" onClick={() => importInput.current?.click()}>
            <FileUp size={16} />
            {importing ? 'Importing…' : 'Import'}
          </Button>
          <input
            ref={importInput}
            type="file"
            accept=".zip"
            hidden
            aria-label="Mind map file"
            onChange={(e) => {
              void importFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button onClick={createAndOpen}>
            <Plus size={16} />
            New mind map
          </Button>
        </div>
      </div>

      {maps.length > 6 && (
        <div className="relative max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search mind maps" className="!pl-8" />
        </div>
      )}

      {maps.length === 0 ? (
        <EmptyState
          icon={<Network size={28} />}
          title="No mind maps yet"
          description="Start a canvas, drop in a central idea, and branch out from there."
          action={
            <Button size="sm" onClick={createAndOpen}>
              <Plus size={14} /> New mind map
            </Button>
          }
        />
      ) : sorted.length === 0 ? (
        <p className="text-sm text-muted">No mind maps match “{query}”.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {sorted.map((m) => (
            <MindMapCard
              key={m.id}
              map={m}
              onOpen={() => setOpenId(m.id)}
              onRename={() => setRenaming(m)}
              onDuplicate={() => duplicateMap(m.id)}
              onExport={() => void exportAll(m.id)}
              onDelete={() => setDeleting(m)}
            />
          ))}
        </div>
      )}

      {openMap && (
        <MindMapWorkspace
          map={openMap}
          onClose={() => setOpenId(null)}
          onOpenReference={(node) =>
            openReferenceOnDesktop(node, (screen) => {
              returnToMapId = openMap.id;
              onNavigate(screen);
            })
          }
        />
      )}

      {choosing && <NewMindMapDialog onPick={createFrom} onClose={() => setChoosing(false)} />}
      {renaming && <RenameMindMapDialog map={renaming} onClose={() => setRenaming(null)} />}

      <Dialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete mind map?">
        <div className="space-y-4">
          <p className="text-sm text-muted">
            “{deleting?.title}” and everything on it — text, images, drawings — will be permanently deleted. This can't be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!deleting) return;
                await removeMap(deleting.id);
                setDeleting(null);
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function MindMapCard({
  map,
  onOpen,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
}: {
  map: MindMap;
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const counts = useMemo(() => {
    const d = parseMindMapData(map.data);
    return { nodes: d.nodes.length, strokes: d.strokes.length };
  }, [map.data]);

  return (
    <Card className="group flex flex-col overflow-hidden">
      <button onClick={onOpen} className="block aspect-video w-full overflow-hidden border-b border-border bg-background p-3" title="Open">
        <MindMapPreview data={map.data} className="h-full w-full" />
      </button>
      <div className="flex items-start gap-2 p-3">
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <p className="truncate text-sm font-medium">{map.title}</p>
          <p className="mt-0.5 text-[11px] text-muted">
            {counts.nodes} idea{counts.nodes === 1 ? '' : 's'}
            {counts.strokes > 0 && ` · ${counts.strokes} drawing${counts.strokes === 1 ? '' : 's'}`} · Edited {formatDate(map.updatedAt)}
          </p>
        </button>
        <div className="flex shrink-0 items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button onClick={onRename} title="Rename" className="text-muted hover:text-foreground">
            <Pencil size={13} />
          </button>
          <button onClick={onDuplicate} title="Duplicate" className="text-muted hover:text-foreground">
            <Copy size={13} />
          </button>
          <button onClick={onExport} title="Export with all its files" className="text-muted hover:text-foreground">
            <Download size={13} />
          </button>
          <button onClick={onDelete} title="Delete" className="text-muted hover:text-red-500">
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </Card>
  );
}

function NewMindMapDialog({ onPick, onClose }: { onPick: (template?: (typeof MIND_MAP_TEMPLATES)[number]) => void; onClose: () => void }) {
  const previews = useMemo(() => MIND_MAP_TEMPLATES.map((t) => ({ template: t, data: t.build() })), []);
  const card = 'overflow-hidden rounded-lg border border-border text-left text-sm font-medium transition-colors hover:border-primary';
  return (
    <Dialog open onClose={onClose} title="New mind map" className="max-w-2xl">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <button className={card} onClick={() => onPick()}>
          <span className="flex aspect-video items-center justify-center bg-background text-muted">
            <Plus size={24} />
          </span>
          <span className="block px-3 py-2">Blank</span>
        </button>
        {previews.map(({ template, data }) => (
          <button key={template.id} className={card} onClick={() => onPick(template)}>
            <span className="block aspect-video bg-background p-2">
              <MindMapPreview data={data} className="h-full w-full" />
            </span>
            <span className="block px-3 py-2">{template.name}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function RenameMindMapDialog({ map, onClose }: { map: MindMap; onClose: () => void }) {
  const { renameMap } = useMindMapsStore();
  const [title, setTitle] = useState(map.title);

  const submit = async () => {
    if (!title.trim()) return;
    await renameMap(map.id, title);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Rename mind map">
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} autoFocus />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim()}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The open-map view: covers the main content area (the sidebar stays visible) so the canvas gets
 * the whole window rather than AppShell's centered max-width column. Keyed by map id via the
 * editor's own `key`, so switching maps never carries one map's undo history into another. */
function MindMapWorkspace({
  map,
  onClose,
  onOpenReference,
}: {
  map: MindMap;
  onClose: () => void;
  onOpenReference: (node: MindMapNode) => Promise<string | void>;
}) {
  const { renameMap } = useMindMapsStore();
  const { onChange, flush, status, revision } = useMindMapAutosave(map.id);
  const [title, setTitle] = useState(map.title);
  // Parsed once per opened map — the editor is uncontrolled after mount (it owns its own working
  // copy + undo history), so re-parsing on every save would only throw away nothing useful.
  const initialData = useMemo(() => parseMindMapData(map.data), [map.id, revision]); // eslint-disable-line react-hooks/exhaustive-deps

  // Electron's default for a file dropped anywhere on the window is to *navigate* to it, replacing
  // the whole app. The canvas itself already handles drops, but one that lands just outside it (the
  // header bar, the sidebar) would otherwise take the app down mid-edit.
  useEffect(() => {
    const block = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  const close = async () => {
    await flush();
    onClose();
  };

  return (
    <div className="fixed inset-y-0 left-60 right-0 z-30 flex flex-col bg-background">
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-surface/60 px-4 py-2.5">
        <Button variant="ghost" size="sm" onClick={close}>
          <ArrowLeft size={15} /> Mind maps
        </Button>
        <div className="w-72 max-w-[50%]">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => (title.trim() ? title.trim() !== map.title && renameMap(map.id, title) : setTitle(map.title))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="h-8 !py-1 font-medium"
          />
        </div>
        <span className="ml-auto text-xs text-muted">
          {status === 'saving' ? 'Saving…' : status === 'unsaved' ? 'Unsaved changes' : 'All changes saved'}
        </span>
      </div>
      <MindMapEditor
        key={`${map.id}:${revision}`}
        initialData={initialData}
        onChange={onChange}
        onOpenReference={onOpenReference}
        allowLocalPaths
        exportName={title}
        onExportAll={async () => {
          await flush();
          await exportAll(map.id);
        }}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
