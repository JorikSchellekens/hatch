# Every string in Hatch

The word "engine" is ours: people never see it (they see Hatch, or Termux where they have to install it).

Engineering uses these keys and strings as written. Placeholders are in braces:
`{name}` is an app's name, `{sender}` a person, `{phone}` a phone's name,
`{time}` a clock time in the phone's format, `{count}` a number, `{query}` what
the person typed or said. "…" is the single ellipsis character.

Rules for anything not listed here: follow `VOICE.md`, and add the string to
this file.

---

## 1. The first minute

One question, then only what the answer needs (SPEC 5). Every screen: one headline,
at most two lines of body, one main button. No dots, no steps to count. Numbers
are the real ones or not there.

### Say it, keep it, sign in

| Key | String |
|---|---|
| `start.wish.title` | What do you want on your phone? |
| `start.wish.body` | Say it, and Hatch makes it. You can change it by asking, too. |
| `start.look` | Look around first |
| `start.restore` | Restore |
| `start.yours` | You asked for |
| `start.yours.change` | Change |
| `start.sent` | Opens next |
| `start.folder.title` | Keep it on this phone |
| `start.folder.body` | Your apps and what you put in them stay in a folder here. On the next screen, turn on Hatch. |
| `start.folder.button` | Allow the folder |
| `start.folder.refused` | Hatch can't keep or open anything without its folder. Find Hatch on the next screen and turn it on. |
| `start.folder.next` | Next: sign in with Claude. You need a Claude Pro or Max plan. |
| `start.signin.title` | Sign in with Claude |
| `start.signin.body` | Claude makes it, on the Claude Pro or Max plan you have. There's nothing else to pay for. |
| `start.signin.button` | Sign in |
| `start.signin.waiting` | Sign-in opens as soon as Hatch is ready. |
| `start.signin.open` | Finish in your browser. Hatch goes on by itself. |
| `start.signin.pasteCode` | If it shows a code, paste it here |
| `start.signin.send` | Use |
| `start.signin.again` | Open sign-in again |
| `start.signin.failed` | Claude didn't sign you in. Check you're online, then try again. |
| `start.signin.look` | No Claude plan? Look around first. Your apps, the search and apps from friends work without it. |
| `start.signin.keep` | Not now. What you asked for stays on your home screen. |
| `start.ready` | Getting Hatch ready… |
| `start.ready.mb` | Getting Hatch ready: {got} of {all} MB |
| `start.failed.offline` | You're offline. Hatch goes on when you're back. |
| `start.failed.download` | The download stopped. Hatch keeps trying. |
| `start.failed.storage` | This phone is short on space. Free some up and try again. |
| `start.failed.space` | Hatch needs {need} MB free. This phone has {have} MB. |
| `start.failed.other` | Setup stopped. Check you're online, then try again. |
| `start.failed.freeUp` | Free up space |
| `start.retry` | Try again |
| `common.notNow` | Not now |
| `start.field` | Anything you like |
| `start.field.verb` | Make |
| `bar.a11y.send` | Send |

The ideas are in `app/src/onboarding/ideas.ts`: word for word what gets sent.

### On home, once each, when it matters

| Key | String |
|---|---|
| `home.wish.signIn` | Sign in below, and Claude starts on it. |
| `home.wish.forget` | Forget it |
| `home.ask.notifications.title` | Hear when it’s ready? |
| `home.ask.notifications.body` | It takes a few minutes. You can put your phone away. |
| `home.ask.notifications.yes` | Tell me |
| `home.ask.home.title` | Keep Hatch as your home screen? |
| `home.ask.home.body` | What you make is then one press of Home away. |
| `home.ask.home.yes` | Set as home |
| `home.ask.rescue.title` | Add a rescue button? |
| `home.ask.rescue.body` | If home ever breaks, it brings it back. It sits with Wi-Fi in Quick Settings. |
| `home.ask.rescue.yes` | Add it |
| `home.ask.battery.title` | Keep automations running? |
| `home.ask.battery.body` | Android may pause Hatch when the screen is off. |
| `home.ask.battery.yes` | Keep running |
| `home.ask.updates.title` | Let Hatch update itself? |
| `home.ask.updates.body` | An update is waiting for you to allow it. |
| `home.ask.updates.yes` | Allow |

### What Hatch may do (Settings, and the rescue)

| Key | String |
|---|---|
| `setup.title` | What Hatch may do |
| `setup.line` | Notifications, updates, the rescue button and more |
| `setup.intro` | Tap one to turn it on. To turn one off, use Android’s settings. |
| `setup.on` | On |
| `setup.off` | Off |
| `setup.close` | Close |
| `setup.claude` | Claude |
| `setup.claude.off` | Signed out. Tap to sign in. |
| `setup.claude.on` | Signed in |
| `setup.backup` | Google's backup |
| `setup.backup.why` | Saves Hatch's settings, if this phone has a screen lock. Your apps are saved by Backup, in settings. |
| `setup.home.name` | Home screen |
| `setup.home.why` | Home always comes back to Hatch |
| `setup.notifications.name` | Notifications |
| `setup.notifications.why` | Tells you when something is ready |
| `setup.battery.name` | Run with the screen off |
| `setup.battery.why` | So Android does not pause your automations |
| `setup.updates.name` | Update itself |
| `setup.updates.why` | New versions of Hatch install by themselves |
| `setup.rescue.name` | Rescue button |
| `setup.rescue.why` | In Quick Settings, gets your home screen back |
| `setup.dots.name` | Notification access |
| `setup.dots.why` | Dots on icons, and automations about other apps' notifications |
| `setup.mic.name` | Microphone |
| `setup.mic.why` | So you can talk to Hatch |
| `setup.nearby.name` | Nearby devices |
| `setup.nearby.why` | For apps that connect to the phone next to you |
| `setup.restricted` | On the next screen, tap the three dots at the top, then Allow restricted settings. Then come back. |
| `setup.battery.guide` | Tap Never sleeping apps, then add Hatch, and Termux if it is in the list. |

### Only when Hatch falls back to Termux: get it

| Key | String |
|---|---|
| `onboarding.engine.title` | First, one helper app |
| `onboarding.engine.body` | It's called Termux, and it does the work when Hatch makes an app. It's free and takes about a minute. |
| `onboarding.engine.button` | Get it |
| `onboarding.engine.downloading` | Downloading… |
| `onboarding.engine.install` | Tap Install, then come straight back. |
| `onboarding.engine.installedOk` | Got it |
| `onboarding.engine.failed` | The download stopped. Check your internet and try again. |
| `onboarding.engine.retry` | Try again |
| `onboarding.engine.swap.title` | Let's swap one thing |
| `onboarding.engine.swap.body` | This phone has an older Termux from the Play Store. Hatch needs the newer one. |
| `onboarding.engine.swap.step1` | Tap Uninstall on the next screen. |
| `onboarding.engine.swap.step2` | Then come back and tap Get it. |
| `onboarding.engine.swap.note` | Android may show it under another name. That's fine. |
| `onboarding.engine.swap.button` | Uninstall the old one |

### Only when Hatch falls back to Termux: set it up

| Key | String |
|---|---|
| `onboarding.setup.title` | Getting Hatch ready |
| `onboarding.setup.body` | This takes a minute or two. Stay on Wi-Fi if you can. |
| `onboarding.setup.status.1` | Unpacking… |
| `onboarding.setup.status.2` | Getting the tools… |
| `onboarding.setup.status.3` | Teaching it to make apps… |
| `onboarding.setup.status.4` | Almost there… |
| `onboarding.setup.paste.title` | One quick step |
| `onboarding.setup.paste.body` | Hatch copied a line for you. In Termux, tap and hold, choose Paste, then come back here. |
| `onboarding.setup.paste.button` | Open Termux |
| `onboarding.setup.paste.comeBack` | Done pasting? Come back to Hatch. |
| `onboarding.setup.done` | Ready |
| `onboarding.setup.stuck` | Setup stopped |
| `onboarding.setup.stuck.body` | Check you're online, then try again. |
| `onboarding.setup.retry` | Try again |

### One permission (the safe screen)

| Key | String |
|---|---|
| `safe.files.title` | Hatch needs your files |
| `safe.files.body` | So it can keep your apps on this phone. |
| `onboarding.perms.one` | One permission |
| `onboarding.perms.one.button` | Allow |
| `onboarding.perms.termux` | Let Hatch use Termux, so it can make your apps. |

### Welcome back (restored from Google)

| Key | String |
|---|---|
| `restore.title` | Welcome back |
| `restore.body` | Your {count} apps are here. |
| `restore.working` | Getting them ready… |
| `restore.button` | Restore from Google |

---

## 2. The Hatch bar

### Idle and typing

| Key | String |
|---|---|
| `bar.idle.home` | Find or make anything (the default: the owner can change it, home/ui.json `bar.idleLabel`, SPEC 3.4) |
| `bar.placeholder.home` | Find or make anything |
| `bar.placeholder.home.short` | Find or make (large text, where the whole does not fit) |
| `field.open` | Open |
| `field.make` | Make |
| `field.inside` | In {app} |
| `field.ask` | Ask |
| `field.change` | Change (in an app: what Enter does) |
| `field.signin` | Sign in (on the button, signed out, for a wish) |
| `field.signin.opening` | Opening… |
| `field.make.title` | Make this app |
| `field.make.detail` | It gets a place on your home screen |
| `field.ask.title` | Ask Hatch |
| `field.ask.detail` | You get an answer, not an app |
| `field.talk.a11y` | What you asked Hatch |
| `field.picture.a11y` | Add a picture |
| `field.picture.remove.a11y` | Take the picture away |
| `field.picture.failed` | Couldn't read that picture. |
| `apps.yours` | Yours |
| `apps.yours.a11y` | Only apps you made |
| `apps.a11y` | All apps |
| `apps.close.a11y` | Close apps |
| `bar.placeholder.app` | What should change? |
| `bar.placeholder.pointAt` | What should change here? |
| `bar.a11y.mic` | Talk |
| `bar.a11y.send` | Send |
| `bar.a11y.bar` | Hatch bar. Tap to type, hold to talk. |

### Listening

