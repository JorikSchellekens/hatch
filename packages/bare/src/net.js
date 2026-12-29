// When this phone talks to other phones. While Hatch is in front: always. Otherwise
// only for work that needs someone else (route.js says which), and then it goes
// quiet by itself, whoever asked and however it ended.

/** After a write in a group: long enough for a friend who is online to fetch it. */
export const LEASE_MS = 30_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Net {
  /** `on` and `off` do it; they run one at a time. `front`: Hatch is in front now. */
  constructor({ on, off, front = true, lease = LEASE_MS }) {
    this.go = { on, off };
    this.front = front;
    this.lease = lease;
    this.awake = front;
    this.holds = 0;
    this.until = 0;
    this.timer = null;
    this.turn = Promise.resolve();
    this.closed = false;
  }

  /** Hatch came to the front, or has been away for a while. */
  setFront(front) {
    this.front = front;
    return this._apply();
  }

  /** Runs `fn` with the network on. `lease`: how long it stays on after. */
  async hold(fn, lease = this.lease) {
    this.holds++;
    try {
      await this._apply();
      return await fn();
    } finally {
      this.holds--;
      this.until = Math.max(this.until, Date.now() + lease);
      this._apply();
    }
  }

  /** Something was written that others should get. `there` resolves early when they need not be waited for. */
  touch(there = () => sleep(this.lease)) {
    if (this.front) return undefined;
    let timer;
    const enough = new Promise((resolve) => (timer = setTimeout(resolve, this.lease)));
    return this.hold(() => Promise.race([there(), enough]).finally(() => clearTimeout(timer)), 0);
  }

  /** The phone is on another network: every connection starts again, on this one. */
  again() {
    this.turn = this.turn.then(async () => {
      if (this.closed || !this.awake) return;
      await this.go.off();
      await this.go.on();
    }).catch(() => {});
    return this.turn;
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    return this.turn;
  }

  _apply() {
    clearTimeout(this.timer);
    const left = this.until - Date.now();
    if (!this.front && !this.holds && left > 0 && !this.closed) this.timer = setTimeout(() => this._apply(), left);
    this.turn = this.turn.then(async () => {
      const want = this.front || this.holds > 0 || this.until > Date.now();
      if (this.closed || want === this.awake) return;
      this.awake = want;
      await (want ? this.go.on() : this.go.off());
    }).catch(() => {});
    return this.turn;
  }
}
