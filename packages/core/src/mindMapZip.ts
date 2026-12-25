// A mind map as one .zip with everything on it, for keeping or for someone else's Life Manager:
//   map.json    the map, with pictures and files named instead of included
//   pictures/   its images
//   files/      book PDFs, and the files and folders behind cards
//
// A zip can come from anyone, so nothing in one is trusted: every field is checked on the way in,
// addresses must be web addresses, a path only ever comes from a file this app just saved, and
// programs aren't saved at all.

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import {
  formatDate,
  isRunnableFile,
  newId,
  nowIso,
  parseMindMapData,
  safeFileName,
  type Book,
  type CalendarEvent,
  type FileLink,
  type Goal,
  type Milestone,
  type MindMap,
  type MindMapData,
  type MindMapNode,
  type MindMapRefType,
  type MindMapStroke,
  type Task,
  type Video,
  type WebLink,
} from '@life-manager/shared';
import { getApi } from './api';
import { fromBase64, toBase64 } from './bytes';
import { useBooksStore } from './stores/useBooksStore';
import { pathHere, useLocalPathsStore } from './stores/useLocalPathsStore';
import { useMindMapsStore } from './stores/useMindMapsStore';
import { useVideosStore } from './stores/useVideosStore';
import { useWebLinksStore } from './stores/useWebLinksStore';

const FORMAT = 'life-manager-mind-map';
/** Together; a Save dialog hands the whole file over in one piece. */
const MAX_FILES_BYTES = 250 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 700 * 1024 * 1024;
const MAX_ENTRIES = 10_000;

interface PackedFile {
  name: string;
  isFolder: boolean;
  /** Entries in the zip and, for a folder, where each belongs inside it. */
  entries: { entry: string; path: string }[];
}

interface PackedMap {
  format: typeof FORMAT;
  version: 1;
  title: string;
  data: MindMapData;
  books: Record<string, { title: string; tags?: string | null; pageCount?: number | null; cover?: string; file?: PackedFile }>;
  videos: Record<string, { title: string; url: string; kind: Video['kind']; minutes?: number | null; tags?: string | null; thumbnail?: string }>;
  webLinks: Record<string, { title: string; url: string; readLength: WebLink['readLength']; tags?: string | null; previewImage?: string; favicon?: string }>;
  /** Node id → the file or folder behind its card. */
  files: Record<string, PackedFile>;
  /** Node id → what a goal, task or event said, for someone who doesn't have it. */
  cards: Record<string, { title: string; details: string }>;
}

const PICTURE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp', avif: 'image/avif' };
const extensionOf = (type: string) => Object.entries(PICTURE_TYPES).find(([, t]) => t === type)?.[0] ?? (/icon/.test(type) ? 'ico' : null);

// --- Export ---------------------------------------------------------------------------------

export interface MindMapZip {
  name: string;
  base64: string;
  /** Files that couldn't go in, and why. */
  left: string[];
}

