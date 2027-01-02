// Reads the wallpaper once, small, so that words on home can be measured against it (ink.ts), with glass and without.
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import HatchLauncher from '../../../../modules/hatch-launcher';
import { setInkOf } from '../../../../packages/kit/src/launcher';
import { wallpaperFrame, wallpaperTravel } from '../../glass/place';
import { sheetMotion } from '../state';
import { inkOn, type Picture } from './ink';

/** One pixel in four dp: finer than a letter, and a few milliseconds to go through. */
const DP_A_PIXEL = 4;

export default function WallInk() {
  const { width, height } = useWindowDimensions();
  const [picture, setPicture] = React.useState<Picture | null>(null);
  const m = sheetMotion();
  /** Home stands this much higher, over another part of the picture (settings). What is at the very top stays (the clock). */
  const [up, setUp] = React.useState(0);
  useAnimatedReaction(
    () => (m.height.value ? Math.round(m.look.value / 8) * 8 : 0),
    (now, was) => {
      if (was !== null && now !== was) scheduleOnRN(setUp, now);
    }
  );
  React.useEffect(() => {
    let gone = false;
    let last: number | null = null;
    const read = async () => {
      if (!HatchLauncher?.wallpaperPicture) return;
      const id = HatchLauncher.wallpaperId?.() ?? -1;
      if (id >= 0 && id === last) return;
      last = id;
      const { picture: p, state, zoom } = await HatchLauncher.wallpaperPicture(Math.round(height / DP_A_PIXEL));
      if (gone) return;
      if (!p || state !== 'still') return setPicture(null);
      const at = { picture: p, screen: { width, height }, offset: 0.5, zoom };
      setPicture({ rgba: p.bytes, width: p.width, height: p.height, area: wallpaperFrame(at), slides: wallpaperTravel(at) >= 1 });
    };
    const again = () => void read().catch(() => !gone && setPicture(null));
    again();
    const subs = [HatchLauncher?.addListener('onColorsChanged', again), HatchLauncher?.addListener('onHomeShown', again)];
    return () => {
      gone = true;
      subs.forEach((s) => s?.remove());
    };
  }, [width, height]);
  React.useEffect(() => {
    setInkOf(picture ? (names) => inkOn(picture, up ? names.map((n) => ({ ...n, y: Math.max(0, n.y - up) })) : names) : null);
  }, [picture, up]);
  React.useEffect(() => () => setInkOf(null), []);
  return null;
}
