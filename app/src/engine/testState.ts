// Test builds only (CI builds of a branch, never `main`: EXPO_PUBLIC_HATCH_TEST in build.yml). Shows any
// state of the bar and the sheet on an emulator without an account, set over adb and live at once:
//
//   adb shell setprop debug.hatch.state working      one of the names below, or one of testPages.ts
//   adb shell setprop debug.hatch.state '""'         the phone's own state again
//
// Only adb can set a debug property. In a build of `main` this file is not loaded at all.
import type { EngineState, Turn } from './client';

export type Patch = Partial<EngineState>;
const ready: Patch = { connected: true, loggedIn: true, down: false, login: { stage: 'idle', url: null }, turns: [], appStatus: [] };

export function testStates(turn: (text: string) => Turn): Record<string, Patch> {
  const wish = 'a list of films my friends told me to watch';
  const one = (patch: Partial<Turn>): Patch => ({ ...ready, turns: [{ ...turn(wish), ...patch }] });
  return {
    ready,
    signin: { ...ready, loggedIn: false },
    signing: { ...ready, loggedIn: false, login: { stage: 'starting', url: null } },
    offline: { ...ready, connected: false, down: true },
    waiting: { ...ready, connected: false, loggedIn: null },
    working: one({ phase: 'working', status: 'Drawing the list', style: 'dispatch', isNew: true, name: 'Films', steps: ['Reading what you said', 'Drawing the list'] }),
    done: one({ phase: 'done', isNew: true, name: 'Films', style: 'dispatch', commit: 'test' }),
    undo: one({ phase: 'done', doneText: 'Bigger icons', style: 'dispatch', commit: 'test' }),
    stopped: one({ phase: 'done', stopped: true }),
    answer: one({ phase: 'done', style: 'chat', answer: 'Seven minutes for a firm yolk, five and a half for a soft one.' }),
    choosing: one({ phase: 'choosing', choose: { ask: 'test', question: 'Also change Home?', options: [{ pick: 'yes', label: 'Yes' }, { pick: 'no', label: 'No' }] } }),
    limit: one({ phase: 'needs', needs: { kind: 'limit', resetsAt: Date.now() + 2 * 3600_000 } }),
    login: one({ phase: 'needs', needs: { kind: 'login' } }),
    error: one({ phase: 'error', isNew: true, name: 'Films', error: 'That didn’t work.', why: 'reach' }),
    appready: { ...ready, appStatus: [{ appId: 'films', name: 'Films', state: 'ready', isNew: true, why: null, removed: false, text: '', t: Date.now() }] },
  };
}

/** Looks at the property twice a second and says when it changed. */
export function watchTestState(read: () => string, turn: (text: string) => Turn, show: (patch: Patch | null) => void): void {
  let was = '';
  const look = () => {
    const now = read();
    if (now === was) return;
    was = now;
    const page = (require('./testPages') as typeof import('./testPages')).TEST_PAGES[now];
    const states = testStates(turn);
    const patch = page ? page(states) : (states[now] ?? null);
    if (patch !== undefined) show(patch as Patch | null);
  };
  look();
  setInterval(look, 500);
}
