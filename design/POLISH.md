# Polish

Hatch should feel like a good tool in the hand: it answers the moment you touch it, says
one thing at a time, and never makes you wonder what just happened. Premium comes from
restraint, precision and speed, not from decoration.

Hatch is meant to be changed by its owner. So polish goes into the tokens and the kit first,
then motion, then single screens: an app Claude writes tomorrow should inherit it.

## Principles that decide arguments

1. **Answer the finger first.** Something changes on touch-down, the action happens on lift, work
   catches up after. [Apple, WWDC 2018/803](https://developer.apple.com/videos/play/wwdc2018/803/)
2. **Weight before size, space before lines.** Few type steps; weight and spacing carry order.
   Seen in [Uber Base tokens](https://github.com/uber/baseweb/tree/main/src/themes/shared). *Our opinion* as a rule.
3. **Structure is felt, not seen.** Remove a panel, border or heading if the layout still reads. *Opinion, after Linear.*
4. **One accent, one main action.** Red only when something is lost or stuck.
5. **Readable on anything.** Ink follows what is under it: theme on surfaces, wallpaper on home.
6. **Motion explains, then gets out of the way.** Interruptible, no bounce unless a flick caused it,
   none on things done a hundred times a day. [Apple HIG, Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
7. **Undo before "Are you sure?".** Ask first only for what cannot be taken back, with the verb on the button.
8. **Say what happened and what to do next,** beside where it happened. No blame, no codes.
   [Apple HIG, Writing](https://developer.apple.com/design/human-interface-guidelines/writing)
9. **Rare states are the product too.** Offline, signed out, zero, hundreds, very long names.
10. **Lighter each time.** Polish that adds memory, bundle or idle work needs a measurement and a reason.

## Bars

| What | Bar | From |
|---|---|---|
| Touch target | 48 x 48 dp, 8 dp apart | [Android](https://support.google.com/accessibility/android/answer/7101858) |
| Text contrast | 4.5:1; large text, icons and controls 3:1 | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| Large text | works at 200 %; stack before cutting | Android 14, Apple HIG |
| Type and space | only the roles and steps in `tokens.ts` | ours |
| Motion | 150 / 300 / 500 ms or a token spring; nothing over 500 ms except waiting | tokens |
| First response | under 100 ms; over 1 s say what is happening; over 10 s show progress and Stop | [NN/g](https://www.nngroup.com/articles/response-times-3-important-limits/) |
| Frame | 8 ms at 120 Hz, 16 ms at 60 Hz | Android |
| Start | cold 500, warm 200, hot 150 ms | Android |
| Bundles | no growth without a reason in PROGRESS.md | ours |

Response, frame and start times are goals: none has been measured on a phone in this pass.

## What we stop doing

- White text on whatever wallpaper there is; dark text on see-through light glass.
- Panels behind things that already line up, and headings over one item.
- Fading a whole screen to make its background see-through: the words fade too.
- Fixed colours, font sizes and letter spacing in screens.
- Uppercase, tracked labels. "09:00 PM".
- Words cut in the middle, and empty results that say nothing.

## Detail checklist

Hold every screen and state against this, in light and dark.

- [ ] **Touch:** pressed state on touch-down; disabled looks disabled and says why; 48 dp.
- [ ] **Gestures:** follow the finger 1:1, can be caught and reversed midway, have a tap equivalent.
- [ ] **Between taps:** no jump from loading to loaded, no spinner flash, nothing moves under a finger.
- [ ] **Keyboard:** focus where expected, the field and its button stay visible, Back closes it first.
- [ ] **Text:** token roles; long names, 7-digit numbers and 200 % text do not clip or overlap.
- [ ] **Alignment:** shared left edge, icons optically centred, equal gaps from the steps.
- [ ] **Contrast:** measured, on the palest and darkest background it can have; status bar too.
- [ ] **Haptics:** one per result, matching it; none for scrolling or typing.
- [ ] **Motion:** interrupt it; then again with reduced motion on.
- [ ] **One hand:** the main action is in the lower half.
- [ ] **Errors:** say the fix, keep what was typed, offer the next step.
- [ ] **Amounts:** zero, one, hundreds.
- [ ] **Rare:** offline, sign-in expired, Claude's limit, fixing, rescue, engine starting.
- [ ] **Screen reader:** every control has a name and a role; order follows the eye.
- [ ] **Weight:** no new idle work, layers or images.

## Work list

Everything below was seen as pictures and frame strips from a browser, not on a phone.

Done: home, drawer, search, folders, the bar and its sheet, and how they move; first run, sign-in and setup; recovery,
safe home and Getting fixed; Home settings and Changes; Automations, Swapshop and the group examples with zero, some and
long content; kit controls at rest, off, wrong and at 130 % text; the bubble; wording of notices and permission questions.

Open:

1. On a phone: TESTING.md "Design polish". Frame, response and start times, haptics, reduced motion, 200 % text, TalkBack.
2. Permission, share and join questions are Android's own dialogs. Their words were read, their look is the phone's.
3. The widget picker and Android app copies need real widgets and apps to be seen.
