import { describe, expect, it } from 'vitest';
import { isLockedBackup, lockBackup, unlockBackup } from './backupFile';

describe('locked backups', () => {
  const data = new TextEncoder().encode('SQLite format 3\0' + 'secret plans '.repeat(20));

  it('opens with the right password only', async () => {
    const file = await lockBackup(data, 'correct horse');
    expect(isLockedBackup(file)).toBe(true);
    expect(isLockedBackup(data)).toBe(false);
    expect(new TextDecoder().decode(file)).not.toContain('secret plans');
    expect(await unlockBackup(file, 'correct horse')).toEqual(data);
    expect(await unlockBackup(file, 'wrong horse')).toBeNull();
  });

  it('notices a changed file, and never makes the same file twice', async () => {
    const file = await lockBackup(data, 'pass word');
    expect(await lockBackup(data, 'pass word')).not.toEqual(file);
    file[60] ^= 1;
    expect(await unlockBackup(file, 'pass word')).toBeNull();
  });
});
