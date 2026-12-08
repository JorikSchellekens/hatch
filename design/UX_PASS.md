# UX pass: talking to Hatch (2026-12-08)

One pass over every place a person talks to Claude through Hatch. Two people to
design for:

- **Low attention:** glances, talks, looks away. Needs one obvious thing to do,
  short plain words, and nothing to manage. Must never lose what they said.
- **Power user:** wants to go back to earlier conversations, see what happened
  in a turn and why it failed, and see every change, as far back as the phone
  keeps it.

Line numbers are from commit 5e49b31.

## Audit

### The bar (app/src/bar/HatchBar.tsx)

What works: one shape for every state; hold to talk with a visible countdown
before sending; tap while Working opens the live sheet; Undo in the pill with an
honest drain line.

Problems:

1. **Voice stops the moment you tap.** Typing has only a send arrow
   (HatchBar.tsx:1085). INTERACTION 4.3 asked for a mic in the trail; it never
   shipped. Once the keyboard is up, the only way back to voice is to close it.
2. **A failed request loses the words.** Error dismisses itself after 2 to 4 s
   (HatchBar.tsx:465-470) and the error pill has no press (1173: only needs and
   note get one). The person has to remember and retype or say it again.
3. **Sign in loses the request.** "Sign in to Claude" dismisses the turn, then
   signs in (HatchBar.tsx:556-559). After sign-in nothing happens; the person
   has to ask again. The same with a usage limit: the words are gone
   (HatchBar.tsx:1279-1282, and hatchd answers `needs` before writing any chat
   line, engine.mjs:319-321).
4. **Every failure reads "Couldn't reach Claude".** Any exception in a turn
   becomes `S.couldntReach` (engine.mjs:632), including ones that have nothing
   to do with the network.

### The conversation sheet (app/src/bar/Sheet.tsx)

What works: opens at the newest turn and follows it; live steps with Stop; one
Claude session per conversation, so an earlier one can be picked up again.

Problems:

5. **No voice in the reply box** (Sheet.tsx:573-589). The owner wants voice at
   all times.
6. **Tapping a picture reverts the app.** The small picture on the rail calls
   Go back (Sheet.tsx:685-700). A person who taps it to look closer gets their
   app put back. It can be undone, but nothing on the picture says it does that.
7. **A failed turn says only "That didn't work."** (Sheet.tsx:475). The chat line
   has the reason (engine.mjs:479, 630), but the sheet never shows it, and there
   is no way to try again from where you are.
8. **The header is crowded.** Title, a forum icon, "History" and "New
   conversation" share one row (Sheet.tsx:528-546); long app names get cut. The
   button says "History", the page it opens says "Changes" (strings.ts:52-53).
9. **"Start fresh?" says something no longer true.** Its body says Claude
   "forgets this conversation" (strings.ts:16). Since 5e49b31 every conversation
   stays in Conversations and can be carried on. The confirm step guards against
   a loss that does not happen.
10. **Forget everything is hidden inside New conversation's dialog**
    (Sheet.tsx:611-617). A power user looking for "make Claude forget" will not
    look there; a low-attention user tapping New conversation is offered a wipe.
11. **Home's older conversations are out of reach.** Home lists 7 days, 30 at
    most (apps.mjs:291-313). An app's own list shows all of its conversations,
    but home's own conversations (the Hatch agent) have no such list.
12. **Replies cannot be copied** (RichAnswer, Sheet.tsx:962-983: plain Text).

### Notifications, limits and first run

13. Ready / needs you / overnight notifications already say what happened and
    open the right place (appStatus.mjs:281-287, COPY.md section 8). No change.
14. The tour teaches Undo but never says where every change and conversation
    live (onboarding/strings.ts:168). "Swipe up on the bar" is found by accident.

### Storage

15. `chat.jsonl` grows without a limit; reads take the last 20000 lines
    (apps.mjs:145, 200). Turn steps are one line each. How big it gets after a
    month of real use needs measuring on the S23 before choosing a cap. Nothing
    is pruned in this pass (never lose the person's data).

## Plan (highest impact first)

1. **Voice everywhere.** A mic in every text field Hatch owns: the bar's typing
   field and the sheet's reply box. Tap the mic: your words appear in the field
   as you talk; tap again (or anywhere) to stop, then send. Hold the mic: talk,
   let go, and it sends after the same short countdown as the bar. Uses the same
   recognizer (modules/hatch-voice) through useSpeech. (Problems 1, 5.)
2. **Never lose what was said.** A request that fails, hits a limit or needs
   sign-in keeps its words. Tap the red or amber pill, or simply tap the bar
   within 10 minutes, and the words are back in the field. After signing in, the
   request goes through by itself. (Problems 2, 3.)
3. **Failed turns say why, with Try again.** hatchd tags each failure (checks
   failed, usage limit, sign-in, couldn't reach); the sheet shows one plain line
   and a Try again button that sends the same words in the same conversation.
   The raw reason is under the turn's details, for power users. (Problems 4, 7.)
4. **Pictures show, they do not revert.** Tapping a turn's picture opens Changes
   at that change (before and after). Go back stays a labelled button. (6.)
5. **A calmer header, honest New conversation.** Three icon buttons
   (Conversations, Changes, New conversation). New conversation starts at once,
   no dialog, with a one-line note that the last one is in Conversations. Forget
   everything moves to the bottom of the app's Conversations list. (8, 9, 10.)
6. **Older conversations on home.** "Older conversations" at the end of home's
   list shows every conversation the phone keeps (up to 200). (11.)
7. **Small things.** Replies can be selected and copied; the reply box says
   "Reply" only when there is something to reply to; the tour says where every
   change lives. (12, 14.)

Left out on purpose:

- Claude's own speech endpoint: it would need hatchd to handle the owner's
  claude.ai token, which Anthropic's terms forbid. Android's recognizer stays.
- A chat.jsonl cap: needs a measured size first (problem 15).
- Search across conversations: useful for power users, but it needs an index in
  hatchd and a search field in the sheet; worth its own pass once there are
  enough conversations to need it.
