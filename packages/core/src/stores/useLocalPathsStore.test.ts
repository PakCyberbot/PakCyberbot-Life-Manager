import { beforeEach, expect, it, vi } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useBooksStore, useFileManagerStore, useLocalPathsStore } from '../index';
import type { LifeManagerApi } from '../api';

const stamp = { createdAt: 'x', updatedAt: 'x', deletedAt: null };
const book = (id: string, filePath: string | null, hostname: string | null) => ({ id, title: id, filePath, hostname, bookmarkPage: 1, status: 'to-read', ...stamp });
const here: Record<string, string> = { 'G:\\My Drive\\a.pdf': 'H:\\My Drive\\a.pdf', 'G:\\My Drive\\b.pdf': 'G:\\My Drive\\b.pdf' };
const opened: string[] = [];

beforeEach(async () => {
  opened.length = 0;
  const api: LifeManagerApi = {
    ...createFakeApi(),
    system: {
      hostname: async () => 'HOME',
      findLocalPaths: async (paths: string[]) => Object.fromEntries(paths.filter((p) => here[p]).map((p) => [p, here[p]])),
      openLocalPath: async (p: string) => (opened.push(p), { ok: true }),
    } as unknown as LifeManagerApi['system'],
  };
  vi.stubGlobal('window', { api });
  useLocalPathsStore.setState({ found: {} });
  useBooksStore.setState({ hostname: null });
  for (const b of [book('moved', 'G:\\My Drive\\a.pdf', 'WORK'), book('away', 'C:\\Users\\x\\c.pdf', 'WORK'), book('copy', null, null), book('mine', 'D:\\d.pdf', 'HOME')]) await api.db.create('books', b);
  await api.db.create('bookLocalFiles', { id: 'l', bookId: 'copy', hostname: 'WORK', filePath: 'G:\\My Drive\\b.pdf', ...stamp });
  for (const path of ['G:\\My Drive\\a.pdf', 'D:\\Work']) await api.db.create('fileLinks', { id: path, categoryId: 'c', label: 'x', path, isFolder: 0, hostname: 'WORK', ...stamp });
});

it('a book added on another computer opens where a cloud drive has it here', async () => {
  await useBooksStore.getState().fetchBooks();
  await useBooksStore.getState().locateFiles();
  const { books, resolveLocalPath } = useBooksStore.getState();
  expect(Object.fromEntries(books.map((b) => [b.id, resolveLocalPath(b)]))).toEqual({ moved: 'H:\\My Drive\\a.pdf', away: null, copy: 'G:\\My Drive\\b.pdf', mine: 'D:\\d.pdf' });
});

it('so does a File Manager link, and others still say where they are', async () => {
  await useFileManagerStore.getState().fetchAll();
  await useLocalPathsStore.getState().locate(Object.keys(here));
  const [cloud, other] = useFileManagerStore.getState().links;
  expect(await useFileManagerStore.getState().openLink(cloud)).toEqual({ ok: true });
  expect(await useFileManagerStore.getState().openLink(other)).toEqual({ ok: false, error: 'Only available on WORK.' });
  expect(opened).toEqual(['H:\\My Drive\\a.pdf']);
});
