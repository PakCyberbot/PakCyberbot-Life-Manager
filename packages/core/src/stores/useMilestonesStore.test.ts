import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useBooksStore } from './useBooksStore';
import { useFeedbackStore } from './useFeedbackStore';
import { useMilestonesStore } from './useMilestonesStore';
import { useTasksStore } from './useTasksStore';

const store = () => useMilestonesStore.getState();
const titles = () => store().byGoalId.g.map((m) => m.title);
let api: ReturnType<typeof createFakeApi>;

beforeEach(async () => {
  api = createFakeApi();
  api.system = { hostname: async () => 'this-pc', readFileAsBase64: async () => 'cGRm' } as unknown as typeof api.system;
  (globalThis as unknown as { window: { api: typeof api } }).window.api = api;
  useMilestonesStore.setState({ byGoalId: {} });
  useTasksStore.setState({ tasks: [], loaded: true });
  useBooksStore.setState({ books: [], localFiles: [], hostname: null, loaded: true });
  useFeedbackStore.setState({ toasts: [] });
});

describe('milestone order', () => {
  it('survives moving and reloading, and new ones go last', async () => {
    for (const t of ['A', 'B', 'C']) await store().addMilestone('g', t);
    await store().moveMilestone('g', store().byGoalId.g[2].id, 0);
    expect(titles()).toEqual(['C', 'A', 'B']);
    await store().addMilestone('g', 'D');
    await store().fetchForGoal('g');
    expect(titles()).toEqual(['C', 'A', 'B', 'D']);
  });

  it('works for milestones made before reordering existed', async () => {
    for (const [i, title] of ['Old 1', 'Old 2', 'Old 3'].entries()) {
      await api.db.create('milestones', { id: `o${i}`, goalId: 'g', title, completed: 0, createdAt: `2025-01-0${i + 1}`, deletedAt: null });
    }
    await store().fetchForGoal('g');
    await store().addMilestone('g', 'New');
    await store().fetchForGoal('g');
    expect(titles()).toEqual(['Old 1', 'Old 2', 'Old 3', 'New']);
    await store().moveMilestone('g', 'o0', 1);
    await store().fetchForGoal('g');
    expect(titles()).toEqual(['Old 2', 'Old 1', 'Old 3', 'New']);
  });
});

describe('finished tasks', () => {
  const tasks = () => useTasksStore.getState();

  it('records when a task was finished, and forgets it when reopened', async () => {
    const t = await tasks().addTask({ title: 'Pay bill', priority: 'low' });
    await tasks().setStatus(t.id, 'done');
    expect(tasks().tasks[0].completedAt).toBeTruthy();
    await tasks().setStatus(t.id, 'todo');
    expect(tasks().tasks[0].completedAt).toBeNull();
  });

  it('clearing several shows one message whose Undo brings them all back', async () => {
    const ids = [];
    for (const title of ['a', 'b', 'c']) ids.push((await tasks().addTask({ title, priority: 'low' })).id);
    await tasks().removeTasks(ids.slice(0, 2));
    expect(tasks().tasks.map((t) => t.title)).toEqual(['c']);
    const { toasts } = useFeedbackStore.getState();
    expect(toasts).toHaveLength(1);
    await toasts[0].onAction!();
    expect(tasks().tasks.map((t) => t.title).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('attaching a PDF to a book', () => {
  it('replaces this device’s file and leaves another device’s alone', async () => {
    const books = () => useBooksStore.getState();
    const book = { ...(await books().addBook({ title: 'Book' })), filePath: 'D:/other.pdf', hostname: 'other-pc' };
    useBooksStore.setState({ books: [book] });
    await books().attachFile(book.id, 'C:/mine.pdf');
    await books().attachFile(book.id, 'C:/newer.pdf');
    expect(books().resolveLocalPath(books().books[0])).toBe('C:/newer.pdf');
    expect(books().books[0]).toMatchObject({ filePath: 'D:/other.pdf', hostname: 'other-pc' });
    expect(books().localFiles).toHaveLength(1);
  });

  it('sends the new file to Drive when the book is synced', async () => {
    const books = () => useBooksStore.getState();
    const sent: string[] = [];
    api.drive = { uploadBookFile: async (_b: string, name: string) => (sent.push(name), { ok: true, fileId: 'f1' }) } as unknown as typeof api.drive;
    const book = await books().addBook({ title: 'Book', filePath: 'C:/a.pdf' });
    await books().updateBook(book.id, { syncedToDrive: 1, driveFileId: 'f1' });
    expect(await books().attachFile(book.id, 'C:/b.pdf')).toEqual({ ok: true });
    expect(sent).toEqual([`${book.id}.pdf`]);
  });
});
