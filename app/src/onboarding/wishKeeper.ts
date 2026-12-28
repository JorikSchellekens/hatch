// Sends the wish said in the first run, once, when Claude can take it (SPEC 5). Pure, tested
// in app/src/runtime/test/firstRun.test.ts. Only home's React instance runs it (HomeCards.tsx).
//
// Exactly once, whatever happens in between: the wish keeps the id it was given when it was
// said and goes out with it, so the engine's answers name it. It stays kept until the engine
// names it; after a lost connection or a restart of the phone, the engine's hello says whether
// it had it (running, or ended).
import type { Goal } from './flow';

type Wish = Extract<Goal, { kind: 'wish' }>;
type Hello = { type: 'hello'; loggedIn?: boolean; turns?: { requestId: string }[]; ended?: { requestId: string }[] };

export type KeeperPorts = {
  goal(): Goal | null;
  /** The engine has it: forget it here. */
  clear(): void;
  ask(wish: Wish): void;
};

export class WishKeeper {
  /** Sent on this connection. */
  private sent: string | null = null;
  constructor(private p: KeeperPorts) {}

  /** The connection or the sign-in changed. */
  ready(s: { connected: boolean; loggedIn: boolean | null }): void {
    if (!s.connected) {
      this.sent = null;
      return;
    }
    const g = this.p.goal();
    if (s.loggedIn !== true || g?.kind !== 'wish' || this.sent === g.id) return;
    this.sent = g.id;
    this.p.ask(g);
  }

  /** Every message from the engine, before the state changes. */
  heard(m: { type: string; requestId?: string }): void {
    const g = this.p.goal();
    if (g?.kind !== 'wish') return;
    const hello = m.type === 'hello' ? (m as Hello) : null;
    if (m.requestId === g.id || [...(hello?.turns ?? []), ...(hello?.ended ?? [])].some((t) => t.requestId === g.id)) this.p.clear();
  }
}
