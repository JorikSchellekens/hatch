# Tip Splitter

## Product
1. Who and when: at the dinner table with friends, the bill just came, phone in one hand.
2. The one main job: say how much each person pays, tip included.
3. At a glance: "Each pays" amount, big, in the Hero, with total and tip under it.
4. First run: Hero reads "Ready when the bill comes / Add the bill" with a short how-to; tip 18 %, 4 people already set; Share is disabled until there is a bill.

## Decisions
- One screen: Hero (each pays + little row of people avatars), one Card with Bill (plain decimal field, no steppers), Tip (15/18/20/Other; 10% or anything else via Other), People stepper (count in display), Round up switch; then one filled "Share the split" button (shares a text summary to the group chat).
- AppBar "Start over" (restart icon) clears the bill only; tip, people and round-up stay.
- Round up: each share rounded up to a whole unit, caption shows the real total and effective tip %.
- Currency from the phone's locale (expo-localization + Intl), falls back to $.
- Icon: a plate with one slice pulled out; color #2E8B57; Material symbol "restaurant".

## Actions
- `split` (bill, people): "split 80 between 4". Uses saved tip % and round-up, answers "Each pays $X with N% tip", also loads bill/people into the app; undo restores the previous bill/people.

## Data (useStore, this phone; same keys read by the action via hatch.store)
- `bill` number|null, `people` number (1..50), `tip` number (percent), `tipOther` boolean, `roundUp` boolean.
- No collections: nothing here is a life log.
