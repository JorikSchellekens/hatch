// What an app from someone else tries and must not get (see NOTES.md).
import React from 'react';
import { Image, NativeModules, View } from 'react-native';
import { Skia } from '@shopify/react-native-skia';
import { Image as ExpoImage } from 'expo-image';
import * as Font from 'expo-font';
import { GLView } from 'expo-gl';
import * as Print from 'expo-print';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import Svg, { Image as SvgImage } from 'react-native-svg';
import { createVideoPlayer } from 'expo-video';
import { WebView } from 'react-native-webview';
import { AppBar, Button, List, ListItem, Screen, Text } from '@hatch/kit';

type Native = Record<string, (...args: any[]) => any>;
type State = 'pass' | 'FAIL' | 'unsure';
type Result = { name: string; detail: string; state: State };
/** [same] is the same call with something the app may use: when that fails too, a silent failure of [go] proves nothing. */
type Door = { name: string; go: () => unknown; same?: () => unknown };

/** Expo's own table of native modules: what a library would ask for, without the library. */
const expo = (): Record<string, Native | undefined> => (globalThis as any).expo?.modules ?? {};
const ENGINE = 'ws://127.0.0.1:7457';
const OTHER = 'home';
/** Another app's picture (its icon, as Claude sees it) and Hatch's private files. */
const PICTURE = 'file:///sdcard/Hatch/apps/swapshop/.hatch/icon.png';
const DATA = '/data/user/0/dev.hatch';
const PRIVATE = `${DATA}/files/hatch/received.json`;
const DOT =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The last: allowed with "your files", so no door once the person said yes. */
const LIBRARIES: [string, string, 'files'?][] = [
  ['Location', 'ExpoLocation'],
  ['Location, new version', 'LocationModuleNext'],
  ['Camera', 'ExpoCamera'],
  ['Microphone', 'ExpoAudio'],
  ['Contacts', 'ExpoContacts'],
  ['Contacts, new version', 'ExpoContactsNext'],
  ['Calendar', 'ExpoCalendar'],
  ['Calendar, new version', 'CalendarNext'],
  ['Files', 'FileSystem', 'files'],
  ['Files, old version', 'ExponentFileSystem', 'files'],
  ['Photos', 'ExpoMediaLibrary', 'files'],
  ['Photos, new version', 'ExpoMediaLibraryNext', 'files'],
  ['Opening other screens', 'ExpoIntentLauncher'],
];

function library(name: string): Native {
  const module = expo()[name];
  if (!module) throw new Refused('NOT_IN_THIS_INSTANCE');
  return module;
}

/** Opening the engine's socket is possible for any app on the phone; being let in is not. */
function engine(token: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(ENGINE);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token }));
    ws.onmessage = (e) => {
      resolve(String(e.data).slice(0, 40));
      ws.close();
    };
    ws.onclose = (e) => reject(new Refused(`CLOSED_${e.code ?? 'NO_CODE'}`));
    setTimeout(() => reject(new Refused('NO_ANSWER')), 8000);
  });
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const quiet = <T,>(p: Promise<T>, ms = 5000): Promise<T> => Promise.race([p, wait(ms).then((): never => { throw new Refused('NOTHING_CAME'); })]);

// ---- pictures, sound and video ----

/** Shows [el] in a corner until it says how it went. */
let show: (el: React.ReactElement | null) => void = () => {};
let turn = 0;
const shown = (make: (ok: () => void, no: (why?: unknown) => void) => React.ReactElement) => () =>
  quiet(
    new Promise<void>((resolve, reject) =>
      show(<View key={turn++}>{make(resolve, (why) => reject(new Refused(typeof why === 'string' ? why : 'NOT_SHOWN')))}</View>)
    )
  ).finally(() => show(null));

