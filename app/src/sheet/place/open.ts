// The way to a thing's place from code that must not load the sheet's pages: emit('place:open', ...). Home's menus
// come this way through runtime/launcher.ts, the notification of the morning through home/HomeHost.tsx.
import React from 'react';
import { on } from '../../runtime/bus';
import { openPage } from '../page';
import type { Place } from './Place';

type Ask = Omit<Place, 'from'> & { /** Straight to one of its pages. */ to?: 'uses' };

/** Home's window alone: the sheet is there. */
export function usePlaces() {
  React.useEffect(
    () =>
      on('place:open', ({ to, ...p }: Ask) => {
        if (to === 'uses' && p.appId) return openPage((require('./belongs') as typeof import('./belongs')).UsesPage, { appId: p.appId, name: p.name, from: null });
        openPage((require('./Place') as typeof import('./Place')).default, { ...p, from: null });
      }),
    []
  );
}
