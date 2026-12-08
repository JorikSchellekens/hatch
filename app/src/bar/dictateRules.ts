// Voice in a text field (the bar's typing field, the sheet's reply box): the
// pure rules, unit tested in app/src/runtime/test/dictate.test.ts. Dictate.tsx
// wires them to useSpeech.
//
// Tap the mic: the words go into the field as you talk; the next tap anywhere
// (or the mic again) stops, and the field keeps them to change or send.
// Hold the mic: talk, let go, and it sends after the bar's short countdown,
// so a hold means the same everywhere (INTERACTION 4.4).

/** How this dictation started: a tap (words into the field) or a hold (talk and send). */
export type DictateMode = 'field' | 'hold';

/** The field's text with the dictated words after it, one space between. */
export function joinWords(base: string, words: string): string {
  const w = words.trim();
  if (!w) return base;
  const b = base.replace(/\s+$/, '');
  return b ? `${b} ${w}` : w;
}

/**
 * What happens once the last words are in. sendAsked: the person pressed
 * send while it was still listening. Nothing heard and nothing typed: nothing
 * to send.
 */
export function afterDictation(mode: DictateMode, sendAsked: boolean, text: string): 'send' | 'countdown' | 'field' {
  if (!text.trim()) return 'field';
  if (sendAsked) return 'send';
  return mode === 'hold' ? 'countdown' : 'field';
}
