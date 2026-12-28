// Where a backup is kept. The engine (backup.js, restore.js) sees one small thing:
//   list(set)              [{name, size}] of one phone's backups; list() names the sets
//   put(set, name, bytes)  get(set, name)  del(set, name)
// A store never has to replace a file or rename one: each object is written once
// under a name of its own, and a backup counts only when its snapshot, written last,
// is there. That is all a cloud folder can be trusted with.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { BackupError, hash, hex } from './seal.js';

/** A plain folder: tests, and a backup file unpacked on the phone. */
export class Folder {
  constructor(dir) {
    this.dir = dir;
  }

  async list(set) {
    const dir = set ? path.join(this.dir, set) : this.dir;
    if (!fs.existsSync(dir)) return [];
    const all = fs.readdirSync(dir);
    if (!set) return all.filter((n) => fs.statSync(path.join(dir, n)).isDirectory());
    return all.map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
  }

  async put(set, name, bytes) {
    fs.mkdirSync(path.join(this.dir, set), { recursive: true });
    fs.writeFileSync(path.join(this.dir, set, name), bytes);
  }

  async get(set, name) {
    return fs.readFileSync(path.join(this.dir, set, name));
  }

  async del(set, name) {
    fs.rmSync(path.join(this.dir, set, name), { force: true });
  }
}

/** The folder the person picked, through Android (Backup.kt). `ask(op, fields, bytes)` is one request over the pipe. */
export class Picked {
  constructor(ask) {
    this.ask = ask;
  }
  list(set) {
    return this.ask('list', { set: set ?? null });
  }
  put(set, name, bytes) {
    return this.ask('put', { set, name }, bytes);
  }
  get(set, name) {
    return this.ask('get', { set, name });
  }
  del(set, name) {
    return this.ask('del', { set, name });
  }
}

// ---- one file ----
// Google Drive and others offer Android single files, not folders. The same objects,
// one after the other: MAGIC, then for each {"name","n"} on a line and n bytes, and at
// last {"end": hash of all before}. Read from front to back only.
const MAGIC = 'HATCH BACKUP 1\n';

/** Writes one file through `write(bytes)`: put each object, then end(), which gives the hash that must come back when it is read. */
export class FileWriter {
  constructor(write) {
    this.write = write;
    this.all = new Running();
    this.begun = false;
    this.size = 0;
  }

  async _out(b) {
    this.size += b.length;
    await this.write(b);
  }

  async put(name, bytes) {
    const b = b4a.concat([b4a.from((this.begun ? '' : MAGIC) + JSON.stringify({ name, n: bytes.length }) + '\n'), bytes]);
    this.begun = true;
    this.all.add(b);
    await this._out(b);
  }

  async end() {
    const end = this.all.end();
    await this._out(b4a.from(JSON.stringify({ end }) + '\n'));
    return end;
  }
}

/**
 * Reads one file back: onObject(name, bytes) for each object in it. BackupError NOT_ONE when it
 * is no backup, CUT when it stops early, DAMAGED when what is in it changed.
 */
export async function readFile(chunks, onObject) {
  const all = new Running();
  let buf = b4a.alloc(0);
  let state = 'magic';
  let want = null;
  for await (const c of chunks) {
    buf = buf.length ? b4a.concat([buf, c]) : c;
    for (;;) {
      if (state === 'magic') {
        if (buf.length < MAGIC.length) break;
        if (b4a.toString(buf.subarray(0, MAGIC.length)) !== MAGIC) throw new BackupError(b4a.toString(buf.subarray(0, 13)) === MAGIC.slice(0, 13) ? 'NEWER' : 'NOT_ONE');
        all.add(buf.subarray(0, MAGIC.length));
        buf = buf.subarray(MAGIC.length);
        state = 'head';
      } else if (state === 'head') {
        const i = buf.indexOf(10);
        if (i < 0) {
          if (buf.length > 4096) throw new BackupError('DAMAGED');
          break;
        }
        let head;
        try {
          head = JSON.parse(b4a.toString(buf.subarray(0, i)));
        } catch {
          throw new BackupError('DAMAGED');
        }
        if (head.end) {
          if (head.end !== all.end()) throw new BackupError('DAMAGED');
          return head.end;
        }
        if (typeof head.name !== 'string' || !/^[a-z0-9][a-zA-Z0-9.-]{0,80}$/.test(head.name) || !Number.isSafeInteger(head.n) || head.n < 0 || head.n > 64 * 1024 * 1024) throw new BackupError('DAMAGED');
        all.add(buf.subarray(0, i + 1));
        buf = buf.subarray(i + 1);
        want = head;
        state = 'body';
      } else {
        if (buf.length < want.n) break;
        const bytes = buf.subarray(0, want.n);
        all.add(bytes);
        buf = buf.subarray(want.n);
        await onObject(want.name, bytes);
        state = 'head';
      }
    }
  }
  throw new BackupError(state === 'magic' ? 'NOT_ONE' : 'CUT');
}

/** A hash of everything so far that does not mind how it was cut: 1 MB at a time. */
class Running {
  constructor() {
    this.h = hash(['']);
    this.part = [];
    this.n = 0;
  }
  add(b) {
    while (b.length) {
      const take = b.subarray(0, 1024 * 1024 - this.n);
      this.part.push(b4a.from(take));
      this.n += take.length;
      b = b.subarray(take.length);
      if (this.n === 1024 * 1024) this._fold();
    }
  }
  _fold() {
    this.h = hash([this.h, ...this.part]);
    this.part = [];
    this.n = 0;
  }
  end() {
    if (this.n) this._fold();
    return hex(this.h);
  }
}
