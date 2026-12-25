// Finds files that were added on another computer but are on this one too (see packages/shared).

import fs from 'node:fs';
import os from 'node:os';
import { cloudPart, pathGuesses } from '@life-manager/shared';

const LETTERS = [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => `${l}:`);

/** Path → where it is here. Ones that aren't here are left out. */
export async function findLocalPaths(paths: string[]): Promise<Record<string, string>> {
  const stat = (p: string) => fs.promises.stat(p).catch(() => null);
  // A network drive that is switched off can take many seconds to say so; the rest shouldn't wait.
  const soon = <T>(work: Promise<T>) => Promise.race([work, new Promise<null>((resolve) => setTimeout(resolve, 4000, null))]);
  const wanted = [...new Set(paths)].filter((p) => /^[a-z]:[\\/]/i.test(p));
  const drives = wanted.some(cloudPart) ? (await Promise.all(LETTERS.map(async (d) => ((await soon(stat(`${d}\\`))) ? d : null)))).filter((d): d is string => !!d) : [];
  const found: Record<string, string> = {};
  await Promise.all(
    wanted.map(async (wantedPath) => {
      for (const guess of pathGuesses(wantedPath, os.homedir(), drives)) {
        const info = await soon(stat(guess));
        // A folder like C:\Work exists on many computers without being the same one.
        if (info?.isFile() || (info?.isDirectory() && cloudPart(guess))) {
          found[wantedPath] = guess;
          return;
        }
      }
    })
  );
  return found;
}
