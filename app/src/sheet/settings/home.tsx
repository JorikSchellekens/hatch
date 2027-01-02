// Everything about home that is not on the first page. Home does the setting (kit HomeLook) and shows it.
import React from 'react';
import { PermissionsAndroid } from 'react-native';
import { Icon } from '@hatch/kit';
import { homeLookStore } from '../../../../packages/kit/src/homeLook';
import { HatchShare } from '../../../../modules/hatch-runtime/sharing';
import { useSheetInk } from '../ink';
import { closePage, definePage } from '../page';
import { Do, Group, Head, Line, SwitchLine } from '../parts';
import { Segment } from './controls';
import { host, safe, useRead } from './use';
import { W } from './words';

export const useHomeLook = () => React.useSyncExternalStore(homeLookStore.subscribe, homeLookStore.get);

/** One of a few, the chosen one with a tick. */
function Pick({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) {
  const { ink } = useSheetInk();
  return <Line title={title} role="radio" checked={on} onPress={onPress} end={on ? <Icon name="check" size={22} color={ink as never} /> : null} />;
}

function Body() {
  const home = useHomeLook();
  const [packs] = useRead(() => host().iconPacks.list(), []);
  const [lock] = useRead(() => host().system.hasAccessibility(), false);
  const [refused, setRefused] = React.useState(false);
  if (!home) return <Head title={W.home} />;
  const { values: v, onChange, hidden, onShow, onWidgets } = home;
  // The only place Hatch asks for the calendar for itself: the person just turned it on.
  const next = async (on: boolean) => {
    const yes = !on || (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALENDAR).catch(() => null)) === PermissionsAndroid.RESULTS.GRANTED;
    setRefused(!yes);
    if (yes) onChange({ nextEvent: on });
  };
  return (
    <>
      <Head title={W.home} />
      <Line title={W.widgets} go onPress={() => (closePage(), onWidgets())} />
      <SwitchLine title={W.date} on={v.date} onChange={(date) => onChange({ date })} />
      <SwitchLine title={W.event} second={refused ? W.eventRefused : W.eventBody} on={v.nextEvent} onChange={(on) => void next(on)} />
      <SwitchLine title={W.addNew} on={v.addNewApps} onChange={(addNewApps) => onChange({ addNewApps })} />
      <SwitchLine title={W.lock} second={lock ? undefined : W.lockBody} on={lock} onChange={() => void safe(() => host().system.openAccessibilitySettings(), false)} />
      <Group title={W.grid}>
        <Segment title={W.grid} words={W.grids} at={v.columns === 5 ? 1 : 0} onPick={(i) => onChange({ columns: 4 + i, rows: 5 + i })} />
      </Group>
      <Group title={W.shape}>
        {Object.keys(W.shapes).map((shape) => (
          <Pick key={shape} title={W.shapes[shape]} on={v.shape === shape} onPress={() => onChange({ shape })} />
        ))}
        <SwitchLine title={W.themed} on={v.themedIcons} onChange={(themedIcons) => onChange({ themedIcons })} />
      </Group>
      {packs.length ? (
        <Group title={W.pack}>
          <Pick title={W.packNone} on={!v.iconPack} onPress={() => onChange({ iconPack: null })} />
          {packs.map((p) => (
            <Pick key={p.package} title={p.label} on={v.iconPack === p.package} onPress={() => onChange({ iconPack: p.package })} />
          ))}
        </Group>
      ) : null}
      {hidden.length ? (
        <Group title={W.hidden}>
          {hidden.map((a) => (
            <Line key={a.key} title={a.label} end={<Do small quiet word={W.show} onPress={() => onShow(a.key)} />} />
          ))}
        </Group>
      ) : null}
      <Group>
        <Line title={W.share} second={W.shareBody} go onPress={() => void HatchShare.shareLink('home').catch(() => {})} />
        <Line title={W.shareFile} go onPress={() => void HatchShare.shareFile('home').catch(() => {})} />
      </Group>
    </>
  );
}
export default definePage<object>({ name: 'set.home', Body });
