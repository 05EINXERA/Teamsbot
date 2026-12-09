---
id: CHG-NNNN
title: Short imperative title
type: fix            # feat | fix | security | refactor | perf | test | docs | chore
status: proposed     # proposed | ready | in-progress | verifying | committed | pr-open | merged | blocked | abandoned
priority: P2         # P0 critical | P1 high | P2 medium | P3 low
branch:              # <type>/CHG-NNNN-<slug>  (set BEFORE creating the branch)
base_sha:            # git rev-parse HEAD at branch creation
depends_on: []       # [CHG-0002, ...] must be merged first
findings: []         # [SEC-01, INT-01, ...] ids from .dev/audits/*/findings.md
commits: []          # [abc1234, ...] filled in as you commit
pr:                  # URL, only when the user provides it
owner:               # agent/session label that claimed it (e.g. claude-session-2026-12-10)
updated: YYYY-MM-DD
---

## Problem
What is wrong / what is wanted, with file:line evidence.

## Scope
- In: ...
- Out (separate CHG): ...

## Approach
Short design note. Mention user-visible behaviour changes and anything needing a decision.

## Acceptance criteria
- [ ] ...
- [ ] Regression test fails before / passes after
- [ ] `npm run dev:verify` green

## PR notes
Draft PR title and description (do not push or open a PR without the user's instruction).

## Log
- YYYY-MM-DD: created
