// Minimal engine setup (SPEC 5, screens 2 to 4), A2 version: get Termux from
// GitHub (swap out a Play build), allow Hatch to run commands in it, paste one
// line to bootstrap, then sign in to Claude. A3 turns this into the full
// onboarding with the hero wave.
//
// Why a paste: Termux only accepts RUN_COMMAND after allow-external-apps=true
// is set in ~/.termux/termux.properties, which only a command typed inside
// Termux can do. The paste does that and the rest of the setup (setup.sh).
import React from 'react';
import { AppState, Linking, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { Button, Progress, Text, TextField, Wave, useTheme } from '@hatch/kit';
import HatchRuntime, { type TermuxStatus } from '../../../modules/hatch-runtime';
import { S } from '../strings';
import * as engine from './client';
import { useEngine } from './useEngine';
import { hatchEngine, useEngineStatus } from '../onboarding/engineStatus';
import { O } from '../onboarding/strings';
import ScreenStatusBar from '../ui/ScreenStatusBar';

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

/** Why setup stopped, and what helps. */
export function failedLine(reason: string | null | undefined): string {
  if (reason === 'offline') return O.failedOffline;
  if (reason === 'download' || reason === 'checksum') return O.failedDownload;
  return reason === 'storage' ? O.failedStorage : O.failedOther;
}

export default function EngineSetup({ onDone, onSkip }: { onDone: () => void; onSkip?: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { stage, setup, setPasted, st, status } = useEngineStage();
  const [code, setCode] = React.useState('');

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
    if (stage === 'ready') {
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
  let action: { label: string; onPress: () => void } | null = null;
  let extra: React.ReactNode = null;
  let progress: number | null = null;

  switch (stage) {
    case 'v2working':
      title = O.readyTitle;
      body = O.readyBody;
      progress = status.progress?.fraction ?? null;
      extra = (
        <Text color="onSurfaceVariant">
          {status.phase === 'starting' ? O.readyStarting : status.phase === 'preparing' ? O.readyPreparing : O.readyDownloading}
        </Text>
      );
      break;
    case 'v2failed':
      title = S.setupStuck;
      body = failedLine(status.reason);
      action = { label: O.retry, onPress: () => void hatchEngine.retry() };
      break;
    case 'getTermux':
      action = { label: S.engineButton, onPress: () => Linking.openURL(TERMUX_APK) };
      extra = <Text color="onSurfaceVariant">{S.engineInstall}</Text>;
      break;
    case 'swap':
      title = S.swapTitle;
      body = S.swapBody;
      extra = (
        <>
          <Text color="onSurfaceVariant">{S.swapStep1}</Text>
          <Text color="onSurfaceVariant">{S.swapStep2}</Text>
        </>
      );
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
      progress = setup ? Math.min(1, (setup.step - 1 + (setup.state === 'done' ? 1 : 0.5)) / 4) : 0.02;
      extra = (
        <>
          <Text color="onSurfaceVariant">{setup ? S.setupStatus[Math.max(0, Math.min(3, setup.step - 1))] : S.pasteComeBack}</Text>
          {!setup ? <Button title={S.pasteButton} variant="text" onPress={paste} /> : null}
        </>
      );
      break;
    case 'stuck':
      title = S.setupStuck;
      body = S.setupStuckBody;
      action = { label: S.signinRetry, onPress: paste };
      break;
    case 'signIn':
      title = S.signinTitle;
      body = S.signinBody;
      action = { label: S.signinButton, onPress: () => engine.startLogin() };
      if (st.login.stage === 'url') {
        // With a code in the field the one button sends it; before that it opens the page again.
        action = code.trim() ? { label: S.signinButton, onPress: () => engine.sendLoginCode(code.trim()) } : { label: S.signinAgain, onPress: () => engine.startLogin() };
        extra = (
          <>
            <Text color="onSurfaceVariant">{S.signinCopyCode}</Text>
            <TextField label={S.signinPasteCode} value={code} onChangeText={setCode} />
          </>
        );
      } else if (st.login.stage === 'failed') extra = <Text color="error">{S.signinFailed}</Text>;
      break;
    case 'ready':
      title = st.login.stage === 'done' ? S.signinSuccess : S.setupDone;
      body = null;
      break;
  }

  // As the first run's other steps: the wave, the words, and what to tap within reach of a thumb.
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface, paddingTop: insets.top, paddingBottom: insets.bottom + t.space.lg, paddingHorizontal: t.space.lg }}>
      <ScreenStatusBar />
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: t.space.sm }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', paddingBottom: t.space.xl }}>
          <Wave width={Math.min(360, width - 2 * t.space.xl)} height={120} kick={setup?.step ?? 0} />
        </View>
        <View style={{ gap: t.space.md }}>
          <Text variant="display" accessibilityRole="header">{title}</Text>
          {body ? <Text color="onSurfaceVariant">{body}</Text> : null}
          {extra}
          {progress !== null ? <Progress value={progress} /> : null}
        </View>
      </ScrollView>
      <View style={{ gap: t.space.sm }}>
        {onSkip && stage !== 'ready' ? <Button title={S.notNow} variant="text" onPress={onSkip} /> : null}
        {action ? <Button title={action.label} size="large" onPress={action.onPress} /> : null}
      </View>
    </View>
  );
}