export async function packMindMap(map: MindMap): Promise<MindMapZip> {
  const { db, system } = getApi();
  const data = parseMindMapData(map.data);
  const zip: Zippable = {};
  const left: string[] = [];
  const packed: PackedMap = { format: FORMAT, version: 1, title: map.title, data, books: {}, videos: {}, webLinks: {}, files: {}, cards: {} };

  const pictures = new Map<string, string>();
  const picture = (src: string | null | undefined): string | undefined => {
    const m = src?.match(/^data:([\w/+.-]+);base64,(.*)$/s);
    const extension = m && extensionOf(m[1]);
    if (!m || !extension) return undefined;
    let entry = pictures.get(src!);
    if (!entry) {
      entry = `pictures/${pictures.size + 1}.${extension}`;
      pictures.set(src!, entry);
      zip[entry] = [fromBase64(m[2]), { level: 0 }];
    }
    return entry;
  };

  let room = MAX_FILES_BYTES;
  let count = 0;
  const packFile = async (path: string, title: string): Promise<PackedFile | undefined> => {
    const read = await system.readFiles(path, room);
    if (!read.ok) {
      left.push(`${title} (${read.reason === 'too-big' ? 'too big' : 'not found on this device'})`);
      return undefined;
    }
    const name = safeFileName(path.split(/[\\/]/).filter(Boolean).pop() ?? title);
    const file: PackedFile = { name, isFolder: read.isFolder, entries: [] };
    const base = `files/${++count}`;
    for (const f of read.files) {
      const bytes = fromBase64(f.base64);
      room -= bytes.length;
      const inside = f.path.split('/').map(safeFileName).join('/');
      const entry = read.isFolder ? `${base} ${name}/${inside}` : `${base} ${name}`;
      zip[entry] = bytes;
      file.entries.push({ entry, path: inside });
    }
    return file;
  };

  if (data.nodes.some((n) => n.refType === 'book')) {
    if (!useBooksStore.getState().loaded) await useBooksStore.getState().fetchBooks();
    await useBooksStore.getState().locateFiles();
  }
  const hostname = await system.hostname();

  data.nodes = await inOrder(data.nodes, async (node) => {
    const out: MindMapNode = { ...node, src: picture(node.src), favicon: picture(node.favicon) };
    if (node.type !== 'ref' || !node.refType) return out;
    // The other computer's folders, and the user's name in them, are nobody else's business.
    if (node.refType === 'localPath' || node.refType === 'fileLink') {
      delete out.url;
      delete out.refParentId;
      delete out.subtitle;
    }
    const id = node.refId ?? '';
    if (node.refType === 'book') {
      const book = await db.get<Book>('books', id);
      if (book && !packed.books[id]) {
        const path = useBooksStore.getState().resolveLocalPath(book);
        if (!path) left.push(`${book.title} (its PDF isn't on this device)`);
        packed.books[id] = { title: book.title, tags: book.tags, pageCount: book.pageCount, cover: picture(book.coverImage), file: path ? await packFile(path, book.title) : undefined };
      }
    } else if (node.refType === 'video') {
      const v = await db.get<Video>('videos', id);
      if (v) packed.videos[id] = { title: v.title, url: v.url, kind: v.kind, minutes: v.minutes, tags: v.tags, thumbnail: picture(v.thumbnail) };
    } else if (node.refType === 'webLink') {
      const l = await db.get<WebLink>('webLinks', id);
      if (l) packed.webLinks[id] = { title: l.title, url: l.url, readLength: l.readLength, tags: l.tags, previewImage: picture(l.previewImage), favicon: picture(l.favicon) };
    } else if (node.refType === 'fileLink' || node.refType === 'localPath') {
      const link = node.refType === 'fileLink' ? await db.get<FileLink>('fileLinks', id) : null;
      const [path, owner] = link ? [link.path, link.hostname] : [node.url, node.refParentId];
      if (link) out.text = link.label;
      const title = out.text || 'A file';
      if (path) await useLocalPathsStore.getState().locate([path]);
      const here = pathHere(path, owner, hostname, useLocalPathsStore.getState().found);
      if (!here) left.push(`${title} (not found on this device)`);
      const file = here ? await packFile(here, title) : undefined;
      if (file) packed.files[node.id] = file;
    } else {
      const card = await describe(node.refType, id);
      if (card) packed.cards[node.id] = card;
    }
    return out;
  });

  zip['map.json'] = strToU8(JSON.stringify(packed));
  zip['READ ME.txt'] = strToU8('A mind map from Life Manager, with its pictures and files.\r\nTo open it: Life Manager, Mind Maps, Import.\r\n');
  return { name: `${safeFileName(map.title)}.mindmap.zip`, base64: toBase64(zipSync(zip, { level: 3 })), left };
}

async function inOrder<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (const item of items) out.push(await work(item));
  return out;
}

/** A goal, milestone, task or event in words. */
async function describe(type: MindMapRefType, id: string): Promise<{ title: string; details: string } | null> {
  const { db } = getApi();
  const lines = (...all: (string | null | undefined | false)[]) => all.filter(Boolean).join('\n');
  const day = (label: string, date: string | null | undefined) => date && `${label}: ${formatDate(date)}`;
  const box = (done: boolean, title: string) => `- [${done ? 'x' : ' '}] ${title}`;
  if (type === 'goal') {
    const goal = await db.get<Goal>('goals', id);
    if (!goal) return null;
    const [milestones, tasks] = [await db.list<Milestone>('milestones', { goalId: id }), await db.list<Task>('tasks', { linkedGoalId: id })];
    return {
      title: goal.title,
      details: lines(goal.description, `Status: ${goal.status}, ${goal.progressPct}%`, day('Target', goal.targetDate), ...milestones.map((m) => box(!!m.completed, m.title)), ...tasks.map((t) => box(t.status === 'done', t.title))),
    };
  }
  if (type === 'milestone') {
    const m = await db.get<Milestone>('milestones', id);
    return m && { title: m.title, details: lines(m.completed ? 'Done' : 'Not done yet', day('Due', m.dueDate)) };
  }
  if (type === 'task') {
    const t = await db.get<Task>('tasks', id);
    return t && { title: t.title, details: lines(t.notes, `Status: ${t.status.replace('-', ' ')}`, day('Due', t.dueDate)) };
  }
  if (type === 'event') {
    const e = await db.get<CalendarEvent>('events', id);
    return e && { title: e.title, details: lines(e.description, e.allDay ? formatDate(e.startAt) : new Date(e.startAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })) };
  }
  return null;
}

