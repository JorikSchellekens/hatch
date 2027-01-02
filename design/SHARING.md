# Sharing

One page: the words, the defaults, the journeys, and what is enforced where. SPEC 6.5, 6.6 and 6.10 have the
details.

## Two different things

- **What is in it**: the list, the expenses, the chores. People use it together, in a group.
- **The app itself**: how it looks and works. One person made it. Everyone else has a copy.

Changing one never gives a say over the other. In words, everywhere:

| We say | It means |
|---|---|
| can use it | sees what is in it, adds and changes things, can add people |
| can only look | sees it, changes nothing, adds nobody |
| made this / started this | the one person whose changes to the app reach everybody, and who can change or remove people |
| your own version | your copy after you changed it: nobody is asked, and the maker's updates stop |

We do not say editor, viewer, owner, admin, permission or fork.

## Defaults, for every app, with nothing to set up

| You share | They get | Why |
|---|---|---|
| Shopping list, trip, chores ("Add someone") | can use it | A list only you can write in is no shared list. Friends bring friends. |
| The same, to somebody who only follows along | can only look, one tap | Grandparents, a landlord, guests. |
| An app from its menu ("Share") | their own copy, empty, and your updates to the app | What is in your app never goes along by accident. |
| A public link, or a stranger | the same: a copy, locked | Nothing to protect: the link has only the app. |
| Your home screen | a copy to try; yours does not change | A home screen is one person's. |
| Any of these | only you change the app itself | One maker, so an update is always from the person you know. |
| Any of these | anyone can make their own version | It is on their phone. Nobody asks. |

A group link works for 7 days, for whoever has it. The maker, or who sent it, can stop it before that.

## Journeys

**Share.** One button, one sheet, one kind of link. The sheet says one line ("They can see and change what's in Flat 3.
Only you change the app itself.") with one tap to change it. Then Send, or show the code.

**A friend with Hatch.** Tap. "Chores, from Jorik", its icon, what they will be able to do.
- A copy: **Try it**. It opens locked. **Keep it** is in a row of Hatch's own under the app,
  which gets the space above it. Kept, everything entered while trying it stays. Not kept, it goes after a day and
  takes all it saved along. An app that is in a group by then is not taken away.
  The same link again opens the app they have, never a second one.
- A group: **Join**. Joining is keeping: there is nothing to try in somebody else's empty list.

**A friend without Hatch.** The page draws the app's name, icon and sender from the part of the link after `#`, which is
never sent to the site. A link has no screenshot: that would show the sender's own things to anybody with it. The page
says what Hatch is. After **Get Hatch**, its button becomes **Open Chores**. Hatch then asks for its folder and nothing else
(no "What do you want?", no Claude), with "Opens next: Chores" in view, and opens it over home. The link waits in Hatch's
private storage meanwhile (WaitingLink), so closing Hatch halfway loses nothing.

**Your home screen.** The same link. **Try it** swaps it in as one change, and **Go back** is in Changes. A home screen can do
what Hatch can, so its code comes along only from someone in a group with them; from anybody else only the look does.
A picture of it before trying is not built.

**Who is here.** In every app with a group: each person, what they can do, who is here now. The maker taps a person to
see who invited them, and to change or remove them. Joining asks for a name; people without one, or with the same one, are told apart by when they joined.

**Updates.** A change you make to an app reaches everyone who has it, the next time both phones are on; with a server (SPEC 6.10), when theirs is. Their phone says
"Jorik changed Chores", with Undo. **Stop updates** is in the app's menu. **Change it**, there or in the bar inside the app,
asks "Make Chores yours to change it?": with a yes it is your own copy, with what is in it, and Jorik's changes stop.

## What cannot be undone

- **Removing someone** keeps them out of everything new. What they already saw stays on their phone:
  the group is still in the app, to read only, until they remove it.
- **Can only look**, given to somebody who could use it: what they wrote stays, and what they do from then on does not count.
  Every open link of that group stops too, or they could come back with one.
- **Stop sharing** ends the link and the updates. Copies people have stay theirs.
- The maker's phone must be on now and then for any of this to reach the others. A server can hand on what the
  maker's phone did, never do it for them.

## Groups from before this

The maker's phone turns the rules on when it updates. Everybody stays "can use it", as they were, and links that were
sent go on working. A phone on an older Hatch goes on reading and writing; it does not know "can only look", so it takes a
role only after its own update. Invites it sends (`/j/`) open in a new Hatch, and the site's `/j/` page shows them; an older
Hatch cannot open the new kind of invite. Measured with two processes, one on each version: nothing was lost either way.

## Enforced where

| Rule | By | A changed Hatch cannot |
|---|---|---|
| Can only look | every phone's engine drops their writes (`scope.js` apply) | write, invite, let people in |
| Who may change or remove people | the same: only the maker's | promote itself or others |
| What a link gives | written in the group with the link, not in the link's text | join with more than it says |
| Who somebody is | a joining phone signs with its own key | join as somebody else |
| Unproven home screens | hatchd takes `ui.json` and the layout, no code (`sharedHome.mjs`) | run |
| Changes to the app | the maker's key signs each version (Hypercore) | send one |
| Who a link is from | signed by the sender's phone, checked against people in your groups | use a friend's name |
| Apps from others | their own locked React instance (SPEC 13), also while trying | reach the phone or other apps |

Not enforceable: a member can always show others what they see. That is true of a photo of the screen too.

A tried app has its own React instance, files, cache, web logins and secrets from its first open (PER_APP_STORES.md): it is
written down as somebody else's before its folder is there. Keep only takes "being tried" off that record.

A backup holds a way back into each group, as what the person was. Who can use a group has one of their own, made from their
phone's secret; those who can only look share one. Making somebody look ends these too, and the next backup makes a new one.
