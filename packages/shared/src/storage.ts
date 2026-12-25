// What the app keeps on this device, and getting lists out of it.

import type { Book, Goal, Milestone, SavingsEntry, Task } from './index';
import { toLocalDateKey } from './index';

export interface StoragePart {
  id: 'database' | 'pictures' | 'books' | 'backups';
  bytes: number;
  count?: number;
}

export interface StorageUse {
  parts: StoragePart[];
  /** Pictures and PDFs that belong to nothing any more. */
  unusedBytes: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024))} KB`;
  return bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** PDFs in the app's own folder whose book is gone. `books` must include those in Trash. */
export function unusedBookFiles<T extends { name: string }>(
  files: T[],
  books: { id: string; filePath?: string | null }[],
  localFiles: { filePath: string }[]
): T[] {
  const names = new Set([...books, ...localFiles].map((b) => b.filePath?.split(/[\\/]/).pop()).filter(Boolean));
  return files.filter((f) => /\.pdf$/i.test(f.name) && !names.has(f.name) && !books.some((b) => f.name.includes(b.id)));
}

type Cell = string | number | null;
export type ListId = 'savings' | 'tasks' | 'books';
export interface ListTable {
  columns: string[];
  rows: Cell[][];
}

const day = (iso: string | null | undefined) => (iso ? (iso.length > 10 ? toLocalDateKey(new Date(iso)) : iso) : null);

export function savingsTable(entries: SavingsEntry[], currency: string): ListTable {
  return {
    columns: ['Date', 'Amount', 'Currency', 'Note'],
    rows: [...entries]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => [day(e.date), e.type === 'add' ? e.amount : -e.amount, currency, e.note ?? null]),
  };
}

export function tasksTable(tasks: Task[], goals: Goal[], milestones: Milestone[]): ListTable {
  const goalOf = new Map(goals.map((g) => [g.id, g.title]));
  const milestoneOf = new Map(milestones.map((m) => [m.id, m.title]));
  return {
    columns: ['Task', 'Status', 'Priority', 'Due', 'Goal', 'Milestone', 'Notes', 'Added', 'Finished'],
    rows: tasks.map((t) => [
      t.title,
      t.status,
      t.priority,
      day(t.dueDate),
      goalOf.get(t.linkedGoalId ?? '') ?? null,
      milestoneOf.get(t.linkedMilestoneId ?? '') ?? null,
      t.notes ?? null,
      day(t.createdAt),
      day(t.completedAt),
    ]),
  };
}

export function booksTable(books: Book[]): ListTable {
  return {
    columns: ['Title', 'Status', 'Page', 'Pages', 'Tags', 'Goal', 'Notes', 'Added', 'Finished'],
    rows: books.map((b) => [b.title, b.status, b.bookmarkPage, b.pageCount ?? null, b.tags ?? null, b.category ?? null, b.notes ?? null, day(b.createdAt), day(b.finishedAt)]),
  };
}

/** For spreadsheets. Text that a spreadsheet would run as a formula (a title taken from a web page
 * can say anything) gets a leading apostrophe. */
export function toCsv({ columns, rows }: ListTable): string {
  const cell = (value: Cell) => {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // The first character tells Excel the file is UTF-8.
  return `\uFEFF${[columns, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function toJsonList({ columns, rows }: ListTable): string {
  const key = (column: string) => column[0].toLowerCase() + column.slice(1);
  return JSON.stringify(rows.map((row) => Object.fromEntries(columns.map((c, i) => [key(c), row[i]]))), null, 2);
}
