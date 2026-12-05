// The host's react/jsx-dev-runtime for mini-app bundles. The bundler builds
// with esbuild jsxDev (hatchd/bundler/bundle.mjs), so every element arrives
// here with its {fileName, lineNumber, columnNumber}. React's production
// jsx-dev-runtime has no jsxDEV at all, so this maps it onto the app's own
// (guarded) jsx-runtime and keeps the source only where point-at uses it:
//   - kit components (marked with tagKind) get it as the `hatchSource` prop;
//   - a few React Native components an app uses directly are wrapped in the
//     kit's TaggedHost, so they can be pointed at too.
// Everything else is created exactly as before.
import { Image, Pressable, Switch, TextInput, TouchableHighlight, TouchableOpacity } from 'react-native';
import { TaggedHost, type TagKind } from '../../../packages/kit/src/registry';

const HOST_TAGS = new Map<unknown, { kind: TagKind; name: string }>([
  [Pressable, { kind: 'button', name: 'Pressable' }],
  [TouchableOpacity, { kind: 'button', name: 'TouchableOpacity' }],
  [TouchableHighlight, { kind: 'button', name: 'TouchableHighlight' }],
  [Image, { kind: 'picture', name: 'Image' }],
  [TextInput, { kind: 'field', name: 'TextInput' }],
  [Switch, { kind: 'switch', name: 'Switch' }],
]);

type Runtime = { Fragment: unknown; jsx: (t: unknown, p: unknown, k?: unknown) => unknown; jsxs: (t: unknown, p: unknown, k?: unknown) => unknown };

export function makeJsxDevRuntime(rt: Runtime) {
  return {
    Fragment: rt.Fragment,
    jsxDEV(type: unknown, props: Record<string, unknown>, key: unknown, isStatic: boolean, source: unknown) {
      const make = isStatic ? rt.jsxs : rt.jsx;
      if (source && type && (typeof type === 'function' || typeof type === 'object')) {
        if ((type as { hatchKind?: string }).hatchKind) return make(type, { ...props, hatchSource: source }, key);
        const host = HOST_TAGS.get(type);
        if (host) return make(TaggedHost, { ...props, hatchTagType: type, hatchTagKind: host.kind, hatchTagName: host.name, hatchSource: source }, key);
      }
      return make(type, props, key);
    },
  };
}
