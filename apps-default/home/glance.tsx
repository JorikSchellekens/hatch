// At a Glance (DESIGN 7): the weekday above the date, lined up with the icons
// below, plus smoked pills for the next alarm, charging and now playing so everything
// stays crisp over any wallpaper.
import React from 'react';
import { Pressable, View } from 'react-native';
import hatch, { type Battery, type Media } from 'hatch';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, useTheme, useWallpaperInk } from '@hatch/kit';

const L = hatch.launcher;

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

/** `inset`: dp from the screen's edge, so the date starts where the first icon does (index.tsx). */
export function Glance({ inset }: { inset?: number }) {
  const t = useTheme();
  const ink = useWallpaperInk();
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

  const weekday = now.toLocaleDateString([], { weekday: 'long' });
  const dayMonth = now.toLocaleDateString([], { day: 'numeric', month: 'long' });
  const fullDate = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  // Alarms in the next 12 hours, like Pixel.
  const soon = alarm && alarm - now.getTime() < 12 * 3600_000 && alarm > now.getTime() ? new Date(alarm).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
  const charging = battery?.charging && battery.level != null ? `${battery.full ? 100 : battery.level}%` : null;
  const hasPills = !!(soon || charging || media);

  return (
    <View style={{ paddingHorizontal: inset ?? t.space.lg, paddingTop: t.space.xl, paddingBottom: t.space.md, gap: t.space.sm }}>
      <Pressable onPress={() => L.system.openSettings('android.settings.DATE_SETTINGS')} accessibilityRole="button" accessibilityLabel={fullDate}>
        <Text variant="label" style={ink.text}>
          {weekday}
        </Text>
        <Text variant="display" style={[ink.text, { fontWeight: '600' }]}>
          {dayMonth}
        </Text>
      </Pressable>
      {hasPills ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.xs }}>
          {soon ? (
            <Pill icon="alarm">
              <Text variant="label" style={{ color: '#FFFFFF' }}>
                {soon}
              </Text>
            </Pill>
          ) : null}
          {charging ? (
            <Pill icon={battery?.full ? 'battery' : 'battery-charging'}>
              <Text variant="label" style={{ color: '#FFFFFF' }}>
                {charging}
              </Text>
            </Pill>
          ) : null}
          {media ? (
            <Pressable onPress={() => L.media.open()} onLongPress={() => L.media.playPause()} accessibilityRole="button" style={{ flexShrink: 1 }}>
              <Pill icon={media.playing ? 'music-note' : 'pause'}>
                <Text variant="label" style={{ color: '#FFFFFF', flexShrink: 1 }} numberOfLines={1}>
                  {[media.title, media.artist].filter(Boolean).join(' · ')}
                </Text>
              </Pill>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Pill({ icon, children }: { icon: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.xs,
        flexShrink: 1,
        paddingHorizontal: t.space.md,
        paddingVertical: t.space.xs,
        borderRadius: 999,
        backgroundColor: 'rgba(11, 11, 13, 0.4)',
      }}
    >
      <MaterialCommunityIcons name={icon as any} size={15} color="#FFFFFF" />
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
