// At a Glance (DESIGN 7): the date in `title`, then the next alarm, charging
// and now playing in `body`, white with a soft shadow over the wallpaper.
// Weather needs a source Hatch does not have yet, so it is left out.
import React from 'react';
import { Pressable, View } from 'react-native';
import hatch, { type Battery, type Media } from 'hatch';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, useTheme } from '@hatch/kit';

const L = hatch.launcher;

const shadow = { color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

function useNow(stepMs: number) {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const id = setInterval(() => setNow(new Date()), stepMs);
    const off = L.on('homeShown', () => setNow(new Date()));
    return () => {
      clearInterval(id);
      off();
    };
  }, [stepMs]);
  return now;
}

export function Glance() {
  const t = useTheme();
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

  const date = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  // Alarms in the next 12 hours, like Pixel.
  const soon = alarm && alarm - now.getTime() < 12 * 3600_000 && alarm > now.getTime() ? new Date(alarm).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  const charging = battery?.charging && battery.level != null ? `${battery.full ? 100 : battery.level}%` : null;

  return (
    <View style={{ paddingHorizontal: t.space.lg, paddingTop: t.space.xl, paddingBottom: t.space.md, gap: t.space.xs }}>
      <Pressable onPress={() => L.system.openSettings('android.settings.DATE_SETTINGS')} accessibilityRole="button" accessibilityLabel={date}>
        <Text variant="title" style={shadow}>
          {date}
        </Text>
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.md }}>
        {soon ? (
          <Row icon="alarm">
            <Text style={shadow}>{soon}</Text>
          </Row>
        ) : null}
        {charging ? (
          <Row icon={battery?.full ? 'battery' : 'battery-charging'}>
            <Text style={shadow}>{charging}</Text>
          </Row>
        ) : null}
        {media ? (
          <Pressable onPress={() => L.media.open()} onLongPress={() => L.media.playPause()} accessibilityRole="button" style={{ flexShrink: 1 }}>
            <Row icon={media.playing ? 'music-note' : 'pause'}>
              <Text style={[shadow, { flexShrink: 1 }]} numberOfLines={1}>
                {[media.title, media.artist].filter(Boolean).join(' · ')}
              </Text>
            </Row>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Row({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <MaterialCommunityIcons name={icon as any} size={18} color="#FFFFFF" style={{ textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 3 }} />
      {children}
    </View>
  );
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
