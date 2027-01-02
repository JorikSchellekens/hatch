// What home asks of Hatch while something lies over it: a name, typed in the field, and an app that was removed.
import React from 'react';
import type { NameQuestion } from '../../../../packages/kit/src/homeOver';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { closePage, definePage, openPage } from '../page';
import { First } from '../PageSlot';
import { Head, Say } from '../parts';

const page = definePage<NameQuestion>({
  name: 'name',
  overHome: true,
  field: ({ onName }) => ({
    placeholder: S.namePlaceholder,
    verb: S.nameDo,
    say: (words) => {
      const name = words.trim();
      if (name) onName(name);
      closePage();
    },
  }),
  Body: ({ title, name }) => (
    <First>
      <Head title={title} />
      <Say soft>{name}</Say>
    </First>
  ),
});
export const askName = (q: NameQuestion) => openPage(page, q);

/** Going back to just before it was removed brings the app, its conversations and what was saved in it. */
export async function bringBack(id: string, name: string) {
  const gone = (await engine.recentAndRemoved())?.removed.find((a) => a.appId === id);
  if (gone) engine.restoreTo(id, `${gone.commit}^`, { from: null, doneText: S.broughtBack(name) });
}
