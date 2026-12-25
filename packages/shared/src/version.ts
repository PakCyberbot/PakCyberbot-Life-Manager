// New versions of the app, and the text for a bug report.

export const REPO_URL = 'https://github.com/PakCyberbot/PakCyberbot-Life-Manager';
export const LATEST_RELEASE_API = 'https://api.github.com/repos/PakCyberbot/PakCyberbot-Life-Manager/releases/latest';
export const LATEST_RELEASE_URL = `${REPO_URL}/releases/latest`;

/** "v1.10.0" is newer than "1.9.3". Anything that isn't a plain version is never newer. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parts = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())?.slice(1).map(Number);
  const [a, b] = [parts(candidate), parts(current)];
  if (!a || !b) return false;
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] > b[at];
}

export interface UpdateStatus {
  current: string;
  /** Set when there is a newer version. */
  latest: string | null;
  /** 'ready': downloaded, and installed by the next restart. */
  phase: 'idle' | 'checking' | 'downloading' | 'ready';
  error: string | null;
}

/** Reads GitHub's answer about the latest release. */
export function newerRelease(answer: unknown, current: string): string | null {
  const tag = (answer as { tag_name?: unknown } | null)?.tag_name;
  return typeof tag === 'string' && isNewerVersion(tag, current) ? tag.replace(/^v/, '') : null;
}

export interface LoggedError {
  at: string;
  where: string;
  message: string;
  stack?: string;
}

/** Takes out what a stranger shouldn't see: the user's name in folder paths, keys, addresses. */
export function hidePrivate(text: string): string {
  return text
    .replace(/([a-z]:[\\/]+users[\\/]+|\/(?:users|home)\/)[^\\/\n"']+/gi, '$1…')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '…@…')
    .replace(/\bdata:[\w/+.-]+;base64,[\w+/=]+/g, 'data:…')
    .replace(/([?&](?:key|token|access_token|code|client_secret)=)[^&\s"']+/gi, '$1…')
    .replace(/\b(?:sk-|AIza|GOCSPX-|ya29\.|1\/\/)[\w.-]{8,}/g, '…');
}

export function errorReport(errors: LoggedError[], about: { version: string; system: string }): string {
  const list = errors.map((e) => `[${e.at}] ${e.where}: ${e.message}${e.stack ? `\n${e.stack.split('\n').slice(0, 12).join('\n')}` : ''}`);
  return hidePrivate(
    [`Life Manager ${about.version}`, about.system, '', ...(list.length > 0 ? list : ['No errors since the app was opened.'])].join('\n')
  );
}
