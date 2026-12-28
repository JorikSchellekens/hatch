// What to say while the engine gets ready, or why it stopped. Null when there is nothing to
// wait for. The one number is the download's own.
import type { EngineStatus } from '../engine/types';
import { megabytes, spaceShort } from './flow';
import { O } from './strings';

export function failedLine(s: Pick<EngineStatus, 'phase' | 'reason' | 'detail' | 'progress'>): string {
  if (s.reason === 'offline') return O.failedOffline;
  if (s.reason === 'download' || s.reason === 'checksum') return O.failedDownload;
  const short = spaceShort(s);
  if (short) return O.failedSpace(short.need, short.have);
  return s.reason === 'storage' ? O.failedStorage : O.failedOther;
}

export function readyLine(s: EngineStatus): string | null {
  if (s.phase === 'ready') return null;
  if (s.phase === 'failed' && s.reason !== 'folder') return failedLine(s);
  const mb = megabytes(s);
  return mb ? O.readyMb(mb.got, mb.all) : O.ready;
}
