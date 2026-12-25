import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Network } from 'lucide-react';
import { getApi, useMindMapsStore, useTasksStore, useUiFocusStore, useWebLinksStore } from '@life-manager/core';
import { formatDate, parseMindMapData, type MindMap, type MindMapNode } from '@life-manager/shared';
import { Card, EmptyState, MindMapEditor, MindMapPreview } from '@life-manager/ui';
import { SectionHeader } from '../components/SectionHeader';
import { useBackHandler } from '../native/backButtonStack';
import type { MobileScreenId } from '../navigation';

// Read-only on mobile, by design: maps are built on desktop (where there's a keyboard, a mouse, and
// room for the full toolbar) and synced over. The phone is a viewer — pan, pinch-zoom, and taps:
// a link card or a link inside text opens in the browser, a reference card jumps to the real goal/
// task/Library item/event in its own section, and an image or anything with notes shows its
// details. Nothing on the canvas can be added, moved, or changed, and viewing never writes to the
// database (no autosave at all — even pan/zoom stays local to this visit), so there's nothing here
// that could trigger a Drive auto-push either.

/** Mobile's version of desktop's openReferenceOnDesktop — same targets, mobile screen ids. Files
 * (File Manager links, local paths) only ever open on the computer they were added from. */
async function openReferenceOnMobile(node: MindMapNode, onNavigate: (s: MobileScreenId) => void): Promise<string | void> {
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
    case 'event':
      onNavigate('calendar');
      return;
    case 'fileLink':
    case 'localPath':
      return 'Files and folders only open on the computer they were added from.';
  }
}

/** Same "come back to the map you left" behavior as desktop's MindMapsScreen. */
let returnToMapId: string | null = null;

export function MindMapsView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { maps, fetchMaps, loaded } = useMindMapsStore();
  const [openId, setOpenId] = useState<string | null>(() => {
    const id = returnToMapId;
    returnToMapId = null;
    return id;
  });

  useEffect(() => {
    if (!loaded) fetchMaps();
  }, [loaded, fetchMaps]);

  const { mindMapFocus, setMindMapFocus } = useUiFocusStore();
  useEffect(() => {
    if (!mindMapFocus) return;
    setOpenId(mindMapFocus);
    setMindMapFocus(null);
  }, [mindMapFocus, setMindMapFocus]);

  const sorted = useMemo(() => [...maps].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [maps]);
  const openMap = maps.find((m) => m.id === openId) ?? null;

  return (
    <div>
      <SectionHeader title="Mind Maps" subtitle="View only — create and edit on desktop" onBack={() => onNavigate('more')} />

      {sorted.length === 0 ? (
        <EmptyState icon={<Network size={24} />} title="No mind maps yet" description="Make one on desktop and sync it over." />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {sorted.map((m) => (
            <Card key={m.id} className="overflow-hidden">
              <button onClick={() => setOpenId(m.id)} className="block w-full text-left active:opacity-70">
                <div className="aspect-[4/3] w-full border-b border-border bg-background p-2">
                  <MindMapPreview data={m.data} className="h-full w-full" />
                </div>
                <div className="p-2.5">
                  <p className="line-clamp-2 text-xs font-medium leading-snug">{m.title}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{formatDate(m.updatedAt)}</p>
                </div>
              </button>
            </Card>
          ))}
        </div>
      )}

      {openMap && (
        <MobileMindMapViewer
          map={openMap}
          onClose={() => setOpenId(null)}
          onOpenReference={(node) =>
            openReferenceOnMobile(node, (screen) => {
              returnToMapId = openMap.id;
              onNavigate(screen);
            })
          }
        />
      )}
    </div>
  );
}

const noop = () => {};

/** Full-screen overlay (same local-state overlay pattern as the PDF reader) — a canvas needs every
 * pixel a phone has, not the shell's padded column with a tab bar underneath. */
function MobileMindMapViewer({
  map,
  onClose,
  onOpenReference,
}: {
  map: MindMap;
  onClose: () => void;
  onOpenReference: (node: MindMapNode) => Promise<string | void>;
}) {
  const initialData = useMemo(() => parseMindMapData(map.data), [map.data]);

  // The hardware/gesture back button closes the map rather than leaving the app.
  useBackHandler(() => {
    onClose();
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-2">
        <button aria-label="Back" title="Back" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted active:bg-surface">
          <ArrowLeft size={18} />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{map.title}</p>
        <span className="shrink-0 text-[10px] text-muted">View only</span>
      </div>
      <MindMapEditor key={map.updatedAt} initialData={initialData} onChange={noop} onOpenReference={onOpenReference} readOnly className="min-h-0 flex-1" />
    </div>
  );
}
