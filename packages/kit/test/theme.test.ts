// theme.json overrides (DESIGN 10) and the amber attention family (DESIGN 1).
import { expect, test, mock } from 'bun:test';
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
mock.module('react-native', () => ({ Appearance: { addChangeListener: () => ({ remove() {} }) }, useColorScheme: () => 'light' }));
mock.module('react-native-paper', () => ({ MD3LightTheme: { colors: {} }, MD3DarkTheme: { colors: {} }, PaperProvider: () => null }));
const { validOverrides, buildTheme, buildColors, attentionColors } = await import('../src/theme');
const { tokens } = await import('../src/tokens');

test('validOverrides keeps allowed keys and clamps', () => {
  expect(
    validOverrides({ roundness: 9, textScale: 0.1, density: 'roomy', colorfulness: 'neon', mode: 'dark', seed: '#12AB34', evil: 1, fontFamily: 'serif' })
  ).toEqual({ mode: 'dark', density: 'roomy', roundness: 2, textScale: 0.85, seed: '#12AB34', fontFamily: 'serif' });
  expect(validOverrides(null)).toEqual({});
  expect(validOverrides({ seed: 'red', fontFamily: '../../x;' })).toEqual({});
});

test('no overrides = the design tokens', () => {
  const { theme } = buildTheme(tokens.seed, false, {});
  expect(theme.radius).toEqual({ ...tokens.radius });
  expect(theme.space).toEqual({ ...tokens.space });
  expect(theme.type.body.fontSize).toBe(tokens.type.body.fontSize);
  // DESIGN 1: jade-teal seed gives primary #056B5B in light.
  expect(theme.colors.primary.toUpperCase()).toBe('#056B5B');
});

test('rounder, roomier, bigger text, a font', () => {
  const { theme } = buildTheme(tokens.seed, false, { roundness: 1.5, density: 'roomy', textScale: 1.2, fontFamily: 'serif' });
  expect(theme.radius).toEqual({ sm: 12, md: 24, lg: 42, full: tokens.radius.full });
  expect(theme.space.lg).toBe(20);
  expect(theme.type.body.fontSize).toBe(19);
  expect(theme.type.body.lineHeight).toBe(29);
  expect((theme.type.body as { fontFamily?: string }).fontFamily).toBe('serif');
});

test('colorfulness changes the scheme', () => {
  const calm = buildColors(tokens.seed, false, 'calm');
  const wild = buildColors(tokens.seed, false, 'wild');
  const normal = buildColors(tokens.seed, false);
  expect(calm.primary).not.toBe(normal.primary);
  expect(wild.primary).not.toBe(normal.primary);
});

test('attention is amber, harmonized toward primary, readable', () => {
  const a = attentionColors('#056B5B', false);
  // Unharmonized fallback is #7C5800; harmonizing nudges the hue but keeps it amber.
  expect(a.attention).toMatch(/^#[0-9a-f]{6}$/i);
  const hue = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  expect(hue(a.attention)).toBeGreaterThan(25);
  expect(hue(a.attention)).toBeLessThan(65);
  expect(a.onAttention.toUpperCase()).toBe('#FFFFFF');
  const d = attentionColors('#84D6C3', true);
  expect(d.attentionContainer).not.toBe(a.attentionContainer);
});
