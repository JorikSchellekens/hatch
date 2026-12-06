// Swipe speed for the launcher touch cells (launcher.tsx): the speed over the
// last few touch samples, so a flick at the end of a slow drag reads as a
// flick. Kept free of react-native so it runs under `bun test`.

/** The parts of a responder event the tracker reads. */
export type TouchSample = { nativeEvent: { pageY: number; timestamp?: number } };

/** Swipe speed is measured over the last 80 ms of touch, not the whole gesture. */
const VELOCITY_WINDOW = 80;

/** Recent vertical touch samples, for the speed of a swipe at release. */
export function velocityTracker() {
  let samples: { t: number; y: number }[] = [];
  let native = true;
  const stamp = (e: TouchSample) => (native && Number.isFinite(e.nativeEvent.timestamp) ? (e.nativeEvent.timestamp as number) : Date.now());
  return {
    reset(e: TouchSample) {
      native = Number.isFinite(e.nativeEvent.timestamp);
      samples = [{ t: stamp(e), y: e.nativeEvent.pageY }];
    },
    add(e: TouchSample) {
      const t = stamp(e);
      samples.push({ t, y: e.nativeEvent.pageY });
      while (samples.length > 2 && t - samples[0].t > VELOCITY_WINDOW) samples.shift();
    },
    /** dp/s, positive = down. */
    velocity(): number {
      if (samples.length < 2) return 0;
      const a = samples[0];
      const b = samples[samples.length - 1];
      return b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
    },
  };
}
