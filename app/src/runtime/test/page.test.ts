import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { COMING, PAGE, PLACE, PRESENCE, SHEET_WIDTH, START, TYPE } from '../../sheet/tokens';

const root = path.join(import.meta.dir, '../../../..');
const tokens = JSON.parse(fs.readFileSync(path.join(root, 'design/next/tokens.json'), 'utf8'));
const at = (ref: string) => ref.slice(1, -1).replace(/^raw\.type\./, '').replace(/^raw\.font\.weight\./, '');

test('pages use the numbers of the design system', () => {
  for (const [kind, [size, line, weight]] of Object.entries(TYPE)) {
    expect({ kind, size, line }).toEqual({ kind, size: tokens.raw.type[at(tokens.meaning.text[kind])][0], line: tokens.raw.type[at(tokens.meaning.text[kind])][1] });
    expect({ kind, weight }).toEqual({ kind, weight: at(tokens.meaning.weight[kind]) as never });
  }
  expect({ row: PAGE.row, button: PAGE.button, smallButton: PAGE.smallButton }).toEqual({ row: tokens.component.page.row, button: tokens.component.page.button, smallButton: tokens.component.page.smallButton } as never);
  const place = tokens.component.place;
  expect({ icon: PLACE.icon, picture: PLACE.picture, step: PLACE.step, pictureRadius: `{raw.radius.${PLACE.radius}}` }).toEqual({ icon: place.icon, picture: place.picture, step: place.step, pictureRadius: place.pictureRadius });
});

test('the mark inside an app stands where the design has it', () => {
  const { presence, field, sheet } = tokens.component;
  expect({ width: PRESENCE.width, height: PRESENCE.height, spring: PRESENCE.spring }).toEqual({ width: presence.width, height: presence.height, spring: [presence.spring.response, presence.spring.dampingRatio] } as never);
  expect(PRESENCE.below).toBe((presence.y + presence.height - (field.rest.y + field.rest.h)) as never);
  expect({ a: PRESENCE.quietAfter, b: PRESENCE.noteFor }).toEqual({ a: tokens.meaning.touch.quietAfter, b: tokens.meaning.touch.noteFor });
  expect(SHEET_WIDTH).toBe(sheet.maxWidth);
});

test('right after a start the field has the shade of its glass', () => {
  expect(COMING).toEqual(tokens.component.field.coming);
});

test('the first minute uses the numbers of the design', () => {
  expect(START).toEqual(tokens.component.start);
});

test('nothing but a test build can load the example page', () => {
  const uses: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) e.name !== 'test' && walk(p);
      else if (/\.tsx?$/.test(e.name) && /['"][./\w]*(pages\/example|testPages)['"]/.test(fs.readFileSync(p, 'utf8'))) uses.push(path.relative(root, p));
    }
  };
  walk(path.join(root, 'app/src'));
  expect(uses.sort()).toEqual(['app/src/engine/testPages.ts', 'app/src/engine/testState.ts']);
});
