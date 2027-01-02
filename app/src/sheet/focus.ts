// TalkBack comes back to what opened a page when the page goes.
import React from 'react';
import { AccessibilityInfo, type View } from 'react-native';

type Ref = React.RefObject<React.ComponentRef<typeof View> | null>;
let last: Ref | null = null;
/** A line or a button of a page was pressed: it may open the next one. */
export const pressedIs = (ref: Ref) => void (last = ref);

export const focusOn = (ref: Ref) => void (ref.current && AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus'));

/** For a page that stays there while another stands over it. */
export function useFocusBack(top: boolean) {
  const from = React.useRef<Ref | null>(null);
  const was = React.useRef(top);
  React.useEffect(() => {
    const before = was.current;
    was.current = top;
    if (before && !top) from.current = last;
    const to = from.current;
    if (before || !top || !to) return;
    from.current = null;
    // Once it can be reached again.
    const id = setTimeout(() => focusOn(to), 120);
    return () => clearTimeout(id);
  }, [top]);
}
