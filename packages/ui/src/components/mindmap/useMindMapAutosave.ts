import { useCallback, useEffect, useRef, useState } from 'react';
import { useMindMapsStore } from '@life-manager/core';
import type { MindMapData } from '@life-manager/shared';

export type MindMapSaveStatus = 'saved' | 'saving' | 'unsaved';

const SAVE_DEBOUNCE_MS = 800;

/** Wires MindMapEditor's onChange to useMindMapsStore.saveData, debounced so a drag or a burst of
 * typing lands as one write rather than one per frame/keystroke (and, with Auto Sync on, one Drive
 * push a few seconds after the last edit rather than a stream of them). Anything still pending is
 * flushed immediately on unmount, so closing a map right after an edit never loses it.
 * Viewport-only changes (pan/zoom) are saved too, but without bumping updatedAt — see saveData. */
export function useMindMapAutosave(mapId: string) {
  const saveData = useMindMapsStore((s) => s.saveData);
  const pending = useRef<{ data: MindMapData; touch: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The map's data as this editor last loaded or saved it. If the store ever holds something else,
  // another device's version was synced in, and the editor has to start again from that rather than
  // save its own older copy over it.
  const stored = useMindMapsStore((s) => s.maps.find((m) => m.id === mapId)?.data);
  const known = useRef(stored);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (stored === undefined || stored === known.current || pending.current) return;
    known.current = stored;
    setRevision((r) => r + 1);
  }, [stored]);
  const [status, setStatus] = useState<MindMapSaveStatus>('saved');

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    known.current = JSON.stringify(next.data);
    setStatus('saving');
    try {
      await saveData(mapId, next.data, { touch: next.touch });
    } finally {
      if (!pending.current) setStatus('saved');
    }
  }, [mapId, saveData]);

  const onChange = useCallback(
    (data: MindMapData, contentChanged: boolean) => {
      pending.current = { data, touch: (pending.current?.touch ?? false) || contentChanged };
      if (contentChanged) setStatus('unsaved');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
    },
    [flush]
  );

  useEffect(
    () => () => {
      void flush();
    },
    [flush]
  );

  return { onChange, flush, status, revision };
}
