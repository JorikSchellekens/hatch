// Home's questions, each at the moment it matters, once (SPEC 5). Pure, tested in
// app/src/runtime/test/firstRun.test.ts; HomeCards.tsx shows them, permissions.ts asks Android.
//
//   updates        a Hatch update is here and Android does not let Hatch install it
//   notifications  something is being made: say when it is ready
//   home           something was made: stay as the home screen
//   rescue         Hatch is the home screen now: a way back if it breaks
//   battery        an automation is on, and Android may pause Hatch when the screen is off
//
// Everything here, answered or not, is also under Settings, What Hatch may do.

export const ALL_ASKS = ['updates', 'notifications', 'home', 'rescue', 'battery'] as const;
export type AskId = (typeof ALL_ASKS)[number];

export type AskFacts = {
  /** Hatch's self-update stopped at "Install unknown apps". */
  updateBlocked: boolean;
  /** Something somebody asked for is being made. */
  making: boolean;
  /** The bar has something to say (working, Done with Undo): questions wait. */
  busy: boolean;
  /** Something was made on this phone. */
  made: boolean;
  notifications: boolean;
  isHome: boolean;
  /** The rescue button is in Quick Settings, or this Android cannot add it. */
  rescueTile: boolean;
  /** An automation is switched on. */
  automations: boolean;
  /** Android may pause Hatch to save battery. */
  batteryLimited: boolean;
};

const DUE: Record<AskId, (f: AskFacts) => boolean> = {
  updates: (f) => f.updateBlocked && !f.busy,
  notifications: (f) => f.making && !f.notifications,
  home: (f) => f.made && !f.busy && !f.isHome,
  rescue: (f) => f.made && !f.busy && f.isHome && !f.rescueTile,
  battery: (f) => f.automations && !f.busy && f.batteryLimited,
};

/** The one question to show now, or null. */
export function nextAsk(f: AskFacts, answered: readonly AskId[]): AskId | null {
  return ALL_ASKS.find((id) => !answered.includes(id) && DUE[id](f)) ?? null;
}
