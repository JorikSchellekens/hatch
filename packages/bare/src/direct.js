// Two weak spots between phones that hyperdht leaves open. Each could make a join
// wait half a minute with both phones on the same wifi.

const ANSWER_MS = 500;
const ASK_AGAIN_MS = 60_000;
/** Longer than any phone needs for its first byte: they send as soon as they are connected. */
export const QUIET_MS = 4000;

/** `fn` after `ms`, and after whatever arrived by then was read, also when this phone was too busy to look. */
const after = (ms, fn) => setTimeout(() => setImmediate(fn), ms);

/**
 * Which of this phone's own addresses work: a byte sent to each comes back. hyperdht does the same, but
 * a phone that is busy for half a second (it starts, say) finds the time up before it reads the byte,
 * and hyperdht keeps that no for good: nobody on the same wifi is told where this phone is.
 */
export function checkAddresses(dht) {
  const known = new Map(); // host -> promise of whether it works
  const ask = (host) => new Promise((resolve) => {
    const sock = dht.udx.createSocket();
    const done = (ok) => {
      clearTimeout(timer);
      resolve(ok);
      sock.close().catch(() => {});
      if (!ok) setTimeout(() => known.delete(host), ASK_AGAIN_MS).unref?.();
    };
    const timer = after(ANSWER_MS, () => done(false));
    try {
      sock.bind(0, host);
      sock.on('message', () => done(true));
      sock.trySend(new Uint8Array(1), sock.address().port, host);
    } catch {
      done(false);
    }
  });
  dht.validateLocalAddresses = async (all) => {
    for (const { host } of all) if (!known.has(host)) known.set(host, ask(host));
    const works = await Promise.all(all.map(({ host }) => known.get(host)));
    return all.filter((_, i) => works[i]);
  };
}

/**
 * One phone can think it is connected while the other gave up on it. Until that times out (13 s and
 * more) neither gets through: a phone that is connected is not called, and its own call is refused.
 */
export function dropQuiet(conn) {
  const timer = after(QUIET_MS, () => conn.rawBytesRead || conn.destroy());
  conn.on('close', () => clearTimeout(timer));
}
