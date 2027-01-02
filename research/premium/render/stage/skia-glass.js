// Real Skia for the glass (app/src/glass) on the stage: the same SkSL, the same uniforms and the
// same code that makes the copies, through react-native-skia's own CanvasKit layer. Only the few
// elements Glass.tsx draws with are stood in for here, one frame at a time.
import React from 'react';
import { JsiSkApi } from '../../../../node_modules/@shopify/react-native-skia/lib/module/skia/web/JsiSkia.js';
import { JsiSkSurface } from '../../../../node_modules/@shopify/react-native-skia/lib/module/skia/web/JsiSkSurface.js';
import { processUniforms } from '../../../../node_modules/@shopify/react-native-skia/lib/module/skia/types/Shader/Shader.js';
export * from '../../../../node_modules/@shopify/react-native-skia/lib/module/skia/types/index.js';

let kit = null;
let api = null, gpu = null;
export const load = async () => {
  await new Promise((r, j) => document.head.append(Object.assign(document.createElement('script'), { src: '/canvaskit.js', onload: r, onerror: j })));
  kit = await globalThis.CanvasKitInit({ locateFile: (f) => `/${f}` });
  api = JsiSkApi(kit);
  gpu = kit.MakeWebGLContext(kit.GetWebGLContext(gl, { preserveDrawingBuffer: 1 }));
  screen = kit.MakeOnScreenGLSurface(gpu, gl.width, gl.height, kit.ColorSpace.SRGB);
};
// One graphics context for everything: a browser gives a page only a few.
const Surface = { MakeOffscreen: (w, h) => new JsiSkSurface(kit, kit.MakeRenderTarget(gpu, w, h)) };
export const Skia = new Proxy({}, { get: (_, k) => (k === 'Surface' ? Surface : api[k]) });

const v = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const bus = globalThis.__reaBus || (globalThis.__reaBus = new Set());
const D = 2;
const gl = Object.assign(document.createElement('canvas'), { width: innerWidth * D, height: innerHeight * D });
let screen = null;
export const Rect = () => null, Shader = () => null, ImageShader = () => null;

export function Canvas({ children }) {
  const el = React.useRef(null);
  const now = React.useRef(children);
  now.current = children;
  const draw = React.useCallback(() => {
    const c = el.current;
    if (!c) return;
    const surface = screen;
    const canvas = surface.getCanvas();
    canvas.clear(kit.TRANSPARENT);
    canvas.save();
    canvas.scale(D, D);
    const rect = v(now.current.props.rect);
    const { source, uniforms, children: images } = now.current.props.children.props;
    const shaders = React.Children.toArray(images).map(({ props: { image, rect: r } }) =>
      image.makeShaderOptions(0, 0, 1, 0, api.Matrix().translate(r.x, r.y).scale(r.width / image.width(), r.height / image.height())));
    const paint = new kit.Paint();
    paint.setShader(source.makeShaderWithChildren(processUniforms(source, v(uniforms)), shaders).ref);
    canvas.drawRect(kit.XYWHRect(rect.x, rect.y, rect.width, rect.height), paint);
    canvas.restore();
    surface.flush();
    // It is drawn off screen, in the one graphics context, and shown here.
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(gl, 0, 0);
    globalThis.__glassFrames = (globalThis.__glassFrames || 0) + 1;
  }, []);
  React.useEffect(() => {
    let due = false;
    const f = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; draw(); }); } };
    f();
    bus.add(f);
    return () => bus.delete(f);
  }, [draw, children]);
  return React.createElement('canvas', { ref: el, width: innerWidth * D, height: innerHeight * D, style: { position: 'absolute', left: 0, top: 0, width: innerWidth, height: innerHeight, pointerEvents: 'none' } });
}
