// Entry of Hatch's Bare process. One process per job, started by Hatch (Kotlin
// WorkerHost on the phone):
//   main.js groups --dir <private dir> [--legacy <files/hatch>] [--bootstrap host:port,...] [--link-base url] [--server key] [--asleep 1]
//     (the data engine: personal data, groups, devices, and share links: route.js)
//   main.js backup --hatch </sdcard/Hatch> --priv <files dir>
//     (making a backup and putting one back: backup/job.js)
//   main.js worker --app <appId> --entry <worker.js> --dir <app's worker dir>
// stdout carries frames (frames.js) only; console output goes to stderr, which
// Hatch writes to the app's log.
import { input, output, errput, argv, exit, onFatal } from '#stdio';
import { Decoder, encodeJson, encodeBin } from './frames.js';
import { route } from './route.js';

const args = parseArgs(argv);
const write = (buf) => output.write(buf);
const send = (obj) => write(encodeJson(obj));

const fmt = (a) => a.map((x) => (typeof x === 'string' ? x : safe(x))).join(' ') + '\n';
for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = (...a) => errput.write(fmt(a));

onFatal((err) => {
  try {
    send({ ev: { type: 'fatal', message: String(err?.stack ?? err) } });
  } catch {}
  setTimeout(() => exit(70), 50);
});

if (args._[0] === 'groups') await groups();
else if (args._[0] === 'worker') await worker();
else if (args._[0] === 'backup') await backup();
else {
  console.error('usage: main.js groups --dir D | backup --hatch D --priv D | worker --app ID --entry FILE --dir D');
  exit(2);
}

async function groups() {
  const { Engine } = await import('./engine.js');
  const swarm = {};
  if (args.bootstrap) swarm.bootstrap = args.bootstrap.split(',').map((hp) => {
    const [host, port] = hp.split(':');
    return { host, port: Number(port) };
  });
  // --legacy: Hatch's files/hatch, where apps kept their data before the one data layer (legacy.js).
  const engine = new Engine({ dir: args.dir, legacyRoot: args.legacy ?? null, swarm, linkBase: args['link-base'], server: args.server ?? null, asleep: args.asleep === '1', onEvent: (ev) => send({ ev }) });
  const ready = engine.start();
  const call = (msg) => route(engine, msg);
  const decoder = new Decoder(async (msg) => {
    if (msg.m === 'close' && msg.as == null) {
      await engine.close().catch(() => {});
      send({ id: msg.id, r: true });
      return setTimeout(() => exit(0), 20);
    }
    try {
      await ready;
      if (msg.m === 'hello') return send({ id: msg.id, r: { device: engine.device, me: engine.me } });
      const r = await call(msg);
      send({ id: msg.id, r: r ?? null }); // an answer too big to send becomes the error below
    } catch (err) {
      send({ id: msg.id, e: { code: err?.code ?? 'ERROR', message: String(err?.message ?? err) } });
    }
  }, () => {}, (why) => console.error(`skipped: ${why}`));
  input.on('data', (c) => decoder.push(c));
  input.on('end', async () => {
    await engine.close().catch(() => {});
    exit(0);
  });
  await ready;
  send({ ev: { type: 'ready', device: engine.device } });
}

async function backup() {
  const { job, importInto } = await import('./backup/job.js');
  const asked = new Map();
  let n = 0;
  const ask = (op, fields = {}, bytes = null) =>
    new Promise((resolve, reject) => {
      const rq = ++n;
      asked.set(rq, { resolve, reject });
      write(bytes ? encodeBin({ rq, op, ...fields }, bytes) : encodeJson({ rq, op, ...fields }));
    });
  const answer = (rs, r, e) => {
    const w = asked.get(rs);
    asked.delete(rs);
    if (e) w?.reject(new BackupError(e.code ?? 'ERROR', e.message));
    else w?.resolve(r);
  };
  const { BackupError } = await import('./backup/seal.js');
  const calls = job({ places: { hatch: args.hatch, priv: args.priv }, ask, tell: (ev) => send({ ev }), importData: importInto });
  const decoder = new Decoder(
    async (msg) => {
      if (msg.rs) return answer(msg.rs, msg.r, msg.e);
      try {
        if (!Object.hasOwn(calls, msg.m)) throw new BackupError('BAD_CALL', `Unknown call ${msg.m}`);
        send({ id: msg.id, r: (await calls[msg.m](...(msg.a ?? []))) ?? null });
      } catch (err) {
        console.error(`backup ${msg.m}: ${err?.stack ?? err}`);
        send({ id: msg.id, e: { code: err?.code ?? 'ERROR', message: String(err?.message ?? err) } });
      }
    },
    (meta, bytes) => answer(meta.rs, bytes),
    (why) => console.error(`skipped: ${why}`)
  );
  input.on('data', (c) => decoder.push(c));
  input.on('end', () => exit(0));
  send({ ev: { type: 'ready' } });
}

