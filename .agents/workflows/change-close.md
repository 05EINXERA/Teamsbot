---
description: Finish a change - commit, sync tracker/changelog/docs, run the drift check, write handoff
argument-hint: "[CHG-NNNN]"
---

Close out the change: $ARGUMENTS

1. Confirm `post-audit.md` exists and gates were green (run `/change-verify` first if not).
2. Commit remaining work in small logical Conventional Commits with `Refs: CHG-NNNN` (hooks enforce format). Do not push, open a PR, or merge unless the user explicitly asks.
3. Follow the skill `tracking-and-handoff`: update `change.md` (`status: committed`, `commits:`), changelog, findings register, and every discovery doc made stale. Prepare PR notes in `change.md`.
4. `node scripts/dev-status.mjs index && node scripts/dev-status.mjs check` must report no drift.
5. If more work remains, write a handoff note in `.dev/sessions/`. Summarise to the user: what changed, evidence, what needs their decision (push/PR/merge).
