// The phone's "pictures" folder, in the app's private storage. See packages/db/src/pictures.ts.

import { Directory, Filesystem } from '@capacitor/filesystem';
import { isPictureName, pictureName, type PictureFolder, type PictureNotes } from '@life-manager/db/src/pictures';

const DIR = 'pictures';
const directory = Directory.Data;
const NOTES_KEY = 'pictureNotes';

export interface MobilePictures extends PictureFolder {
  /** Absolute path, for uploads. */
  pathOf(name: string): Promise<string>;
}

export async function openPictures(): Promise<MobilePictures> {
  await Filesystem.mkdir({ path: DIR, directory, recursive: true }).catch(() => {}); // there already
  const here = new Map<string, number>();
  for (const file of (await Filesystem.readdir({ path: DIR, directory })).files) if (isPictureName(file.name)) here.set(file.name, file.size);
  // Screens reload their lists often, and every file read crosses into native code.
  const loaded = new Map<string, string>();

  return {
    async save(type, base64) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64));
      const name = pictureName([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''), type);
      if (!here.has(name)) {
        const path = `${DIR}/${name}`;
        await Filesystem.writeFile({ path: `${path}.saving`, directory, data: base64 });
        await Filesystem.rename({ from: `${path}.saving`, to: path, directory, toDirectory: directory });
        here.set(name, Math.floor((base64.length * 3) / 4));
      }
      return name;
    },
    async read(name) {
      if (!here.has(name)) return null;
      let base64 = loaded.get(name);
      if (!base64) {
        try {
          base64 = String((await Filesystem.readFile({ path: `${DIR}/${name}`, directory })).data);
        } catch {
          return null;
        }
        loaded.set(name, base64);
      }
      return base64;
    },
    list: () => [...here].map(([name, size]) => ({ name, size })),
    async remove(name) {
      if (!isPictureName(name)) return;
      await Filesystem.deleteFile({ path: `${DIR}/${name}`, directory }).catch(() => {});
      here.delete(name);
      loaded.delete(name);
    },
    readNotes() {
      try {
        return JSON.parse(localStorage.getItem(NOTES_KEY) ?? '{}') as PictureNotes;
      } catch {
        return {};
      }
    },
    writeNotes: (notes) => localStorage.setItem(NOTES_KEY, JSON.stringify(notes)),
    async pathOf(name) {
      const { uri } = await Filesystem.getUri({ path: `${DIR}/${name}`, directory });
      return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri;
    },
  };
}
