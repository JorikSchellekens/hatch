# Dependencies: what travels when an app is shared

Owner question (2026-12-08): "If I have an app that depends on data or triggers of other apps
and things, should the other apps get pulled with it if I share this app with someone else? Or
should it be handed over to their Claude and the Claude can decide whether to pull them or to
just reroute them to different apps they already have."

**Decision.** An app names *what* it uses from outside itself, never *who* provides it. A shared
app travels alone, with that list. Each phone answers the list for itself and keeps the answers
in a file that never travels and survives updates. Hatch connects what matches exactly; the
receiver's own Claude settles everything else in one Connect pass, choosing per item between an
app they already have, an app the sender offers, a small piece built into their own apps, or
leaving it off. The received app's code is never edited to make it fit, so it keeps following
the sender's updates. Nothing of the sender's data, and no rule that watches the receiver's
life, comes or starts without the receiver's grant.

Builds on SPEC 6.5 (one share path), 6.8 (actions), 6.9 (rules), 6.10 (groups) and the one data
layer on `feat/one-data-layer` (personal scope with one namespace per app, groups as scopes,
`handles`). Lands after that branch merges.

## 1. What an app can depend on today

From the code on `main` and `feat/one-data-layer`:

| Dependency | How it is written today | Hard link? | On the receiver today |
|---|---|---|---|
| Another app's data | main: `hatch.data.collection('water.glasses')`, a global name owned by the first writer. Data layer: `useList(c, {app: 'water'})`, `data(appId, {app})` (records.ts, dataHooks.tsx): another app's namespace by id, asked once | yes: app id | reads nothing, or reads a *different* app that happens to have the same id |
| Another app's action | `hatch.apps.action('quit-vaping', 'logPuff')` (miniapp-CLAUDE "Changing other apps"); rule step `action {app}`; notify button `{action, app}` | yes: app id | fails; rules.json fails validation (`core.mjs` refuses ids that are not `isLocalApp`) |
| Other Hatch apps in rules | `event {name, app}`, `appOpened {app}`, `open {app}`, `notify {open}`, `claude {app}` | yes: app id | validation error or dead rule |
| Collections in rules | `data {collection}` trigger and state, `write {collection}` | by name | works only if the name means the same thing |
| Android apps | `notification {package}`, `appOpened {package}`, `play {package}`, `open {package}`, `hatch.notifications.on('com.whatsapp')` | yes: package | silently never fires if they use another bank or chat app; and it tells the receiver which bank the sender uses |
| Saved places | `place {place: "gym"}` (a name saved in Automations) | by name | never fires: no such place |
| Phone data | `hatch.health.*` (app.json `health: [...]`), calendar, contacts, photos, notifications | no: grants | asked per app (SPEC 13): already right |
| Worker | app.json `worker`, `worker.js` in the folder | no | travels inside the app; `net` grant for received apps: already right |
| Group data | group scope, app travels as the group's share link (6.10) | no | members get the group's data by membership: already right |
| Opened by Hatch | app.json `handles` (`invite`, share-to) | no | inbound only: already right |
| Home tiles | home code reading another app's data and calling its action (the miniapp-CLAUDE "Log a puff" example); `layout.json` lists `mini:<id>` | yes: app id in home's code | home is shared as a whole (6.5); its tiles break |
| Rules said on home | land in `apps-default/automations/rules.json` and name the app they act on | yes | never travel with the app they are about |

In the tree: `examples/water` has an action and a collection; the eight group examples, `torrent`
and `ble-scanner` depend on nothing outside themselves; no example has a rules.json or reads
another app. The hard links are in what Claude is *taught* (miniapp-CLAUDE "Changing other
apps", "The person's data") and in the apps on the roadmap (design/EXAMPLES.md: Budget from
bank notifications, Habits on home, the life stats home). So the fix is in the manifest, the
kit and the instructions, before those apps exist.

What travels today: the app folder minus `.hatch/`, `node_modules/`, `.git` (`ReceivedApps.pack`).
That includes `rules.json` and `NOTES.md`.

## 2. The principle

### Uses, not app ids

An app declares in app.json `uses`: the things it needs from outside itself, each under a
name the app chooses. Code and rules address a use by that name only.

```json
"uses": {
  "spending": { "data": "money.spending", "fields": { "amount": "number", "merchant": "string" } },
  "remind":   { "action": "reminders.add", "params": { "text": "string", "at": "time" }, "optional": true },
  "bank":     { "notifications": "card payments from the person's bank, with the amount" },
  "gym":      { "place": "the gym" }
}
```

- Kinds of use: `data` (a collection of a kind, with the fields the app reads; `"write": true`
  if it adds records), `action` (an action of a kind, with its params), `event` (an event of a
  kind another app emits), `notifications` (one Android app's notifications, described in
  words), `place` (a saved place, described in words). Optional `"optional": true` (the app
  works without it, that part hides), `"scope": "group"` (data in a group, below).
