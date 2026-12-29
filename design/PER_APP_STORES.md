# A store and files of its own for each app

Built, not run on a phone yet (TESTING.md, "Every app its own things"). One rule decides what an app may
reach, and every library that takes a name, a path or an address asks it.

## Who asks

- **An app from someone else** has a React instance of its own. It is made with a `Box` (AppStores.kt): the
  Android context its libraries get. The box knows which app the instance belongs to, so an app cannot say it is
  another, and its files and cache folders are the app's own. This is a wall, in native code.
- **The person's own apps** share one instance, so native code cannot tell them apart. The loader names the app
  (app/src/runtime/ownStores.ts). This keeps two apps with the same names apart; it is order, not a wall.
- **Hatch itself** names no app and keeps its own few values where they were.

## Where things are

| | from someone else | your own |
|---|---|---|
| Secrets | `app/<id>/<name>` in the one encrypted file | the same |
| Databases | `files/stores/<id>/SQLite/` | the same |
| Files | `files/stores/<id>/` | `files/`, shared, as before |
| Cache | `cache/apps/<id>/` | `cache/`, shared, as before |
| Web logins and cookies | a web profile of its own | one for all your apps |

An app someone sent that is unlocked keeps its secrets and databases; its files move to the shared folder where
the name is free.

## May one of your own apps read another's?

Not silently. Secrets and databases are private to each app. Two apps that work together (Claude builds
those) share records: `hatch.data.request`, which asks the person once, in words, and is listed under Permissions,
where it can be taken back. The shared folder for files stays, because that is where they hand each other files today.

## How a name or an address reaches native code

One rule for files (PrivateFiles.kt) and one that turns whatever a library is handed into files
(Addresses.kt: every scheme, `%` spelling, `..`, links, content addresses). Where it is asked:

| Way in | Where |
|---|---|
| Every argument and view property of an Expo library: expo-image, video, audio, font, asset, sharing, mail, notifications, printing a file, media library | `AnyType.convert` in expo-modules-core, before the library sees it |
| Expo's file libraries, uploads and downloads | FilePermissionService |
| Image, its size and prefetch; fetch and XMLHttpRequest, uploads alone and in a form; blobs | ReactDoors.kt, around React Native's own package |
| WebView: address, page that says where it is from, files and content it loads, camera, microphone, place, cookies, downloads | patch of react-native-webview |
| Pictures in react-native-svg, Skia (and its video), the slider, screens' tab icons, textures in expo-gl | a patch in each, at the line that opens the address |
| A page that is printed | patch of expo-print |
| SQLite: open, import, delete, back up; `ATTACH`, `VACUUM INTO`, extensions | patch of expo-sqlite, in Kotlin and in SQLite's own authorizer |
| Secrets | patch of expo-secure-store |
| Cookies of fetch, XMLHttpRequest, WebSocket and expo/fetch | the app's own web profile |
| Files in the records (`files.uri`) | open to read for the app they belong to, and one the person allowed |
| Files shared to an app | `cache/share-in/<id>/`, that app only |
| Another Android app's content addresses | what the person picked for this app, or the permission for it |
| Expo's second web view (@expo/dom-webview) | left out of the app: nothing used it |
| Workers | apps from someone else have none until unlocked: a worker is a program with the file access Hatch has |
| Shared preferences, clipboard | no library takes a preferences name; reading what was copied has its own question |

Nothing is allowed until the rule is set, which happens before any JavaScript starts. A library whose names the
patches or ReactDoors reach for changes: gates.test.ts fails, or the build stops.

## The move, once

Before this, every app's secrets were in one list and every app's databases in one folder, by the names apps chose.
Nobody wrote down whose is whose, so (StoreMove.kt):

1. If only one app that was ever on this phone can have used the library, everything is that app's. An app that is
   gone, or whose code cannot be read, counts as one that can have.
2. Else each of your own apps whose code has the name written out gets a **copy**. Two apps with the same name both
   get one: they both read and wrote it before, so neither learns anything new.
3. Else, when one of your own apps that was there at the update asks for the exact name, it gets its copy then.
   Once: what it deletes stays deleted.
4. An app from someone else gets nothing by 2 or 3. It starts empty and has to be signed in again.

The old ones stay, out of every app's reach (secrets under `old/<name>`), so nothing is lost by a wrong guess. Hatch may stop at
any point: each step writes beside, then renames, and what was done is written down after it is on the disk. The next
start goes on. StoreMoveTest stops it at every step and compares the result.

The secure store's values are moved without being decrypted, so one that asks for a fingerprint still does.

## Backup and restore

A backup holds `files/stores`, and `files/SQLite` as long as it is there, never secrets. A backup from before the move
is moved after it is put back, by the same rules; the secrets this phone kept are not decided about again. Apps from
other people sign in again after a restore, because one with the same id may be another app.
A new app from someone else never gets an id any app has had on this phone.

## When an app goes

Removed from home, an app keeps all of this, so Bring back has it. An app that was tried and not kept leaves nothing:
`AppStores.forget` takes its files, databases, cache, secrets, web logins and answers. Android lets go of web logins that a
page has used only after Hatch starts again; until then the app counts as tried, and the next time takes the rest.

## What it costs (on the Mac; the S23 needs measuring)

- Short text as an argument: about 1 microsecond. A file address: about 0.2 ms. A 1 MB picture as text: 4 to 8 microseconds.
- The move: 0.5 to 0.9 s once for 30 apps, 10 databases of 1 MB and 20 secrets, on a thread of its own at low priority.
  An app that asks for a secret or database first waits for it. Every start after: 0.3 to 1.8 ms on that thread.
- An app that uses neither library pays only for the check of its arguments.
