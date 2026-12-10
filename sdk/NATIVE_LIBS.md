# Native libraries in the Hatch shell

These are compiled into Hatch.apk (SPEC section 2). Mini-apps import them by
name; the bundler leaves them out of the app bundle and the host supplies them
at load time. Anything with native code that is not on this list will not
work in a mini-app. Pure-JS npm packages are fine (they are bundled in).

Adding a library here is a shell update: add it to app/package.json (exact
version, via `bunx expo install`), to hatchd/bundler/externals.json, and to
app/src/runtime/hostModules.ts. `bun run check` fails if those disagree.

Versions are exact pins from app/package.json (Expo SDK 58.1.1, React Native 0.88.1, React 19.3.0, Hermes, New Architecture).

## UI

| Import | Version |
|---|---|
| `react` | 19.3.0 |
| `react-native` | 0.88.1 |
| `react-native-paper` | 5.15.5 |
| `react-native-reanimated` | 4.7.1 |
| `react-native-worklets` | 0.13.0 |
| `react-native-gesture-handler` | 3.3.0 |
| `@shopify/react-native-skia` | 2.14.0 |
| `react-native-svg` | 15.16.0 |
| `react-native-safe-area-context` | 5.11.1 |
| `react-native-screens` | 4.30.1 |
| `@react-navigation/native` | 7.5.2 |
| `@react-navigation/native-stack` | 7.21.1 |
| `@react-navigation/bottom-tabs` | 7.22.0 |
| `@expo/vector-icons` | 15.1.1 |
| `@shopify/flash-list` | 2.3.3 |
| `@react-native-community/slider` | 5.2.1 |
| `@react-native-community/datetimepicker` | 9.2.1 |
| `react-native-pager-view` | 9.0.7 |
| `react-native-webview` | 14.0.1 |
| `expo-image` | 58.0.19 |
| `expo-linear-gradient` | 58.0.4 |
| `expo-blur` | 58.0.6 |
| `expo-font` | 58.0.12 |

## Device

| Import | Version |
|---|---|
| `expo-haptics` | 58.0.8 |
| `expo-sensors` | 58.0.5 |
| `expo-location` | 58.0.24 |
| `expo-camera` | 58.0.14 |
| `expo-audio` | 58.0.12 |
| `expo-video` | 58.0.14 |
| `expo-notifications` | 58.1.11 |
| `expo-clipboard` | 58.0.4 |
| `expo-speech` | 58.0.4 |
| `expo-sharing` | 58.0.24 |
| `expo-file-system` | 58.0.16 |
| `expo-contacts` | 58.0.12 |
| `expo-calendar` | 58.0.8 |
| `expo-keep-awake` | 58.0.4 |
| `expo-web-browser` | 58.1.0 |
| `expo-device` | 58.0.5 |
| `expo-application` | 58.1.2 |
| `expo-constants` | 58.0.16 |
| `expo-crypto` | 58.0.9 |
| `expo-battery` | 58.0.4 |
| `expo-brightness` | 58.0.3 |
| `expo-network` | 58.0.6 |
| `expo-intent-launcher` | 58.0.3 |
| `expo-image-picker` | 58.0.10 |
| `expo-document-picker` | 58.0.5 |
| `expo-media-library` | 58.0.14 |
| `expo-screen-orientation` | 58.0.4 |
| `expo-sms` | 58.0.3 |
| `expo-mail-composer` | 58.0.4 |
| `expo-print` | 58.0.9 |
| `expo-localization` | 58.0.5 |
| `expo-sqlite` | 58.0.18 |
| `expo-secure-store` | 58.0.3 |
| `expo-local-authentication` | 58.0.3 |

`expo-clipboard`: copying is open. Reading what the person copied
(`getStringAsync`, `getUrlAsync`, `getImageAsync`) asks once per app, for the
owner's own apps too ("X wants to read what you copied. Allow?"); "No" rejects
with code `ERR_HATCH_NOT_ALLOWED`. `has*Async` and the change listener do not
ask. Read only when the person taps something (a Paste button), never on open
or resume.

## Bluetooth

| Import | Version |
|---|---|
| `react-native-ble-plx` | 3.5.1 |

Mini-apps should use `hatch.ble`, which wraps it. ble-plx has one `BleManager`
per JS runtime, shared by every app in the shared instance; an app that calls
`destroy()` on it breaks Bluetooth for the others. Advertising and the GATT
server are Hatch's own native code (modules/hatch-core).

## 3D / WebGL

| Import | Version |
|---|---|
| `expo-gl` | 58.0.4 |

Also host-supplied: `react/jsx-runtime` (JSX), `@hatch/kit` (the Hatch component kit) and `hatch` (the Hatch API).

## Also in the shell, not importable by mini-apps

- `expo-background-task`, `expo-task-manager`: for background mode (SPEC section 8), used through `hatch`.
- `expo-system-ui`, `expo-navigation-bar`, `expo-status-bar`: host chrome.
- `expo-build-properties`: build configuration.
