// app.json "handles" (SPEC 6.6): `bun test hatchd/test/handles.test.mjs`.
import { expect, test } from 'bun:test';
import { checkHandles } from '../src/handles.mjs';

const c = (handles, code) => checkHandles('/nowhere', { manifest: { id: 'chat', ...(handles === undefined ? {} : { handles }) }, code });

test('an app without groups or handles is fine', () => {
  expect(c(undefined, 'const db = useData();')).toEqual([]);
});

test('invite links need handles.invite, and handles need useOpenTarget', () => {
  const code = 'const g = useGroups(); await g.invite(id);';
  expect(c(undefined, code)[0]).toMatch(/handles.*invite/);
  expect(c({ invite: true }, code)[0]).toMatch(/useOpenTarget/);
  expect(c({ invite: true }, code + ' const t = useOpenTarget();')).toEqual([]);
  expect(c({ invite: true }, code + ' <GroupSwitch name="x" title="y">')).toEqual([]);
});

test('bad shapes are named', () => {
  const ok = ' useOpenTarget();';
  expect(c({ invite: 'yes' }, ok)[0]).toMatch(/true or false/);
  expect(c({ open: ['my messages'] }, ok)[0]).toMatch(/collection names/);
  expect(c({ share: ['text'] }, ok)[0]).toMatch(/types/);
  expect(c({ deeplink: true }, ok)[0]).toMatch(/no "deeplink"/);
  expect(c([], ok)[0]).toMatch(/object/);
  expect(c({ open: ['messages'], share: ['text/plain', 'image/*'] }, ok)).toEqual([]);
});
