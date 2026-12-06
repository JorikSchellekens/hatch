import React from 'react';
import { AppState, View } from 'react-native';
import * as Localization from 'expo-localization';
import {
  AppBar, Screen, Text, Hero, Section, List, ListItem, EmptyState,
  SegmentedButtons, Appear, Progress, Icon, useTheme, useHaptics,
} from '@hatch/kit';
import hatch, { type Actions, type CalendarEvent } from 'hatch';

// ---- dates ----------------------------------------------------------------------

const DAY = 86400000;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Which = 'this' | 'next';

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Saturday of the weekend we mean: today's if it is the weekend, otherwise the coming one. */
function weekendStart(which: Which, now = new Date()): Date {
  const today = startOfDay(now);
  const dow = today.getDay();
  const sat = dow === 6 ? today : dow === 0 ? addDays(today, -1) : addDays(today, 6 - dow);
  return which === 'next' ? addDays(sat, 7) : sat;
}

const uses24h = (() => {
  try { return Localization.getCalendars()[0]?.uses24hourClock ?? false; } catch { return false; }
})();

function time(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const mm = m < 10 ? `0${m}` : `${m}`;
  if (uses24h) return `${h < 10 ? `0${h}` : h}:${mm}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${mm}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

function dateRange(sat: Date): string {
  const sun = addDays(sat, 1);
  if (sat.getMonth() === sun.getMonth()) return `${sat.getDate()} - ${sun.getDate()} ${MONTHS[sat.getMonth()]}`;
  return `${sat.getDate()} ${MONTHS[sat.getMonth()].slice(0, 3)} - ${sun.getDate()} ${MONTHS[sun.getMonth()].slice(0, 3)}`;
}

// ---- the weekend, worked out ------------------------------------------------------

type Day = {
  key: string;
  name: string;
  date: Date;
  allDay: CalendarEvent[];
  timed: CalendarEvent[];
  past: boolean;
};

function splitDays(events: CalendarEvent[], sat: Date): Day[] {
  const today = startOfDay(new Date()).getTime();
  return [0, 1].map((i) => {
    const date = addDays(sat, i);
    const from = date.getTime();
    const to = addDays(date, 1).getTime();
    const on = events.filter((e) => e.start < to && e.end > from);
    return {
      key: String(from),
      name: DAY_NAMES[date.getDay()],
      date,
      allDay: on.filter((e) => e.allDay),
      timed: on.filter((e) => !e.allDay).sort((a, b) => a.start - b.start),
      past: from < today,
    };
  });
}

function count(d: Day): number {
  return d.allDay.length + d.timed.length;
}

/** One short sentence about a day, the way a friend would put it. */
function daySentence(d: Day): string {
  const n = count(d);
  if (n === 0) return `${d.name} is free.`;
  if (d.timed.length === 0) return `${d.name}: ${d.allDay[0].title}.`;
  const first = d.timed[0];
  const lastEnd = Math.max(...d.timed.map((e) => e.end));
  const noon = d.date.getTime() + 12 * 3600000;
  const five = d.date.getTime() + 17 * 3600000;
  if (d.timed.length >= 3) return `${d.name} is busy.`;
  if (first.start >= noon) return `${d.name} is free until ${time(first.start)}.`;
  if (lastEnd <= five) return `${d.name} is free after ${time(lastEnd)}.`;
  const more = n - 1;
  return `${d.name}: ${first.title} at ${time(first.start)}${more ? `, then ${more} more` : ''}.`;
}

function weekendSentence(days: Day[]): string {
  const upcoming = days.filter((d) => !d.past);
  const shown = upcoming.length ? upcoming : days;
  if (shown.every((d) => count(d) === 0)) {
    return shown.length === 2 ? 'Nothing on Saturday or Sunday. All yours.' : 'Nothing else planned. Enjoy the rest of it.';
  }
  return shown.map(daySentence).join(' ');
}

const ICONS: [RegExp, string][] = [
  [/birthday|bday|verjaardag/i, 'cake-variant'],
  [/dinner|lunch|brunch|breakfast|restaurant|eten/i, 'silverware-fork-knife'],
  [/coffee|koffie|cafe/i, 'coffee'],
  [/drinks|bar|pub|borrel|beer/i, 'glass-cocktail'],
  [/run|race|marathon/i, 'run'],
  [/gym|workout|training|yoga|pilates|swim/i, 'dumbbell'],
  [/football|soccer|tennis|padel|match|game/i, 'trophy-outline'],
  [/flight|fly|airport|vlucht/i, 'airplane'],
  [/train|trein/i, 'train'],
  [/movie|film|cinema|bios/i, 'movie-open-outline'],
  [/concert|gig|festival|music/i, 'music'],
  [/party|feest/i, 'party-popper'],
  [/doctor|dentist|tandarts|huisarts|appointment/i, 'stethoscope'],
  [/haircut|kapper|barber/i, 'content-cut'],
  [/shop|market|markt|groceries/i, 'shopping-outline'],
  [/church|kerk/i, 'church'],
  [/kids|school|daycare/i, 'human-child'],
  [/call|zoom|meet|teams/i, 'video-outline'],
  [/walk|hike|wandel/i, 'hiking'],
];

function iconFor(e: CalendarEvent): string {
  for (const [re, icon] of ICONS) if (re.test(e.title)) return icon;
  return e.allDay ? 'calendar-star' : 'calendar-blank-outline';
}

function supportingFor(e: CalendarEvent, day: Day): string | undefined {
  const parts: string[] = [];
  if (!e.allDay) {
    const endsLater = e.end > addDays(day.date, 1).getTime();
    parts.push(endsLater ? 'Until the next day' : `Until ${time(e.end)}`);
  } else if (e.end - e.start > DAY) {
    parts.push('Over the weekend');
  }
  if (e.location) parts.push(e.location.split('\n')[0]);
  return parts.length ? parts.join('  ·  ') : undefined;
}

async function loadWeekend(which: Which): Promise<{ sat: Date; days: Day[]; events: CalendarEvent[] }> {
  const sat = weekendStart(which);
  const events = await hatch.calendar.events({ from: sat, to: addDays(sat, 2) });
  return { sat, days: splitDays(events, sat), events };
}

// ---- actions --------------------------------------------------------------------

export const actions: Actions = {
  weekendPlans: async () => {
    try {
      const { days } = await loadWeekend('this');
      return weekendSentence(days);
    } catch {
      return 'Open Weekend once to see your calendar.';
    }
  },
};

// ---- screen ---------------------------------------------------------------------

type State =
  | { kind: 'loading' }
  | { kind: 'blocked' }
  | { kind: 'failed' }
  | { kind: 'ready'; sat: Date; days: Day[]; total: number };

export default function App() {
  const theme = useTheme();
  const haptics = useHaptics();
  const [which, setWhich] = React.useState<Which>('this');
  const [state, setState] = React.useState<State>({ kind: 'loading' });

  const load = React.useCallback(async (w: Which) => {
    try {
      const { sat, days } = await loadWeekend(w);
      const total = new Set(days.flatMap((d) => [...d.allDay, ...d.timed].map((e) => `${e.id}:${e.start}`))).size;
      setState({ kind: 'ready', sat, days, total });
    } catch (e: any) {
      setState({ kind: e?.code === 'ERR_HATCH_NOT_ALLOWED' ? 'blocked' : 'failed' });
    }
  }, []);

  React.useEffect(() => { load(which); }, [which, load]);

  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s: string) => { if (s === 'active') load(which); });
    return () => sub.remove();
  }, [which, load]);

  const retry = () => { haptics.tap(); setState({ kind: 'loading' }); load(which); };

  const openEvent = (e: CalendarEvent) => {
    haptics.tap();
    try {
      hatch.device.startIntent({ action: 'android.intent.action.VIEW', data: `content://com.android.calendar/events/${e.id}` });
    } catch { /* nothing to open it with */ }
  };

  const label = which === 'this' ? 'This weekend' : 'Next weekend';

  return (
    <>
      <AppBar title="Weekend" actions={[{ icon: 'refresh', label: 'Refresh', onPress: retry }]} />
      <Screen>
        <SegmentedButtons
          value={which}
          onValueChange={(v) => { haptics.toggle(); setWhich(v); }}
          options={[
            { value: 'this', label: 'This weekend' },
            { value: 'next', label: 'Next weekend' },
          ]}
          style={{ marginBottom: theme.space.lg }}
        />

        {state.kind === 'loading' && (
          <View style={{ paddingVertical: theme.space.xxl, alignItems: 'center', gap: theme.space.md }}>
            <Progress />
            <Text variant="label" color="onSurfaceVariant">Looking at your calendar</Text>
          </View>
        )}

        {state.kind === 'blocked' && (
          <EmptyState
            icon="calendar-heart"
            title="See your weekend at a glance"
            body="Weekend needs to read your calendar to show Saturday and Sunday here."
            action={{ label: 'Try again', onPress: retry }}
          />
        )}

        {state.kind === 'failed' && (
          <EmptyState
            icon="calendar-question"
            title="Couldn't read your calendar"
            body="Something got in the way. Give it another go in a moment."
            action={{ label: 'Try again', onPress: retry }}
          />
        )}

        {state.kind === 'ready' && (
          <WeekendView
            key={state.sat.getTime()}
            label={label}
            sat={state.sat}
            days={state.days}
            total={state.total}
            onOpen={openEvent}
          />
        )}
      </Screen>
    </>
  );
}

