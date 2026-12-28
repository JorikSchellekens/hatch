// The libraries whose hooks only make one object: it stays through a new version of the app (a sound goes
// on), and stops with the screen that made it. What an app makes without a hook stops when the app closes.
import { keptObject } from '../../../packages/kit/src/keep';
import { onRelease } from './resources';

type Player = { pause(): void; release(): void; remove?(): void };

const attempt = (fn: () => void) => {
  try {
    fn();
  } catch {} // let go of already
};

/** On Android, expo-audio's own remove() only forgets the player: the sound plays on. release() ends it. */
function endPlayer(p: Player) {
  attempt(() => p.pause());
  attempt(() => p.release());
}

export function keptLibrary(appId: string, name: string, real: any): unknown {
  const over = (o: object) => Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(real), ...Object.getOwnPropertyDescriptors(o) });
  /** Made without a hook: nothing lets go of it but the app, so it ends with the app. Held weakly. */
  const own = <A extends unknown[]>(make: (...a: A) => Player) => (...a: A) => {
    const p = make(...a);
    const held = new WeakRef(p);
    const forget = onRelease(appId, () => {
      const left = held.deref();
      if (left) endPlayer(left);
    });
    const { release, remove } = p;
    p.release = () => {
      forget();
      release.call(p);
    };
    if (remove)
      p.remove = () => {
        forget();
        attempt(() => p.pause());
        remove.call(p);
      };
    return p;
  };
  if (name === 'react-native-reanimated')
    return over({
      useSharedValue: (init: unknown, key?: unknown) =>
        keptObject(key, '', () => real.makeMutable(typeof init === 'function' ? (init as () => unknown)() : init), real.cancelAnimation) ?? real.useSharedValue(init),
    });
  if (name === 'expo-audio')
    return over({
      useAudioPlayer: (source: any = null, options: any = {}, key?: unknown) =>
        keptObject<any>(key, JSON.stringify([source, options]), () => real.createAudioPlayer(source, options), endPlayer) ?? real.useAudioPlayer(source, options),
      createAudioPlayer: own(real.createAudioPlayer),
      createAudioPlaylist: own(real.createAudioPlaylist),
    });
  if (name === 'expo-video')
    return over({
      useVideoPlayer: (source: any, setup?: (p: any) => void, options?: any, key?: unknown) =>
        keptObject<any>(
          key,
          JSON.stringify(source) ?? '',
          () => {
            const p = real.createVideoPlayer(source, options);
            setup?.(p);
            return p;
          },
          endPlayer,
          (p) => void p.replaceAsync(source)
        ) ?? real.useVideoPlayer(source, setup, options),
      createVideoPlayer: own(real.createVideoPlayer),
    });
  if (name === 'expo-speech') {
    // One voice for the whole phone: stop it only while it speaks for this app.
    let speaking = 0;
    let forget: (() => void) | null = null;
    return over({
      speak: (text: string, options: any = {}) => {
        let over = false;
        const ends = (fn?: (...a: any[]) => void) => (...a: any[]) => {
          if (!over) speaking -= 1;
          over = true;
          fn?.(...a);
        };
        speaking += 1;
        forget?.();
        forget = onRelease(appId, () => {
          if (speaking > 0) void real.stop();
        });
        real.speak(text, { ...options, onDone: ends(options.onDone), onStopped: ends(options.onStopped), onError: ends(options.onError) });
      },
    });
  }
  return real;
}
