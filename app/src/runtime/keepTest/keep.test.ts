import { beforeEach, describe, expect, test } from 'bun:test';
import { bundle, mount, native, React, settle, text, views } from './fabric';

const { Keeper, KeepPlace, keptReact, keptObject, noteKey, useKept } = await import('../../../../packages/kit/src/keep');
const jsxRuntime = await import('react/jsx-runtime');

/** What the app did, outside its screen. */
let log: string[] = [];
let outside: any;
const live = new Set<string>();

/** A host view with something of its own to keep (the scroll offset of a list). */
function Scroller(props: any) {
  const kept = useKept<number>('scroll', (v) => log.push(`late ${v}`));
  outside.scroll = kept;
  return React.createElement('Scroll', { start: kept.value ?? 0 }, props.children);
}
/** A library hook with a place in React's list. */
const useLibrary = (x: string) => React.useState(x)[0];

class Boundary extends React.Component<any> {
  state = { e: null as any };
  static getDerivedStateFromError = (e: any) => ({ e });
  componentDidCatch(e: any) {
    log.push(`crash ${e.message}`);
  }
  render() {
    return this.state.e ? null : this.props.children;
  }
}

function phone() {
  const keeper = new Keeper();
  const s = mount();
  let epoch = 0;
  let shown: any;
  const react = keptReact(React);
  const modules: Record<string, any> = {
    react: { ...react, default: react },
    'react/jsx-dev-runtime': {
      Fragment: jsxRuntime.Fragment,
      jsxDEV: (t: any, p: any, k: any) => {
        const el = (jsxRuntime as any).jsx(t, p, k);
        noteKey(t, el);
        return el;
      },
    },
    'expo-audio': { useAudioPlayer: (src: string, _o: any, key: any) => keptObject(key, src, () => (live.add(src), { src }), () => live.delete(src)) },
    '@hatch/kit': { Scroller, useLibrary },
    hatch: { app: outside, default: { app: outside }, __esModule: true },
    'react-native': { View: 'View', Text: 'Text', Input: 'Input' },
  };
  const evaluate = (code: string, fresh = false) =>
    keeper.evaluate((api) => {
      const module = { exports: {} as any };
      new Function('require', 'module', 'exports', code)((n: string) => (n === '@hatch/keep' ? api : (modules[n] ?? {})), module, module.exports);
      return module.exports.default;
    }, fresh);
  const draw = async (C: any) => {
    s.render(React.createElement(Boundary, { key: epoch }, React.createElement(KeepPlace, { keeper, version: keeper.current!.n, children: React.createElement(C) })));
    await settle();
  };
  return {
    keeper,
    stop() {
      s.stop();
      keeper.end();
    },
    /** The host draws nothing, as MiniAppHost does for an app that is put away. */
    async rest() {
      keeper.rest();
      s.render(null);
      await settle();
    },
    async wake() {
      epoch++;
      keeper.wake();
      await draw(shown);
      keeper.settle();
    },
    async show(src: string, how: any = 'keep') {
      const v = evaluate(await bundle(`import { View, Text, Input } from 'react-native';\n${src}`), how === 'clean');
      if (how !== 'keep') epoch++;
      keeper.show(v.version, how);
      shown = v.result;
      await draw(v.result);
    },
  };
}

beforeEach(() => {
  log = [];
  live.clear();
  outside = { log: (x: string) => log.push(x) };
});

const FORM = (extra = '', body = '') => `
import { useState, useEffect, useRef, useMemo, useCallback, useReducer } from 'react';
import { Scroller, useLibrary } from '@hatch/kit';
import hatch from 'hatch';
export default function App() {
  const [name, setName] = useState('');
  ${extra}
  hatch.app.setName = setName;
  return <Scroller><View>{'name:' + name + ';'}${body}</View></Scroller>;
}`;

