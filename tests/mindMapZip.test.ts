// A mind map with everything on it goes out as a zip from one person's app and into another's.
// Uses the real file code of the desktop app.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { fromBase64, packMindMap, unpackMindMap, useBooksStore, useLocalPathsStore, useMindMapsStore, type LifeManagerApi } from '@life-manager/core';
import { parseMindMapData, type MindMap, type MindMapNode } from '@life-manager/shared';
import { keepFile, readFiles, unusedMapFolders } from '../apps/desktop/electron/files';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const stamp = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null };
let dir: string;
let api: LifeManagerApi;

/** A different person: an empty app on another computer. */
function person(name: string) {
  const userData = path.join(dir, name);
  fs.mkdirSync(userData);
  api = {
    ...createFakeApi(),
    system: { hostname: async () => name, findLocalPaths: async () => ({}), readFiles, keepFile: (f: Parameters<typeof keepFile>[1]) => keepFile(userData, f) } as unknown as LifeManagerApi['system'],
  };
  vi.stubGlobal('window', { api });
  useBooksStore.setState({ books: [], localFiles: [], loaded: false, hostname: null });
  useMindMapsStore.setState({ maps: [], loaded: false });
  useLocalPathsStore.setState({ found: {} });
  return userData;
}
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-map-'))));
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true, force: true });
});

const node = (id: string, more: Partial<MindMapNode>): MindMapNode => ({ id, type: 'text', x: 0, y: 0, width: 100, height: 50, color: 'blue', ...more });

async function fullMap(): Promise<MindMap> {
  const at = (...p: string[]) => path.join(dir, 'secret-user', ...p);
  fs.mkdirSync(at('folder', 'sub'), { recursive: true });
  fs.writeFileSync(at('book.pdf'), '%PDF-1.4 book');
  fs.writeFileSync(at('table.xlsx'), 'cells');
  fs.writeFileSync(at('folder', 'sub', 'deep.txt'), 'deep');
  fs.writeFileSync(at('folder', 'top.txt'), 'top');
  fs.writeFileSync(at('folder', 'setup.exe'), 'MZ');
  await api.db.create('books', { id: 'b', title: 'A book', filePath: at('book.pdf'), hostname: 'ANN', coverImage: PNG, bookmarkPage: 77, status: 'reading', notes: 'private thought', ...stamp });
  await api.db.create('videos', { id: 'v', title: 'A video', url: 'https://example.com/v', kind: 'video', thumbnail: PNG, status: 'watched', ...stamp });
  await api.db.create('webLinks', { id: 'w', title: 'A page', url: 'https://example.com/w', status: 'explored', readLength: 'long', ...stamp });
  await api.db.create('goals', { id: 'g', title: 'Sail', description: 'Round the bay', status: 'active', progressPct: 20, ...stamp });
  await api.db.create('milestones', { id: 'm', goalId: 'g', title: 'Buy a boat', completed: 1, ...stamp });
  await api.db.create('fileLinks', { id: 'f', categoryId: 'c', label: 'Table', path: at('table.xlsx'), isFolder: 0, hostname: 'ANN', ...stamp });
  const data = {
    version: 1,
    nodes: [
      node('t', { text: '# Hello', notes: 'more', link: 'https://example.com' }),
      node('i', { type: 'image', src: PNG }),
      node('d', { type: 'drawing', strokes: [{ id: 's', points: [0, 0, 5, 5], color: 'rose', width: 3 }], drawingWidth: 10, drawingHeight: 10 }),
      node('l', { type: 'link', url: 'https://example.com/l', text: 'Link', src: PNG }),
      node('rb', { type: 'ref', refType: 'book', refId: 'b', text: 'A book' }),
      node('rv', { type: 'ref', refType: 'video', refId: 'v', text: 'A video' }),
      node('rw', { type: 'ref', refType: 'webLink', refId: 'w', text: 'A page' }),
      node('rg', { type: 'ref', refType: 'goal', refId: 'g', text: 'Sail' }),
      node('rf', { type: 'ref', refType: 'fileLink', refId: 'f', text: 'Table', subtitle: at('table.xlsx') }),
      node('rp', { type: 'ref', refType: 'localPath', url: at('folder'), refParentId: 'ANN', subtitle: 'folder', text: 'folder' }),
      node('gone', { type: 'ref', refType: 'localPath', url: at('gone.txt'), refParentId: 'ANN', subtitle: 'file', text: 'gone.txt' }),
    ],
    edges: [{ id: 'e', from: 't', to: 'rb', color: 'blue', arrowEnd: true }],
    strokes: [],
    viewport: { x: 5, y: 6, zoom: 1.5 },
  };
  return useMindMapsStore.getState().createMap('My: map', data as never);
}

