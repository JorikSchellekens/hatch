// The stage both runners share: the real home and bar, bundled over fake natives, opened in
// headless Chrome as a phone. screens.mjs takes stills; motion.mjs steps time by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, browser, closeBrowser, ensureFonts, serve, VIEWPORT } from '../render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
/** HATCH_SRC: draw another checkout (before and after with one stage). */
const repo = path.resolve(process.env.HATCH_SRC || path.resolve(here, '../../../..'));
const S = (f) => path.join(here, f);
const WALLS = {
  dusk: 'radial-gradient(120% 60% at 20% 10%, #f3b48a 0%, transparent 60%), radial-gradient(90% 60% at 90% 35%, #b4607a 0%, transparent 70%), linear-gradient(180deg, #4a4a78 0%, #27365c 55%, #101a33 100%)',
  pale: 'radial-gradient(90% 50% at 70% 20%, #ffffff 0%, transparent 70%), linear-gradient(180deg, #e8ecef 0%, #f3f0ea 50%, #dfe7ea 100%)',
  black: '#000',
};
/** The glass study's photographs, 0 to 5: scene.photo. 6 is made here: almost black, 7 almost white. */
const PHOTOS = path.resolve(here, '../../../../design/next/glass/frost/wallpapers');
async function miniIcons() {
  const g = await import(pathToFileURL(path.join(repo, 'hatchd/src/glyph.mjs')).href);
  const out = {};
  for (const id of ['swapshop', 'automations', 'trip-split', 'shopping-list', 'chores', 'group-chat']) {
    const dir = [path.join(repo, 'apps-default', id), path.join(repo, 'examples', id)].find((d) => fs.existsSync(d));
    const app = JSON.parse(fs.readFileSync(path.join(dir, 'app.json'), 'utf8'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-stage-icon-'));
    let icon = null;
    try {
      for (const f of ['icon.svg', 'app.json']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
      await g.refreshGlyph(tmp, tmp, 'lens');
      const f = path.join(tmp, '.hatch/icon.png');
      if (fs.existsSync(f)) icon = `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    out[id] = { app, icon };
  }
  return out;
}

export async function openStage({ motion = false } = {}) {
const version = /HATCHD_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(repo, 'app/src/engine/client.ts'), 'utf8'))[1];
const R = (p) => JSON.stringify(path.join(repo, p));
const glass = fs.existsSync(path.join(repo, 'app/src/glass/GlassStage.tsx'));
const source = `
import MCI from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
(globalThis as any).__MCI = MCI; (globalThis as any).__HATCH_APP_ID = 'home';
import './setup';
import React from 'react';
import { AppRegistry, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HatchAppProvider, HatchBarProvider } from '@hatch/kit';
import Home from ${JSON.stringify(path.resolve(repo, process.env.HOME_APP || 'apps-default/home', 'index.tsx'))};
import HatchBar from ${R('app/src/bar/HatchBar.tsx')};
import LiveTheme from ${R('app/src/home/LiveTheme.tsx')};
import KeyboardRoom from ${R('app/src/runtime/KeyboardRoom.tsx')};
import * as engine from ${R('app/src/engine/client.ts')};
import { homeOver } from ${R('packages/kit/src/homeOver.tsx')};
import { emit } from ${R('app/src/runtime/bus.ts')};
import { hatchEngine } from ${R('app/src/onboarding/engineStatus.ts')};
import FirstRun from ${R('app/src/onboarding/FirstRun.tsx')};
import SetupScreen from ${R('app/src/onboarding/SetupScreen.tsx')};
import HomeCards from ${R('app/src/onboarding/HomeCards.tsx')};
import EngineSetup from ${R('app/src/engine/EngineSetup.tsx')};
import Rescue from ${R('app/src/rescue/Rescue.tsx')};
import GettingFixed from ${R('app/src/fixing/GettingFixed.tsx')};
import SafeHome, { SafeMenu } from ${R('app/src/home/SafeHome.tsx')};
import BubbleSheet from ${R('app/src/bubble/BubbleSheet.tsx')};
import Automations from ${R('apps-default/automations/index.tsx')};
import * as Kit from './kitStates';
import ScreenStatusBar from ${R('app/src/ui/ScreenStatusBar.tsx')};
${glass ? `import GlassStage from ${R('app/src/glass/GlassStage.tsx')};
import { getHomeLayer } from ${R('modules/hatch-launcher/index.ts')};
import HomeSheet from ${R('app/src/sheet/HomeSheet.tsx')};
import { PLAIN_AIR, usePlain } from ${R('app/src/sheet/PlainList.tsx')};
import SheetArea from ${R('app/src/sheet/SheetArea.tsx')};
import OverBlur from ${R('app/src/sheet/over/OverBlur.tsx')};
import HomeOver from ${R('app/src/sheet/over/HomeOver.tsx')};
import { OnSheet } from ${R('app/src/sheet/ink.tsx')};
import * as sheet from ${R('app/src/sheet/state.ts')};
import { load as loadGlass } from ${JSON.stringify(S('skia-glass.js'))};` : 'const GlassStage: any = null, HomeSheet: any = () => null, PLAIN_AIR = 0, usePlain = () => false, OverBlur: any = () => null, HomeOver: any = () => null, SheetArea: any = View, OnSheet: any = React.Fragment, sheet: any = null, getHomeLayer = () => View, loadGlass = async () => {};'}
(window as any).__bus = emit; (window as any).__over = homeOver; (window as any).__sheet = sheet;
engine.connect();
engine.appVisible('home', true);
if ((globalThis as any).__SCENE.view === 'app') setTimeout(() => engine.appVisible('trip-split', true), 100);
const fill = { flex: 1 } as const;
const scene = (globalThis as any).__SCENE;
const nop = () => {};
const safe = { undoTo: 'c2', busy: false, undo: nop, fix: nop, reset: nop, rescue: nop, ...scene.safe } as any;
const fixing = { appId: 'home', name: 'Home', state: 'fixing', why: null, status: null, requestId: 'r', attempts: 1, canGoBack: true, resetsAt: null, commit: null, ...scene.fixing } as any;
/** Screens other than home and the bar: scene.view names one. */
const VIEWS: Record<string, () => React.ReactElement> = {
  // The first run, and home once it is over (Grid.tsx and HomeHost.tsx do this on a phone).
  first: () => <First />,
  signin: () => <FirstRun signInOnly onFinish={nop} />,
  may: () => <SetupScreen onClose={nop} onSignIn={nop} />,
  setup: () => <LiveTheme><EngineSetup onDone={nop} onSkip={nop} /></LiveTheme>,
  rescue: () => <Rescue />,
  fixing: () => <GettingFixed item={fixing} target={scene.target ?? 'home'} name={fixing.name} onClose={nop} onShippedHome={nop} />,
  safe: () => <LiveTheme><HatchBarProvider hidden={false}><SafeHome reason={scene.reason ?? 'crashes'} error={null} actions={safe} hasAccess={scene.reason !== 'noAccess'} /></HatchBarProvider></LiveTheme>,
  safemenu: () => <LiveTheme><SafeMenu open onClose={nop} actions={safe} /></LiveTheme>,
  bubble: () => <BubbleSheet pkg="com.google.android.apps.maps" name={scene.appName ?? 'Maps'} mode={scene.mode} />,
  // An app with a field at its bottom, under the real bar, as MiniAppHost puts them.
  field: () => <LiveTheme><HatchAppProvider appId="field"><HatchBarProvider hidden={false}><KeyboardRoom appId="field"><Kit.FieldAtBottom /></KeyboardRoom></HatchBarProvider></HatchAppProvider><HatchBar appId="field" name="Field" /></LiveTheme>,
  app: () => <LiveTheme><HatchAppProvider appId="trip-split"><HatchBarProvider hidden={false}><ScreenStatusBar /><KeyboardRoom appId="trip-split"><Kit.TripSplit /></KeyboardRoom></HatchBarProvider></HatchAppProvider><HatchBar appId="trip-split" name="Trip Split" /></LiveTheme>,
  automations: () => <LiveTheme><HatchAppProvider appId="automations"><HatchBarProvider hidden={false}><ScreenStatusBar /><Automations /></HatchBarProvider></HatchAppProvider></LiveTheme>,
  kit: () => <LiveTheme><HatchAppProvider appId="kit"><HatchBarProvider hidden={false}><ScreenStatusBar />{React.createElement((Kit as any)[scene.part])}</HatchBarProvider></HatchAppProvider></LiveTheme>,
};
void hatchEngine.status();
const Layer: any = getHomeLayer();
const layer = React.createRef<any>();
const HomeScreen = () => (
  <LiveTheme>
    <SheetArea><View style={fill}><HatchAppProvider appId="home"><HatchBarProvider hidden={false} room={10 + Math.round(56 + 20 * ((scene.fontScale ?? 1) - 1)) + (usePlain() ? PLAIN_AIR : 0)}><Layer ref={layer} style={fill}><Home /></Layer></HatchBarProvider></HatchAppProvider></View>
    {scene.cards || scene.view ? <HomeCards /> : null}</SheetArea>
    <OverBlur />
    {scene.material ? <GlassStage layer={layer} /> : null}
    <OnSheet><HomeSheet /><HatchBar appId={null} onHomeOptions={() => true} /></OnSheet>
    <HatchAppProvider appId="home"><OnSheet><HomeOver /></OnSheet></HatchAppProvider>
  </LiveTheme>
);
function First() {
  const [over, setOver] = React.useState(false);
  return over ? <HomeScreen /> : <FirstRun onFinish={() => setOver(true)} />;
}
AppRegistry.registerComponent('app', () => () => <SafeAreaProvider>{scene.view ? VIEWS[scene.view]() : <HomeScreen />}</SafeAreaProvider>);
void (scene.material ? loadGlass() : Promise.resolve()).then(() => AppRegistry.runApplication('app', { rootTag: document.getElementById('root') }));
`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-stage-'));
ensureFonts();
fs.writeFileSync(path.join(work, 'setup.js'), `globalThis.__VERSION=${JSON.stringify(version)};globalThis.__UI=${fs.readFileSync(path.resolve(repo, process.env.HOME_UI || 'apps-default/home/ui.json'), 'utf8')};globalThis.__MINIS=${JSON.stringify(await miniIcons())};require(${JSON.stringify(S('natives.js'))});`);
fs.writeFileSync(path.join(work, 'kitStates.tsx'), fs.readFileSync(S('kitStates.tsx'), 'utf8').replace("'../../../../packages/", `'${repo}/packages/`));
await build(here, work, {
  source,
  define: { 'process.env.EXPO_PUBLIC_HATCH_TEST': '"1"' },
  alias: { expo: S('expo.js'), 'react-native': (from) => S(from.includes('/apps-default/') ? 'rn-app.js' : 'rn.js'), 'react-native-reanimated': S(motion ? 'motion-rea.js' : 'reanimated.js'), '@shopify/react-native-skia': (from) => S(from.includes('/app/src/glass/') ? 'skia-glass.js' : 'skia.js'), 'react-native-gesture-handler': S(motion ? 'motion-gesture.js' : 'gesture-handler.js'), 'expo-file-system': S('files.js'), 'expo-secure-store': S('secure-store.js'), 'expo-battery': S('battery.js'), 'expo-image-picker': S('image-picker.js'), 'react-native-safe-area-context': S('safe-area.js'), './SafeAreaProviderCompat': S('paper-wrapper.js'), hatch: S('hatch.js'), '@hatch/kit': path.join(repo, 'packages/kit/src/index.ts') },
});
if (glass) {
  for (const f of ['canvaskit.js', 'canvaskit.wasm']) fs.copyFileSync(path.resolve(here, '../../../../node_modules/canvaskit-wasm/bin', f), path.join(work, f));
  for (const f of fs.readdirSync(PHOTOS).filter((f) => f.endsWith('.jpg'))) fs.copyFileSync(path.join(PHOTOS, f), path.join(work, f));
}
const screens = path.resolve(here, '../../../../site/assets/real/screens');
for (const f of fs.readdirSync(screens)) fs.copyFileSync(path.join(screens, f), path.join(work, `snap-${f}`));
const server = await serve(work);
const b = await browser();
if (glass) {
  const p = await b.newPage();
  await p.setViewport({ width: 740, height: 1400 });
  const stars = Array.from({ length: 90 }, (_, i) => `radial-gradient(circle at ${(i * 61) % 100}% ${(i * i * 7) % 70}%, #ffffff${i % 3 ? '66' : 'cc'} 1px, #0000 2px)`).join();
  for (const [n, css] of [[6, `${stars},radial-gradient(90% 30% at 70% 88%, #24344f, #0000),radial-gradient(60% 22% at 20% 62%, #1c1230, #0000),#030406`], [7, 'radial-gradient(70% 30% at 70% 20%, #fff, #0000),linear-gradient(165deg, #0000 58%, #d6e2ee 58.5%, #f2f6fa 80%),linear-gradient(#e6eef6, #fbf4ec)']]) {
    await p.setContent(`<body style="margin:0;height:1400px;background:${css}">`);
    await p.screenshot({ path: path.join(work, `${n}.jpg`), quality: 95 });
  }
  await p.close();
}
const problems = [];
/** A scene on a fresh page; `before` runs in the page before anything else. */
async function open(id, scene, dark, before) {
    const page = await b.newPage();
    await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true });
    page.on('pageerror', (e) => problems.push(`${id}: ${String(e?.stack || e).slice(0, 400)}`));
    page.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && problems.push(`${id}: console ${m.text().slice(0, 400)}`));
    if (before) await page.evaluateOnNewDocument(before);
    await page.setViewport(VIEWPORT);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
    if (scene.material) {
      // Home alone, see-through: everything that is not inside its layer is hidden for one picture.
      await page.exposeFunction('__shootHome', () => page.screenshot({ omitBackground: true, encoding: 'base64' }));
    }
    const { do: _act, wall = 'dusk', font = 1, ...rest } = scene;
    await page.evaluateOnNewDocument((wall, font) => {
      document.addEventListener('DOMContentLoaded', () => {
        document.body.style.background = wall;
        // The browser's own focus ring; Android draws none in a text field.
        document.head.insertAdjacentHTML('beforeend', '<style>input,textarea,[tabindex]{outline:none!important}*{user-select:none}div[dir]:not([style*=Icons]){font-family:Roboto}</style>');
        const bar = document.createElement('div');
        bar.style.cssText = 'position:fixed;z-index:99999;left:0;right:0;top:0;height:36px;display:flex;align-items:center;justify-content:space-between;padding:0 22px;box-sizing:border-box;font:500 14px Roboto;pointer-events:none';
        bar.innerHTML = '<span>9:41</span><span style="display:flex;gap:6px;align-items:center"><svg width="16" height="12"><path d="M0 12L16 0V12Z" fill="currentColor"/></svg><svg width="22" height="12"><rect x=".5" y=".5" width="19" height="11" rx="3" fill="none" stroke="currentColor"/><rect x="2" y="2" width="13" height="8" rx="1.5" fill="currentColor"/></svg></span>';
        document.body.append(bar);
        // Nothing set: Hatch's window theme leaves Android's default, light icons.
        window.__drawStatus = () => { bar.style.color = window.__barStyle === 'dark-content' ? '#0B0B0D' : '#fff'; };
        window.__drawStatus();
        // Paper's labels name no font; Android's is Roboto.
        setInterval(() => document.querySelectorAll('body div,body span').forEach((e) => { if (/Times|sans-serif-/.test(getComputedStyle(e).fontFamily)) e.style.fontFamily = 'Roboto'; }), 100);
        if (font !== 1) {
          const grow = () => document.querySelectorAll('body > div:not([style*="99999"]) *').forEach((e) => {
            if (e.__grown || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || /Icons|Ionicons|Feather/.test(getComputedStyle(e).fontFamily)) return;
            const c = getComputedStyle(e); e.__grown = true;
            const lh = parseFloat(c.lineHeight); const by = Math.min(font, Number(e.closest('[data-most]')?.dataset.most ?? font)); e.style.fontSize = `${parseFloat(c.fontSize) * by}px`; if (lh) e.style.lineHeight = `${lh * by}px`;
          });
          setInterval(grow, 50);
        }
      });
    }, 'photo' in scene ? `url(/${scene.photo}.jpg) 0 0/cover` : WALLS[wall], font);
    await page.goto(`http://127.0.0.1:${server.address().port}/#${encodeURIComponent(JSON.stringify({ ...rest, fontScale: font }))}`, { waitUntil: scene.material ? 'load' : 'networkidle0', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    return page;
}
async function close() {
  await closeBrowser();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
}
return { open, close, problems };
}
