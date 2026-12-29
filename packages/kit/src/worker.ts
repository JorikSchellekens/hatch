// An app's worker (SPEC 6.10): <app>/worker.js running in a Bare process of
// its own, with real sockets and npm libraries, talking to the app's screen
// over messages. Native side: modules/hatch-runtime HatchBareModule.
import { requireOptionalNativeModule } from 'expo';
import { fromBase64, toBase64 } from './bytes';

type WorkerNative = {
  workerStart(appId: string): Promise<boolean>;
  workerSend(appId: string, json: string): void;
  workerSendBytes(appId: string, base64: string, meta: string): void;
  workerStop(appId: string): void;
  addListener(event: string, fn: (e: any) => void): { remove(): void };
};

let nativeOverride: WorkerNative | null = null;
/** Tests: use a fake native module. */
export function setWorkerNative(n: WorkerNative | null) {
  nativeOverride = n;
}

function need(): WorkerNative {
  const n = nativeOverride ?? requireOptionalNativeModule<WorkerNative>('HatchBare');
  if (!n) throw Object.assign(new Error('Workers are not in this version of Hatch'), { code: 'ERR_WORKER_UNAVAILABLE' });
  return n;
}

export type WorkerEventMap = {
  message: unknown;
  bytes: { bytes: Uint8Array; meta: Record<string, unknown> };
  exit: { code: number; error: string | null };
};

export type HatchWorker = {
  /** Starts this app's worker (worker.js), or attaches to the running one. Apps from someone else have none until they are unlocked. */
  start(): Promise<void>;
  /** Sends a JSON-able message to the worker (hatch.on('message') there). */
  send(message: unknown): void;
  /** Sends bytes (up to 16 MB) with optional JSON meta (hatch.on('bytes') there). */
  sendBytes(bytes: Uint8Array, meta?: Record<string, unknown>): void;
  on<K extends keyof WorkerEventMap>(event: K, fn: (e: WorkerEventMap[K]) => void): () => void;
  /** Stops it. It also stops when the app closes. */
  stop(): void;
};

/** `release` (the host's onRelease): the app's listeners go with it. Stopping the worker is the host's call. */
export function appWorker(appId: string, release?: (fn: () => void) => void): HatchWorker {
  const fns: { [K in keyof WorkerEventMap]: Set<(e: any) => void> } = { message: new Set(), bytes: new Set(), exit: new Set() };
  let subs: { remove(): void }[] | null = null;
  const fire = (k: keyof WorkerEventMap, v: unknown) => {
    for (const f of [...fns[k]]) {
      try {
        f(v);
      } catch {}
    }
  };
  const hook = () => {
    if (subs) return;
    const n = need();
    subs = [
      n.addListener('onWorkerMessage', (e: { appId: string; json: string }) => {
        if (e.appId === appId) fire('message', JSON.parse(e.json));
      }),
      n.addListener('onWorkerBytes', (e: { appId: string; base64: string; meta: string }) => {
        if (e.appId === appId) fire('bytes', { bytes: fromBase64(e.base64), meta: JSON.parse(e.meta || '{}') });
      }),
      n.addListener('onWorkerExit', (e: { appId: string; code: number; error: string | null }) => {
        if (e.appId === appId) fire('exit', { code: e.code, error: e.error ?? null });
      }),
    ];
    release?.(() => {
      subs?.forEach((s) => s.remove());
      subs = null;
    });
  };
  return {
    start: async () => {
      hook();
      await need().workerStart(appId);
    },
    send: (message) => need().workerSend(appId, JSON.stringify(message ?? null)),
    sendBytes: (bytes, meta) => need().workerSendBytes(appId, toBase64(bytes), JSON.stringify(meta ?? {})),
    on: (event, fn) => {
      hook();
      fns[event].add(fn as any);
      return () => fns[event].delete(fn as any);
    },
    stop: () => {
      need().workerStop(appId);
    },
  };
}
