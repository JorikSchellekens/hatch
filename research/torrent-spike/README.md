# WebTorrent in Bare (2026-12-06, Mac)

Does the Node flavour of WebTorrent run in Hatch's Bare process? Yes, bundled the
way hatchd would bundle an app's worker (`build-worker.mjs`: esbuild, CommonJS,
Node builtins mapped to Bare modules from bare-node-runtime's map, bare-* external)
plus four small fixes, each a file here:

- `stub-webrtc.mjs`: no WebRTC, so no browser peers (webtorrent 3 imports node-datachannel).
- `stub-utp.cjs`: utp-native is a Node addon with no Android build; TCP only.
- `shim-dgram.cjs`: bare-dgram rejects ports given as strings (tracker URLs).
- `shim-crypto.cjs`: bare-crypto has no createDiffieHellman (BitTorrent MSE); BigInt version.
- `events` from npm instead of bare-events (old libraries call `EventEmitter.call(this)`).
- `run-bare.mjs` sets a DOMException before loading (node-domexception's probe throws later in Bare).

Measured, Bare 1.40.0, darwin-arm64, home network, Sintel (129 MB, CC-BY):

| | metadata | first byte of a 1 MB range over local HTTP | download |
|---|---|---|---|
| with webseed | 430 ms | 153 ms (206) | 129 MB in under 10 s |
| peers only (NO_WEBSEED=1) | 382 ms | 155 ms (206), 541 ms for 1 MB | 129 MB in under 10 s, 16.8 MB/s peak, 7 TCP wires |

```
bun install && node build-worker.mjs spike.mjs out/spike.bundle.cjs
NO_WEBSEED=1 ./node_modules/.bin/bare run-bare.mjs 40
```
On the phone: needs measuring (the same bundle runs from the phone kit's Bare).
