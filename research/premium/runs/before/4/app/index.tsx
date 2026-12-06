import React from 'react';
import { View } from 'react-native';
import {
  AppBar, Screen, Text, Section, List, ListItem, Card, EmptyState, Progress, useTheme, useHaptics,
} from '@hatch/kit';
import hatch, { type Actions } from 'hatch';

type Ev = {
  id: string; start: number; end: number; title: string; allDay: boolean; location: string | null;
};

// Saturday 00:00 of this weekend (current weekend if today is Sat/Sun).
function weekendStart(now = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const offset = day === 6 ? 0 : day === 0 ? -1 : 6 - day;
  d.setDate(d.getDate() + offset);
  return d;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

async function loadWeekend(): Promise<{ sat: Date; sun: Date; satEvents: Ev[]; sunEvents: Ev[] }> {
  const sat = weekendStart();
  const sun = addDays(sat, 1);
  const mon = addDays(sat, 2);
  const events = (await hatch.calendar.events({ from: sat, to: mon })) as Ev[];
  const onDay = (start: Date, end: Date) =>
    events.filter((e) => e.start < end.getTime() && e.end > start.getTime());
  return { sat, sun, satEvents: onDay(sat, sun), sunEvents: onDay(sun, mon) };
}

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function dateLabel(d: Date): string {
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

function summary(events: Ev[]): string {
  if (events.length === 0) return 'nothing planned';
  const names = events.slice(0, 2).map((e) => e.title || 'Busy');
  const more = events.length > 2 ? ` and ${events.length - 2} more` : '';
  return names.join(', ') + more;
}

export const actions: Actions = {
  weekendPlans: async () => {
    const { satEvents, sunEvents } = await loadWeekend();
    if (satEvents.length + sunEvents.length === 0) return 'Nothing planned this weekend.';
    return `Saturday: ${summary(satEvents)}. Sunday: ${summary(sunEvents)}.`;
  },
};

function DayCard({ date, events, isToday }: { date: Date; events: Ev[]; isToday: boolean }) {
  const { space } = useTheme();
  return (
    <Section title={isToday ? `Today, ${dateLabel(date)}` : dateLabel(date)}>
      {events.length === 0 ? (
        <Card variant="filled">
          <View style={{ padding: space.lg }}>
            <Text variant="body" color="onSurfaceVariant">Nothing planned. A free day.</Text>
          </View>
        </Card>
      ) : (
        <List>
          {events.map((e) => (
            <ListItem
              key={`${e.id}-${e.start}`}
              icon={e.allDay ? 'calendar-today' : 'clock-outline'}
              title={e.title || 'Busy'}
              supporting={[
                e.allDay ? 'All day' : `${timeOf(e.start)} - ${timeOf(e.end)}`,
                e.location,
              ].filter(Boolean).join(' · ')}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

export default function App() {
  const haptics = useHaptics();
  const [state, setState] = React.useState<
    | { kind: 'loading' }
    | { kind: 'blocked' }
    | { kind: 'failed' }
    | { kind: 'ready'; sat: Date; sun: Date; satEvents: Ev[]; sunEvents: Ev[] }
  >({ kind: 'loading' });

  const load = React.useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const r = await loadWeekend();
      setState({ kind: 'ready', ...r });
    } catch (e: any) {
      setState({ kind: e?.code === 'ERR_HATCH_NOT_ALLOWED' ? 'blocked' : 'failed' });
    }
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const today = new Date();
  const sameDay = (d: Date) => d.toDateString() === today.toDateString();

  return (
    <>
      <AppBar
        title="This weekend"
        actions={[{ icon: 'refresh', label: 'Refresh', onPress: () => { haptics.tap(); load(); } }]}
      />
      <Screen>
        {state.kind === 'loading' && <Progress />}
        {state.kind === 'blocked' && (
          <EmptyState
            icon="calendar-lock"
            title="Can't see your calendar"
            body="Allow this app to read your calendar to see your weekend."
            action={{ label: 'Try again', onPress: load }}
          />
        )}
        {state.kind === 'failed' && (
          <EmptyState
            icon="calendar-alert"
            title="Couldn't load your calendar"
            body="Try again in a moment."
            action={{ label: 'Try again', onPress: load }}
          />
        )}
        {state.kind === 'ready' && (
          <>
            <DayCard date={state.sat} events={state.satEvents} isToday={sameDay(state.sat)} />
            <DayCard date={state.sun} events={state.sunEvents} isToday={sameDay(state.sun)} />
          </>
        )}
      </Screen>
    </>
  );
}
