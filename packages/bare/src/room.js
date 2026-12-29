// The part of one connection that belongs to one space at a mailbox. A log is replicated in a room, not
// on the connection: the same log in two spaces is two logs that know nothing of each other. So what
// somebody puts into a space of their own is never in the way of the same log in another.
//
// It stands in for the connection's Protomux where Hypercore wants one, and names every channel after
// the space as well as the log. packages/bare/src/room.js is the same file: both ends must do the same.
import b4a from 'b4a';
import crypto from 'hypercore-crypto';

export class Room {
  /** `space`: its id, 64 hex characters. */
  constructor(mux, space) {
    this.isProtomux = true;
    this.mux = mux;
    this.stream = mux.stream;
    this.space = b4a.from(space, 'hex');
    this.logs = new Set(); // replicators
    this.closed = false;
  }

  /** From now on the log of this replicator is given and taken here. */
  add(replicator) {
    for (const r of this.logs) if (r.destroyed) this.logs.delete(r);
    if (this.closed || this.stream.destroying || this.logs.has(replicator)) return;
    this.logs.add(replicator);
    replicator.attachTo(this);
  }

  close() {
    this.closed = true;
    for (const r of this.logs) {
      r.detachFrom(this);
      for (const peer of [...r.peers]) if (peer.protomux === this) peer.channel.close();
    }
    this.logs.clear();
  }

  _here(o) {
    return { ...o, id: crypto.hash([this.space, o.id]) };
  }

  // What Hypercore's replicator uses of a Protomux.
  get drained() {
    return this.mux.drained;
  }

  pair(o, fn) {
    this.mux.pair(this._here(o), fn);
  }

  unpair(o) {
    this.mux.unpair(this._here(o));
  }

  opened(o) {
    return this.mux.opened(this._here(o));
  }

  createChannel(o) {
    return this.closed ? null : this.mux.createChannel(this._here(o));
  }

  cork() {
    this.mux.cork();
  }

  uncork() {
    this.mux.uncork();
  }
}
