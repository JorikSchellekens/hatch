// The first minute (SPEC 5): say what you want, allow the folder, sign in, and home makes it. One sheet
// (StartSheet.tsx) whose words change; flow.ts decides which step shows. Compiled host code in MainActivity.
//
// Time is used, never filled: the engine downloads from the moment Hatch opens (Grid.tsx connects), so the
// wish is said and the folder allowed while that runs. The wish is kept on the phone at once and home sends
// it (HomeCards.tsx), so nothing said here is lost. The only number shown is the download's own.
import React from 'react';
import { AppState, BackHandler, Keyboard, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { RestoreButton, useHaptics } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import { HatchShare } from '../../../modules/hatch-runtime/sharing';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import EngineSetup from '../engine/EngineSetup';
import { Buttons, Do, Line, Say } from '../sheet/parts';
import { hatchEngine, needsTermux, useSteadyStatus } from './engineStatus';
import { retriesItself, stepFor } from './flow';
import { ideasFor, type Idea } from './ideas';
import { toFront } from './open';
import { About, Asked, Foot, Lens, Question, Way } from './parts';
import { openStorageSettings } from './permissions';
import { readyLine } from './readyLine';
import type { FieldWords } from './StartField';
import StartSheet, { type StartSheetRef, type Step } from './StartSheet';
import { setOnboarded } from './store';
import { O } from './strings';
import { useWish } from './useWish';

type Props = {
  /** Over: home is next. */
  onFinish(): void;
  /** Only Sign in with Claude (home's card, the setup screen, a signed-out phone). */
  signInOnly?: boolean;
};

export default function FirstRun({ onFinish, signInOnly = false }: Props) {
  const h = useHaptics();
  const st = useEngine();
  const status = useSteadyStatus();
  const wish = useWish();
  const { goal, setGoal, say, change } = wish;
  const sheet = React.useRef<StartSheetRef>(null);
  const [files, setFiles] = React.useState(() => HatchRuntime.hasAllFilesAccess());
  const [refused, setRefused] = React.useState(false);
  // Somebody sent them here: a link tapped before Hatch had its folder. Grid.tsx opens it over home.
  const [link, setLink] = React.useState(() => (signInOnly ? null : HatchShare.waitingLink()));

  const facts = { files, signedIn: st.loggedIn, link: !!link };
  const step = signInOnly ? (st.loggedIn === true ? 'done' : 'signin') : stepFor(goal, facts);

  // Back from Android's settings: what is true now.
  const asked = React.useRef(false);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => {
      if (a !== 'active') return;
      const ok = HatchRuntime.hasAllFilesAccess();
      setFiles(ok);
      if (!signInOnly) setLink(HatchShare.waitingLink());
      if (asked.current) setRefused(!ok);
      const s = hatchEngine.status();
      if (s.phase === 'failed' && s.reason === 'storage') void hatchEngine.retry();
    });
    return () => sub.remove();
  }, []);

  // The engine has waited for the folder (EngineV2.kt): on it goes.
  React.useEffect(() => {
    if (files) void hatchEngine.start();
  }, [files]);

  const over = React.useRef(false);
  const finish = () => {
    if (over.current) return;
    over.current = true;
    Keyboard.dismiss();
    // A wish stays kept: home sends it. The rest is done with.
    if (!signInOnly) setOnboarded();
    if (goal && goal.kind !== 'wish') setGoal(null);
    if (sheet.current) sheet.current.leave(onFinish);
    else onFinish();
  };
  React.useEffect(() => {
    if (step !== 'done') return;
    h.done();
    // Signed in in the browser: Hatch comes back by itself.
    if (AppState.currentState !== 'active') toFront();
    finish();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back: to the words; from there, out of Hatch as from any app.
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (signInOnly) {
        finish();
        return true;
      }
      if (step === 'wish' || link) return false;
      change();
      return true;
    });
    return () => sub.remove();
  }); // every render: the handler needs the current step

  const ideas = useIdeas();
  const signIn = useSignIn();
  // What was on its way stays in view until the sheet is down.
  const shown = React.useRef(step);
  if (step !== 'done') shown.current = step;

  // This phone cannot run Hatch by itself: Termux, by hand (engine/EngineSetup.tsx).
  if (step === 'signin' && !st.connected && needsTermux(status)) return <EngineSetup onDone={() => {}} onSkip={finish} />;

  const sent = link && (link.group || link.name);
  const card = sent ? <Asked label={O.sent} text={sent} /> : goal?.kind === 'wish' ? <Asked label={O.yours} text={goal.text} onChange={change} /> : null;
  const words: FieldWords = { placeholder: O.placeholder, verb: O.make, words: wish.words, onWords: wish.setWords, onSay: say, ask: wish.ask };

  let now: Step;
  let field = words;
  if (shown.current === 'wish') {
    const question = (
      <View style={{ paddingTop: 8 }}>
        <Question>{O.wishTitle}</Question>
        <About>{O.wishBody}</About>
      </View>
    );
    now = {
      key: 'wish',
      tight: question,
      body: (
        <>
          {question}
          <View style={{ minHeight: 3 * 52, paddingTop: 10 }}>
            {ideas?.map((i) => <Line key={i.text} title={i.title} lead={<Lens glyph={i.glyph} from={i.colors[0]} to={i.colors[1]} />} onPress={() => say(i.text)} />)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16, paddingTop: 6 }}>
            <Way word={O.look} onPress={() => setGoal({ kind: 'look' })} />
            <RestoreButton first button={(open) => <Way word={O.restore} onPress={open} />} />
          </View>
        </>
      ),
    };
  } else if (shown.current === 'folder') {
    now = {
      key: 'folder',
      tight: card,
      body: (
        <>
          {card}
          <Say kind="title" accessibilityRole="header">{O.folderTitle}</Say>
          <About live>{refused ? O.folderRefused : O.folderBody}</About>
          <Buttons>
            <Do
              word={O.folderButton}
              onPress={() => {
                asked.current = true;
                HatchRuntime.requestAllFilesAccess();
              }}
            />
          </Buttons>
          {goal?.kind === 'wish' && !link ? <Foot>{O.folderNext}</Foot> : null}
        </>
      ),
    };
  } else {
    now = { key: 'signin', tight: card, body: <>{card}<SignInWords s={signIn} foot={signInOnly && !card ? O.notNow : signInOnly ? O.signinKeep : O.signinLook} onLook={finish} /></> };
    // The browser may show a code instead of coming back: then the field takes that.
    if (signIn.inBrowser) field = { placeholder: O.signinPasteCode, verb: O.signinSend, words: signIn.code, onWords: signIn.setCode, onSay: (code) => engine.sendLoginCode(code) };
  }
  return <StartSheet ref={sheet} step={now} field={field} files={files} busy={signIn.inBrowser || signIn.waiting} onAway={signInOnly ? finish : undefined} />;
}

