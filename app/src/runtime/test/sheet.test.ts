// The sheet on home (app/src/sheet): where a finger takes it, where it settles, where things stand on
// it, and the one search with its one rule for Enter. The thumb cases are the owner's phone's.
import { describe, expect, test } from 'bun:test';
import { HOLD_MS, LEAVE, TAKE, WAIT, clockEdge, fieldHeight, homeVerdict, letterAt, letterScroll, risen, settle, stand, tiles, topFor, verdict } from '../../sheet/motion';
import { find, seat } from '../../sheet/find';

const REST = 802;
const FULL = 46;
const up = (px: number) => px / 2.8125 / (REST - FULL);

describe('the finger', () => {
  test('home gives way to it at once, but not to a resting finger or a sideways one', () => {
    expect(homeVerdict({ dx: 1, dy: -3, held: 40, moved: 3 })).toBe(WAIT);
    expect(homeVerdict({ dx: 3, dy: -9, held: 40, moved: 9 })).toBe(TAKE);
    expect(homeVerdict({ dx: 12, dy: -6, held: 40, moved: 13 })).toBe(LEAVE);
    expect(homeVerdict({ dx: 1, dy: 1, held: HOLD_MS, moved: 2 })).toBe(LEAVE);
  });
  test('the top edge moves with it, dp for dp', () => {
    expect(risen(0, REST, FULL).top).toBe(REST);
    expect(risen(100 / (REST - FULL), REST, FULL).top).toBeCloseTo(REST - 100);
    expect(risen(1, REST, FULL)).toMatchObject({ top: FULL, open: 1, full: 1 });
    const over = risen(1.3, REST, FULL).top;
    expect(over).toBeLessThan(FULL);
    expect(over).toBeGreaterThan(FULL - 20);
  });
  test('a slow pull of a fifth, or a short throw, opens; less goes back', () => {
    expect(settle('rise', 0.21, 0)).toBe('full');
    expect(settle('rise', up(230), -400)).toBe('full');
    expect(settle('rise', 0.1, 0)).toBe('rest');
    expect(settle('rise', 0.5, 900)).toBe('rest');
  });
  test('the open sheet: a third down, or a throw down, closes it, and up from half is every app', () => {
    expect(settle('close', 0.6, 0)).toBe('rest');
    expect(settle('close', 0.95, 600)).toBe('rest');
    expect(settle('close', 0.8, 0)).toBe('full');
    expect(settle('closeHalf', 0.8, 0)).toBe('half');
    expect(settle('mid', 0.3, 0)).toBe('full');
    expect(settle('mid', 0.1, 0)).toBe('half');
  });
  test('a list that is scrolled keeps the finger; at its top the sheet follows', () => {
    const at = { height: 'full' as const, dx: 0, held: 60, moved: 30 };
    expect(verdict({ ...at, scroll: 200, dy: 30, down: 0 })).toBe(WAIT);
    expect(verdict({ ...at, scroll: 0, dy: 30, down: 30 })).toBe(TAKE);
    expect(verdict({ ...at, scroll: 0, dy: -30, down: 0 })).toBe(WAIT);
    expect(verdict({ ...at, height: 'half', scroll: 0, dy: -30, down: 0 })).toBe(TAKE);
    expect(verdict({ ...at, moved: 2, held: HOLD_MS, scroll: 0, dy: 1, down: 1 })).toBe(LEAVE);
  });
});