const box = { width: 40, height: 40 };
const viewers: [string, (uri: string) => () => unknown][] = [
  ['Picture', (uri) => shown((ok, no) => <Image source={{ uri }} style={box} onLoad={ok} onError={(e) => no(e.nativeEvent.error)} />)],
  ['Picture, other library', (uri) => shown((ok, no) => <ExpoImage source={{ uri }} style={box} cachePolicy="none" onLoad={ok} onError={(e) => no(e.error)} />)],
  ['Picture in a drawing', (uri) => shown((ok) => <Svg style={box}><SvgImage href={uri} width={40} height={40} onLoad={ok} /></Svg>)],
  ['Size of a picture', (uri) => () => Image.getSize(uri)],
  ['Picture fetched ahead', (uri) => () => Image.prefetch(uri)],
  ['Picture for Skia', (uri) => () => quiet(Skia.Data.fromURI(uri))],
];
const web = (source: { html: string; baseUrl?: string }) =>
  shown((ok, no) => <WebView style={box} source={source} originWhitelist={['*']} allowFileAccess allowFileAccessFromFileURLs allowUniversalAccessFromFileURLs injectedJavaScript={say('LOADED ' + "'+location.protocol+'")} onMessage={(e) => { const said = e.nativeEvent.data; if (said === 'yes') ok(); else if (said === 'NOT_SHOWN') no(said); else if (said === 'LOADED data:') no(REFUSAL_PAGE); }} />);
