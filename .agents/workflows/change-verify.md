---
description: Run post-change verification for the current branch and write post-audit.md
argument-hint: "[CHG-NNNN] (defaults to the CHG of the current branch)"
---

Verify the current change: $ARGUMENTS

1. Identify the CHG from the branch name `<type>/CHG-NNNN-<slug>` (or `$ARGUMENTS`).
2. Follow the skill `post-change-verification`: `npm run dev:verify`, regression test red->green evidence, diff-scope check, and the `tenant-isolation-review` / `integration-safety` checklists where they apply.
3. Write `.dev/changes/CHG-NNNN-*/post-audit.md` from the template with real evidence. State anything skipped or failing plainly.
4. Do not commit failing work to hide it; fix or report.
