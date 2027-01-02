// One conversation: what was said in it, and what you can do with it. The page draws it (Talk.tsx), the field
// speaks to it. Which part of an app's chat it covers is bar/conversations.ts.
import * as engine from '../../engine/client';
import { sendPicture, type Picture } from '../../bar/picture';
import { runningConversation, updateWindow, windowFor, windowRange, type ChatWindow } from '../../bar/conversations';

/** Days of chat an app from before conversations had an id shows (hatchd's list goes back as far). */
const CHAT_DAYS = 7;
const DAY = 24 * 3600_000;
const NEWS = new Set(['started', 'done', 'error', 'restored', 'newConversation', 'appCreated', 'appRemoved', 'summary']);

export type TalkOf = {
  /** The app it is about; "home" for home. */
  appId: string;
  name: string;
  /** The window whose field speaks to it: an app, or null on home. */
  from: string | null;
  /** An earlier one, from the list. */
  earlier?: engine.ConversationItem;
  /** The one a request of about this time is in. */
  since?: number;
};

export class Talk {
  items: engine.ChatItem[] | null = null;
  /** The commit just gone back to: what came after it is pale. */
  backTo: string | null = null;
  private window: ChatWindow | null;
  private asked = 0;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(readonly of: TalkOf) {
    this.window = of.earlier ? windowFor(of.earlier) : of.since != null ? { id: null, start: of.since, end: of.since, open: true } : null;
  }

  subscribe = (l: () => void) => (this.listeners.add(l), () => void this.listeners.delete(l));
  now = () => this.version;
  private changed() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  /** Follows it while it is on screen. */
  follow = () => {
    void this.load();
    return engine.onMessage((m) => {
      if (NEWS.has(m.type) && (m.appId === this.of.appId || (Array.isArray(m.apps) && m.apps.includes(this.of.appId)))) setTimeout(this.load, 100);
    });
  };

  load = async () => {
    const turn = ++this.asked;
    const { appId } = this.of;
    let items: engine.ChatItem[] | null;
    if (this.window) {
      // Followed by its id as it grows, then only its own part is asked for.
      const all = await engine.conversations();
      if (turn !== this.asked) return;
      if (all) {
        const w: ChatWindow = this.window;
        const running = !w.id && w.open ? runningConversation(all, appId) : null;
        this.window = running ? { ...windowFor(running), start: Math.min(w.start, running.start), open: true } : updateWindow(w, all, appId);
      }
      items = await engine.chat(appId, windowRange(this.window, Date.now()), this.window.sid ?? null);
    } else items = await engine.chat(appId, { start: Date.now() - CHAT_DAYS * DAY, end: Date.now() + DAY }, 'current');
    // Answers that come after a newer question are dropped.
    if (!items || turn !== this.asked) return;
    this.items = items;
    this.changed();
  };

  say = (words: string, picture?: Picture | null) => {
    if (this.window) this.window = { ...this.window, open: true };
    engine.askChat(this.of.appId, words, this.of.from, this.window?.sid ?? null, picture ? sendPicture(this.of.appId, picture) : undefined);
  };

  /** A new one, at once. This one stays in the list. */
  startNew = () => {
    if (this.window) this.window = { id: null, start: Date.now(), end: Date.now(), open: true };
    this.asked++;
    this.items = [];
    this.changed();
    void engine.newConversation(this.of.appId).then(this.load);
  };

  goBack = (commit: string, line: string) => {
    this.backTo = commit;
    engine.restoreTo(this.of.appId, commit, { from: this.of.from, kind: 'goBack', doneText: line });
    this.changed();
  };
}
