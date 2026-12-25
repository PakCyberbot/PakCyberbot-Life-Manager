// @vitest-environment jsdom
// The Obsidian vault in Notes, on the desktop's real vault code and a real folder.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useFeedbackStore, type LifeManagerApi } from '@life-manager/core';
import { NotesPage } from '@life-manager/ui';
import { createVault, type VaultChoice } from '../apps/desktop/electron/vault';
import { memoryStorage } from './memoryStorage';

let dir: string;
let choice: VaultChoice;
const external = vi.fn(async () => {});
const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};
const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');

const HOME = `---
tags: [life, plan]
---
# Welcome
See [[Plan|the plan]] and [[Nowhere]] or [a site](https://example.com). ==Marked== #idea %%hidden words%%
<script>window.hacked = true</script><img src=x onerror="window.hacked = true">

[bad](javascript:window.hacked=true)

> [!warning]- Careful
> Folded text

- [x] Finished
- [ ] Waiting

| A | B |
|---|---|
| [[Plan\\|cell]] | 2 |

![[pic.png|120]]
![[Plan#Steps]]
\`\`\`js
const code = 1;
\`\`\`
`;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-vaultview-'));
  put('Home.md', HOME);
  put('Work/Plan.md', '# Intro\nNot this\n# Steps\nOne by one\n# Later\nNor this');
  put('Work/Deep/pic.png', 'png');
  choice = { vaultPath: null, vaultEditable: false };
  const vault = createVault({ get: () => choice, save: (c) => void (choice = { ...choice, ...c }), toRecycleBin: async (f) => fs.rmSync(f) });
  const api = {
    ...createFakeApi(),
    system: { openExternal: external, hostname: async () => 'TEST-PC', findLocalPaths: async () => ({}) },
    vault: { ...vault, known: async () => [{ name: 'My brain', path: dir }], choose: () => vault.use(dir), forget: () => vault.use(null), open: vi.fn(async () => ({ ok: true })) },
  } as unknown as LifeManagerApi;
  vi.stubGlobal('localStorage', memoryStorage());
  Object.defineProperty(window, 'localStorage', { value: localStorage, configurable: true });
  window.api = api;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function openVault() {
  render(<NotesPage onNavigate={() => {}} />);
  fireEvent.click(await screen.findByText('Obsidian vault'));
  fireEvent.click(await screen.findByText('My brain'));
  return screen.findByRole('tree');
}
const confirm = async () => {
  await waitFor(() => expect(useFeedbackStore.getState().confirmRequest).toBeTruthy());
  useFeedbackStore.getState().confirmRequest!.answer(true);
};

it('shows folders that open and close, and a note the way Obsidian does', async () => {
  const tree = await openVault();
  expect(within(tree).queryByText('Plan')).toBeNull();
  fireEvent.click(within(tree).getByText('Work'));
  expect(within(tree).getByText('Plan')).toBeTruthy();
  fireEvent.click(within(tree).getByText('Work'));
  expect(within(tree).queryByText('Plan')).toBeNull();

  fireEvent.click(within(tree).getByText('Home'));
  const container = document.body;
  await screen.findByText('Welcome');
  expect(screen.getByText('Marked').tagName).toBe('MARK');
  expect(container.textContent).not.toMatch(/hidden words|hacked|onerror/);
  expect(screen.getByText('Folded text').closest('details')!.open).toBe(false);
  expect(screen.getAllByRole('img', { name: /one$/i }).map((e) => e.getAttribute('aria-label'))).toEqual(['Done', 'Not done']);
  await waitFor(() => expect(container.querySelector('img[src^="data:image/png"]')!.getAttribute('style')).toContain('120px'));
  expect(await screen.findByText('One by one')).toBeTruthy();
  expect(container.textContent).not.toMatch(/Not this|Nor this/);
  expect(screen.getByText('const code = 1;')).toBeTruthy();
  expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  expect(container.querySelector('script, a[href]')).toBeNull();

  fireEvent.click(screen.getByText('a site'));
  expect(external).toHaveBeenCalledWith('https://example.com');
  fireEvent.click(screen.getByText('cell'));
  await screen.findByText('Not this');
  fireEvent.click(screen.getByLabelText('Back'));
  await screen.findByText('Welcome');
  expect(screen.queryByLabelText('Edit')).toBeNull();
  expect(screen.queryByLabelText('New note')).toBeNull();
});

