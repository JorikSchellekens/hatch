// Hold to talk: every look-and-feel decision of the voice states in one place
// (copy keys, colours, layout, timings, haptics, recognizer settings).
//
// Malleability (SPEC 0): this is the seam that moves to editable code later,
// like `home`. HatchBar reads only this object for voice decisions; the native
// module (modules/hatch-voice) takes the recognizer settings as start options
// and decides nothing about how it looks. See INTERACTION 4.4 and PROGRESS.md.
import { tokens } from '@hatch/kit';
import { S } from '../strings';

export const voiceLook = {
  copy: {
    listening: S.voiceListening, // header while listening
    letGo: S.voiceLetGo, // right side while held
    tapToSend: S.voiceTapToSend, // right side while latched (no finger down)
    talkNow: S.voiceTalkNow, // body before any words
    cancel: S.cancelHint,
    finishing: S.voiceFinishing, // after release, waiting for the last words
    sending: S.voiceSending, // the short countdown before sending
    stopped: S.voiceStopped, // the hold ended by itself (cap, app left): nothing is sent until you choose
    change: S.voiceChange,
    reviewA11y: S.voiceReviewA11y,
    askingMic: S.voiceAskingMic,
    micNeeded: S.micNeeded,
    micBusy: S.voiceMicBusy,
    unavailable: S.voiceUnavailable,
    language: S.voiceLanguage,
    trouble: S.voiceTrouble,
    didntCatch: S.didntCatch,
  },
  /** Theme colour roles. Listening is tinted (primaryContainer) so it never looks like Working (surface grey). */
  colors: {
    listeningFill: 'primaryContainer',
    listeningInk: 'onPrimaryContainer',
    listeningAccent: 'primary',
    cancelFill: 'surfaceContainerHighest',
    reviewFill: 'surfaceContainerHigh',
  } as const,
  layout: {
    /** Words visible at once while listening or reviewing; older lines scroll up. */
    maxLines: 4,
    lineHeight: 22,
    headerHeight: 22,
    padV: 10,
  },
  timings: {
    holdToTalkAfter: tokens.bar.holdToTalkAfter,
    /** After release: the words show this long with a draining line, then send. A tap on them edits instead. */
    sendAfter: 1500,
    /** JS sends what it has if the native `end` has not come this long after release. */
    endCap: 3000,
    /** The mic is never on longer than this in one hold. */
    maxHold: 600_000,
    noteFor: 3000,
  },
  haptics: { start: 'talkStart', stop: 'talkSend' } as const,
  /** Start options for modules/hatch-voice. */
  recognizer: {
    /** Hatch records once per hold and feeds the recognizer (Android 13+): restarts lose no words. */
    feed: true,
    replayMs: 300,
    dictation: true,
    formatting: null as null | 'quality' | 'latency',
    onDevice: false,
  },
  /**
   * Feed mode level: dBFS measured by Hatch. Starting values: needs measuring on the S22 Ultra.
   * Mic mode uses the recognizer's rmsDb with tokens.wave.listening.
   */
  level: { floorDbfs: -55, ceilDbfs: -20 },
};