- Providers say what they offer by kind, next to what they already declare:
  `"collections": {"expenses": {"kind": "money.spending", "fields": {...}}}`, and `"kind"` on an
  action in `actions` or on an event in `"emits"`.
- Kinds are `<topic>.<thing>` (`money.spending`, `water.glasses`, `reminders.add`), the naming
  collections had before the data layer. miniapp-CLAUDE carries a short seed list, and every
  turn's catalog shows the kinds on the phone, so Claude reuses them. Two phones that named a
  kind differently is exactly the case the Connect pass handles.
- Phone data (health, calendar, contacts, photos) is not a use: it is a grant, the same on every
  phone. Workers and groups are not uses either: they are inside the app or reach it by
  membership.

**One mechanism on every phone, the sender's included.** When the author's Claude writes a use,
it also connects it on the author's phone. There is no second path for local apps, so a shared
app never contains a link the receiver cannot follow. hatchd's checks reject a literal foreign
app id in code or rules.

### Each phone's answers: `connect.json`

`<app>/connect.json` maps each use to something on *this* phone:

```json
{
  "spending": { "app": "budget", "collection": "expenses", "fields": { "amount": { "from": "cents", "scale": 0.01 } } },
  "remind":   { "app": "reminders", "action": "add" },
  "bank":     { "package": "com.example.bank", "match": "£(\\d+\\.\\d\\d)" },
  "gym":      { "place": "Gym" }
}
```

- Field maps are rename plus an optional number `scale` (cents to pounds, ml to glasses). Nothing
  else: anything more is code, and code belongs to an app.
- `connect.json` is never packed, is kept when an update replaces the folder (like `.hatch/`),
  and is committed in the app's history so Undo and Go back cover it.
- Changing `connect.json` is not a fork. "Use my other bank" said inside a received app changes
  only this file, and the app keeps following.

### On the receiving phone

