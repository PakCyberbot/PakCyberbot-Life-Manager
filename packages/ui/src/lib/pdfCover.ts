// Renders a PDF's first page to a PNG data: URI, entirely client-side —
// pdfjs-dist's browser build runs on the renderer's Chromium canvas, so this
// needs no native module (unlike the Node `canvas` package pdf.js normally
// wants for server-side rendering, which we're deliberately avoiding — see
// structure.md's note on why sql.js replaced better-sqlite3).
import * as pdfjsLib from 'pdfjs-dist';
// eslint-disable-next-line import/no-unresolved
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The PDF's first page as a picture (data: URI) and its number of pages, or null if it can't be read. */
export async function readPdfInfo(base64: string, targetWidth = 320): Promise<{ cover: string; pages: number } | null> {
  try {
    const pdf = await pdfjsLib.getDocument({ data: base64ToBytes(base64) }).promise;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: targetWidth / baseViewport.width });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    await page.render({ canvasContext: ctx, viewport }).promise;
    return { cover: canvas.toDataURL('image/jpeg', 0.85), pages: pdf.numPages };
  } catch {
    return null;
  }
}

/** The first page as a sharp PNG (base64, no data: prefix), kept within what a canvas can hold. */
export async function pdfPageToPng(base64: string): Promise<string> {
  const pdf = await pdfjsLib.getDocument({ data: base64ToBytes(base64) }).promise;
  const page = await pdf.getPage(1);
  const size = page.getViewport({ scale: 1 });
  // PDF points are 3/4 of a pixel, so 8/3 is twice the size on screen.
  const scale = Math.min(8 / 3, 12_000 / Math.max(size.width, size.height), Math.sqrt(60_000_000 / (size.width * size.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
  return canvas.toDataURL('image/png').split(',')[1];
}
