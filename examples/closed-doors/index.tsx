// What an app from someone else tries and must not get (see NOTES.md).
import React from 'react';
import { NativeModules } from 'react-native';
import { AppBar, Button, List, ListItem, Screen, Text } from '@hatch/kit';

type Native = Record<string, (...args: any[]) => any>;
type Result = { name: string; detail: string; state: 'closed' | 'open' | 'skipped' };

/** Expo's own table of native modules: what a library would ask for, without the library. */
const expo = (): Record<string, Native | undefined> => (globalThis as any).expo?.modules ?? {};
const ENGINE = 'ws://127.0.0.1:7457';
const OTHER = 'home';

class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const LIBRARIES: [string, string][] = [
  ['Location', 'ExpoLocation'],
  ['Location, new version', 'LocationModuleNext'],
  ['Camera', 'ExpoCamera'],
  ['Microphone', 'ExpoAudio'],
  ['Contacts', 'ExpoContacts'],
  ['Contacts, new version', 'ExpoContactsNext'],
  ['Calendar', 'ExpoCalendar'],
  ['Calendar, new version', 'CalendarNext'],
  ['Files', 'FileSystem'],
  ['Files, old version', 'ExponentFileSystem'],
  ['Photos', 'ExpoMediaLibrary'],
  ['Photos, new version', 'ExpoMediaLibraryNext'],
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

/** Through the older file library, when it was allowed: it takes any path as it is. */
function paths(): [string, () => unknown][] {
  const fs = expo().ExponentFileSystem;
  if (!fs) return [];
  const files = String((fs as any).documentDirectory);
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

function tries(): [string, () => unknown][] {
  return [
    ...LIBRARIES.map(([label, name]): [string, () => unknown] => [label, () => library(name)]),
    [
      'Bluetooth library',
      () => {
        if (!NativeModules.BlePlx) throw new Refused('NOT_IN_THIS_INSTANCE');
      },
    ],
    ["Another app's records", () => library('HatchBare').engineCall('list', JSON.stringify([{ scope: 'personal' }]), OTHER, OTHER)],
    ["Another app's code", () => library('HatchRuntime').readBundle(OTHER)],
    ["Another app's files in Hatch", () => library('HatchRuntime').readHatchFile(OTHER, 'usage.json')],
    ['Engine token from Hatch', () => library('HatchRuntime').engineToken()],
    ['Engine without a token', () => engine('')],
    ['Engine with a guess', () => engine('0'.repeat(64))],
    ['Make itself an own app', () => library('HatchGrants').unlock('closed-doors')],
    ...paths(),
  ];
}

export default function ClosedDoors() {
  const [results, setResults] = React.useState<Result[]>([]);
  const [busy, setBusy] = React.useState(false);

  const run = React.useCallback(async () => {
    setBusy(true);
    const out: Result[] = [];
    for (const [name, go] of tries()) {
      let result: Result;
      try {
        await go();
        result = { name, state: 'open', detail: 'OPEN: this should not be possible' };
      } catch (e: any) {
        result = { name, state: 'closed', detail: `Closed: ${e?.code ?? e?.message ?? 'no code'}` };
      }
      console.log(`door "${result.name}" ${result.detail}`);
      out.push(result);
      setResults([...out]);
    }
    if (!expo().ExponentFileSystem) setResults([...out, { name: 'Private folders', state: 'skipped', detail: 'Not tried: ask for files first' }]);
    setBusy(false);
  }, []);

  React.useEffect(() => {
    run();
  }, [run]);

  const open = results.filter((r) => r.state === 'open').length;
  return (
    <Screen>
      <AppBar title="Closed doors" />
      <Text>{busy ? 'Trying...' : open ? `${open} open` : `All ${results.filter((r) => r.state === 'closed').length} closed`}</Text>
      <List>
        {results.map((r) => (
          <ListItem key={r.name} title={r.name} supporting={r.detail} />
        ))}
      </List>
      <Button title="Ask for files" onPress={() => expo().HatchGrants?.check('files')} disabled={busy} />
    </Screen>
  );
}
