// CIELAB, the same numbers as AppIcon.kt.
export const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const gam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fi = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
export function toLab([r, g, b]) {
  r = lin(r); g = lin(g); b = lin(b);
  const x = (0.41233895 * r + 0.35762064 * g + 0.18051042 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.01932141 * r + 0.11916382 * g + 0.95034478 * b) / 1.08883;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
export function fromLab(l, a, b) {
  const fy = (l + 16) / 116;
  const x = fi(fy + a / 500) * 0.95047, y = fi(fy), z = fi(fy - b / 200) * 1.08883;
  const rgb = [3.2413774792 * x - 1.5376652402 * y - 0.4988163056 * z, -0.9691452513 * x + 1.8758853451 * y + 0.0415550574 * z, 0.0556434309 * x - 0.2040259135 * y + 1.0572251624 * z];
  if (rgb.some((v) => v < -1e-4 || v > 1 + 1e-4)) return null;
  return rgb.map((v) => Math.round(gam(Math.min(1, Math.max(0, v))) * 255));
}
