// Fixture for emptyState.check.mjs: the Deep Focus empty state (owner report
// 2026-12-06), alone, in a Card, with an action, and with no icon.
import React from 'react';
import { Screen, AppBar, EmptyState, Card } from '@hatch/kit';

const title = 'Your focus adds up here';
const body = "Finish a session and you'll see today's time, your streak and the last 7 days.";

export default function App() {
  return (
    <>
      <AppBar title="Deep Focus" />
      <Screen>
        <Card>
          <EmptyState icon="timer-outline" title={title} body={body} />
        </Card>
        <EmptyState icon="chart-bar" title={title} body={body} action={{ label: 'Start a session', onPress: () => {} }} />
        <EmptyState title={title} body={body} />
      </Screen>
    </>
  );
}
