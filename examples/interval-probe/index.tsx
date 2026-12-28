import React from 'react';
import { AppBar, Screen, Text, useRules } from '@hatch/kit';
import hatch, { type Actions, type Rule } from 'hatch';

const rule: Rule = {
  id: 'quarter-hour',
  name: 'Log the time every 15 minutes',
  when: { type: 'interval', minutes: 15 },
  do: [{ type: 'action', action: 'logTime' }],
};

export const actions: Actions = {
  logTime() {
    const time = new Date().toISOString();
    hatch.app.log('Interval probe', time);
    return time;
  },
};

export default function IntervalProbe() {
  const { rules, error } = useRules();
  const [setupError, setSetupError] = React.useState('');
  React.useEffect(() => {
    // Re-register on every open to exercise the runtime rule replacement path.
    void hatch.automations.set([rule]).catch((e) => setSetupError(String(e?.message ?? e)));
  }, []);
  const next = rules.find((entry) => entry.id === rule.id)?.next;
  return (
    <>
      <AppBar title="Interval Probe" />
      <Screen>
        <Text>{setupError || error || (next ? `Next run ${new Date(next).toLocaleString()}` : 'Waiting for a schedule')}</Text>
      </Screen>
    </>
  );
}
