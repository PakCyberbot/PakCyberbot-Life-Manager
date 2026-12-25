// Reading files to put into an exported mind map, and keeping the ones that came in an imported map.

import fs from 'node:fs';
import path from 'node:path';
import { isRunnableFile, safeFileName } from '@life-manager/shared';
import type { FilesRead } from '@life-manager/core/src/api';

const MAX_FOLDER_FILES = 5000;

/** A file, or everything in a folder, as base64. Links to other places are not followed. */
export async function readFiles(target: string, maxBytes: number): Promise<FilesRead> {
  try {
    const info = await fs.promises.stat(target);
    const wanted: string[] = [];
    let total = 0;
    const add = async (file: string) => {
      total += (await fs.promises.stat(file)).size;
      wanted.push(file);
      return total <= maxBytes && wanted.length <= MAX_FOLDER_FILES;
    };
    const walk = async (folder: string): Promise<boolean> => {
      for (const e of await fs.promises.readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, e.name);
        if (e.isDirectory() ? !(await walk(full)) : e.isFile() && !(await add(full))) return false;
      }
      return true;
    };
    if (!(info.isDirectory() ? await walk(target) : await add(target))) return { ok: false, reason: 'too-big' };
    const files = [];
    for (const file of wanted) {
      const inside = info.isDirectory() ? path.relative(target, file).split(path.sep).join('/') : path.basename(file);
      files.push({ path: inside, base64: (await fs.promises.readFile(file)).toString('base64') });
    }
    return { ok: true, isFolder: info.isDirectory(), files };
  } catch {
    return { ok: false, reason: 'missing' };
  }
}

/** Where kept files go, inside the app's own data folder. */
export const KEPT_FOLDERS = { books: 'Books', maps: 'Mind map files' };

/** Saves a file from an imported map. Answers its path, or null if it isn't allowed. */
export async function keepFile(userData: string, file: { folder: string; path: string[]; base64: string }): Promise<string | null> {
  const map = file.folder.match(/^maps\/([\w-]{10,60})$/);
  const base = file.folder === 'books' ? path.join(userData, KEPT_FOLDERS.books) : map ? path.join(userData, KEPT_FOLDERS.maps, map[1]) : null;
  const parts = file.path.map(safeFileName);
  const name = parts[parts.length - 1];
  if (!base || !name || parts.length > 40 || isRunnableFile(name)) return null;
  const target = path.join(base, ...parts);
  try {
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, Buffer.from(file.base64, 'base64'));
    // The mark Windows gives downloads, so it and Office are careful with the file.
    if (map && process.platform === 'win32') await fs.promises.writeFile(`${target}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
    return target;
  } catch (err) {
    console.error('[files] could not keep a file:', err);
    return null;
  }
}

/** Folders of imported files whose map is gone. `maps` must include those in Trash. */
export function unusedMapFolders(userData: string, maps: { data: string }[]): { path: string; size: number }[] {
  const root = path.join(userData, KEPT_FOLDERS.maps);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !maps.some((m) => m.data.includes(e.name)))
    .map((e) => {
      const full = path.join(root, e.name);
      const size = fs.readdirSync(full, { recursive: true, withFileTypes: true }).reduce((sum, f) => sum + (f.isFile() ? fs.statSync(path.join(f.parentPath, f.name)).size : 0), 0);
      return { path: full, size };
    });
}
