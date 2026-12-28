// Rules (SPEC 6.9): a rule's `action` step (and a notification button) runs
// here, in the shared React instance, with no screen. Native Rules.kt starts
// this headless task ("HatchAutomation") and waits for HatchEngine.automationResult.
// The action gets (params, {via: "rule", rule, event}).
// The same runner as the bar's actions (runtime/actions.ts): bundle evaluated
// without mounting, apps from other people refused, a 5 s limit.
import { AppRegistry } from 'react-native';

type TaskData = { callId: string; appId: string; action: string; params?: string; event?: string; rule?: string };

export function registerAutomationTask() {
  AppRegistry.registerHeadlessTask('HatchAutomation', () => async (data: TaskData) => {
    const HatchEngine = (require('../../../modules/hatch-engine') as typeof import('../../../modules/hatch-engine')).default;
    let answer: { ok: boolean; text?: string; error?: string; ms?: number };
    try {
      const { installGlobalErrorHandler }: typeof import('./errors') = require('./errors');
      installGlobalErrorHandler();
      const params = data.params ? (JSON.parse(data.params) as Record<string, unknown>) : {};
      let event: Record<string, string> = {};
      try {
        event = data.event ? (JSON.parse(data.event) as Record<string, string>) : {};
      } catch {}
      const { actionRunner }: typeof import('./actionHost') = require('./actionHost');
      const r = await actionRunner().run(data.appId, data.action, params, { via: 'rule', rule: data.rule || undefined, event });
      answer = r.ok ? { ok: true, text: r.text, ms: r.ms } : { ok: false, error: (r.detail ?? r.error).slice(0, 200), ms: r.ms };
    } catch (e) {
      answer = { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    try {
      HatchEngine.automationResult(data.callId, JSON.stringify(answer));
    } catch {}
  });
}
