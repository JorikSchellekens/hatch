#!/usr/bin/env node
// Off-device pictures of a mini-app (research, not shipped): bundles the app with
// react-native-web and stand-ins for native modules (shims/), opens it in
// chrome-headless-shell at a phone-sized viewport, takes the opening picture,
// then taps tabs or main buttons the way the phone's self-test does and takes a
// picture after each.
//
//   node research/premium/render/render.mjs <appDir> <outDir> [--taps 3] [--dark]
//
// Writes <outDir>/shot-<n>.png and report.json ({ok, shots:[{file, what}], taps, errors}),
// the same shape as the phone's self-test report (hatchd/src/selftest.mjs).
// Motion is frozen (reanimated stand-in) and Skia draws nothing: judge layout,
// type, colour and copy here, motion only on the phone.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const rootMods = path.join(repo, 'node_modules');
const ownMods = path.join(here, 'node_modules');

export const VIEWPORT = { width: 412, height: 892, deviceScaleFactor: 2 };

function chromePath() {
  const base = path.join(os.homedir(), '.cache/puppeteer/chrome-headless-shell');
  for (const v of fs.existsSync(base) ? fs.readdirSync(base).sort().reverse() : []) {
    const p = path.join(base, v, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
    if (fs.existsSync(p)) return p;
  }
  throw new Error('chrome-headless-shell not found under ~/.cache/puppeteer (npx @puppeteer/browsers install chrome-headless-shell@stable)');
}

export function ensureFonts() {
  const dir = path.join(here, 'fonts');
  if (fs.existsSync(path.join(dir, 'roboto-500.ttf'))) return;
  fs.mkdirSync(dir, { recursive: true });
  const css = execFileSync('curl', ['-sL', '-A', 'Mozilla/5.0', 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700']).toString();
  const blocks = css.split('@font-face').slice(1);
  for (const b of blocks) {
    const w = /font-weight:\s*(\d+)/.exec(b)?.[1];
    const u = /url\((https:[^)]+)\)/.exec(b)?.[1];
    if (w && u) execFileSync('curl', ['-sL', u, '-o', path.join(dir, `roboto-${w}.ttf`)]);
  }
}

const SHIM = (f) => path.join(here, 'shims', f);
const ALIAS = {
  'react-native': SHIM('rn.js'),
  'react-dom': path.join(ownMods, 'react-dom/index.js'),
  'react-dom/client': path.join(ownMods, 'react-dom/client.js'),
  react: path.join(rootMods, 'react/index.js'),
  'react/jsx-runtime': path.join(rootMods, 'react/jsx-runtime.js'),
  'react/jsx-dev-runtime': path.join(rootMods, 'react/jsx-runtime.js'),
  '@shopify/react-native-skia': SHIM('skia.js'),
  'react-native-reanimated': SHIM('reanimated.js'),
  'react-native-worklets': SHIM('worklets.js'),
  'react-native-gesture-handler': SHIM('gesture-handler.js'),
  expo: SHIM('expo.js'),
  'expo-linear-gradient': SHIM('linear-gradient.js'),
  'expo-blur': SHIM('blur.js'),
  'expo-image': SHIM('expo-image.js'),
  '@react-native-community/slider': SHIM('slider.js'),
  'expo-haptics': SHIM('expo-haptics.js'),
  hatch: SHIM('hatch.js'),
  '@react-native/assets-registry/registry': SHIM('assets-registry.js'),
  '@hatch/kit': path.join(here, 'kit-entry.ts'),
};

export async function build(appDir, outDir, { source = null, alias = {}, define = {} } = {}) {
  const esbuild = await import(path.join(rootMods, 'esbuild/lib/main.js'));
  const appId = path.basename(path.resolve(appDir));
  const entry = path.join(outDir, 'entry.tsx');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    entry,
    source ?? `globalThis.__HATCH_APP_ID = ${JSON.stringify(appId)};
import React from 'react';
import { AppRegistry, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HatchAppProvider, HatchBarProvider, ThemeProvider } from '@hatch/kit';
const App = require(${JSON.stringify(path.resolve(appDir, 'index.tsx'))}).default;
class Catch extends React.Component<any, any> {
  state = { error: null as any };
  static getDerivedStateFromError(error: any) { return { error }; }
  componentDidCatch(e: any) { (window as any).__renderError = String(e?.stack || e); }
  render() { return this.state.error ? null : this.props.children; }
}
function Root() {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: ${VIEWPORT.width}, height: ${VIEWPORT.height} }, insets: { top: 36, bottom: 24, left: 0, right: 0 } }}>
      <ThemeProvider>
        <HatchAppProvider appId={${JSON.stringify(appId)}}>
          <HatchBarProvider hidden={false}>
            <Catch><View style={{ flex: 1 }}><App /></View></Catch>
          </HatchBarProvider>
        </HatchAppProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
AppRegistry.registerComponent('app', () => Root);
AppRegistry.runApplication('app', { rootTag: document.getElementById('root') });
`
  );
  const shimPlugin = {
    name: 'hatch-web',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        const p = args.path;
        for (const [end, to] of Object.entries(alias)) if (p === end || (end.startsWith('/') && p.endsWith(end))) return { path: typeof to === 'function' ? to(args.importer) : to };
        if (ALIAS[p]) return { path: ALIAS[p] };
        if (p.startsWith('react-native/')) return { path: SHIM('any-module.js') };
        if (p.startsWith('@expo/vector-icons') && !p.includes('/build/vendor/')) return { path: SHIM('vector-icons.js') };
        if (p.startsWith('@react-native-vector-icons/') || p.startsWith('react-native-vector-icons/')) return { path: SHIM('vector-icons.js') };
        if (/^expo-[a-z-]+$/.test(p) || (/hatch-launcher$/.test(p) && !alias.expo) || p === 'react-native-ble-plx' || p === 'react-native-webview' || p === '@react-native-community/datetimepicker' || p === 'react-native-pager-view' || p === 'expo-modules-core')
          return { path: SHIM('any-module.js') };
        return null;
      });
    },
  };
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: path.join(outDir, 'bundle.js'),
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    jsx: 'automatic',
    logLevel: 'error',
    nodePaths: [ownMods, rootMods],
    mainFields: ['browser', 'module', 'main'],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    loader: { '.js': 'jsx', '.png': 'dataurl', '.ttf': 'file' },
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', global: 'window', 'process.env.EXPO_OS': '"web"', ...define },
    plugins: [shimPlugin],
  });
  const fonts = ['MaterialCommunityIcons', 'MaterialIcons', 'Ionicons', 'Feather']
    .map((f) => `@font-face{font-family:'${f}';src:url('/vi/${f}.ttf')}`)
    .join('');
  const roboto = [400, 500, 700].map((w) => `@font-face{font-family:'Roboto';font-weight:${w};src:url('/fonts/roboto-${w}.ttf')}`).join('');
  fs.writeFileSync(
    path.join(outDir, 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>${fonts}${roboto}html,body,#root{height:100%;margin:0}body{font-family:Roboto,sans-serif;-webkit-font-smoothing:antialiased}
#root{display:flex;flex-direction:column} *{font-family:inherit}</style></head>
<body><div id="root"></div><script>window.process={env:{NODE_ENV:'production'}};window.addEventListener('error',e=>{(window.__errors=window.__errors||[]).push(String(e.error&&e.error.stack||e.message))})</script><script src="bundle.js"></script></body></html>`
  );
}

export function serve(outDir) {
  const vi = path.join(rootMods, '@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts');
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = u.startsWith('/vi/') ? path.join(vi, u.slice(4)) : u.startsWith('/fonts/') ? path.join(here, 'fonts', u.slice(7)) : path.join(outDir, u === '/' ? 'index.html' : u);
    if (!fs.existsSync(f)) return res.writeHead(404).end();
    const type = f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.ttf') ? 'font/ttf' : f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }).end(fs.readFileSync(f));
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

let browserP = null;
export async function browser() {
  if (!browserP) {
    const puppeteer = (await import(path.join(ownMods, 'puppeteer-core/lib/puppeteer/puppeteer-core.js'))).default;
    browserP = puppeteer.launch({ executablePath: chromePath(), headless: 'shell', args: ['--no-first-run', '--font-render-hinting=none', '--hide-scrollbars'] });
  }
  return browserP;
}
export async function closeBrowser() {
  if (browserP) (await browserP).close().catch(() => {});
  browserP = null;
}

/** Renders an app; resolves the report. Never throws for app errors (they go in report.errors). */
export async function render(appDir, outDir, { taps = 3, dark = false } = {}) {
  ensureFonts();
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const report = { ok: true, width: VIEWPORT.width * VIEWPORT.deviceScaleFactor, height: VIEWPORT.height * VIEWPORT.deviceScaleFactor, density: VIEWPORT.deviceScaleFactor, shots: [], taps: [], errors: [] };
  try {
    await build(appDir, path.join(outDir, 'web'));
  } catch (e) {
    report.ok = false;
    report.errors.push({ error: `web build: ${String(e?.message || e).slice(0, 1500)}`, opening: true });
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
    return report;
  }
  const server = await serve(path.join(outDir, 'web'));
  const b = await browser();
  const page = await b.newPage();
  try {
    await page.setViewport(VIEWPORT);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
    page.on('pageerror', (e) => report.errors.push({ error: String(e?.message || e).slice(0, 500), afterTap: report.taps.length }));
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle0', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await new Promise((r) => setTimeout(r, 900));
    const renderErr = await page.evaluate(() => window.__renderError || null);
    if (renderErr) report.errors.push({ error: renderErr.slice(0, 800), opening: true });
    const shot = async (what) => {
      const file = path.join(outDir, `shot-${report.shots.length}.png`);
      await page.screenshot({ path: file });
      report.shots.push({ file, what });
    };
    await shot('opening screen');
    // The whole opening screen, scrolled content included, for side-by-side pages.
    const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll('div')].filter((d) => /auto|scroll/.test(getComputedStyle(d).overflowY)).map((d) => d.scrollHeight - d.clientHeight), 0));
    if (tall > 4) {
      await page.setViewport({ ...VIEWPORT, height: Math.min(VIEWPORT.height + tall, 2600) });
      await new Promise((r) => setTimeout(r, 300));
      report.full = path.join(outDir, 'full-0.png');
      await page.screenshot({ path: report.full });
      await page.setViewport(VIEWPORT);
      await new Promise((r) => setTimeout(r, 300));
    }
    // What to tap: tabs first (bottom tabs, segmented buttons), else the main buttons.
    const targets = await page.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
      };
      const label = (el) => (el.getAttribute('aria-label') || el.innerText || '').trim().split('\n')[0].slice(0, 40);
      const tabs = [...document.querySelectorAll('[role=tab]')].filter(vis);
      const sel = (el) => el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-checked') === 'true';
      let list = tabs.filter((t) => !sel(t)).map((t) => ({ label: label(t), kind: 'tab' }));
      if (!list.length) {
        const btns = [...document.querySelectorAll('[role=button],button')].filter(vis).filter((el) => label(el) && !/back|close|menu|more/i.test(label(el)));
        list = btns.map((el) => ({ label: label(el), kind: 'button' }));
      }
      const seen = new Set();
      return list.filter((t) => t.label && !seen.has(t.label) && seen.add(t.label));
    });
    for (const t of targets.slice(0, taps)) {
      const ok = await page.evaluate((t) => {
        const els = [...document.querySelectorAll(t.kind === 'tab' ? '[role=tab]' : '[role=button],button')];
        const el = els.find((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().split('\n')[0].slice(0, 40) === t.label);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
        return true;
      }, t);
      if (!ok) continue;
      report.taps.push({ label: t.label, kind: t.kind });
      await new Promise((r) => setTimeout(r, 500));
      await shot(`after tapping "${t.label}"`);
    }
    const errs = await page.evaluate(() => window.__errors || []);
    for (const e of errs) if (!report.errors.some((x) => x.error === e.slice(0, 500))) report.errors.push({ error: e.slice(0, 500) });
  } catch (e) {
    report.errors.push({ error: `renderer: ${String(e?.message || e).slice(0, 500)}` });
  } finally {
    await page.close().catch(() => {});
    server.close();
  }
  report.ok = !report.errors.length;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [appDir, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const ti = process.argv.indexOf('--taps');
  const r = await render(appDir, outDir, { taps: ti > 0 ? Number(process.argv[ti + 1]) : 3, dark: process.argv.includes('--dark') });
  await closeBrowser();
  console.log(JSON.stringify({ ok: r.ok, shots: r.shots.length, taps: r.taps.map((t) => t.label), errors: r.errors.map((e) => e.error.slice(0, 300)) }, null, 1));
}
