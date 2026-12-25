// A file added on one computer can be on this one too, when it lives in a folder that Google Drive,
// OneDrive or Dropbox keeps on both. The drive letter and the user's folder may differ.

const DRIVE_ROOTS = /^(?:my drive|shared drives|other computers|\.shortcut-targets-by-id)$/i;
const HOME_ROOTS = /^(?:my drive|google drive|onedrive(?: - .+)?|dropbox(?: \(.+\))?|iclouddrive)$/i;

/** The part of a Windows path that is the same on every computer with the same cloud account, or null. */
export function cloudPart(path: string): string | null {
  const parts = path.replace(/\//g, '\\').split('\\').filter(Boolean);
  if (!/^[a-z]:$/i.test(parts[0] ?? '') || parts.includes('..')) return null;
  if (DRIVE_ROOTS.test(parts[1] ?? '')) return parts.slice(1).join('\\');
  // C:\Users\<name>\OneDrive\…
  if (/^users$/i.test(parts[1] ?? '') && HOME_ROOTS.test(parts[3] ?? '')) return parts.slice(3).join('\\');
  return null;
}

/** Where to look for it on this computer, likeliest first. */
export function pathGuesses(path: string, home: string, drives: string[]): string[] {
  const part = cloudPart(path);
  if (!part) return [path];
  const inHome = home.replace(/[\\/]+$/, '');
  // Google Drive is either a drive of its own or, when it mirrors, a folder in the user's own folder.
  const isGoogle = DRIVE_ROOTS.test(part.split('\\')[0]);
  return [...new Set([path, ...(isGoogle ? drives.map((d) => `${d}\\${part}`) : []), `${inHome}\\${part}`])];
}
