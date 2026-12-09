---
name: tracking-and-handoff
description: "Use at the end of every change or work session in this repo: update the change tracker, changelog, findings register and affected discovery docs so they match the actual git state, run the drift check, and leave a handoff note for the next agent session. Also use when starting a session to understand what is in flight."
metadata:
  owner: project
  version: "1.0.0"
---

# Tracking, docs sync and handoff

The tracker lives in `.dev/` (git-ignored, shared by all branches of this checkout). Git is the source of truth for code; the tracker must always agree with it. `node scripts/dev-status.mjs check` enforces that.

## Files you maintain
| File | Update when |
|---|---|
| `.dev/changes/CHG-NNNN-*/change.md` | Every status change; add `commits:` SHAs (`git log --format=%h main..HEAD`), `pr:` when the user gives it |
| `.dev/changes/CHG-NNNN-*/{pre,post}-audit.md` | Written per `pre-change-audit` / `post-change-verification` |
| `.dev/changes/INDEX.md` | **Generated** — run `node scripts/dev-status.mjs index`; never hand-edit |
| `.dev/changelog/CHANGELOG.md` | One line under `[Unreleased]` per user-visible or security-relevant change, with `CHG-NNNN` and finding ids. Move entries under a dated heading when the user says a release/merge happened |
| `.dev/audits/2026-12-09-initial/findings.md` | Set each finding's `Status` (`open`, `in-progress CHG-NNNN`, `fixed CHG-NNNN`, `wontfix`, `invalid`) |
| `.dev/discovery/*.md` | Any statement your change made false (route auth, schema, env vars, flows, parity tables). Bump `Last Updated`. Add an entry to `.dev/discovery/_progress.md` change log |
| `.dev/sessions/` | Handoff notes (below) |

## Docs-sync procedure
1. `git diff --stat main...HEAD` -> list touched areas.
2. Map area -> discovery docs: API routes -> `05-api-reference.md`, `03-roles-and-access.md`; tables/migrations -> `04-data-model.md`; Slack -> `07`, Teams -> `08`, parity -> `09`; env vars/cron -> `10`; security items -> `11`; dead code/debt -> `13`; doc-vs-code mismatches -> `discrepancies.md`.
3. Grep the docs for the old behaviour (route names, finding ids, file:line citations). Citations drift with every edit: refresh `file:line` references in the sections you touch.
4. If a security finding is fixed, update `11-security-and-risks.md` (strike/mark `FIXED in CHG-NNNN`) and the register.
5. Keep the confidence-tag convention (`[VERIFIED]`, `[INFERRED]`, `[UNKNOWN]`) and only tag `[VERIFIED]` what you checked.

## Close-out checklist
- [ ] `post-audit.md` written, gates green
- [ ] `change.md`: status, commits, pr notes
- [ ] changelog line added
- [ ] findings register updated
- [ ] discovery docs synced
- [ ] `node scripts/dev-status.mjs index && node scripts/dev-status.mjs check` -> "no drift"
- [ ] `git status --short` shows no uncommitted tracked changes (or you state why)
- [ ] Handoff note written if more work remains

## Handoff note (`.dev/sessions/SESSION-NNNN-<slug>.md`)
Must let a cold agent continue without this conversation: goal, current branch + HEAD, what is done (CHG ids + SHAs), what is next and why, open decisions needing the user, commands to resume, gotchas discovered. Template: `change-lifecycle/templates/session-handoff.md`. The first line of the next session prompt should be: "Read AGENTS.md, then .dev/sessions/<file>".

## Conflict avoidance between agents
- Before editing a CHG, check its `status`/`branch`: if `in-progress` on a branch you did not create, **stop and ask** — another session owns it.
- Two sessions must never share a working directory simultaneously (one checkout = one branch). For parallel work use `git worktree add ../Teamsbot-CHG-NNNN <branch>`; `.dev/` is then not present in the worktree, so point `DEV_DIR=<abs path to .dev>` (honoured by `scripts/dev-status.mjs`).
- Claim work by setting `status: in-progress` and `branch:` in `change.md` **before** creating the branch.
