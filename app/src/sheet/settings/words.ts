// Everything the settings pages say. The same words, by the same keys, are in design/COPY.md, "Settings on the sheet".
export const W = {
  settings: 'Settings', // set.a11y
  wallpaperNow: 'Your wallpaper', // set.wallpaper.now
  wallpaper: 'Choose a wallpaper', // set.wallpaper
  size: 'Icon size', // set.size
  sizes: ['Small', 'Medium', 'Large'], // set.size.values
  glass: 'Glass', // set.glass
  glasses: ['Clear', 'Frosted', 'Solid'], // set.glass.values
  look: 'Light or dark', // set.look
  looks: ['Auto', 'Light', 'Dark'], // set.look.values
  notNow: 'Hatch is still starting. Try again in a moment.', // set.look.notNow
  names: 'Names under icons', // set.names
  vibration: 'Vibration', // set.vibration
  improve: 'Improve my apps overnight', // set.improve
  improveBody: 'One small change while your phone charges. You can undo it.', // set.improve.body
  on: 'On', // set.on
  off: 'Off', // set.off
  some: (on: number, all: number) => (all ? `${on} of ${all} on` : 'None yet'), // set.autos.count
  granted: (on: number, all: number) => `${on} of ${all}`, // set.may.count

  home: 'Home screen', // set.home
  homeBody: 'Icons, widgets, date', // set.home.body
  widgets: 'Add a widget', // set.home.widgets
  grid: 'Icons in a row', // set.home.grid
  grids: ['4', '5'], // set.home.grid.values
  date: 'Date at the top', // set.home.date
  event: 'What is next in your calendar', // set.home.event
  eventBody: 'One line under the date. It stays on this phone.', // set.home.event.body
  eventRefused: 'Android keeps your calendar closed to Hatch. You can change that in its settings.', // set.home.event.refused
  addNew: 'Put new apps on home', // set.home.addNew
  lock: 'Double tap to lock', // set.home.lock
  lockBody: 'Turn on Hatch in Accessibility. Hatch only uses it to lock the screen.', // set.home.lock.body
  shape: 'Shape of the icons', // set.home.shape
  shapes: { system: 'As on the phone', circle: 'Circle', squircle: 'Squircle', rounded: 'Rounded square', teardrop: 'Teardrop' } as Record<string, string>, // set.home.shapes
  themed: 'Icons in the colours of your wallpaper', // set.home.themed
  pack: 'Icon pack', // set.home.pack
  packNone: 'None', // set.home.pack.none
  hidden: 'Hidden apps', // set.home.hidden
  show: 'Show', // set.home.show
  share: 'Share your home screen', // set.home.share
  shareBody: 'How it looks and works, and where your apps are. They choose whether to try it.', // set.home.share.body
  shareFile: 'Share it as a file', // set.home.share.file

  autos: 'Automations', // set.autos
  autosBody: 'To add one, say it in the field.', // set.autos.body
  autosField: 'Say a new one', // set.autos.field
  autosNone: 'No automations yet', // set.autos.none

  backup: 'Backup', // set.backup
  backupBody: 'Your apps, their data, your home screen and automations, saved every night while the phone charges.', // set.backup.body
  last: 'Last backup', // set.backup.last
  where: 'Where', // set.backup.where
  whereBody: 'Tap to choose another place.', // set.backup.where.body
  code: 'Recovery code', // set.backup.code
  codeBody: 'It opens your backup on a new phone. Keep it away from this one.', // set.backup.code.body
  hide: 'Hide', // set.backup.code.hide
  offBody: 'New changes will only be on this phone. The backups you have stay where they are.', // set.backup.off.body

  phones: 'My phones', // set.phones
  phonesBody: 'Your apps keep the same data on all of them.', // set.phones.body
  one: 'Only this one', // set.phones.one
  more: (n: number) => (n === 1 ? 'This one and one more' : `This one and ${n} more`), // set.phones.count
  thisPhone: 'This phone', // set.phones.this
  here: 'Here', // set.phones.here
  hereNow: 'Here now', // set.phones.online
  paired: 'Paired', // set.phones.paired
  takeOut: 'Take out', // set.phones.remove
  add: 'Add a phone', // set.phones.add
  addBody: 'On the other phone, open My phones and type or paste this code in the field. It works once, for 10 minutes.', // set.phones.add.body
  join: 'Code from your other phone', // set.phones.join
  joinDo: 'Join', // set.phones.join.do
  joining: 'Joining. Keep both phones on and close by.', // set.phones.joining
  joined: 'Done. Your data is on both phones now.', // set.phones.joined
  joinFailed: "That didn't work. Make a new code and try again.", // set.phones.failed
  copy: 'Copy', // set.copy
  copied: 'Copied', // set.copied
  send: 'Send it', // set.send

  friends: 'Reaching friends', // set.friends
  friendsBody: "A small server keeps changes for friends whose phone is off. It can't read them. It does see your internet address, which phones share with each other, who fetches an app you shared, how much and when.", // set.friends.body
  server: 'Use the server', // set.friends.server
  connected: 'Connected', // set.friends.connected
  away: "Can't reach it right now. Hatch goes from phone to phone meanwhile.", // set.friends.away
  serverOff: 'Changes arrive when both phones have Hatch open.', // set.friends.off
  own: 'A server of my own', // set.friends.own
  ownBody: 'Type its address in the field.', // set.friends.own.body
  address: "Your server's address", // set.friends.address
  use: 'Use it', // set.friends.use
  badAddress: 'That is not a server address. It has 64 letters and digits.', // set.friends.bad
  report: 'Connection report', // set.friends.report
  reportBody: 'It has no names and nothing you wrote.', // set.friends.report.body
  joiningGroup: (g: string) => `Waiting to join ${g}`, // set.friends.joining
  group: 'a group', // set.friends.group
  stop: 'Stop', // set.friends.stop
  failed: "That didn't work. Try again in a moment.", // set.failed

  may: 'What Hatch may do', // set.may
  mayBody: "Tap one to turn it on. To turn one off, use Android's settings.", // set.may.body
  google: "Google's backup", // set.may.google
  googleBody: "Keeps Hatch's own settings for a new phone", // set.may.google.body

  android: 'Your Android apps', // set.android
  androidBody: 'The bubble, your assistant, changed copies', // set.android.body
  bubble: 'Hatch bubble', // set.bubble
  bubbleBody: "A small bubble over the Android app you're using. Tap it and say what should change. Hold it to hide it on that app.", // set.bubble.body
  bubbleAsks: 'It never shows on your lock screen, during calls, over full-screen video, or on apps Hatch won\'t change, like banking apps. Android asks you for two things first: Display over other apps, and Usage access. Hatch only learns which app is open, never what is on the screen.', // set.bubble.asks
  overlay: 'Allow Display over other apps', // set.bubble.overlay
  overlayBody: 'So the bubble can show. Find Hatch and turn it on.', // set.bubble.overlay.body
  usage: 'Allow Usage access', // set.bubble.usage
  usageBody: "So Hatch knows which app you're in. Find Hatch and turn it on.", // set.bubble.usage.body
  hiddenOn: (n: number) => `Hidden on ${n} ${n === 1 ? 'app' : 'apps'}`, // set.bubble.hidden
  hiddenOnBody: 'Tap to show it on every app again.', // set.bubble.hidden.body
  assistant: 'Use Hatch as your assistant', // set.assistant
  assistantBody: "Choose Hatch under Digital assistant app. Your phone's assistant gesture then opens Hatch.", // set.assistant.body
  copies: 'Changed copies', // set.copies
  copyOn: 'Your copy is in use. Tap to go back to the original.', // set.copies.active
  copyOff: 'Not in use. Tap to remove it.', // set.copies.inactive

  claude: 'Claude', // set.claude
  claudeBody: 'Claude makes your apps, on the Claude Pro or Max plan you have. There is nothing else to pay for.', // set.claude.body
  signedIn: 'Signed in', // set.claude.in
  signedOut: 'Not signed in', // set.claude.out
  signIn: 'Sign in', // set.claude.signIn
  offline: 'Offline', // set.claude.offline
  spoken: 'Spoken replies', // set.claude.spoken

  about: 'About', // set.about
  restart: 'Restart Hatch', // set.about.restart
  runs: 'How Hatch runs', // set.about.engine
  byItself: 'By itself', // set.about.engine.v2
  termux: 'With Termux', // set.about.engine.termux
  fellBack: 'With Termux. Hatch could not run by itself on this phone', // set.about.engine.fellBack
  fallback: "Hatch can't run by itself here yet", // set.about.fallback
  fallbackBody: 'It uses Termux instead, and tries again after an update or a restart of the phone. When that works, you sign in to Claude once more. Your apps and their data stay.', // set.about.fallback.body
  shareReason: 'Share the reason', // set.about.fallback.send
  claudeCode: (v: string) => `Claude Code ${v}`, // set.about.claude
  licences: 'Open source licences', // set.about.licences
  source: (s: string) => `Source: ${s}`, // set.about.source
};
