// How Hatch works: automations, what Android lets it do, your Android apps, Claude, and what is inside.
import React from 'react';
import { Image, Share, View } from 'react-native';
import { Icon, useIconUri, type LauncherItem } from '@hatch/kit';
import HatchUpdate from '../../../../modules/hatch-engine/update';
import { getSpokenReplies, setSpokenReplies } from '../../bar/tts';
import { useEngine } from '../../engine/useEngine';
import { openSetup } from '../../onboarding/open';
import { ALL_ASKS, type AskId } from '../../onboarding/asks';
import { PERMS, ask, isOn, openBackupSettings, type PermId } from '../../onboarding/permissions';
import { answerAsk } from '../../onboarding/store';
import { updateRow } from '../../rescue/update';
import { useSheetInk } from '../ink';
import { deeper, definePage } from '../page';
import { Buttons, Do, Group, Head, Intro, Line, Say, SwitchLine } from '../parts';
import { useThing } from '../place/thing';
import { first, host, safe, useRead } from './use';
import { W } from './words';

// ---- automations: every app's, the same list the Automations app has ----
export const readAutos = () => host().miniApps.automations();
type Auto = Awaited<ReturnType<typeof readAutos>>[number];
/** Whose automation it is. */
function Of({ app }: { app: string }) {
  const thing = useThing(app, '');
  const { ink } = useSheetInk();
  return (
    <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
      {thing ? <Drawn item={thing} /> : <Icon name="lightning-bolt-outline" size={24} color={ink as never} />}
    </View>
  );
}
function Drawn({ item }: { item: LauncherItem }) {
  const uri = useIconUri(item, { size: 36 });
  return uri ? <Image source={{ uri }} fadeDuration={0} style={{ width: 36, height: 36 }} accessible={false} /> : null;
}
export const autos = definePage<object>({
  name: 'set.autos',
  // The field makes as always: what is said here becomes an automation like any other wish.
  field: () => ({ placeholder: W.autosField }),
  Body: () => {
    const [list, , setList] = useRead<Auto[] | null>(readAutos, null);
    const turn = (a: Auto, on: boolean) => {
      setList(list!.map((x) => (x.id === a.id ? { ...x, on } : x)));
      host().miniApps.setAutomationOn(a.id, on).then(setList, () => setList(list));
    };
    return (
      <>
        <Head title={W.autos} />
        <Intro>{W.autosBody}</Intro>
        {list?.map((a) => <SwitchLine key={a.id} lead={<Of app={a.app} />} title={a.name} second={first(a.when)} on={a.on} onChange={(on) => turn(a, on)} />)}
        {list && !list.length ? <Line title={W.autosNone} /> : null}
      </>
    );
  },
});

// ---- what Hatch may do --------------------------------------------------
export const readMay = async () => Object.fromEntries(await Promise.all(PERMS.map(async (p) => [p.id, await isOn(p.id)] as const))) as Record<PermId, boolean>;
export const may = definePage<object>({
  name: 'set.may',
  Body: () => {
    const [on, again] = useRead<Record<PermId, boolean> | null>(readMay, null);
    const [hint, setHint] = React.useState<{ id: PermId; text: string } | null>(null);
    const press = async (id: PermId) => {
      // Seen to here: home does not bring it up as well.
      if ((ALL_ASKS as readonly string[]).includes(id)) answerAsk(id as AskId);
      await ask(id, (text) => setHint(text ? { id, text } : null));
      again();
    };
    return (
      <>
        <Head title={W.may} />
        <Intro>{W.mayBody}</Intro>
        {PERMS.map((p) => (
          <Line key={p.id} title={p.name} second={hint?.id === p.id ? hint.text : p.why} onPress={() => void press(p.id)} value={on ? (on[p.id] ? W.on : W.off) : ''} />
        ))}
        <Line title={W.google} second={W.googleBody} go onPress={() => void openBackupSettings()} />
      </>
    );
  },
});

