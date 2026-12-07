// JS facade for Hatch's self-update (SelfUpdate.kt, SPEC 10). Host code only:
// the rescue screen's version row and the bar's one-time "Hatch updated" note.
// Optional: null when the native side is missing, so callers show nothing.
import { NativeModule, requireOptionalNativeModule } from 'expo';
import type { UpdateStatus } from '../../app/src/rescue/update';

type Events = { onStatus(s: UpdateStatus): void };

declare class HatchUpdateNative extends NativeModule<Events> {
  status(): UpdateStatus;
  /** Check now; downloads on Wi-Fi; installs only when no change runs and the screen is off. */
  checkNow(): void;
  /** Check, download on any network, and install as soon as no change runs. */
  installNow(): void;
  /** Settings > Install unknown apps > Hatch. */
  openAllowSettings(): void;
  /** The versionCode Hatch was just updated to, once; null otherwise. */
  takeUpdatedNote(): number | null;
}

export default requireOptionalNativeModule<HatchUpdateNative>('HatchUpdate');
