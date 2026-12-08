# Working on Hatch

SPEC.md is the source of truth. PROGRESS.md records what is done, what is next,
known issues and decisions the spec did not cover. Update PROGRESS.md at the end
of every chunk of work.

## Rules for every agent
- Malleability (owner, 2026-12-06): almost everything is malleable. Only the
  permission/grant system, security, the engine and its auth, and update/undo
  are fixed. Everything else, Hatch's own UI included (home, drawer, bar,
  gestures, motion, copy), ships as defaults the owner can change by asking and
  share with other Hatch users. Put look-and-feel decisions in editable code
  (built-in apps such as `home`), not in the APK-only kit or native code. See
  SPEC section 0, "The malleability rule".
- No backward compatibility (owner, 2026-12-08): "we're still super early...
  don't worry about compatibility, design everything to be clean and simple.
- Design authority (owner, 2026-12-08): Claude is lead designer and head engineer. Make design decisions yourself and own their consequences; do not stop for design approval. Still ask before wiping Hatch data, signing in for the owner, granting Android permissions, or publishing personal data.

  you can delete stuff that is outdated or no longer useful." Prefer one clean
  mechanism over keeping old ones alongside; delete superseded code, APIs, docs
  and tests instead of shimming them. If people's apps break because the
  platform no longer holds a promise, Claude fixes them on that phone (the
  after-update "Getting fixed" pass); do not add migration shims for them.
- No emojis in code, docs or commits. No em dashes: use hyphens or colons.
  (Product UI strings come from design/COPY.md; a check mark glyph there is fine.)
- Never guess numbers. If a target (ms, MB, fps) matters, measure it and write
  "needs measuring on the S23" when it cannot be measured here.
- Validate small first: a sub-minute version of a pipeline before the full one.
- JS/TS tooling on the Mac: bun. On the phone (Termux) hatchd uses node/npm.
- Pin exact versions. Lockfile committed.
- Several agents share this checkout. Only `git add` the paths you changed;
  never `git add -A` or `git add .`. Pull --rebase before pushing to main.
- Commit messages end with:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- The repo is public (owner decision 2026-12-06). The release keystore is never committed: CI
  signs from GitHub Actions secrets (SPEC §10); `keystore/` is gitignored.
- Commits in this repo are unsigned (owner, 2026-12-05: "just sign without
  signatures and I can sign them later. don't stop for that"). Repo-local
  config has commit.gpgsign=false. Never stop work for GPG; the owner signs later.
- No pause after a build (owner, 2026-12-05): "you don't need to wait the 30
  minutes after... move on and get cracking". Report each release link and keep
  going; the owner tests when they can. Parallel agents are fine once the core
  loop (A2) exists.
- Parallel agents: each one works in its own git worktree (`git worktree add`),
  rebases on origin/main and pushes with `git push origin HEAD:main`. Prefer CI
  for Gradle builds; before any local Gradle or emulator run, check memory
  (`sysctl vm.swapusage`) and skip if swap is nearly full.
