// Pictures are kept as files next to the database, not inside it: the whole database is saved, and
// uploaded to Drive, after every small edit. A column that held `data:image/webp;base64,...` holds
// `img:<sha256 of the base64>.webp` instead, and the picture is `pictures/<that name>`.
//
// Only the drivers know. They take pictures out of whatever is saved and put them back into whatever
// is read, so the rest of the app only ever sees `data:` addresses. It works on any text column, also
// on pictures inside a mind map's JSON.
//
// An exported file has to be complete, so it carries its pictures in a `pictures` table, which is
// emptied into the folder the first time that file is opened.

import type { SqlReader } from './merge';

type Maybe<T> = T | Promise<T>;

/** One device's picture folder (desktop: electron/pictures.ts, phone: native/pictures.ts). */
export interface PictureFolder {
  /** Stores a picture unless it's already there and returns its name. Throws if it can't. */
  save(type: string, base64: string): Maybe<string>;
  /** Base64, or null if it isn't on this device. */
  read(name: string): Maybe<string | null>;
  list(): Maybe<{ name: string; size: number }[]>;
  remove(name: string): Maybe<void>;
  /** What this device remembers about cleaning up. */
  readNotes(): PictureNotes;
  writeNotes(notes: PictureNotes): void;
}

/** A folder that answers without waiting, as the desktop driver needs. */
export interface SyncPictureFolder extends PictureFolder {
  save(type: string, base64: string): string;
  read(name: string): string | null;
}

export interface PictureNotes {
  /** Name to the moment it was first seen unused. */
  unusedSince?: Record<string, string>;
  /** Deleted here, perhaps not yet in Drive. */
  removed?: string[];
}

/** Icons and the like aren't worth a file each. */
const MIN_LENGTH = 4000;
const INLINE = new RegExp(`data:image/([a-z0-9+-]+)(?:;[\\w-]+=[\\w-]+)*;base64,([A-Za-z0-9+/]{${MIN_LENGTH},}={0,2})`, 'g');
const REFERENCE = /img:([0-9a-f]{64}\.[a-z0-9+-]+)/g;

/** What a server's Content-Type says, tidied for a data: address; null if it isn't a picture. */
export function pictureType(contentType: string | null): string | null {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type === '' || type === 'application/octet-stream') return 'image/jpeg'; // browsers look at the contents anyway
  return type.startsWith('image/') ? type : null;
}

export const pictureName = (hash: string, type: string) => `${hash}.${type}`;
export const isPictureName = (name: string) => /^[0-9a-f]{64}\.[a-z0-9+-]+$/.test(name);

/** The pictures written out in full in a text. */
export function inlinePictures(value: unknown): { uri: string; type: string; base64: string }[] {
  if (typeof value !== 'string' || value.length < MIN_LENGTH || !value.includes('data:image/')) return [];
  return [...value.matchAll(INLINE)].map(([uri, type, base64]) => ({ uri, type, base64 }));
}

export const replacePicture = (text: string, uri: string, name: string) => text.split(uri).join(`img:${name}`);

/** Names of the pictures a text refers to. */
export function picturesIn(value: unknown): string[] {
  if (typeof value !== 'string' || !value.includes('img:')) return [];
  return [...value.matchAll(REFERENCE)].map((m) => m[1]);
}

/** Puts pictures back into a text. One that isn't here (not downloaded yet) reads as "no picture",
 * or, inside a longer text, stays a reference so that saving the text again doesn't lose it. */
export function fillPictures(value: string, base64Of: (name: string) => string | null | undefined): string | null {
  let missing = false;
  const filled = value.replace(REFERENCE, (reference, name: string) => {
    const base64 = base64Of(name);
    if (!base64) missing = true;
    return base64 ? `data:image/${name.slice(65)};base64,${base64}` : reference;
  });
  return missing && /^img:\S+$/.test(value) ? null : filled;
}

/** Every text column of every table whose rows have an id. */
async function textColumns(read: SqlReader): Promise<Map<string, string[]>> {
  const rows = await read(
    "SELECT m.name AS t, c.name AS c, c.type AS type FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'"
  );
  const tables = new Map<string, string[]>();
  const withId = new Set(rows.filter((r) => r.c === 'id').map((r) => String(r.t)));
  for (const { t, c, type } of rows) {
    if (!/^\w+$/.test(`${t}${c}`)) continue; // an opened file can contain anything
    if (withId.has(String(t)) && type === 'TEXT') tables.set(String(t), [...(tables.get(String(t)) ?? []), String(c)]);
  }
  return tables;
}

