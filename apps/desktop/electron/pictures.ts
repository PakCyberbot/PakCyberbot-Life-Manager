// The "pictures" folder next to the database. See packages/db/src/pictures.ts.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from '@life-manager/db/src/electronDriver';
import { isPictureName, pictureName, type SyncPictureFolder, type PictureNotes } from '@life-manager/db/src/pictures';

export interface DesktopPictures extends SyncPictureFolder {
  list(): { name: string; size: number }[];
  pathOf(name: string): string;
}

export function createPictures(dir: string): DesktopPictures {
  const notesPath = path.join(dir, 'notes.json');
  const pathOf = (name: string) => {
    if (!isPictureName(name)) throw new Error('Not a picture name.');
    return path.join(dir, name);
  };
  const write = (target: string, data: Buffer | string) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${target}.saving`, data, { flush: true });
    replaceFile(`${target}.saving`, target);
  };
  return {
    pathOf,
    save(type, base64) {
      const name = pictureName(createHash('sha256').update(base64).digest('hex'), type);
      if (!fs.existsSync(pathOf(name))) write(pathOf(name), Buffer.from(base64, 'base64'));
      return name;
    },
    read(name) {
      try {
        return fs.readFileSync(pathOf(name)).toString('base64');
      } catch {
        return null;
      }
    },
    list() {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter(isPictureName).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
    },
    remove: (name) => fs.rmSync(pathOf(name), { force: true }),
    readNotes() {
      try {
        return JSON.parse(fs.readFileSync(notesPath, 'utf8')) as PictureNotes;
      } catch {
        return {};
      }
    },
    writeNotes: (notes) => write(notesPath, JSON.stringify(notes)),
  };
}
