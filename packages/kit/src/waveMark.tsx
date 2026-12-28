// The Hatch mark (DESIGN 5.2): three short static wave strokes. Plain Skia paths
// built once per size, no shared values and no clock. A still path held in a
// shared value drew once and then went blank whenever the canvas re-recorded
// (resume, home reload, ui.json load), because the recording took the empty
// JS-side value and nothing changed afterwards to push the real one again.
import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { tokens } from './tokens';
import { useTheme } from './theme';
import { waveMarkStrokes } from './waveGeom';

/** `color`: every stroke in one colour, for a mark drawn on the wallpaper. */
export function WaveMark({ width, height, color, style }: { width: number; height: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const strokes = React.useMemo(() => waveMarkStrokes(width, height).map((s) => ({ ...s, path: Skia.Path.MakeFromSVGString(s.d) })), [width, height]);
  const colour = (role: string) => (t.colors as Record<string, string>)[role];
  return (
    <Canvas style={[{ width, height }, style]} pointerEvents="none">
      {strokes.map((s) =>
        s.path ? (
          <Path key={s.layer} path={s.path} style="stroke" strokeWidth={s.stroke} strokeCap="round" strokeJoin="round" color={color ?? colour(tokens.wave.layers[s.layer].color)} opacity={s.alpha} />
        ) : null
      )}
    </Canvas>
  );
}