// --- Import ---------------------------------------------------------------------------------

export interface ImportedMindMap {
  map: MindMap;
  /** Files that weren't saved, and why. */
  left: string[];
  /** Books, videos and links that are new in this Library. */
  addedToLibrary: number;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const object = (v: unknown): Loose => (isObject(v) ? v : {});
const text = (v: unknown, max = 20_000): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);
const number = (v: unknown, fallback: number, min = -1e6, max = 1e6): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | undefined => all.find((x) => x === v);
const webAddress = (v: unknown): string | undefined => {
  const url = text(v, 4000);
  return url && /^https?:\/\/[^\s]+$/i.test(url) ? url : undefined;
};
/** Own keys only, so an id like "__proto__" finds nothing. */
const lookup = (table: unknown, key: string): Loose | null => (isObject(table) && Object.hasOwn(table, key) && isObject(table[key]) ? (table[key] as Loose) : null);

const COLORS = ['default', 'violet', 'blue', 'amber', 'emerald', 'rose', 'teal', 'ink'] as const;
const TYPES = ['text', 'image', 'emoji', 'shape', 'drawing', 'link', 'ref'] as const;
const REFS = ['goal', 'milestone', 'task', 'book', 'video', 'webLink', 'fileLink', 'localPath', 'event'] as const;
const SHAPES = ['rectangle', 'rounded', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'parallelogram', 'arrow', 'heart', 'speech'] as const;
const LABELS = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
const REF_TABLE: Partial<Record<MindMapRefType, string>> = { goal: 'goals', milestone: 'milestones', task: 'tasks', event: 'events', book: 'books', video: 'videos', webLink: 'webLinks', fileLink: 'fileLinks' };

function readStroke(v: unknown): MindMapStroke | null {
  const s = object(v);
  if (!Array.isArray(s.points) || s.points.length < 2 || s.points.some((p) => typeof p !== 'number' || !Number.isFinite(p))) return null;
  return { id: newId(), points: s.points.slice(0, s.points.length - (s.points.length % 2)) as number[], color: oneOf(s.color, COLORS) ?? 'ink', width: number(s.width, 4, 0.5, 100) };
}
const readStrokes = (v: unknown) => (Array.isArray(v) ? v.map(readStroke).filter((s): s is MindMapStroke => !!s) : []);

