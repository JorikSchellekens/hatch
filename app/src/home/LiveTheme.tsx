// The home screen's theme: the wallpaper's colours, live, unless theme.json sets a
// seed (DESIGN 10). Used by the home host and by the bar's sheet over Android
// apps (bubble/BubbleSheet.tsx), which runs in the same instance.
import React from 'react';
import { ThemeProvider, wallpaperSeed } from '@hatch/kit';
import { useThemeOverrides } from '../../../packages/kit/src/theme';
import HatchLauncher from '../../../modules/hatch-launcher';

export default function LiveTheme({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  const o = useThemeOverrides();
  const [seed, setSeed] = React.useState(wallpaperSeed);
  React.useEffect(() => {
    if (!HatchLauncher) return;
    const sub = HatchLauncher.addListener('onColorsChanged', () => setSeed(wallpaperSeed()));
    return () => sub.remove();
  }, []);
  // theme.json's seed still wins over the wallpaper (DESIGN 10).
  return <ThemeProvider seed={o.seed ?? seed} dark={dark}>{children}</ThemeProvider>;
}