1. **Add it** (unchanged, 6.5): fetch, check, install locked.
2. **Exact match, at once, no Claude.** A use connects by itself when one of the person's apps
   provides the same kind with every field or param the use names, same types, same scope. With
   several, the one with the most records (data) or the most runs (actions) wins. A place use
   connects to a saved place with the same name. Notification uses never match by themselves
   (the sender's package does not travel; see 3).
3. **Connect pass, the receiver's Claude.** If any use is left, Hatch runs one turn of the
   receiver's Claude on the new app, like Getting fixed: "Connecting Budget Chart to your
   apps". Claude sees the uses, the sender's offers (names and one-line descriptions), the
   phone's catalog (apps, kinds, fields and types; never values), the person's actions, saved
   place names and installed Android app labels. Per use it does one of:
   - **reroute**: connect to an app here, with a field map if names or units differ;
   - **pull**: take the sender's offered app (below), when nothing here does the job;
   - **build**: add the missing collection or action to one of the person's own apps, or make a
     small new app, when nothing here does and nothing is offered;
   - **leave off**: only for optional uses that the person has no source for.
   It writes `connect.json` and may change the person's own apps; it never changes the received
   app. The pass is one change with Undo, like any turn.
4. **One ready card**, the only new screen: "Budget Chart is ready. It reads your spending from
   Budget. Reminders came along from Jorik. 2 reminders are off: Turn on." Turn on walks the
   grants those rules need (existing grant prompts); Undo takes the whole connect back.

The person decides two things: Add it, and Turn on. Everything else is decided for them and
shown once, with Undo.

**No Claude** (not signed in, out of usage, no engine): required uses take the sender's offer if
there is one; the rest stay unconnected, and the app shows a calm line where that part would
be, with **Connect** that runs the pass later.

**Offers (pull).** When the sender shares an app, Hatch adds an `offers` list to the package:
for each use the sender's phone connects to one of the sender's *own* apps, that app's name, a
one-line description and a share that lives in the main share's family. Offered apps are served
only to holders of the main link (keys derived from its secret), are fetched only if the
receiver's pass takes them, install locked and follow updates like any shared app, and stop
when the sender stops sharing the main app. Apps the sender received from someone else are
never offered. The sender is not asked: offering code is what sharing already does, and the
long-press **Shared links** shows "Budget, along with Budget Chart".

### Updates and forks

- An update replaces the code and keeps `connect.json`. Uses with the same name keep their
  answer while it still fits; new or changed uses get the exact match, then a Connect pass the
  next time Hatch is on screen. Until then that part shows its calm line.
- The received app's code is never adapted. Adaptation lives in two places the receiver owns:
  `connect.json` and their own apps. That is why rerouting does not fork.
- Editing the received app's code is still a fork that stops following (6.5, unchanged). The
  Connect pass and "use X instead" requests never edit it.
- A home from someone else is not followed (6.5), so its Connect pass may also edit its code;
  it still prefers `connect.json`.

### Rules travel with the app they are about

A rule said on home goes into the app whose action or data it uses (the Automations app keeps
only rules about no Hatch app: Android apps, the phone). Then Plants' reminder lives in Plants'
`rules.json` and travels with Plants. A rule names uses, not apps: `{"type": "action", "use":
"remind"}`, `{"type": "notification", "use": "bank", "number": {"op": ">", "value": 50}}`,
`{"type": "place", "use": "gym", "on": "arrive"}`, `{"type": "data", "use": "spending", ...}`.
Its own app's actions, collections and events need no use.

## 3. Privacy

- **No data travels with an app.** Not the personal scope, not `useShared`/`useStore`, not group
  data (that reaches members only through the group), not `.hatch/`, not `connect.json`.
- **No sender specifics in uses.** Uses describe in words; the sender's bank package, place
  coordinates and other app ids stay in the sender's `connect.json`. Packages and places are
  matched on the receiver by Claude or by saved place name, never by the sender's choice.
- **`NOTES.md` and `rules.json` travel**, so they hold nothing about the person (instructions
  below). Rule values that are personal (a place, a package) are uses, so they are not in the
  rule.
- **Rules of a received app arrive off.** Every one, until the receiver taps Turn on, and each
  still needs its capability grants (6.9: `auto`, `notifications:<package>`, `auto:place`,
  calendar). A rule that reads notifications never starts on Add.
- **Connecting is not granting.** A received app reading the person's data through a use still
  asks the data grant at first use ("Budget Chart wants to use your Budget spending. Allow?").
  Running one of the person's actions through a use is a new grant, `action:<app>.<id>`, asked
  once ("Plants wants to add reminders in Reminders. Allow?"): the action is the person's
  trusted code, and a received app choosing its params is a reach into it. Received apps still
  never run their *own* actions in the trusted instance (6.8).
- **The Connect pass sees what every turn already sees**: names, kinds, field types, labels;
  never values, never records.
- **Group scope stays separate.** A `"scope": "group"` use connects only to a group this phone
  is a member of, of an app with that kind. It never reaches a group through someone else.

## 4. Flows

**(a) Budget, whose rule reads bank notifications and whose tile is on home.**
Budget declares `uses.bank` (notifications) and provides `collections.expenses` (kind
`money.spending`). Its rule: when `notification use bank`, do action `logPayment` (its own).
The home tile is an `export const tile` in Budget (section 5), so it travels with Budget; the
sender's home does not. Jorik shares Budget. Sam adds it. No use matches by itself
(notifications never do). The Connect pass looks at Sam's installed apps, picks Sam's bank app,
writes `bank: {package, match}` for that bank's notification format. Ready card: "Budget is
ready. It reads card payments from your bank. 1 rule is off: Turn on." Turn on asks
`notifications:<Sam's bank>` and `auto`. Sam's home is not changed; "Add to home" on Budget's
long-press shows the tile once Sam unlocks Budget. Jorik later improves Budget's parsing; Sam's
copy updates, `connect.json` stays.

**(b) Plants, which nudges to water.**
Plants' reminders are its own rules (`time` + `data` state on its own `waterings`, `notify` with
a "Watered" button running its own action): no use at all, so nothing to connect. They arrive
off; Turn on. If Plants instead uses `remind` (kind `reminders.add`, optional) because Jorik
wanted them in his Reminders app: on Sam's phone an exact match connects Sam's Reminders and
asks `action:reminders.add` on first run; with no reminders app the pass sees the offer, but
the use is optional and Plants has `notify`, so the instructions steer it to leave it off and
Plants falls back to its own notification. "Calls the Automations app" is not a dependency:
rules and their steps are Hatch, present on every phone.

**(c) A life stats home, shared as a home.**
Home declares `spending` (data, `money.spending`), `trip` (data, `trip.expenses`, `scope:
group`) and reads steps and sleep through `hatch.health`. Every home use is optional: a tile
without its source hides. Sam taps Try it (6.5). Exact match connects Sam's Budget. Health asks
its grants the first time the tile reads. `trip` connects only if Sam is in a Trip Split group
on this phone; otherwise that tile hides. Homes never pull by themselves: the ready card says
"2 tiles need apps you don't have: Trip Split. Get it from Jorik" with one button, because a
home is about how the phone looks and five of Jorik's apps would be a surprise. Home is not
followed, so its pass may also adjust the tiles' code to Sam's apps.

**(d) A group chat shared into a group.**
Unchanged: the app travels as the group's share link, members install it locked and follow it,
messages are group data. It usually has no uses. If it had one ("post my runs", `data:
runs.sessions`), each member's own pass connects their own runs app or leaves it off; nobody
ever gets the sender's runs. Its rules arrive off for every member.

