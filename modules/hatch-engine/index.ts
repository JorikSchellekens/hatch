import { NativeModule, requireNativeModule } from 'expo';
import type { EngineMode, EngineStatus } from '../../app/src/engine/types';

type Events = { onStatus(s: EngineStatus): void; onMorning(e: { json: string }): void };

declare class HatchEngineNative extends NativeModule<Events> {
  status(): EngineStatus;
  start(): void;
  restart(): void;
  mode(): EngineMode;
  setMode(mode: EngineMode): void;
  claudeVersion(): string;
  /** The morning notification's payload ({appId, name, since} JSON) if Hatch was opened from it; once. */
  takeMorning(): string | null;
  /** The headless task "HatchAutomation" finished (app/src/runtime/automationTask.ts, SPEC 6.9). */
  automationResult(callId: string, json: string): void;
}

/** The v2 engine (dev.hatch.engine.EngineV2). Use app/src/engine/hatchEngine.ts, not this. */
export default requireNativeModule<HatchEngineNative>('HatchEngine');
