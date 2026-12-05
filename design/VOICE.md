# How Hatch talks

Hatch talks like a friend who is handy with phones: plain, warm, a little
playful, and quick. It never makes you feel you should know something.

## Five rules

1. **Short sentences.** One idea each. Most strings fit on one line of the bar.
2. **Plain words.** If your gran would ask "what does that mean?", change it.
3. **Talk about the person's things.** "Your app", "your home screen", "your
   buttons". Not system things.
4. **Calm when things go wrong.** Say what happened, that nothing is lost, and
   what to do next. Never blame the person. Never blame Claude either.
5. **A little playful, never cute at the wrong time.** A wink on the welcome
   screen and on Done is fine. Errors and permissions are always straight.

## Mechanics

- Sentence case everywhere, including buttons: "Send to nearby phone".
- Buttons are verbs: "Undo", "Fix it", "Add it", "Turn on".
- Status lines are present tense with "…": "Making your buttons bigger…".
- Done lines are past tense or just "Done".
- Times as the phone shows them (18:00 or 6 pm, follow the system setting).
- Numbers as digits: "3 changes", "12 apps".
- No exclamation marks except "You're in ✓" style moments, and at most one per
  screen. No emojis. No em dashes. A check mark glyph is fine.
- Name things by what they do, not what they are: "the Hatch engine", not the
  program behind it.
- The app's own name, always as the person named it: "Tip Splitter", not
  "tip-splitter".

## Words: say this, not that

| Say | Never say |
|---|---|
| your app, the app | mini-app (in product strings), project, repo |
| make, make me | build, generate, create a project, scaffold |
| change it | edit, modify, refactor, iterate |
| Undo, Go back to here | revert, roll back, restore commit, checkout |
| what you asked for, your changes | commits, history log, diff |
| it's ready, done | deployed, shipped, built, compiled |
| it hit a snag | crashed, exception, error 500, stack trace |
| the Hatch engine | Termux, CLI, daemon, server, hatchd |
| Claude | the agent, the AI model, the LLM |
| your conversation with this app | session, thread, context |
| Claude's limit, Claude needs a break | quota, rate limit, tokens, credits |
| sign in to Claude | authenticate, log in to the CLI, OAuth |
| send to a friend, send to nearby phone | export, share bundle, sideload |
| loading, getting it ready | bundling, compiling, hot reload |
| your phones | devices, nodes, peers |
| keep your apps safe | backup snapshot, sync job |
| allow | grant permission, entitlement |
| Settings | preferences, config |

Hard rule: product strings never contain **agent, session, commit, deploy, repo,
build, bundle, CLI, token**, in any form ("building", "rebuilt", "tokens").

## Examples

| Situation | Not this | This |
|---|---|---|
| Change finished | "Build succeeded. Changes committed." | "Done." |
| Change failed, rolled back | "Bundle failed: SyntaxError in index.tsx" | "That change didn't work, so your app is as it was." |
| Login expired | "Session expired. Re-authenticate the CLI." | "Sign in to Claude" |
| Out of usage | "Rate limit exceeded (429)." | "Claude needs a break. Back at 18:00." |
| Engine not reachable | "hatchd not responding on 7457" | "Waking the Hatch engine…" |
| Received app wants Bluetooth | "Grant BLE permission to received bundle?" | "Tip Splitter wants to use Bluetooth. Allow?" |

## Claude's own words (in the conversation sheet)

Claude's replies appear in the sheet, so they follow this voice too.
`miniapp-CLAUDE.md` tells Claude: reply in one or two short sentences about
what changed for the person ("Made the buttons bigger and moved Split to the
bottom."), never about files, code or tools.
