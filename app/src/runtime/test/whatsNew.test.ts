// The "See what's new" card (build 222): answered once, it never shows again,
// and it floats over home instead of taking part in its layout.
import { beforeEach, expect, mock, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const kv = new Map<string, string>();
mock.module('expo-secure-store', () => ({
  getItem: (k: string) => kv.get(k) ?? null,
  setItem: (k: string, v: string) => void kv.set(k, v),
  deleteItemAsync: async (k: string) => void kv.delete(k),
}));

const offer = await import('../../onboarding/offer');
const store = await import('../../onboarding/store');

beforeEach(() => {
  kv.clear();
  offer.resetOfferForTest();
});

test('offered once to people set up before the tour; Not now or Show me puts it away for good', () => {
  expect(offer.offerNow()).toBe(false); // not onboarded: the tour itself runs, no card
  store.setOnboarded(true);
  expect(offer.offerNow()).toBe(true);
  offer.answerOffer();
  expect(offer.offerNow()).toBe(false);
  expect(store.shouldOfferTour()).toBe(false); // kept in storage too
});

test('answered here stays answered here even if storage lost it (no second card on a home reload)', () => {
  store.setOnboarded(true);
  offer.answerOffer();
  kv.delete('hatch.tour.offered.v1');
  expect(offer.offerNow()).toBe(false);
});

test('the card is its own touch-through overlay, outside the theme provider (whose View is flex: 1)', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../../onboarding/WhatsNew.tsx'), 'utf8');
  const overlay = src.indexOf('<View style={StyleSheet.absoluteFill} pointerEvents="box-none">');
  const provider = src.indexOf('<ThemeProvider fixed>');
  expect(overlay).toBeGreaterThan(-1);
  expect(provider).toBeGreaterThan(overlay);
  // Above the bar, not at the top of whatever box it lands in.
  expect(src).toMatch(/bottom: insets\.bottom \+ B\.reserve/);
});
