import { Directory, Filesystem } from '@capacitor/filesystem';
import { useBooksStore } from '@life-manager/core';
import { readPdfInfo } from '@life-manager/ui';

/** Reading a file into memory to draw its cover isn't worth it for a huge one. */
const MAX_COVER_BYTES = 60 * 1024 * 1024;

/** Adds a PDF that already lies in the app's own storage, and fills in its cover and pages after. */
export async function addPdf(title: string, fileName: string): Promise<void> {
  const { uri } = await Filesystem.getUri({ path: fileName, directory: Directory.Data });
  const book = await useBooksStore.getState().addBook({ title, filePath: uri.replace(/^file:\/\//, '') });
  void (async () => {
    const { size } = await Filesystem.stat({ path: fileName, directory: Directory.Data });
    if (size > MAX_COVER_BYTES) return;
    const { data } = await Filesystem.readFile({ path: fileName, directory: Directory.Data });
    const info = await readPdfInfo(data as string);
    if (info) await useBooksStore.getState().updateBook(book.id, { coverImage: info.cover, pageCount: info.pages });
  })().catch((err) => console.warn('[library] no cover:', err));
}
