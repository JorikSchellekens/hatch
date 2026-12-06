// Node's dgram accepts ports as strings ("6969" from a tracker URL); bare-dgram
// does not. Same module, with digit strings turned into numbers.
const dgram = require('bare-dgram');
const num = (a) => (typeof a === 'string' && /^\d+$/.test(a) ? Number(a) : a);
const P = dgram.Socket.prototype;
for (const k of ['send', 'bind', 'connect']) {
  const orig = P[k];
  P[k] = function (...args) {
    const from = k === 'send' ? 1 : 0;
    for (let i = from; i < Math.min(args.length, from + 4); i++) args[i] = num(args[i]);
    return orig.apply(this, args);
  };
}
module.exports = dgram;
