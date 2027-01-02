// Minimal engine setup (SPEC 5, screens 2 to 4), A2 version: get Termux from
// GitHub (swap out a Play build), allow Hatch to run commands in it, paste one
// line to bootstrap. Signing in to Claude is the first run's own step (onboarding/FirstRun.tsx).
//
// Why a paste: Termux only accepts RUN_COMMAND after allow-external-apps=true
// is set in ~/.termux/termux.properties, which only a command typed inside
// Termux can do. The paste does that and the rest of the setup (setup.sh).
import React from 'react';
import { AppState, Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import HatchRuntime, { type TermuxStatus } from '../../../modules/hatch-runtime';
import { S } from '../strings';
import * as engine from './client';
import { useEngine } from './useEngine';
import { hatchEngine, useEngineStatus } from '../onboarding/engineStatus';
import { failedLine, readyLine } from '../onboarding/readyLine';
import { O } from '../onboarding/strings';
import { About, Asked, Way } from '../onboarding/parts';
import StartSheet, { type StartSheetRef } from '../onboarding/StartSheet';
import { useWish } from '../onboarding/useWish';
import { Buttons, Do, Say } from '../sheet/parts';

/** Termux v0.118.3 (2025-05-22), the latest stable GitHub build, arm64. */
export const TERMUX_APK =
  'https://github.com/termux/termux-app/releases/download/v0.118.3/termux-app_v0.118.3+github-debug_arm64-v8a.apk';

/** What the person pastes into Termux (copied to the clipboard). */
export const PASTE =
  '[ -r /sdcard/Hatch ] || termux-setup-storage; until [ -r /sdcard/Hatch/engine/setup.sh ]; do sleep 1; done; bash /sdcard/Hatch/engine/setup.sh';

type Setup = { step: number; state: 'running' | 'done' | 'failed'; elapsed: number } | null;

function readStatus(): { termux: TermuxStatus; setup: Setup } {
  const termux = HatchRuntime.termuxStatus();
  let setup: Setup = null;
  try {
    setup = termux.setupStatus ? JSON.parse(termux.setupStatus) : null;
  } catch {}
  return { termux, setup };
}

export type EngineStage =
  | 'getTermux' | 'swap' | 'permission' | 'paste' | 'settingUp' | 'stuck' | 'starting' | 'signIn' | 'ready'
  /** The built-in (v2) engine is downloading, preparing or starting. */
  | 'v2working'
  /** The built-in engine stopped; `status.reason` says why. */
  | 'v2failed';

/**
 * Where the person is in engine setup. The engine status (types.ts) decides
 * first: the Termux stages only apply when the engine is Termux and it says
 * Termux still needs setting up, so a v2 download never shows "get Termux".
 */
export function useEngineStage() {
  const st = useEngine();
  const es = useEngineStatus();
  const [s, setS] = React.useState(readStatus);
  const [pasted, setPasted] = React.useState(false);
  React.useEffect(() => {
    const refresh = () => setS(readStatus());
    const id = setInterval(refresh, 1000);
    const sub = AppState.addEventListener('change', (a) => a === 'active' && refresh());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  let stage: EngineStage;
  if (st.connected) stage = st.loggedIn === false ? 'signIn' : 'ready';
  else if (es.engine === 'v2') stage = es.phase === 'failed' ? 'v2failed' : 'v2working';
  else if (!s.termux.installed) stage = 'getTermux';
  else if (s.termux.playBuild) stage = 'swap';
  else if (!s.termux.permission) stage = 'permission';
  else if (s.setup?.state === 'failed') stage = 'stuck';
  else if (s.setup?.state === 'running') stage = 'settingUp';
  else if (s.setup?.state === 'done') stage = 'starting';
  else stage = pasted ? 'settingUp' : 'paste';
  return { stage, setup: s.setup, setPasted, st, status: es };
}

export default function EngineSetup({ onDone, onSkip }: { onDone: () => void; onSkip?: () => void }) {
  const wish = useWish();
  const sheet = React.useRef<StartSheetRef>(null);
  const { stage, setup, setPasted, status } = useEngineStage();

  React.useEffect(() => {
    // Engine files must be on /sdcard before the paste's wait loop can finish.
    HatchRuntime.installEngineFiles().catch(() => {});
    void hatchEngine.start();
    engine.connect();
  }, []);

  React.useEffect(() => {
    if (stage === 'starting') {
      engine.connect();
      const id = setInterval(() => engine.connect(), 2000);
      return () => clearInterval(id);
    }
    if (stage === 'ready' || stage === 'signIn') {
      const id = setTimeout(onDone, 900);
      return () => clearTimeout(id);
    }
  }, [stage, onDone]);

  const paste = async () => {
    await HatchRuntime.installEngineFiles().catch(() => 0);
    await Clipboard.setStringAsync(PASTE);
    setPasted(true);
    HatchRuntime.openTermux();
  };

  let title = S.engineTitle;
  let body: string | null = S.engineBody;
  let action: { label: string; onPress: () => void; quiet?: boolean } | null = null;
  /** What is happening, or what to do there, in small words. */
  let lines: string[] = [];

  switch (stage) {
    case 'v2working':
      title = S.setupTitle;
      body = S.setupBody;
      lines = [readyLine(status) ?? O.ready];
      break;
    case 'v2failed':
      title = S.setupStuck;
      body = failedLine(status);
      action = { label: O.retry, onPress: () => void hatchEngine.retry() };
      break;
    case 'getTermux':
      action = { label: S.engineButton, onPress: () => Linking.openURL(TERMUX_APK) };
      lines = [S.engineInstall];
      break;
    case 'swap':
      title = S.swapTitle;
      body = S.swapBody;
      lines = [S.swapStep1, S.swapStep2];
      action = { label: S.swapButton, onPress: () => HatchRuntime.startIntent({ action: 'android.intent.action.DELETE', data: 'package:com.termux' }) };
      break;
    case 'permission':
      title = S.permsTitle;
      body = S.permsEngine;
      action = { label: S.permsButton, onPress: () => HatchRuntime.requestRunCommandPermission().catch(() => {}) };
      break;
    case 'paste':
      title = S.pasteTitle;
      body = S.pasteBody;
      action = { label: S.pasteButton, onPress: paste };
      break;
    case 'settingUp':
    case 'starting':
      title = S.setupTitle;
      body = S.setupBody;
      lines = [setup ? S.setupStatus[Math.max(0, Math.min(3, setup.step - 1))] : S.pasteComeBack];
      if (!setup) action = { label: S.pasteButton, onPress: paste, quiet: true };
      break;
    case 'stuck':
      title = S.setupStuck;
      body = S.setupStuckBody;
      action = { label: S.setupRetry, onPress: paste };
      break;
    case 'signIn': // the Claude step has its own screen (onboarding/FirstRun.tsx)
    case 'ready':
      title = S.setupDone;
      body = null;
      break;
  }

  const { goal } = wish;
  const card = goal?.kind === 'wish' ? <Asked label={O.yours} text={goal.text} onChange={wish.change} /> : null;
  const skip = onSkip && stage !== 'ready' && stage !== 'signIn' ? () => (sheet.current ? sheet.current.leave(onSkip) : onSkip()) : undefined;
  return (
    <StartSheet
      ref={sheet}
      files={HatchRuntime.hasAllFilesAccess()}
      busy={stage === 'settingUp' || stage === 'starting' || stage === 'v2working'}
      onAway={onSkip}
      field={{ placeholder: O.placeholder, verb: O.make, words: wish.words, onWords: wish.setWords, onSay: wish.say, ask: wish.ask }}
      step={{
        key: stage,
        tight: card,
        body: (
          <>
            {card}
            <Say kind="title" accessibilityRole="header">{title}</Say>
            {body ? <About>{body}</About> : null}
            {lines.map((l) => <About key={l} live>{l}</About>)}
            {action ? <Buttons><Do word={action.label} quiet={action.quiet} onPress={action.onPress} /></Buttons> : null}
            {skip ? <View style={{ alignItems: 'center' }}><Way word={S.notNow} onPress={skip} /></View> : null}
          </>
        ),
      }}
    />
  );
}
