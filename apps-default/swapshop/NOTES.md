# Swapshop

## Product
1. **Who and when.** Friends who each make Hatch apps, on the sofa or in a group chat, wanting
   to see what the others made and try it.
2. **The one job and the answer.** Get your friends' apps. The opening shop says, big, how many
   apps on friends' planks are new to you ("3 apps to try").
3. **The signature.** A shop: a striped awning, and one plank per person with their apps
   standing on it, names on the plank's front edge like shelf labels. An app you put up drops
   onto your plank and settles; a "Get" tag turns into a check once you have it.
4. **First run.** The awning and an empty plank with dashed spots, one line on how it works,
   and a name field to open the first shop. A shop with only you shows dashed spots for your
   friends' planks and Add a friend.

## How it works
- One group per shop (`handles.invite`). Add a friend = the kit's InviteButton (QR + link).
- Each person picks which of their apps go up (opt-in per app). Built-in apps count as theirs.
  Apps from other people and Swapshop itself cannot go up.
- Putting up: `hatch.share.link(appId)` (Hatch asks once: "shareLinks"), then a record.
  Getting: `hatch.device.openUrl(link)` opens Hatch's own "Add it?"; nothing installs silently.
- "Got it" is by link identity: the link's id (after /a/) matches `shareId` of an app on this
  phone (miniApps.list). Never by name. `miniAppsChanged` says when to look again; no polling.
- The shop is one flat list (logic.ts shopRows): only the rows on screen are drawn.
- Your own records follow your apps: renamed, recoloured or new icon updates the record; an app
  you deleted comes down.
- Android Back: chooser -> shop -> list of shops (kit `useBack`).
- Sending inside Hatch (design/SHARE_TO_GROUP.md): when `hatch.share.toGroup` lands, call it in
  `share.ts` putUp after the record is written. The plank stays the place to browse.

## Data
- `shelf` (group): id `${owner}_${app}`, {app, name, color, icon, link, owner, stamp}.
  `icon` is a data:image/png URI (144 px, 96 px if over 24,000 base64 chars), or null.
  Only records whose id, `by` and `owner` agree and whose link is a Hatch share link show.

## Open
- Icon size per record: logged as "icon <id> <px> <chars>"; needs measuring on the S23.
