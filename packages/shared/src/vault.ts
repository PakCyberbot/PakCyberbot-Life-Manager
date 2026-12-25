// Reading an Obsidian vault: a folder of Markdown files that link to each other by name. Paths are
// relative to the vault, with "/".

export interface VaultFolder {
  name: string;
  path: string;
  folders: VaultFolder[];
  files: string[];
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const vaultBaseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const vaultFolderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const isVaultNote = (path: string): boolean => /\.md$/i.test(path);
/** The name as Obsidian shows it: notes without ".md". */
export const vaultTitle = (path: string): string => vaultBaseName(path).replace(/\.md$/i, '');

export function buildVaultTree(files: string[], folders: string[]): VaultFolder {
  const root: VaultFolder = { name: '', path: '', folders: [], files: [] };
  const known = new Map([['', root]]);
  const folder = (path: string): VaultFolder => {
    const existing = known.get(path);
    if (existing) return existing;
    const made: VaultFolder = { name: vaultBaseName(path), path, folders: [], files: [] };
    known.set(path, made);
    folder(vaultFolderOf(path)).folders.push(made);
    return made;
  };
  folders.forEach(folder);
  for (const file of files) folder(vaultFolderOf(file)).files.push(file);
  for (const f of known.values()) {
    f.folders.sort((a, b) => byName.compare(a.name, b.name));
    f.files.sort((a, b) => byName.compare(vaultTitle(a), vaultTitle(b)));
  }
  return root;
}

export function countVaultNotes(folder: VaultFolder): number {
  return folder.files.filter(isVaultNote).length + folder.folders.reduce((sum, f) => sum + countVaultNotes(f), 0);
}

/** Finds what a link in `from` points at. Like Obsidian: the whole path, then relative to the note,
 * then any file of that name, the one with the shortest path. */
export function createVaultLinks(files: string[]): (link: string, from: string) => string | null {
  const byPath = new Map(files.map((f) => [f.toLowerCase(), f]));
  const byLastName = new Map<string, string[]>();
  for (const f of files) {
    const name = vaultBaseName(f).toLowerCase();
    byLastName.set(name, [...(byLastName.get(name) ?? []), f]);
  }
  return (link, from) => {
    const target = link.replace(/\\/g, '/').replace(/[#^].*$/, '').trim().toLowerCase();
    if (!target) return /^[#^]/.test(link.trim()) ? from : null;
    const parts: string[] = [];
    for (const part of [...(target.startsWith('/') ? [] : vaultFolderOf(from).toLowerCase().split('/')), ...target.split('/')]) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    const whole = target.replace(/^\/+/, '');
    for (const ending of ['.md', '']) {
      const direct = byPath.get(whole + ending) ?? byPath.get(parts.join('/') + ending);
      if (direct) return direct;
      const named = (byLastName.get(vaultBaseName(whole) + ending) ?? []).filter((f) => f.toLowerCase().endsWith(whole + ending));
      if (named.length) return [...named].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
    }
    return null;
  };
}

/** The properties at the top of a note, read well enough to show them; and the text below. */
export function splitProperties(text: string): { properties: { name: string; values: string[] }[]; body: string } {
  const m = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/);
  if (!m) return { properties: [], body: text.replace(/^\uFEFF/, '') };
  const plain = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2');
  const properties: { name: string; values: string[] }[] = [];
  for (const line of m[1].split(/\r?\n/)) {
    const pair = line.match(/^([^\s:#-][^:]*):(?:\s+(.*))?$/);
    const item = line.match(/^\s*-\s+(.*)$/);
    if (pair) {
      const value = pair[2]?.trim() ?? '';
      const list = value.match(/^\[(?!\[)(.*)\]$/);
      const values = (list ? list[1].split(',') : [/^[>|][+-]?$/.test(value) ? '' : value]).map(plain).filter(Boolean);
      properties.push({ name: pair[1].trim(), values });
    } else if (properties.length && (item || line.trim())) {
      const value = plain(item ? item[1] : line);
      if (value) properties[properties.length - 1].values.push(value);
    }
  }
  return { properties: properties.filter((p) => p.values.length), body: text.slice(m[0].length) };
}

/** Cuts a very long note into parts, because reading megabytes of Markdown at once freezes the
 * window. Between paragraphs if possible, and not inside a code block unless that is huge too. */
export function splitLongNote(body: string, size = 60_000): string[] {
  if (body.length <= size * 1.5) return [body];
  const parts: string[] = [];
  let part: string[] = [];
  let length = 0;
  let fence = false;
  const cut = () => {
    if (part.length) parts.push(part.join('\n'));
    part = [];
    length = 0;
  };
  for (const line of body.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence;
    // One endless line, such as pasted data.
    for (let i = 0; i < Math.max(1, line.length); i += size) {
      const piece = line.slice(i, i + size);
      if (length + piece.length > size * 1.5) cut();
      part.push(piece);
      length += piece.length + 1;
    }
    if (length >= size && !fence && !line.trim()) cut();
  }
  cut();
  return parts;
}