async function worker() {
  // An app's own worker (sdk: "Workers"). It gets a small `hatch` object:
  // messages and bytes to and from the app's screen, and its own folder.
  const listeners = { message: new Set(), bytes: new Set(), stop: new Set() };
  const hatch = {
    appId: args.app,
    dataDir: args.dir,
    send: (data) => send({ msg: data }),
    sendBytes: (bytes, meta = {}) => write(encodeBin({ meta }, bytes)),
    on: (type, fn) => {
      listeners[type]?.add(fn);
      return () => listeners[type]?.delete(fn);
    },
    log: (...a) => console.log(...a),
  };
  const decoder = new Decoder(
    (m) => {
      if (m.stop) {
        Promise.allSettled([...listeners.stop].map((f) => f())).then(() => exit(0));
        return;
      }
      if ('msg' in m) for (const f of listeners.message) f(m.msg);
    },
    (meta, bytes) => {
      for (const f of listeners.bytes) f(bytes, meta.meta ?? {});
    },
    (why) => console.error(`skipped: ${why}`)
  );
  input.on('data', (c) => decoder.push(c));
  input.on('end', () => exit(0));
  const start = await loadWorker(args.entry, args.libs);
  await start(hatch);
  send({ ev: { type: 'ready' } });
}

/**
 * Loads dist/worker.js (CommonJS, from hatchd's bundler) with a require() that
 * only knows the worker table (worker-modules.cjs), like screens get the host's
 * externals. Under Node (tests) Node's own modules stand in.
 */
async function loadWorker(entry, libs) {
  const fs = (await import('fs')).default;
  let base;
  if (typeof Bare !== 'undefined') {
    await import('bare-node-runtime/global');
    // Libraries reach for process.stdout / stderr (debug checks for colours).
    // stdout carries frames and fd 2 is already open here: both point at our stderr.
    const { errput } = await import('#stdio');
    for (const k of ['stdout', 'stderr']) {
      try {
        Object.defineProperty(globalThis.process, k, { value: Object.assign(errput, { isTTY: false, fd: 2 }), configurable: true });
      } catch {}
    }
    if (!globalThis.DOMException) {
      globalThis.DOMException = class DOMException extends Error {
        constructor(message, name = 'Error') {
          super(message);
          this.name = name;
        }
      };
    }
    base = (await import('./worker-modules.cjs')).default;
  } else {
    const { createRequire } = await import('module');
    const nodeRequire = createRequire(import.meta.url);
    base = (name) => {
      if (name === 'child_process' || name === 'node:child_process') throw new Error(`${name} is not available in Hatch workers`);
      return nodeRequire(name);
    };
  }
  // Libraries Hatch ships prebuilt (scripts/build-libs.mjs): <libs>/<name>.cjs, loaded on first require.
  const loaded = new Map();
  const req = (name) => {
    if (libs && /^[a-z][a-z0-9-]*$/.test(name)) {
      if (loaded.has(name)) return loaded.get(name);
      const file = `${libs}/${name}.cjs`;
      if (fs.existsSync(file)) {
        const m = evalCjs(fs.readFileSync(file, 'utf-8'), file);
        loaded.set(name, m);
        return m;
      }
    }
    return base(name);
  };
  const evalCjs = (code, file) => {
    const module = { exports: {} };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', code);
    fn(req, module, module.exports, file, file.replace(/\/[^/]*$/, ''));
    return module.exports;
  };
  const e = evalCjs(fs.readFileSync(entry, 'utf-8'), entry);
  const start = [e?.default, e, e?.start].find((f) => typeof f === 'function');
  if (!start) throw new Error('A worker exports a default function start(hatch)');
  return start;
}

function parseArgs(list) {
  const out = { _: [] };
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) out[list[i].slice(2)] = list[++i];
    else out._.push(list[i]);
  }
  return out;
}

function safe(x) {
  try {
    return x instanceof Error ? x.stack : JSON.stringify(x);
  } catch {
    return String(x);
  }
}