/** Throws an Error with a message for the user when the file isn't a mind map. */
export async function unpackMindMap(bytes: Uint8Array): Promise<ImportedMindMap> {
  const notAMap = new Error("That file isn't a mind map from Life Manager.");
  let total = 0;
  let entries = 0;
  let tooBig = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UNPACKED_BYTES || ++entries > MAX_ENTRIES) tooBig = true;
        return !tooBig;
      },
    });
  } catch {
    throw notAMap;
  }
  if (tooBig) throw new Error('That mind map is too big to import.');
  const entry = (name: unknown): Uint8Array | null => (typeof name === 'string' && Object.hasOwn(files, name) ? files[name] : null);

  let packed: Loose;
  try {
    packed = object(JSON.parse(strFromU8(entry('map.json')!)));
  } catch {
    throw notAMap;
  }
  if (packed.format !== FORMAT || !isObject(packed.data)) throw notAMap;
  if (packed.version !== 1) throw new Error('That mind map was made by a newer version of Life Manager. Update the app, then try again.');

  const { db, system } = getApi();
  const hostname = await system.hostname();
  const left: string[] = [];
  let addedToLibrary = 0;
  /** One folder per import, named so that clean-up can tell which map it belongs to. */
  const folder = newId();

  const picture = (name: unknown): string | null => {
    const data = entry(name);
    const type = data && PICTURE_TYPES[(name as string).split('.').pop()!.toLowerCase()];
    return type ? `data:${type};base64,${toBase64(data)}` : null;
  };

  /** Saves what's behind a card and answers its path, or null. */
  const keep = async (raw: unknown, own: string): Promise<{ path: string; isFolder: boolean } | null> => {
    const file = object(raw);
    const name = safeFileName(text(file.name, 300) ?? 'file');
    const isFolder = file.isFolder === true;
    let path: string | null = null;
    for (const item of Array.isArray(file.entries) ? file.entries.map(object) : []) {
      const data = entry(item.entry);
      const inside = (text(item.path, 1000) ?? '').split('/').map(safeFileName);
      const parts = isFolder ? [own, name, ...inside] : [own, name];
      if (!data) continue;
      if (isRunnableFile(parts[parts.length - 1])) {
        left.push(`${parts[parts.length - 1]} (programs aren't imported)`);
        continue;
      }
      const saved = await system.keepFile({ folder: `maps/${folder}`, path: parts, base64: toBase64(data) });
      if (!saved) left.push(`${parts[parts.length - 1]} (couldn't be saved)`);
      else path ??= isFolder ? saved.split(/([\\/])/).slice(0, -2 * inside.length).join('') : saved;
    }
    return path ? { path, isFolder } : null;
  };

  const library = new Map<string, string | null>();
  const once = async (key: string, make: () => Promise<string | null>) => {
    if (!library.has(key)) library.set(key, await make());
    return library.get(key)!;
  };
  const stamp = () => ({ id: newId(), createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null });

  const addBook = async (id: string): Promise<string | null> => {
    const b = lookup(packed.books, id);
    const title = b && text(b.title, 500)?.trim();
    if (!b || !title) return null;
    const store = useBooksStore.getState();
    if (!store.loaded) await store.fetchBooks();
    const same = useBooksStore.getState().books.find((x) => x.title.trim().toLowerCase() === title.toLowerCase());
    const book = same ?? (await store.addBook({ title, tags: text(b.tags, 500), pageCount: Math.round(number(b.pageCount, 0, 0, 100_000)) || null }));
    if (!same) {
      addedToLibrary++;
      const coverImage = picture(b.cover);
      if (coverImage) await store.updateBook(book.id, { coverImage });
    }
    const file = object(b.file);
    const pdf = entry(object(Array.isArray(file.entries) ? file.entries[0] : null).entry);
    if (pdf && !store.resolveLocalPath(book)) {
      const isPdf = strFromU8(pdf.subarray(0, 1024), true).includes('%PDF');
      const path = isPdf ? await system.keepFile({ folder: 'books', path: [`${book.id}.pdf`], base64: toBase64(pdf) }) : null;
      if (path) await store.attachFile(book.id, path);
      else left.push(`${title} (${isPdf ? "couldn't be saved" : 'not a PDF'})`);
    }
    return book.id;
  };
  const addVideo = async (id: string): Promise<string | null> => {
    const v = lookup(packed.videos, id);
    const url = v && webAddress(v.url);
    if (!v || !url) return null;
    const same = (await db.list<Video>('videos')).find((x) => x.url === url);
    if (same) return same.id;
    const row: Video = { ...stamp(), title: text(v.title, 500) || url, url, kind: v.kind === 'playlist' ? 'playlist' : 'video', minutes: Math.round(number(v.minutes, 0, 0, 100_000)) || null, tags: text(v.tags, 500) ?? null, thumbnail: picture(v.thumbnail), status: 'to-watch', notes: null };
    await db.create('videos', row);
    addedToLibrary++;
    return row.id;
  };
  const addWebLink = async (id: string): Promise<string | null> => {
    const l = lookup(packed.webLinks, id);
    const url = l && webAddress(l.url);
    if (!l || !url) return null;
    const same = (await db.list<WebLink>('webLinks')).find((x) => x.url === url);
    if (same) return same.id;
    const row: WebLink = { ...stamp(), title: text(l.title, 500) || url, url, readLength: l.readLength === 'long' ? 'long' : 'short', tags: text(l.tags, 500) ?? null, previewImage: picture(l.previewImage), favicon: picture(l.favicon), status: 'to-explore', notes: null };
    await db.create('webLinks', row);
    addedToLibrary++;
    return row.id;
  };

  const readNode = async (raw: Loose, id: string): Promise<MindMapNode | null> => {
    const type = oneOf(raw.type, TYPES);
    const oldId = text(raw.id, 200) ?? '';
    if (!type) return null;
    const node: MindMapNode = {
      id,
      type,
      x: number(raw.x, 0),
      y: number(raw.y, 0),
      width: number(raw.width, 160, 8, 20_000),
      height: number(raw.height, 48, 8, 20_000),
      color: oneOf(raw.color, COLORS) ?? 'default',
      text: text(raw.text),
      subtitle: text(raw.subtitle, 500),
      notes: text(raw.notes, 200_000),
      link: webAddress(raw.link),
      shape: oneOf(raw.shape, ['rounded', 'pill', 'plain'] as const),
      shapeKind: oneOf(raw.shapeKind, SHAPES),
      fontSize: oneOf(raw.fontSize, ['sm', 'md', 'lg', 'xl', 'xxl'] as const),
      align: oneOf(raw.align, ['left', 'center', 'right'] as const),
      fill: oneOf(raw.fill, ['solid', 'none'] as const),
      labelPosition: oneOf(raw.labelPosition, LABELS),
      fixedHeight: raw.fixedHeight === true || undefined,
    };
    if (type === 'image') {
      const src = picture(raw.src);
      return src ? { ...node, src } : null;
    }
    if (type === 'drawing') return { ...node, strokes: readStrokes(raw.strokes), drawingWidth: number(raw.drawingWidth, node.width, 1), drawingHeight: number(raw.drawingHeight, node.height, 1) };
    if (type === 'link') {
      const url = webAddress(raw.url);
      return url ? { ...node, url, src: picture(raw.src) ?? undefined, favicon: picture(raw.favicon) } : null;
    }
    if (type !== 'ref') return node;

    const refType = oneOf(raw.refType, REFS);
    if (!refType) return null;
    const refId = text(raw.refId, 200) ?? '';
    const refParentId = text(raw.refParentId, 200);
    // Someone importing their own map: the real thing is still here.
    const table = REF_TABLE[refType];
    if (table && refId && (await db.get(table, refId))) return { ...node, refType, refId, refParentId };

    const added =
      refType === 'book' ? await once(`b${refId}`, () => addBook(refId)) : refType === 'video' ? await once(`v${refId}`, () => addVideo(refId)) : refType === 'webLink' ? await once(`w${refId}`, () => addWebLink(refId)) : null;
    if (added) return { ...node, refType, refId: added };

    if (refType === 'localPath' || refType === 'fileLink') {
      const file = lookup(packed.files, oldId);
      const saved = file && (await keep(file, String(++fileCount)));
      if (saved) return { ...node, refType: 'localPath', refParentId: hostname, url: saved.path, subtitle: saved.isFolder ? 'folder' : 'file' };
    }
    // Otherwise what it said, as an ordinary idea.
    const card = lookup(packed.cards, oldId);
    const title = (card && text(card.title, 500)) || node.text || 'Untitled';
    const details = [card && text(card.details), node.notes].filter(Boolean).join('\n\n');
    return { ...node, type: 'text', subtitle: undefined, fixedHeight: undefined, text: title, notes: details || undefined };
  };

  let fileCount = 0;
  const newIds = new Map<string, string>();
  const nodes: MindMapNode[] = [];
  const source = packed.data as Loose;
  for (const raw of Array.isArray(source.nodes) ? source.nodes.map(object) : []) {
    const oldId = text(raw.id, 200);
    if (!oldId || newIds.has(oldId)) continue;
    const node = await readNode(raw, newId());
    if (!node) continue;
    newIds.set(oldId, node.id);
    nodes.push(JSON.parse(JSON.stringify(node)) as MindMapNode);
  }
  const edges = (Array.isArray(source.edges) ? source.edges.map(object) : []).flatMap((e) => {
    const [from, to] = [newIds.get(String(e.from)), newIds.get(String(e.to))];
    return from && to ? [{ id: newId(), from, to, color: oneOf(e.color, COLORS) ?? ('default' as const), arrowStart: e.arrowStart === true, arrowEnd: e.arrowEnd === true }] : [];
  });
  const view = object(source.viewport);
  const data: MindMapData = { version: 1, nodes, edges, strokes: readStrokes(source.strokes), viewport: { x: number(view.x, 0), y: number(view.y, 0), zoom: number(view.zoom, 1, 0.05, 8) } };

  const map = await useMindMapsStore.getState().createMap(text(packed.title, 300), data);
  if (addedToLibrary) {
    if (useVideosStore.getState().loaded) await useVideosStore.getState().fetchVideos();
    if (useWebLinksStore.getState().loaded) await useWebLinksStore.getState().fetchWebLinks();
  }
  return { map, left, addedToLibrary };
}
