# Maintainers ("golden users"): changes that reach everyone

Owner decisions, 2026-12-10. Design only: nothing here is built yet.

## The problem

Good fixes made on one phone (for example the bar's app search) only reach other phones
if someone copies them into the repo by hand. The owner wants trusted people's fixes to
reach every Hatch, and app authors to have the same power over their own apps.

## One system for every app

Hatch's own apps (home, Automations, the shipped apps) are apps like any other. They are
published by "Hatch", and the owner is their author. The same rules apply to every app
that someone shares:

- The **author** has full say. The author's phone holds the app's author key.
- The author can name **maintainers** ("golden users"). Their proposed changes go to the
  author, who accepts or declines them.
- **Followers** are the phones that have the app. They take accepted versions only.

The experience is the same everywhere: a notification, a review screen, Accept or Decline.

## Identity: a phone's key

There are no accounts. Each phone already has a key pair (used by groups and pairing).
That key is the person's Hatch ID.

- "Share my Hatch ID" shows it as a link and a QR code (the short device code that
  `packages/bare/src/link.js` already makes).
- More than one phone per person: later.

## Naming maintainers

The maintainer list of an app is signed by the author key. Every follower checks it
without asking anyone.

- **Add by ID:** the author adds a Hatch ID from a link or QR code.
- **Maintainer invite:** a special share link, signed by the author. The first phone that
  accepts it becomes a maintainer. Defaults (not yet confirmed by the owner): one use,
  expires after 48 hours. Both screens say so clearly: "This makes Sam a maintainer of
  Chores. Anyone with this link can claim it once."
- **Remove:** a signed update to the list. Changes accepted earlier stay unless the
  author rolls them back.

## A maintainer proposes a change

1. **Only when asked.** The person asks for it in their own words ("send this to
   everyone"). Claude may suggest it once, but never sends on its own. This also stops a
   hostile notification or web page from talking Claude into publishing.
2. **Lift the change, not the phone.** A person's copy of an app holds their life (names,
   places, their own changes). Claude takes the clean published version of the app,
   applies only the general fix to it (from the request and the change it made), and runs
   the app's self-test and a render check on that clean copy.
3. **Confirm.** The person sees what will be sent: "This sends: the bar finds apps by
   first letters and typos. Nothing from your home screen is sent." Send or Cancel.
4. **Send.** The proposal goes to the author, signed by the maintainer's key: the request
   words, Claude's summary, the change, the self-test result, and before and after
   pictures.

## The author decides

- A notification on the author's phone opens a review screen: the request, the summary,
  the pictures, the test result, and the code changes (folded away).
- **Accept** signs the new version with the author key. **Decline** drops it, with an
  optional reason that goes back to the maintainer.

## Cooling-off, then everyone

- An accepted version goes first to the **next** channel: maintainers' phones, and anyone
  who chose "next".
- After a cooling-off period (48 hours) with no rollback, it goes to everyone. The author
  can promote it sooner, or roll it back.

## On each phone

- The existing after-update pass applies the new version. The person's own changes to
  that app are kept, and a clash is fixed for that person (as with Hatch updates today).
- Permissions still ask. A new version that wants the calendar or another app's data asks
  the phone's owner first. An update never gains access quietly.
- Every version is kept, so Undo works as it does for any change.
- Only app code changes this way, and it runs in Hatch's sandbox. The APK, the engine and
  native code never change through this path. They change only through normal commits to
  the repo.

## Keeping the author key safe

Losing the author key means nobody can publish that app again.

- **Default: the phone's Google backup.** The key is kept in Hatch's own files, which go
  into Android's backup to the person's Google account. The person gets it back by
  restoring their account. (A key inside the hardware keystore cannot be backed up, so the
  author key is not kept there.)
- **If backup is off:** a clear, skippable screen. "Save your app key" with Copy and
  "Save to password manager". Plain words: you can skip this, and you can get to it again
  later in settings. If you are not a technical person, don't worry about it too much.
- Needs measuring on the phone: whether Hatch's files are in the Google backup today
  (`allowBackup` and backup rules), and how restore behaves.

## Hosting: a blind node for Hatch apps

- **Blind peer:** a node on apps-box (the box that already deploys the website) keeps
  encrypted copies of the Hatch apps' shares and serves them. It cannot read them. Phones
  fetch updates even when no maintainer is online. This uses Holepunch `blind-peering`,
  which SPEC.md already plans as "always-on mirror: later", and the engine's unwired
  `blindPeers` option.
- **Committer:** a separate process on the same box. It is a follower of the Hatch apps
  share only, so it can read the Hatch apps and nothing else that the blind peer holds.

## Fresh installs are up to date

The APK bakes in the Hatch apps from `apps-default/` when CI builds it, so accepted
versions must land there.

- **Into main after the cooling-off:** the committer writes each version that passed the
  cooling-off into `apps-default/` and pushes straight to main. CI then builds the APK and
  publishes the "latest" release, as today.
- **Only the Hatch apps:** the committer may change `apps-default/` and nothing else in
  the repo. Three checks, each enough on its own:
  1. The committer itself only writes under `apps-default/`, and only content whose author
     signature it has checked.
  2. Its GitHub token is a fine-grained token for this one repo, with contents write only.
  3. A required CI check fails any push by the committer's identity that touches a path
     outside `apps-default/`. If GitHub's push rules with path limits are available on
     this plan, they are used as well (to check).
- **Catch-up on first start:** a fresh install follows the Hatch apps share and takes any
  newer accepted versions, so even an older APK is current soon after its first start.

## Build plan (in order; each step works on its own)

1. **App author keys and signed versions** for shared apps. A follower takes only versions
   signed by the author key.
2. **Maintainer lists:** add by Hatch ID, remove, and "Share my Hatch ID" (link and QR).
3. **Proposals:** the "send to everyone" flow on the maintainer's phone (lift the change,
   test, confirm, send), and the review notification and screen on the author's phone.
4. **Channels:** next and everyone, with the cooling-off and rollback.
5. **Hatch apps as a published app:** the owner's phone becomes their author, and phones
   follow the Hatch apps share and catch up on first start.
6. **Key backup:** Google backup, and the save-your-key screen.
7. **apps-box:** the blind peer and the committer, the path-limited token, and the
   required CI check.
8. **Maintainer invites** (single-use links).

First real use: the bar and app-search fixes on the owner's phone. Until step 5 exists,
they are lifted into `apps-default/` by hand, following steps 2 to 4 of "A maintainer
proposes a change" as a dry run.
