// Which home page the wallpaper was last told about (0..1). Home tells Android through
// hatch.launcher.wallpaper.setOffsets; the glass follows the same call, so both move together.
let at = 0.5;
const listeners = new Set<(x: number) => void>();

export function movedTo(x: number) {
  if (x === at) return;
  at = x;
  listeners.forEach((l) => l(x));
}
export const wallpaperAt = () => at;
export function onMoved(l: (x: number) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
