# Sending an app to a group, inside Hatch (design note, not built)

Status: proposal (2026-12-10). The overall sharing spec is being revised in
design/GOLDEN.md on another branch; fold this into it there.

## Problem

Sending an app today means a link: Share puts it in the share sheet, and
`hatch.share.link(appId)` hands an app the string. People in a Hatch group
are already connected phone to phone, so a link they must copy, paste or tap
is a detour. The owner wants "send Chores to the Flat group" to be one call,
with the normal "Sam shared Chores. Add it?" on each member's phone.

## API

```ts
hatch.share.toGroup(appId: string, groupId: string): Promise<'sent' | 'failed'>;
```

- Same grant as `share.link` ("shareLinks": "X wants to share your apps as
  links. Allow?"), asked once per app. Received apps never get it.
- Any member may send, not only the group's creator.
- Home's app menu gets "Send to a group" through the same call.

## How it works

1. Sender: `SharedApps.publish(direct = true)` serves the app on its link,
   exactly like `share.link`.
2. Sender appends an `offer` record to the group scope:
   `{t: 'offer', appId, link, name, version, from: <member>, at}`. This is new
   in packages/bare (engine.js + route.js: `offerApp(groupId, {...})`, event
   `{type: 'offer', group, offer}`).
3. Each member's Hatch (SharedApps.hook already listens for group events)
   gets `offer`. If the app is not on this phone, Hatch posts a notification
   "Sam shared Chores. Add it?" (the sender name is trusted: it is a group
   member). A tap opens ShareLinkActivity with the link, so the dialog, the
   fetch, the locked install and following the link are the existing flow.
   Nothing installs without that tap.
4. Phones that are offline see the offer when they catch up. An offer older
   than 14 days is not notified (number to be tuned on phones).
5. "Not now" records the answer locally per offer, so it is not asked again.
   Stop sharing on the sender ends the link; later taps say "They stopped
   sharing this app."

## Why not in this branch

It needs a new record type and event in packages/bare (another agent is
changing that package now) and a notification path on the receiver. Until
then an app can do the same with what exists: the sender puts
`await hatch.share.link(id)` in group data, and the receiver's app calls
`hatch.device.openUrl(link)`, which opens Hatch's own "Add it?" dialog.
