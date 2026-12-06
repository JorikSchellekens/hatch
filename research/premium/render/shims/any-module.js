// Stand-in for device modules (expo-sensors, expo-calendar, ...): every export is a quiet no-op.
const fn = () => Promise.resolve(null);
const handler = { get: (_t, k) => (k === 'then' ? undefined : new Proxy(fn, handler)), apply: () => Promise.resolve(null), construct: () => new Proxy({}, handler) };
const q = () => new Proxy(fn, handler);
const names = ['Accelerometer', 'Gyroscope', 'Magnetometer', 'Pedometer', 'DeviceMotion', 'Barometer', 'LightSensor', 'CameraView', 'useCameraPermissions', 'Camera', 'useAudioPlayer', 'useAudioRecorder', 'AudioModule', 'createAudioPlayer', 'setAudioModeAsync', 'RecordingPresets', 'useVideoPlayer', 'VideoView', 'speak', 'stop', 'setStringAsync', 'getStringAsync', 'shareAsync', 'activateKeepAwakeAsync', 'deactivateKeepAwake', 'useKeepAwake', 'scheduleNotificationAsync', 'requestPermissionsAsync', 'getCurrentPositionAsync', 'watchPositionAsync', 'requestForegroundPermissionsAsync', 'randomUUID', 'digestStringAsync', 'getLocales', 'getCalendars', 'openBrowserAsync', 'getBatteryLevelAsync', 'impactAsync', 'notificationAsync', 'selectionAsync', 'File', 'Paths', 'Directory', 'documentDirectory', 'readAsStringAsync', 'writeAsStringAsync', 'BleManager', 'WebView', 'Paths'];
const out = { __esModule: true, default: q() };
for (const n of names) out[n] = q();
module.exports = out;