function WeekendView({ label, sat, days, total, onOpen }: {
  label: string; sat: Date; days: Day[]; total: number; onOpen: (e: CalendarEvent) => void;
}) {
  const theme = useTheme();
  const empty = total === 0;

  return (
    <View style={{ gap: theme.space.xl }}>
      <Appear index={0}>
        <Hero
          label={`${label}  ·  ${dateRange(sat)}`}
          value={empty ? 'Wide open' : `${total} ${total === 1 ? 'plan' : 'plans'}`}
          caption={weekendSentence(days)}
          icon={empty ? 'white-balance-sunny' : 'calendar-weekend'}
          tone="primary"
        />
      </Appear>


      {days.map((d, di) => (
        <Appear key={d.key} index={1 + di}>
          <Section title={`${d.name} ${d.date.getDate()} ${MONTHS[d.date.getMonth()]}${d.past ? '  ·  yesterday' : ''}`}>
            {count(d) === 0 ? (
              <FreeDay name={d.name} />
            ) : (
              <List>
                {d.allDay.map((e, i) => (
                  <Appear key={`a${e.id}:${e.start}`} index={i}>
                    <ListItem
                      title={e.title || 'Untitled'}
                      supporting={supportingFor(e, d)}
                      icon={iconFor(e)}
                      onPress={() => onOpen(e)}
                      trailing={<Text variant="label" color="onSurfaceVariant">All day</Text>}
                    />
                  </Appear>
                ))}
                {d.timed.map((e, i) => (
                  <Appear key={`t${e.id}:${e.start}`} index={d.allDay.length + i}>
                    <ListItem
                      title={e.title || 'Untitled'}
                      supporting={supportingFor(e, d)}
                      icon={iconFor(e)}
                      onPress={() => onOpen(e)}
                      trailing={
                        <Text
                          variant="title"
                          color={d.past ? 'onSurfaceVariant' : 'primary'}
                          style={{ fontVariant: ['tabular-nums'] }}
                        >
                          {e.start < d.date.getTime() ? 'Ongoing' : time(e.start)}
                        </Text>
                      }
                    />
                  </Appear>
                ))}
              </List>
            )}
          </Section>
        </Appear>
      ))}
    </View>
  );
}

function FreeDay({ name }: { name: string }) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.lg,
        padding: theme.space.lg,
        borderRadius: theme.radius.lg,
        backgroundColor: theme.colors.surfaceContainerLow,
      }}
    >
      <View
        style={{
          width: 48, height: 48, borderRadius: 24,
          alignItems: 'center', justifyContent: 'center',
          backgroundColor: theme.colors.secondaryContainer,
        }}
      >
        <Icon name="weather-sunny" size={24} />
      </View>
      <View style={{ flex: 1, gap: theme.space.xs }}>
        <Text variant="title">Nothing planned</Text>
        <Text variant="body" color="onSurfaceVariant">{name} is all yours.</Text>
      </View>
    </View>
  );
}