describe('a new version under the screen that is showing', () => {
  test('React Native production renderer: typed text stays and no view is made again', async () => {
    const p = phone();
    await p.show(FORM());
    outside.setName('Ada');
    await settle();
    expect(text()).toBe('name:Ada;');
    const view = views('Scroll')[0].tag;
    const made = native.created;
    await p.show(FORM('', '{"new"}'));
    expect(text()).toBe('name:Ada;new');
    expect(views('Scroll')[0].tag).toBe(view);
    expect(native.created - made).toBeLessThanOrEqual(2); // the new text
    // A setter from before the change still works.
    outside.setName((n: string) => n + '!');
    await settle();
    expect(text()).toBe('name:Ada!;new');
    p.stop();
  });

  test('states added, removed and put in another order: still in place, each with its own value', async () => {
    const p = phone();
    const first = FORM(`const [age, setAge] = useState(1); hatch.app.setAge = setAge;`, '{age}');
    await p.show(first);
    outside.setName('Ada');
    outside.setAge(36);
    await settle();
    const view = views('Scroll')[0].tag;
    const next = `
import { useState } from 'react';
import { Scroller } from '@hatch/kit';
import hatch from 'hatch';
export default function App() {
  const [city, setCity] = useState('Turin');
  const [age] = useState(1);
  const [tags] = useState(['x']);
  const [name, setName] = useState('');
  hatch.app.setName = setName;
  return <Scroller><View>{[city, age, tags.join(), name].join(' ')}</View></Scroller>;
}`;
    await p.show(next);
    expect(text()).toBe('Turin 36 x Ada');
    expect(views('Scroll')[0].tag).toBe(view);
    outside.setName('Bo');
    await settle();
    expect(text()).toBe('Turin 36 x Bo');
    // Taken out by the new version, back with Undo.
    await p.show(FORM());
    await p.show(first);
    expect(text()).toBe('name:Bo;36');
    p.stop();
  });

  test('a renamed state keeps its value; a different one in its place does not get it', async () => {
    const src = (n: string, label: string) => `
import { useState } from 'react';
import hatch from 'hatch';
export default function App() {
  const [${n}, set] = useState('');
  hatch.app.set = set;
  return <View><Field label="${label}" value={${n}} /><Text>{${n}}</Text></View>;
}
function Field(p) { return <Input label={p.label} value={p.value} />; }`;
    const p = phone();
    await p.show(src('note', 'Note'));
    outside.set('milk');
    await settle();
    await p.show(src('memo', 'Note'));
    expect(text()).toBe('milk');
    await p.show(src('phone', 'Phone'));
    expect(text()).toBe('');
    p.stop();
  });

  test('a new start value reaches an untouched state only, and a value of another kind starts new', async () => {
    const src = (a: string, b: string) => `
import { useState } from 'react';
import hatch from 'hatch';
export default function App() {
  const [a, setA] = useState(${a});
  const [b, setB] = useState(${b});
  Object.assign(hatch.app, { setA, setB });
  return <Text>{JSON.stringify([a, b])}</Text>;
}`;
    const p = phone();
    await p.show(src('10', '10'));
    outside.setB(12);
    await settle();
    await p.show(src('15', '15'));
    expect(text()).toBe('[15,12]');
    await p.show(src('15', '[1]'));
    expect(text()).toBe('[15,[1]]');
    p.stop();
  });

  test('effects: a running timer is not touched; changed code stops the old one and runs the new one', async () => {
    const src = (label: string, step: number) => `
import { useState, useEffect } from 'react';
import hatch from 'hatch';
const STEP = ${step};
const tick = (n) => n + STEP;
export default function App() {
  const [n, setN] = useState(0);
  useEffect(() => {
    hatch.app.log('start');
    const t = setInterval(() => setN(tick), 10);
    return () => { hatch.app.log('stop'); clearInterval(t); };
  }, []);
  return <Text>{'${label}' + n}</Text>;
}`;
    const p = phone();
    await p.show(src('a', 1));
    await p.show(src('b', 1));
    await settle(30);
    expect(log).toEqual(['start']);
    const n = Number(text().slice(1));
    expect(text()[0]).toBe('b');
    expect(n).toBeGreaterThan(2);
    // The helper it calls changed, not the effect itself.
    await p.show(src('b', 1000));
    await settle(30);
    expect(log).toEqual(['start', 'stop', 'start']);
    expect(Number(text().slice(1))).toBeGreaterThan(1000);
    p.stop();
    await settle();
    expect(log.at(-1)).toBe('stop');
  });

  test('a library hook was added: built new, and nothing is lost (state, timer, sound, scroll, children)', async () => {
    const src = (hook: string) => `
import { useState, useEffect, useRef } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { Scroller, useLibrary } from '@hatch/kit';
import hatch from 'hatch';
function Row({ id }) {
  const [open, setOpen] = useState(false);
  hatch.app['open' + id] = setOpen;
  return <Text>{id + (open ? '+' : '-')}</Text>;
}
export default function App() {
  ${hook}
  const [on, setOn] = useState(false);
  const player = useAudioPlayer('song');
  const started = useRef(null);
  hatch.app.start = () => { started.current = 'now'; setOn(true); };
  useEffect(() => {
    if (!on) return;
    hatch.app.log('run');
    return () => hatch.app.log('end');
  }, [on]);
  return <Scroller><Text>{[on, started.current, player.src].join()}</Text><Row id="a" key="a" /><Row id="b" key="b" /></Scroller>;
}`;
    const p = phone();
    await p.show(src(''));
    outside.start();
    outside.openb(true);
    outside.scroll.save(240);
    await settle();
    expect(text()).toBe('true,now,songa-b+');
    const view = views('Scroll')[0].tag;
    const openb = outside.openb;
    await p.show(src(`useLibrary('x');`));
    expect(views('Scroll')[0].tag).not.toBe(view);
    expect(text()).toBe('true,now,songa-b+');
    expect(views('Scroll')[0].props.start).toBe(240);
    expect(log).toEqual(['run']);
    expect([...live]).toEqual(['song']);
    openb(false); // a setter held by something from before
    await settle();
    expect(text()).toBe('true,now,songa-b-');
    p.keeper.settle();
    await settle();
    expect([...live]).toEqual(['song']);
    p.stop();
    await settle();
    expect(log).toEqual(['run', 'end']);
    expect([...live]).toEqual([]);
  });

  test('a component that moved in the layout takes its state along, and its effects never see the empty start', async () => {
    const src = (open: string, close: string) => `
import { useState, useEffect } from 'react';
import { Scroller } from '@hatch/kit';
import hatch from 'hatch';
function Draft() {
  const [text, setText] = useState('');
  hatch.app.type = setText;
  useEffect(() => { hatch.app.log('save ' + text); }, [text]);
  return <Scroller><Text>{text}</Text></Scroller>;
}
export default function App() { return ${open}<Draft />${close}; }`;
    const p = phone();
    await p.show(src('', ''));
    outside.type('half a sent');
    outside.scroll.save(90);
    await settle();
    expect(log).toEqual(['save ', 'save half a sent']);
    await p.show(src('<View><Text>Title </Text>', '</View>'));
    expect(text()).toBe('Title half a sent');
    expect(log.filter((l) => l === 'save ')).toEqual(['save ']);
    expect(log).toContain('late 90');
    p.stop();
  });

  test("a second one of the same component does not take the first one's state", async () => {
    const src = (more: string) => `
import { useState } from 'react';
import hatch from 'hatch';
function Field({ label }) {
  const [v, setV] = useState('');
  hatch.app[label] = setV;
  return <Text>{label + '=' + v + ' '}</Text>;
}
export default function App() { return <View>${more}<Field label="a" /></View>; }`;
    const p = phone();
    await p.show(src(''));
    outside.a('1');
    await settle();
    await p.show(src('<Field label="b" />'));
    const both = [/a=(\w*)/.exec(text())![1], /b=(\w*)/.exec(text())![1]];
    expect(both.filter(Boolean).length).toBeLessThanOrEqual(1);
    p.stop();
  });

  test('top-level values: kept while their code is the same, and a counter in the module goes on', async () => {
    const src = (label: string) => `
import hatch from 'hatch';
import { createContext, useContext } from 'react';
let taps = 0;
const Ctx = createContext('none');
const store = hatch.app.make();
hatch.app.log('loaded');
const Leaf = () => <Text>{useContext(Ctx) + taps}</Text>;
export default function App() {
  hatch.app.tap = () => { taps++; };
  return <Ctx.Provider value={'${label}' + store.id + ':'}><Leaf /></Ctx.Provider>;
}`;
    let made = 0;
    outside.make = () => ({ id: ++made });
    const p = phone();
    await p.show(src('a'));
    outside.tap();
    await p.show(src('b'));
    expect(text()).toBe('b1:1');
    expect(log).toEqual(['loaded']);
    p.stop();
  });

  test('custom hooks: two of one kind keep their own values when a third comes first', async () => {
    const src = (first: string) => `
import { useState, memo } from 'react';
import hatch from 'hatch';
function useField(start) { const [v, setV] = useState(start); return [v, setV]; }
const Show = memo(({ v }) => <Text>{v + ' ${first ? 'new' : 'old'} '}</Text>);
const Fixed = memo(() => <Text>${first ? 'NEW' : 'OLD'}</Text>);
export default function App() {
  ${first}
  const [name, setName] = useField('n');
  const [mail, setMail] = useField('m');
  Object.assign(hatch.app, { setName, setMail });
  return <View><Show v={name + mail} /><Fixed /></View>;
}`;
    const p = phone();
    await p.show(src(''));
    outside.setName('Ada');
    outside.setMail('@');
    await settle();
    expect(text()).toBe('Ada@ old OLD');
    await p.show(src(`const [phone] = useField('0');`));
    expect(text()).toBe('Ada@ new NEW'); // memo too: no stale code behind equal props
    p.stop();
  });

  test('a version that breaks on the old values: clean once, or back to the last one with everything in place', async () => {
    const good = FORM(`const [list, setList] = useState(['a']); hatch.app.setList = setList;`, '{list.join()}');
    const p = phone();
    await p.show(good);
    outside.setName('Ada');
    outside.setList(['b', 'c']);
    outside.scroll.save(55);
    await settle();
    const before = p.keeper.picture();
    const picky = FORM(`const [list] = useState(['a']); if (list.length > 1) throw new Error('old shape');`, '{"fine " + list}');
    await p.show(picky);
    expect(log).toContain('crash old shape');
    await p.show(picky, 'clean');
    expect(text()).toBe('name:;fine a');
    await p.show(FORM(`throw new Error('broken');`), 'clean');
    expect(log).toContain('crash broken');
    await p.show(good, { from: before });
    expect(text()).toBe('name:Ada;b,c');
    expect(views('Scroll')[0].props.start).toBe(55);
    p.stop();
  });

  test('a bundle that does not load leaves the version on screen alone', async () => {
    const p = phone();
    await p.show(FORM());
    outside.setName('Ada');
    await settle();
    await expect(p.show(`const x = GREEN;\nexport default () => <Text>{x}</Text>;`)).rejects.toThrow('GREEN');
    outside.setName('Bo');
    await settle();
    expect(text()).toBe('name:Bo;');
    p.stop();
  });

  test('a clean start (the app asked, or Try again) keeps nothing and stops what ran', async () => {
    const src = FORM(`useEffect(() => { hatch.app.log('run'); return () => hatch.app.log('end'); }, []);`);
    const p = phone();
    await p.show(src);
    outside.setName('Ada');
    await settle();
    await p.show(src, 'clean');
    expect(text()).toBe('name:;');
    expect(log).toEqual(['run', 'end', 'run']);
    p.stop();
  });

  test('a component used as a plain function by a class list; a ref added to a component that had none', async () => {
    class List extends React.Component<any> {
      render() {
        return [1, 2].map((item) => this.props.renderItem({ item }));
      }
    }
    outside.List = List;
    const src = (ref: string) => `
import { useRef } from 'react';
import hatch from 'hatch';
const Line = ({ item }) => <Text key={item}>{'' + item}</Text>;
function Box() { ${ref} return <Text>box</Text>; }
export default function App() { return <View><hatch.app.List renderItem={Line} /><Box /></View>; }`;
    const p = phone();
    await p.show(src(''));
    expect(text()).toBe('12box');
    await p.show(src('const r = useRef(0); const q = useRef(1);'));
    expect(text()).toBe('12box');
    await p.show(src(''));
    await p.show(src('const r = useRef(0);'));
    expect(text()).toBe('12box');
    expect(log.filter((l) => l.startsWith('crash'))).toEqual([]);
    p.stop();
  });

  test('hooks in a loop, or behind a factory, stay as React has them and still work', async () => {
    const src = (label: string) => `
import { useState, useEffect } from 'react';
import hatch from 'hatch';
function useOne(i) { const [v, set] = useState(i); useEffect(() => { hatch.app['set' + i] = set; }, []); useEffect(() => {}, [v]); return v; }
const make = (n) => () => { let t = 0; for (let i = 0; i < n; i++) t += useOne(i); return t; };
const useMany = make(6);
function Loop() { const out = []; for (let i = 10; i < 18; i++) out.push(useOne(i)); return <Text>{out.join()}</Text>; }
function Sum() { const sum = useMany(); return <Text>{'${label}' + sum + ' '}</Text>; }
export default function App() { return <View><Sum /><Loop /></View>; }`;
    const p = phone();
    await p.show(src('a'));
    expect(text()).toBe('a15 10,11,12,13,14,15,16,17');
    outside.set10(0);
    await settle();
    await p.show(src('b'));
    expect(text()).toBe('b15 0,11,12,13,14,15,16,17'); // Loop itself did not change
    expect(log.filter((l) => l.startsWith('crash'))).toEqual([]);
    p.stop();
  });
});

