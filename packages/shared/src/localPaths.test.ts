import { describe, expect, it } from 'vitest';
import { cloudPart, pathGuesses } from './index';

describe('files kept on several computers by a cloud drive', () => {
  it.each([
    ['G:\\My Drive\\Books\\a.pdf', 'My Drive\\Books\\a.pdf'],
    ['H:/Shared drives/Team/a.pdf', 'Shared drives\\Team\\a.pdf'],
    ['C:\\Users\\someone\\My Drive\\a.pdf', 'My Drive\\a.pdf'],
    ['C:\\Users\\someone\\OneDrive - Example\\a.pdf', 'OneDrive - Example\\a.pdf'],
    ['C:\\Users\\someone\\Documents\\a.pdf', null],
    ['D:\\Work\\My Drive\\a.pdf', null],
    ['G:\\My Drive\\..\\..\\a.pdf', null],
    ['\\\\server\\My Drive\\a.pdf', null],
    ['/data/user/0/app/files/a.pdf', null],
  ])('%s', (path, part) => expect(cloudPart(path)).toBe(part));

  it('looks on every drive and in the own folder, the same place first', () => {
    expect(pathGuesses('G:\\My Drive\\a.pdf', 'C:\\Users\\me', ['C:', 'H:'])).toEqual(['G:\\My Drive\\a.pdf', 'C:\\My Drive\\a.pdf', 'H:\\My Drive\\a.pdf', 'C:\\Users\\me\\My Drive\\a.pdf']);
    expect(pathGuesses('C:\\Users\\you\\Dropbox\\a.pdf', 'C:\\Users\\me\\', ['C:', 'D:'])).toEqual(['C:\\Users\\you\\Dropbox\\a.pdf', 'C:\\Users\\me\\Dropbox\\a.pdf']);
    expect(pathGuesses('D:\\a.pdf', 'C:\\Users\\me', ['C:'])).toEqual(['D:\\a.pdf']);
  });
});
