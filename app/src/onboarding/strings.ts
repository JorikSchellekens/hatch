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
  readyDone: 'Ready ✓', // onboarding.ready.done
  readyFiles: 'Hatch keeps your apps in a folder on this phone. Allow that first.', // onboarding.ready.files
  readyFilesButton: 'Allow', // onboarding.ready.files.button
  failedOffline: "You're offline. Connect to the internet and try again.", // onboarding.ready.failed.offline
  failedDownload: 'The download stopped. Check your internet and try again.', // onboarding.ready.failed.download
  failedStorage: 'This phone is short on space. Free some up and try again.', // onboarding.ready.failed.storage
  failedOther: "Setup got stuck. Let's try that again.", // onboarding.ready.failed.other
  retry: 'Try again', // onboarding.ready.retry
  next: 'Next', // onboarding.next

  signinTitle: 'Sign in with Claude', // onboarding.signin.title
  signinBody: "Hatch makes apps with your Claude subscription. There's nothing else to pay for.", // onboarding.signin.body
  signinButton: 'Sign in', // onboarding.signin.button
  signinCopyCode: 'Copy the code, then come back.', // onboarding.signin.copyCode
  signinPasteCode: 'Paste the code', // onboarding.signin.pasteCode
  signinSuccess: "You're in ✓", // onboarding.signin.success
  signinFailed: "That didn't go through.", // onboarding.signin.failed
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
  permsSleepGuide: 'Tap Never sleeping apps, then add Hatch and the Hatch engine.', // onboarding.perms.sleep.guide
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
  homeBody: 'All your apps are here, plus the ones you make.', // onboarding.home.body
  homeButton: 'Set as home', // onboarding.home.button
  homeHint: 'Pick Hatch in the list.', // onboarding.home.hint
  homeSkip: 'Not now', // onboarding.home.skip

  firstTitle: 'Make your first app', // onboarding.first.title
  firstBody: 'Tap one, or say your own.', // onboarding.first.body
  // Only the everyday and silly chips are live. The phone-to-phone chips
  // (onboarding.first.chip.nearby, .pong) stay hidden until the owner confirms
  // Nearby works on the S23.
  chips: ['Count my glasses of water today', 'A magic 8-ball I can shake'], // onboarding.first.chip.everyday, .silly
};
