// A host for the Bare process in tests: spawns main.js and speaks frames, like
// Hatch's Kotlin WorkerHost does on the phone.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Decoder, encodeJson, encodeBin } from '../src/frames.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MAIN = path.join(here, '..', 'src', 'main.js');

/** The Bare binary if installed (devDependency), else null. */
export function bareBin() {
  for (const p of [path.join(here, '..', 'node_modules', '.bin', 'bare'), path.join(here, '..', '..', '..', 'node_modules', '.bin', 'bare')]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** `onAsk(m, bytes)`: answers what the backup job asks of Hatch; a Buffer goes back as bytes. */
export function spawnProcess(runtime, args, onAsk = null) {
  const bin = runtime === 'bare' ? bareBin() : process.execPath;
  const child = spawn(bin, [MAIN, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  let next = 1;
  const waiting = new Map();
  const events = [];
  const messages = [];
  const bytes = [];
  let stderr = '';
  const listeners = new Set();
  const asked = async (m, b) => {
    try {
      const r = await onAsk(m, b);
      child.stdin.write(Buffer.isBuffer(r) ? encodeBin({ rs: m.rq }, r) : encodeJson({ rs: m.rq, r: r ?? null }));
    } catch (e) {
      child.stdin.write(encodeJson({ rs: m.rq, e: { code: e.code, message: e.message } }));
    }
  };
  const dec = new Decoder(
    (m) => {
      if (m.rq) return void asked(m);
      if (m.id && waiting.has(m.id)) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.e) w.reject(Object.assign(new Error(m.e.message), { code: m.e.code }));
        else w.resolve(m.r);
      } else if (m.ev) events.push(m.ev);
      else if ('msg' in m) messages.push(m.msg);
      for (const f of listeners) f(m);
    },
    (meta, b) => (meta.rq ? void asked(meta, b) : bytes.push({ meta: meta.meta, bytes: b }))
  );
  child.stdout.on('data', (c) => dec.push(c));
  child.stderr.on('data', (c) => (stderr += c));
  const exited = new Promise((r) => child.on('exit', (code) => r(code)));
  return {
    child, events, messages, bytes, exited,
    get stderr() { return stderr; },
    call: (m, ...a) => new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      child.stdin.write(encodeJson({ id, m, a }));
    }),
    callAs: (as, m, ...a) => new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      child.stdin.write(encodeJson({ id, m, a, as }));
    }),
    request: (frame) => new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      child.stdin.write(encodeJson({ ...frame, id }));
    }),
    send: (obj) => child.stdin.write(encodeJson(obj)),
    sendBytes: (meta, b) => child.stdin.write(encodeBin({ meta }, b)),
    waitEvent: (pred, ms = 20000) => new Promise((resolve, reject) => {
      const found = events.find(pred);
      if (found) return resolve(found);
      const t = setTimeout(() => reject(new Error('no such event; stderr: ' + stderr.slice(-500))), ms);
      const f = (m) => { if (m.ev && pred(m.ev)) { clearTimeout(t); listeners.delete(f); resolve(m.ev); } };
      listeners.add(f);
    }),
    kill: () => child.kill('SIGKILL'),
  };
}
