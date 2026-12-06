// Automations (SPEC 6.9): an automation's `action` step runs here, in the
// shared React instance, with no screen. Native Automations.kt starts this
// headless task ("HatchAutomation") and waits for HatchEngine.automationResult.
// The same runner as the bar's actions (runtime/actions.ts): bundle evaluated
// without mounting, apps from other people refused, a 5 s limit.
import { AppRegistry } from 'react-native';
import HatchEngine from '../../../modules/hatch-engine';
import { actionRunner } from './actionHost';

type TaskData = { callId: string; appId: string; action: string; params?: string };

export function registerAutomationTask() {
  AppRegistry.registerHeadlessTask('HatchAutomation', () => async (data: TaskData) => {
    let answer: { ok: boolean; text?: string; error?: string; ms?: number };
    try {
      const params = data.params ? (JSON.parse(data.params) as Record<string, unknown>) : {};
      const r = await actionRunner().run(data.appId, data.action, params);
      answer = r.ok ? { ok: true, text: r.text, ms: r.ms } : { ok: false, error: r.error, ms: r.ms };
    } catch (e) {
      answer = { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    try {
      HatchEngine.automationResult(data.callId, JSON.stringify(answer));
    } catch {}
  });
}
