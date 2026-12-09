---
name: pre-change-audit
description: "Use BEFORE editing any source file for a tracked change in this repo. Captures the pre-modification state: clean tree, branch/HEAD, typecheck+lint baseline, reproduction of the reported problem at current HEAD, blast radius (callers, tables, UI consumers), risk and rollback plan. Output is .dev/changes/CHG-NNNN-*/pre-audit.md."
metadata:
  owner: project
  version: "1.0.0"
---

# Pre-change audit

Purpose: prove the problem is real **now**, record what "before" looks like, and bound the change. Audit findings and discovery docs were written by agents reading code at one point in time; they may be stale or wrong.

## Steps
1. **State capture**
   - `git status --short` (tracked files must be clean), `git branch --show-current`, `git rev-parse HEAD`.
   - Baseline: `npm run dev:baseline` (records `tsc` error count and `eslint` error/warning counts to `.dev/baselines/`). Skip only if a baseline for this exact HEAD already exists; say so.
2. **Reproduce / confirm** the finding at HEAD
   - Re-read the cited `file:line`. Quote the 3-10 relevant lines in the audit. Verdict: `CONFIRMED`, `PARTIALLY CONFIRMED (explain)`, or `NOT REPRODUCIBLE` (then stop, mark the finding `invalid`, tell the user).
   - Where cheap, make the failure concrete: a failing unit test, or a written request/response sequence. A failing test is the best pre-audit artifact.
3. **Blast radius**
   - `Grep` all callers/consumers: UI fetches of the route (`app/admin/*.tsx`, `app/office-checklist/[id]/page.tsx`), other routes sharing the helper, scripts (`scripts/*.mjs`).
   - Tables/columns touched (`.dev/discovery/04-data-model.md`, `supabase/migrations/*`); any FK `ON DELETE` effects.
   - External contracts: Slack payload formats, Teams card actions, cron schedules (`vercel.json`), env vars (`.dev/discovery/10-config-and-environments.md`).
   - Who is affected at runtime: public form users, sub-admins, main admins, super-admin, bots.
4. **Design note** (<= 15 lines): chosen approach, rejected alternative, why. Flag any user-visible behaviour change.
5. **Risk and rollback**: what could break, how it is detected, how to revert (`git revert <sha>`; DB: reverse migration). Anything that needs an env var or Slack/Teams config change -> stop and ask (see `change-lifecycle` stop conditions).
6. **Test plan**: list the tests/manual checks that will prove the fix and guard regressions.
7. Write `pre-audit.md` from `.agents/skills/change-lifecycle/templates/pre-audit.md`; set `change.md` `status: in-progress`.

## Project-specific traps to check every time
- `supabaseAdmin` bypasses RLS: isolation exists only in query filters. Note every query's `workspace_id` scoping.
- Admin identity = lowercased email in `admin_users` (globally unique). Sub-admins are scoped by `sub_admin_checklists`, not departments.
- `POST /api/checklist`, `GET /api/checklists/[id]`, `GET /api/org-users?checklist_id=` are intentionally public (the share link). Do not "fix" them by adding auth without a design decision (CHG-0014).
- Route `params` is a Promise in this Next.js version.
- Slack and Teams run side by side; `workspaces.messaging_provider` selects which one a workspace uses. A fix on one path often needs the mirror fix on the other.
- There was no test suite at audit time; the lint baseline is non-zero by design (see baselines).
