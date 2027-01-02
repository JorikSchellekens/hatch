// The smaller pages of a place: what it can use and what Hatch learns from it, its automations, and sending it.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useHaptics } from '@hatch/kit';
import { appRules, type RuleInfo } from '../../../../packages/kit/src/rules';
import { HatchGrants, HatchShare, type Use } from '../../../../modules/hatch-runtime/sharing';
import * as engine from '../../engine/client';
import { clearUsage, setRecording } from '../../runtime/usage';
import { S } from '../../strings';
import { definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say, SwitchLine } from '../parts';
import { useNav } from '../talk/nav';
import { PeoplePage, usePeople } from './People';
import type { More } from './Said';

// ---- what it can use --------------------------------------------------------

function Uses({ appId, name }: More) {
  const h = useHaptics();
  // What was taken back stays in the list, so it can be given again where it was taken.
  const [uses, setUses] = React.useState<Use[]>(() => HatchGrants.uses(appId));
  const turn = (u: Use, on: boolean) => setUses((all) => all.map((x) => (x.capability === u.capability ? { ...x, on } : x)));
  const change = async (u: Use, on: boolean) => {
    h.toggle();
    if (on) return turn(u, await HatchGrants.askAgain(appId, u.capability).catch(() => false));
    HatchGrants.revoke(appId, u.capability);
    turn(u, false);
  };
  return (
    <>
      <Head title={S.placeUsesOf(name)} />
      {uses.length ? uses.map((u) => <SwitchLine key={u.capability} title={u.name} second={u.about ?? undefined} on={u.on} onChange={(on) => void change(u, on)} />) : <Say kind="second" soft>{S.placeUsesEmpty(name)}</Say>}
      <Learns appId={appId} name={name} />
    </>
  );
}

/** What Hatch learns from it (SPEC 4.4): the switch, what is kept, word for word as Claude would get it, and Clear. */
function Learns({ appId, name }: { appId: string; name: string }) {
  const [data, setData] = React.useState<engine.Learns | null>(null);
  const [cleared, setCleared] = React.useState(false);
  React.useEffect(() => {
    void engine.learns(appId).then((r) => r && setData(r));
  }, [appId]);
  if (!data) return null;
  return (
    <>
      <View style={styles.apart}>
        <SwitchLine
          title={S.learnsImprove}
          second={S.learnsImproveBody(name)}
          on={data.enabled}
          onChange={(on) => {
            setData({ ...data, enabled: on });
            setRecording(appId, on);
            void engine.improveSet(appId, on).then((r) => r && setData(r));
          }}
        />
      </View>
      <Group title={S.learnsTitle}>
        <Say kind="second" soft>{S.learnsBody}</Say>
        <View style={styles.kept}>
          {data.lines.length ? data.lines.map((l, i) => <Say key={i} kind="second">{l}</Say>) : <Say kind="second">{cleared ? S.learnsCleared : S.learnsEmpty(name)}</Say>}
        </View>
        {data.lines.length ? (
          <Buttons>
            <Do
              word={S.learnsClear}
              quiet
              small
              onPress={() => {
                clearUsage(appId);
                setCleared(true);
                void engine.learnsClear(appId).then((r) => r && setData(r));
              }}
            />
          </Buttons>
        ) : null}
      </Group>
    </>
  );
}
export const UsesPage = definePage<More>({ name: 'place.uses', Body: Uses });

// ---- automations ------------------------------------------------------------

const rules = () => appRules('home');
/** Its automations, as Android has them. Null until they were read. */
export function useAutos(appId: string, tick = 0): RuleInfo[] | null {
  const [mine, setMine] = React.useState<RuleInfo[] | null>(null);
  React.useEffect(() => {
    let gone = false;
    rules().listAll().then((all) => !gone && setMine(all.filter((r) => r.app === appId)), () => {});
    return () => void (gone = true);
  }, [appId, tick]);
  return mine;
}
function Autos({ appId }: More) {
  const h = useHaptics();
  const [tick, again] = React.useReducer((n: number) => n + 1, 0);
  const all = useAutos(appId, tick);
  return (
    <>
      <Head title={S.placeAutos} />
      {all && !all.length ? <Say kind="second" soft>{S.placeAutosEmpty}</Say> : null}
      {all?.map((r) => (
        <SwitchLine
          key={r.key}
          title={r.name}
          second={r.whenText}
          on={r.on}
          onChange={(on) => {
            h.toggle();
            void rules().setEnabled(r.key, on).then(again, again);
          }}
        />
      ))}
    </>
  );
}
export const AutosPage = definePage<More>({ name: 'place.automations', Body: Autos });

// ---- sending it -------------------------------------------------------------

function Send({ appId, name, from }: More) {
  const nav = useNav();
  const h = useHaptics();
  const [shared, setShared] = React.useState(() => HatchShare.links(appId).length > 0);
  const [failed, setFailed] = React.useState(false);
  const together = usePeople(appId).some((g) => !g.removed);
  const run = (f: () => Promise<unknown>) => () => {
    h.tap();
    setFailed(false);
    void f().then(
      (r) => {
        if (r === 'failed') setFailed(true);
        setShared(HatchShare.links(appId).length > 0);
      },
      () => setFailed(true)
    );
  };
  return (
    <>
      <Head title={S.placeSendTitle(name)} />
      <Line title={S.placeSendCopy} second={S.placeSendCopyHow} go onPress={run(() => HatchShare.shareLink(appId))} />
      {together ? <Line title={S.placeSendMine} second={S.placeSendMineHow} go onPress={() => nav.deeper(PeoplePage, { appId, name, from })} /> : null}
      <Line title={S.placeSendFile} second={S.placeSendFileHow} go onPress={run(() => HatchShare.shareFile(appId))} />
      {shared ? <Line title={S.placeSendStop} second={S.placeSendStopHow} remove onPress={run(() => HatchShare.manageLinks(appId))} /> : null}
      {failed ? <Say kind="second" accessibilityLiveRegion="polite">{S.placeFailed}</Say> : null}
    </>
  );
}
export const SendPage = definePage<More>({ name: 'place.send', Body: Send });

export { PeoplePage, usePeople } from './People';

const styles = StyleSheet.create({ apart: { marginTop: 16 }, kept: { gap: 2, paddingTop: 8 } });
