// User-facing strings. Keys and text come from design/COPY.md where a key
// exists; entries marked PLACEHOLDER have no COPY.md key yet.
export const S = {
  crashTitle: (name: string) => `${name} hit a snag`, // crash.title
  crashBody: 'Your last change probably caused it. Undo it, or let Claude fix it.', // crash.body
  crashBodyNoUndo: 'Let Claude take a look and fix it.', // crash.bodyNoUndo
  crashBodyReceived: 'Try again. If it keeps happening, ask whoever sent it for a new copy.', // crash.bodyReceived
  crashUndo: 'Undo last change', // crash.undo
  crashFix: 'Fix it', // crash.fix
  crashClose: 'Close', // crash.close

  // Groups (COPY.md "Groups")
  close: 'Close', // crash.close

  // Conversation sheet and History (COPY.md section 3)
  sheetNewConversation: 'New conversation', // sheet.newConversation
  sheetEarlier: 'Conversations', // sheet.earlier (a11y label: this app's conversations)
  sheetNoConversations: 'No conversations yet.', // sheet.earlier.empty
  sheetForgetRow: (name: string) => `Forget everything about ${name}`, // sheet.forget.row (last in an app's Conversations)
  sheetForgetNo: 'Cancel', // sheet.forget.confirm.no
  sheetForgetTitle: (name: string) => `Forget everything about ${name}?`, // sheet.forget.confirm.title
  sheetForgetBody: 'Claude forgets every conversation in this app, its notes about it, and any preferences it picked up here. The app and what you saved in it stay.', // sheet.forget.confirm.body
  sheetForgetYes: 'Forget', // sheet.forget.confirm.yes
  sheetForgetBusy: 'Wait until the change finishes, then try again.', // sheet.forget.busy
  sheetForgetFailed: "Couldn't forget this time. Nothing was changed.", // sheet.forget.failed
  sheetEmpty: 'Ask for a change. It happens while you watch.', // sheet.empty
  sheetGoBack: 'Go back to here', // sheet.goBack
  sheetSeeChange: 'See this change', // sheet.seeChange (a11y label of a turn's picture: opens it in Changes)
  sheetWentBack: (time: string) => `Back to how it was at ${time}.`, // sheet.wentBack
  sheetRecent: 'Recently made', // sheet.home.recent
  sheetRecentEmpty: 'Nothing made yet. Ask for something below.', // sheet.home.recentEmpty
  sheetRemoved: 'Recently removed', // sheet.home.removed
  bringBack: (name: string) => `Bring back ${name}`, // sheet.home.bringBack
  broughtBack: (name: string) => `${name} is back`, // bar.done.broughtBack
  sheetConversations: 'Conversations', // PLACEHOLDER sheet.home.conversations
  sheetOlder: 'Older conversations', // sheet.home.older (home's list: every conversation the phone keeps)
  sheetHomeTitle: 'Hatch', // PLACEHOLDER (title of a home conversation)
  sheetConversationsBack: 'All conversations', // PLACEHOLDER (a11y label of the back arrow to the list)
  sheetRunning: 'Working on it', // PLACEHOLDER (a11y label of a conversation's live mark)
  // A turn that did not finish, in the sheet (COPY.md section 3)
  sheetFailedChecks: "That change didn't work, so it was put back. Try saying it another way.", // sheet.failed.checks
  sheetFailedLimit: 'Claude needed a break, so nothing happened.', // sheet.failed.limit
  sheetFailedLogin: "Claude wasn't signed in, so nothing happened.", // sheet.failed.login
  sheetFailedReach: "Couldn't reach Claude, so nothing happened.", // sheet.failed.reach
  sheetInterrupted: 'Stopped before it was done.', // sheet.stopped.interrupted
  sheetTryAgain: 'Try again', // sheet.tryAgain
  sheetDetails: 'Details', // sheet.details
  agoNow: 'just now', // PLACEHOLDER time.ago.now
  agoMin: (n: number) => `${n} min ago`, // PLACEHOLDER time.ago.min
  agoHours: (n: number) => `${n} h ago`, // PLACEHOLDER time.ago.hours
  agoYesterday: 'yesterday', // PLACEHOLDER time.ago.yesterday
  agoDays: (n: number) => `${n} days ago`, // PLACEHOLDER time.ago.days
  historyTitle: 'Changes', // history.title
  historyOvernight: 'Hatch made this overnight', // history.overnight
  historyAsked: (request: string) => `You asked: ${request}`, // history.asked
  historyRemoveAsk: (what: string) => `Take out: ${what}`, // history.remove.ask
  historyUpdateWaiting: 'A Hatch update is waiting. It touches parts you changed, so your version stays as it is for now.', // history.update.waiting
  historyUpdateWhy: (reason: string) => `Last try: ${reason}`, // history.update.why
  historyUpdateTry: 'Try again', // history.update.try
  historyUpdateTrying: 'Trying…', // history.update.trying

  // A thing's place (COPY.md "A thing's place"); app/src/sheet/place
  placeAsk: 'What should change?', // place.ask
  placeNew: 'Something new', // place.new (its name is not known yet)
  placeMade: (when: string) => `Made ${when}`, // place.made
  placeChanged: (when: string) => `Changed ${when}`, // place.changed
  placeWentBack: (when: string) => `Went back ${when}`, // place.wentBack
  placeFrom: (who: string) => `From ${who}`, // place.from
  placeStarting: 'Getting started', // place.starting
  placeChanging: 'Making your change', // place.changing
  placeAsks: 'It has a question for you', // place.asks
  placeNotYet: 'Not made yet', // place.notYet
  placeSnag: 'Hit a snag. Nothing is lost.', // place.snag
  placeTryNow: 'Try now', // place.tryNow
  placeSignIn: 'Sign in to go on', // place.signIn
  placeBackTo: (when: string) => `Back to how it was ${when}`, // place.backTo
  placeBackOlder: 'Back to an older version', // place.backOlder
  placeFirst: 'How it came', // place.first
  placeVersion: (n: number, of: number, what: string) => `Version ${n} of ${of}. ${what}`, // place.version.a11y
  placeSaid: 'What you said', // place.said
  placeSaidNone: 'Nothing yet. Say what should change.', // place.said.none
  placeTakeOut: 'Take this out', // place.said.takeOut
  placeNotIn: 'Not in it any more', // place.said.notIn
  placeForgot: (name: string) => `Claude forgot what it learned in ${name}`, // sheet.forget.done
  placeForgetHow: 'The app and what you saved in it stay.', // place.forget.how
  placePeople: 'People', // place.people
  placeOnlyYou: 'Only you', // place.people.none
  placeUses: 'What it can use', // place.uses
  placeUsesOf: (name: string) => `What ${name} can use`, // grants.title
  placeUsesNone: 'Nothing yet', // place.uses.none
  placeUsesEmpty: (name: string) => `${name} hasn't asked for anything yet.`, // grants.empty
  placeAutos: 'Automations', // place.automations
  placeAutosNone: 'None yet', // place.automations.none
  placeAutosEmpty: 'Say when something should happen, and it shows up here.', // place.automations.empty
  placeSend: 'Send to a friend', // place.send
  placeSendTitle: (name: string) => `Send ${name}`, // place.send.title
  placeSendCopy: 'A copy of their own', // place.send.copy
  placeSendCopyHow: 'Nothing of yours is in it. When you change the app, theirs changes too.', // place.send.copy.how
  placeSendMine: 'Add someone to mine', // share.group
  placeSendMineHow: 'You see and change what is in it together.', // place.send.mine.how
  placeSendStop: 'Stop sharing', // place.send.stop
  placeSendStopHow: 'The link stops working. Copies people have stay as they are.', // place.send.stop.how
  placeSendFile: 'As a file', // place.send.file
  placeSendFileHow: 'A copy that stays as it is.', // place.send.file.how
  placeFailed: "That didn't work. Nothing changed. Try again in a moment.", // place.failed
  placeStopUpdates: 'Stop updates', // home.menu.stopUpdates
  placeStopUpdatesHow: 'It stays as it is now.', // place.stopUpdates.how
  placeAdd: 'Add to home', // place.add
  placeOldIcon: 'Use my old icon', // place.icon.old
  placeOldIconHow: 'It is still here, just as it was.', // place.icon.old.how
  placeRoundIcon: 'Use the round icon', // place.icon.round
  placeRoundIconHow: 'Your old icon stays, and you can switch back.', // place.icon.round.how
  placeRemove: 'Remove', // place.remove
  placeRemoveHow: 'You can bring it back.', // place.remove.how
  placeRemoveNot: "That didn't work, so nothing was removed. Try again in a moment.", // place.remove.failed
  placeRemoved: (name: string) => `${name} removed`, // place.removed

  // People in a thing's place (COPY.md "Groups"); app/src/sheet/place/People.tsx
  peopleNone: 'Only you have it. Where an app can be used together, you start that in the app itself, and everyone in it is here.', // place.people.how
  peopleYou: 'You', // group.people.you
  peopleSomeone: 'Someone', // group.people.someone
  peopleHere: 'here now', // group.people.here
  peopleJoined: (when: string) => `joined ${when}`, // group.people.joined
  peopleUse: 'can use it', // group.role.use
  peopleLook: 'can only look', // group.role.look
  peopleCanUse: 'Can use it', // group.role.use
  peopleCanLook: 'Can only look', // group.role.look
  peopleMaker: 'started this', // group.role.maker
  peopleTheMaker: 'started this, makes the app', // group.role.theMaker
  peopleUses: 'They can see and change what is in it, and add people.', // group.role.use.body
  peopleLooks: 'They can see what is in it, and change nothing.', // group.role.look.body
  peopleNowLooks: 'They can see what is in it, and change nothing. What they added stays.', // group.role.nowLook
  peopleApp: (who: string) => `Only ${who} can change the app itself for everyone.`, // group.role.app
  peopleBossYou: 'you', // group.role.app
  peopleBossSomeone: 'the person who made it', // group.role.app
  peopleAdd: 'Add someone', // group.invite.button
  peopleSend: 'Send a link', // group.invite.share
  peopleCode: 'Show the code', // group.invite.code
  peopleMessage: (group: string, link: string) => `Join ${group} on Hatch: ${link}`, // group.invite.message
  peopleLinks: 'Links that still work', // group.links
  peopleUntil: (date: string) => `For anyone who has it, until ${date}`, // group.links.until
  peopleStop: 'Stop', // group.links.stop
  peopleRemoveTitle: (name: string) => `Remove ${name}?`, // group.remove.title
  peopleRemoveBody: 'Nothing new reaches them, and links to this group stop working. What they already have stays on their phone.', // group.remove.body
  peopleInvitedBy: (name: string | null) => (name ? `Invited by ${name}.` : 'Invited by you.'), // group.invitedBy, group.invitedBy.you
  peopleLeave: 'Leave', // group.leave
  peopleLeaveTitle: (group: string) => `Leave ${group}?`, // group.leave.title
  peopleLeaveBody: 'What is in it goes from this phone. The others keep it.', // group.leave.body
  peopleLeaveAlone: 'You are the only one here, so what is in it is gone for good.', // group.leave.alone
  peopleEnded: "You're no longer in this group. What you had stays on this phone.", // group.ended
  peopleForget: 'Remove from this phone', // group.ended.remove
  peopleForgetTitle: (group: string) => `Remove ${group} from this phone?`, // group.ended.title
  peopleForgetBody: 'Everything you had from this group goes from this phone.', // group.ended.body
  peopleKeep: 'Keep it', // group.ended.keep

  // What Hatch learns (COPY.md "What Hatch learns (in an app's History)")
  learnsImprove: 'Let Hatch improve this app', // learns.improve
  learnsImproveBody: (name: string) => `At night, while your phone charges, Hatch may make one small change to ${name}. You can undo it.`, // learns.improve.body
  learnsTitle: 'What Hatch learns from this app', // learns.title
  learnsBody:
    'Hatch notices which buttons you use, how long you stay and what goes wrong. It stays on this phone. A short summary goes to Claude only when Hatch improves this app. Never anything you type.', // learns.body
  learnsEmpty: (name: string) => `Nothing yet. Use ${name} for a bit.`, // learns.empty
  learnsClear: 'Clear', // learns.clear
  learnsCleared: 'Cleared.', // learns.cleared
  stopped: 'Stopped.', // bar.stopped
  undone: (name: string) => `Undone. ${name} is back how it was.`, // bar.undone
  actionUndone: 'Undone', // bar.action.undone
  back: 'Back', // PLACEHOLDER (a11y label of the sheet's back arrow)
  retry: 'Try again', // onboarding.setup.retry
  homeTitle: 'Your apps', // PLACEHOLDER
  homeBody: 'All your apps are here, plus the ones you make.', // PLACEHOLDER
  filesTitle: 'Hatch needs your files', // safe.files.title
  filesBody: 'So it can keep your apps on this phone.', // safe.files.body
  filesButton: 'Allow', // PLACEHOLDER
  emptyApps: 'Nothing made yet. Ask for something below.', // sheet.home.recentEmpty

  // The Hatch bar (COPY.md section 2)
  barIdleHome: 'Ask Hatch', // bar.idle.home
  barPlaceholderHome: 'Find or make anything', // bar.placeholder.home
  barPlaceholderShort: 'Find or make', // bar.placeholder.home.short
  barPlaceholderApp: 'What should change?', // bar.placeholder.app
  barA11ySend: 'Send', // bar.a11y.send
  verbOpen: 'Open', // field.open
  verbSignIn: 'Sign in', // field.signin
  verbSigningIn: 'Opening…', // field.signin.opening
  verbMake: 'Make', // field.make
  verbAsk: 'Ask', // field.ask
  verbChange: 'Change', // field.change
  insideOf: (app: string) => `In ${app}`, // field.inside
  wishMake: 'Make this app', // field.make.title
  wishMakeDetail: 'It gets a place on your home screen', // field.make.detail
  wishAsk: 'Ask Hatch', // field.ask.title
  wishAskDetail: 'You get an answer, not an app', // field.ask.detail
  sheetYours: 'Yours', // apps.yours
  sheetYoursA11y: 'Only apps you made', // apps.yours.a11y
  plainInfo: 'App info', // home.menu.appInfo
  plainUninstall: 'Uninstall', // home.menu.uninstall
  sheetApps: 'All apps', // apps.a11y
  sheetCloseApps: 'Close apps', // apps.close.a11y
  sheetTalk: 'What you asked Hatch', // field.talk.a11y
  talksTitle: 'What you asked', // talk.list.title
  talkMore: 'Ask something else', // talk.more
  talkLooking: 'Looking', // talk.looking
  talkChanged: 'Changed', // talk.changed (a change's line; a tap shows its steps, Go back to here and See this change)
  talkPicture: 'The picture you sent', // talk.picture.a11y
  fieldPicture: 'Add a picture', // field.picture.a11y
  fieldPictureOff: 'Take the picture away', // field.picture.remove.a11y
  pictureFailed: "Couldn't read that picture.", // field.picture.failed
  barA11y: 'Hatch bar. Tap to type, hold to talk.', // bar.a11y.bar
  statusStart: 'Getting started…', // bar.status.start
  barGettingReady: 'Getting Hatch ready…', // start.ready
  // Builder interaction (COPY.md "Builder interaction", A5)
  didntCatch: "Didn't catch that. Try again?", // bar.didntCatch
  cancelHint: 'Let go to cancel', // bar.cancel
  micNeeded: 'Hatch needs the microphone to hear you.', // bar.micNeeded
  // Hold to talk states (COPY.md "Listening"); app/src/bar/voiceLook.ts picks them
  voiceListening: 'Listening', // bar.listening.title
  voiceLetGo: 'Let go to send', // bar.listening.letGo
  voiceTapToSend: 'Tap to send', // bar.listening.tapToSend
  voiceTalkNow: 'Talk now', // bar.listening.empty
  voiceFinishing: 'Catching your last words…', // bar.heard.finishing
  voiceSending: 'Sending…', // bar.heard.sending
  voiceStopped: 'Stopped listening', // bar.heard.stopped
  voiceChange: 'Tap to change', // bar.heard.change
  voiceReviewA11y: 'What you said. Tap to change it.', // bar.heard.a11y
  voiceAskingMic: 'Allow the microphone, then talk', // bar.mic.asking
  voiceMicBusy: 'The microphone is busy in another app.', // bar.mic.busy
  voiceUnavailable: "Talking isn't set up on this phone. Tap to type.", // bar.voice.unavailable
  voiceLanguage: "Hatch can't hear your language on this phone yet.", // bar.voice.language
  voiceTrouble: "Couldn't hear you just now. Try again?", // bar.voice.trouble
  pointHint: 'Talk, or drag up onto something', // bar.listening.pointHint
  // Voice in a text field (COPY.md "Voice in a field"): the mic in the bar's typing field and the sheet's reply box
  voiceFieldMic: 'Talk. Hold to talk and send.', // field.mic.a11y
  voiceFieldStop: 'Stop listening', // field.mic.stop
  voiceFieldListening: 'Talk now', // field.listening (placeholder while listening)
  voiceMicField: 'Allow the microphone in Settings to talk.', // field.micNeeded
  voiceUnavailableField: "Talking isn't set up on this phone.", // field.unavailable
  placeholderPointAt: 'What should change here?', // bar.placeholder.pointAt
  safeHint: 'Keep holding for home options', // bar.safe.hint
  stoppedKept: 'Stopped. Your app is as it was.', // bar.stopped.kept
  limitTitle: 'Claude needs a break', // bar.needs.limit.title
  limitDetail: (time: string) => `You've used your Claude allowance for now. It refills at ${time}. All your apps still work.`, // bar.needs.limit.detail
  limitRemind: "Tell me when it's back", // bar.needs.limit.remind
  signingIn: 'Opening Claude sign-in…', // bar.status.signingIn
  pointThis: {
    button: 'this button',
    text: 'this text',
    number: 'this number',
    circle: 'this circle',
    row: 'this row',
    list: 'this list',
    card: 'this card',
    picture: 'this picture',
    switch: 'this switch',
    field: 'this box',
    icon: 'this icon',
    part: 'this part',
  } as Record<string, string>, // point.this.*
  done: 'Done', // bar.done
  doneChanged: (name: string) => `${name} is changed`, // bar.done.changed
  doneNewApp: (name: string) => `${name} is ready`, // bar.done.newApp
  undo: 'Undo', // bar.undo
  folderRename: (name: string) => `${name}, change the name`, // home.folder.rename.a11y
  namePlaceholder: 'A new name', // home.name.placeholder
  nameDo: 'Save', // home.name.do
  stop: 'Stop', // sheet.stop
  stopChange: 'Stop the change', // bar.choosing.stop: ends all of it, where No only leaves out the extra part
  needsSignIn: 'Sign in to Claude', // bar.needs.signin
  needsLimit: (time: string) => `Claude needs a break. Back at ${time}.`, // bar.needs.limit
  needsLimitNoTime: 'Claude needs a break. Try again soon.', // bar.needs.limitNoTime
  needsNoEngine: 'Finish setting up to make changes', // bar.needs.noEngine
  needsEngineDown: "Can't make changes now. Tap to fix it.", // bar.needs.engineDown
  errorShort: "That didn't work.", // bar.error.short
  barTryAgain: 'Try again', // bar.error.tryAgain
  barSetUp: 'Set up', // bar.needs.setUp
  barRemind: 'Tell me', // bar.needs.limit.tellMe
  barAnswer: 'Answer', // bar.choosing.answer
  barType: 'Type', // bar.voice.type

  // Working away: an app being changed, ready, or needing you, shown above the pill (COPY.md "Working away")
  awayMaking: (name: string) => `Making ${name}…`, // bar.status.newApp
  awayChanging: (name: string) => `Changing ${name}…`, // bar.away.changing
  awayMany: (n: number) => `${n} changes working…`, // bar.away.many
  awayReady: (name: string) => `${name} is ready`, // bar.away.ready
  awayReadyTwo: (a: string, b: string) => `${a} and ${b} are ready`, // bar.away.readyTwo
  awayReadyMany: (name: string, n: number) => `${name} and ${n} more are ready`, // bar.away.readyMany
  awayNeedsMany: (name: string, n: number) => `${name} and ${n} more need you`, // bar.away.needsMany
  awayFailed: (name: string) => `${name}: that change didn't work`, // bar.away.failed
  awayRemoved: (name: string) => `${name} didn't work out`, // bar.away.removed
  awayInterrupted: (name: string) => `${name} stopped halfway`, // bar.away.interrupted
  awaySignIn: (name: string) => `Sign in to finish ${name}`, // bar.away.signin
  awayLimit: (name: string) => `${name} is waiting for Claude`, // bar.away.limit
  awayQuestion: (name: string) => `${name} has a question`, // bar.away.question
  awayOpen: 'Open', // bar.away.open
  awayTryAgain: 'Try again', // bar.away.tryAgain
  awayA11yOpen: (line: string) => `${line}. Open it`, // bar.away.a11yOpen
  held: 'Your change is ready', // bar.held.ready
  heldShow: 'Show', // bar.held.show
  heldA11yShow: 'Your change is ready. Show it now', // bar.held.a11yShow
  awayDismiss: 'Dismiss', // bar.away.dismiss (accessibility action; a swipe does the same)

  // Engine setup and sign-in (COPY.md section 1, screens 2 to 4)
  engineTitle: 'First, one helper app', // onboarding.engine.title
  engineBody: "It's called Termux, and it does the work when Hatch makes an app. It's free and takes about a minute.", // onboarding.engine.body
  engineButton: 'Get it', // onboarding.engine.button
  engineInstall: 'Tap Install, then come straight back.', // onboarding.engine.install
  swapTitle: "Let's swap one thing", // onboarding.engine.swap.title
  swapBody: 'This phone has an older Termux from the Play Store. Hatch needs the newer one.', // onboarding.engine.swap.body
  swapStep1: 'Tap Uninstall on the next screen.', // onboarding.engine.swap.step1
  swapStep2: 'Then come back and tap Get it.', // onboarding.engine.swap.step2
  swapButton: 'Uninstall the old one', // onboarding.engine.swap.button
  setupTitle: 'Getting Hatch ready', // onboarding.setup.title
  setupBody: 'This takes a minute or two. Stay on Wi-Fi if you can.', // onboarding.setup.body
  setupStatus: ['Unpacking…', 'Getting the tools…', 'Teaching it to make apps…', 'Almost there…'], // onboarding.setup.status.1-4
  pasteTitle: 'One quick step', // onboarding.setup.paste.title
  pasteBody: 'Hatch copied a line for you. In Termux, tap and hold, choose Paste, then come back here.', // onboarding.setup.paste.body
  pasteButton: 'Open Termux', // onboarding.setup.paste.button
  pasteComeBack: 'Done pasting? Come back to Hatch.', // onboarding.setup.paste.comeBack
  setupDone: 'Ready ✓', // onboarding.setup.done
  setupStuck: 'Setup stopped', // onboarding.setup.stuck
  setupStuckBody: "Check you're online, then try again.", // onboarding.setup.stuck.body
  permsTitle: 'One permission', // onboarding.perms.one
  permsButton: 'Allow', // onboarding.perms.one.button
  notNow: 'Not now', // onboarding.perms.skip
  permsEngine: 'Let Hatch use Termux, so it can make your apps.', // onboarding.perms.termux (RUN_COMMAND)
  setupRetry: 'Try again', // start.retry

  // Safe mode (COPY.md "Safe mode (home screen)")
  safeTitle: 'Your home screen hit a snag', // safe.title
  safeBody: "Here's a simple one for now. All your apps are safe.", // safe.body
  safeUndo: 'Undo last change', // safe.undo
  safeFix: 'Fix it', // safe.fix
  safeReset: 'Reset home', // safe.reset
  safeMenuTitle: 'Home screen options', // safe.menu.title
  safeMenuClose: 'Close', // safe.menu.close
  safeResetTitle: 'Reset your home screen?', // safe.reset.confirm.title
  safeResetBody: 'It goes back to how Hatch first looked. Your apps stay.', // safe.reset.confirm.body
  safeResetYes: 'Reset', // safe.reset.confirm.yes
  safeResetNo: 'Cancel', // safe.reset.confirm.no
  safeRescue: 'Rescue', // safe.rescue

  // The rescue (COPY.md "Rescue"): compiled in, always looks the same (SPEC 3.3).
  rescueTitle: 'Hatch rescue', // rescue.title
  rescueBody: 'Get back to a home screen that works. Your apps and their data always stay.', // rescue.body
  rescueUndo: 'Undo the last home change', // rescue.undo
  rescueUndoKeeps: (change: string) => `Takes back: ${change}`, // rescue.undo.keeps
  rescueUndoNone: 'No home changes to undo.', // rescue.undo.none
  rescueUndoLooking: 'Looking for your last change…', // rescue.undo.looking
  rescueUndoUnknown: "Hatch can't read your changes right now.", // rescue.undo.unknown
  rescueResetHome: 'Reset home screen', // rescue.resetHome
  rescueResetHomeKeeps: 'Back to how it first looked. Your apps and their data stay. Undo brings yours back.', // rescue.resetHome.keeps
  rescueResetHomeNoUndo: "Back to how it first looked. Your apps and their data stay. Right now this can't be undone.", // rescue.resetHome.noUndo
  rescueResetLook: 'Reset the look', // rescue.resetLook
  rescueResetLookKeeps: 'Colours, corners and text size back to normal. Your apps stay as they are.', // rescue.resetLook.keeps
  rescueResetLookNoUndo: "Colours, corners and text size back to normal. Right now this can't be undone.", // rescue.resetLook.noUndo
  rescueAndroidHome: "Use Android's home screen for now", // rescue.androidHome
  rescueAndroidHomeKeeps: 'Hatch and your apps stay. Pick Hatch there again when you want it back.', // rescue.androidHome.keeps
  rescueAddTile: 'Put Hatch rescue in quick settings', // rescue.addTile
  rescueAddTileKeeps: 'Opens this screen from the pull-down, even if home goes blank.', // rescue.addTile.keeps
  rescueAddTileHint: 'Pull down twice, tap the pencil, then drag Hatch rescue in.', // rescue.addTile.hint
  rescueClose: 'Close', // rescue.close
  rescueUndoing: 'Undoing your last change…', // rescue.working.undo
  rescueResettingHome: 'Resetting your home screen…', // rescue.working.resetHome
  rescueResettingLook: 'Resetting the look…', // rescue.working.resetLook
  rescueUndone: 'Your home screen is back.', // rescue.done.undo
  rescueHomeReset: 'Home is reset. Undo is at the top if you want yours back.', // rescue.done.resetHome
  rescueHomeResetOffline: "Home is reset. Hatch couldn't save the old one first, so this can't be undone.", // rescue.done.resetHomeOffline
  rescueLookReset: 'The look is back to normal.', // rescue.done.resetLook
  rescueLookResetOffline: "The look is back to normal. Hatch couldn't save the old one first, so this can't be undone.", // rescue.done.resetLookOffline
  rescueUndoLook: 'Undo', // rescue.undoLook
  rescueFailed: "That didn't work. Try again, or use Android's home screen for now.", // rescue.failed
  // Hatch's own version and self-update (COPY.md "Rescue", SPEC 10).
  rescueVersion: (n: number) => `Hatch version ${n}`, // rescue.version
  rescueVersionUpToDate: 'Up to date.', // rescue.version.upToDate
  rescueVersionCheck: 'Check for an update', // rescue.version.check
  rescueVersionChecking: 'Checking for an update…', // rescue.version.checking
  rescueVersionCheckFailed: "Couldn't check for an update. Try again later.", // rescue.version.checkFailed
  rescueVersionOut: (n: number) => `Version ${n} is out.`, // rescue.version.out
  rescueVersionUpdate: (n: number) => `Update to ${n}`, // rescue.version.update
  rescueVersionDownloading: (n: number, pct: number) => `Getting version ${n}… ${pct}%`, // rescue.version.downloading
  rescueVersionWaiting: (n: number) => `Version ${n} is ready. It installs when Claude is done and your screen is off.`, // rescue.version.waiting
  rescueVersionTap: (n: number) => `Version ${n} is ready. Tap the notification to install it.`, // rescue.version.tap
  rescueVersionInstalling: (n: number) => `Installing version ${n}…`, // rescue.version.installing
  rescueVersionAllow: 'To update itself, Hatch needs "Install unknown apps".', // rescue.version.allow
  rescueVersionAllowButton: 'Allow', // rescue.version.allowButton
  rescueVersionFailed: "The update didn't work. Try again.", // rescue.version.failed
  // The bar, once after Hatch updated itself.
  barUpdated: 'Hatch updated', // bar.updated
  barAllow: 'Allow', // bar.allow

  // Getting fixed (COPY.md "Getting fixed"): compiled in, fixed look (SPEC 3.3).
  fixingHomeTitle: 'Fixing your home screen', // fixing.home.title
  fixingHomeBody: 'Hatch updated and your home screen needs a small fix. Claude is on it.', // fixing.home.body
  fixingAppTitle: (name: string) => `Fixing ${name}`, // fixing.app.title
  fixingAppBody: (name: string) => `Hatch updated and ${name} needs a small fix. Claude is on it.`, // fixing.app.body
  fixingStatusStart: 'Checking it after the update…', // fixing.status.checking
  fixingHomeStuckTitle: 'Your home screen still needs a fix', // fixing.home.stuck
  fixingAppStuckTitle: (name: string) => `${name} still needs a fix`, // fixing.app.stuck
  fixingFailedBody: "Claude tried, but it still doesn't work. Your changes are safe.", // fixing.failed
  fixingInterruptedBody: 'The fix stopped before it was done. Your changes are safe.', // fixing.interrupted
  fixingSignInBody: 'Sign in to Claude so it can fix this. Your changes are safe.', // fixing.signin
  fixingLimitBody: (time: string | null) => (time ? `Claude has reached its usage limit. Try again after ${time}.` : 'Claude has reached its usage limit. Try again a bit later.'), // fixing.limit
  fixingSignIn: 'Sign in to Claude', // fixing.signinButton
  fixingTryAgain: 'Try again', // fixing.tryAgain
  fixingGoBack: 'Go back to before the update', // fixing.goBack
  fixingGoBackFailed: "That didn't work. Try again, or open Rescue.", // fixing.actionFailed
  fixingShippedHome: 'Use the original home for now', // fixing.shippedHome
  fixingRescue: 'Rescue', // fixing.rescue
  fixingOpenApp: 'Open an app', // fixing.openApp
  fixingClose: 'Close', // fixing.close
  // The Hatch bubble over Android apps (bubble/, native Bubble.kt).
  bubbleWorking: 'Hatch is changing this app', // bubble.a11y.working
  bubbleNeeds: 'Hatch has a question about this change', // bubble.a11y.needs
  bubbleNeedsEngine: "Hatch can't change Android apps on this phone.", // bubble.needsEngine
  bubbleHideHere: (name: string) => `Hide the bubble on ${name}`, // bubble.menu.hideHere
  bubbleTurnOff: 'Turn the bubble off', // bubble.menu.off
  bubbleTurnOffNote: "You can turn it on again in Hatch's settings.", // bubble.menu.offNote
  bubbleCancel: 'Cancel', // common.cancel
  bubbleNotNow: 'Not now', // common.notNow
  bubbleOk: 'OK', // common.ok
  copyFirstTitle: (name: string) => `Changing ${name}`, // copy.first.title
  copyFirstBody: (name: string) =>
    `Hatch makes your own version of ${name} on this phone. It starts fresh, so you'll sign in again. Android asks once to install it. The original stays, and you can go back to it any time.`, // copy.first.body
  copyFirstOk: 'Change it', // copy.first.ok
  copyRefusedTitle: (name: string) => `Hatch can't change ${name}`, // copy.refused.title

  // Invitations and links (COPY.md "Links" and "Groups"; sheet/invite)
  joinTitle: (sender: string | null, group: string | null) => (sender ? `${sender} invited you to ${group ?? 'a group'}` : `You're invited to ${group ?? 'a group'}`), // group.join.title, group.join.title.noSender
  joinBody: (app: string | null, look: boolean) => `${look ? "You can look at what's in it, not change it." : "You can see and change what's in it, together."} You get ${app ?? 'the app'} with it, which asks before it uses anything on your phone.`, // group.join.body, group.join.body.look
  joinName: 'What should your friends see? Type your name below.', // group.join.nameAsk
  joinNameOr: 'What should your friends see? Type another name below if you like.', // group.join.nameAsk.or
  joinNameHint: 'Your name', // group.join.nameHint
  joinYes: 'Join', // group.join.yes
  joinAs: (name: string) => `Join as ${name}`, // group.join.as
  joining: (group: string | null) => `Joining ${group ?? 'the group'}…`, // group.join.joining
  joinConnecting: 'Finding the group…', // group.join.connecting
  joinWaiting: 'Waiting for a phone from the group to answer…', // group.join.waiting
  joinGettingApp: 'Getting the app from the group…', // group.join.gettingApp
  joined: (group: string | null) => `You're in ${group ?? 'the group'}`, // group.join.joined
  joinedOpen: (app: string | null) => `${app ?? 'The app'} is on your home screen.`, // receive.added
  joinNobody: 'Nobody from the group answered yet', // group.join.nobody.title
  joinNobodyBody: "Hatch keeps asking. It works as soon as someone in the group has Hatch open.", // group.join.nobody.body
  joinFailed: "That didn't work", // group.join.failed.title
  joinFailedBody: 'Nothing changed on your phone. Try again in a moment.', // group.join.failed.body
  joinRetry: 'Try again', // group.join.retry
  joinLater: 'Later', // group.join.later
  joinTellIn: "Tell you when you're in?", // group.join.tell.title
  joinTellInBody: "Hatch keeps asking the group. It can send a notification the moment you're in.", // group.join.tell.body
  joinTellChanges: 'Tell you when friends change it?', // group.join.tellChanges.title
  joinTellChangesBody: (app: string | null) => `Hatch can send a notification when someone changes how ${app ?? 'the app'} works.`, // group.join.tellChanges.body
  joinTellYes: 'Tell me', // group.join.tell.yes
  linkTitle: (sender: string | null, name: string | null) => `${sender ?? 'Someone'} shared ${name ?? 'an app'}`, // link.title, link.title.unknown
  linkBody: "Try it first, then keep it if you like it. It's your own copy: nothing of theirs is in it, and it asks before it uses anything on your phone.", // link.body
  linkSays: (sender: string) => `The link says it's from ${sender}. Hatch can't check that.`, // link.says
  linkTry: 'Try it', // link.try
  linkNo: 'Not now', // link.no
  linkGetting: (name: string | null) => `Getting ${name ?? 'the app'}…`, // link.getting
  linkConnecting: (sender: string | null) => (sender ? `Reaching ${sender}'s phone…` : 'Reaching their phone…'), // link.connecting
  linkProgress: (percent: number, size: string) => `${percent}% of ${size}`, // link.progress
  linkAway: (sender: string | null) => (sender ? `${sender}'s phone isn't reachable right now` : "Their phone isn't reachable right now"), // link.away.title
  linkAwayBody: 'Ask them to open Hatch, or to send the app as a file.', // link.away.body
  linkOpen: 'Open', // link.open
};