it('edits only once allowed, and asks when the file changed elsewhere', async () => {
  const tree = await openVault();
  fireEvent.click(within(tree).getByText('Home'));
  await screen.findByText('Welcome');
  fireEvent.click(screen.getByRole('switch'));
  await confirm();
  fireEvent.click(await screen.findByLabelText('Edit'));
  const box = () => screen.getByLabelText('Note text') as HTMLTextAreaElement;
  fireEvent.change(box(), { target: { value: 'first' } });
  await waitFor(() => expect(read('Home.md')).toBe('first'), { timeout: 3000 });
  await screen.findByText('Saved');

  fs.writeFileSync(path.join(dir, 'Home.md'), 'theirs');
  fs.utimesSync(path.join(dir, 'Home.md'), new Date(), new Date(Date.now() + 5000));
  fireEvent.change(box(), { target: { value: 'mine' } });
  await screen.findByRole('alert', {}, { timeout: 3000 });
  expect(read('Home.md')).toBe('theirs');
  fireEvent.click(screen.getByText('Keep mine'));
  await waitFor(() => expect(read('Home.md')).toBe('mine'));

  // Leaving right after typing still saves.
  fireEvent.change(box(), { target: { value: 'last words' } });
  fireEvent.click(screen.getByLabelText('Read'));
  await waitFor(() => expect(read('Home.md')).toBe('last words'));
  await screen.findByText('last words');
});

it('keeps text typed over a changed file when the note is left', async () => {
  const tree = await openVault();
  fireEvent.click(within(tree).getByText('Home'));
  await screen.findByText('Welcome');
  fireEvent.click(screen.getByRole('switch'));
  await confirm();
  fireEvent.click(await screen.findByLabelText('Edit'));
  fs.writeFileSync(path.join(dir, 'Home.md'), 'theirs');
  fs.utimesSync(path.join(dir, 'Home.md'), new Date(), new Date(Date.now() + 5000));
  fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'mine' } });
  fireEvent.click(screen.getByLabelText('Read'));
  await waitFor(() => expect(fs.existsSync(path.join(dir, 'Home (from Life Manager).md'))).toBe(true));
  expect(read('Home (from Life Manager).md')).toBe('mine');
  expect(read('Home.md')).toBe('theirs');
});

it('leaving while the question is open keeps exactly one copy', async () => {
  const tree = await openVault();
  fireEvent.click(within(tree).getByText('Home'));
  await screen.findByText('Welcome');
  fireEvent.click(screen.getByRole('switch'));
  await confirm();
  fireEvent.click(await screen.findByLabelText('Edit'));
  fs.writeFileSync(path.join(dir, 'Home.md'), 'theirs');
  fs.utimesSync(path.join(dir, 'Home.md'), new Date(), new Date(Date.now() + 5000));
  fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'mine' } });
  await screen.findByRole('alert', {}, { timeout: 3000 });
  fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'mine, and more' } });
  fireEvent.click(screen.getByLabelText('Read'));
  await waitFor(() => expect(fs.existsSync(path.join(dir, 'Home (from Life Manager).md'))).toBe(true));
  await new Promise((r) => setTimeout(r, 300));
  expect(fs.readdirSync(dir).filter((f) => f.includes('from Life Manager'))).toHaveLength(1);
  expect(read('Home (from Life Manager).md')).toBe('mine, and more');
});

it('switching to read-only right after typing still saves', async () => {
  const tree = await openVault();
  fireEvent.click(within(tree).getByText('Home'));
  await screen.findByText('Welcome');
  fireEvent.click(screen.getByRole('switch'));
  await confirm();
  fireEvent.click(await screen.findByLabelText('Edit'));
  fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'quick' } });
  fireEvent.click(screen.getByRole('switch'));
  await waitFor(() => expect(screen.queryByLabelText('Note text')).toBeNull());
  await waitFor(() => expect(read('Home.md')).toBe('quick'));
  expect(fs.readdirSync(dir).filter((f) => f.includes('from Life Manager'))).toEqual([]);
});
