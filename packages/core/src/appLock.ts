// The app lock. It belongs to one device, so it's kept in localStorage and never synced. It keeps
// other people out of the app; it doesn't encrypt the database.

import { create } from 'zustand';

const KEY = 'appLock';
const ROUNDS = 310_000;
const FREE_TRIES = 5;
const MAX_WAIT_MS = 15 * 60_000;
export const MIN_PIN_LENGTH = 4;

interface Secret {
  salt: string;
  hash: string;
}

interface StoredLock {
  pin: Secret;
  /** For a forgotten PIN; shown once, when the lock is set. */
  recovery: Secret;
  /** Minutes away before it locks again. */
  after: number;
  /** Also accept the phone's own fingerprint, face or screen lock. */
  biometric: boolean;
  fails: number;
  /** No more tries before this time. */
  waitUntil: number;
}

/** The phone supplies this; a computer has none. */
export interface Biometrics {
  isAvailable: () => Promise<boolean>;
  ask: () => Promise<boolean>;
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16));

async function hashOf(text: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: ROUNDS }, key, 256)));
}

async function secretOf(text: string): Promise<Secret> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await hashOf(text, salt) };
}

const matches = async (text: string, secret: Secret) => (await hashOf(text, secret.salt)) === secret.hash;

// No letters or digits that look alike. 32 of them, so a random byte maps evenly.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRecoveryCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + ALPHABET[b % 32]).join('');
const tidyCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

function read(): StoredLock | null {
  try {
    const lock = JSON.parse(localStorage.getItem(KEY) ?? 'null') as StoredLock | null;
    return lock?.pin?.hash && lock.recovery?.hash ? lock : null;
  } catch {
    return null;
  }
}

interface LockState {
  enabled: boolean;
  locked: boolean;
  after: number;
  biometric: boolean;
  waitUntil: number;
  /** Turns the lock on, or changes its PIN. Returns the recovery code to write down. */
  setPin: (pin: string) => Promise<string>;
  turnOff: () => void;
  change: (patch: Partial<Pick<StoredLock, 'after' | 'biometric'>>) => void;
  lock: () => void;
  /** Wrong tries are counted, and after five each one adds a longer wait. */
  tryPin: (pin: string) => Promise<boolean>;
  /** Turns the lock off if the code is right. Counts as a try. */
  tryRecovery: (code: string) => Promise<boolean>;
  tryBiometrics: () => Promise<boolean>;
}

let biometrics: Biometrics | null = null;
export const setBiometrics = (provider: Biometrics) => void (biometrics = provider);
export const hasBiometrics = async () => !!biometrics && (await biometrics.isAvailable().catch(() => false));

const shown = (lock: StoredLock | null) => ({ enabled: !!lock, after: lock?.after ?? 1, biometric: !!lock?.biometric, waitUntil: lock?.waitUntil ?? 0 });

export const useLockStore = create<LockState>((set, get) => {
  const save = (lock: StoredLock | null) => {
    if (lock) localStorage.setItem(KEY, JSON.stringify(lock));
    else localStorage.removeItem(KEY);
    set(shown(lock));
  };

  async function attempt(text: string, which: 'pin' | 'recovery'): Promise<boolean> {
    const lock = read();
    if (!lock) return true;
    if (Date.now() < lock.waitUntil) return false;
    if (await matches(text, lock[which])) {
      save({ ...lock, fails: 0, waitUntil: 0 });
      return true;
    }
    const fails = lock.fails + 1;
    save({ ...lock, fails, waitUntil: fails < FREE_TRIES ? 0 : Date.now() + Math.min(MAX_WAIT_MS, 30_000 * 2 ** (fails - FREE_TRIES)) });
    return false;
  }

  const stored = read();
  return {
    ...shown(stored),
    locked: !!stored,

    async setPin(pin) {
      const code = newRecoveryCode();
      const before = read();
      const [pinSecret, recovery] = await Promise.all([secretOf(pin), secretOf(tidyCode(code))]);
      save({ pin: pinSecret, recovery, after: before?.after ?? 1, biometric: before?.biometric ?? false, fails: 0, waitUntil: 0 });
      return code;
    },
    turnOff() {
      save(null);
      set({ locked: false });
    },
    change(patch) {
      const lock = read();
      if (lock) save({ ...lock, ...patch });
    },
    lock: () => set({ locked: get().enabled }),
    async tryPin(pin) {
      const ok = await attempt(pin, 'pin');
      if (ok) set({ locked: false });
      return ok;
    },
    async tryRecovery(code) {
      const ok = await attempt(tidyCode(code), 'recovery');
      if (ok) get().turnOff();
      return ok;
    },
    async tryBiometrics() {
      const ok = get().biometric && !!biometrics && (await biometrics.ask().catch(() => false));
      if (ok) set({ locked: false });
      return ok;
    },
  };
});