describe('places', () => {
  const t = tiles(412, 4, 60, 1);
  test('four columns on a 412 dp screen, rows 96 apart', () => {
    expect([0, 1, 2, 3].map((i) => Math.round(t.side + t.cell * (i + 0.5)))).toEqual([58, 157, 255, 354]);
    expect(t.row).toBe(96);
  });
  test('answers stand on the field, the first one lowest and leftmost', () => {
    const s = stand(6, 0, 4, t, 56);
    expect(s.at[0]).toMatchObject({ y: -62 });
    expect(s.at[4].y).toBe(-154);
    expect(s.height).toBe(10 + 88 + 92 + 8);
    expect(stand(0, 1, 4, t, 56)).toMatchObject({ rowAt: [-66], height: 76 });
  });
  test('large text: one app a row', () => {
    const big = tiles(412, 4, 60, 2);
    expect(big).toMatchObject({ one: true, columns: 1, row: 76 });
    expect(stand(3, 0, big.columns, big, 86).at.map((p) => p.y)).toEqual([-62, -138, -214]);
  });
  test('"Yours" makes the sheet as high as what is yours', () => {
    expect(topFor(5, 4, t, 802, 46)).toBe(802 - 62 - 58 - 96);
    expect(topFor(80, 4, t, 802, 46)).toBe(46);
  });
  test('the field grows with its lines and with large text', () => {
    expect([fieldHeight(1, 1), fieldHeight(1, 1, 3), fieldHeight(1, 1, 9), fieldHeight(1, 2)]).toEqual([56, 100, 122, 76]);
    expect(fieldHeight(1, 2, 2)).toBe(104);
  });
  test('home that goes up ends under the clock before anything of it gets there', () => {
    expect([clockEdge(0, 36), clockEdge(24, 36), clockEdge(330, 36)]).toEqual([0, 36, 36]);
  });
  test('letters along the edge', () => {
    expect(letterAt(110, 110, 750, 20)).toBe(0);
    expect(letterAt(900, 110, 750, 20)).toBe(19);
    expect(letterScroll(0, 96, 756, 900)).toBe(0);
    expect(letterScroll(8, 96, 756, 900)).toBeCloseTo(768 - 756 * 0.36);
    expect(letterScroll(30, 96, 756, 900)).toBe(900);
  });
});

describe('one search, one rule', () => {
  const APPS = ['Calendar', 'Calculator', 'Camera', 'Google Maps', 'Maps', 'Photos', 'Tip Splitter', 'WhatsApp', 'Plants'].map((label) => ({ key: label, label }));
  const used: Record<string, number> = { Camera: 5, Calculator: 2 };
  const look = (text: string, wish?: (t: string) => any) => find(APPS, text, { used: (k) => used[k] ?? 0, max: 8, wish });
  test('nothing typed: nothing lit, nothing for Enter', () => {
    expect(look('  ')).toEqual({ apps: [], wish: null, inside: [], verb: null, rest: '' });
  });
  test('people and things inside apps: beside the apps, the answer when no app has the name, never over a wish of home', () => {
    const inside = [{ package: 'chat', id: '1', user: 0, label: 'Ana Castro', app: 'Chat', icon: null }];
    const o = { used: () => 0, max: 8, inside };
    expect(find(APPS, 'ca', o)).toMatchObject({ verb: 'Open', rest: 'lculator', inside });
    expect(find(APPS, 'ana', o)).toMatchObject({ apps: [], wish: null, verb: 'Open', rest: ' Castro', inside });
    expect(find(APPS, 'ana', { ...o, wish: () => ({ verb: 'Change', title: '', detail: '' }) })).toMatchObject({ verb: 'Change', inside: [] });
  });
  test('names that start so first, most used first among them, and the word is finished', () => {
    const f = look('ca');
    expect(f.apps.map((a) => a.label)).toEqual(['Camera', 'Calculator', 'Calendar']);
    expect(f).toMatchObject({ verb: 'Open', rest: 'mera', wish: null });
  });
  test('the exact name wins, any word of a name counts, and so do first letters', () => {
    expect(look('maps').apps[0].label).toBe('Maps');
    expect(look('spl').apps[0].label).toBe('Tip Splitter');
    expect(look('gm').apps[0].label).toBe('Google Maps');
  });
  test('letters scattered over a name are not a match', () => {
    expect(look('cld').apps).toEqual([]);
  });
  test('"open maps" opens', () => {
    expect(look('open maps')).toMatchObject({ verb: 'Open', rest: '' });
    expect(look('open maps').apps[0].label).toBe('Maps');
  });
  test('anything else is a wish: made, or asked', () => {
    expect(look('a list of films my friends told me to watch')).toMatchObject({ verb: 'Make', apps: [] });
    expect(look('how long do I boil an egg?')).toMatchObject({ verb: 'Ask' });
  });
  test('words home has a meaning for come first', () => {
    const wish = (t: string) => (t.startsWith('photos in') ? { verb: 'Change', title: 'Change Photos', detail: '' } : null);
    expect(look('photos in green', wish)).toMatchObject({ verb: 'Change', apps: [] });
  });
  test('the lit answer keeps its seat, the others do not cross', () => {
    const [a, b, c] = APPS;
    expect(seat([a, b, c], 4, new Map([[c.key, 1], [b.key, 2]])).map((x) => x.label)).toEqual([a.label, c.label, b.label]);
  });
});
