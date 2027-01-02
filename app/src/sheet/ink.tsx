// What stands on the sheet takes its ink from the sheet: from the glass when there is glass, from the
// theme when it is solid. Numbers: design/next/glass/hatch/NOTES.md "Colour".
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@hatch/kit';
import { InkContext, type WallpaperInk } from '../../../packages/kit/src/launcher';
import { useGlass, useGlassComing } from '../glass/barGlass';
import LiveTheme from '../home/LiveTheme';

const DARK = { ink: '#FFFFFF', soft: 'rgba(255,255,255,0.84)', /** What Enter would add to your words: clearly not typed. */ hint: 'rgba(255,255,255,0.56)', button: '#FFFFFF', onButton: '#0B0C0F', quiet: 'rgba(255,255,255,0.17)', press: 'rgba(255,255,255,0.08)', remove: '#FFDAD6' };
const LIGHT = { ink: '#0B0C0F', soft: 'rgba(11,12,15,0.66)', hint: 'rgba(11,12,15,0.48)', button: '#0B0C0F', onButton: '#FFFFFF', quiet: 'rgba(11,12,15,0.10)', press: 'rgba(11,12,15,0.06)', remove: '#A5201A' };
const ON_DARK: WallpaperInk = { dark: false, color: DARK.ink, text: { color: DARK.ink } };
const ON_LIGHT: WallpaperInk = { dark: true, color: LIGHT.ink, text: { color: LIGHT.ink } };

export const useSheetInk = () => (useTheme().dark ? DARK : LIGHT);

/** Around everything that stands on the sheet: over home, not beside it (a theme takes room of its own, Paper's Portal.Host). */
export function OnSheet({ children }: { children: React.ReactNode }) {
  const now = useGlass();
  const coming = useGlassComing();
  const glass = now === 'none' ? coming : now;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <LiveTheme dark={glass === 'none' ? undefined : glass === 'dark'}>{children}</LiveTheme>
    </View>
  );
}
/** Names under icons in the sheet: its ink, without the shadow they need on a wallpaper. */
export function SheetInk({ children }: { children: React.ReactNode }) {
  return <InkContext.Provider value={useTheme().dark ? ON_DARK : ON_LIGHT}>{children}</InkContext.Provider>;
}
