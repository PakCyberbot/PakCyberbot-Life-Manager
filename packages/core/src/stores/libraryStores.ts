import { moveReading, toLocalDateKey, type Highlight, type ReadingLog } from '@life-manager/shared';
import { createListStore } from './createListStore';

export const useHighlightsStore = createListStore<Highlight>('highlights', (h) => h.text || h.note || `Page ${h.page}`);
export const useReadingLogsStore = createListStore<ReadingLog>('readingLogs', (l) => l.date);

/** A longer move is a jump, not reading. */
const MOST_PAGES_AT_ONCE = 100;

let writes: Promise<unknown> = Promise.resolve();

/** Counts the pages between two places in a book as read today. */
export function logReading(bookId: string, from: number, to: number): Promise<unknown> {
  if (to <= from || to - from > MOST_PAGES_AT_ONCE) return writes;
  writes = writes
    .then(async () => {
      if (!useReadingLogsStore.getState().loaded) await useReadingLogsStore.getState().fetch();
      const store = useReadingLogsStore.getState();
      const date = toLocalDateKey(new Date());
      const id = `${bookId}:${date}`;
      const today = store.items.find((l) => l.id === id);
      const pages = moveReading(today, from, to);
      if (today) await store.update(id, pages);
      else await store.add({ id, bookId, date, ...pages });
    })
    .catch((err) => console.error('[reading log]', err));
  return writes;
}
