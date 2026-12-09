---
description: Start a tracked change - claim a CHG, create the branch, write the pre-change audit
argument-hint: "<CHG-NNNN | short description of new work>"
---

Start work on: $ARGUMENTS

1. Load and follow the skill `change-lifecycle` (`.agents/skills/change-lifecycle/SKILL.md`), sections 0-3.
2. Run `node scripts/dev-status.mjs check`. If it reports drift or the CHG is `in-progress` on a branch you did not create, stop and tell the user.
3. If `$ARGUMENTS` is an existing `CHG-NNNN`, open its `change.md`; otherwise run `node scripts/dev-status.mjs next-id` and create the entry from the template. Confirm scope with the user if ambiguous.
4. Check `depends_on` are `merged`. Set `status: in-progress` and `branch:` in `change.md`, then `git switch -c <type>/CHG-NNNN-<slug>` from an up-to-date `main`. Never work on a protected branch.
5. Run the skill `pre-change-audit` completely and write `pre-audit.md`. Do not edit source files until it exists. Report the verdict (CONFIRMED / NOT REPRODUCIBLE) and the plan to the user.
