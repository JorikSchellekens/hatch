// The phone the stage pretends to be: plain app names, drawn icons, no real person's data.
// The scene comes from the page address (#{json}); see screens.mjs.
const scene = (globalThis.__SCENE = JSON.parse(decodeURIComponent(location.hash.slice(1)) || '{}'));
const APPS = [['Phone', 'phone', '#1E8E5A', 'com.android.dialer'], ['Messages', 'message-text', '#2F6FED', 'com.android.mms'], ['Browser', 'compass', '#E9622B', 'org.mozilla.firefox'], ['Camera', 'camera', '#3A3D46', 'com.android.camera2'], ['Mail', 'email', '#D6453D', 'com.google.android.gm'], ['Maps', 'map-marker', '#2A9D8F', 'com.google.android.apps.maps'], ['Photos', 'image-multiple', '#B05BD6', 'com.google.android.apps.photos'], ['App store', 'shopping', '#1C7FD1', 'com.android.vending'], ['Audiobooks', 'headphones', '#7A4FD0'], ['Authenticator', 'shield-key', '#37474F'], ['Banking', 'bank', '#0F766E'], ['Books', 'book-open-variant', '#C2571A'], ['Calculator', 'calculator', '#455A64'], ['Calendar', 'calendar', '#3367D6'], ['Clock', 'clock-outline', '#2B2F3A'], ['Contacts', 'account', '#8E6C3A'], ['Files', 'folder', '#E0A100'], ['Fitness', 'run', '#E5484D'], ['Gallery', 'image', '#D6409F'], ['Journal', 'notebook', '#6E56CF'], ['Keep fit with friends at the community pool', 'swim', '#0091FF'], ['Music', 'music', '#E54666'], ['News', 'newspaper', '#52525B'], ['Notes', 'note-text', '#F5A524'], ['Podcasts', 'podcast', '#8E4EC6'], ['Recipes', 'silverware-fork-knife', '#30A46C'], ['Recorder', 'microphone', '#CD2B31'], ['Settings', 'cog', '#687076'], ['Trains', 'train', '#005A9C'], ['Translate', 'translate', '#3E63DD'], ['Video', 'play-box', '#CA3214'], ['Wallet', 'wallet', '#11181C'], ['Weather', 'weather-partly-cloudy', '#3B9EFF']].map(([label, glyph, color, pkg]) => ({ label, glyph, color, pkg: pkg || `app.example.${label.toLowerCase().replace(/[^a-z]/g, '').slice(0, 20)}` }));
if (scene.many) for (let i = 0; i < scene.many; i++) { const w = ['Atlas', 'Beacon', 'Cedar', 'Delta', 'Ember', 'Fable', 'Grove', 'Harbour', 'Iris', 'Juniper', 'Kite', 'Lumen', 'Meadow', 'Nimbus', 'Orbit', 'Pebble', 'Quill', 'Ripple', 'Slate', 'Tempo', 'Umber', 'Violet', 'Willow', 'Yonder', 'Zephyr'][i % 25]; APPS.push({ label: `${w} ${1 + Math.floor(i / 25)}`, glyph: 'circle-outline', color: `hsl(${(i * 47) % 360} 45% 45%)`, pkg: `app.extra.a${i}` }); }
const key = (a) => `${a.pkg}/.Main#0`;
export const keyOf = (label) => key(APPS.find((a) => a.label === label));
const MINIS = globalThis.__MINIS || {};
const miniList = (scene.minis ?? ['swapshop', 'automations', 'trip-split', 'shopping-list']).map((id) => ({ id, manifest: JSON.stringify(scene.names?.[id] ? { ...MINIS[id].app, name: scene.names[id] } : MINIS[id].app), hasBundle: true, received: false, iconStamp: '1' }));
async function androidIcon(pkg) {
  const a = APPS.find((x) => x.pkg === pkg);
  if (!a) return null;
  await document.fonts.load("96px MaterialCommunityIcons", 'x');
  const c = document.createElement('canvas'); c.width = c.height = 168;
  const g = c.getContext('2d');
  g.fillStyle = a.color; g.beginPath(); g.arc(84, 84, 84, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = "84px MaterialCommunityIcons"; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String.fromCodePoint(globalThis.__MCI[a.glyph]), 84, 86);
  return c.toDataURL();
}
const L0 = { x: 0, y: 0 };
const layout = scene.layout === null ? null : scene.layout ?? {
  version: 1, dock: ['Phone', 'Messages', 'Browser', 'Camera'].map((l) => ({ type: 'app', key: keyOf(l) })),
  pages: [{ items: [
    ...miniList.slice(0, 4).map((m, x) => ({ ...L0, type: 'mini', id: m.id, x, y: 2 })),
    { type: 'app', key: keyOf('Mail'), x: 0, y: 3 }, { type: 'app', key: keyOf('Maps'), x: 1, y: 3 }, { type: 'app', key: keyOf('Photos'), x: 2, y: 3 },
    { type: 'folder', id: 'f1', name: 'Listening', x: 3, y: 3, items: ['Music', 'Podcasts', 'Audiobooks'].map((l) => ({ type: 'app', key: keyOf(l) })) },
    { type: 'app', key: keyOf('Calendar'), x: 0, y: 4 }, { type: 'app', key: keyOf('Notes'), x: 1, y: 4 }, { type: 'app', key: keyOf('Keep fit with friends at the community pool'), x: 2, y: 4 }, { type: 'app', key: keyOf('Settings'), x: 3, y: 4 },
  ] }, { items: [{ type: 'app', key: keyOf('Weather'), x: 0, y: 4 }] }],
  grid: { columns: 4, rows: 5, iconSize: 60, labels: true, shape: 'system', themedIcons: false, iconPack: null },
  glance: true, addNewApps: false, hidden: [], known: [...APPS.map(key), ...miniList.map((m) => `mini:${m.id}`)],
};
// Rules for Automations: scene.rules (none, many, denied), scene.needs, scene.places.
const T0 = Date.now();
const rule = (key, app, appName, name, when, o = {}) => ({ key, id: key, app, appName, name, when, do: [], on: true, missing: [], access: [], source: 'code', next: null, ...o });
const RULES = [
  rule('r1', 'water', 'Water', 'Drink reminder', { type: 'interval', minutes: 120 }, { next: T0 + 36e5 }),
  rule('r2', 'water', 'Water', 'Evening summary', { type: 'time', at: '18:00' }, { on: false }),
  rule('r3', 'shopping-list', 'Shopping List', 'Show the list when I get to the supermarket on the corner of the long road', { type: 'place', place: 'Supermarket', on: 'arrive' }, { access: ['backgroundLocation'] }),
  rule('r4', 'shopping-list', 'Shopping List', 'Read the list out loud', { type: 'charging', on: true }, { missing: ['notifications'] }),
];
const ruleList = () => { if (scene.rules === 'denied') throw new Error('not allowed'); return JSON.stringify(scene.rules === 'none' ? [] : scene.rules === 'many' ? Array.from({ length: 60 }, (_, i) => ({ ...RULES[i % 4], key: `k${i}`, appName: `App ${Math.floor(i / 6) + 1}` })) : RULES); };
const RUNS = scene.rules === 'none' ? [] : [{ t: T0 - 26 * 36e5, key: 'r1', ok: false, error: 'x' }, { t: T0 - 5 * 36e5, key: 'r1', skipped: 'cooldown' }, { t: T0 - 2 * 36e5, key: 'r1', ok: true, steps: [{ type: 'notify', ok: true }] }];
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
/** A picture as the pixels Kotlin hands over: RGBA, alpha multiplied in. */
const pixels = async (src, maxHeight) => {
  const img = new Image(); img.src = src; await img.decode();
  const k = Math.min(1, maxHeight / img.height), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) d[i + j] = Math.round((d[i + j] * d[i + 3]) / 255);
  return { width: c.width, height: c.height, bytes: new Uint8Array(d.buffer) };
};
/** Home's layer alone, as HomeLayerView.kt gives it: what is around it is hidden for one picture. */
globalThis.__layer = async (el) => {
  const css = document.createElement('style');
  css.textContent = '.shoot *{visibility:hidden!important}.shoot .layer,.shoot .layer *{visibility:inherit!important}.shoot .layer{visibility:visible!important}body.shoot{background:none!important}';
  document.head.append(css); el.classList.add('layer'); document.body.classList.add('shoot');
  try { return await pixels(`data:image/png;base64,${await globalThis.__shootHome()}`, 1e9); } finally { document.body.classList.remove('shoot'); el.classList.remove('layer'); css.remove(); }
};
/** The photograph as Android hangs it: fills the screen, slides its spare width, then enlarged about the middle. */
const ZOOM = 1.04, PHOTO = 1480 / 2800;
const hang = (x) => {
  if (!('photo' in scene)) return;
  const h = innerHeight, w = h * PHOTO, left = Math.floor((innerWidth - w) * x + 0.5);
  document.body.style.backgroundSize = `${w * ZOOM}px ${h * ZOOM}px`;
  document.body.style.backgroundPosition = `${innerWidth / 2 + (left - innerWidth / 2) * ZOOM}px ${(h - h * ZOOM) / 2}px`;
};
document.addEventListener('DOMContentLoaded', () => setTimeout(() => hang(0.5)));
if (scene.material) globalThis.__UI.bar.material = scene.material;
globalThis.__NATIVE = {
  HatchLauncher: {
    testState: () => scene.state ?? '',
    setWallpaperOffsets: async (x) => { hang(x); return true; },
    wallpaperId: () => 1, wallpaperPicture: async (h) => ({ state: scene.wallState ?? 'still', id: 1, zoom: ZOOM, sdk: 35, lowRam: false, picture: scene.wallState ? null : await pixels(`/${scene.photo}.jpg`, h) }),
    listApps: async () => APPS.map((a) => ({ key: key(a), package: a.pkg, activity: '.Main', label: a.label, user: 0, work: false, paused: false, category: null, suspended: false, system: false, installed: 1, hatch: false })),
    icon: androidIcon, notificationCounts: () => ({ 'com.android.mms': 2 }), hasNotificationAccess: () => !scene.noDots, media: () => null, battery: () => ({ level: 0.82, charging: false, full: false }),
    nextAlarm: () => new Date(2026, 11, 19, 7, 30).getTime(), wallpaperColors: () => ({ primary: scene.seed ?? '#3C6E71', secondary: null, tertiary: null, supportsDarkText: !!scene.paleWall, supportsDarkTheme: true, dark, palette: null }),
    readHomeFile: async (n) => (n === 'layout.json' && layout ? JSON.stringify(layout) : null), writeHomeFile: async () => true, takePinRequests: () => [], takeAppCopyResults: () => [], takeRestoredWidgetIds: () => ({}), widgetIds: () => [], widgetProviders: async () => [],
    isDefaultHome: () => !scene.notHome, rescueTileAdded: () => !!scene.tile, addRescueTile: async () => true, homeCrashState: () => ({ recent: 0, safe: false, lastError: null }), sinceProcessStart: () => 1000, shortcuts: async () => [], findShortcuts: async (q) => [['Carla Mendes', 'Messages'], ['Ana Castro', 'Messages'], ['Car service, 14 January', 'Calendar']].filter(([l]) => l.toLowerCase().split(' ').some((w) => w.startsWith(q.toLowerCase()))).slice(0, 2).map(([label, app]) => ({ package: app, id: label, user: 0, label, app, icon: null })), profiles: () => [{ user: 0, work: false, paused: false }], appCopyRefusal: async () => scene.refusal ?? null, appCopyAcknowledged: () => !scene.firstCopy, homeInFront: () => true, hasAccessibility: () => true, iconPacks: async () => [], clearIconCache: async () => {},
    bubbleStatus: () => ({ on: false, explained: false, canDraw: false, usage: false, hidden: [], why: null }),
  },
  HatchShare: { links: () => [], follows: () => false, waitingLink: () => scene.link ?? null, openWaitingLink: () => !!scene.link, invite: () => (scene.invite ? JSON.stringify({ kind: 'group', name: 'Trip Split', from: 'Sam', known: true, group: 'Trip to Lisbon', role: null, icon: null, color: '#C9343C', at: 1, step: 'ask', percent: 0, size: 0, me: null, guess: '', ...scene.invite }) : null), inviteJoin: async () => {}, inviteTry: async () => {}, inviteLater: async () => {}, inviteEnter: async () => {} },
  HatchGrants: { receivedInfo: () => null, uses: () => [{ capability: 'photos', name: 'Photos', about: 'The pictures you pick', on: true }, { capability: 'location', name: 'Where you are', about: 'While it is open', on: false }] },
  HatchRuntime: {
    paths: () => ({ root: '/Hatch', apps: '/Hatch/apps', logs: '/Hatch/logs' }), hasAllFilesAccess: () => !scene.noFiles, requestAllFilesAccess: () => { scene.noFiles = !!scene.refuses; document.dispatchEvent(new Event('visibilitychange')); }, installDefaults: async () => [], installEngineFiles: async () => 0, listApps: async () => miniList,
    appIcon: (id) => MINIS[id]?.icon ?? null, appIconAsync: async (id) => MINIS[id]?.icon ?? null, engineToken: () => 'stage', readTheme: () => null, readUi: () => JSON.stringify(globalThis.__UI), materialYouColors: () => null,
    isInFront: () => true, hatchFileExists: (_id, f) => f.startsWith('snaps/'), readHatchFile: () => null, termuxStatus: () => ({ installed: false, permission: false, ...scene.termux }),
  },
  HatchEngine: { status: () => ({ engine: 'v2', phase: 'ready', fellBack: false, claudeVersion: '', progress: null, reason: null, detail: null, at: 0, ...scene.engine }), takeMorning: () => null, mode: () => 'v2' },
  HatchVoice: { start: (o) => { globalThis.__holdId = o.id; }, isAvailable: () => true, hasPermission: () => scene.mic !== false, requestPermission: async () => ({ granted: scene.mic !== false }), performHaptic: () => true, touch: () => ({ known: false, down: false, heldMs: 0 }) },
  HatchRules: { list: async () => ruleList(), runs: async () => JSON.stringify(RUNS), needs: () => scene.needs ?? [], places: () => JSON.stringify((scene.places ?? []).map((name) => ({ name }))), placesFull: async () => JSON.stringify((scene.places ?? []).map((name) => ({ name }))) },
  // Backup (SPEC 13): scene.backup is what status() says; scene.back what a picked place holds.
  HatchBackup: {
    status: () => ({ available: true, on: false, kind: null, place: null, lastAt: null, failed: null, missing: 0, older: 0, apart: [], checkedAt: null, needs: null, signOut: [], lost: [], copies: null, copiesUntil: null, undoUntil: null, running: false, hasCode: false, restored: null, restoredFrom: null, ...scene.backup }),
    code: () => (scene.backup?.on ? 'K7QM-2XRT-9FHD-4WVB-P3NE' : null), choose: async () => 'K7QM-2XRT-9FHD-4WVB-P3NE', turnOn: () => {}, turnOff: () => {}, now: () => {},
    restorePick: async () => JSON.stringify(scene.back?.sets ?? [{ set: 'a', phone: 'Pixel 8', at: new Date(2026, 11, 12, 3, 10).getTime() }]),
    restoreLook: async () => { if (scene.back?.error) throw Object.assign(new Error('x'), { code: `ERR_BACKUP_${scene.back.error}` }); return JSON.stringify({ set: 'a', name: 's', at: new Date(2026, 11, 12, 3, 10).getTime(), phone: 'Pixel 8', apps: Array.from({ length: 14 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, received: i < 3 })), older: false, here: { apps: scene.back?.here ?? 0, used: (scene.back?.here ?? 0) > 0 } }); },
    restore: () => new Promise(() => {}), restoreCancel: async () => {}, undoRestore: async () => {}, retryRestore: async () => {}, forgetRestore: async () => {}, deleteCopies: async () => {}, copies: async () => JSON.stringify({ size: 25.3e6, only: [{ id: 'a', name: 'Shopping List' }, { id: 'b', name: 'Trip split' }] }),
  },
  HatchUpdate: { status: () => scene.update ?? null },
};
// hatchd, played by the scene: window.__say(message) is a message from it; window.__sent what the phone sent.
globalThis.__sent = [];
const HOUR = 3600e3, now = Date.now();
const FIX = scene.hatchd ?? {};
const canned = {
  hello: () => ({ type: 'hello', version: globalThis.__VERSION, boot: 'b', loggedIn: scene.loggedIn ?? true, turns: [], ended: [], appStatus: FIX.appStatus ?? [], updateFix: FIX.updateFix ?? null }),
  ping: () => ({ type: 'pong' }),
  conversations: (m) => ({ type: 'conversations', appId: m.appId, all: m.all, items: FIX.conversations ?? [
    { id: 'c1', appId: 'trip-split', name: 'Trip split', start: now - HOUR, last: now - HOUR / 2, title: 'Show who still owes at the top', turns: 3, running: false, commits: 2 },
    { id: 'c2', appId: 'home', name: 'Home', start: now - 5 * HOUR, last: now - 5 * HOUR, title: 'What time does the sun set tomorrow?', turns: 1, running: false, commits: 0 },
    { id: 'c3', appId: 'shopping-list', name: 'Shopping list', start: now - 30 * HOUR, last: now - 29 * HOUR, title: 'Group the list by aisle and put things I have bought at the bottom', turns: 4, running: false, commits: 3 }] }),
  recent: () => ({ type: 'recent', items: FIX.recent ?? ['trip-split', 'shopping-list'].map((id, i) => ({ appId: id, name: MINIS[id].app.name, icon: null, color: MINIS[id].app.color, time: now - (i + 1) * 4 * HOUR, message: null })), removed: FIX.removed ?? [] }),
  history: (m) => ({ type: 'history', appId: m.appId, items: FIX.history ?? [
    { commit: 'c3', time: now - HOUR, message: 'Show who still owes at the top', summary: 'Put who still owes at the top, largest first' },
    { commit: 'c2', time: now - 20 * HOUR, message: 'bigger amounts', summary: 'Made the amounts larger' },
    { commit: 'c1', time: now - 50 * HOUR, message: 'make a trip split app', summary: 'Made Trip split' }], waiting: null }),
  chat: (m) => ({ ...m, type: 'chat', turns: globalThis.__chat ?? FIX.chat ?? [] }),
  learns: (m) => ({ type: 'learns', appId: m.appId, enabled: true, lines: ['Opened 14 times this week, mostly in the evening', 'Add an expense is the button used most'] }),
  improveSettings: () => ({ type: 'improveSettings', nightly: true, autoApply: false }),
};
globalThis.WebSocket = class {
  constructor() { this.readyState = 0; if (scene.offline) { setTimeout(() => { this.readyState = 3; this.onclose?.({ code: 1006 }); }, 5); return; } globalThis.__say = (m) => this.onmessage?.({ data: JSON.stringify(m) }); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 5); }
  send(s) { const m = JSON.parse(s); globalThis.__sent.push(m); const f = canned[m.type]; if (f) setTimeout(() => globalThis.__say(f(m)), 5); }
  close() { this.readyState = 3; }
};