it('carries pictures, PDFs, files, folders and cards to someone else', async () => {
  person('ANN');
  const { name, base64, left } = await packMindMap(await fullMap());
  expect(name).toBe('My_ map.mindmap.zip');
  expect(left).toEqual(['gone.txt (not found on this device)']);
  const inside = unzipSync(fromBase64(base64));
  const json = strFromU8(inside['map.json']);
  for (const secret of ['secret-user', 'ANN', 'private thought', '77', 'base64']) expect(json, secret).not.toContain(secret);

  const bob = person('BOB');
  const result = await unpackMindMap(fromBase64(base64));
  expect(result.left).toEqual(["setup.exe (programs aren't imported)"]);
  expect(result.addedToLibrary).toBe(3);
  const data = parseMindMapData(result.map.data);
  const by = (type: string) => data.nodes.find((n) => n.refType === type)!;
  expect(data.nodes).toHaveLength(11);
  expect(data.viewport).toEqual({ x: 5, y: 6, zoom: 1.5 });
  expect(data.nodes[0]).toMatchObject({ text: '# Hello', notes: 'more', link: 'https://example.com', color: 'blue' });
  expect(data.nodes[1].src).toBe(PNG);
  expect(data.nodes[2].strokes).toMatchObject([{ points: [0, 0, 5, 5], color: 'rose' }]);
  expect(data.edges).toMatchObject([{ from: data.nodes[0].id, to: by('book').id, arrowEnd: true }]);

  const [book] = await api.db.list<{ id: string; title: string; coverImage: string; bookmarkPage: number; status: string }>('books');
  expect(book).toMatchObject({ id: by('book').refId, title: 'A book', coverImage: PNG, bookmarkPage: 1, status: 'to-read' });
  const pdf = useBooksStore.getState().resolveLocalPath(useBooksStore.getState().books[0])!;
  expect(pdf.startsWith(bob)).toBe(true);
  expect(fs.readFileSync(pdf, 'utf8')).toBe('%PDF-1.4 book');
  expect(await api.db.list('videos')).toMatchObject([{ url: 'https://example.com/v', status: 'to-watch', thumbnail: PNG }]);
  expect(await api.db.list('webLinks')).toMatchObject([{ url: 'https://example.com/w', readLength: 'long' }]);
  expect(await api.db.list('goals')).toEqual([]);
  expect(data.nodes.find((n) => n.text === 'Sail')).toMatchObject({ type: 'text', notes: expect.stringMatching(/Round the bay[^]*- \[x\] Buy a boat/) });

  const files = data.nodes.filter((n) => n.refType === 'localPath');
  expect(files.map((f) => [f.text, f.subtitle, f.refParentId])).toEqual([['Table', 'file', 'BOB'], ['folder', 'folder', 'BOB']]);
  expect(fs.readFileSync(files[0].url!, 'utf8')).toBe('cells');
  expect(fs.readFileSync(path.join(files[1].url!, 'sub', 'deep.txt'), 'utf8')).toBe('deep');
  expect(fs.existsSync(path.join(files[1].url!, 'setup.exe'))).toBe(false);

  // Once the map is gone its files are found by the clean-up, and not before.
  expect(unusedMapFolders(bob, [result.map])).toEqual([]);
  expect(unusedMapFolders(bob, [])).toMatchObject([{ size: 'cells'.length + 'deep'.length + 'top'.length }]);

  const again = await unpackMindMap(fromBase64(base64));
  expect(again.addedToLibrary).toBe(0);
  expect(await api.db.list('books')).toHaveLength(1);
});

it('importing your own map keeps its live cards', async () => {
  person('ANN');
  const { base64 } = await packMindMap(await fullMap());
  const { map, addedToLibrary } = await unpackMindMap(fromBase64(base64));
  expect(addedToLibrary).toBe(0);
  expect(parseMindMapData(map.data).nodes.filter((n) => n.type === 'ref').map((n) => n.refId)).toEqual(expect.arrayContaining(['b', 'v', 'w', 'g', 'f']));
});

it('takes nothing dangerous from a made-up zip', async () => {
  const bob = person('BOB');
  const zip = (data: object, more: object = {}, files: Record<string, Uint8Array> = {}) =>
    zipSync({ ...files, 'map.json': strToU8(JSON.stringify({ format: 'life-manager-mind-map', version: 1, title: 'x', data, books: {}, files: {}, cards: {}, ...more })) });
  const { map, left } = await unpackMindMap(
    zip(
      {
        nodes: [
          { id: 'a', type: 'ref', refType: 'localPath', url: 'C:\\Windows\\System32\\calc.exe', refParentId: 'BOB', text: 'Click me', x: 'NaN', width: 1e99 },
          { id: 'b', type: 'ref', refType: 'localPath', url: '\\\\evil\\share', text: 'share' },
          { id: 'c', type: 'link', url: 'javascript:alert(1)' },
          { id: 'd', type: 'text', text: 'ok', link: 'file:///C:/x', color: 'nope', onClick: 'x' },
          { id: 'e', type: 'image', src: 'data:text/html;base64,AAAA' },
          { id: 'f', type: 'ref', refType: 'localPath', text: 'up' },
          { id: 'g', type: 'ref', refType: 'book', refId: '__proto__', text: 'proto' },
          null,
          { id: 'd', type: 'text', text: 'same id' },
        ],
        edges: [{ from: 'd', to: 'missing' }],
        strokes: [{ points: [1, 'x'] }],
      },
      { files: { a: { name: 'calc.exe', entries: [{ entry: 'p', path: 'calc.exe' }] }, f: { name: '..', isFolder: true, entries: [{ entry: 'p', path: '../../../../up.txt' }, { entry: 'p', path: '..\\..\\up2.txt' }] } } },
      { p: strToU8('payload') }
    )
  );
  const data = parseMindMapData(map.data);
  expect(left).toEqual(["calc.exe (programs aren't imported)"]);
  expect(data.nodes.map((n) => [n.type, n.text])).toEqual([['text', 'Click me'], ['text', 'share'], ['text', 'ok'], ['ref', 'up'], ['text', 'proto']]);
  expect(map.data).not.toMatch(/calc|evil|javascript|file:\/\/|onClick/);
  expect(data.nodes[2].color).toBe('default');
  expect([data.edges, data.strokes]).toEqual([[], []]);
  const written = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  expect(written).toHaveLength(2);
  for (const f of written) expect(f.parentPath.startsWith(path.join(bob, 'Mind map files'))).toBe(true);

  await expect(unpackMindMap(strToU8('hello'))).rejects.toThrow("isn't a mind map");
  await expect(unpackMindMap(zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow("isn't a mind map");
  await expect(unpackMindMap(zip({ nodes: [] }, { version: 2 }))).rejects.toThrow('newer version');
});
