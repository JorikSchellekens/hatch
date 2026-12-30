// A drawing with colours of its own as a lens (DESIGN 8): apps you made are round lenses of one
// colour with a white sign, whatever they were drawn like. Here a full icon.svg is taken apart
// into its ground, its sign and its strongest colour. The phone draws from the result
// (AppIcon.kt renderLens), so this runs in one place only.
import { toLab } from './iconcolour.mjs';

/** What decides, in CIELAB distances and shares of the round icon. */
export const LENS = {
  /** The ring where the ground is looked for, in radii. */
  ring: [0.84, 0.97],
  /** At least this much of the ring is ground, or the picture has none. */
  ground: 0.6,
  /** A ground with less chroma is white, grey or black, and a light one with less than `pale` is a tint: the colour comes from the sign. */
  plain: 25,
  pale: [80, 45],
  /** A sign covers this much of the circle, or it is a picture and stays one. */
  sign: [0.012, 0.68],
  /** How much of the white the darker of two inks gets, so shapes that touch stay apart. */
  second: 0.5,
};

const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];

/** a*x + b*y + c through the values, by least squares: a ground can be a gradient. */
function plane(pts, k) {
  let xx = 0, xy = 0, yy = 0, x = 0, y = 0, n = 0, xv = 0, yv = 0, v = 0;
  for (const p of pts) {
    xx += p.u * p.u; xy += p.u * p.v; yy += p.v * p.v; x += p.u; y += p.v; n++;
    xv += p.u * p.lab[k]; yv += p.v * p.lab[k]; v += p.lab[k];
  }
  const det = xx * (yy * n - y * y) - xy * (xy * n - y * x) + x * (xy * y - yy * x);
  if (Math.abs(det) < 1e-9) return [0, 0, v / n];
  return [
    (xv * (yy * n - y * y) - xy * (yv * n - y * v) + x * (yv * y - yy * v)) / det,
    (xx * (yv * n - v * y) - xv * (xy * n - y * x) + x * (xy * v - yv * x)) / det,
    (xx * (yy * v - y * yv) - xy * (xy * v - yv * x) + xv * (xy * y - yy * x)) / det,
  ];
}

/**
 * {cov, colour} of an n x n RGBA icon: how much of the white sign each pixel gets (0 to 1) and
 * the lens's colour as #rrggbb (null: it has none, the app's own `color` is used). Null when it
 * has no ground with a sign on it: a photo or a painting stays as it is, cut round.
 */
export function signOf(rgba, n) {
  const px = [];
  for (let k = 0; k < n * n; k++) {
    const u = (2 * ((k % n) + 0.5)) / n - 1, v = (2 * (Math.floor(k / n) + 0.5)) / n - 1, r = Math.hypot(u, v);
    if (r > 1) continue;
    const a = rgba[k * 4 + 3] / 255;
    // See-through parts count as white: a drawing without a ground is made for a light one.
    const rgb = [0, 1, 2].map((i) => rgba[k * 4 + i] * a + 255 * (1 - a));
    px.push({ k, u, v, r, rgb, lab: toLab(rgb) });
  }
  const ring = px.filter((p) => p.r >= LENS.ring[0] && p.r <= LENS.ring[1]);
  let fit = [0, 1, 2].map((k) => [0, 0, median(ring.map((p) => p.lab[k]))]);
  const off = (p) => Math.hypot(...fit.map(([a, b, c], k) => p.lab[k] - (a * p.u + b * p.v + c)));
  let near = 30, on = ring;
  for (let again = 0; again < 3; again++) {
    on = ring.filter((p) => off(p) <= near);
    if (on.length < ring.length * LENS.ground) return null;
    fit = [0, 1, 2].map((k) => plane(on, k));
    near = 3 * median(on.map(off)) + 6;
  }
  const dist = px.map(off);
  const far = dist.slice().sort((a, b) => a - b)[Math.floor(dist.length * 0.985)];
  if (far < near + 12) return null;
  const cov = new Float32Array(n * n);
  let ink = 0, up = 0, down = 0;
  px.forEach((p, i) => {
    p.c = Math.min(1, Math.max(0, (dist[i] - near) / (0.55 * far - Math.min(near, 0.3 * far))));
    p.up = p.lab[0] - (fit[0][0] * p.u + fit[0][1] * p.v + fit[0][2]);
    ink += p.c;
    if (p.up > 8) up += p.c;
    else if (p.up < -8) down += p.c;
  });
  const share = ink / px.length;
  if (share < LENS.sign[0] || share > LENS.sign[1]) return null;
  const ground = on.reduce((s, p) => s.map((v, i) => v + p.rgb[i] / on.length), [0, 0, 0]);
  const chroma = ([, a, b]) => Math.hypot(a, b);
  const [light] = toLab(ground), strong = chroma(toLab(ground));
  const coloured = strong >= LENS.plain && !(light > LENS.pale[0] && strong < LENS.pale[1]);
  // Two inks on a colour, one light and one dark: both turn white, the dark one fainter.
  const two = coloured && Math.min(up, down) > 0.12 * ink;
  for (const p of px) cov[p.k] = two && p.up < -8 ? p.c * LENS.second : p.c;
  return { cov, colour: hex(coloured ? ground : strongest(px, chroma)) };
}

/** The colour there is most of, weighed by how strong it is. */
function strongest(px, chroma) {
  const bins = Array.from({ length: 24 }, () => ({ w: 0, rgb: [0, 0, 0] }));
  for (const p of px) {
    const c = chroma(p.lab);
    if (c < LENS.plain) continue;
    const b = bins[Math.floor(((Math.atan2(p.lab[2], p.lab[1]) + Math.PI) / (2 * Math.PI)) * 24) % 24];
    b.w += c;
    p.rgb.forEach((v, i) => (b.rgb[i] += v * c));
  }
  const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
  return best.w > px.length * 0.01 * LENS.plain ? best.rgb.map((v) => v / best.w) : null;
}
const hex = (rgb) => rgb && `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