/** Chosen before they show, so nothing moves under a finger. */
function useIdeas(): Idea[] | null {
  const [ideas, setIdeas] = React.useState<Idea[] | null>(null);
  React.useEffect(() => {
    let live = true;
    // The first look at the apps can take seconds on a new phone: then the ideas everyone gets, and they stay.
    const show = (apps: Parameters<typeof ideasFor>[0]) => live && setIdeas((now) => now ?? ideasFor(apps));
    const late = setTimeout(() => show([]), 600);
    (HatchLauncher?.listApps() ?? Promise.resolve([])).catch(() => []).then(show);
    return () => {
      live = false;
      clearTimeout(late);
    };
  }, []);
  return ideas;
}

/** Signing in, from the tap to the browser, whatever the engine is doing meanwhile. */
function useSignIn() {
  const st = useEngine();
  const status = useSteadyStatus();
  const [wanted, setWanted] = React.useState(false);
  const [code, setCode] = React.useState('');
  const { stage, url } = st.login;

  // Tapped before Hatch was ready: sign-in opens the moment it is.
  const [asking, setAsking] = React.useState(false);
  React.useEffect(() => {
    if (!asking || !st.connected) return;
    setAsking(false);
    engine.startLogin();
  }, [asking, st.connected]);
  // Claude's own page, in a browser tab over Hatch. Never over another app: it waits until Hatch is in front.
  const opened = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (stage === 'starting') opened.current = null; // asked for again: the same address opens again
    if (!wanted || stage !== 'url' || !url) return;
    const open = () => {
      if (AppState.currentState !== 'active' || opened.current === url) return;
      opened.current = url;
      WebBrowser.openBrowserAsync(url, { showTitle: false, enableBarCollapsing: true }).catch(() => {});
    };
    open();
    const sub = AppState.addEventListener('change', open);
    return () => sub.remove();
  }, [wanted, stage, url]);

  const failed = !st.connected && status.phase === 'failed' && status.reason !== 'folder';
  return {
    status,
    code,
    setCode,
    stage,
    failed,
    connected: st.connected,
    inBrowser: wanted && stage === 'url',
    waiting: !failed && (asking || (wanted && stage === 'starting')),
    start: () => {
      setWanted(true);
      setAsking(true);
    },
  };
}

function SignInWords({ s, foot, onLook }: { s: ReturnType<typeof useSignIn>; foot: string; onLook(): void }) {
  const line = s.connected ? null : readyLine(s.status);
  let button = { word: O.signinButton, onPress: s.start, quiet: false };
  if (s.inBrowser) button = { word: O.signinAgain, onPress: s.start, quiet: true };
  else if (s.failed && s.status.reason === 'storage') button = { word: O.freeUp, onPress: () => void openStorageSettings(), quiet: false };
  else if (s.failed && !retriesItself(s.status)) button = { word: O.retry, onPress: () => void hatchEngine.retry(), quiet: false };
  const waits = s.waiting && !s.connected;
  return (
    <>
      <Say kind="title" accessibilityRole="header">{O.signinTitle}</Say>
      <About live>{s.stage === 'failed' ? O.signinFailed : s.inBrowser ? O.signinOpen : waits ? O.signinWaiting : O.signinBody}</About>
      {/* Tapped once is enough: until the browser opens there is nothing more to do. */}
      {s.waiting ? null : <Buttons><Do {...button} /></Buttons>}
      {line ? <Foot live={s.failed}>{line}</Foot> : null}
      {s.inBrowser ? null : <Foot onPress={onLook}>{foot}</Foot>}
    </>
  );
}
