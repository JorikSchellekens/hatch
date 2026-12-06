// How a hold to talk ends, and what happens to the words (SPEC 4.0,
// INTERACTION 4.4). Pure, so every end path is unit tested
// (app/src/runtime/test/hold.test.ts). HatchBar wires these to the gesture,
// the native module and the app lifecycle.

/** Every way a hold can end. */
export type EndReason =
  /** The finger lifted (the bar's gesture or the window saw it). */
  | 'release'
  /** A tap ended a latched hold, or a tap on the listening pill. */
  | 'tap'
  /** Slid sideways ("Let go to cancel"), then let go. */
  | 'slideCancel'
  /** Home: a silent 3 s hold opened home options. */
  | 'safeMode'
  /** The system took the touch away (ACTION_CANCEL, gesture cancelled). */
  | 'systemCancel'
  /** Another window took focus (shade, dialog). */
  | 'focus'
  /** The app went to the background. */
  | 'background'
  /** The safety cap (10 minutes). */
  | 'cap';

/** What native reports when it ends a hold by itself (modules/hatch-voice ReleaseHow). */
export type NativeHow = 'up' | 'cancel' | 'tap' | 'focus' | 'background' | 'cap';

/** The bar's talk state at that moment. */
export type TalkState = null | 'listen' | 'cancel' | 'point';

export function reasonFromNative(how: NativeHow, talk: TalkState): EndReason {
  // "Let go to cancel" was showing: whatever lifted the finger, it is a cancel.
  if (talk === 'cancel' && (how === 'up' || how === 'cancel' || how === 'tap')) return 'slideCancel';
  switch (how) {
    case 'up':
      return 'release';
    case 'tap':
      return 'tap';
    case 'cancel':
      return 'systemCancel';
    default:
      return how;
  }
}

/** From the bar's gesture end: the slide-cancel flag decides. */
export function reasonFromGesture(cancelled: boolean): EndReason {
  return cancelled ? 'slideCancel' : 'release';
}

/** What happens to the words: dropped, or shown for review (auto: sent after a short countdown). */
export type AfterHold = { kind: 'drop' } | { kind: 'review'; auto: boolean };

export function afterHold(reason: EndReason): AfterHold {
  switch (reason) {
    case 'slideCancel':
    case 'safeMode':
      return { kind: 'drop' };
    case 'release':
    case 'tap':
      return { kind: 'review', auto: true };
    default:
      // The person did not choose to stop: keep the words, send nothing until they choose.
      return { kind: 'review', auto: false };
  }
}

/**
 * Ends a hold once: the first reason wins, later ones (the gesture and the
 * native release both report a lift) are ignored.
 */
export class HoldEnd {
  private open = false;
  reason: EndReason | null = null;
  begin() {
    this.open = true;
    this.reason = null;
  }
  get active() {
    return this.open;
  }
  /** True only for the first end of an open hold. */
  end(reason: EndReason): boolean {
    if (!this.open) return false;
    this.open = false;
    this.reason = reason;
    return true;
  }
}

/** A press on the idle (or resting) bar that ended before listening began. */
export function pressOutcome(heldMs: number, holdAfter: number): 'type' | 'listenLatched' {
  // Held long enough, but listening had not started yet (a busy moment): listen, and a tap sends.
  return heldMs < holdAfter ? 'type' : 'listenLatched';
}

/** A hold to talk that ended with no words: which note the bar shows. */
export type VoiceNote = 'didntCatch' | 'micNeeded' | 'micBusy' | 'unavailable' | 'language' | 'trouble';

/** SpeechRecognizer error codes (SPEC 4.0): 3 audio, 6 timeout, 7 no match, 9 permission, 12/13 language, -1 none. */
export function noteFor(code: number): VoiceNote {
  switch (code) {
    case 6:
    case 7:
      return 'didntCatch';
    case 9:
      return 'micNeeded';
    case 3:
      return 'micBusy';
    case -1:
      return 'unavailable';
    case 12:
    case 13:
      return 'language';
    default:
      return 'trouble';
  }
}

/** The pill height while listening or reviewing: header plus the words, up to maxLines, then they scroll. */
export function voicePillHeight(
  wordsHeight: number,
  l: { maxLines: number; lineHeight: number; headerHeight: number; padV: number },
  minHeight: number
): number {
  const words = Math.min(Math.max(wordsHeight, l.lineHeight), l.maxLines * l.lineHeight);
  return Math.max(minHeight, Math.round(l.padV * 2 + l.headerHeight + words));
}

/**
 * The resting line's touch area (DESIGN 5.2a): it acts as the bar, so the
 * area covers the line's canvas plus its touch zone and is never smaller than
 * the bar's touch target.
 */
export function restingTouch(r: { canvasWidth: number; touchZone: number }, bar: { idleWidthApp: number; touchHeight: number }) {
  return { width: Math.max(r.canvasWidth + 2 * r.touchZone, bar.idleWidthApp), height: bar.touchHeight };
}
