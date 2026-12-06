# Contributing

Thanks for looking. Hatch is early and moves fast, so small, focused changes
land best.

- **Bugs and ideas:** open an issue. Say which phone, which build (Settings, or
  the release line "Build N from abc1234"), what you did and what you saw.
- **Pull requests:** against `main`. Run `bun run check` first; it must pass.
  Keep one change per PR and explain why in plain words.
- **Read first:** [SPEC.md](SPEC.md) is the source of truth, and
  [PROGRESS.md](PROGRESS.md) records what is done and what is known to be
  broken. Product words come from [design/VOICE.md](design/VOICE.md) and
  [design/COPY.md](design/COPY.md).
- **The malleability rule:** look-and-feel decisions go in editable code (the
  built-in `home` app and its `ui.json`), not in native code or the kit. Only
  permissions, security, the engine and update/undo are fixed. See SPEC.md
  section 0.
- **House style:** no emojis, no em dashes. Never guess a number: measure it,
  or write that it needs measuring. Use bun on the computer. Pin exact versions
  and commit the lockfile.
- **Security issues:** please do not open a public issue. See
  [SECURITY.md](SECURITY.md).

By contributing you agree that your contribution is licensed under the Apache
License 2.0, like the rest of the project.
