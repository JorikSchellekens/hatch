// Settings (SPEC 3.5): held wallpaper, and the sheet rises just high enough for how home looks. Home stands clear above
// it and is the preview. Pulled further: how Hatch works, one line each, one level deep.
import React from 'react';
import { AppState, Image, PixelRatio, Pressable, StyleSheet, View } from 'react-native';
import { useAnimatedReaction, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon } from '@hatch/kit';
import HatchLauncher from '../../../../modules/hatch-launcher';
import { homeLookStore, homeQuiet, iconSizing, setHomeUp } from '../../../../packages/kit/src/homeLook';
import { useThemeOverrides } from '../../../../packages/kit/src/theme';
import { setLook } from '../../engine/client';
import { useEngine } from '../../engine/useEngine';
import { toImage } from '../../glass/copies';
import { glassFrosting } from '../../glass/stage';
import { useHatchUi } from '../../ui/useHatchUi';
import { useSheetInk } from '../ink';
import { closePage, deeper, definePage, openPage } from '../page';
import { First } from '../PageSlot';
import { Line, Say, SwitchLine } from '../parts';
import { homeUp, sheetMotion } from '../state';
import { backup, useBackupNow } from './backup';
import { Segment, Slider } from './controls';
import home, { useHomeLook } from './home';
import { about, android, autos, claude, claudeNow, may, readAutos, readMay } from './hatch';
import { writeUi } from './look';
import { friends, inUse, phones, readPhones, readServer } from './people';
import { host, useRead } from './use';
import { GLASS, ICON, atGlass, atSize, glassAt, sizeAt } from './values';
import { W } from './words';

