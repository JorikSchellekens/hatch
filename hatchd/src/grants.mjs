// What a mini-app is already allowed to use, for Claude (owner decision
// 2026-12-06). Hatch keeps the real grants in its private storage and mirrors
// the "Always" answers to <app>/.hatch/grants.json (SPEC 13); hatchd only
// reads that mirror to tell Claude, it never decides anything with it.
import fs from 'node:fs';
import path from 'node:path';

const NAMES = {
  // Old all-in-one grant (builds up to 89); new grants are per kind, below.
  health: 'health (hatch.health: steps, sleep, heart rate, workouts)',
  'health:steps': 'health, steps (hatch.health.steps / stepsToday / hasStepData)',
  'health:sleep': 'health, sleep (hatch.health.sleep)',
  'health:heartRate': 'health, heart rate (hatch.health.heartRate)',
  'health:exercise': 'health, workouts (hatch.health.exercise)',
  calendar: 'calendar, read (hatch.calendar.events / calendars)',
  calendarWrite: 'calendar, add events (hatch.calendar.addEvent / updateEvent / deleteEvent)',
  contacts: 'contacts (hatch.contacts)',
  data: "other apps' records (useList with {app})",
  photos: 'photos the person picks (hatch.photos)',
  ble: 'Bluetooth',
  nearby: 'nearby phones',
  net: 'raw sockets on the local network',
  location: 'location',
  camera: 'camera',
  mic: 'microphone',
  files: 'files outside its folder',
  openApps: 'opening other apps',
  startIntent: 'opening other apps',
};

/** Human list of granted capabilities from a grants.json object. */
export function describeGrants(json) {
  if (!json || typeof json !== 'object') return [];
  const out = new Set();
  for (const [k, v] of Object.entries(json)) {
    if (v !== true) continue;
    if (k.startsWith('notifications:') && k.length > 14) out.add(`notifications from ${k.slice(14)} (hatch.notifications)`);
    else if (NAMES[k]) out.add(NAMES[k]);
  }
  return [...out].sort();
}

/** One line for the turn prompt, or '' when the app has no saved grants. */
export function grantsNote(dir) {
  let json = null;
  try {
    json = JSON.parse(fs.readFileSync(path.join(dir, '.hatch', 'grants.json'), 'utf8'));
  } catch {
    return '';
  }
  const list = describeGrants(json);
  if (!list.length) return '';
  return (
    `\n\n(Hatch note, not from the person: this app is already allowed to use ${list.join('; ')}. ` +
    `Anything else in hatch.health, calendar, contacts, photos or notifications asks the person first.)`
  );
}
