---
name: change-lifecycle
description: "Use for ANY code, config, schema or doc change in this repository (bug fix, security fix, feature, refactor, chore). Defines the mandatory end-to-end flow: intake -> tracker entry -> branch -> pre-change audit -> implement -> post-change verification -> local commits -> tracking sync -> handoff. Load first, before touching files; it routes to the other project skills."
metadata:
  owner: project
  version: "1.0.0"
---

# Change lifecycle (Office Manager / Teamsbot)

Goal: every change is isolated on its own branch, audited before and after, committed in small reviewable steps, and recorded so that **the tracker always matches git**. Rules are in `AGENTS.md`; this skill is the procedure.

## 0. Orient (2 minutes)
1. `git status --short` and `git branch --show-current`. You must end up on a feature branch, never `main`.
2. `node scripts/dev-status.mjs check` — read any drift report. Resolve or report drift before starting new work.
3. Read `.dev/changes/INDEX.md` (what exists, what is in flight) and, if your change maps to an audit finding, its row in `.dev/audits/2026-12-09-initial/findings.md`.
4. Read the discovery docs relevant to the area (`.dev/discovery/05-api-reference.md`, `03-roles-and-access.md`, `07/08-*-integration.md`, ...). Treat them as claims; verify in code.

## 1. Intake and tracker entry
- Existing proposal? Open its `change.md`, set `status: ready`.
- New work? `node scripts/dev-status.mjs next-id`, copy `templates/change.md` into `.dev/changes/CHG-NNNN-<slug>/change.md`, fill frontmatter (`type`, `priority`, `findings`, `depends_on`) and scope.
- **Scope discipline:** one logical change per CHG. If you discover an unrelated bug, add it as a new `proposed` CHG (or finding) and keep going on the original scope.
- Check `depends_on`: dependencies must be `merged` (or you must be explicitly told to stack branches).

## 2. Branch
```
git fetch origin
git switch main
git log --oneline main..origin/main      # verify local main has the latest merged PR commits
git pull --ff-only                      # if offline/fetch fails, stop or note it in pre-audit.md
git switch -c <type>/CHG-NNNN-<slug>
```
Always check `origin/main` before branching so new work starts from the latest merged PR commit. Only skip `git fetch`/`git pull` if the environment is actually offline (and record that in `pre-audit.md`).
Types: `feat fix security refactor perf test docs chore`. Set `change.md` -> `branch:`, `base_sha:` (output of `git rev-parse HEAD`), `status: in-progress`.
Never stack on another unmerged feature branch unless the user said so; record it in `depends_on` if you do.

## 3. Pre-change audit -> skill `pre-change-audit`
Produces `.dev/changes/CHG-NNNN-*/pre-audit.md`. No source edits before it exists.

## 4. Implement
- Smallest diff that fixes the cause. No drive-by refactors, no formatting-only churn in files you touch.
- Next.js 16 here differs from training data: check `node_modules/next/dist/docs/` for route handlers, `params` (a Promise), `proxy.ts`, caching.
- API route or auth change -> run the `tenant-isolation-review` checklist. Slack/Teams/webhook/cron/CSV change -> `integration-safety`. DB change -> read `.agents/skills/supabase/SKILL.md` and `supabase-postgres-best-practices` (see `.dev/workflow/skills-evaluation.md` for which rules apply here), add a **new** migration file in `supabase/migrations/` (never edit applied ones; use 14-digit timestamps, see `setup.md`).
- Add or update a regression test for every bug/security fix (see `post-change-verification`).
- Commit as you go (section 6), not at the end.

## 5. Post-change verification -> skill `post-change-verification`
Produces `post-audit.md`. `npm run dev:verify` must pass.

## 6. Commits
- Conventional Commits: `type(scope): imperative subject <= 72 chars`. Types: `feat fix security refactor perf test docs chore build ci`. Scope = area, e.g. `slack`, `teams`, `cron`, `sub-admins`, `checklist-api`, `admin-ui`, `db`, `dev`.
- Body: *why*, not what. Required trailer on its own line: `Refs: CHG-NNNN`. Add the co-author trailer required by the session instructions if present.
- One logical step per commit (e.g. 1 `test:` + 1 `security:` + 1 `docs:`). Tests may precede the fix to show red -> green.
- Hooks in `.githooks/` reject commits on protected branches, bad branch names, and bad messages. If a hook blocks you, fix the cause; never use `--no-verify`.
- **Do not push, open a PR or merge** unless the user explicitly asks. Prepare a PR description in `change.md` -> "PR notes" instead.

## 7. Tracking and docs sync -> skill `tracking-and-handoff`
Update `change.md` (status `committed`, `commits:` SHAs), `.dev/changelog/CHANGELOG.md`, the findings register status, and every discovery doc whose statements are now false. Run `node scripts/dev-status.mjs index` then `check`.

## 8. Stop conditions (ask the user instead of proceeding)
- The fix needs a production DB migration, env var change, Slack/Teams app reconfiguration, or deleting data.
- Behaviour change visible to end users that the finding did not call for (e.g. making reminders per-department).
- Two plausible designs with different security trade-offs.
- Verification fails and the cause is outside your change.

## Status machine (`change.md` -> `status`)
`proposed -> ready -> in-progress -> verifying -> committed -> pr-open -> merged` ; any state -> `blocked` or `abandoned` (add a reason). Only the user moves a change to `pr-open`/`merged` (or confirms it); `dev-status check` cross-checks `merged` against git.
