// Which home page the wallpaper stands at (0..1). Android keeps what the last home app said, so Hatch says it
// itself: when home is shown, when the number of pages changes, and again until Android takes it (it takes nothing
// before home's window is there). The glass follows what Android took, never what was only asked.
import HatchLauncher from '../../../modules/hatch-launcher';

/** Tries while Android has no window for it yet: this often, this many times. The next look at home starts again. */
const AGAIN_MS = 120;
const TRIES = 25;

export function makeOffset(send: (x: number, step: number) => Promise<boolean>) {
  /** What home wants. One page, until home says otherwise. */
  let want = { x: 0, step: 0 };
  let at: number | null = null;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(x: number) => void>();
  async function say(left = TRIES): Promise<boolean> {
    const mine = ++turn;
    clearTimeout(timer);
    const { x, step } = want;
    const taken = await send(x, step).catch(() => false);
    if (taken && x !== at) {
      at = x;
      listeners.forEach((l) => l(x));
    }
    // Something newer was said meanwhile: that one looks after itself.
    if (!taken && mine === turn && left > 1) timer = setTimeout(() => void say(left - 1), AGAIN_MS);
    return taken;
  }
  return {
    /** Home moved to `x` of its pages. */
    move(x: number, step: number): Promise<boolean> {
      want = { x: Math.min(1, Math.max(0, x)), step };
      return say();
    },
    /** The same again: another home app may have moved it since. */
    again: () => say(),
    /** Null until Android has taken a position. */
    at: () => at,
    onMoved(l: (x: number) => void): () => void {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

export const offset = makeOffset(async (x, step) => (await HatchLauncher?.setWallpaperOffsets(x, step)) ?? false);

/** Home says where it stands now, and each time it is shown. */
export function keepOffset(): () => void {
  void offset.again();
  const subs = [HatchLauncher?.addListener('onHomeShown', () => void offset.again()), HatchLauncher?.addListener('onColorsChanged', () => void offset.again())];
  return () => subs.forEach((s) => s?.remove());
}