// ---- your Android apps --------------------------------------------------
export const android = definePage<object>({
  name: 'set.android',
  Body: () => {
    const L = host();
    const [bubble, , setBubble] = useRead(() => L.bubble.status(), null);
    const [explaining, setExplaining] = React.useState(false);
    const [apps, again] = useRead(() => L.apps.list({ all: true }), []);
    const copies = apps.filter((a) => a.copyOf && !a.work);
    return (
      <>
        <Head title={W.android} />
        {bubble ? (
          <>
            <SwitchLine
              title={W.bubble}
              second={W.bubbleBody}
              on={bubble.on || explaining}
              onChange={(on) => {
                // Once, before it is on: what Android will ask for.
                if (on && !bubble.explained) return setExplaining(true);
                setExplaining(false);
                setBubble(L.bubble.setOn(on));
              }}
            />
            {explaining ? (
              <>
                <Say kind="second" soft>{W.bubbleAsks}</Say>
                <Buttons>
                  <Do word={W.on} onPress={() => (setExplaining(false), setBubble(L.bubble.setOn(true)))} />
                </Buttons>
              </>
            ) : null}
            {bubble.on && !bubble.canDraw ? <Line title={W.overlay} second={W.overlayBody} go onPress={() => L.bubble.overlaySettings()} /> : null}
            {bubble.on && !bubble.usage ? <Line title={W.usage} second={W.usageBody} go onPress={() => L.bubble.usageSettings()} /> : null}
            {bubble.on && bubble.hidden.length ? <Line title={W.hiddenOn(bubble.hidden.length)} second={W.hiddenOnBody} onPress={() => (L.bubble.showEverywhere(), setBubble(L.bubble.status()))} /> : null}
          </>
        ) : null}
        <Line title={W.assistant} second={W.assistantBody} go onPress={() => L.system.openSettings('android.settings.MANAGE_DEFAULT_APPS_SETTINGS')} />
        {copies.length ? (
          <Group title={W.copies}>
            {copies.map((c) => (
              <Line
                key={c.key}
                title={apps.find((a) => a.package === c.copyOf)?.label ?? c.label}
                second={c.active === false ? W.copyOff : W.copyOn}
                onPress={() => {
                  const gone = () => (L.apps.uninstall(c.package, c.user), again());
                  if (c.active === false) gone();
                  else L.appCopies.revert(c.copyOf!).then(gone, () => {});
                }}
              />
            ))}
          </Group>
        ) : null}
      </>
    );
  },
});

// ---- Claude -------------------------------------------------------------
/** One word about Claude for the line that leads here. */
export const claudeNow = (e: { connected: boolean; loggedIn: boolean | null }) => (!e.connected || e.loggedIn === null ? W.offline : e.loggedIn ? W.signedIn : W.signedOut);
export const claude = definePage<object>({
  name: 'set.claude',
  Body: () => {
    const now = useEngine();
    const [spoken, setSpoken] = React.useState(getSpokenReplies);
    return (
      <>
        <Head title={W.claude} />
        <Intro>{W.claudeBody}</Intro>
        <Line title={claudeNow(now)} end={now.connected && now.loggedIn === false ? <Do small word={W.signIn} onPress={() => void openSetup()} /> : null} />
        <SwitchLine title={W.spoken} on={spoken} onChange={(on) => (setSpokenReplies(on), setSpoken(on))} />
      </>
    );
  },
});

// ---- about --------------------------------------------------------------
const licences = definePage<object>({
  name: 'set.licences',
  Body: () => {
    const { notice, components } = host().engine.licences();
    return (
      <>
        <Head title={W.licences} />
        <Intro>{notice}</Intro>
        {components.map((c) => (
          <Group key={c.name}>
            <Say>{`${c.name} ${c.version}`}</Say>
            <Say kind="second" soft>{c.licence}</Say>
            <Say kind="second" soft selectable>{W.source(c.source)}</Say>
            <Say kind="second" soft>{c.binary}</Say>
          </Group>
        ))}
      </>
    );
  },
});
export const readUpdate = () => safe(() => HatchUpdate?.status() ?? null, null);
export const about = definePage<object>({
  name: 'set.about',
  Body: () => {
    const [update, , setUpdate] = useRead(readUpdate, readUpdate());
    React.useEffect(() => {
      const sub = HatchUpdate?.addListener('onStatus', setUpdate);
      return () => sub?.remove();
    }, [setUpdate]);
    const row = update && updateRow(update);
    const [runs] = useRead(() => host().engine.info(), null);
    return (
      <>
        <Head title={W.about} />
        {row ? (
          <Line
            title={row.title}
            second={row.line}
            end={row.actionLabel ? <Do small quiet word={row.actionLabel} onPress={() => (row.action === 'update' ? HatchUpdate?.installNow() : row.action === 'check' ? HatchUpdate?.checkNow() : HatchUpdate?.openAllowSettings())} /> : null}
          />
        ) : null}
        <Line title={W.restart} onPress={() => host().system.restartHome()} />
        {runs ? <Line title={W.runs} second={[runs.engine === 'v2' ? W.byItself : runs.fellBack && !runs.fallback ? W.fellBack : W.termux, runs.claudeVersion ? W.claudeCode(runs.claudeVersion) : null].filter(Boolean).join(', ')} /> : null}
        {runs?.fallback ? (
          <Group title={W.fallback}>
            <Say kind="second" soft>{W.fallbackBody}</Say>
            <Say kind="second" soft selectable>{runs.fallback}</Say>
            <Buttons>
              <Do quiet word={W.shareReason} onPress={() => void Share.share({ message: runs.fallback ?? '' }).catch(() => {})} />
            </Buttons>
          </Group>
        ) : null}
        <Line title={W.licences} go onPress={() => deeper(licences, {})} />
      </>
    );
  },
});
