import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getApi, showToast } from '@life-manager/core';
import type { MindMapData } from '@life-manager/shared';
import { pdfPageToPng } from '../../lib/pdfCover';
import { contentBounds } from './mindmapGeometry';

export type ExportKind = 'png' | 'pdf';

const PAD = 40;
/** Chromium's page limit is 200 inches; 96 px to the inch. */
const MAX_SIDE = 18_000;

async function save(kind: ExportKind, name: string, width: number, height: number) {
  await Promise.all([...document.querySelectorAll<HTMLImageElement>('#print-sheet img')].map((img) => img.decode().catch(() => {})));
  const pdf = await getApi().system.printPage({ width, height });
  if (!pdf) return showToast("The map couldn't be exported.", { tone: 'error' });
  const base64 = kind === 'pdf' ? pdf : await pdfPageToPng(pdf);
  const file = `${name.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'Mind map'}.${kind}`;
  const result = await getApi().system.saveFile({ name: file, base64 });
  if (result.ok) showToast(`Saved ${file}.`);
  else if (!result.cancelled) showToast(result.error ?? "The file couldn't be saved.", { tone: 'error' });
}

/** The whole map on one page the size of the map, visible only to the printer (see `#print-sheet`
 * in theme.css). The PDF is printed from it; the PNG is drawn from that PDF. */
export function PrintSheet({ kind, name, doc, onDone, children }: { kind: ExportKind; name: string; doc: Pick<MindMapData, 'nodes' | 'strokes'>; onDone: () => void; children: ReactNode }) {
  const b = contentBounds(doc);
  const full = b && { width: b.width + PAD * 2, height: b.height + PAD * 2 };
  const scale = full ? Math.min(1, MAX_SIDE / Math.max(full.width, full.height)) : 1;
  const width = full ? Math.ceil(full.width * scale) : 0;
  const height = full ? Math.ceil(full.height * scale) : 0;

  useEffect(() => {
    if (!b) return onDone();
    const timer = setTimeout(() => {
      save(kind, name, width, height)
        .catch(() => showToast("The map couldn't be exported.", { tone: 'error' }))
        .finally(onDone);
    }, 50);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!b) return null;
  return createPortal(
    <div id="print-sheet" className="bg-background text-foreground" style={{ width, height }}>
      <div style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: `scale(${scale}) translate(${PAD - b.x}px, ${PAD - b.y}px)` }}>{children}</div>
    </div>,
    document.body
  );
}
