import { expect, it } from 'vitest';
import { isRunnableFile, safeFileName } from './index';

it.each([
  ['notes.pdf', 'notes.pdf'],
  ['..\\..\\Startup\\x.txt', '_.._Startup_x.txt'],
  ['../x', '_x'],
  ['a.txt:hidden', 'a.txt_hidden'],
  ['con.txt', '_con.txt'],
  ['report\u202efdp.txt', 'reportfdp.txt'],
  ['x.exe. . ', 'x.exe'],
  ['...', 'file'],
  ['', 'file'],
])('safeFileName(%j)', (name, safe) => expect(safeFileName(name)).toBe(safe));

it('knows what would run when opened', () => {
  for (const name of ['a.exe', 'invoice.pdf.LNK', 'x.js', 'macro.xlsm', 'a.exe. ']) expect(isRunnableFile(name), name).toBe(true);
  for (const name of ['a.pdf', 'photo.png', 'table.xlsx', 'song.mp3', 'exe', 'list.json']) expect(isRunnableFile(name), name).toBe(false);
});
