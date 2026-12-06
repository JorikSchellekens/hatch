// net for workers: bare-net, with Node's default for listen(). Without a host
// bare-net binds localhost (only this phone could connect); Node binds every
// interface, and libraries (WebTorrent's peer server) count on that.
const net = require('bare-net');
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    if (args[0].host == null && args[0].path == null) args[0] = { ...args[0], host: '0.0.0.0' };
  } else if ((typeof args[0] === 'number' || args[0] === undefined || (typeof args[0] === 'string' && /^\d+$/.test(args[0]))) && typeof args[1] !== 'string') {
    args.splice(1, 0, '0.0.0.0');
    if (args[0] === undefined) args[0] = 0;
  }
  return listen.apply(this, args);
};
module.exports = net;
