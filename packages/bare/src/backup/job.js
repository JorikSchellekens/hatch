// The backup job (main.js backup): one short-lived process, started for one thing
// (Backup.kt). It can run before the engine is on the phone, so the first run can
// restore. Hatch asks it with {id, m, a}; it asks Hatch for what only Android can do
// (the picked folder or files, the running data engine) with {rq, op, ...}.
import fs from 'fs';
import path from 'path';
import { BackupError, newCode, readCode, keysOf } from './seal.js';
import { backupToFolder, backupToFile } from './backup.js';
import { sets, look, prepare, finish, undo, forget, told, cancel, sweep, copies, here } from './restore.js';
import { Folder, Picked, readFile } from './stores.js';

/** @param {(op:string, fields?:object, bytes?:Uint8Array)=>Promise<any>} ask */
export function job({ places: { hatch, priv }, ask, tell = () => {}, importData }) {
  const dir = path.join(priv, 'hatch/backup');
  const got = path.join(priv, 'hatch/restore-file'); // a picked file, taken apart
  const places = { hatch, priv, data: path.join(dir, 'data') };
  const picked = new Picked(ask);
  const files = {
    size: (file) => ask('size', { file }),
    begin: (file) => ask('begin', { file }),
    write: (bytes) => ask('write', {}, bytes),
    end: () => ask('end'),
    async *read(file) {
      await ask('open', { file });
      for (;;) {
        const b = await ask('read');
        if (!b?.length) return;
        yield b;
      }
    },
  };
  const from = (kind) => (kind === 'file' ? new Folder(got) : picked);
  return {
    newCode,
    readCode,
    here: () => here(places),
    finish: () => finish(places, { tell, log: (line) => console.error(`restore, ${line}`) }),
    undo: () => undo(places),
    copies: () => copies(places),
    /** With the ids of the apps the person was told about: all of it. Without: what is old enough. */
    forget: (known) => (known ? forget(places, { all: true, known }) : forget(places)),
    told: () => told(places),
    cancel: () => cancel(places),
    sweep: () => sweep(places),

    async backup({ kind, set, place, code, phone, version }) {
      forget(places);
      const o = { keys: keysOf(code), set, place, places, dir, phone, version, tell, exportData: (have) => ask('export', { dir: places.data, have }) };
      return kind === 'file' ? backupToFile({ ...o, files }) : backupToFolder({ ...o, store: picked });
    },

    /** The picked file, checked from end to end and kept on the phone until it is put back or let go. */
    async take() {
      fs.rmSync(got, { recursive: true, force: true });
      const to = new Folder(got);
      try {
        await readFile(files.read(0), (name, bytes) => to.put('file', name, bytes));
      } catch (err) {
        fs.rmSync(got, { recursive: true, force: true });
        throw err?.code === 'ENOSPC' ? new BackupError('NO_ROOM') : err;
      }
    },

    drop: () => fs.rmSync(got, { recursive: true, force: true }),

    sets: (kind) => sets(from(kind)),
    look: ({ kind, set, code }) => look({ store: from(kind), set, keys: keysOf(code) }),
    async prepare({ kind, set, name, code }) {
      const r = await prepare({ store: from(kind), set, name, keys: keysOf(code), places, importData, tell });
      fs.rmSync(got, { recursive: true, force: true });
      return r;
    },
  };
}

/** The records into a new store in `dir`, with an engine of its own that never goes on the network. */
export async function importInto(dir, data) {
  const { Engine } = await import('../engine.js');
  const engine = new Engine({ dir, asleep: true });
  try {
    await engine.ready();
    return await engine.importData(data);
  } finally {
    await engine.close();
  }
}
