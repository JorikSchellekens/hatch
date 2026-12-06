// The words of the bar's small "working away" line (StatusChip): the most
// pressing app other than the one on screen, by name, with a count of the rest.
// Pure (no react-native), so it runs under `bun test`.
import { statusSummary, type AppStatusItem } from '../../../packages/kit/src/appStatus';
import { S } from '../strings';

export type AwayLine = {
  appId: string;
  text: string;
  /** "+2" when other apps have a state too. */
  more: string | null;
  tone: 'working' | 'ready' | 'needs';
  /** What a tap does: open the app, or (a new app that never worked) type the request again. */
  action: 'open' | 'retry';
  actionLabel: string | null;
  /** For retry: the words asked last time. */
  retryText: string;
  /** Changes so a window can wake its bar when something new arrives. */
  key: string;
};

export function awayLine(items: AppStatusItem[], skip: (e: AppStatusItem) => boolean): AwayLine | null {
  const sum = statusSummary(items, skip);
  if (!sum) return null;
  const { top, others, working } = sum;
  let text: string;
  let more: string | null = others ? S.awayMore(others) : null;
  if (top.state === 'working') {
    // Only working: one by name, several as a count.
    if (working > 1) {
      text = S.awayMany(working);
      more = null;
    } else text = top.isNew ? S.awayMaking(top.name) : S.awayChanging(top.name);
  } else if (top.state === 'ready') text = S.awayReady(top.name);
  else if (top.removed) text = S.awayRemoved(top.name);
  else if (top.why === 'interrupted') text = S.awayInterrupted(top.name);
  else if (top.why === 'signin') text = S.awaySignIn(top.name);
  else if (top.why === 'limit') text = S.awayLimit(top.name);
  else text = S.awayFailed(top.name);
  const retry = top.state === 'needs' && top.removed;
  return {
    appId: top.appId,
    text,
    more,
    tone: top.state,
    action: retry ? 'retry' : 'open',
    actionLabel: top.state === 'working' ? null : retry ? S.awayTryAgain : S.awayOpen,
    retryText: retry ? top.text : '',
    key: `${top.appId}:${top.state}:${top.why ?? ''}:${others}`,
  };
}
