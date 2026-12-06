// Loads the worker bundle like Hatch's Bare process would: Node globals from
// bare-node-runtime, plus a DOMException (node-domexception otherwise probes for
// one with a MessageChannel trick that throws later in Bare).
await import('bare-node-runtime/global');
if (!globalThis.DOMException) {
  globalThis.DOMException = class DOMException extends Error {
    constructor(message, name = 'Error') { super(message); this.name = name; }
  };
}
await import('./out/spike.bundle.cjs');