async function rowsWith(read: SqlReader, condition: (column: string) => string): Promise<{ table: string; columns: string[]; id: string }[]> {
  const tables = await textColumns(read);
  const parts = [...tables].map(([t, columns]) => `SELECT '${t}' AS t, id FROM ${t} WHERE ${columns.map(condition).join(' OR ')}`);
  if (parts.length === 0) return [];
  return (await read(parts.join(' UNION ALL '))).map((r) => ({ table: String(r.t), columns: tables.get(String(r.t))!, id: String(r.id) }));
}

/** Moves every picture found in the database into the folder: after an update from a version that
 * kept them inside, after opening an exported file, and after merging with a device that still has
 * such a version. Returns true if there were any; the caller must then VACUUM. */
export async function movePicturesOut(
  read: SqlReader,
  run: (sql: string, params: unknown[]) => unknown,
  folder: PictureFolder
): Promise<boolean> {
  let moved = false;
  const packed = await read("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pictures'");
  if (packed.length > 0) {
    for (const { name } of await read('SELECT name FROM pictures')) {
      const [row] = await read('SELECT data FROM pictures WHERE name = ?', [name]);
      if (isPictureName(String(name))) await folder.save(String(name).slice(65), String(row.data));
    }
    await run('DROP TABLE pictures', []);
    moved = true;
  }
  for (const { table, columns, id } of await rowsWith(read, (c) => `(length(${c}) > ${MIN_LENGTH} AND instr(${c}, 'data:image/') > 0)`)) {
    const [row] = await read(`SELECT ${columns.join(', ')} FROM ${table} WHERE id = ?`, [id]);
    for (const column of columns) {
      const pictures = inlinePictures(row[column]);
      if (pictures.length === 0) continue;
      let text = String(row[column]);
      for (const { uri, type, base64 } of pictures) text = replacePicture(text, uri, await folder.save(type, base64));
      await run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [text, id]);
      moved = true;
    }
  }
  return moved;
}

/** Names of all pictures the database refers to, Trash included. */
export async function picturesInUse(read: SqlReader): Promise<Set<string>> {
  const names = new Set<string>();
  for (const { table, columns, id } of await rowsWith(read, (c) => `instr(${c}, 'img:') > 0`)) {
    const [row] = await read(`SELECT ${columns.join(', ')} FROM ${table} WHERE id = ?`, [id]);
    for (const column of columns) for (const name of picturesIn(row[column])) names.add(name);
  }
  return names;
}

/** Writes the pictures into a database that is about to be exported. */
export async function packPictures(read: SqlReader, run: (sql: string, params: unknown[]) => unknown, folder: PictureFolder): Promise<void> {
  await run('CREATE TABLE IF NOT EXISTS pictures (name TEXT PRIMARY KEY, data TEXT NOT NULL)', []);
  for (const name of await picturesInUse(read)) {
    const base64 = await folder.read(name);
    if (base64) await run('INSERT OR REPLACE INTO pictures (name, data) VALUES (?, ?)', [name, base64]);
  }
}

/** A picture nothing uses is kept this long, because an older backup may still need it. */
export const UNUSED_PICTURE_DAYS = 60;

/** Deletes pictures nothing has used for a long time (`days: 0`: all unused ones). Returns how many. */
export async function tidyPictures(folder: PictureFolder, inUse: ReadonlySet<string>, now = new Date(), days = UNUSED_PICTURE_DAYS): Promise<number> {
  const notes = folder.readNotes();
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  const removed: string[] = [];
  const unusedSince: Record<string, string> = {};
  for (const { name } of await folder.list()) {
    if (inUse.has(name)) continue;
    const since = notes.unusedSince?.[name] ?? now.toISOString();
    if (since < cutoff || days === 0) {
      await folder.remove(name);
      removed.push(name);
    } else {
      unusedSince[name] = since;
    }
  }
  folder.writeNotes({ unusedSince, removed: [...(notes.removed ?? []), ...removed] });
  return removed.length;
}

/** For tests. */
export function memoryPictures(hash: (base64: string) => string): SyncPictureFolder & { files: Map<string, string> } {
  const files = new Map<string, string>();
  let notes: PictureNotes = {};
  return {
    files,
    save(type, base64) {
      const name = pictureName(hash(base64), type);
      files.set(name, base64);
      return name;
    },
    read: (name) => files.get(name) ?? null,
    list: () => [...files].map(([name, data]) => ({ name, size: data.length })),
    remove: (name) => void files.delete(name),
    readNotes: () => notes,
    writeNotes: (next) => void (notes = next),
  };
}