| Key | String |
|---|---|
| `bar.cancel` | Let go to cancel |
| `bar.didntCatch` | Didn't catch that. Try again? |
| `bar.micNeeded` | Hatch needs the microphone to hear you. |
| `bar.micNeeded.button` | Allow |
| `bar.listening.title` | Listening |
| `bar.listening.letGo` | Let go to send |
| `bar.listening.tapToSend` | Tap to send |
| `bar.listening.empty` | Talk now |
| `bar.heard.finishing` | Catching your last words… |
| `bar.heard.sending` | Sending… |
| `bar.heard.stopped` | Stopped listening |
| `bar.heard.change` | Tap to change |
| `bar.heard.a11y` | What you said. Tap to change it. |
| `bar.mic.asking` | Allow the microphone, then talk |
| `bar.mic.busy` | The microphone is busy in another app. |
| `bar.voice.unavailable` | Talking isn't set up on this phone. Tap to type. |
| `bar.voice.language` | Hatch can't hear your language on this phone yet. |
| `bar.voice.trouble` | Couldn't hear you just now. Try again? |
| `bar.voice.type` | Type (on the button, when talking does not work) |

App code takes these through app/src/bar/voiceLook.ts (one place for every voice
state decision, to move into editable code later).

### Voice in a field (the bar's typing field and the sheet's reply box)

A mic sits in every text field Hatch owns. Tap it: the words go into the field as you talk; the next tap stops. Hold it: talk, let go, and it sends after the bar's short countdown.

