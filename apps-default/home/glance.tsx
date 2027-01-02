// The top of home: the date, and under it one line that is true now. It says the first of these that there is:
// an app that needs you, an app being made, the next thing in your calendar (only when you turned that on in
// settings), an alarm in the next 12 hours, what is playing, charging. When there is none, there is no line.
import React from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import hatch, { type Battery, type Media } from 'hatch';
import { Text, useAppStatuses, useWallpaperInk } from '@hatch/kit';
import { homeLine, type NextEvent } from './line';

const L = hatch.launcher;
const DAY = 24 * 3600_000;

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
function useNow(stepMs: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs);
    const off = L.on('homeShown', () => setNow(Date.now()));
    return () => {
      clearInterval(id);
      off();
    };
  }, [stepMs]);
  return now;
}
/** Read only when the person turned it on and Android still allows it. This never asks. */
function useNextEvent(on: boolean, now: number): NextEvent | null {
  const [events, setEvents] = React.useState<NextEvent[]>([]);
  const quarter = Math.floor(now / 900_000);
  React.useEffect(() => {
    if (!on || !safe(() => hatch.calendar.allowed(), false)) return setEvents([]);
    let live = true;
    const from = Date.now();
    hatch.calendar.events({ from, to: from + DAY }).then(
      (all) => live && setEvents(all.filter((e) => !e.allDay).map((e) => ({ title: e.title, start: Number(new Date(e.start)) }))),
      () => live && setEvents([])
    );
    return () => {
      live = false;
    };
  }, [on, quarter]);
  return events.find((e) => e.start > now) ?? null;
}

/** `top`: dp from the status bar. Its texts grow less than the rest: they are large already. */
export function Glance({ top, nextEvent }: { top: number; nextEvent: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const now = useNow(30_000);
  const [alarm, setAlarm] = React.useState<number | null>(() => safe(() => L.system.nextAlarm(), null));
  const [battery, setBattery] = React.useState<Battery | null>(() => safe(() => L.system.battery(), null));
  const [media, setMedia] = React.useState<Media>(() => safe(() => L.media.current(), null));
  React.useEffect(() => {
    const offs = [
      L.on('alarm', (e: { nextAlarm: number | null }) => setAlarm(e?.nextAlarm ?? null)),
      L.on('battery', (b: Battery) => setBattery(b)),
      L.on('media', (e: { media: Media }) => setMedia(e?.media ?? null)),
    ];
    return () => offs.forEach((o) => o());
  }, []);
  const event = useNextEvent(nextEvent, now);
  const { items } = useAppStatuses();
  const line = homeLine({
    now,
    apps: items,
    event,
    alarm,
    media: media ? { title: media.title, artist: media.artist, playing: media.playing } : null,
    battery: battery && battery.level != null ? { charging: battery.charging, full: battery.full, level: battery.level } : null,
    time: (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  });
  const date = new Date(now).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });

  const grow = 1 + Math.max(0, Math.min(2, fontScale) - 1) * 0.6;
  const large = Math.round(25 + 8 * Math.max(0, Math.min(2, fontScale) - 1));
  const ink = useWallpaperInk({ x: 16, y: top, width: width * 0.72, height: 70 * grow });
  const press = () => {
    if (line?.kind === 'needs' || line?.kind === 'ready') L.miniApps.open(line.appId);
    else if (line?.kind === 'media') L.media.open();
  };
  const tappable = line?.kind === 'needs' || line?.kind === 'media';
  return (
    <View style={{ paddingHorizontal: 24, paddingTop: 25, alignItems: 'flex-start' }}>
      <Pressable hitSlop={{ top: 14, bottom: 0, left: 12, right: 12 }} onPress={() => L.system.openSettings('android.settings.DATE_SETTINGS')} accessibilityRole="button" accessibilityLabel={date}>
        <Text allowFontScaling={false} style={[ink.text, { fontSize: 15 * grow, lineHeight: 22 * grow, fontWeight: '500', letterSpacing: 0 }]}>
          {date}
        </Text>
      </Pressable>
      {line ? (
        <Pressable
          disabled={!tappable}
          onPress={press}
          onLongPress={line.kind === 'media' ? () => L.media.playPause() : undefined}
          accessibilityRole={tappable ? 'button' : 'text'}
          accessibilityLabel={line.text}
          hitSlop={{ top: 4, bottom: 12, left: 12, right: 12 }}
        >
          <Text allowFontScaling={false} numberOfLines={2} style={[ink.text, { fontSize: large, lineHeight: large * 1.28, fontWeight: '600', letterSpacing: -0.022 * large }]}>
            {line.text}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
