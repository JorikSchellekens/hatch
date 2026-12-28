// The Hatch engine status API (SPEC 1 "Runtime", 11 "Then" item 6).
//
// The engine is what makes and changes apps: hatchd plus the official Claude
// Code CLI. In v2 it runs inside Hatch itself (no Termux): on first start Hatch
// downloads the claude CLI, checks it, prepares the bundled tools and starts
// hatchd. If v2 cannot run on this phone, Hatch falls back to the Termux engine
// (v1) and says so in `engine`. It tries v2 again after an update and after a
// restart of the phone (EngineRetry.kt), and moves back once no change runs.
//
// Use it from host code (onboarding, the bar) through `hatchEngine` in
// ./hatchEngine.ts:
//
//   import { hatchEngine } from './engine/hatchEngine';
//   const s = hatchEngine.status();            // EngineStatus, synchronous
//   const off = hatchEngine.onStatus((s) => …); // every change, returns unsubscribe
//   hatchEngine.start();                         // idempotent; Hatch also calls it at launch
//   hatchEngine.retry();                         // after phase "failed"
//
// Sign-in is not part of this status: once phase is "ready", use the hatchd
// connection (useEngine().loggedIn, startLogin() in ./client.ts).

/** Which engine runs (or is being set up). */
export type EngineKind =
  /** Bundled runtime inside the Hatch APK (default). */
  | 'v2'
  /** Termux + proot Debian (v1). Only used when v2 failed on this phone, or when forced. */
  | 'termux';

export type EnginePhase =
  /** Nothing started yet (before start(), or right after launch). */
  | 'idle'
  /** Fetching the Claude CLI. `progress` is set. First run, and after a Hatch update that pins a new CLI version. */
  | 'downloading'
  /** Checking, unpacking and linking the tools. Usually a few seconds. */
  | 'preparing'
  /** hatchd is starting. */
  | 'starting'
  /** hatchd is up: connect to ws://127.0.0.1:7457 (client.ts does this). */
  | 'ready'
  /** Stopped with `reason`. retry() starts again. */
  | 'failed';

/** Why phase is "failed". Map these to COPY.md lines; never show `detail`. */
export type EngineFailReason =
  /** No network, or the download host could not be reached. Retry when online. */
  | 'offline'
  /** The download broke off or the server answered with an error. Retry. */
  | 'download'
  /** The downloaded file did not match the published checksum. Retry. */
  | 'checksum'
  /** Not enough free space. `detail` says how much is needed. */
  | 'storage'
  /** The bundled tools do not run on this phone. Hatch switches to the Termux engine (engine becomes "termux"). */
  | 'unsupported'
  /** Everything is ready but Hatch has no folder yet (all files access): start() again once it does. */
  | 'folder'
  /** hatchd would not start or kept stopping. Retry. */
  | 'start'
  /** Termux engine chosen, but Termux is not set up yet: show the Termux setup screens. */
  | 'needsTermux'
  | 'unknown';

export type EngineProgress = {
  /** Bytes received so far. */
  bytes: number;
  /** Total bytes, or null when the server did not say. */
  total: number | null;
  /** 0..1, or null when total is unknown. */
  fraction: number | null;
};

export type EngineStatus = {
  phase: EnginePhase;
  /** The engine in use. v2 unless v2 failed with "unsupported" or Termux was forced. */
  engine: EngineKind;
  /** True when v2 was tried on this phone and Hatch fell back to Termux. */
  fellBack: boolean;
  /** While fellBack: the phone, the Hatch build and why v2 failed, for Settings and for sending to us by hand. */
  fallback: string | null;
  /** Set while phase is "downloading". */
  progress: EngineProgress | null;
  /** Set while phase is "failed". */
  reason: EngineFailReason | null;
  /** Technical detail for logs only (never shown to the person). */
  detail: string | null;
  /** The Claude CLI version Hatch runs (pinned per Hatch build), when known. */
  claudeVersion: string | null;
  /** Milliseconds since epoch of this status. */
  at: number;
};

export type EngineMode =
  /** v2, falling back to Termux if v2 is unsupported (default). */
  | 'auto'
  /** Always the bundled engine. */
  | 'v2'
  /** Always Termux (for testing, or if v2 misbehaves on a phone). */
  | 'termux';

export interface HatchEngineApi {
  /** Current status (synchronous; kept in sync by native events). */
  status(): EngineStatus;
  /** Called on every status change. Returns an unsubscribe function. */
  onStatus(listener: (status: EngineStatus) => void): () => void;
  /** Sets up (if needed) and starts the engine. Safe to call many times. */
  start(): Promise<void>;
  /** Starts again after "failed". */
  retry(): Promise<void>;
  /** Which engine to use. Takes effect on the next start(). */
  setMode(mode: EngineMode): Promise<void>;
  mode(): EngineMode;
}