const MODES = ['auto', 'light', 'dark'] as const;
/** The last picture of the wallpaper: settings open with it, and keep it when one reading fails. */
let lastWall: string | null = null;
/** The wallpaper there is, and Android's own way to another: its picker has the person's pictures and asks nothing of Hatch. */
function Wallpaper() {
  const { ink, quiet } = useSheetInk();
  const [now, setNow] = React.useState(lastWall);
  /** Android has no picture of it (it moves): no empty place for one. */
  const [none, setNone] = React.useState(false);
  React.useEffect(() => {
    let gone = false;
    const read = () =>
      void HatchLauncher?.wallpaperPicture?.(Math.round(84 * PixelRatio.get())).then(({ picture, state }) => {
        const image = picture && toImage(picture);
        if (image) lastWall = `data:image/png;base64,${image.encodeToBase64()}`;
        else if (state === 'live' || state === 'noAccess') lastWall = null;
        image?.dispose();
        if (gone) return;
        setNow(lastWall);
        setNone(!lastWall);
      }, () => gone || setNone(!lastWall));
    read();
    const subs = [HatchLauncher?.addListener('onColorsChanged', read), AppState.addEventListener('change', (s) => s === 'active' && read())];
    return () => {
      gone = true;
      subs.forEach((s) => s?.remove());
    };
  }, []);
  const pick = () => (closePage(), void host().wallpaper.openPicker());
  return (
    <View style={styles.walls}>
      {now || !none ? (
        <View accessible accessibilityRole="image" accessibilityLabel={W.wallpaperNow} style={[styles.ring, { borderColor: ink }]}>
          {now ? <Image source={{ uri: now }} style={styles.wall} /> : <View style={[styles.wall, { backgroundColor: quiet }]} />}
        </View>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={W.wallpaper} onPress={pick} style={({ pressed }) => [styles.choose, { backgroundColor: quiet, opacity: pressed ? 0.72 : 1 }]}>
        <Icon name="image-outline" size={24} color={ink as never} />
        <Say kind="row">{W.wallpaper}</Say>
      </Pressable>
    </View>
  );
}

function Look() {
  const look = useHomeLook();
  const { bar } = useHatchUi();
  const { mode = 'auto' } = useThemeOverrides();
  // The words follow at once; the engine writes it down and every app takes it from there.
  const [asked, setAsked] = React.useState<(typeof MODES)[number] | null>(null);
  const [refused, setRefused] = React.useState(false);
  React.useEffect(() => setAsked(null), [mode]);
  const pick = (i: number) => {
    setAsked(MODES[i]);
    setRefused(false);
    void setLook({ mode: MODES[i] }).then((ok) => !ok && (setAsked(null), setRefused(true)));
  };
  const size = (look?.values.iconSize ?? ICON.size) / ICON.size;
  const at = useSharedValue(atSize(size));
  const sizing = iconSizing();
  useAnimatedReaction(() => at.value, (k, was) => {
    if (was !== null && k !== was) sizing.value = sizeAt(k) / size;
  }, [size]);
  const glass = useSharedValue(atGlass(bar));
  const frosting = glassFrosting();
  useAnimatedReaction(() => glass.value, (v, was) => {
    if (was !== null && v !== was) frosting.value = v / GLASS.words[1];
  });
  return (
    <>
      <Wallpaper />
      {look ? (
        <Slider title={W.size} at={at} words={W.sizes} limits={SIZES} stick={atSize(1)} onEnd={(k) => look.onChange({ iconSize: Math.round(ICON.size * sizeAt(k)) })} />
      ) : null}
      <Slider title={W.glass} at={glass} words={W.glasses} limits={GLASS.words} onEnd={(v) => void writeUi(glassAt(v))} />
      <Segment title={W.look} words={W.looks} at={MODES.indexOf((asked ?? mode) as 'auto')} onPick={pick} />
      {refused ? <Say kind="second" soft accessibilityLiveRegion="polite">{W.notNow}</Say> : null}
    </>
  );
}
const SIZES = [atSize(ICON.words[0]), atSize(ICON.words[1])] as const;

function Body() {
  const look = useHomeLook();
  const { vibration } = useHatchUi();
  const now = useEngine();
  const [improve, , setImprove] = useRead<boolean | null>(() => host().miniApps.improveOvernight(), null);
  const [rules] = useRead<Awaited<ReturnType<typeof readAutos>> | null>(readAutos, null);
  const [allowed] = useRead<Record<string, boolean> | null>(readMay, null);
  const [others] = useRead<number | null>(async () => (await readPhones()).filter((d) => !d.me).length, null);
  const [server] = useRead<Awaited<ReturnType<typeof readServer>> | null>(readServer, null);
  const saved = useBackupNow();
  React.useEffect(() => {
    homeQuiet().value = withTiming(1, { duration: 220 });
    return () => void (homeQuiet().value = withTiming(0, { duration: 220 }));
  }, []);
  const yes = (all: boolean[]) => all.filter(Boolean).length;
  return (
    <>
      <First>
        <Look />
        {look ? <SwitchLine title={W.names} on={look.values.names} onChange={(names) => look.onChange({ names })} /> : null}
      </First>
      <SwitchLine title={W.vibration} on={vibration} onChange={(on) => void writeUi({ vibration: on })} />
      {improve !== null ? <SwitchLine title={W.improve} second={W.improveBody} on={improve} onChange={(on) => (setImprove(on), void host().miniApps.setImproveOvernight(on).then(setImprove, () => setImprove(!on)))} /> : null}
      {look ? <Line title={W.home} second={W.homeBody} go onPress={() => deeper(home, {})} /> : null}
      <Line title={W.autos} value={rules && W.some(yes(rules.map((r) => r.on)), rules.length)} go onPress={() => deeper(autos, {})} />
      {saved ? <Line title={W.backup} value={saved} go onPress={() => deeper(backup, {})} /> : null}
      <Line title={W.phones} value={others === null ? null : others ? W.more(others) : W.one} go onPress={() => deeper(phones, {})} />
      <Line title={W.friends} value={server && (inUse(server) ? (server.connected ? W.connected : W.on) : W.off)} go onPress={() => deeper(friends, {})} />
      <Line title={W.may} value={allowed && W.granted(yes(Object.values(allowed)), Object.keys(allowed).length)} go onPress={() => deeper(may, {})} />
      <Line title={W.android} second={W.androidBody} go onPress={() => deeper(android, {})} />
      <Line title={W.claude} value={claudeNow(now)} go onPress={() => deeper(claude, {})} />
      <Line title={W.about} go onPress={() => deeper(about, {})} />
    </>
  );
}

export const settings = definePage<object>({ name: 'settings', overHome: true, Body });
/** Home opens this when its wallpaper is held (kit homeLook). */
export const openSettings = () => openPage(settings, {});
homeLookStore.setHost(openSettings);
setHomeUp(() => homeUp(sheetMotion()));

const styles = StyleSheet.create({
  walls: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 2, paddingBottom: 10 },
  ring: { borderWidth: 2, borderRadius: 18, padding: 2, margin: -4, marginRight: 0 },
  wall: { width: 52, height: 84, borderRadius: 14 },
  choose: { flex: 1, height: 84, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
});
