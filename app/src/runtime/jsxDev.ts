// The host's react/jsx-dev-runtime for mini-app bundles. The bundler builds
// with esbuild jsxDev (hatchd/bundler/bundle.mjs), so every element arrives
// here with its {fileName, lineNumber, columnNumber}. React's production
// jsx-dev-runtime has no jsxDEV at all, so this maps it onto the app's own
// (guarded) jsx-runtime and keeps the source only where point-at uses it:
//   - kit components (marked with tagKind) get it as the `hatchSource` prop;
//   - a few React Native components an app uses directly are wrapped in the
//     kit's TaggedHost, so they can be pointed at too.
// Views that hold something of their own (scroll views, text inputs, the
// navigation container) go through packages/kit/src/keptViews.tsx, so a new
// version of the app does not lose it; and a component's key is noted (keep.tsx).
// Everything else is created exactly as before.
import { FlatList, Image, Pressable, ScrollView, SectionList, Switch, TextInput, TouchableHighlight, TouchableOpacity } from 'react-native';
import { noteKey } from '../../../packages/kit/src/keep';
import { KeptInput, KeptNavigation, KeptScroll } from '../../../packages/kit/src/keptViews';
import { TaggedHost, type TagKind } from '../../../packages/kit/src/registry';

const HOST_TAGS = new Map<unknown, { kind: TagKind; name: string }>([
  [Pressable, { kind: 'button', name: 'Pressable' }],
  [TouchableOpacity, { kind: 'button', name: 'TouchableOpacity' }],
  [TouchableHighlight, { kind: 'button', name: 'TouchableHighlight' }],
  [Image, { kind: 'picture', name: 'Image' }],
  [Switch, { kind: 'switch', name: 'Switch' }],
]);

const KEPT = new Map<unknown, unknown>([
  [ScrollView, KeptScroll],
  [FlatList, KeptScroll],
  [SectionList, KeptScroll],
]);
/** Libraries the host loads only when an app asks for them: their views are known then (loader.ts). */
export function keepViewsOf(module: string, exports: any) {
  if (module === '@react-navigation/native') KEPT.set(exports.NavigationContainer, KeptNavigation);
  if (module === '@shopify/flash-list') KEPT.set(exports.FlashList, KeptScroll);
}

type Runtime = { Fragment: unknown; jsx: (t: unknown, p: unknown, k?: unknown) => unknown; jsxs: (t: unknown, p: unknown, k?: unknown) => unknown };

/** Usage tracking (SPEC 4.4, runtime/usage.ts): wraps an element's handlers, given its source. */
export type Track = (type: unknown, props: Record<string, unknown>, source: { fileName?: string; lineNumber?: number; columnNumber?: number }) => Record<string, unknown>;

export function makeJsxDevRuntime(rt: Runtime, track?: Track) {
  return {
    Fragment: rt.Fragment,
    jsxDEV(type: unknown, props: Record<string, unknown>, key: unknown, isStatic: boolean, source: unknown) {
      const build = isStatic ? rt.jsxs : rt.jsx;
      const make = (t: unknown, p: unknown, k: unknown) => {
        const el = build(t, p, k);
        if (k != null) noteKey(t, el as { props?: object; key?: unknown });
        return el;
      };
      if (track && source && props) props = track(type, props, source as object);
      if (source && type && (typeof type === 'function' || typeof type === 'object')) {
        if ((type as { hatchKind?: string }).hatchKind) return make(type, { ...props, hatchSource: source }, key);
        const kept = KEPT.get(type);
        if (kept) return make(kept, { ...props, keptType: type }, key);
        const host = HOST_TAGS.get(type);
        if (type === TextInput) return make(KeptInput, { ...props, keptType: TaggedHost, hatchTagType: type, hatchTagKind: 'field', hatchTagName: 'TextInput', hatchSource: source }, key);
        if (host) return make(TaggedHost, { ...props, hatchTagType: type, hatchTagKind: host.kind, hatchTagName: host.name, hatchSource: source }, key);
      }
      return make(type, props, key);
    },
  };
}
