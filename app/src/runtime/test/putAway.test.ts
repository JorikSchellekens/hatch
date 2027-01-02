// Which hidden apps may give their screen back when memory is short (runtime/putAway.ts).
import { beforeEach, expect, mock, test } from 'bun:test';
import { noteBusy } from '../../../../packages/kit/src/busy';
import { holdOverlay } from '../../../../packages/kit/src/overlays';
import { drawsOnly, HIDDEN_MS, mayPutAway, memoryShort, noteHidden, type Hidden } from '../putAway';

// The real one loads React Native.
mock.module('../errors', () => ({ crashApp: () => true }));
const { makeGuards } = await import('../guard');

const PLAIN = 'var r = require("react"); require("@hatch/kit"); require("hatch").data().put("a", "b", {});';
let n = 0;
let offs: (() => void)[] = [];
let gone: string[] = [];
const now = Date.now();
function app(o: Partial<Hidden> = {}): Hidden {
  const appId = `app${++n}`;
  const h: Hidden = { appId, since: now - HIDDEN_MS - n, calm: () => PLAIN, changing: () => false, putAway: () => (gone.push(appId), true), ...o };
  offs.push(noteHidden(h));
  return h;
}
beforeEach(() => {
  offs.forEach((f) => f());
  offs = [];
  gone = [];
});

test('the longest hidden first, the last one left only when Hatch itself would end', () => {
  const [last, mid, old] = [app({ since: now - HIDDEN_MS }), app({ since: now - 2 * HIDDEN_MS }), app({ since: now - 3 * HIDDEN_MS })];
  expect(memoryShort(false, now)).toEqual([old.appId, mid.appId]);
  expect(memoryShort(false, now)).toEqual([]);
  expect(memoryShort(true, now)).toEqual([last.appId]);
  expect(gone).toEqual([old.appId, mid.appId, last.appId]);
});

test('never one with something open, or that cannot be told', () => {
  const { timers } = makeGuards('timed', () => {});
  const no: [string, Hidden][] = [
    ['just left', app({ since: now - 1000 })],
    ['a change to it runs or asks', app({ changing: () => true })],
    ['a new version is on trial or waits', app({ calm: () => null })],
    ['its states cannot be found again', app({ putAway: () => false })],
  ];
  const typing = app();
  noteBusy(typing.appId, 'type', false, now - 10 * HIDDEN_MS); // long ago: saved or not, only the app knows
  const dialog = app();
  offs.push(holdOverlay(dialog.appId));
  const timed = app({ appId: 'timed' });
  const id = timers.setInterval(() => {}, 1000);
  no.push(['typed in', typing], ['a dialog', dialog], ['a timer', timed]);
  for (const code of [
    'require("expo-audio")', 'require("expo-video")', 'require("expo-speech")', 'require("expo-camera")', 'require("expo-file-system")', 'require("react-native-webview")', 'require("something-else")',
    'fetch("x")', 'new XMLHttpRequest()', 'new WebSocket("x")', 'hatch.ble.scan()', 'const { nearby } = hatch', 'hatch.net.tcpConnect()', 'hatch.app.onMessage(f)',
    'hatch.device.keepAwake(true)', '// hatch-bundle 3\n// hatch-worker ab12\n',
  ]) no.push([code, app({ calm: () => `${PLAIN}\n${code}` })]);
  app({ since: now }); // the last one left
  expect(memoryShort(false, now)).toEqual([]);
  for (const [what, h] of no) if (what !== 'its states cannot be found again') expect([what, mayPutAway(h, now)]).toEqual([what, false]);
  timers.clearInterval(id);
  expect(mayPutAway(timed, now)).toBe(true);
});

test('timers count until they ran or were cleared', async () => {
  const { timers } = makeGuards('counted', () => {});
  const h = app({ appId: 'counted' });
  const a = timers.setTimeout(() => {}, 1);
  const b = timers.setTimeout(() => {}, 100000);
  expect(mayPutAway(h, now)).toBe(false);
  await new Promise((r) => setTimeout(r, 20));
  expect(mayPutAway(h, now)).toBe(false);
  timers.clearTimeout(b);
  timers.clearTimeout(a);
  timers.clearTimeout(undefined);
  expect(mayPutAway(h, now)).toBe(true);
});

test('an app that only draws', () => {
  expect(drawsOnly(PLAIN)).toBe(true);
  expect(drawsOnly("require('react-native-reanimated')")).toBe(true);
});
