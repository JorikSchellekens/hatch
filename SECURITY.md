# Security

## Reporting a problem

Please report security problems privately, not in a public issue: use
GitHub's "Report a vulnerability" button on the Security tab of this repo
(private vulnerability reporting). Include the build ("Build N from abc1234"),
the phone, and steps to reproduce. We will reply as soon as we can and credit
you in the fix unless you ask us not to.

## What is in scope

The parts of Hatch that are meant to be fixed and trusted:

- the permission system: per-app, per-kind asks for phone data and hardware,
  and the native checks behind them (`modules/hatch-core`, `modules/hatch-personal`);
- the sandbox for apps received from other people: one React instance each,
  locked capabilities, the shell never allowed (SPEC.md section 13);
- the checks on received `.hatch` packages (safe paths, size limits, the built
  bundle), including a received home screen;
- the engine (`hatchd`) and its local connection: token auth on
  `ws://127.0.0.1`, and the Claude sign-in it holds;
- update and undo: anything that lets a change escape Undo, Go back or safe mode.

## Known limits

- Your own apps share one runtime and are trusted: an app you made can, in
  principle, reach another of your own apps. Hardening that is out of scope
  for now (SPEC.md section 1).
- For received apps, some Expo libraries (location, camera, audio, contacts,
  calendar, files, media) are gated in JavaScript before the bundle runs, not
  natively. A bundle that reaches the native module registry directly could
  get past that. This is listed in PROGRESS.md under "Known issues".
- Builds are sideloaded from GitHub releases. Check the SHA-256 shown on the
  download page against the file you installed.
