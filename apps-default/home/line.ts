// The one line on home. It says only what is true now; which of several comes first is the order below. Pure,
// tested in packages/kit/test/homeLine.test.ts.
export type NextEvent = { title: string; start: number };
export type HomeLine =
  | { kind: 'needs' | 'ready'; text: string; appId: string }
  | { kind: 'making' | 'event' | 'alarm' | 'media' | 'charging'; text: string };

const T = {
  needs: (n: string) => `${n} needs you`, // home.line.needs
  needsMany: (n: number) => `${n} apps need you`, // home.line.needsMany
  making: (n: string) => `${n} is being made`, // home.line.making
  changing: (n: string) => `${n} is being changed`, // home.line.changing
  makingMany: (n: number) => `${n} apps are being changed`, // home.line.makingMany
  event: (what: string, at: string) => `${what} at ${at}`, // home.line.event
  noTitle: 'Something', // home.line.noTitle
  alarm: (at: string) => `Alarm at ${at}`, // home.line.alarm
  charging: (p: number) => `Charging, ${p}%`, // home.line.charging
  full: 'Fully charged', // home.line.full
};
const SOON = 12 * 3600_000;

export function homeLine(o: {
  now: number;
  apps: readonly { appId: string; name: string; state: 'working' | 'ready' | 'needs'; isNew: boolean; removed?: boolean; unasked?: boolean }[];
  event: NextEvent | null;
  alarm: number | null;
  media: { title?: string | null; artist?: string | null; playing: boolean } | null;
  battery: { charging: boolean; full?: boolean; level: number } | null;
  time: (t: number) => string;
}): HomeLine | null {
  const asked = o.apps.filter((a) => !a.unasked);
  const needs = asked.filter((a) => a.state === 'needs' && !a.removed);
  if (needs.length) return { kind: 'needs', appId: needs[needs.length - 1].appId, text: needs.length > 1 ? T.needsMany(needs.length) : T.needs(needs[0].name) };
  const working = asked.filter((a) => a.state === 'working');
  if (working.length) return { kind: 'making', text: working.length > 1 ? T.makingMany(working.length) : (working[0].isNew ? T.making : T.changing)(working[0].name) };
  if (o.event && o.event.start > o.now) return { kind: 'event', text: T.event(o.event.title.trim() || T.noTitle, o.time(o.event.start)) };
  if (o.alarm && o.alarm > o.now && o.alarm - o.now < SOON) return { kind: 'alarm', text: T.alarm(o.time(o.alarm)) };
  const song = o.media?.playing ? [o.media.title, o.media.artist].filter(Boolean).join(', ') : '';
  if (song) return { kind: 'media', text: song };
  if (o.battery?.charging) return { kind: 'charging', text: o.battery.full ? T.full : T.charging(o.battery.level) };
  return null;
}
