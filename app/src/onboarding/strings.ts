// Onboarding strings (design/COPY.md section 1). Kept apart from ../strings.ts
// so the bar and onboarding can change in parallel; keys as comments.
export const O = {
  helloTitle: 'Say what you need. Get an app.', // onboarding.hello.title
  helloBody: 'Hatch is your home screen, plus any app you can describe.', // onboarding.hello.body
  helloButton: "Let's go", // onboarding.hello.button

  readyTitle: 'Getting Hatch ready', // onboarding.ready.title
  readyBody: 'This takes a minute or two. Stay on Wi-Fi if you can.', // onboarding.ready.body
  readyDownloading: 'Getting the tools…', // onboarding.ready.status.downloading
  readyPreparing: 'Unpacking…', // onboarding.ready.status.preparing
  readyStarting: 'Almost there…', // onboarding.ready.status.starting
  readyDone: 'Ready', // onboarding.ready.done
  readyFiles: 'Hatch keeps your apps in a folder on this phone. Allow that first.', // onboarding.ready.files
  readyFilesButton: 'Allow', // onboarding.ready.files.button
  failedOffline: "You're offline. Connect to the internet and try again.", // onboarding.ready.failed.offline
  failedDownload: 'The download stopped. Check your internet and try again.', // onboarding.ready.failed.download
  failedStorage: 'This phone is short on space. Free some up and try again.', // onboarding.ready.failed.storage
  failedOther: "Setup stopped. Check you're online, then try again.", // onboarding.ready.failed.other
  retry: 'Try again', // onboarding.ready.retry
  next: 'Next', // onboarding.next

  signinTitle: 'Sign in with Claude', // onboarding.signin.title
  signinBody: "Hatch makes apps with your Claude subscription. There's nothing else to pay for.", // onboarding.signin.body
  signinButton: 'Sign in', // onboarding.signin.button
  signinCopyCode: 'Copy the code, then come back.', // onboarding.signin.copyCode
  signinPasteCode: 'Paste the code', // onboarding.signin.pasteCode
  signinSuccess: "You're in", // onboarding.signin.success
  signinAgain: 'Open sign-in again', // onboarding.signin.again
  signinFailed: "Claude didn't sign you in. Check you're online, then try again.", // onboarding.signin.failed
  signinRetry: 'Try again', // onboarding.signin.retry

  permsTitle: 'A few permissions', // onboarding.perms.title
  permsBody: 'So your apps can do more. You can change these any time in Settings.', // onboarding.perms.body
  permsButton: 'Allow everything', // onboarding.perms.button
  permsSkip: 'Not now', // onboarding.perms.skip
  permsMic: 'Microphone: so you can talk to Hatch', // onboarding.perms.mic
  permsNotifications: 'Notifications: to tell you when an app is ready', // onboarding.perms.notifications
  permsDots: 'Notification access: for dots on apps with something new', // onboarding.perms.dots
  permsNearby: 'Nearby devices: to send apps to the phone next to you', // onboarding.perms.nearby
  permsLocation: 'Location: for apps that need where you are, like weather', // onboarding.perms.location
  permsCamera: 'Camera: for apps that use the camera', // onboarding.perms.camera
  permsContacts: 'Contacts and calendar: for apps that use them', // onboarding.perms.contacts
  permsFiles: 'Files: so Hatch can keep your apps on this phone', // onboarding.perms.files
  permsInstall: 'Install apps: so Hatch can update itself', // onboarding.perms.install
  permsSleep: "Never sleeping apps: so the phone doesn't pause Hatch", // onboarding.perms.sleep
  permsSleepGuide: 'Tap Never sleeping apps, then add Hatch, and Termux if it is in the list.', // onboarding.perms.sleep.guide
  permsRestricted: 'On the next screen, tap the three dots at the top, then Allow restricted settings. Then come back.', // onboarding.perms.restricted
  itemDone: '✓', // onboarding.perms.itemDone
  // Screen-reader state of each permission row.
  permsStateTodo: 'Not yet', // onboarding.perms.state.todo
  permsStateWorking: 'Waiting for you', // onboarding.perms.state.working
  permsStateDone: 'Done', // onboarding.perms.state.done

  backupTitle: 'Keep your apps safe', // onboarding.backup.title
  backupBody: 'Back them up to your Google account, so a new phone gets them too.', // onboarding.backup.body
  backupButton: 'Turn on', // onboarding.backup.button
  backupSkip: 'Skip', // onboarding.backup.skip

  homeTitle: 'Make Hatch your home screen', // onboarding.home.title
  homeBody: 'All your apps, plus the ones you make. And the home screen itself is yours to rebuild, just by asking.', // onboarding.home.body
  homeButton: 'Set as home', // onboarding.home.button
  homeHint: 'Pick Hatch in the list.', // onboarding.home.hint
  homeSkip: 'Not now', // onboarding.home.skip

  firstTitle: 'Make your first app', // onboarding.first.title
  firstBody: 'Tap one, or say your own.', // onboarding.first.body
  // Things people pay for every month (design/EXAMPLES.md): each one a real app, made in one go.
  chips: ['A habit tracker with streaks', 'A budget: what I can still spend this month', 'A gym log where "same again" repeats my last set'], // onboarding.first.chip.habits, .budget, .gym
  firstBodyBar: 'Tap one, or hold the bar and say your own.', // onboarding.first.bodyBar
  firstNeedsSignIn: 'Sign in to Claude first. Then make your first app.', // onboarding.first.needsSignIn
  firstSignIn: 'Sign in', // onboarding.first.signIn
  firstLater: 'Not now', // onboarding.first.later
  firstTourDone: 'Done', // onboarding.first.tourDone

  // The tour (SPEC 5, COPY.md 1 "The tour"). Keys as comments.
  helloTiles: ['Habits', 'Budget', 'Gym'], // onboarding.hello.tiles (the finale's three ideas)
  skip: 'Skip', // onboarding.skip
  helloSkip: 'Skip the tour', // onboarding.hello.skip
  close: 'Close', // onboarding.close

  // The wave at the top fills while Hatch gets ready.
  engineLine: 'Getting Hatch ready…', // onboarding.engine.line
  engineReadyLine: 'Hatch is ready', // onboarding.engine.readyLine
  engineStuckLine: 'Setup got stuck. Tap to try again.', // onboarding.engine.stuckLine
  engineOfflineLine: "You're offline. Tap to try again.", // onboarding.engine.offlineLine
  signinWaiting: 'Getting Hatch ready first…', // onboarding.signin.waiting

  filesTitle: 'Your apps live on this phone', // onboarding.files.title
  filesBody: "Hatch keeps them in a folder here and can't work without it. Allow it on the next screen, then come back.", // onboarding.files.body
  filesButton: 'Allow', // onboarding.files.button

  // The practice bar (talk, change, first).
  barHold: 'Hold to talk', // onboarding.bar.hold
  barOrType: 'or tap to type', // onboarding.bar.orType
  barListening: 'Listening', // onboarding.bar.listening
  barLetGo: 'Let go when done', // onboarding.bar.letGo
  barTapDone: 'Tap when done', // onboarding.bar.tapDone
  barTalkNow: 'Talk now', // onboarding.bar.talkNow
  barPlaceholder: 'Type anything…', // onboarding.bar.placeholder
  barAskingMic: 'Allow the microphone so Hatch can hear you.', // onboarding.bar.askingMic
  barMicNeeded: 'Hatch needs the microphone to hear you. You can type instead.', // onboarding.bar.micNeeded
  barUnavailable: "Talking isn't available on this phone. Tap to type.", // onboarding.bar.unavailable
  barNothing: "Didn't catch that. Try again.", // onboarding.bar.nothing
  barDone: 'Done', // onboarding.bar.done

  talkTitle: 'Hold the bar and talk', // onboarding.talk.title
  talkBody: 'Say anything. Let go when you are done. Nothing is sent.', // onboarding.talk.body
  talkHeard: "That's all it takes. Say what you need, and Hatch makes it.", // onboarding.talk.heard
  talkAgain: 'Try again, or go on.', // onboarding.talk.again

  changeTitle: 'Change anything by asking', // onboarding.change.title
  changeBody: 'Try it on this little app. Tap a change, or hold the bar and say one.', // onboarding.change.body
  changeChips: { blue: 'Make it blue', bigger: 'Bigger buttons', round: 'Rounder', dark: 'Dark mode', sunset: 'Warmer colours' }, // onboarding.change.chip.*
  changeWorking: 'Changing it…', // onboarding.change.working
  changeUndo: 'Undo', // onboarding.change.undo
  changeUndone: 'Back as it was.', // onboarding.change.undone
  changeGuessed: 'Here, this one only knows a few changes. Hatch itself does what you ask.', // onboarding.change.guessed
  cardName: 'Water', // onboarding.change.card.name
  cardUnit: (n: number) => (n === 1 ? 'glass today' : 'glasses today'), // onboarding.change.card.unit
  cardAdd: 'Add a glass', // onboarding.change.card.add

  actionsTitle: 'Use apps without opening them', // onboarding.actions.title
  actionsBody: 'Apps can do things right from the bar, on any screen.', // onboarding.actions.body
  actionsSay: 'Log a glass of water', // onboarding.actions.say
  actionsWorking: 'Logging it…', // onboarding.actions.working
  actionsDone: (n: number) => `Water: ${n} ${n === 1 ? 'glass' : 'glasses'} today`, // onboarding.actions.done
  actionsTry: 'Try it', // onboarding.actions.try
  actionsAgain: 'Again', // onboarding.actions.again

  rulesTitle: 'When this happens, do that', // onboarding.rules.title
  rulesBody: 'Say a rule in the bar. Your phone does it, even with Hatch closed. Undo takes it back.', // onboarding.rules.body
  rulesWhen: 'When', // onboarding.rules.when
  rulesIf: 'If', // onboarding.rules.if
  rulesDo: 'Do', // onboarding.rules.do
  rules: {
    ride: {
      chip: 'The ride',
      said: 'When Uber says my driver is 2 minutes away, play my get-up song. Loud.',
      when: "Uber's notification says 2 min or less",
      if: null,
      do: 'Play your get-up song at 80% volume',
      note: 'Playing your get-up song',
      app: 'Music',
    },
    spend: {
      chip: 'Spending',
      said: 'If I spend more than £150 this week, tell me.',
      when: 'Budget logs something you spent',
      if: 'More than £150 this week',
      do: 'A heads-up with what you spent',
      note: "£164 spent this week. That's over your £150.",
      app: 'Budget',
    },
    water: {
      chip: 'Water nudge',
      said: "At 9 pm, if I've had fewer than 6 glasses, nudge me.",
      when: '9:00 pm',
      if: 'Fewer than 6 glasses today',
      do: 'A nudge with an Add a glass button',
      note: 'Time for a glass? You are at 4 of 6.',
      app: 'Water',
    },
  }, // onboarding.rules.example.*
  rulesDots: "Rules about other apps' notifications, and the dots on icons, need notification access.", // onboarding.rules.dots
  rulesDotsButton: 'Allow', // onboarding.rules.dots.button
  rulesDotsDone: 'Notification access is on', // onboarding.rules.dots.done

  rescueTitle: 'Nothing can lock you out', // onboarding.rescue.title
  rescueBody: 'Every change can be undone. Swipe up on the bar to see every change and conversation. And the rescue tile always gets your home screen back.', // onboarding.rescue.body
  rescueTile: 'Hatch rescue', // onboarding.rescue.tile
  qsTiles: ['Wi-Fi', 'Bluetooth', 'Torch'], // onboarding.rescue.qsTiles (the pretend Quick Settings)
  rescueTapTile: 'Tap the tile', // onboarding.rescue.tapTile
  rescueAdd: 'Add the tile', // onboarding.rescue.add
  rescueAdded: 'The rescue tile is in Quick Settings', // onboarding.rescue.added
  rescueNotNow: 'Not now', // onboarding.rescue.notNow

  yoursTitle: 'Yours, on your phone', // onboarding.yours.title
  yoursData: 'Your apps keep what they record on this phone, not on a Hatch server.', // onboarding.yours.data
  yoursSend: 'Share an app with a link. Friends get your changes too.', // onboarding.yours.send
  yoursUpdates: 'Hatch updates itself, and your changes come along.', // onboarding.yours.updates
  yoursAsk: 'Apps ask before they use your places, calendar or notifications.', // onboarding.yours.ask
  // True as built: withHatchEngine.js backs up shared preferences only; the copy of the apps (SPEC 13) is not there yet.
  yoursBackupWhat: "Google can save Hatch's settings. It doesn't save your apps.", // onboarding.yours.backup.what
  yoursBackup: "Open Google's backup settings", // onboarding.yours.backup

  extrasTitle: 'A few more things', // onboarding.extras.title
  extrasBody: "Each one opens Android's own screen. Skip any you like.", // onboarding.extras.body
  extrasButton: 'Allow these', // onboarding.extras.button

  // Home: the one-time card for people who had Hatch before the tour existed.
  whatsNewTitle: 'New: a tour of Hatch', // onboarding.whatsNew.title
  whatsNewBody: 'A short, hands-on look at talking, changing, rules and the rescue.', // onboarding.whatsNew.body
  whatsNewShow: 'Show me', // onboarding.whatsNew.show
  whatsNewLater: 'Not now', // onboarding.whatsNew.later
  showTour: 'Show the tour again', // onboarding.showTour
  showTourLine: 'A short, hands-on tour. Nothing on your phone changes.', // onboarding.showTour.line
};
