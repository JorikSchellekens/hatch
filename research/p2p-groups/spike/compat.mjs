// Runs the spike under Bare, Node or Bun with the same code.
const isBare = typeof globalThis.Bare !== 'undefined';
export const fs = isBare ? (await import('bare-fs')).default : (await import('node:fs')).default;
export const os = isBare ? (await import('bare-os')).default : (await import('node:os')).default;
export const path = isBare ? (await import('bare-path')).default : (await import('node:path')).default;
export const argv = isBare ? Bare.argv : process.argv;
export const exit = (c) => (isBare ? Bare.exit(c) : process.exit(c));
export const runtime = isBare ? `bare ${Bare.version}` : typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
export const platform = isBare ? `${Bare.platform}-${Bare.arch}` : `${process.platform}-${process.arch}`;
export const now = () => Date.now();
export function tmpdir(prefix) {
  const d = path.join(os.tmpdir(), prefix + Math.random().toString(16).slice(2));
  fs.mkdirSync(d, { recursive: true });
  return d;
}
