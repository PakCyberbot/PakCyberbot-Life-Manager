// The last errors since the app was opened, for "Copy error details". Kept in memory only.

import { errorReport, type LoggedError } from '@life-manager/shared';
import { getApi } from './api';

const KEEP = 15;
const errors: LoggedError[] = [];

export function logError(where: string, error: unknown) {
  const { message, stack } = error instanceof Error ? error : { message: String(error), stack: undefined };
  errors.push({ at: new Date().toISOString(), where, message, stack });
  if (errors.length > KEEP) errors.shift();
}

/** Call once, first thing. */
export function watchErrors() {
  window.addEventListener('error', (e) => logError('error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));
}

export async function copyErrorDetails(): Promise<void> {
  let version = 'unknown version';
  try {
    version = (await getApi().updates.status()).current;
  } catch {
    // The app didn't get far enough to know. What went wrong is still worth copying.
  }
  await navigator.clipboard.writeText(errorReport(errors, { version, system: navigator.userAgent }));
}
