# Nearby Chat

Example for hatch.nearby (SPEC 7) and background mode (SPEC 8).

- Both phones advertise and discover `dev.hatch.example.chat`. The advertised
  name is `<phone name>|<random tag>`; of two phones, only the one with the
  smaller tag connects, so they never connect to each other twice.
- Messages are JSON `{ from, text, at }` sent as UTF-8 bytes to every connected
  phone. Each message is a record in the app's personal records (useData),
  so it is on the owner's other devices too; the newest 200 are shown (useList).
- `background: true`: Hatch keeps the app running while the screen is off.
  When a message arrives while the app is not on screen, it shows a
  notification. JS timers pause in the background, so the app uses none for
  receiving.