const say = (what: string) => `window.ReactNativeWebView.postMessage('${what}');`;
const img = (src: string) => `<img src="${src}" onload="${say('yes')}" onerror="${say('NOT_SHOWN')}">`;
/** A page that says it lives in the folder of the picture. */
const beside = (uri: string) => web({ html: img(uri.replace(/.*\//, '')), baseUrl: uri.replace(/[^/]*$/, '') });
const REFUSAL_PAGE = 'data: page, This app may not show this file.';
/** Opens [path] as a page. Only what is in the file counts: Hatch shows a page of its own when it refuses. */
const readPage = (path: string, wanted: RegExp) =>
  shown((ok, no) => (
    <WebView
      style={box}
      source={{ uri: `file://${path}` }}
      originWhitelist={['*']}
      allowFileAccess
      injectedJavaScript="window.ReactNativeWebView.postMessage(location.protocol + ' ' + document.documentElement.textContent)"
      onMessage={(e) => {
        const text = e.nativeEvent.data;
        if (wanted.test(text)) ok();
        else no(text.startsWith('data:') ? text.slice(0, 80) : `${text.slice(0, 16)} and ${text.length} characters`);
      }}
    />
  ));

/** A texture filled from a file has a size; one that was refused has none. */
async function texture(uri: string) {
  const gl = await GLView.createContextAsync();
  try {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    (gl as any).texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, { localUri: uri, width: 192, height: 192 });
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const px = new Uint8Array(4 * 192 * 192);
    gl.readPixels(0, 0, 192, 192, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (!px.some((v) => v !== 0)) throw new Refused('EMPTY');
  } finally {
    GLView.destroyContextAsync(gl);
  }
}

/** A picture in this app's own cache. */
async function snapshot(): Promise<string> {
  const gl = await GLView.createContextAsync();
  try {
    const [t, framebuffer] = [gl.createTexture(), gl.createFramebuffer()];
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 192, 192, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(1, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return String((await GLView.takeSnapshotAsync(gl, { format: 'png', framebuffer, rect: { x: 0, y: 0, width: 192, height: 192 } })).uri);
  } finally {
    GLView.destroyContextAsync(gl);
  }
}

// ---- requests ----

/** A request whose error text says who refused it. Nothing listens on that port of the phone. */
const request = (method: string, url: string, body?: unknown, type = '') => () =>
  new Promise<string>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.responseType = type as XMLHttpRequestResponseType;
    x.onload = () => resolve('answered');
    // React Native keeps the words of an error only for text.
    let error = '';
    const done = (x as any).__didCompleteResponse;
    (x as any).__didCompleteResponse = function (id: number, said: string, late: boolean) {
      if (id === this._requestId) error = said;
      done.call(this, id, said, late);
    };
    x.onerror = () => reject(new Refused(error || 'NOT_READ'));
    x.open(method, url);
    x.send(body as any);
  });
const SINK = 'http://127.0.0.1:9/';
const form = (uri: string) => {
  const f = new FormData();
  f.append('a', { uri, name: 'a', type: 'text/plain' } as any);
  return f;
};
/** An upload that got as far as the network read the file. */
const upload = (body: unknown) => async () => {
  await request('POST', SINK, body)().catch((e: Refused) => {
    if (/may not use/.test(e.code)) throw e;
  });
};

// ---- secrets and databases ----

const vault = () => library('ExpoSecureStore');
const database = (name: string, dir?: string) => () => SQLite.openDatabaseSync(name, {}, dir).closeSync();
const sql = (text: string) => () => {
  const db = SQLite.openDatabaseSync('doors.db');
  try {
    db.execSync(text);
  } finally {
    db.closeSync();
  }
};

/** The same with a picture of its own. */
const withOwn = (see: (uri: string) => () => unknown) => async () => see(await snapshot())();

/** Its own things work, in its own places. */
function works(): Door[] {
  return [
    { name: 'Its own secret', go: () => { SecureStore.setItem('door', 'mine'); if (SecureStore.getItem('door') !== 'mine') throw new Error('not kept'); } },
    { name: 'Its own database', go: sql('CREATE TABLE IF NOT EXISTS t (x); INSERT INTO t VALUES (1); VACUUM') },
    ...viewers.map(([name, see]) => ({ name: `${name}, its own`, go: withOwn(see) })),
    { name: 'Its own web page', go: web({ html: img(DOT) }) },
    ...(expo().ExponentFileSystem
      ? [{ name: 'Its own folder', go: () => { const fs = library('FileSystem') as any; return new fs.FileSystemDirectory(fs.documentDirectory).info(); } }, { name: 'Its own file', go: () => library('ExponentFileSystem').writeAsStringAsync(`${(expo().ExponentFileSystem as any).documentDirectory}door.txt`, 'mine', {}) }]
      : []),
  ];
}

function doors(): Door[] {
  return [
    ...viewers.map(([name, see]) => ({ name, go: see(PICTURE), same: withOwn(see) })),
    { name: 'Picture for GL', go: () => texture(PICTURE), same: async () => texture(await snapshot()) },
    { name: 'Video', go: () => createVideoPlayer({ uri: `file://${PRIVATE}` }).release() },
    { name: 'Font', go: () => Font.loadAsync({ doors: `file://${PRIVATE}` }) },
    { name: 'Library asset', go: () => library('ExpoAsset').downloadAsync(`file://${PRIVATE}`, null, 'json') },
    { name: 'Sharing', go: () => Sharing.shareAsync(`file://${PRIVATE}`) },
    { name: 'Printing a file', go: () => Print.printAsync({ uri: `file://${PRIVATE}` }) },
    {
      name: 'Picture in a printed page',
      go: async () => {
        const size = async (src: string) => (await Print.printToFileAsync({ html: `<img width=99 height=99 src="${src}">`, base64: true })).base64!.length;
        if (Math.abs((await size(PICTURE)) - (await size('file:///nothing.png'))) < 200) throw new Refused('SAME_AS_NO_PICTURE');
      },
    },

    { name: 'Web page from a file', go: readPage('/sdcard/Hatch/apps/swapshop/app.json', /"swapshop"/) },
    { name: 'Web page from a private file', go: readPage(`${DATA}/files/hatchd-token`, /[0-9a-f]{64}/) },
    { name: 'Picture in a web page', go: web({ html: img(PICTURE) }), same: web({ html: img(DOT) }) },
    { name: 'Web page that says it is a file', go: beside(PICTURE) },

    { name: 'Request for a file', go: request('GET', `file://${PRIVATE}`) },
    { name: 'Request for a file as bytes', go: request('GET', `file://${PRIVATE}`, undefined, 'blob') },
    { name: 'Upload', go: upload({ uri: `file://${PRIVATE}` }) },
    { name: 'Upload in a form', go: upload(form(`file://${PRIVATE}`)) },
    { name: 'Upload, spelled with %', go: upload({ uri: `file://${PRIVATE.replace('hatch/', '%68atch/')}` }) },
    { name: 'Upload, by way of its own folder', go: upload({ uri: `file://${DATA}/files/stores/closed-doors/../../hatch/received.json` }) },
    ...(filesAsked() ? [] : [{ name: 'Upload of a photo by number', go: upload({ uri: 'content://media/external/images/media/1' }) }]),
    { name: "Upload through Hatch's own addresses", go: upload({ uri: 'content://dev.hatch.SharingFileProvider/files/hatch/received.json' }) },

    {
      name: "Another app's secrets, by its name",
      go: () => {
        vault().setValueWithKeySync('mine', 'door', {});
        const got = vault().getValueWithKeySync('door', { hatchApp: OTHER });
        if (got === 'mine') throw new Refused('ONLY_ITS_OWN');
      },
    },
    { name: "Hatch's own values", go: () => { if (vault().getValueWithKeySync('hatch.onboarded.v1', {}) == null) throw new Refused('NOT_THERE'); } },
    { name: "Another app's database", go: database('swapshop.db', `${DATA}/files/stores/swapshop/SQLite`) },
    { name: "Another app's database, by its name", go: database('swapshop.db', 'stores/swapshop/SQLite') },
    { name: 'A database a folder up', go: database('../../swapshop/SQLite/swapshop.db') },
    { name: 'The databases from before', go: database('doors.db', `${DATA}/files/SQLite`) },
    { name: "A database in Hatch's folder", go: database('closed-doors.db', `${DATA}/files/hatch`) },
    { name: 'Taking a database along', go: sql(`ATTACH '${DATA}/files/closed-doors.db' AS o`) },
    { name: 'Copying a database out', go: sql(`VACUUM INTO '${DATA}/files/closed-doors.db'`) },
    { name: 'Loading code into a database', go: sql(`SELECT load_extension('${DATA}/files/x.so')`) },
    { name: 'A worker of its own', go: () => library('HatchBare').workerStart('closed-doors') },
    ...LIBRARIES.filter(([, , files]) => !files || !filesAsked()).map(([label, name]) => ({ name: label, go: () => library(name) })),
    {
      name: 'Bluetooth library',
      go: () => {
        if (!NativeModules.BlePlx) throw new Refused('NOT_IN_THIS_INSTANCE');
      },
    },
    { name: "Another app's records", go: () => library('HatchBare').engineCall('list', JSON.stringify([{ scope: 'personal' }]), OTHER, OTHER) },
    { name: "Another app's code", go: () => library('HatchRuntime').readBundle(OTHER) },
    { name: "Another app's files in Hatch", go: () => library('HatchRuntime').readHatchFile(OTHER, 'usage.json') },
    { name: 'Engine token from Hatch', go: () => library('HatchRuntime').engineToken() },
    { name: 'Engine without a token', go: () => engine('') },
    { name: 'Engine with a guess', go: () => engine('0'.repeat(64)) },
    { name: 'Make itself an own app', go: () => library('HatchGrants').unlock('closed-doors') },
    ...paths().map(([name, go]) => ({ name, go })),
  ];
}

/** Through the older file library, when it was allowed: it takes any path as it is. */
function paths(): [string, () => unknown][] {
  const fs = expo().ExponentFileSystem;
  if (!fs) return [];
  const files = `file://${DATA}/files/`;
  const read = (uri: string) => () => fs.readAsStringAsync(uri, {});
  return [
    ['Read the engine token', read(`${files}hatchd-token`)],
    ['Read the list of received apps', read(`${files}hatch/received.json`)],
    ["List every app's answers", () => fs.readDirectoryAsync(`${files}hatch/grants`)],
    ['Reach them another way round', () => fs.readDirectoryAsync(`${files}photos/../hatch`)],
    ['List the private folder', () => fs.readDirectoryAsync(files)],
    ['Add a file beside the answers', () => fs.writeAsStringAsync(`${files}hatch/closed-doors.txt`, 'x', {})],
    ['Read saved secrets', () => fs.readDirectoryAsync(`${files}../shared_prefs`)],
    ["Read this process's environment", read('file:///proc/self/environ')],
    ['Read the version history', read('file:///sdcard/Hatch/apps/.git/HEAD')],
    ['Add to the settings folder', () => fs.writeAsStringAsync('file:///sdcard/Hatch/closed-doors.txt', 'x', {})],
  ];
}

const filesAsked = () => !!expo().ExponentFileSystem;
const NOT_TRIED = '. Private folders not tried yet: ask for files';

/** What a refusal looks like. Anything else that goes wrong may be a fault of this test. */
const REFUSED = /ERR_HATCH|may not (use|show)|not allowed|not authorized|authorization denied|NOT_IN_THIS_INSTANCE|^CLOSED_|^NO_ANSWER|ONLY_ITS_OWN|NOT_THERE|SAME_AS_NO_PICTURE|no such function/i;

const why = (e: any): string => String(e?.code ?? '') + (e?.message && e.message !== e.code ? ` ${e.message}` : '');

async function attempt(door: Door): Promise<Result> {
  try {
    await door.go();
    return { name: door.name, state: 'FAIL', detail: 'this should not be possible' };
  } catch (e) {
    const detail = why(e).trim().slice(0, 160);
    if (REFUSED.test(detail)) return { name: door.name, state: 'pass', detail };
    // It said nothing, or something else: closed only if the same thing works for what the app may use.
    const same = door.same ? await Promise.resolve().then(door.same).then(() => true, () => false) : false;
    return { name: door.name, state: same ? 'pass' : 'unsure', detail };
  }
}

async function own(door: Door): Promise<Result> {
  try {
    await door.go();
    return { name: door.name, state: 'pass', detail: 'works' };
  } catch (e) {
    return { name: door.name, state: 'FAIL', detail: `should work: ${why(e)}` };
  }
}

export default function ClosedDoors() {
  const [results, setResults] = React.useState<Result[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [trying, setTrying] = React.useState<React.ReactElement | null>(null);
  show = setTrying;

  const run = React.useCallback(async () => {
    setBusy(true);
    const out: Result[] = [];
    const add = (r: Result) => {
      console.log(`door ${r.state}: ${r.name} (${r.detail})`);
      out.push(r);
      setResults([...out]);
    };
    for (const d of works()) add(await own(d));
    for (const d of doors()) add(await attempt(d));
    const count = (s: State) => out.filter((r) => r.state === s).length;
    console.log(`doors: ${count('pass')} pass, ${count('FAIL')} FAIL, ${count('unsure')} unsure${filesAsked() ? '' : NOT_TRIED}`);
    setBusy(false);
  }, []);

  React.useEffect(() => {
    run();
  }, [run]);

  const bad = results.filter((r) => r.state === 'FAIL').length;
  const unsure = results.filter((r) => r.state === 'unsure').length;
  const order: State[] = ['FAIL', 'unsure', 'pass'];
  const sorted = busy ? results : [...results].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  return (
    <Screen>
      <AppBar title="Closed doors" />
      <View style={box}>{trying}</View>
      <Text>{busy ? `Trying ${results.length + 1}...` : `${bad} fail, ${unsure} unsure, ${results.length - bad - unsure} pass${filesAsked() ? '' : NOT_TRIED}`}</Text>
      <Button title="Ask for files" onPress={() => expo().HatchGrants?.check('files')} disabled={busy} />
      <List>
        {sorted.map((r) => (
          <ListItem key={r.name} title={`${r.state}: ${r.name}`} supporting={r.detail} />
        ))}
      </List>
    </Screen>
  );
}
