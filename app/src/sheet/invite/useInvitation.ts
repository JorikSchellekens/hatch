// Opens an invitation on home, and keeps it when somebody puts it aside: then home shows it as a card
// (onboarding/HomeCards.tsx) until it is answered.
import React from 'react';
import HatchLauncher from '../../../../modules/hatch-launcher';
import { HatchShare, type Invite } from '../../../../modules/hatch-runtime/sharing';
import { closePage, openPage, pages } from '../page';
import { onSheet, sheetHeight } from '../state';
import InvitePage, { tellPage, type Tell } from './InvitePage';
import { notifies, useInvite } from './state';
import { phaseOf } from './words';

/** The link brings home to the front, which is also what Home does: that one does not put it aside. */
const ARRIVING_MS = 1500;
const isOurs = () => pages()[0]?.page === InvitePage;

export function useInvitation(): { aside: Invite | null; reopen(): void } {
  const i = useInvite();
  const at = i?.at ?? 0;
  const phase = i && phaseOf(i);
  const [aside, setAside] = React.useState(0);
  const now = React.useRef({ i, aside });
  now.current = { i, aside };

  const show = React.useCallback(async () => {
    const { i } = now.current;
    if (!i) return;
    if (phaseOf(i) !== 'in') return openPage(InvitePage, { first: i });
    if (!(await notifies())) return openPage<Tell>(tellPage, { i, then: 'enter' });
    await HatchShare.inviteEnter();
    closePage();
  }, []);

  React.useEffect(() => {
    if (!at) {
      setAside(0);
      if (isOurs()) closePage();
      return;
    }
    // In: shown whatever was put aside. Else only what is new, or what is open already.
    if (phase === 'in' || now.current.aside !== at) void show();
  }, [at, phase, show]);

  React.useEffect(() => {
    let hidden = false;
    const subs = [
      HatchLauncher?.addListener('onHomeHidden', () => {
        hidden = true;
      }),
      HatchLauncher?.addListener('onHomeShown', () => {
        hidden = false;
        const { i, aside } = now.current;
        if (i && aside !== i.at && !pages().length) void show();
      }),
    ];
    const off = onSheet((height) => {
      if (height !== 'rest') return;
      // After every listener of the same moment: the window may just be going.
      setTimeout(() => {
        const { i } = now.current;
        if (!i || hidden || sheetHeight() !== 'rest') return;
        if (Date.now() - i.at < ARRIVING_MS) void show();
        else setAside(i.at);
      }, 0);
    });
    return () => {
      off();
      subs.forEach((s) => s?.remove());
    };
  }, [show]);

  return {
    aside: i && aside === i.at ? i : null,
    reopen: () => {
      setAside(0);
      now.current.aside = 0;
      void show();
    },
  };
}
