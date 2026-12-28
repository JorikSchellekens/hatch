// An app's worker facade (SPEC 6.10): what it listens to goes with the code that made it.
import { expect, mock, test } from 'bun:test';

mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
const { appWorker, setWorkerNative } = await import('../src/worker');

test('the listeners go when the screen or the run ends, and come back with a new start', async () => {
  const listening = new Set<string>();
  setWorkerNative({
    workerStart: async () => true,
    workerSend() {},
    workerSendBytes() {},
    workerStop() {},
    addListener: (event) => {
      listening.add(event);
      return { remove: () => void listening.delete(event) };
    },
  });
  const ends: (() => void)[] = [];
  const worker = appWorker('radio', (fn) => ends.push(fn));
  await worker.start();
  worker.on('message', () => {});
  expect(listening.size).toBe(3);
  ends.splice(0).forEach((fn) => fn());
  expect(listening.size).toBe(0);
  await worker.start();
  expect(listening.size).toBe(3);
  setWorkerNative(null);
});
