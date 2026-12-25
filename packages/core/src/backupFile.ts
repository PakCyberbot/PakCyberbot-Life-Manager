// A backup file locked with a password: a 16-byte mark, the salt, the IV, then the database
// encrypted with AES-256-GCM. The same on both apps, so a file moves between them.

const MARK = 'LIFEMANAGER-BK1\n';
const ROUNDS = 600_000;
export const LOCKED_BACKUP_EXTENSION = 'lifebackup';
export const MIN_BACKUP_PASSWORD = 8;

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt') {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}

export function isLockedBackup(bytes: Uint8Array): boolean {
  return bytes.length > 60 && new TextDecoder('latin1').decode(bytes.subarray(0, 16)) === MARK;
}

export async function lockBackup(database: Uint8Array, password: string): Promise<Uint8Array<ArrayBuffer>> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, 'encrypt'), database as BufferSource);
  const file = new Uint8Array(44 + data.byteLength);
  file.set(new TextEncoder().encode(MARK), 0);
  file.set(salt, 16);
  file.set(iv, 32);
  file.set(new Uint8Array(data), 44);
  return file;
}

/** null: wrong password, or a damaged file. The two can't be told apart. */
export async function unlockBackup(file: Uint8Array, password: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = await keyFrom(password, file.slice(16, 32), 'decrypt');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: file.slice(32, 44) }, key, file.slice(44)));
  } catch {
    return null;
  }
}
