import { expect, test } from 'bun:test';
import { moveShortcuts, shortcutPackages } from '../../../../apps-default/home/copyShortcuts';
import type { Layout } from '../../../../apps-default/home/layout';

const sc = (pkg: string, id: string) => ({ type: 'shortcut' as const, package: pkg, shortcutId: id, user: 0, label: id });
const copy = 'dev.hatch.copy.c0123456789abcdef0123456789abcdef';

function layout(): Layout {
  return {
    version: 1,
    grid: { columns: 4, rows: 5, iconSize: 56, labels: true, shape: 'system', themedIcons: false, iconPack: null },
    dock: [sc('org.example', 'inbox'), null],
    pages: [{ items: [
      { ...sc('org.example', 'compose'), x: 0, y: 0 },
      { type: 'folder', id: 'f', name: 'F', x: 1, y: 0, items: [sc('org.example', 'old'), sc('other.app', 'x')] },
      { type: 'widget', widgetId: 3, provider: 'org.example/.W', w: 2, h: 1, x: 0, y: 1 },
    ] }],
    glance: true, addNewApps: true, hidden: [], known: [],
  };
}

test('shortcuts of the original move to the copy when the copy has them, and back', () => {
  const ids = new Set(['inbox', 'compose']);
  const { layout: moved, moved: list } = moveShortcuts(layout(), 'org.example', copy, (id) => ids.has(id));
  expect(list.map((s) => s.shortcutId)).toEqual(['inbox', 'compose']);
  expect(shortcutPackages(moved)).toEqual(new Set([copy, 'org.example', 'other.app']));
  const back = moveShortcuts(moved, copy, 'org.example', () => true);
  expect(back.layout).toEqual(layout());
});

test('nothing to move keeps the same layout object', () => {
  const l = layout();
  expect(moveShortcuts(l, 'org.example', copy, () => false).layout).toBe(l);
});
