// A small Google Drive in memory: folders, files, and what both apps ask of them.

export interface DriveFile {
  id: string;
  name: string;
  parents: string[];
  mimeType?: string;
  bytes: Buffer;
  modifiedTime: string;
}

export interface Reply {
  status: number;
  body: string | Buffer;
}

export function createFakeGoogle() {
  const files = new Map<string, DriveFile>();
  const state = { offline: false, revoked: false, contentUploads: [] as string[] };
  let clock = Date.parse('2026-01-01T00:00:00Z');
  let nextId = 1;
  const json = (body: unknown, status = 200): Reply => ({ status, body: JSON.stringify(body) });
  const shown = (f: DriveFile) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: String(f.bytes.length) });
  const write = (file: DriveFile, bytes: Buffer) => {
    file.bytes = bytes;
    file.modifiedTime = new Date((clock += 1000)).toISOString();
    state.contentUploads.push(file.name);
  };
  const add = (meta: Partial<DriveFile>): DriveFile => {
    const file = { id: `file${nextId++}`, name: '', parents: [], bytes: Buffer.alloc(0), modifiedTime: new Date((clock += 1000)).toISOString(), ...meta };
    files.set(file.id, file);
    return file;
  };

  function find(query: string, pageToken: string | null): Reply {
    const name = /name='([^']*)'/.exec(query)?.[1];
    const parent = /'([^']*)' in parents/.exec(query)?.[1];
    const folder = query.includes('mimeType=');
    const found = [...files.values()].filter(
      (f) => (!name || f.name === name) && (!parent || f.parents.includes(parent)) && (!folder || f.mimeType === 'application/vnd.google-apps.folder')
    );
    // Two at a time, so asking for the next page is always tested.
    const from = Number(pageToken ?? 0);
    return json({ files: found.slice(from, from + 2).map(shown), ...(from + 2 < found.length ? { nextPageToken: String(from + 2) } : {}) });
  }

  function answer(address: string, method = 'GET', body?: Buffer): Reply {
    if (state.offline) throw new TypeError('fetch failed');
    const url = new URL(address);
    if (url.host === 'oauth2.googleapis.com') return state.revoked ? json({ error: 'invalid_grant' }, 400) : json({ access_token: 'token' });
    const id = /\/files\/([^/?]+)/.exec(url.pathname)?.[1];
    const file = id ? files.get(id) : undefined;
    if (id && !file) return json({ error: 'not found' }, 404);
    if (url.pathname.startsWith('/upload/')) {
      if (url.searchParams.get('uploadType') === 'media') {
        write(file!, body!);
        return json(shown(file!));
      }
      const boundary = body!.subarray(0, body!.indexOf('\r\n'));
      const metaStart = body!.indexOf('\r\n\r\n') + 4;
      const next = body!.indexOf(boundary, metaStart);
      const target = file ?? add(JSON.parse(body!.subarray(metaStart, next).toString()) as Partial<DriveFile>);
      write(target, body!.subarray(body!.indexOf('\r\n\r\n', next) + 4, body!.lastIndexOf(boundary) - 2));
      return json(shown(target));
    }
    if (method === 'POST') return json(shown(add(JSON.parse(body!.toString()) as Partial<DriveFile>)));
    if (method === 'DELETE') {
      files.delete(id!);
      return { status: 204, body: '' };
    }
    if (url.searchParams.get('alt') === 'media') return { status: 200, body: file!.bytes };
    return find(url.searchParams.get('q') ?? '', url.searchParams.get('pageToken'));
  }

  const named = (name: string) => [...files.values()].find((f) => f.name === name);
  return { answer, state, files, named };
}