// Trip split is shared with two friends (only the glass pictures ask for it).
if (scene.together) {
  const m = (id, name, o = {}) => ({ id, name, me: false, online: false, creator: false, role: 'use', invitedBy: 'me', since: T0, ...o });
  globalThis.__HATCH_GROUPS = [{ id: 'g', name: 'Trip to Lisbon', appId: 'trip-split', appName: 'Trip split', me: 'me', creator: 'me', role: 'maker', canChange: true, online: 2, lastSync: T0, writable: true, removed: false, sync: { state: 'current', waiting: [] }, members: [m('me', 'Me', { me: true, online: true, creator: true, role: 'maker' }), m('a', 'Ana', { online: true }), m('t', 'Tomas', { role: 'look' })] }];
  globalThis.__HATCH_INVITES = [{ id: 'l', role: 'use', expires: T0 + 6 * 864e5, mine: true }];
}

// What Hatch's own pages ask of the engine: who else is this person's phone, and the server between friends' phones.
globalThis.__HATCH_CALLS = {
  devices: { devices: [{ id: 'me', name: 'Pixel 7', me: true, online: true }, ...(scene.lived ? [{ id: 't', name: 'Tablet', me: false, online: false }] : [])] },
  getServer: { use: 'hatch', key: null, hatch: true, connected: !!scene.lived }, joins: [],
};
