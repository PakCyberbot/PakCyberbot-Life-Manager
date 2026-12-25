// One Obsidian vault on this computer. Everything is checked here: nothing outside the vault can be
// reached, hidden folders (.obsidian, .trash, .git) stay hidden, and nothing is written unless the
// user switched editing on.

import fs from 'node:fs';
import path from 'node:path';
import { safeFileName } from '@life-manager/shared';
import type { VaultChange, VaultStatus } from '@life-manager/core/src/api';

const MAX_FILES = 30_000;
const MAX_ASSET_BYTES = 40 * 1024 * 1024;

export interface VaultChoice {
  vaultPath: string | null;
  vaultEditable: boolean;
}

export function createVault(options: { get: () => VaultChoice; save: (choice: Partial<VaultChoice>) => void; toRecycleBin: (file: string) => Promise<void> }) {
  const root = () => options.get().vaultPath;

  /** The real place of a path in the vault, or null for anything else. */
  async function inside(relative: string): Promise<string | null> {
    const base = root();
    const parts = relative.split('/');
    if (!base || parts.some((p) => !p || p.startsWith('.') || /[\\:*?"<>|\u0000-\u001f]/.test(p) || /[. ]$/.test(p))) return null;
    let at = base;
    for (const part of parts) {
      at = path.join(at, part);
      // A link could lead anywhere.
      if ((await fs.promises.lstat(at).catch(() => null))?.isSymbolicLink()) return null;
    }
    return at;
  }

  async function status(): Promise<VaultStatus | null> {
    const base = root();
    if (!base) return null;
    const missing = !(await fs.promises.stat(base).catch(() => null))?.isDirectory();
    return { name: path.basename(base) || base, path: base, editable: options.get().vaultEditable, missing };
  }

  async function list(): Promise<{ files: string[]; folders: string[] }> {
    const files: string[] = [];
    const folders: string[] = [];
    const walk = async (relative: string): Promise<void> => {
      const entries = await fs.promises.readdir(path.join(root()!, relative), { withFileTypes: true }).catch(() => []);
      const deeper: string[] = [];
      for (const e of entries) {
        if (e.name.startsWith('.') || files.length >= MAX_FILES) continue;
        const name = relative ? `${relative}/${e.name}` : e.name;
        if (e.isDirectory()) deeper.push(name);
        else if (e.isFile() && !/^(?:desktop\.ini|thumbs\.db)$/i.test(e.name)) files.push(name);
      }
      folders.push(...deeper);
      await Promise.all(deeper.map(walk));
    };
    if (root()) await walk('');
    return { files, folders };
  }

  async function read(file: string): Promise<{ text: string; modified: number } | null> {
    const full = await inside(file);
    if (!full || !/\.md$/i.test(file)) return null;
    try {
      const { mtimeMs } = await fs.promises.stat(full);
      return { text: await fs.promises.readFile(full, 'utf8'), modified: mtimeMs };
    } catch {
      return null;
    }
  }

  async function readAsset(file: string): Promise<string | null> {
    const full = await inside(file);
    try {
      if (!full || (await fs.promises.stat(full)).size > MAX_ASSET_BYTES) return null;
      return (await fs.promises.readFile(full)).toString('base64');
    } catch {
      return null;
    }
  }

  /** Never leaves a half-written note behind. */
  async function replace(full: string, text: string) {
    const temporary = path.join(path.dirname(full), `.${path.basename(full)}.life-manager`);
    await fs.promises.writeFile(temporary, text, 'utf8');
    try {
      await fs.promises.rename(temporary, full);
    } catch {
      // Some cloud drives don't allow a rename over a file.
      await fs.promises.writeFile(full, text, 'utf8');
      await fs.promises.rm(temporary, { force: true });
    }
    return (await fs.promises.stat(full)).mtimeMs;
  }

  /** `modified` is what reading the note answered: if the file changed since, nothing is written. */
  async function write(file: string, text: string, modified: number): Promise<VaultChange> {
    if (!options.get().vaultEditable) return { ok: false, reason: 'read-only' };
    const full = await inside(file);
    if (!full || !/\.md$/i.test(file)) return { ok: false, reason: 'failed' };
    try {
      const info = await fs.promises.stat(full).catch(() => null);
      if (!info || info.mtimeMs !== modified) return { ok: false, reason: 'changed' };
      // Throws for a file in another encoding, which saving as UTF-8 would damage.
      const old = new TextDecoder('utf-8', { fatal: true }).decode(await fs.promises.readFile(full));
      const unix = text.replace(/\r\n/g, '\n');
      return { ok: true, file, modified: await replace(full, /\r\n/.test(old) ? unix.replace(/\n/g, '\r\n') : unix) };
    } catch (err) {
      console.error('[vault] could not save:', err);
      return { ok: false, reason: 'failed' };
    }
  }

  /** A new note or folder. A taken name gets a number. */
  async function create(folder: string, name: string, kind: 'note' | 'folder', text = ''): Promise<VaultChange> {
    if (!options.get().vaultEditable) return { ok: false, reason: 'read-only' };
    // "." and "#^[]|" are fine for Windows, but not in an Obsidian link.
    const clean = safeFileName(kind === 'note' ? `${name.replace(/\.md$/i, '').replace(/[#^[\]|]/g, ' ')}.md` : name);
    const [stem, ending] = kind === 'note' ? [clean.slice(0, -3), '.md'] : [clean, ''];
    for (let n = 1; n < 100; n++) {
      const file = [folder, `${stem}${n > 1 ? ` ${n}` : ''}${ending}`].filter(Boolean).join('/');
      const full = await inside(file);
      if (!full) return { ok: false, reason: 'failed' };
      try {
        if (kind === 'folder') await fs.promises.mkdir(full);
        else await fs.promises.writeFile(full, text, { encoding: 'utf8', flag: 'wx' });
        return { ok: true, file, modified: (await fs.promises.stat(full)).mtimeMs };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return { ok: false, reason: 'failed' };
      }
    }
    return { ok: false, reason: 'failed' };
  }

  async function remove(file: string): Promise<VaultChange> {
    if (!options.get().vaultEditable) return { ok: false, reason: 'read-only' };
    const full = await inside(file);
    try {
      if (!full || !(await fs.promises.stat(full)).isFile()) return { ok: false, reason: 'failed' };
      await options.toRecycleBin(full);
      return { ok: true, file, modified: 0 };
    } catch {
      return { ok: false, reason: 'failed' };
    }
  }

  return {
    status,
    list,
    read,
    readAsset,
    write,
    create,
    remove,
    inside,
    /** Starts read-only: these are someone's own notes. */
    async use(folder: string | null) {
      options.save({ vaultPath: folder, vaultEditable: false });
      return status();
    },
    async setEditable(editable: boolean) {
      options.save({ vaultEditable: editable });
      return status();
    },
  };
}

/** The vaults Obsidian itself has open on this computer. */
export function knownVaults(appData: string): { name: string; path: string }[] {
  try {
    const { vaults } = JSON.parse(fs.readFileSync(path.join(appData, 'obsidian', 'obsidian.json'), 'utf8')) as { vaults?: Record<string, { path?: string }> };
    return Object.values(vaults ?? {})
      .map((v) => v.path)
      .filter((p): p is string => typeof p === 'string' && fs.existsSync(p))
      .map((p) => ({ name: path.basename(p), path: p }));
  } catch {
    return [];
  }
}
