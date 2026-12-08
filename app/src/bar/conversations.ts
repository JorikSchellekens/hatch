// Pure helpers for conversations in the sheet: the short relative time on a
// home sheet row, which window of an app's chat a conversation view shows,
// and whether a chat turn opens the sheet at once (owner 2026-12-07: "The
// agent should decide at the start of the conversation whether to open an
// interactive chat or to just dispatch").
import { S } from '../strings';
import type { ChatItem, ConversationItem, Turn } from '../engine/client';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "2 h ago", "yesterday", "3 days ago". */
export function ago(ms: number, now: number): string {
  const d = Math.max(0, now - ms);
  if (d < MIN) return S.agoNow;
  if (d < HOUR) return S.agoMin(Math.floor(d / MIN));
  if (d < DAY) return S.agoHours(Math.floor(d / HOUR));
  if (d < 2 * DAY) return S.agoYesterday;
  return S.agoDays(Math.floor(d / DAY));
}

/** A row's second line: "Wean Off · 2 h ago". */
export function conversationSub(c: Pick<ConversationItem, 'name' | 'last'>, now: number): string {
  return `${c.name} · ${ago(c.last, now)}`;
}

/**
 * The part of an app's chat a conversation view shows. `open`: still growing
 * (running, or the person replied from here), so it reaches up to now.
 */
/** sid: the conversation's Claude session (a reply continues it); null for one from before sessions. */
export type ChatWindow = { id: string | null; start: number; end: number; open: boolean; sid?: string | null };

/** Slack on an open window's end, so a turn hatchd stamps a moment late still falls inside. */
export const OPEN_END_SLACK = 60_000;

export function windowFor(c: ConversationItem): ChatWindow {
  return { id: c.id, start: c.start, end: c.last, open: c.running, sid: c.sid ?? null };
}

/** The start..end to ask hatchd for. */
export function windowRange(w: ChatWindow, now: number): { start: number; end: number } {
  return { start: w.start, end: w.open ? Math.max(w.end, now + OPEN_END_SLACK) : w.end };
}

/**
 * The conversation a live chat turn of `appId` belongs to: the running one
 * (newest first), else null (hatchd has not listed it yet).
 */
export function runningConversation(list: ConversationItem[], appId: string): ConversationItem | null {
  return list.find((c) => c.appId === appId && c.running) ?? null;
}

/**
 * After a refresh: the same conversation by id, with its newer `last`; a
 * window without an id adopts the conversation that has a turn inside it.
 */
export function updateWindow(w: ChatWindow, list: ConversationItem[], appId: string): ChatWindow {
  const byId = w.id ? list.find((c) => c.id === w.id) : undefined;
  if (byId) return { id: byId.id, start: Math.min(w.start, byId.start), end: Math.max(w.end, byId.last), open: w.open || byId.running, sid: byId.sid ?? w.sid ?? null };
  if (!w.id) {
    // A conversation of this app with a turn inside the window (newest first). A fresh
    // window (New conversation) never takes an older one whose last turn came before it.
    const found = list.find((c) => c.appId === appId && c.last >= w.start);
    if (found) return { id: found.id, start: Math.min(w.start, found.start), end: Math.max(w.end, found.last), open: w.open || found.running, sid: found.sid ?? null };
  }
  return w;
}

/** How long after a turn ends as a chat its sheet may still open (the bar was just showing it). */
export const CHAT_OPEN_MS = 10_000;

/**
 * Does this turn open the conversation sheet? Only a chat turn the person asked
 * from this bar (home: `barAppId` null), while this window is in front, once per
 * turn: while it runs (a reply typed in the sheet), or just after it ended with
 * only an answer (the agent decided it was a chat). Dispatch turns stay in the bar.
 */
export function opensChat(turn: Pick<Turn, 'style' | 'from' | 'remote' | 'phase' | 'appId' | 'requestId' | 't' | 'openedApp'>, barAppId: string | null, onScreen: boolean, opened: ReadonlySet<string>, now: number = Date.now()): boolean {
  // The agent opened an app instead: that app is the answer.
  if (turn.style !== 'chat' || turn.remote || !turn.appId || turn.openedApp) return false;
  if (turn.phase !== 'working' && !(turn.phase === 'done' && now - turn.t < CHAT_OPEN_MS)) return false;
  if (turn.from !== barAppId) return false;
  return onScreen && !opened.has(turn.requestId);
}

/**
 * What the sheet says under a turn that did not finish (UX pass 2026-12-08): one calm line
 * with why, instead of "That didn't work." for everything. null: it finished.
 */
export function failLine(it: Pick<Extract<ChatItem, { kind: 'turn' }>, 'status' | 'why' | 'interrupted'>): string | null {
  if (it.status === 'stopped') return it.interrupted ? S.sheetInterrupted : S.stopped;
  if (it.status !== 'error') return null;
  switch (it.why) {
    case 'checks':
      return S.sheetFailedChecks;
    case 'limit':
      return S.sheetFailedLimit;
    case 'login':
      return S.sheetFailedLogin;
    default:
      return S.sheetFailedReach;
  }
}
