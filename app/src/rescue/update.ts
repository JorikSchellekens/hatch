// Hatch's self-update as the rescue screen shows it (SPEC 10), plus the pure
// rules of the native updater. Pure (no react-native), so it runs under `bun test`.
//
// isNewer, decide, foregroundCheckDue, mayDownload and parseVersion are the
// same rules as modules/hatch-engine/.../UpdatePolicy.kt, which runs them on
// the phone. Both are held to modules/hatch-engine/selfUpdate.vectors.json
// (app/src/runtime/test/selfUpdate.test.ts): change the two together.
import { S } from '../strings';

export type UpdateState = 'idle' | 'checking' | 'downloading' | 'ready' | 'waiting-for-idle' | 'installing' | 'needs-permission' | 'error';

/** HatchUpdate.status() (SelfUpdate.status in Kotlin). */
export type UpdateStatus = {
  installed: number;
  available: number | null;
  availableName?: string | null;
  availableCommit?: string | null;
  state: UpdateState;
  error?: string | null;
  /** 0..1 while downloading. */
  progress?: number | null;
  /** Android wants a tap on its confirm screen (the notification "Hatch update ready"). */
  needsTap?: boolean;
  /** "Install unknown apps" is on for Hatch. */
  canInstall?: boolean;
  lastCheckAt?: number;
  lastUpdate?: { from: number; to: number; at: number } | null;
};

export type VersionInfo = { versionCode: number; versionName: string; commit: string; apk: string; sha256: string; size: number; builtAt: string };

export const FOREGROUND_EVERY_MS = 60 * 60 * 1000;

export function isNewer(available: number | null, installed: number): boolean {
  return available != null && available > installed;
}

export type Decision = 'install' | 'wait-busy' | 'wait-screen';

/** busy: hatchd's status.busy, null when hatchd did not answer (counts as busy). */
export function decide(busy: boolean | null, screenOn: boolean, manual: boolean): Decision {
  if (busy !== false) return 'wait-busy';
  if (manual || !screenOn) return 'install';
  return 'wait-screen';
}

export function foregroundCheckDue(lastCheckAt: number, now: number): boolean {
  return lastCheckAt <= 0 || now < lastCheckAt || now - lastCheckAt >= FOREGROUND_EVERY_MS;
}

export function mayDownload(metered: boolean, manual: boolean): boolean {
  return !metered || manual;
}

/** version.json, checked like UpdatePolicy.parse; null when malformed. */
export function parseVersion(text: string): VersionInfo | null {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const code = typeof o.versionCode === 'number' ? Math.trunc(o.versionCode) : -1;
  const apk = typeof o.apk === 'string' ? o.apk : '';
  const sha = typeof o.sha256 === 'string' ? o.sha256.toLowerCase() : '';
  const size = typeof o.size === 'number' ? Math.trunc(o.size) : -1;
  if (code <= 0 || !/^[A-Za-z0-9._-]+\.apk$/.test(apk) || !/^[0-9a-f]{64}$/.test(sha) || size <= 0) return null;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return { versionCode: code, versionName: str(o.versionName), commit: str(o.commit), apk, sha256: sha, size, builtAt: str(o.builtAt) };
}

export type UpdateRow = { title: string; line: string; action: 'update' | 'check' | 'allow' | null; actionLabel: string | null };

/** The rescue screen's version row. */
export function updateRow(s: UpdateStatus): UpdateRow {
  const title = S.rescueVersion(s.installed);
  const next = isNewer(s.available, s.installed) ? s.available! : null;
  const update = (line: string): UpdateRow => ({ title, line, action: 'update', actionLabel: S.rescueVersionUpdate(next!) });
  switch (s.state) {
    case 'checking':
      return { title, line: S.rescueVersionChecking, action: null, actionLabel: null };
    case 'downloading':
      return { title, line: S.rescueVersionDownloading(next ?? 0, Math.round((s.progress ?? 0) * 100)), action: null, actionLabel: null };
    case 'installing':
      return { title, line: S.rescueVersionInstalling(next ?? 0), action: null, actionLabel: null };
    case 'needs-permission':
      return { title, line: S.rescueVersionAllow, action: 'allow', actionLabel: S.rescueVersionAllowButton };
    case 'waiting-for-idle':
      return next ? update(S.rescueVersionWaiting(next)) : { title, line: S.rescueVersionUpToDate, action: 'check', actionLabel: S.rescueVersionCheck };
    case 'error':
      return next ? update(S.rescueVersionFailed) : { title, line: S.rescueVersionCheckFailed, action: 'check', actionLabel: S.rescueVersionCheck };
    default:
      if (!next) return { title, line: S.rescueVersionUpToDate, action: 'check', actionLabel: S.rescueVersionCheck };
      if (s.state === 'ready' && s.needsTap) return update(S.rescueVersionTap(next));
      return update(S.rescueVersionOut(next));
  }
}
