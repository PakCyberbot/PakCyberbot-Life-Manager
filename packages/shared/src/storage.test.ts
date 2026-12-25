import { describe, expect, it } from 'vitest';
import type { Goal, SavingsEntry, Task } from './index';
import { formatBytes, savingsTable, tasksTable, toCsv, toJsonList, unusedBookFiles } from './storage';

const at = { createdAt: '2026-01-02T10:00:00.000Z', updatedAt: '', deletedAt: null };

describe('storage', () => {
  it('finds PDFs whose book is gone, and nothing else', () => {
    const files = ['book-drive-b1.pdf', 'mine.pdf', 'old.pdf', 'notes.txt'].map((name) => ({ name }));
    expect(unusedBookFiles(files, [{ id: 'b1', filePath: 'C:\\x\\other.pdf' }], [{ filePath: '/data/files/mine.pdf' }])).toEqual([{ name: 'old.pdf' }]);
  });

  it('writes spreadsheets safely', () => {
    const csv = toCsv({ columns: ['A', 'B'], rows: [['=HYPERLINK("x")', -5], ['two\nlines, "quoted"', null], ['سلام', 1]] });
    expect(csv).toBe('\uFEFFA,B\r\n"\'=HYPERLINK(""x"")",-5\r\n"two\nlines, ""quoted""",\r\nسلام,1\r\n');
  });

  it('names goals and signs amounts', () => {
    const task = { id: 't', title: 'Do', status: 'todo', priority: 'high', dueDate: '2026-02-01', linkedGoalId: 'g', assignedWatchlist: 0, ...at } as Task;
    expect(JSON.parse(toJsonList(tasksTable([task], [{ id: 'g', title: 'Big goal' } as Goal], [])))[0]).toMatchObject({ task: 'Do', due: '2026-02-01', goal: 'Big goal', finished: null });
    const entry = (type: string, date: string) => ({ id: date, amount: 10, type, date, ...at }) as SavingsEntry;
    expect(savingsTable([entry('expense', '2026-01-02'), entry('add', '2026-01-01')], 'PKR').rows).toEqual([
      ['2026-01-01', 10, 'PKR', null],
      ['2026-01-02', -10, 'PKR', null],
    ]);
  });

  it('shows sizes', () => {
    expect([0, 10, 5 * 1024 * 1024, 2 * 1024 ** 3].map(formatBytes)).toEqual(['0 KB', '1 KB', '5.0 MB', '2.0 GB']);
  });
});
