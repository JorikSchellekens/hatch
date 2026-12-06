# Groups over Holepunch: phase 1 spike (2026-12-06)

Question: can Hyperswarm + Corestore + Autobase run on the phone, and where?

## Results (Mac, measured)

| Runtime | Result |
|---|---|
| Bun 1.3.10 (Mac) | crashes at store open: `unsupported uv function: uv_get_osfhandle` (fs-native-extensions, used by hypercore-storage) |
| Bun, udx alone | `spike/udx-under-bun.mjs`: `panic: unsupported uv function: uv_udp_init` |
| Bun 1.4.5 (the phone's) | source at tag bun-v1.4.5: `uv_get_osfhandle` is implemented, `uv_udp_init/bind/send/recv_start`, `uv_getaddrinfo`, `uv_thread_create` are `__bun_throw_not_implemented` stubs (src/jsc/bindings/uv-posix-stubs.c). udx-native, HyperDHT's UDP transport, needs all of them. Not run: downloading a second Bun was refused by the Mac's permission check. |
| Bun, storage on Android | rocksdb-native 3.21.0 ships no android `.node` build (`"!prebuilds/android-*/**/*.node"` in its package.json), only `.bare` |
| Node 24 (Mac) | works: `{"connectMs":2780,"addWriterMs":65,"recordBtoAMs":62,"blobMBps":17.2}` (one process, two peers) |
| Bare 1.40.0 (Mac) | works: `{"connectMs":2332,"addWriterMs":24,"recordBtoAMs":17,"blobMBps":26.1}` (one process, two peers) |
| Bare, two processes (Mac, same LAN) | invite pairing 333 ms, writable 55 ms after join, record round trip 28 to 34 ms, 4 MB blob 16.2 MB/s, NAT `firewalled: true, randomized: false` |

Every Holepunch native addon ships android-arm64 builds for Bare (`.bare`): udx-native,
sodium-native, rocksdb-native, fs-native-extensions, quickbit, simdle.
`bare-runtime-android-arm64` 1.40.0 is a 46 MB PIE linked against `/system/bin/linker64`.

Conclusion: not in hatchd. The groups engine runs in Bare (see PROGRESS.md "Groups").

## Phone test (the manager runs it)

```
cd research/p2p-groups/phone-kit
./make-kit.sh            # once: Bare for android-arm64 + the peer + android addons (62 MB)
MB=8 DUR=180 ./run-phone-test.sh
```

The Mac is the host peer, the phone joins from `adb shell` (Bare in /data/local/tmp, so it
does not touch Hatch). Put the phone on mobile data with Wi-Fi off first; during the run turn
Wi-Fi on and off once or twice. The script prints pairing time, connect time, blob MB/s, the
round-trip times, each reconnect gap and the NAT type of each side. Logs in `phone-kit/out/`.

Not covered by this test, needs the APK: Bare inside Hatch's app process (bare-kit), and the
addons loaded from the APK's native library folder.
