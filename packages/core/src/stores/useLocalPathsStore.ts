import { create } from 'zustand';
import { getApi } from '../api';

interface LocalPathsState {
  /** Paths added on another computer → where the same file is on this one. Worked out on each start
   * and never stored: a cloud drive can be switched off or change its letter. */
  found: Record<string, string>;
  locate: (paths: (string | null | undefined)[]) => Promise<void>;
}

export const useLocalPathsStore = create<LocalPathsState>((set, get) => ({
  found: {},
  async locate(paths) {
    const wanted = paths.filter((p): p is string => !!p);
    if (wanted.length === 0) return;
    const here = await getApi().system.findLocalPaths(wanted);
    const found = { ...get().found };
    for (const p of wanted) delete found[p];
    set({ found: { ...found, ...here } });
  },
}));

/** Where this computer can open a file or folder link from, or null if it's only on `owner`. */
export function pathHere(path: string | null | undefined, owner: string | null | undefined, hostname: string | null, found: Record<string, string>): string | null {
  if (!path) return null;
  return !owner || owner === hostname ? path : found[path] ?? null;
}
