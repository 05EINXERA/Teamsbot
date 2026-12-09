---
name: post-change-verification
description: "Use AFTER implementing a tracked change and before the final commit/handoff. Runs the repo quality gates (typecheck, lint vs baseline, unit tests, build), requires regression tests for bug/security fixes, checks the diff scope, and records evidence in .dev/changes/CHG-NNNN-*/post-audit.md."
metadata:
  owner: project
  version: "1.0.0"
---

# Post-change verification

## Gates (all must pass; `npm run dev:verify` runs 1-4)
1. **Typecheck:** `npx tsc --noEmit` — zero errors (baseline was clean).
2. **Lint:** `npm run lint` — error and warning counts must be **<= baseline** (`.dev/baselines/lint.json`). The baseline is non-zero (legacy `no-explicit-any`, React-compiler setState-in-effect); never add new problems and fix those in files you touch only if trivial.
3. **Unit tests:** `npm test` (Node's built-in runner, `tests/**/*.test.ts`). Pure logic (signature verification, escaping, URL allow-lists, CSV escaping, date/JST boundaries, claim-code rules) goes in `lib/` as dependency-free functions precisely so it can be tested here.
4. **Build:** `npm run build` — must succeed. (It needs env vars for some routes; if the build fails only because `.env.local` is missing values, say so and report the exact error rather than claiming a pass.)
5. **Diff hygiene:** `git diff --stat main...HEAD` — only files in the declared scope; no stray debug logs, no secrets, no `.env*`, no unrelated reformatting. `git diff main...HEAD -- package.json package-lock.json` — new dependencies need a stated reason (prefer none).

## Regression-test rule
- Bug or security fix -> a test that **fails on the pre-change code and passes now**. Record both results (red then green) in `post-audit.md`.
- If a route cannot be unit-tested without a Supabase instance, extract the decision logic to a pure function and test that; document manual verification steps (exact requests and expected status codes) for the rest.
- Do not run tests that write to the real Supabase project. `scripts/test-teams-local.mjs` mutates a real DB (creates then cleans rows): run it only with the user's go-ahead and a non-production project.

## Behavioural checks by area
- API/auth change: walk the `tenant-isolation-review` checklist; list each affected route x method with expected status for (anonymous, sub-admin, main admin of same workspace, main admin of other workspace).
- Slack/Teams change: walk `integration-safety`; include a forged-request and a replay case.
- UI change: start `npm run dev`, exercise the flow, also the failure path (API 401/500). State what you could not test.
- Migration: apply order, idempotence, effect on existing rows, rollback.

## Record and commit
- Fill `post-audit.md` (template in `change-lifecycle/templates/`): gate output summaries, red/green evidence, manual checks, residual risks, follow-ups (new CHGs/findings).
- Set `change.md` `status: verifying` while running gates, `committed` once all commits exist.
- Final commit(s) must pass the hooks. Then follow `tracking-and-handoff`.

## Never claim success without evidence
If a gate was skipped or failed, write that plainly in `post-audit.md` and in the handoff. A failing gate caused by pre-existing issues must be shown to be pre-existing (same count at baseline), not assumed.
