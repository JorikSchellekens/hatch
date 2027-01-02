// Where a page of a talk stands: on home's sheet (page.ts), or on the panel an app's own window has for it
// (Panel.tsx), because the sheet of glass is home's alone. The pages do not know which.
import React from 'react';
import { backPage, closePage, deeper, openPage, usePages, type PageOf, type Shown } from '../page';

export type Nav = {
  /** What is up, and what is under it. */
  stack: Shown[];
  open<P extends object>(page: PageOf<P>, props: P): void;
  deeper<P extends object>(page: PageOf<P>, props: P): void;
  back(): boolean;
  close(): void;
};

const HOME = { open: openPage, deeper, back: backPage, close: closePage };
export const NavContext = React.createContext<Nav | null>(null);

export function useNav(): Nav {
  const own = React.useContext(NavContext);
  const stack = usePages();
  return own ?? { ...HOME, stack };
}

/** What stands over the field of this bar. `home`: on the sheet; otherwise on a panel of its own. */
export function useStand(home: boolean): Nav {
  const onSheet = usePages();
  const [stack, setStack] = React.useState<Shown[]>([]);
  const [own] = React.useState<Omit<Nav, 'stack'>>(() => {
    let ids = 0;
    return {
      open: (page, props) => setStack([{ id: ++ids, page, props }]),
      deeper: (page, props) => setStack((was) => [...was.slice(0, 1), { id: ++ids, page, props }]),
      back: () => {
        let went = false;
        setStack((was) => ((went = was.length > 1), went ? was.slice(0, 1) : was));
        return went;
      },
      close: () => setStack([]),
    };
  });
  return home ? { ...HOME, stack: onSheet } : { ...own, stack };
}
