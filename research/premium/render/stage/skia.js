// Stage stand-in for Skia: the shapes Hatch draws, as one still SVG frame.
import React from 'react';
import { View, StyleSheet } from 'react-native';
const v = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const bus = globalThis.__reaBus || (globalThis.__reaBus = new Set());
let ids = 0;
export const Canvas = ({ style, children }) => {
  const [, bump] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { let due = false; const f = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; bump(); }); } }; bus.add(f); return () => bus.delete(f); }, []);
  return React.createElement(View, { style: [style, { pointerEvents: 'none' }] }, React.createElement('svg', { style: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%', overflow: 'visible' } }, children));
};
const paint = (p) => ({ opacity: v(p.opacity), ...(p.style === 'stroke' ? { fill: 'none', stroke: v(p.color), strokeWidth: v(p.strokeWidth), strokeLinecap: p.strokeCap, strokeLinejoin: p.strokeJoin } : { fill: v(p.color) ?? 'currentColor' }) });
const fills = (children) => React.Children.toArray(children).find((c) => c && (c.type === LinearGradient || c.type === RadialGradient));
const withFill = (p, el) => {
  const g = fills(p.children);
  if (!g) return el(paint(p));
  const id = `g${ids++}`;
  const stops = (v(g.props.colors) || []).map((c, i, a) => React.createElement('stop', { key: i, offset: g.props.positions ? v(g.props.positions)[i] : i / (a.length - 1 || 1), stopColor: String(c).slice(0, 7), stopOpacity: /^#.{8}$/.test(c) ? parseInt(c.slice(7), 16) / 255 : /rgba?\(.*,\s*0\)|transparent/.test(c) ? 0 : 1 }));
  const c = v(g.props.c), s = v(g.props.start), e = v(g.props.end);
  const def = g.type === RadialGradient ? React.createElement('radialGradient', { id, gradientUnits: 'userSpaceOnUse', cx: c?.x, cy: c?.y, r: v(g.props.r) }, stops) : React.createElement('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: s?.x, y1: s?.y, x2: e?.x, y2: e?.y }, stops);
  return React.createElement(React.Fragment, null, React.createElement('defs', null, def), el({ ...paint(p), [p.style === 'stroke' ? 'stroke' : 'fill']: `url(#${id})` }));
};
const trim = (p) => { const a = v(p.start) ?? 0, b = v(p.end) ?? 1; return a === 0 && b === 1 ? {} : { pathLength: 1, strokeDasharray: `${Math.max(0, b - a)} 2`, strokeDashoffset: -a }; };
export const Path = (p) => withFill(p, (a) => React.createElement('path', { ...a, ...trim(p), d: String(v(p.path) ?? ''), filter: React.Children.toArray(p.children).some((c) => c.type === BlurMask) ? 'blur(3px)' : undefined }));
export const Circle = (p) => withFill(p, (a) => React.createElement('circle', { ...a, cx: v(p.cx) ?? v(p.c)?.x, cy: v(p.cy) ?? v(p.c)?.y, r: Math.max(0, v(p.r) || 0) }));
export const Rect = (p) => withFill(p, (a) => React.createElement('rect', { ...a, x: v(p.x), y: v(p.y), width: Math.max(0, v(p.width) || 0), height: Math.max(0, v(p.height) || 0) }));
export const RoundedRect = (p) => withFill(p, (a) => React.createElement('rect', { ...a, x: v(p.x), y: v(p.y), width: v(p.width), height: v(p.height), rx: v(p.r) }));
export const Points = (p) => React.createElement('g', { opacity: v(p.opacity) }, (v(p.points) || []).map((q, i) => React.createElement('circle', { key: i, cx: q.x, cy: q.y, r: (v(p.strokeWidth) || 2) / 2, fill: v(p.color) })));
export const Group = (p) => React.createElement('g', { opacity: v(p.opacity), transform: (v(p.transform) || []).map((t) => ('translateX' in t ? `translate(${v(t.translateX)} 0)` : 'translateY' in t ? `translate(0 ${v(t.translateY)})` : 'scale' in t ? `scale(${v(t.scale)})` : 'rotate' in t ? `rotate(${(v(t.rotate) * 180) / Math.PI})` : '')).join(' ') || undefined }, p.children);
const Nothing = () => null;
export function LinearGradient() { return null; }
export function RadialGradient() { return null; }
export function BlurMask() { return null; }
export const Line = Nothing, Paint = Nothing, Blur = Nothing, Text = Nothing, Image = Nothing, Shadow = Nothing;
export const vec = (x, y) => ({ x, y });
const builder = () => { let d = ''; const b = { moveTo: (x, y) => ((d += `M${x} ${y}`), b), lineTo: (x, y) => ((d += `L${x} ${y}`), b), cubicTo: (...a) => ((d += `C${a.join(' ')}`), b), quadTo: (...a) => ((d += `Q${a.join(' ')}`), b), close: () => ((d += 'Z'), b), addCircle: (x, y, r) => ((d += `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`), b), reset: () => ((d = ''), b), build: () => ({ toString: () => d }), detach: () => ({ toString: () => d }), toString: () => d, copy: () => ({ toString: () => d }), getBounds: () => ({ x: 0, y: 0, width: 24, height: 24 }) }; return b; };
export const Skia = { Path: { Make: builder, MakeFromSVGString: (s) => ({ ...builder(), toString: () => s }) }, PathBuilder: { Make: builder }, Color: (c) => c, Point: vec, XYWHRect: (x, y, width, height) => ({ x, y, width, height }), Paint: () => ({}), Image: { MakeImageFromEncoded: (d) => (d ? { width: () => 800, height: () => 600 } : null) }, Data: { fromBase64: () => null, fromURI: async () => ({}) }, Surface: { Make: () => ({ getCanvas: () => ({ drawImageRect() {} }), flush() {}, makeImageSnapshot: () => ({ encodeToBase64: () => '' }) }) } };
export const ImageFormat = {};
export const makeImageFromView = async () => null;
export const useClock = () => React.useRef({ value: 900 }).current;
export const useFont = () => null, useImage = () => null;
export const usePathValue = (f) => { const r = React.useRef(f); r.current = f; return React.useRef({ get value() { const b = builder(); r.current(b); return b.toString(); } }).current; };
export default {};
