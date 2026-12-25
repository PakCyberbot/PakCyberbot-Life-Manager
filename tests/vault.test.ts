// The desktop's vault code on a real folder.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createVault, knownVaults, type VaultChoice } from '../apps/desktop/electron/vault';

let dir: string;
let choice: VaultChoice;
let binned: string[];
let vault: ReturnType<typeof createVault>;
const at = (...p: string[]) => path.join(dir, 'vault', ...p);

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-vault-'));
  for (const d of ['.obsidian', 'Work/Deep', 'Empty']) fs.mkdirSync(at(d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.md'), 'secret');
  fs.writeFileSync(at('.obsidian', 'app.json'), '{}');
  fs.writeFileSync(at('Home.md'), 'one\r\ntwo');
  fs.writeFileSync(at('Work', 'Deep', 'n.md'), 'n');
  fs.writeFileSync(at('Work', 'a.png'), 'png');
  choice = { vaultPath: null, vaultEditable: true };
  binned = [];
  vault = createVault({ get: () => choice, save: (c) => void (choice = { ...choice, ...c }), toRecycleBin: async (f) => void binned.push(f) });
  await vault.use(at());
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('lists notes and folders without the hidden ones, read-only at first', async () => {
  expect(await vault.status()).toMatchObject({ name: 'vault', editable: false, missing: false });
  const { files, folders } = await vault.list();
  expect(files.sort()).toEqual(['Home.md', 'Work/Deep/n.md', 'Work/a.png']);
  expect(folders.sort()).toEqual(['Empty', 'Work', 'Work/Deep']);
  expect(await vault.readAsset('Work/a.png')).toBe(Buffer.from('png').toString('base64'));
});

it('writes nothing while read-only', async () => {
  const { modified } = (await vault.read('Home.md'))!;
  const no = { ok: false, reason: 'read-only' };
  expect(await vault.write('Home.md', 'x', modified)).toEqual(no);
  expect(await vault.create('', 'New', 'note')).toEqual(no);
  expect(await vault.remove('Home.md')).toEqual(no);
  expect(fs.readFileSync(at('Home.md'), 'utf8')).toBe('one\r\ntwo');
  expect(binned).toEqual([]);
});

it('saves an edit with the same line ends, but not over a change made elsewhere', async () => {
  await vault.setEditable(true);
  const first = (await vault.read('Home.md'))!;
  const saved = await vault.write('Home.md', 'one\ntwo\nthree', first.modified);
  expect(saved).toMatchObject({ ok: true });
  expect(fs.readFileSync(at('Home.md'), 'utf8')).toBe('one\r\ntwo\r\nthree');
  expect(fs.readdirSync(at()).sort()).toEqual(['.obsidian', 'Empty', 'Home.md', 'Work']);
  fs.writeFileSync(at('Home.md'), 'from Obsidian');
  fs.utimesSync(at('Home.md'), new Date(), new Date(Date.now() + 5000));
  expect(await vault.write('Home.md', 'mine', saved.ok ? saved.modified : 0)).toEqual({ ok: false, reason: 'changed' });
  expect(fs.readFileSync(at('Home.md'), 'utf8')).toBe('from Obsidian');
});

it('leaves a note in another encoding alone', async () => {
  await vault.setEditable(true);
  const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9]);
  fs.writeFileSync(at('Old.md'), latin);
  const { modified } = (await vault.read('Old.md'))!;
  expect(await vault.write('Old.md', 'new', modified)).toEqual({ ok: false, reason: 'failed' });
  expect(fs.readFileSync(at('Old.md')).equals(latin)).toBe(true);
});

it('makes notes and folders, and deletes to the Recycle Bin', async () => {
  await vault.setEditable(true);
  expect(await vault.create('Work', 'A/B [x]', 'note')).toMatchObject({ ok: true, file: 'Work/A_B  x.md' });
  expect(await vault.create('', 'Home', 'note')).toMatchObject({ file: 'Home 2.md' });
  expect(await vault.create('', 'Empty', 'folder')).toMatchObject({ file: 'Empty 2' });
  expect(await vault.remove('Work')).toMatchObject({ ok: false });
  await vault.remove('Home.md');
  expect(binned).toEqual([at('Home.md')]);
});

it('never leaves the vault', async () => {
  await vault.setEditable(true);
  let linked = false;
  try {
    fs.symlinkSync(dir, at('Work', 'out'), 'junction');
    linked = true;
  } catch {
    // Not allowed here.
  }
  for (const file of ['../secret.md', 'Work/../../secret.md', '..\\secret.md', path.join(dir, 'secret.md'), '/secret.md', '.obsidian/app.json', 'Home.md:x', 'Home.md.', '', ...(linked ? ['Work/out/secret.md'] : [])]) {
    expect(await vault.read(file), file).toBeNull();
    expect(await vault.readAsset(file), file).toBeNull();
    expect((await vault.write(file, 'x', 0)).ok, file).toBe(false);
    expect((await vault.remove(file)).ok, file).toBe(false);
  }
  expect((await vault.create('..', 'x', 'note')).ok).toBe(false);
  expect(linked).toBe(true);
  expect((await vault.list()).files).toHaveLength(3);
  expect(fs.readFileSync(path.join(dir, 'secret.md'), 'utf8')).toBe('secret');
});

it("finds Obsidian's own vaults", () => {
  fs.mkdirSync(path.join(dir, 'obsidian'));
  expect(knownVaults(dir)).toEqual([]);
  fs.writeFileSync(path.join(dir, 'obsidian', 'obsidian.json'), JSON.stringify({ vaults: { a: { path: at() }, b: { path: at('gone') } } }));
  expect(knownVaults(dir)).toEqual([{ name: 'vault', path: at() }]);
});