describe('put away while hidden, and back', () => {
  const APP = `
import { useState, useEffect, useRef } from 'react';
import { Scroller } from '@hatch/kit';
import hatch from 'hatch';
let opens = 0;
function Row({ id }) {
  const [n, setN] = useState(0);
  hatch.app['row' + id] = setN;
  return <Text>{id + ':' + n + ' '}</Text>;
}
export default function App() {
  const [ids, setIds] = useState(['a', 'b']);
  const seen = useRef(0);
  const [first] = useState(() => ++opens);
  useEffect(() => { hatch.app.log('on'); return () => hatch.app.log('off'); }, []);
  hatch.app.setIds = setIds;
  hatch.app.seen = seen;
  return <Scroller><View>{ids.map((id) => <Row key={id} id={id} />)}<Text>{first + '/' + seen.current}</Text></View></Scroller>;
}`;

  test('its views go and its effects end; every state, ref, row and the scroll come back, twice', async () => {
    const p = phone();
    await p.show(APP);
    expect(p.keeper.whole()).toBe(true);
    outside.rowb(5);
    outside.seen.current = 7;
    outside.scroll.save(340);
    await settle();
    for (const round of [1, 2]) {
      await p.rest();
      expect(native.root).toEqual([]);
      expect(log).toEqual(['on', 'off']);
      await p.wake();
      expect(text()).toBe('a:0 b:5 1/7');
      expect(views('Scroll')[0].props.start).toBe(340);
      expect(log.splice(0)).toEqual(['on', 'off', 'on']);
      log.push('on');
      expect(round).toBeGreaterThan(0);
    }
    outside.rowa(1); // and it goes on
    outside.setIds(['a', 'b', 'c']);
    await settle();
    expect(text()).toBe('a:1 b:5 c:0 1/7');
    p.stop();
    await settle();
    expect(log.at(-1)).toBe('off');
  });

  test('an answer that comes while it is away is there when it is back', async () => {
    const p = phone();
    await p.show(APP);
    const { rowa, setIds } = outside;
    await p.rest();
    rowa(9);
    rowa((n: number) => n + 1);
    setIds((x: string[]) => [...x, 'c']);
    await p.wake();
    expect(text()).toBe('a:10 b:0 c:0 1/0');
    rowa(11); // the setter from before still works
    await settle();
    expect(text()).toBe('a:11 b:0 c:0 1/0');
    p.stop();
  });

  test('a new version after it came back keeps everything too', async () => {
    const p = phone();
    await p.show(APP);
    outside.rowa(3);
    await settle();
    await p.rest();
    await p.wake();
    await p.show(APP.replace("id + ':'", "id + '='"));
    expect(text()).toBe('a=3 b=0 2/0'); // an untouched start value is taken again, as in any new version
    p.stop();
  });
});
