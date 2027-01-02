// Home's sheet (SPEC 3.5): every app (AppGrid.tsx), or a page over them (page.ts), on one Stand.
import React from 'react';
import AppGrid from './AppGrid';
import { useHomeApps } from './apps';
import { SheetInk } from './ink';
import { usePages } from './page';
import PageSlot from './PageSlot';
import Stand from './Stand';
import { putAway } from './state';

export default function HomeSheet() {
  const apps = useHomeApps();
  const paged = usePages().length > 0;
  // The icons are put in place once home has been drawn and nothing else is going on.
  const [filled, setFilled] = React.useState(false);
  const has = apps !== null;
  React.useEffect(() => {
    if (!has || filled) return;
    const id = requestIdleCallback(() => React.startTransition(() => setFilled(true)), { timeout: 1500 });
    return () => cancelIdleCallback(id);
  }, [has, filled]);
  React.useEffect(() => {
    if (!has) putAway();
  }, [has]);
  // A home with a list of its own has no sheet of apps, but pages stand on one all the same.
  if (!apps && !paged) return null;
  return <SheetInk>{apps ? <AppGrid apps={apps} filled={filled}><PageSlot /></AppGrid> : <Stand><PageSlot /></Stand>}</SheetInk>;
}
