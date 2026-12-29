// The first minute's words (design/COPY.md section 1), kept apart from ../strings.ts. Keys as comments.
export const O = {
  // Say what you want.
  wishTitle: 'What do you want on your phone?', // start.wish.title
  wishBody: 'Say it, and Hatch makes it. You can change it by asking, too.', // start.wish.body
  look: 'Look around first', // start.look
  restore: 'Restore', // start.restore

  // Your words, while the last things are done.
  yours: 'You asked for', // start.yours
  change: 'Change', // start.yours.change
  sent: 'Opens next', // start.sent

  folderTitle: 'Keep it on this phone', // start.folder.title
  folderBody: 'Your apps and what you put in them stay in a folder here. On the next screen, turn on Hatch.', // start.folder.body
  folderButton: 'Allow the folder', // start.folder.button
  folderRefused: "Hatch can't keep or open anything without its folder. Find Hatch on the next screen and turn it on.", // start.folder.refused

  signinTitle: 'Sign in with Claude', // start.signin.title
  signinBody: "Claude makes it, on the Claude Pro or Max plan you have. There's nothing else to pay for.", // start.signin.body
  signinButton: 'Sign in', // start.signin.button
  signinWaiting: 'Sign-in opens as soon as Hatch is ready.', // start.signin.waiting
  signinOpen: 'Finish in your browser. Hatch goes on by itself.', // start.signin.open
  signinPasteCode: 'If it shows a code, paste it here', // start.signin.pasteCode
  signinSend: 'Use this code', // start.signin.send
  signinAgain: 'Open sign-in again', // start.signin.again
  signinFailed: "Claude didn't sign you in. Check you're online, then try again.", // start.signin.failed
  noPlan: 'No Claude plan?', // start.signin.noPlan
  noPlanBody: 'Making and changing things needs Claude Pro or Max. Your home screen and apps friends send you work without it.', // start.signin.noPlan.body
  noPlanButton: 'See the plans', // start.signin.noPlan.button

  // Getting ready, with the real numbers.
  ready: 'Getting Hatch ready…', // start.ready
  readyMb: (got: number, all: number) => `Getting Hatch ready: ${got} of ${all} MB`, // start.ready.mb
  failedOffline: "You're offline. Hatch goes on when you're back.", // start.failed.offline
  failedDownload: 'The download stopped. Hatch keeps trying.', // start.failed.download
  failedStorage: 'This phone is short on space. Free some up and try again.', // start.failed.storage
  failedSpace: (need: number, have: number) => `Hatch needs ${need} MB free. This phone has ${have} MB.`, // start.failed.space
  failedOther: "Setup stopped. Check you're online, then try again.", // start.failed.other
  freeUp: 'Free up space', // start.failed.freeUp
  retry: 'Try again', // start.retry
  notNow: 'Not now', // common.notNow

  // The bar you say it in.
  barHold: 'Hold to talk', // start.bar.hold
  barOrType: 'or tap to type', // start.bar.orType
  barListening: 'Listening', // start.bar.listening
  barLetGo: 'Let go when done', // start.bar.letGo
  barTapDone: 'Tap when done', // start.bar.tapDone
  barTalkNow: 'Talk now', // start.bar.talkNow
  barPlaceholder: 'Anything you like', // start.bar.placeholder
  barAskingMic: 'Allow the microphone so Hatch can hear you.', // start.bar.askingMic
  barMicNeeded: 'Hatch needs the microphone to hear you. You can type instead.', // start.bar.micNeeded
  barUnavailable: "Talking isn't available on this phone. Tap to type.", // start.bar.unavailable
  barNothing: "Didn't catch that. Try again.", // start.bar.nothing
  barSend: 'Send', // bar.a11y.send

  // Home: what you asked for, still waiting for a sign-in.
  waitingSignIn: 'Sign in below, and Claude starts on it.', // home.wish.signIn
  waitingForget: 'Forget it', // home.wish.forget

  // Home's questions, once each, when they matter (asks.ts).
  asks: {
    notifications: { title: 'Hear when it’s ready?', body: 'It takes a few minutes. You can put your phone away.', yes: 'Tell me' }, // home.ask.notifications
    home: { title: 'Keep Hatch as your home screen?', body: 'What you make is then one press of Home away.', yes: 'Set as home' }, // home.ask.home
    rescue: { title: 'Add a rescue button?', body: 'If home ever breaks, it brings it back. It sits with Wi-Fi in Quick Settings.', yes: 'Add it' }, // home.ask.rescue
    battery: { title: 'Keep automations running?', body: 'Android may pause Hatch when the screen is off.', yes: 'Keep running' }, // home.ask.battery
    updates: { title: 'Let Hatch update itself?', body: 'An update is waiting for you to allow it.', yes: 'Allow' }, // home.ask.updates
  },

  // What Hatch may do (Settings and the rescue open it).
  setupTitle: 'What Hatch may do', // setup.title
  setupLine: 'Notifications, updates, the rescue button and more', // setup.line
  setupIntro: 'Tap one to turn it on. To turn one off, use Android’s settings.', // setup.intro
  setupOn: 'On', // setup.on
  setupOff: 'Off', // setup.off
  setupClose: 'Close', // setup.close
  claude: 'Claude', // setup.claude
  claudeOff: 'Signed out. Tap to sign in.', // setup.claude.off
  claudeOn: 'Signed in', // setup.claude.on
  backup: "Google's backup", // setup.backup
  backupWhy: "Saves Hatch's settings, if this phone has a screen lock. Your apps are saved by Backup, in Home settings.", // setup.backup.why
  perms: {
    home: { name: 'Home screen', why: 'Home always comes back to Hatch' }, // setup.home
    notifications: { name: 'Notifications', why: 'Tells you when something is ready' }, // setup.notifications
    battery: { name: 'Run with the screen off', why: 'So Android does not pause your automations' }, // setup.battery
    updates: { name: 'Update itself', why: 'New versions of Hatch install by themselves' }, // setup.updates
    rescue: { name: 'Rescue button', why: 'In Quick Settings, gets your home screen back' }, // setup.rescue
    dots: { name: 'Notification access', why: "Dots on icons, and automations about other apps' notifications" }, // setup.dots
    mic: { name: 'Microphone', why: 'So you can talk to Hatch' }, // setup.mic
    nearby: { name: 'Nearby devices', why: 'For apps that connect to the phone next to you' }, // setup.nearby
  },
  permsRestricted: 'On the next screen, tap the three dots at the top, then Allow restricted settings. Then come back.', // setup.restricted
  permsSleepGuide: 'Tap Never sleeping apps, then add Hatch, and Termux if it is in the list.', // setup.battery.guide
};
