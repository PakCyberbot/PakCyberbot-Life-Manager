import { beforeEach, expect, it, vi } from 'vitest';
import { useLockStore } from './appLock';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
});

const lock = () => useLockStore.getState();

beforeEach(() => {
  vi.useRealTimers();
  lock().turnOff();
});

it('opens only with the right PIN, and never stores it', async () => {
  await lock().setPin('2580');
  lock().lock();
  expect(lock().locked).toBe(true);
  expect(localStorage.getItem('appLock')).not.toContain('2580');
  expect(await lock().tryPin('1111')).toBe(false);
  expect(lock().locked).toBe(true);
  expect(await lock().tryPin('2580')).toBe(true);
  expect(lock().locked).toBe(false);
});

it('makes guessing slower after five wrong tries, even for the right PIN', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
  await lock().setPin('2580');
  lock().lock();
  for (let i = 0; i < 5; i++) await lock().tryPin('0000');
  expect(lock().waitUntil).toBe(1_030_000);
  expect(await lock().tryPin('2580')).toBe(false);
  vi.setSystemTime(1_030_000);
  await lock().tryPin('0000');
  expect(lock().waitUntil).toBe(1_030_000 + 60_000);
  vi.setSystemTime(1_090_000);
  expect(await lock().tryPin('2580')).toBe(true);
  expect(lock().waitUntil).toBe(0);
});

it('the recovery code turns it off, however it is typed', async () => {
  const code = await lock().setPin('2580');
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  lock().lock();
  expect(await lock().tryRecovery('AAAA-AAAA-AAAA')).toBe(false);
  expect(await lock().tryRecovery(` ${code.toLowerCase().replace(/-/g, ' ')} `)).toBe(true);
  expect(lock()).toMatchObject({ enabled: false, locked: false });
});

it('does nothing when no lock is set', () => {
  lock().lock();
  expect(lock().locked).toBe(false);
});
