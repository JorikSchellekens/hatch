// How phones reach the mailbox: a HyperDHT node that can be found under the server's key and does
// nothing for anybody else. It announces itself and answers handshakes meant for it. It stores no
// records, routes nobody, relays nothing, and sends to an address only what that address asked for:
//   - a request that names another address to answer or to connect to is dropped, unless it comes from
//     one of the nodes this server chose to announce itself at;
//   - after its one reply it waits for the phone to speak from the address it says it has;
//   - private, loopback, link-local and carrier (100.64.0.0/10) addresses are never sent to.
import DHT from 'hyperdht';
import messages from 'hyperdht/lib/messages.js';
import NoiseWrap from 'hyperdht/lib/noise-wrap.js';
import { COMMANDS, FIREWALL } from 'hyperdht/lib/constants.js';
import c from 'compact-encoding';
import b4a from 'b4a';
import isBogon from 'bogon';

const PING = 0;
const FROM_CLIENT = 0;
const FROM_RELAY = 2;
/** A handshake is forgotten after this long. */
const WAIT = 10_000;

export class Door extends DHT {
  /** `local`: private addresses are fine (tests). `shaking`: handshakes remembered at once, and from one address in WAIT. */
  constructor({ local = false, shaking = [2000, 20], ...opts } = {}) {
    super({ ...opts, ephemeral: true, firewalled: false });
    this.local = local;
    this.shaking = shaking;
    this.inside = null; // the one server
    this.recent = new Map(); // address -> handshakes since `since`
    this.since = 0;
    this.refused = 0;
    const { _filterNode } = this;
    this._filterNode = (node) => this._may(node.host) && _filterNode(node);
  }

  _may(host) {
    return this.local || !isBogon(host);
  }

  /** `firewall(device, address)` says who may not come in. */
  open(keyPair, firewall, onconnection) {
    this.inside = this.createServer(
      {
        holepunch: false, // it has an open port or it does not work at all
        shareLocalAddress: false,
        handshakeClearWait: WAIT,
        firewall: (device, _, address) => firewall(device, address.host),
        createHandshake: (keys, remote) => {
          const wrap = new NoiseWrap(keys, remote);
          const recv = wrap.recv.bind(wrap);
          // What a phone says of itself does not make this server send first, or call someone else.
          wrap.recv = (buf) => ({ ...recv(buf), firewall: FIREWALL.UNKNOWN, relayThrough: null });
          return wrap;
        },
      },
      onconnection
    );
    return this.inside.listen(keyPair);
  }

  _onrequest(req) {
    if (!this._may(req.from.host)) return;
    if (req.internal) {
      if (req.command === PING) req.sendReply(0, null, false, false);
      return;
    }
    if (req.command === COMMANDS.PEER_HANDSHAKE) void this._shake(req).catch(() => {});
  }

  async _shake(req) {
    const s = this.inside;
    if (!s?.target || !req.target || !b4a.equals(req.target, s.target) || !req.value) return;
    const { mode, noise, peerAddress } = c.decode(messages.handshake, req.value);
    const relayed = mode === FROM_RELAY && peerAddress && this._may(peerAddress.host) && s._announcer?.isRelay(req.from);
    if (!noise || (mode !== FROM_CLIENT && !relayed)) return;
    const from = relayed ? peerAddress : req.from;
    if (!s._connects.has(b4a.toString(noise, 'hex')) && !this._count(from.host)) return;
    const reply = await s._onpeerhandshake({ noise, peerAddress: from }, req);
    if (!reply?.noise) return;
    const answer = (mode_, address) => c.encode(messages.handshake, { mode: mode_, noise: reply.noise, peerAddress: address, relayAddress: null });
    const [FROM_SERVER, REPLY] = [1, 4];
    if (relayed) req.relay(answer(FROM_SERVER, peerAddress), req.from);
    else req.reply(answer(REPLY, null), { closerNodes: false, token: false });
  }

  /**
   * Whether an address may shake hands once more. Anybody can write any address on a packet, so many
   * addresses are no reason to refuse the next: the oldest handshake that is still waiting goes for it.
   */
  _count(host) {
    const [all, one] = this.shaking;
    if (Date.now() - this.since > WAIT) {
      this.recent.clear();
      this.since = Date.now();
    }
    const n = this.recent.get(host) ?? 0;
    if (n >= one) {
      this.refused++;
      return false;
    }
    this.recent.set(host, n + 1);
    const { _connects } = this.inside;
    if (_connects.size >= all) this._forget(_connects.keys().next().value);
    return true;
  }

  _forget(noise) {
    const s = this.inside;
    const waiting = s._connects.get(noise);
    s._connects.delete(noise);
    void waiting?.then((hs) => {
      if (!hs) return;
      hs.rawStream?.destroy(); // null once the phone spoke: then it is a connection
      const id = s._holepunches.indexOf(hs);
      if (id !== -1) s._clear(hs, id, noise);
    }, () => {});
  }
}
