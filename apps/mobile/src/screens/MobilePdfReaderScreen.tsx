import { Filesystem } from '@capacitor/filesystem';
import { base64ToBytes, PdfReader } from '@life-manager/ui';
import type { Book } from '@life-manager/shared';

/** The shared reader, fed from this phone's storage. `book.filePath` must be the copy on this phone. */
export function MobilePdfReaderScreen({ book, onClose }: { book: Book; onClose: () => void }) {
  return (
    <PdfReader
      book={book}
      onClose={onClose}
      load={async () => {
        if (!book.filePath) throw new Error('No file linked to this book.');
        // No `directory`: the path is already a full one.
        const { data } = await Filesystem.readFile({ path: book.filePath });
        return base64ToBytes(data as string);
      }}
    />
  );
}
