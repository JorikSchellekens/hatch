// The home search row the owner sees (COPY drawer.make / drawer.ask). Covers both the
// current home (searchSuggestion) and homes copied to the phone before the Ask row,
// whose own footer text the kit Drawer relabels (relabelLegacyMake).
import { expect, test } from 'bun:test';
import React from 'react';
import { relabelLegacyMake, searchSuggestion } from '../src/searchSuggestion';

test('questions and automations are asked, everything else is made', () => {
  expect(searchSuggestion('what automations do I have?')).toEqual({ kind: 'ask', label: 'Ask: what automations do I have?' });
  expect(searchSuggestion('  what automations do I have ')).toEqual({ kind: 'ask', label: 'Ask: what automations do I have' });
  expect(searchSuggestion('remind me at 9 to stretch').kind).toBe('ask');
  expect(searchSuggestion('every evening tell me my steps').kind).toBe('ask');
  expect(searchSuggestion('a tip splitter')).toEqual({ kind: 'make', label: 'Make: a tip splitter' });
  expect(searchSuggestion('chro').kind).toBe('make');
});

// The footer exactly as homes before b3c4ab7 draw it (apps-default/home at 1570cb6).
const oldFooter = (q: string) =>
  React.createElement('Pressable', { onPress: () => {} }, React.createElement('Text', { variant: 'title', numberOfLines: 2 }, `Make: ${q.trim()}`));
const textOf = (n: React.ReactNode): string =>
  typeof n === 'string' ? n : React.isValidElement(n) ? textOf((n.props as { children?: React.ReactNode }).children) : Array.isArray(n) ? n.map(textOf).join('') : '';

test('an old home footer reads "Ask: ..." for a question, and keeps its press handler', () => {
  const q = 'what automations do I have?';
  const f = oldFooter(q);
  const out = relabelLegacyMake(f, q) as React.ReactElement<{ onPress: unknown }>;
  expect(textOf(out)).toBe('Ask: what automations do I have?');
  expect(out.props.onPress).toBe((f as React.ReactElement<{ onPress: unknown }>).props.onPress);
});

test('an old home footer is left alone for a make request, and other footers are never touched', () => {
  const f = oldFooter('a tip splitter');
  expect(relabelLegacyMake(f, 'a tip splitter')).toBe(f);
  const other = React.createElement('Text', null, 'Something else');
  expect(relabelLegacyMake(other, 'what time is it?')).toBe(other);
  expect(relabelLegacyMake(null, 'what?')).toBe(null);
});
