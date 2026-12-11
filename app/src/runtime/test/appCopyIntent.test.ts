import { expect, test } from 'bun:test';
import { appCopyIntent, canEditCopy } from '../../../../apps-default/home/appCopyIntent';

const notes = { package: 'example.notes', label: 'Notes', user: 0, work: false, system: false, hatch: false };

test('voice and typed edits resolve a named Android app and keep the requested feature', () => {
  const app = { pkg: notes.package, name: notes.label, user: 0 };
  expect(appCopyIntent('Hey Hatch, edit Notes to add folders.', [notes, notes], [])).toEqual({ ...app, prompt: 'add folders' });
  expect(appCopyIntent('Add dark mode to a copy of Notes', [notes], [])).toEqual({ ...app, prompt: 'Add dark mode' });
  expect(appCopyIntent('Edit a copy of Notes', [notes], [])).toEqual({ ...app, prompt: '' });
});

test('normal prompts, ambiguous app names and unsupported copies stay out of APK editing', () => {
  expect(appCopyIntent('open Notes', [notes], [])).toBeNull();
  expect(appCopyIntent('add a shopping list to Notes', [notes], [])).toBeNull();
  expect(appCopyIntent('edit Notes', [notes], ['Notes'])).toBeNull();
  expect(appCopyIntent('edit Notes', [notes, { ...notes, package: 'other.notes' }], [])).toBeNull();
  expect(appCopyIntent('edit Notes', [{ ...notes, work: true }], [])).toBeNull();
  expect(appCopyIntent('edit Notes', [{ ...notes, system: true }], [])).toBeNull();
});

test('a copy standing in for its original is edited through the original', () => {
  const copy = { ...notes, package: 'dev.hatch.copy.c0123456789abcdef0123456789abcdef', copyOf: notes.package };
  expect(appCopyIntent('edit Notes to add folders', [copy], [])).toEqual({ pkg: notes.package, name: 'Notes', user: 0, prompt: 'add folders' });
  expect(canEditCopy(copy)).toBe(true);
  expect(canEditCopy({ ...notes, package: 'dev.hatch.copy.c0123456789abcdef0123456789abcdef' })).toBe(false);
});
