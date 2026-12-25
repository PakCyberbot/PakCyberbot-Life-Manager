import { describe, expect, it } from 'vitest';
import { errorReport, hidePrivate, isNewerVersion, newerRelease } from './version';

describe('versions', () => {
  it('compares by number, not by text', () => {
    expect(isNewerVersion('v1.10.0', '1.9.3')).toBe(true);
    expect(isNewerVersion('1.4.1', '1.4.1')).toBe(false);
    expect(isNewerVersion('1.4.0', '1.4.1')).toBe(false);
    expect(isNewerVersion('2.0.0', '1.99.99')).toBe(true);
    expect(isNewerVersion('2.0.0-beta', '1.0.0')).toBe(false);
  });
  it('copes with any answer', () => {
    expect(newerRelease({ tag_name: 'v2.0.0' }, '1.4.1')).toBe('2.0.0');
    for (const answer of [null, {}, { tag_name: 5 }, { message: 'Not Found' }, 'x']) expect(newerRelease(answer, '1.4.1')).toBeNull();
  });
});

describe('error details', () => {
  it('leave out names, addresses and keys', () => {
    const text = hidePrivate(
      `C:\\Users\\Some One\\x.pdf /home/me/y file:///C:/Users/someone/z me@example.com https://a.b/?key=SECRET1&x=1 AIzaSyA1234567890 sk-ant-abcdefgh123`
    );
    for (const secret of ['Some One', '/me/', 'someone', 'example.com', 'SECRET1', 'AIzaSy', 'abcdefgh']) expect(text).not.toContain(secret);
    expect(text).toContain('x.pdf');
    expect(text).toContain('&x=1');
  });
  it('say so when there are none', () => {
    expect(errorReport([], { version: '1.4.1', system: 'Test' })).toContain('No errors');
  });
});
