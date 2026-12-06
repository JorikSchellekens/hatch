# Tip Splitter

- Purpose: split a dinner bill plus tip between friends.
- One screen: big "Each person pays" card on top, then bill amount, tip % (10/15/18/20/25), people stepper (1-50), and a "Round up each share" switch.
- App bar refresh button = Start over (clears bill, people back to 2; keeps tip and round-up choice).
- No currency symbol; amounts shown with 2 decimals in the phone's number format.
- No actions: it's a calculator, nothing quick to log.
- Saved keys (useShared): `bill` (number|null), `tip` ('10'|'15'|'18'|'20'|'25'), `people` (number), `roundUp` (boolean).
