// What one hold to talk heard (SPEC 4.0): the recognizer delivers pieces
// (a session per pause on most phones, or segments of one session on
// Android 13+), and this joins them in order. Pure, so it is unit tested
// (app/src/runtime/test/transcript.test.ts).

export type Heard = {
  /** Finished pieces, in order. */
  done: string[];
  /** The piece being heard now. */
  partial: string;
  /** A hold-ending error code, if one came. */
  errorCode: number | null;
};

export type HeardEvent =
  | { type: 'partial'; text: string }
  | { type: 'segment'; text: string }
  | { type: 'error'; code: number }
  | { type: string };

/** SpeechRecognizer.ERROR_NO_MATCH: what onError gets when nothing was heard. */
export const NO_MATCH = 7;

export const emptyHeard = (): Heard => ({ done: [], partial: '', errorCode: null });

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const join = (parts: string[]) => tidy(parts.filter(Boolean).join(' '));

/** Overlap at a restart: at least this many words, at most this many, are dropped. */
const MIN_OVERLAP = 2;
const MAX_OVERLAP = 8;
const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/**
 * Each new session hears the last few hundred ms of the one before (so no
 * word is lost at a restart), so its first words can repeat the last words
 * already heard: drop that overlap. Two words or more only, so a single word
 * said twice ("that. That is") stays.
 */
export function dropOverlap(before: string, text: string): string {
  if (!before || !text) return text;
  const a = before.split(' ').map(norm);
  const b = text.split(' ');
  const nb = b.map(norm);
  for (let n = Math.min(MAX_OVERLAP, a.length, b.length); n >= MIN_OVERLAP; n--) {
    let same = true;
    for (let i = 0; i < n && same; i++) same = a[a.length - n + i] === nb[i] && nb[i] !== '';
    if (same) return b.slice(n).join(' ');
  }
  return text;
}

/** Some recognizers repeat earlier pieces at the start of a later one: drop the repeat. */
function newPart(done: string[], text: string): string {
  const t = tidy(text);
  const before = join(done);
  if (before && t.toLowerCase().startsWith(before.toLowerCase())) {
    const rest = t.slice(before.length);
    // Only on a word boundary ("go" must not eat "going").
    if (rest === '' || rest.startsWith(' ')) return rest.trim();
  }
  return dropOverlap(before, t);
}

export function heardStep(h: Heard, e: HeardEvent): Heard {
  switch (e.type) {
    case 'partial':
      return { ...h, partial: newPart(h.done, (e as { text: string }).text ?? '') };
    case 'segment': {
      // An empty piece (no match, timeout, an empty final after good partial
      // words) keeps what the partial words had.
      const text = newPart(h.done, (e as { text: string }).text ?? '') || h.partial;
      return { ...h, done: text ? [...h.done, text] : h.done, partial: '' };
    }
    case 'error':
      return { ...h, errorCode: (e as { code: number }).code };
    default:
      return h;
  }
}

/** Everything said so far, in order: the finished pieces and the live one. */
export function heardText(h: Heard): string {
  return join([...h.done, h.partial]);
}

/** At the end of a hold: the words to send, or the error to show. */
export function heardOutcome(h: Heard): { text: string } | { code: number } {
  const text = heardText(h);
  return text ? { text } : { code: h.errorCode ?? NO_MATCH };
}
