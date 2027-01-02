// What an invitation or a shared app says at each step. Pure: runtime/test/invite.test.ts.
import type { Invite } from '../../../../modules/hatch-runtime/sharing';
import { S } from '../../strings';

/** One page each; a step within one changes only its words. */
export type Phase = 'ask' | 'busy' | 'stuck' | 'in';
export const phaseOf = (i: Pick<Invite, 'step'>): Phase => (i.step === 'ask' || i.step === 'in' ? i.step : i.step === 'nobody' || i.step === 'away' || i.step === 'failed' ? 'stuck' : 'busy');

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);

export function wordsFor(i: Invite): { title: string; claim: string | null; body: string } {
  const group = i.kind === 'group';
  // A name in a link is a claim anyone can write: it stands in the title only when a phone from a group here signed it.
  const sender = i.known ? i.from : null;
  const ask = {
    title: group ? S.joinTitle(sender, i.group) : S.linkTitle(sender, i.name),
    claim: i.from && !i.known ? S.linkSays(i.from) : null,
    body: group ? S.joinBody(i.name, i.role === 'look') : S.linkBody,
  };
  const at = (title: string, body: string) => ({ title, claim: null, body });
  switch (i.step) {
    case 'ask':
      return ask;
    case 'in':
      return at(S.joined(i.group), S.joinedOpen(i.name));
    case 'finding':
      return at(S.joining(i.group), S.joinConnecting);
    case 'waiting':
      return at(S.joining(i.group), S.joinWaiting);
    case 'getting':
      return at(S.joining(i.group), S.joinGettingApp);
    case 'fetching':
      return at(S.linkGetting(i.name), i.size > 0 ? S.linkProgress(i.percent, size(i.size)) : S.linkConnecting(sender));
    case 'nobody':
      return at(S.joinNobody, S.joinNobodyBody);
    case 'away':
      return at(S.linkAway(sender), S.linkAwayBody);
    default:
      return at(S.joinFailed, S.joinFailedBody);
  }
}

/** The name to offer: what was typed here before, else what this phone is called after. */
export const nameToOffer = (typed: string, guess: string): string | null => typed.trim().slice(0, 40) || guess.trim() || null;
/** A colour from a link, or none. */
export const linkColour = (c: string | null): string | null => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