| Key | String |
|---|---|
| `field.mic.a11y` | Talk. Hold to talk and send. |
| `field.mic.stop` | Stop listening |
| `field.listening` | Talk now (the field's placeholder while listening) |
| `field.micNeeded` | Allow the microphone in Settings to talk. |
| `field.unavailable` | Talking isn't set up on this phone. |

### Choosing (a change reaches an app the person did not name)

| Key | String |
|---|---|
| `bar.choose.change` | Also change {name}? |
| `bar.choose.remove` | Also remove {name}? |
| `bar.choose.yes` | Yes |
| `bar.choose.no` | No |
| `bar.choosing.answer` | Answer (on the button, when the question was put away) |
| `bar.choosing.stop` | Stop the change (ends all of it, where No only leaves out the extra part) |

### Working: status lines

The main status line is a short paraphrase of the request, written by Hatch
from what the person said: verb ending in "-ing", then "your" or "the", then
the thing, then "…". At most 40 characters.

| Request | Status line |
|---|---|
| "make the buttons bigger" | Making your buttons bigger… |
| "make me a tip splitter" | Making Tip Splitter… |
| "put the weather at the top" | Moving the weather to the top… |
| "make my dock smaller" | Shrinking your dock… |
| "make everything rounder" | Rounding off everything… |
| "what did we change yesterday?" | Looking back… |

Fallback lines, used when there is no paraphrase or for each step:

| Key | String |
|---|---|
| `bar.status.start` | Getting started… |
| `bar.status.looking` | Looking at your app… |
| `bar.status.changing` | Making changes… |
| `bar.status.changingPart` | Changing {part}… |
| `bar.status.newApp` | Making {name}… |
| `bar.status.icon` | Drawing the icon… |
| `bar.status.tryingIt` | Trying it out… |
| `bar.status.fixing` | Fixing a small problem… |
| `bar.status.slow` | This one is taking a bit longer… |
| `bar.status.queued` | Next in line… |
| `bar.status.queuedBusy` | Two apps are being made. Yours is next. |
| `bar.status.checking` | Checking it over… |
| `bar.status.tryingOut` | Trying your app out… |
| `bar.status.polishing` | Polishing the details… |
| `bar.status.thinking` | Thinking… (every request, until the agent answers or starts changing something) |

`{part}` is a plain name: "the main screen", "the buttons", "the colours",
"the list", "the settings screen". Never a file name.

### Done and Undo

| Key | String |
|---|---|
| `bar.done` | Done |
| `bar.done.changed` | {name} is changed |
| `bar.done.knob` | {label}: {value} (a knob turned without Claude: "Tile size: bigger", "Names under icons: off") |
| `changes.keptFirst` | Keep {name} as it was arranged (in Changes: what the person had moved by hand, kept on its own before a knob changes the same file) |
| `bar.done.newApp` | {name} is ready |
| `bar.done.answer` | (Claude's one-line answer, for questions that change nothing) |
| `bar.done.remembered` | Saved for all your apps: {preference} |
| `bar.done.untested` | Done, but Hatch could not test this change first. (the smoke check could not run; Undo as usual) |
| `bar.done.untestedToo` | {line}. Hatch could not test this change first. (the same, when Done already has its own line) |
| `bar.done.removed` | Removed {name} (Claude removed an app when asked; several: "Removed Gym and Notes"; Undo brings it back) |
| `bar.done.couldntRemove` | Couldn't remove {name} (home, an app from someone else, or an app another change is working on) |
| `bar.done.broughtBack` | {name} is back (after "Bring back {name}") |
| `bar.allow` | Allow (on the Done card when a rule this turn wrote needs something the phone has not allowed; opens the Android switch or Hatch's own ask) |
| `bar.allow.notifications` | It can tell you once you allow notifications |
| `bar.allow.notificationAccess` | Works once Hatch can read notifications |
| `bar.allow.usageAccess` | Works from anywhere once you allow usage access |
| `bar.allow.backgroundLocation` | Works once location is allowed all the time |
| `bar.allow.location` | Works once you allow location |
| `bar.allow.exactAlarm` | Runs on the minute once you allow alarms |
| `bar.allow.dndAccess` | Works once you allow Do Not Disturb access |
| `bar.allow.calendar` | Works once you allow the calendar |
| `bar.allow.bluetooth` | Works once you allow nearby devices |
| `bar.allow.photos` | Works once you allow photos |
| `bar.allow.grant` | Starts once you allow it |
| `bar.allow.apps` | Starts once you allow it to see which apps you open |
| `bar.allow.place` | Starts once you allow it to use your places |
| `bar.allow.media` | Starts once you allow it to see new screenshots and photos |
| `bar.allow.nearby` | Starts once you allow it to look up places near you |
| `bar.allow.notificationLog` | Starts once you allow it to read your notifications |
| `bar.allow.notificationsFrom` | Starts once you allow it to read {app} notifications |
| `bar.undo` | Undo |
| `bar.undone` | Undone. {name} is back how it was. |
| `bar.stopped` | Stopped. |

### Working away (an app changed while you are somewhere else)

One line inside the idle pill, on home and in other apps (DESIGN 7, "Working
away"; design/READY_PILL_AUDIT.md). It talks about the most pressing group:
needs you, then ready, then working, and names the newest app in it. Several in
the group collapse into one line. Work nobody asked for (the after-update fix)
never shows here. "Open" opens the app named first. `{name}` is the app's name
as the person named it.

| Key | String |
|---|---|
| `bar.status.newApp` | Making {name}… (a new app, reused) |
| `bar.away.changing` | Changing {name}… |
| `bar.away.many` | {count} changes working… |
| `bar.away.ready` | {name} is ready |
| `bar.away.readyTwo` | {name} and {name2} are ready |
| `bar.away.readyMany` | {name} and {count} more are ready |
| `bar.away.needsMany` | {name} and {count} more need you |
| `bar.away.failed` | {name}: that change didn't work |
| `bar.away.removed` | {name} didn't work out (a new app that never worked, so it has no icon) |
| `bar.away.interrupted` | {name} stopped halfway |
| `bar.away.signin` | Sign in to finish {name} |
| `bar.away.limit` | {name} is waiting for Claude |
| `bar.held.ready` | Your change is ready (it waits while the person is scrolling, typing or in a dialog) |
| `bar.held.show` | Show |
| `bar.held.a11yShow` | Your change is ready. Show it now |
| `bar.away.question` | {name} has a question |
| `bar.away.open` | Open |
| `bar.away.tryAgain` | Try again (a new app: puts the words back in the bar; an Android app whose first copy failed: runs the change again) |
| `bar.away.a11yOpen` | {line}. Open it |
| `bar.away.dismiss` | Dismiss (accessibility action; a sideways or downward swipe on the pill does the same) |

### Actions (an app's action run from the bar, SPEC 6.8)

| Key | String |
|---|---|
| `bar.action.working` | The action's title as "-ing" ("Add a glass" becomes "Adding a glass…"); the title plus "…" when the verb is not known |
| `bar.action.done` | (the action's own result line, for example "6 glasses today"; "Done" when it gives none) |
| `bar.action.undone` | Undone |
| `bar.action.failed` | {name} couldn't do that. |
| `bar.action.timeout` | {name} took too long. |
| `bar.action.missing` | {name} can't do that any more. |

### Automations (SPEC 6.9: made, changed and listed by asking)

| Key | String |
|---|---|
| `bar.status.automation` | Setting that up… |
| `bar.status.automationCheck` | Checking… (a question: "what automations do I have?") |
| `bar.auto.created` | {name}: {when} |
| `bar.auto.changed` | {name}: now {when} |
| `bar.auto.paused` | {name} is off |
| `bar.auto.resumed` | {name} is on again |
| `bar.auto.deleted` | Removed {name} |
| `bar.auto.list` | Each name and schedule ("Water count, every day at 05:17; Water nudge (off), every day at 21:00"), up to two lines; held 80 ms a character, up to 7 s |
| `bar.auto.listNames` | {count} automations: {names} (when names and schedules do not fit in two lines) |
| `bar.auto.listMany` | {count} automations, see Automations |
| `bar.auto.listNone` | No automations yet |
| `bar.auto.cant` | Hatch can't do that on its own yet |
| `bar.auto.which` | Which automation? Say its name. |
| `bar.auto.needsPlace` | Save {place} as a place first, in Automations |
| `bar.auto.inApp` | Change that one in {app} (a rule the app set from its own code) |
| `auto.when.time` | {days} at {time} ({days}: every day, weekdays, weekends, or "Mon, Wed") |
| `auto.when.today` | today at {time} |
| `auto.when.once` | {date} at {time} |
| `auto.when.interval` | every {count} minutes / every hour / every {count} hours |
| `auto.when.charging` | when charging starts |
| `auto.when.unplug` | when you unplug |
| `auto.when.battery` | when battery is under {count}% |
| `auto.when.wifi` | when you join {network} |
| `auto.when.notification` | when {app} notifies you |
| `auto.when.data` | when you add to {collection} |
| `auto.when.sun` | at sunrise / 20 min before sunset (with days: "weekdays, at sunset") |
| `auto.when.place` | when you get to {place} / when you leave {place} |
| `auto.when.wifiLeave` | when you leave {network} |
| `auto.when.bluetooth` | when {device} connects / disconnects |
| `auto.when.screen` | when you unlock / when the screen comes on / goes off |
| `auto.when.headphones` | when headphones go in / come out |
| `auto.when.appOpened` | when you open {app} |
| `auto.when.notificationSays` | when {app} says "{words}" / when {app} says <= {number} |
| `auto.when.calendar` | when events start / when events end / {count} min before events |
| `auto.when.media` | when you take a screenshot / when you take a photo |
| `auto.when.placeKind` | when you're near a pharmacy / when you leave a pharmacy (atm: a cash machine, post: a post office) |
| `auto.when.event` | on {app} {event} |
| `auto.when.manual` | when you run it |

### Needs you (amber)

| Key | String | Tap does |
|---|---|---|
| `bar.needs.signin` | Sign in to Claude | Opens sign-in |
| `bar.needs.limit` | Claude needs a break. Back at {time}. | Opens the detail below |
| `bar.needs.limitNoTime` | Claude needs a break. Try again soon. | Opens the detail below |
| `bar.needs.limit.detail` | You've used your Claude allowance for now. It refills at {time}. All your apps still work. | |
| `bar.needs.noEngine` | Finish setting up to make changes | Opens engine setup |
| `bar.needs.engineDown` | Can't make changes now. Tap to fix it. | Restarts it |
| `bar.needs.offline` | You're offline. Your apps still work, but changes need the internet. | |
| `bar.needs.noPlan` | Hatch needs a Claude Pro or Max plan. | Opens sign-in |
| `bar.needs.setUp` | Set up (on the button in the field) | |

### Error (red, 2 s)

| Key | String |
|---|---|
| `bar.error.short` | That didn't work. |
| `bar.error.fixing` | Fixing it… |
| `bar.error.gaveUp` | That change didn't work, so your app is as it was. Try saying it another way. |
| `bar.error.tryAgain` | Try again (a chip on a failed request: sends the same words; after "gaveUp" it puts them back in the field to say it another way) |
| `bar.error.a11yEdit` | Puts your words back to change them (hint on the failed line: a tap opens typing with the words) |

Never lose what was said: the words of a request that failed, hit the usage limit or needed sign-in come back, selected, the next time the bar is tapped (for 30 minutes, or 30 minutes after the limit lifts). A request that needed sign-in goes by itself once sign-in finishes.


### Builder interaction (design/interaction/INTERACTION.md section 7)

| Key | String |
|---|---|
| `bar.status.firstLook` | First look. Still making it… |
| `bar.status.undoing` | Undoing… |
| `bar.status.goingBack` | Going back… |
| `bar.status.signingIn` | Opening Claude sign-in… |
| `bar.listening.pointHint` | Talk, or drag up onto something |
| `bar.safe.hint` | Keep holding for home options |
| `bar.stopped.kept` | Stopped. Your app is as it was. |
| `bar.done.fixed` | Fixed |
| `bar.needs.limit.title` | Claude needs a break |
| `bar.needs.limit.remind` | Tell me when it's back |
| `bar.needs.limit.tellMe` | Tell me (the same, on the button in the field) |
| `point.this.button` | this button |
| `point.this.text` | this text |
| `point.this.number` | this number |
| `point.this.circle` | this circle |
| `point.this.row` | this row |
| `point.this.list` | this list |
| `point.this.card` | this card |
| `point.this.picture` | this picture |
| `point.this.switch` | this switch |
| `point.this.field` | this box |
| `point.this.icon` | this icon |
| `point.this.part` | this part |
| `safe.undone` | Your home screen is back |
| `safe.wasReset` | Home is reset |
| `home.a11y.making` | {name}, being made |
| `home.a11y.changing` | {name}, being changed |
| `home.a11y.ready` | {name}, ready |
| `home.a11y.needs` | {name}, needs you |

---

## 3. Conversation sheet and history

| Key | String |
|---|---|
| `sheet.newConversation` | New conversation |
| `conversations.home` | Home (the name on home's conversations) |
| `conversations.untitled` | Conversation (one with no request in it yet) |
| `sheet.earlier` | Conversations (the label of the button that lists this app's conversations; pick one to carry on in it) |
| `sheet.earlier.empty` | No conversations yet. |
| `sheet.forget.row` | Forget everything about {name} (a text button, last in an app's Conversations) |
| `sheet.forget.confirm.no` | Cancel |
| `sheet.forget.confirm.title` | Forget everything about {name}? |
| `sheet.forget.confirm.body` | Claude forgets every conversation in this app, its notes about it, and any preferences it picked up here. The app and what you saved in it stay. |
| `sheet.forget.confirm.yes` | Forget |
| `sheet.forget.busy` | Wait until the change finishes, then try again. |
| `sheet.forget.failed` | Couldn't forget this time. Nothing was changed. |
| `sheet.forget.done` | Claude forgot what it learned in {name} (the history card) |
| `sheet.empty` | Ask for a change. It happens while you watch. |
| `talk.list.title` | What you asked |
| `talk.more` | Ask something else (in the field, under an answer) |
| `talk.looking` | Looking (in the field, until the answer comes) |
| `talk.changed` | Changed (a change's line; a tap shows its steps, Go back to here and See this change) |
| `talk.picture.a11y` | The picture you sent |
| `sheet.goBack` | Go back to here |
| `sheet.seeChange` | See this change (a11y label of a turn's picture: opens that change in Changes, never a Go back) |
| `sheet.wentBack` | Back to how it was at {time}. |
| `sheet.stop` | Stop |
| `bar.choosing.stop` | Stop the change (under the answers, in the bar and the sheet) |
| `sheet.failed.checks` | That change didn't work, so it was put back. Try saying it another way. |
| `sheet.failed.limit` | Claude needed a break, so nothing happened. |
| `sheet.failed.login` | Claude wasn't signed in, so nothing happened. |
| `sheet.failed.reach` | Couldn't reach Claude, so nothing happened. |
| `sheet.stopped.interrupted` | Stopped before it was done. (the engine restarted mid-turn) |
| `sheet.tryAgain` | Try again (on the newest turn when it did not finish: the same words, in the same conversation) |
| `sheet.details` | Details (opens the raw reason a turn failed, for the curious) |
| `sheet.step.looked` | Looked at your app |
| `sheet.step.changed` | Changed {part} |
| `sheet.step.changedCount` | Changed {part} · {count} edits |
| `sheet.step.triedIt` | Tried it out |
| `sheet.step.fixed` | Fixed a small problem |
| `sheet.step.polished` | Polished the details |
| `sheet.synced` | Synced |
| `sheet.syncing` | Syncing… |
| `sheet.home.older` | Older conversations (after home's last-week list: shows every conversation on the phone, newest first, up to 200) |
| `sheet.home.recent` | Recently made |
| `sheet.home.recentEmpty` | Nothing made yet. Ask for something below. |
| `sheet.home.removed` | Recently removed |
| `sheet.home.bringBack` | Bring back {name} (a removed app; tap puts it back with its chat and saved things) |
| `history.title` | Changes |
| `history.overnight` | Hatch made this overnight |
| `sheet.step.checked` | Checked it over |
| `sheet.step.untested` | Hatch could not test this change first |
| `sheet.step.typeProblems` | Small type problems left: {count} |

### A thing's place

The same page whether the thing is being made, ready, waiting, in trouble or came from a friend: its name and what is
going on with one button, its past as pictures, and under that everything that belongs to it. Nothing here says how
long something takes. `sheet.forget.*`, `learns.*`, `history.asked`, `history.overnight`, `history.update.*`,
`sheet.goBack`, `bar.undo` and `grants.*` are used here too.

| Key | String |
|---|---|
| `place.ask` | What should change? |
| `place.new` | Something new (its name is not known yet) |
| `place.made` | Made {when} |
| `place.changed` | Changed {when} |
| `place.wentBack` | Went back {when} |
| `place.from` | From {who} |
| `place.starting` | Getting started |
| `place.changing` | Making your change |
| `place.asks` | It has a question for you |
| `place.notYet` | Not made yet |
| `place.snag` | Hit a snag. Nothing is lost. |
| `place.tryNow` | Try now |
| `place.signIn` | Sign in to go on |
| `place.backTo` | Back to how it was {when} |
| `place.backOlder` | Back to an older version |
| `place.first` | How it came |
| `place.version.a11y` | Version {n} of {of}. {what} |
| `place.said` | What you said |
| `place.said.none` | Nothing yet. Say what should change. |
| `place.said.takeOut` | Take this out |
| `place.said.notIn` | Not in it any more |
| `place.forget.how` | The app and what you saved in it stay. |
| `place.people` | People |
| `place.people.none` | Only you |
| `place.people.how` | Only you have it. Where an app can be used together, you start that in the app itself, and everyone in it is here. |
| `place.uses` | What it can use |
| `place.uses.none` | Nothing yet |
| `place.automations` | Automations |
| `place.automations.none` | None yet |
| `place.automations.empty` | Say when something should happen, and it shows up here. |
| `place.send` | Send to a friend |
| `place.send.title` | Send {name} |
| `place.send.copy` | A copy of their own |
| `place.send.copy.how` | Nothing of yours is in it. When you change the app, theirs changes too. |
| `place.send.mine.how` | You see and change what is in it together. |
| `place.send.file` | As a file |
| `place.send.file.how` | A copy that stays as it is. |
| `place.send.stop` | Stop sharing |
| `place.send.stop.how` | The link stops working. Copies people have stay as they are. |
| `place.failed` | That didn't work. Nothing changed. Try again in a moment. |
| `place.stopUpdates.how` | It stays as it is now. |
| `place.add` | Add to home |
| `place.icon.old` | Use my old icon |
| `place.icon.old.how` | It is still here, just as it was. |
| `place.icon.round` | Use the round icon |
| `place.icon.round.how` | Your old icon stays, and you can switch back. |
| `place.remove` | Remove |
| `place.remove.how` | You can bring it back. |
| `place.remove.failed` | That didn't work, so nothing was removed. Try again in a moment. |
| `place.removed` | {name} removed |

### What Hatch learns (in an app's History)

| Key | String |
|---|---|
| `learns.improve` | Let Hatch improve this app |
| `learns.improve.body` | At night, while your phone charges, Hatch may make one small change to {name}. You can undo it. |
| `learns.title` | What Hatch learns from this app |
| `learns.body` | Hatch notices which buttons you use, how long you stay and what goes wrong. It stays on this phone. A short summary goes to Claude only when Hatch improves this app. Never anything you type. |
| `learns.empty` | Nothing yet. Use {name} for a bit. |
| `learns.clear` | Clear |
| `learns.cleared` | Cleared. |

### Visual history (an app's History)

Every change is a card: a picture zoomed to the part that changed, Before and
After when there is an earlier picture, and one short line saying what changed.
Under it, small and muted, what the person asked for (`history.asked`). The
sheet's title is "Changes" (not "What you asked for"): it also holds changes
nobody asked for. Overnight changes carry the reason, from how the app is used,
and the label `history.overnight` instead of a request. A Hatch update that
could not be merged with the owner's own changes shows a calm note at the top
(`history.update.waiting`) with `history.update.try`; the owner's version stays
until it merges. Under it, small and muted, what stopped the last try
(`history.update.why`, the check's own words, so it can be reported).

| Key | String |
|---|---|
| `history.remove.ask` | Take out: {what} (what the person sees as their request; which change it is goes along as data) |
| `history.asked` | You asked: {request} |
| `history.update.waiting` | A Hatch update is waiting. It touches parts you changed, so your version stays as it is for now. |
| `history.update.why` | Last try: {reason} |
| `history.update.try` | Try again |
| `history.update.trying` | Trying… |

---|---|
| `overnight.title` | Changed overnight |
| `overnight.before` | Before |
| `overnight.after` | After |
| `overnight.undo` | Undo |
| `overnight.keep` | Keep it |
| `overnight.undone` | Undone. {name} is back how it was. |

Usage digest (hatchd/src/usage.mjs; only inside that app's improve prompt, never shown on screen).
Counts use "1 session" / "2 sessions", "1 time" / "2 times".

| Key | Text |
|---|---|
| `digest.sessions` | Last {days} days: {n} sessions, {total} in total, a typical session {median}. |
| `digest.quick` | Closed within 5 seconds without a tap: {q} of {n} sessions. |
| `digest.taps` | Taps: {control} {n} times; ... Nothing else was tapped. |
| `digest.noTaps` | No taps yet. |
| `digest.dead` | Tapped where nothing happens: {control} {n} times. |
| `digest.screens` | Screens: "{screen}" opened {n} times, {time} in total. |
| `digest.scroll` | Scrolled down, on average: {screen} {pct}%. |
| `digest.typing` | Typing: {field} {n} times, about {c} characters each. |
| `digest.slow` | Slow to respond (over 100 ms): {control} {n} times. |
| `digest.open` | Opens in about {ms} ms. |
| `digest.errors` | Errors: {error} ({n} times). |

---

## 4. When something breaks

### An app hit a snag (any mini-app)

| Key | String |
|---|---|
| `crash.title` | {name} hit a snag |
| `crash.body` | Your last change probably caused it. Undo it, or let Claude fix it. |
| `crash.bodyNoUndo` | Let Claude take a look and fix it. |
| `crash.bodyReceived` | Try again. If it keeps happening, ask whoever sent it for a new copy. |
| `crash.undo` | Undo last change |
| `crash.fix` | Fix it |
| `crash.close` | Close |

### Safe mode (home screen)

| Key | String |
|---|---|
| `safe.title` | Your home screen hit a snag |
| `safe.body` | Here's a simple one for now. All your apps are safe. |
| `safe.undo` | Undo last change |
| `safe.fix` | Fix it |
| `safe.reset` | Reset home |
| `safe.menu.title` | Home screen options |
| `safe.menu.close` | Close |
| `safe.reset.confirm.title` | Reset your home screen? |
| `safe.reset.confirm.body` | It goes back to how Hatch first looked. Your apps stay. |
| `safe.reset.confirm.yes` | Reset |
| `safe.reset.confirm.no` | Cancel |
| `safe.rescue` | Rescue |

### Rescue (SPEC 3.3, the protected core)

Compiled into the APK and never restyled: it reads nothing from the home app,
ui.json or theme.json. Reached from the Quick Settings tile "Hatch rescue", the
silent 3 s hold on the home bar, and Rescue in safe mode. Each option has one
line saying what it keeps. No confirm dialogs: Undo covers them.

| Key | String |
|---|---|
| `rescue.tile` | Hatch rescue |
| `rescue.title` | Hatch rescue |
| `rescue.body` | Get back to a home screen that works. Your apps and their data always stay. |
| `rescue.undo` | Undo the last home change |
| `rescue.undo.keeps` | Takes back: {change} |
| `rescue.undo.none` | No home changes to undo. |
| `rescue.undo.looking` | Looking for your last change… |
| `rescue.undo.unknown` | Hatch can't read your changes right now. |
| `rescue.resetHome` | Reset home screen |
| `rescue.resetHome.keeps` | Back to how it first looked. Your apps and their data stay. Undo brings yours back. |
| `rescue.resetHome.noUndo` | Back to how it first looked. Your apps and their data stay. Right now this can't be undone. |
| `rescue.resetLook` | Reset the look |
| `rescue.resetLook.keeps` | Colours, corners and text size back to normal. Your apps stay as they are. |
| `rescue.resetLook.noUndo` | Colours, corners and text size back to normal. Right now this can't be undone. |
| `rescue.androidHome` | Use Android's home screen for now |
| `rescue.androidHome.keeps` | Hatch and your apps stay. Pick Hatch there again when you want it back. |
| `rescue.addTile` | Put Hatch rescue in quick settings |
| `rescue.addTile.keeps` | Opens this screen from the pull-down, even if home goes blank. |
| `rescue.addTile.hint` | Pull down twice, tap the pencil, then drag Hatch rescue in. |
| `rescue.close` | Close |
| `rescue.working.undo` | Undoing your last change… |
| `rescue.working.resetHome` | Resetting your home screen… |
| `rescue.working.resetLook` | Resetting the look… |
| `rescue.done.undo` | Your home screen is back. |
| `rescue.done.resetHome` | Home is reset. Undo is at the top if you want yours back. |
| `rescue.done.resetHomeOffline` | Home is reset. Hatch couldn't save the old one first, so this can't be undone. |
| `rescue.done.resetLook` | The look is back to normal. |
| `rescue.done.resetLookOffline` | The look is back to normal. Hatch couldn't save the old one first, so this can't be undone. |
| `rescue.undoLook` | Undo |
| `rescue.failed` | That didn't work. Try again, or use Android's home screen for now. |

Hatch's version and its self-update (SPEC 10): one quiet row under the options.

| Key | String |
|---|---|
| `rescue.version` | Hatch version {n} |
| `rescue.version.upToDate` | Up to date. |
| `rescue.version.check` | Check for an update |
| `rescue.version.checking` | Checking for an update… |
| `rescue.version.checkFailed` | Couldn't check for an update. Try again later. |
| `rescue.version.out` | Version {n} is out. |
| `rescue.version.update` | Update to {n} |
| `rescue.version.downloading` | Getting version {n}… {pct}% |
| `rescue.version.waiting` | Version {n} is ready. It installs when Claude is done and your screen is off. |
| `rescue.version.tap` | Version {n} is ready. Tap the notification to install it. |
| `rescue.version.installing` | Installing version {n}… |
| `rescue.version.allow` | To update itself, Hatch needs "Install unknown apps". |
| `rescue.version.allowButton` | Allow |
| `rescue.version.failed` | The update didn't work. Try again. |
### Getting fixed (SPEC 3.3, after a Hatch update)

Shown instead of a home screen or app that a Hatch update broke, while Claude
fixes it. Compiled into the APK with a fixed look, like the rescue. The status
line is the fix turn's own live line (bar.status.*). Hatch's request in the
chat and History is `fixing.request`. A built-in app's update merged with the owner's changes
that needed Claude shows in the app's chat as `fixing.merge.request`, then
Claude's own line (or `fixing.merge.done`), or why it waits.

| Key | String |
|---|---|
| `fixing.home.title` | Fixing your home screen |
| `fixing.home.body` | Hatch updated and your home screen needs a small fix. Claude is on it. |
| `fixing.app.title` | Fixing {name} |
| `fixing.app.body` | Hatch updated and {name} needs a small fix. Claude is on it. |
| `fixing.status.checking` | Checking it after the update… |
| `fixing.status.start` | Fixing it after the update… |
| `fixing.request` | Fix after the Hatch update |
| `fixing.merge.request` | Bring in the Hatch update |
| `fixing.merge.kept` | Your changes, still there after the update: |
| `fixing.merge.left` | Your changes that could not come along: |
| `fixing.merge.done` | Brought in the Hatch update and kept your changes. |
| `fixing.home.stuck` | Your home screen still needs a fix |
| `fixing.app.stuck` | {name} still needs a fix |
| `fixing.failed` | Claude tried, but it still doesn't work. Your changes are safe. |
| `fixing.interrupted` | The fix stopped before it was done. Your changes are safe. |
| `fixing.signin` | Sign in to Claude so it can fix this. Your changes are safe. |
| `fixing.limit` | Claude has reached its usage limit. Try again after {time}. (no time: "Try again a bit later.") |
| `fixing.signinButton` | Sign in to Claude |
| `fixing.tryAgain` | Try again |
| `fixing.goBack` | Go back to before the update |
| `fixing.actionFailed` | That didn't work. Try again, or open Rescue. |
| `fixing.shippedHome` | Use the original home for now |
| `fixing.rescue` | Rescue |
| `fixing.openApp` | Open an app |
| `fixing.close` | Close |

---

## 5. Home screen

| Key | String |
|---|---|
| `home.copy.reverted` | Back to the original {name}. Android asks whether to remove your copy. |
| `home.copy.redo` | {name} was updated. Make these changes again: (the earlier requests, one per line) |
| `copy.refused.title` | Hatch can't change {name} (a menu row, off, with the reason below it) |
| `copy.first.title` | Changing {name} |
| `copy.first.body` | Hatch makes your own version of {name} on this phone. It starts fresh, so you'll sign in again. Android asks once to install it. The original stays, and you can go back to it any time. |
| `copy.first.ok` | Change it |
| `bar.status.copyBuild` | Getting {name} ready… |
| `bar.status.fixing` | Fixing a small problem… |
| `copy.install` | Android asks once to install it |
| `copy.asks.title` | This change lets {name}: {list} |
| `copy.asks.yes` | Allow and change |
| `copy.asks.no` | Don't change |
| `bar.error.notInstalled` | Android didn't install it. Your app is as it was. |
| `bar.error.installFailed` | Android couldn't install it. Your app is as it was. |
| `bar.error.undoFirst` | This was the first change. To undo it, hold {name} and choose Back to the original. |
| `copy.voice.unavailable` | Voice input is unavailable. You can type here. |
| `copy.ready.title` | {name} is ready (first install only; Android's confirm opens from it) |
| `copy.ready.body` | Tap to install it. |
| `copy.channel` | App copies |
| `bubble.a11y.working` | Hatch is changing this app |
| `bubble.a11y.needs` | Hatch has a question about this change |
| `bubble.needsEngine` | Hatch can't change Android apps on this phone. |
| `bubble.menu.hideHere` | Hide the bubble on {name} |
| `bubble.menu.off` | Turn the bubble off |
| `bubble.menu.offNote` | You can turn it on again in Hatch's settings. |
| `assist.noApp` | Open an app first, then ask. |
| `common.notNow` | Not now |
| `common.cancel` | Cancel |
| `common.ok` | OK |
| `home.menu.share` | Share |
| `home.menu.appInfo` | App info |
| `home.menu.uninstall` | Uninstall |
| `home.menu.hide` | Hide |
| `home.menu.changeIt` | Change it |
| `home.menu.redoCopy` | Update your copy |
| `home.menu.backToOriginal` | Back to the original |
| `home.menu.send` | Send to a friend |
| `home.menu.past` | See its past |
| `home.menu.permissions` | Permissions |
| `home.menu.from` | From {s} |
| `home.menu.noUpdates` | No longer updated |
| `home.menu.put` | Add to home |
| `home.menu.remove` | Remove |
| `home.menu.offHome` | Take off home screen |
| `home.menu.moveOut` | Move out of the folder |
| `home.menu.changeName` | Change the name |
| `home.menu.apart` | Take it apart |
| `home.menu.more` | More |
| `home.menu.resize` | Resize |
| `home.menu.widgetSettings` | Widget settings |
| `home.menu.shareFile` | Share as file |
| `home.menu.sharedLinks` | Shared links |
| `home.menu.stopUpdates` | Stop updates |
| `home.folder.default` | Folder |
| `home.done.apart` | Folder taken apart |
| `home.done.asItWas` | It is as it was. |
| `home.done.off` | {n} is off your home screen |
| `home.done.removed` | {n} removed |
| `home.done.back` | {n} is back |
| `home.line.needs` | {n} needs you |
| `home.line.needsMany` | {n} apps need you |
| `home.line.making` | {n} is being made |
| `home.line.changing` | {n} is being changed |
| `home.line.makingMany` | {n} apps are being changed |
| `home.line.event` | {what} at {at} |
| `home.line.noTitle` | Something |
| `home.line.alarm` | Alarm at {at} |
| `home.line.charging` | Charging, {p}% |
| `home.line.full` | Fully charged |
| `home.folder.rename.a11y` | {name}, change the name |
| `home.name.placeholder` | A new name |
| `home.name.do` | Save |
| `home.delete.title` | Delete {name}? |
| `home.delete.body` | It's removed from this phone. |
| `home.delete.yes` | Delete |
| `home.delete.no` | Keep |
| `home.hidden` | {name} is hidden. Find it in Settings, Hidden apps. |
| `home.widgets.title` | Widgets |
| `home.widgets.search` | Search widgets |
| `home.widgets.noRoom` | No room here. Try another page. |
| `drawer.change` | Change (the button, for an Android app that can be changed) |
| `drawer.change.title` | Change {name} |
| `drawer.change.detail` | You can always undo it |
| `home.a11y.madeBadge` | Made with Hatch |

---

## 6. Sending and receiving apps

### Sending

| Key | String |
|---|---|
| `send.title` | Send {name} |

(Share as file's share sheet title. Send to nearby phone is gone: Share as file's
share sheet has Quick Share for a phone next to you.)

### Receiving

| Key | String |
|---|---|
| `receive.add` | Add it |
| `receive.no` | No thanks |
| `receive.added` | {name} is on your home screen. |
| `receive.file.title` | Add {name}? |
| `receive.file.body` | Someone sent you this as a file. It starts locked. |
| `receive.home.title` | {sender} sent you their home screen. Try it? |
| `receive.home.file.title` | Try this home screen? |
| `receive.home.body` | It becomes your home screen, so it can open your apps like your own home screen does. Your apps and data stay. Go back any time from Changes. |
| `receive.home.body.look` | Hatch can't check who sent this, so you get only how it looks: icons, colours, the bar. Nothing in it runs. Go back any time from Changes. |
| `receive.home.try` | Try it |
| `receive.home.theirLayout` | Use their layout too |
| `receive.home.no` | Not now |
| `receive.home.trying` | Switching to the new home screen… |

### Sharing by link (SPEC 6.5)

Share sends a link as plain text, so any chat app carries it. The app comes
from the sender's phone, so the words say "their phone", never a server.

| Key | String |
|---|---|
| `link.share.title` | Share {name} |
| `link.message` | {sender} shared {name} with you: {link} |
| `link.message.noSender` | Here's {name}, an app for Hatch: {link} |
| `link.share.failed` | That didn't work. Try again, or share it as a file. |
| `link.title` | {sender} shared {name} |
| `link.title.unknown` | Someone shared {name} |
| `link.home` | a home screen |
| `link.body` | Try it first, then keep it if you like it. It's your own copy: nothing of theirs is in it, and it asks before it uses anything on your phone. |
| `link.try` | Try it |
| `link.trying` | Trying {name} |
| `link.keep` | Keep it |
| `link.says` | The link says it's from {sender}. Hatch can't check that. |
| `link.stopped` | They stopped sharing this app. |
| `links.title` | Shared link for {name} |
| `links.body` | Shared since {date}. Anyone with the link can add {name} and gets your changes. Stop sharing: nobody new can add it, and people who have it keep their copy without updates. |
| `links.stop` | Stop sharing |
| `links.stopped` | Stopped. People who added it keep their copy. |
| `link.no` | Not now |
| `link.open` | Open |
| `link.getting` | Getting {name}… |
| `link.connecting` | Reaching {sender}'s phone… |
| `link.progress` | {percent}% of {size} |
| `link.away.title` | {sender}'s phone isn't reachable right now |
| `link.away.body` | Ask them to open Hatch, or to send the app as a file. |
| `link.bad` | That isn't a Hatch link, or it's damaged. |
| `link.notAnApp` | That link didn't bring a Hatch app. |
| `link.unavailable` | This version of Hatch can't open links yet. Update Hatch first. |
| `link.page.title` | {name}, or the group |
| `link.page.body` | The link says it's from {sender}. You can try it before you keep it. It's your own copy, with nothing in it yet. |

`link.title` names the sender only when the phone that signed the link is in a group
on this phone; otherwise the title is `link.title.unknown` and the body starts with
`link.says` (a link's names are text anyone can write). The close button of
`links.*` is `crash.close`. `home.menu.noUpdates` is a disabled row on an app
whose sender stopped sharing it, or whose group moved on without this phone.
The body under `link.title` is `link.body`. After an
update from the sender, the notification is `group.update.title` /
`group.update.body` / `group.update.undo`, the same as group apps. Try again and
Later are `group.join.retry` and `group.join.later`.

### Groups: apps you share with friends (SPEC 6.10)

Calm and short. A group is "the group" or its name ("Trip to Lisbon"); members
are "people" or their names. Never "peers", "sync", "swarm", "node" or "key", and
never "editor", "viewer", "owner", "admin" or "fork" (design/SHARING.md).

| Key | String |
|---|---|
| `group.invite.button` | Add someone |
| `group.invite.share` | Send a link |
| `group.invite.code` | Show the code |
| `group.invite.message` | Join {group} on Hatch: {link} |
| `group.join.title` | {sender} invited you to {group} |
| `group.join.title.noSender` | You're invited to {group} |
| `group.join.body` | You can see and change what's in it, together. You get {app} with it, which asks before it uses anything on your phone. |
| `group.join.body.look` | You can look at what's in it, not change it. You get {app} with it, which asks before it uses anything on your phone. |
| `group.join.nameAsk` | What should your friends see? Type your name below. |
| `group.join.nameAsk.or` | What should your friends see? Type another name below if you like. |
| `group.join.nameHint` | Your name |
| `group.join.yes` | Join |
| `group.join.as` | Join as {name} |
| `group.join.no` | Not now |
| `group.join.joining` | Joining {group}… |
| `group.join.connecting` | Finding the group… |
| `group.join.waiting` | Waiting for a phone from the group to answer… |
| `group.join.gettingApp` | Getting the app from the group… |
| `group.join.joined` | You're in {group} |
| `group.join.nobody.title` | Nobody from the group answered yet |
| `group.join.nobody.body` | Hatch keeps asking. It works as soon as someone in the group has Hatch open. |
| `group.join.tell.title` | Tell you when you're in? |
| `group.join.tell.body` | Hatch keeps asking the group. It can send a notification the moment you're in. |
| `group.join.tellChanges.title` | Tell you when friends change it? |
| `group.join.tellChanges.body` | Hatch can send a notification when someone changes how {app} works. |
| `group.join.tell.yes` | Tell me |
| `group.join.later.body` | Tap to open it. |
| `group.join.failed.title` | That didn't work |
| `group.join.failed.body` | Nothing changed on your phone. Try again in a moment. |
| `group.join.retry` | Try again |
| `group.join.later` | Later |
| `group.status.online` | {n} here now |
| `group.status.justYou` | Just you so far |
| `group.status.onlyYou` | Only you are here now |
| `group.status.synced` | Up to date {when} |
| `group.status.syncedNow` | Up to date just now |
| `group.status.connecting` | Catching up… |
| `group.status.current` | Up to date |
| `group.status.waiting` | Waiting for {name}'s phone / Waiting for {n} phones |
| `group.status.sent` | Sent, not yet received by {name} / {n} people |
| `group.status.offline` | No connection |
| `group.status.offline.unsent` | No connection. Your changes are safe on this phone and go out later. |
| `connection.title` | Reaching friends |
| `connection.body` | A small server keeps changes for friends whose phone is off. It can't read them. It does see your internet address, which phones share with each other, who fetches an app you shared, how much and when. It could hold something back, but it can't pretend that a friend has your change. |
| `connection.body.off` | Changes and apps arrive when both phones have Hatch open. |
| `connection.connected` | Connected |
| `connection.away` | Can't reach the server right now. Hatch goes from phone to phone meanwhile. |
| `connection.joining` | Waiting to join {group} |
| `connection.copy` | Copy connection report |
| `connection.copied` | Copied. It has no names and nothing you wrote. |
| `group.status.removed` | You're no longer in this group |
| `group.ended` | You're no longer in this group. What you had stays on this phone. |
| `group.ended.remove` | Remove from this phone |
| `group.ended.title` | Remove {group} from this phone? |
| `group.ended.body` | Everything you had from this group goes from this phone. |
| `group.ended.keep` | Keep it |
| `group.role.use` | Can use it |
| `group.role.look` | Can only look |
| `group.role.maker` | started this |
| `group.role.theMaker` | started this, makes the app |
| `group.role.use.body` | They can see and change what is in it, and add people. |
| `group.role.look.body` | They can see what is in it, and change nothing. |
| `group.role.nowLook` | They can see what is in it, and change nothing. What they added stays. |
| `group.role.app` | Only {you / Anna / the person who made it} can change the app itself for everyone. |
| `group.onlyLook` | You can look, not change anything here. |
| `group.people` | Who's here |
| `group.people.you` | You |
| `group.people.someone` | Someone |
| `group.people.here` | here now |
| `group.people.joined` | joined {29 Dec, 14:05} (only when a name does not say who it is) |
| `group.links` | Links that still work |
| `group.links.until` | For anyone who has it, until {date} |
| `group.links.stop` | Stop |
| `group.remove` | Remove |
| `group.remove.title` | Remove {name}? |
| `group.remove.body` | Nothing new reaches them, and links to this group stop working. What they already have stays on their phone. |
| `group.invitedBy` | Invited by {name}. |
| `group.invitedBy.you` | Invited by you. |
| `group.leave` | Leave |
| `group.leave.title` | Leave {group}? |
| `group.leave.body` | What is in it goes from this phone. The others keep it. |
| `group.leave.alone` | You are the only one here, so what is in it is gone for good. |
| `share.copy.body` | They get their own copy, with nothing of yours in it. When you change the app, theirs changes too. |
| `share.group` | Add someone to mine |
| `group.update.title` | {sender} changed {app} |
| `group.update.body` | Your copy is up to date. Undo puts the old one back on this phone. |
| `group.update.undo` | Undo |
| `group.file.waiting` | Waiting for someone who has this to be online… |
| `group.file.getting` | Getting it… |

### Workers (an app's own background part, SPEC 6.10)

| Key | String |
|---|---|
| `worker.stopped` | {name} hit a snag in the background. Reopen it to start again. |
| `worker.unavailable` | This version of Hatch can't run that part of {name}. Update Hatch first. |

### Asking before a received app uses something

`{thing}` comes from the list below.

| Key | String |
|---|---|
| `ask.title` | {name} wants to use {thing}. Allow? |
| `ask.once` | Allow once |
| `ask.always` | Always |
| `ask.no` | No |
| `ask.never` | {name} asked for something Hatch never allows for apps from other people. |
| `ask.thing.ble` | Bluetooth |
| `ask.thing.nearby` | nearby phones |
| `ask.thing.wifiDirect` | direct Wi-Fi to other phones |
| `ask.thing.net` | your Wi-Fi network |
| `ask.thing.files` | your files |
| `ask.thing.location` | your location |
| `ask.thing.camera` | the camera |
| `ask.thing.mic` | the microphone |
| `ask.thing.contacts` | your contacts |
| `ask.thing.calendar` | your calendar |
| `ask.thing.openApps` | your other apps |
| `ask.thing.ask` | Claude, to change itself |
| `ask.thing.data` | the data your apps keep |
| `ask.thing.collection` | your {owner} data (`{owner}` is the name of the app that owns the collection; asked of your own apps too, SPEC 6.7) |
| `ask.thing.health` | your steps, sleep, heart rate and workouts (old all-in-one grant; still shown in Permissions for apps allowed on build 89 or older) |
| `ask.thing.healthKinds` | your {kinds}: only the kinds the app reads, from "steps", "sleep", "heart rate", "workouts", joined "steps and sleep" / "steps, sleep and workouts" |
| `ask.thing.calendarWrite` | your calendar to add events |
| `ask.thing.photos` | photos you pick |
| `ask.thing.notifications` | notifications from {source} |
| `received.bar` | Change it (the bar inside an app from someone else) |
| `unlock.title` | Make {name} yours to change it? |
| `unlock.body` | It came from {sender}, so it's locked. Your own copy keeps what's in it, stops getting their changes, and can use everything your own apps can. |
| `unlock.body.noSender` | It came from someone else, so it's locked. (the rest as `unlock.body`) |
| `unlock.yes` | Make it mine |
| `unlock.no` | Not now |

### Asking before any app reads personal data

Health, calendar, contacts, photos and notifications from other apps are asked
for per app, for the person's own apps too, with the same `ask.*` title and
buttons. Under the title the ask shows the permission as a row like the
onboarding list: the part before the colon is the name, the rest the reason.
`{source}` is the other app's name ("WhatsApp").

| Key | String |
|---|---|
| `ask.row.health` | Health Connect: Steps, sleep, heart rate and workouts. It can only read them. |
| `ask.row.healthKinds` | Health Connect: {Kinds}. It can only read them. ("it" for sleep or heart rate alone: "Sleep. It can only read it.") |
| `ask.row.calendar` | Calendar: Your events. It can only read them. |
| `ask.row.calendarWrite` | Calendar: Add events, and change the ones it added. |
| `ask.row.contacts` | Contacts: Names, numbers, emails and birthdays. It can only read them. |
| `ask.row.photos` | Photos: Only the ones you pick. |
| `ask.row.notifications` | Notifications from {source}: What they say, as they arrive. |

Two asks have their own title instead of `ask.title`, because "wants to use"
reads badly for them. Both are asked per app, for the person's own apps too.
Sharing links is never allowed for apps from other people.

| Key | String |
|---|---|
| `ask.title.shareLinks` | {name} wants to share your apps as links. Allow? |
| `ask.row.shareLinks` | Share your apps: Make a link to any of your apps. Anyone with the link can add the app and gets your changes. |
| `ask.thing.shareLinks` | links to your apps |
| `ask.title.clipboard` | {name} wants to read what you copied. Allow? |
| `ask.row.clipboard` | What you copied: The text, link or picture you last copied, when the app asks. |
| `ask.thing.clipboard` | what you copied |

### Taking permissions back (an app's long-press menu, Permissions)

| Key | String |
|---|---|
| `grants.title` | What {name} can use |
| `grants.empty` | {name} hasn't asked for anything yet. |
| `grants.retry` | {row} (ask again) |
| `grants.done` | Done |

Each allowed thing is a ticked line: the `ask.row.*` name ("Health Connect",
"Contacts", "Notifications from WhatsApp"), "Calendar" for reading and
"Calendar: add events" for adding. Health kinds get a line each
(`grants.healthKind`: "Health Connect: steps", "Health Connect: heart rate"). Untick and tap Done to take it back.
What the owner refused while the app is open has the same name, not ticked, with `grants.retry`: "Health Connect:
steps (ask again)". Tick it and tap Done to be asked again; Cancel or No leaves it refused.

### Health Connect privacy screen

Health Connect opens this from its permission screen ("privacy policy").

| Key | String |
|---|---|
| `health.privacy.title` | Hatch and your health data |
| `health.privacy.body1` | Hatch reads steps, sleep, heart rate and workouts from Health Connect only for apps you allow, and only while you use them. |
| `health.privacy.body2` | Hatch itself keeps no copy and sends nothing anywhere. An app you allowed can save what it reads, or send it, so only allow apps you trust. |
| `health.privacy.body3` | To take access back, long-press the app, tap Permissions and untick Health Connect. You can also turn Hatch off in Health Connect. |

---

## 7. Settings

### Settings on the sheet

Opened by holding the wallpaper (SPEC 3.5). Backup says the words under `backup.*`.

| Key | String |
|---|---|
| `set.a11y` | Settings |
| `set.wallpaper.now` | Your wallpaper |
| `set.wallpaper` | Choose a wallpaper |
| `set.size` | Icon size |
| `set.size.values` | Small, Medium, Large |
| `set.glass` | Glass |
| `set.glass.values` | Clear, Frosted, Solid |
| `set.look` | Light or dark |
| `set.look.values` | Auto, Light, Dark |
| `set.look.notNow` | Hatch is still starting. Try again in a moment. |
| `set.names` | Names under icons |
| `set.vibration` | Vibration |
| `set.improve` | Improve my apps overnight |
| `set.improve.body` | One small change while your phone charges. You can undo it. |
| `set.on` | On |
| `set.off` | Off |
| `set.autos.count` | {on} of {all} on / None yet |
| `set.may.count` | {on} of {all} |
| `set.home` | Home screen |
| `set.home.body` | Icons, widgets, date |
| `set.home.widgets` | Add a widget |
| `set.home.grid` | Icons in a row |
| `set.home.grid.values` | 4, 5 |
| `set.home.date` | Date at the top |
| `set.home.event` | What is next in your calendar |
| `set.home.event.body` | One line under the date. It stays on this phone. |
| `set.home.event.refused` | Android keeps your calendar closed to Hatch. You can change that in its settings. |
| `set.home.addNew` | Put new apps on home |
| `set.home.lock` | Double tap to lock |
| `set.home.lock.body` | Turn on Hatch in Accessibility. Hatch only uses it to lock the screen. |
| `set.home.shape` | Shape of the icons |
| `set.home.shapes` | As on the phone, Circle, Squircle, Rounded square, Teardrop |
| `set.home.themed` | Icons in the colours of your wallpaper |
| `set.home.pack` | Icon pack |
| `set.home.pack.none` | None |
| `set.home.hidden` | Hidden apps |
| `set.home.show` | Show |
| `set.home.share` | Share your home screen |
| `set.home.share.body` | How it looks and works, and where your apps are. They choose whether to try it. |
| `set.home.share.file` | Share it as a file |
| `set.autos` | Automations |
| `set.autos.body` | To add one, say it in the field. |
| `set.autos.field` | Say a new one |
| `set.autos.none` | No automations yet |
| `set.backup` | Backup |
| `set.backup.body` | Your apps, their data, your home screen and automations, saved every night while the phone charges. |
| `set.backup.last` | Last backup |
| `set.backup.where` | Where |
| `set.backup.where.body` | Tap to choose another place. |
| `set.backup.code` | Recovery code |
| `set.backup.code.body` | It opens your backup on a new phone. Keep it away from this one. |
| `set.backup.code.hide` | Hide |
| `set.backup.off.body` | New changes will only be on this phone. The backups you have stay where they are. |
| `set.phones` | My phones |
| `set.phones.body` | Your apps keep the same data on all of them. |
| `set.phones.one` | Only this one |
| `set.phones.count` | This one and one more / This one and {n} more |
| `set.phones.this` | This phone |
| `set.phones.here` | Here |
| `set.phones.online` | Here now |
| `set.phones.paired` | Paired |
| `set.phones.remove` | Take out |
| `set.phones.add` | Add a phone |
| `set.phones.add.body` | On the other phone, open My phones and type or paste this code in the field. It works once, for 10 minutes. |
| `set.phones.join` | Code from your other phone |
| `set.phones.join.do` | Join |
| `set.phones.joining` | Joining. Keep both phones on and close by. |
| `set.phones.joined` | Done. Your data is on both phones now. |
| `set.phones.failed` | That didn't work. Make a new code and try again. |
| `set.copy` | Copy |
| `set.copied` | Copied |
| `set.send` | Send it |
| `set.friends` | Reaching friends |
| `set.friends.body` | A small server keeps changes for friends whose phone is off. It can't read them. It does see your internet address, which phones share with each other, who fetches an app you shared, how much and when. |
| `set.friends.server` | Use the server |
| `set.friends.connected` | Connected |
| `set.friends.away` | Can't reach it right now. Hatch goes from phone to phone meanwhile. |
| `set.friends.off` | Changes arrive when both phones have Hatch open. |
| `set.friends.own` | A server of my own |
| `set.friends.own.body` | Type its address in the field. |
| `set.friends.address` | Your server's address |
| `set.friends.use` | Use it |
| `set.friends.bad` | That is not a server address. It has 64 letters and digits. |
| `set.friends.report` | Connection report |
| `set.friends.report.body` | It has no names and nothing you wrote. |
| `set.friends.joining` | Waiting to join {g} |
| `set.friends.group` | a group |
| `set.friends.stop` | Stop |
| `set.failed` | That didn't work. Try again in a moment. |
| `set.may` | What Hatch may do |
| `set.may.body` | Tap one to turn it on. To turn one off, use Android's settings. |
| `set.may.google` | Google's backup |
| `set.may.google.body` | Keeps Hatch's own settings for a new phone |
| `set.android` | Your Android apps |
| `set.android.body` | The bubble, your assistant, changed copies |
| `set.bubble` | Hatch bubble |
| `set.bubble.body` | A small bubble over the Android app you're using. Tap it and say what should change. Hold it to hide it on that app. |
| `set.bubble.asks` | It never shows on your lock screen, during calls, over full-screen video, or on apps Hatch won't change, like banking apps. Android asks you for two things first: Display over other apps, and Usage access. Hatch only learns which app is open, never what is on the screen. |
| `set.bubble.overlay` | Allow Display over other apps |
| `set.bubble.overlay.body` | So the bubble can show. Find Hatch and turn it on. |
| `set.bubble.usage` | Allow Usage access |
| `set.bubble.usage.body` | So Hatch knows which app you're in. Find Hatch and turn it on. |
| `set.bubble.hidden` | Hidden on {n} apps / Hidden on 1 app |
| `set.bubble.hidden.body` | Tap to show it on every app again. |
| `set.assistant` | Use Hatch as your assistant |
| `set.assistant.body` | Choose Hatch under Digital assistant app. Your phone's assistant gesture then opens Hatch. |
| `set.copies` | Changed copies |
| `set.copies.active` | Your copy is in use. Tap to go back to the original. |
| `set.copies.inactive` | Not in use. Tap to remove it. |
| `set.claude` | Claude |
| `set.claude.body` | Claude makes your apps, on the Claude Pro or Max plan you have. There is nothing else to pay for. |
| `set.claude.in` | Signed in |
| `set.claude.out` | Not signed in |
| `set.claude.signIn` | Sign in |
| `set.claude.offline` | Offline |
| `set.claude.spoken` | Spoken replies |
| `set.about` | About |
| `set.about.restart` | Restart Hatch |
| `set.about.engine` | How Hatch runs |
| `set.about.engine.v2` | By itself |
| `set.about.engine.termux` | With Termux |
| `set.about.engine.fellBack` | With Termux. Hatch could not run by itself on this phone |
| `set.about.fallback` | Hatch can't run by itself here yet |
| `set.about.fallback.body` | It uses Termux instead, and tries again after an update or a restart of the phone. When that works, you sign in to Claude once more. Your apps and their data stay. |
| `set.about.fallback.send` | Share the reason |
| `set.about.claude` | Claude Code {v} |
| `set.about.licences` | Open source licences |
| `set.about.source` | Source: {s} |

### Said elsewhere

| Key | String |
|---|---|
| `settings.bar.spoken` | Spoken replies |

---

## 8. Notifications and toasts

| Key | String |
|---|---|
| `notify.ready.title` | {name} is ready |
| `notify.ready.body` | Tap to open it. |
| `notify.changed.title` | {name}: done (a change to an app finished while you were in another app; body `notify.ready.body`) |
| `notify.needs.title` | {name} needs you |
| `notify.needs.failed` | That change didn't work, so it is as it was. |
| `notify.needs.removed` | It didn't work out this time. Try saying it another way. |
| `notify.needs.interrupted` | It stopped before it was done. Ask again to finish it. |
| `notify.needs.signin` | Sign in to Claude to finish it. |
| `notify.needs.limit` | Claude needs a break. Ask again a bit later. |
| `notify.needs.question` | It has a question for you. |
| `notify.changes.channel` | Ready and needs you (quiet: no sound, no pop-up) |
| `notify.working` | The working line while Claude works ("Making Tip Splitter…", "Changing Tip Splitter…", "2 changes working…"), silent and ongoing |
| `notify.limitBack.title` | Claude is back |
| `notify.limitBack.body` | You can make changes again. |
| `notify.background.title` | Running in the background |
| `notify.background.body` | {names} |
| `notify.background.stop` | Stop |
| `notify.updated` | Hatch updated. Getting your apps ready… |
| `update.channel` | Hatch updates |
| `update.ready.title` | Hatch update ready |
| `update.ready.body` | Tap to install it. |
| `update.allow.title` | Let Hatch update itself |
| `update.allow.body` | Tap, then turn on Allow from this source. |
| `update.downloading` | Getting a Hatch update (silent, while Update now downloads) |
| `bar.updated` | Hatch updated (a one-time note in the bar after Hatch updated itself) |
| `notify.overnight.title` | Better this morning |
| `notify.overnight.line` | {name}: {change} |
| `notify.overnight.channel` | Overnight changes |
| `notify.auto.channel` | Automations |
| `notify.auto.runningChannel` | Automations running (silent) |
| `notify.auto.title` | {name} (always the automation's name, so the owner knows where a nudge came from) |
| `notify.auto.open` | Tap to open {name} |
| `notify.auto.running` | Running an automation |
| `notify.auto.stop` | Stop this (on every automation notification: turns the rule off) |
| `notify.auto.go` | Go (the button on a "Tap to ..." notification) |
| `notify.auto.play` | Tap to play {query} (Hatch was not in front and the music app had no player to wake) |
| `notify.auto.timer` | Tap to start a {minutes} min timer |
| `notify.auto.alarm` | Tap to set an alarm for {time} |
| `notify.auto.claudeDone` | {app}: {what changed} (with Undo) |
| `notify.expired.title` | {name} is put away (quiet, when an app's "expires" time comes) |
| `notify.expired.body` | Its time was up. Bring it back from Recently removed. |
| `notify.auto.claudeLimit` | Skipped: Claude already ran 3 times today |
| `notify.auto.claudeFailed` | Claude couldn't change {app} this time |
| `notify.auto.claudeOff` | Claude couldn't start |
| `notify.auto.undone` | Undone |
| `notify.auto.undoFailed` | Couldn't undo, try in Changes |
| `ask.thing.auto` | running things in the background |
| `ask.thing.autoPhone` | your sound, Do Not Disturb and torch |
| `ask.thing.autoPlace` | when you arrive or leave places |
| `ask.thing.autoApps` | which apps you open |
| `ask.thing.autoMedia` | your new screenshots and photos |
| `ask.thing.autoNearby` | when you're near a kind of place |
| `ask.thing.notificationLog` | your notifications from the last day |
| `ask.thing.autoClaude` | Claude, in the background |
| `ask.thing.autoManage` | all your automations |
| `ask.row.autoPlace` | Places / When you arrive or leave a place you saved. |
| `ask.row.autoApps` | Apps you open / When you open an app from home. |
| `ask.row.autoMedia` | New screenshots and photos / Each new one, as you take it. Older pictures stay private. |
| `ask.row.autoNearby` | Places near you / When you're near a kind of place, like a pharmacy. Hatch looks up your rough area on OpenStreetMap. |
| `ask.row.notificationLog` | Your notifications / What every app told you in the last day, read by Claude when this runs. Kept on this phone. |
| `ask.row.autoClaude` | Claude in the background / Change your apps on its own, up to 3 times a day. You can undo it. |
| `ask.row.autoManage` | Your automations / See every app's automations, turn them on or off, and run them. |
| `automations.title` | Automations |
| `automations.empty.title` | No automations yet |
| `automations.empty.body` | Say one in the Hatch bar, like "every evening at 9, remind me to stretch" or "when I get to the gym, start my workout playlist". |
| `automations.runNow` | Run now |
| `automations.allow` | Allow |
| `automations.needsAllow` | Waiting for your OK |
| `automations.never` | Not run yet |
| `automations.next` | Next {time} |
| `automations.recent` | Recent runs |
| `automations.noRuns` | No runs yet |
| `automations.fromCode` | Set by the app |
| `automations.places` | Places |
| `automations.places.body` | Name a place to use it in automations, like "when I get to the gym". |
| `automations.places.saveHere` | Save where I am |
| `automations.places.name` | Name |
| `automations.places.save` | Save |
| `automations.places.removed` | {name} removed |
| `automations.places.undo` | Undo |
| `automations.places.noLocation` | Hatch needs your location to save a place |
| `automations.setup.title` | Some automations need a setting |
| `automations.setup.open` | Open |
| `automations.manageNo.title` | Automations needs your OK |
| `automations.manageNo` | Then it can show, switch and run what your apps do by themselves. |
| `automations.tryAgain` | Try again |
| `automations.need.*` | Let Hatch show notifications / Let Hatch read notifications, for rules on other apps and music / Allow location all the time, for places / Allow location, for Wi-Fi names and sunrise / Allow usage access, so opening an app anywhere counts / Allow alarms, so timed ones run on the minute / Allow Do Not Disturb access / Allow calendar, for event rules / Allow nearby devices, for Bluetooth names / Allow photos, for rules on new screenshots |
| `automations.run.*` | Didn't run: not {state} / Didn't run: waiting for your OK / Skipped: it just ran / Skipped: ran too often this hour / Missed: the phone was off / Turned off from the notification / {what it did} (run by hand) |
| `automations.run.play.*` | Opened {app}. Couldn't start the song without notification access / Opened {app}. Can't tell if it played without notification access / Opened {app}, but it didn't start playing (a play step is only "played music" when Hatch saw it play) |
| `kit.needsAccess.line` | Allow {setting} to show {what} here ({what} defaults to "this"; settings: notifications, notification access, usage access, location all the time, location, alarms, Do Not Disturb access, the calendar, nearby devices, photos) |
| `kit.needsAccess.allow` | Allow |
| `toast.copied` | Copied |

## Backup and restore

Hatch's settings and first run (packages/kit/src/backupWords.ts); the `notify` ones are Android notifications (Backup.kt), the `restoring` ones the screen for a restore that is halfway (RestoreActivity.kt).

| Key | String |
|---|---|
| `backup.title` | Backup |
| `backup.body` | Your apps, their data, your home screen and automations, saved every night while the phone charges. Without it, they are only on this phone. |
| `backup.on` | Turn on backup |
| `backup.off` | Turn off |
| `backup.off.title` | Turn off backup? |
| `backup.off.body` | New changes will only be on this phone. The backups you have stay where they are. |
| `backup.now` | Back up now |
| `backup.running` | Backing up |
| `backup.last` | Last backup: {at} |
| `backup.none` | No backup yet |
| `backup.checked` | Read back in full: {at} |
| `backup.missing` | {n} files couldn't be read. They aren't in the backup. |
| `backup.stale` | {n} files were in use. The backup has older versions of them. |
| `backup.apart` | {apps}: some of what they keep can't be copied to another phone. It isn't in the backup. |
| `backup.where` | In {place} |
| `backup.change` | Choose another place |
| `backup.place.body` | Pick a place that is not only on this phone, so you still have it if the phone is lost. |
| `backup.folder` | A folder |
| `backup.folder.to` | On this phone, a memory card, or a cloud app that shows up there. |
| `backup.folder.from` | The folder you chose, or the "Hatch backup" folder in it. |
| `backup.file` | Google Drive or another cloud app |
| `backup.file.to` | You save two files, one after the other. Hatch writes them in turn, so one is always whole. |
| `backup.file.from` | Open one of the two "Hatch backup" files. |
| `backup.code.title` | Keep this code |
| `backup.code.body` | It opens your backup on a new phone. Keep it away from this phone: on paper, in a password app, or with someone you trust. If you lose both the phone and the code, nobody can open the backup, Hatch included. |
| `backup.code.copy` | Copy |
| `backup.code.copied` | Copied |
| `backup.code.share` | Send it to yourself |
| `backup.code.shareText` | My Hatch recovery code: {code} |
| `backup.code.kept` | I've kept it. Turn on |
| `backup.code.done` | Done |
| `backup.code.show` | Show the code |
| `backup.ok` | OK |
| `backup.cancel` | Not now |
| `backup.close` | Close |
| `backup.restore` | Restore from a backup |
| `backup.restore.files` | Hatch keeps your apps in its own folder on the phone. Allow that first, then come back here. |
| `backup.restore.files.button` | Allow |
| `backup.restore.pick` | Where is your backup? |
| `backup.restore.phones` | Which phone do you want back? |
| `backup.restore.aPhone` | A phone |
| `backup.restore.enter` | {phone}, {at}. Type the recovery code you kept when you turned on backup. |
| `backup.restore.label` | Recovery code |
| `backup.restore.next` | Next |
| `backup.restore.apps` | {n} apps, {n} from other people |
| `backup.restore.older` | The newest backup is damaged. This is the one before it. |
| `backup.restore.replaces` | This phone already has {n} apps of yours. The backup takes the place of your home screen, your apps and what every app keeps: the ones that came with Hatch too, your shopping list for example. You can go back for 7 days. (Without apps of their own the first sentence is left out.) |
| `backup.restore.fresh` | Your home screen, apps and what they keep come back. Apps ask again for what they may use, and you sign in to Claude again. |
| `backup.restore.yours` | Only restore a backup you made yourself. |
| `backup.restore.replace` | Replace what is here |
| `backup.restore.go` | Restore |
| `backup.restore.working` | Getting your apps back, {percent}%. Keep Hatch open. It starts again when it is done. |
| `backup.restore.failed` | The backup couldn't be put back. Everything is as it was. |
| `backup.restored` | Your backup from {at} is back. You can go back to what was here before until {date}. |
| `backup.waits.in` | Your backup is ready, but not in place yet. Everything is as it was. |
| `backup.waits.out` | Hatch hasn't gone back to before yet. Everything is as the backup had it. |
| `backup.waits.access` | Hatch needs access to its files for it. Allow it in Settings, What Hatch may do, then try again. |
| `backup.waits.room` | There isn't enough room on this phone for it. Free some up, then try again. |
| `backup.waits.retry` | Try again |
| `backup.waits.cancel` | Don't do it |
| `backup.stays` | Hatch couldn't go back to before. Everything is as the backup had it. |
| `backup.lost` | Something else on this phone, a cleaner app for example, deleted files Hatch needed for it: {names}. |
| `backup.signOut` | Hatch couldn't sign these apps out after the restore: {apps}. It tries again when it next starts. |
| `restoring.working.title` | Putting your apps in place |
| `restoring.working` | Hatch opens by itself when it is done. With many files it can take a few minutes. |
| `restoring.title` | Hatch isn't done putting your apps in place |
| `restoring.body` | Some of your apps and their data are in place and some are not yet. Nothing is lost. |
| `restoring.access` | Hatch needs access to its files to go on. Allow it below. |
| `restoring.room` | This phone is full. Delete something, a video for example. Hatch then goes on by itself. |
| `restoring.other` | Hatch keeps trying while this is open. If it takes long, restart the phone. |
| `restoring.allow` | Allow files |
| `restoring.retry` | Try again |
| `restoring.home` | Choose another home app |
| `backup.undo` | Go back to before |
| `backup.undo.title` | Go back to before the restore? |
| `backup.undo.body` | What you changed since then goes away. Hatch starts again. |
| `backup.copies` | Copies of what was here before take {size}. The oldest goes by itself on {date}, the others when they are 7 days old. |
| `backup.copies.delete` | Delete the copies |
| `backup.copies.title` | Delete {size} of copies? |
| `backup.copies.body` | You can't go back to before after this. What is on your phone now stays. |
| `backup.copies.only` | These apps are only in the copies: {names}. They will be gone, with what they kept. |
| `backup.copies.confirm` | Delete |
| `backup.copies.room` | Copies of what was here before take {size}. You can delete them in Hatch's settings, Backup. |
| `backup.copies.room.waits` | Copies of what was here before take {size}. To delete them, tap Don't do it first. |
| `backup.waiting` | Hatch joins these groups again as soon as someone in them has Hatch open. If nobody is left, start again with what you had. |
| `backup.waiting.again` | Start again |
| `backup.error.place` | Hatch can't reach that place. Check that it is there, or choose it again. |
| `backup.error.full` | The place you chose is full. Make room there, or choose another. |
| `backup.error.unreadable` | Hatch couldn't read all of its files on this phone, so there is no new backup. The ones you have are still there. |
| `backup.error.empty` | Hatch found no apps on this phone, so it made no new backup. The ones you have are still there. |
| `backup.error.unfinished` | The last backup was stopped before it was done. Tap Back up now and keep Hatch open. |
| `backup.error.unfinished.file` | The last backup was stopped before it was done, and the next one starts over. Tap Back up now and keep Hatch open, or choose a folder: a backup there goes on where it stopped. |
| `backup.error.fewer` | Something changed just now, so nothing was deleted. Look at the copies again. |
| `backup.error.written` | The backup didn't arrive whole at that place. Try again, or choose another. |
| `backup.error.room` | There isn't enough room on this phone. Free some up and try again. Nothing was changed. |
| `backup.error.short` | That code is too short. It has 20 letters and numbers. |
| `backup.error.typo` | That code isn't right. Check each letter and number. |
| `backup.error.wrong` | That code belongs to another backup. |
| `backup.error.none` | There's no Hatch backup there. |
| `backup.error.newer` | That backup was made by a newer Hatch. Update Hatch, then try again. |
| `backup.error.cut` | That file isn't whole. Try the other of the two. |
| `backup.error.damaged` | That backup is damaged. Nothing was changed. |
| `backup.error.restore` | That didn't work. Nothing was changed. Try again. |
| `backup.error.backup` | The last backup didn't work. Hatch tries again the next time the phone charges. |
| `notify.backup.channel` | Backup |
| `notify.backup.place` | Hatch can't reach the place you chose. Choose it again in Hatch's settings. |
| `notify.backup.full` | The place you chose is full. Make room there, or choose another in Hatch's settings. |
| `notify.backup.unreadable` | Hatch couldn't read all of its files on this phone. The backups you have are still there. |
| `notify.backup.empty` | Hatch found no apps on this phone, so it made no new backup. The backups you have are still there. |
| `notify.backup.unfinished` | The last backups were stopped before they were done. Open Hatch and tap Back up now. |
| `notify.backup.unfinished.file` | The last backups were stopped, and each one starts over. Open Hatch and tap Back up now, or choose a folder: that goes on where it stopped. |
| `notify.backup.other` | Hatch tries again the next time the phone charges. |
| `notify.backup.title` | Hatch couldn't back up |
| `notify.backup.running` | Backing up |
