// Host views that hold something of their own (a scroll offset, the cursor, the
// navigation stack) and get it back when a new version of the app builds them
// new (keep.tsx). The host's jsx runtime puts these in place of the React Native
// ones an app uses (app/src/runtime/jsxDev.ts); kit components use the hooks.
// Not exported from the kit's index.
import React from 'react';
import { useAppIdOrNull } from './app';
import { noteBusy } from './busy';
import { useKept } from './keep';

type Props = Record<string, any>;
/** How long a list that is still filling is moved to its old place. */
const FILLING_MS = 1500;

function useNode(outer: any): [React.RefObject<any>, (n: unknown) => void] {
  const node = React.useRef<any>(null);
  const set = React.useCallback(
    (n: unknown) => {
      node.current = n;
      if (typeof outer === 'function') return outer(n);
      if (outer && typeof outer === 'object') outer.current = n;
    },
    [outer]
  );
  return [node, set];
}

const both = (own: (e: any) => void, theirs: unknown) => (e: any) => {
  own(e);
  if (typeof theirs === 'function') return theirs(e);
};

/** The props a scroll view needs to keep its place. */
export function useKeptScroll(props: Props): Props {
  const appId = useAppIdOrNull();
  const [node, ref] = useNode(props.ref);
  const goal = React.useRef<{ x: number; y: number; end: number } | null>(null);
  const go = () => {
    const g = goal.current;
    const n = node.current;
    if (!g || !n) return;
    if (Date.now() > g.end) return void (goal.current = null);
    if (n.scrollToOffset) n.scrollToOffset({ offset: props.horizontal ? g.x : g.y, animated: false });
    else (n.scrollTo ? n : n.getScrollResponder?.())?.scrollTo?.({ x: g.x, y: g.y, animated: false });
  };
  const aim = (v: { x: number; y: number }) => {
    goal.current = { ...v, end: Date.now() + FILLING_MS };
  };
  const kept = useKept<{ x: number; y: number }>('scroll', (v) => {
    aim(v);
    go();
  });
  const [start] = React.useState(() => {
    const v = kept.value;
    if (v) aim(v);
    return v;
  });
  const save = (e: any) => {
    const o = e?.nativeEvent?.contentOffset;
    if (o) kept.save({ x: o.x, y: o.y });
  };
  const on = () => {
    goal.current = null;
    noteBusy(appId, 'scroll', true);
  };
  const off = (e: any) => {
    save(e);
    noteBusy(appId, 'scroll');
  };
  return {
    ...props,
    ref,
    ...(start && !props.contentOffset ? { contentOffset: start } : null),
    onScrollBeginDrag: both(on, props.onScrollBeginDrag),
    onScrollEndDrag: both(off, props.onScrollEndDrag),
    onMomentumScrollBegin: both(() => noteBusy(appId, 'scroll', true), props.onMomentumScrollBegin),
    onMomentumScrollEnd: both(off, props.onMomentumScrollEnd),
    onContentSizeChange: (w: number, h: number) => {
      go();
      props.onContentSizeChange?.(w, h);
    },
  };
}

/** The props a text input needs to keep the cursor, and its words if the app does not hold them. */
export function useKeptInput(props: Props): Props {
  const appId = useAppIdOrNull();
  const [node, ref] = useNode(props.ref);
  const own = props.value === undefined;
  const kept = useKept<{ focused: boolean; text?: string }>(`input:${props.label ?? props.placeholder ?? ''}`, (v) => {
    now.current = v;
    if (own && v.text !== undefined) node.current?.setNativeProps?.({ text: v.text });
    if (v.focused) node.current?.focus?.();
  });
  const [start] = React.useState(() => kept.value);
  const now = React.useRef(start ?? { focused: false });
  const save = (v: Partial<{ focused: boolean; text: string }>) => kept.save((now.current = { ...now.current, ...v }));
  return {
    ...props,
    ref,
    autoFocus: start ? start.focused : props.autoFocus,
    ...(own && start?.text !== undefined ? { defaultValue: start.text } : null),
    onFocus: both(() => save({ focused: true }), props.onFocus),
    onBlur: both(() => save({ focused: false }), props.onBlur),
    onChangeText: (s: string) => {
      noteBusy(appId, 'type');
      if (own) save({ text: s });
      props.onChangeText?.(s);
    },
  };
}

export function KeptScroll({ keptType, ...props }: Props) {
  return React.createElement(keptType, useKeptScroll(props));
}

export function KeptInput({ keptType, ...props }: Props) {
  return React.createElement(keptType, useKeptInput(props));
}

/** React Navigation's container: the screens the person went through. */
export function KeptNavigation({ keptType, ...props }: Props) {
  const [node, ref] = useNode(props.ref);
  const kept = useKept<object>('nav', (v) => node.current?.resetRoot?.(v));
  const [start] = React.useState(() => kept.value);
  return React.createElement(keptType, {
    ...props,
    ref,
    initialState: start ?? props.initialState,
    onStateChange: both((s) => s && kept.save(s), props.onStateChange),
  });
}