## 5. What changes

| Change | Where | Size |
|---|---|---|
| app.json `uses`, `collections` (kind, fields), `kind` on actions, `emits`; checks: every `use` named in code or rules is declared, no literal foreign app id, providers' fields typed | hatchd checks, `sdk/hatch.d.ts`, SPEC 9 | M |
| `connect.json`: format, never packed, kept on update swap, in the app's git | `ReceivedApps.pack`, `SharedApps.kt`, `HatchLauncherModule` (keep beside `.hatch`) | S |
| Data through uses: `useList(c, {use})`, `data(appId, {use})` replace `{app}`; native resolves use to namespace, collection and field map, then the existing data grant | `packages/kit/src/records.ts`, `dataHooks.tsx`, `route.js` (`ns` from the resolution) | M |
| Actions through uses: `hatch.uses.run(name, params)` replaces `hatch.apps.action(appId, ...)`; grant `action:<app>.<id>` for received apps | kit, `modules/hatch-personal` grants, bar runner | S |
| Rules name uses: `action`, `notify` buttons, `event`, `notification`, `place`, `data`, `write`, `open`; drop every `app` and `package` field that points outside the app (except Android-app steps like `play`) | `hatchd/src/rules/core.mjs`, `Rules.kt`, Automations app | M |
| Exact matcher, runs on Add and on update without hatchd | native (Kotlin), shared logic tested in JS | S |
| Connect pass: a turn type like Getting fixed, its brief, allowed writes (the received app's `connect.json`, the person's own apps), one commit with Undo | hatchd | M |
| Offers: sender adds `offers` to the package; child shares keyed from the main secret; stop cascades | `packages/bare/src/shares.js`, `SharedApps.kt` | M |
| Ready card after Add and after Try it (home) | `ShareLinkActivity`, COPY.md | S |
| Received apps' rules start off; Turn on walks their grants | `Rules.kt` state, Automations app | S |
| Rules said on home go to the app they are about | hatchd agent prompt, miniapp-CLAUDE | S |
| Tiles: `export const tile` in an app, `{type: "tile", app}` in `layout.json`; a received app's tile shows once the app is unlocked (it would otherwise run in home's trusted instance) | kit, `apps-default/home` | M |
| Docs: SPEC 6.5, 6.7 (data layer), 6.8, 6.9, 6.10, 9; miniapp-CLAUDE; remove the `{app}` scope, `hatch.apps.action(appId)`, app ids in rules | SPEC, sdk | M |

No migration: apps with hard links get fixed by the after-update pass (CLAUDE.md, no backward
compatibility).

### What Claude on the phone is told (miniapp-CLAUDE, new "Using other apps")

- When this app needs something from another app (its data, an action, an event), another
  Android app's notifications or a saved place, declare it in app.json `uses` under a short
  name, describe it by kind and fields, and use only that name in code and rules. Never write
  another app's id or an Android package name into code, rules or `uses`. Then connect it on
  this phone in `connect.json`.
- Use kinds already in the catalog; otherwise pick from the seed list; invent one only when
  nothing fits. Name only the fields you read, with their types.
- When this app keeps something other apps may want (spending, runs, moods), declare the
  collection with its kind and fields in `collections`; give actions other apps may run a
  `kind`.
- Mark a use `optional` when the app still makes sense without it, and make that part hide with
  a calm line. Everything on home is optional.
- Prefer the app's own rules and `notify` over another app's action; a reminder about this app
  belongs in this app's `rules.json`.
- `NOTES.md` and `rules.json` go with the app when it is shared: write about the code, never
  about the person (no banks, places, names, amounts).
- In a Connect pass: write only `connect.json` of the app being connected, and change the
  person's own apps only to add what a use needs. Reroute when an app here does the job (map
  fields, scale units), pull the offer when nothing here does, build when nothing is offered,
  leave off only optional uses. Never edit the app you are connecting. End with the ready line.
- Inside a received app, "use my other bank" or "use my Habits instead" changes `connect.json`
  only; say so in one line. Only a change to how the app itself works edits its code, and that
  stops updates from the sender: say that before doing it.

## Rejected

- **Pull everything by default.** The receiver ends up with the sender's Budget next to their
  own, two places for the same money. Pulls happen only when nothing here does the job.
- **Hard links plus a rename table on the receiver.** Every app would carry the sender's app ids
  and packages, and an id that exists by chance on the receiver connects to the wrong app.
- **Adapting the received app's code.** It forks and stops updates; a separate code layer on
  top of someone else's code would be a second history to merge on every update.
- **Fuzzy matching in Hatch.** Heuristics guess wrong silently; Hatch matches exactly and the
  receiver's Claude handles everything that needs judgement.
- **Asking the sender what to include.** Sharing is one tap; offers cost the sender nothing
  and are fetched only when needed.
