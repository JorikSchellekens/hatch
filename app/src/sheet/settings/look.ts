// Writes what the person chose. Home's own values go through home (kit HomeLook); the rest is ui.json, a file of the
// home app, and theme.json, which only the engine writes.
import HatchLauncher from '../../../../modules/hatch-launcher';
import { reloadUi } from '../../ui/useHatchUi';
import { withUi, type UiChange } from './values';

let writing: Promise<void> = Promise.resolve();
/** One after the other: each starts from what the one before it wrote. */
export function writeUi(change: UiChange): Promise<void> {
  const next = writing.then(async () => {
    if (!HatchLauncher) return;
    const text = withUi(await HatchLauncher.readHomeFile('ui.json'), change);
    if (text === null) return;
    await HatchLauncher.writeHomeFile('ui.json', text);
    reloadUi();
  });
  writing = next.catch(() => {});
  return next;
}
