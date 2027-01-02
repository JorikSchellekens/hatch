// What home asks of Hatch while something lies over it: a name, typed in the field, and an app that was removed.
import React from 'react';
import type { NameQuestion } from '../../../../packages/kit/src/homeOver';
import * as engine from '../../engine/client';
import { emit } from '../../runtime/bus';
import { S } from '../../strings';
import { closePage, definePage, openPage } from '../page';
import { First } from '../PageSlot';
import { Head } from '../parts';

const page = definePage<NameQuestion>({
  name: 'name',
  field: ({ name, onName }) => ({
    placeholder: name || S.namePlaceholder,
    verb: S.nameDo,
    say: (words) => {
      const name = words.trim();
      if (name) onName(name);
      closePage();
    },
  }),
  Body: ({ title }) => (
    <First>
      <Head title={title} />
    </First>
  ),
});
/** They asked to type, so the keyboard comes with it. */
export function askName(q: NameQuestion) {
  openPage(page, q);
  requestAnimationFrame(() => emit('bar:open', null));
}

/** Going back to just before it was removed brings the app, its conversations and what was saved in it. */
export async function bringBack(id: string, name: string) {
  const gone = (await engine.recentAndRemoved())?.removed.find((a) => a.appId === id);
  if (gone) engine.restoreTo(id, `${gone.commit}^`, { from: null, doneText: S.broughtBack(name) });
}
