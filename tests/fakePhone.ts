// Stand-ins for the phone's native plugins, on top of a folder and sql.js, so the phone's own
// database driver and Drive code can run in a test. Used through vi.mock in sync.test.ts.

import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';
import type { createFakeGoogle } from './fakeGoogle';

export const phone = { dir: '', google: null as ReturnType<typeof createFakeGoogle> | null };

const DB = () => path.join(phone.dir, 'databases', 'phone.db');
const at = ({ path: p, directory }: { path: string; directory?: string }) => (directory ? path.join(phone.dir, directory, p) : p);
const reply = (url: string, method?: string, data?: Buffer) => {
  const { status, body } = phone.google!.answer(url, method, data);
  return { status, text: body };
};

export const filesystem = {
  Directory: { Data: 'data', Cache: 'cache' },
  Filesystem: {
    async mkdir(o: { path: string; directory?: string }) {
      fs.mkdirSync(at(o), { recursive: true });
    },
    async readdir(o: { path: string; directory?: string }) {
      return { files: fs.readdirSync(at(o)).map((name) => ({ name, size: fs.statSync(path.join(at(o), name)).size })) };
    },
    async stat(o: { path: string; directory?: string }) {
      return { size: fs.statSync(at(o)).size };
    },
    async readFile(o: { path: string; directory?: string }) {
      return { data: fs.readFileSync(at(o)).toString('base64') };
    },
    async writeFile(o: { path: string; directory?: string; data: string }) {
      fs.writeFileSync(at(o), Buffer.from(o.data, 'base64'));
    },
    async deleteFile(o: { path: string; directory?: string }) {
      fs.rmSync(at(o));
    },
    async rename(o: { from: string; to: string; directory?: string; toDirectory?: string }) {
      fs.renameSync(at({ path: o.from, directory: o.directory }), at({ path: o.to, directory: o.toDirectory }));
    },
    async copy(o: { from: string; to: string; directory?: string; toDirectory?: string }) {
      fs.copyFileSync(at({ path: o.from, directory: o.directory }), at({ path: o.to, directory: o.toDirectory }));
    },
    async getUri(o: { path: string; directory?: string }) {
      return { uri: at(o) };
    },
  },
};

export const http = {
  async request({ url, method, data }: { url: string; method?: string; data?: string }) {
    const { status, text } = reply(url, method, data === undefined ? undefined : Buffer.from(data));
    return { status, data: text.length > 0 ? JSON.parse(text.toString()) : '', headers: {}, url };
  },
};

export const fileTransfer = {
  FileTransfer: {
    async uploadFile({ url, path: source, method }: { url: string; path: string; method?: string }) {
      const { status, text } = reply(url, method, fs.readFileSync(source));
      return { responseCode: String(status), response: text.toString() };
    },
    async downloadFile({ url, path: target }: { url: string; path: string }) {
      const { status, text } = reply(url);
      if (status !== 200) throw new Error(`HTTP ${status}`);
      fs.writeFileSync(target, text);
    },
  },
};

class Connection {
  private db!: Database;
  async open() {
    fs.mkdirSync(path.dirname(DB()), { recursive: true });
    const SQL = await initSqlJs();
    this.db = new SQL.Database(fs.existsSync(DB()) ? fs.readFileSync(DB()) : undefined);
  }
  private save() {
    fs.writeFileSync(DB(), this.db.export());
  }
  getUrl = async () => ({ url: DB() });
  async query(sql: string, params: never[] = []) {
    const statement = this.db.prepare(sql);
    statement.bind(params);
    const values: unknown[] = [];
    while (statement.step()) values.push(statement.getAsObject());
    statement.free();
    return { values };
  }
  async run(sql: string, params: never[] = []) {
    this.db.run(sql, params);
  }
  async execute(sql: string) {
    this.db.exec(sql);
    // Only then is the file up to date, as on the phone.
    if (/checkpoint|VACUUM/.test(sql)) this.save();
  }
  async executeSet(set: { statement: string; values: never[] }[]) {
    for (const { statement, values } of set) this.db.run(statement, values);
  }
  async close() {
    this.save();
    this.db.close();
  }
}

export const sqlite = {
  CapacitorSQLite: {},
  SQLiteConnection: class {
    checkConnectionsConsistency = async () => ({ result: false });
    isConnection = async () => ({ result: false });
    createConnection = async () => new Connection();
    closeConnection = async () => {};
  },
};
