# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

# Agentic development workflow (mandatory for every agent: Claude, Antigravity, others)

<!-- agentic-workflow:start -->
These rules apply to **every** change to this repository. Full guide: `.dev/README.md` (local) and the skill `change-lifecycle` (`.agents/skills/change-lifecycle/SKILL.md`).

1. **Never modify or commit on a protected branch** (`main`, `master`, `dev`, `test`, `production`, `Production`). Always work on a dedicated branch cut from an up-to-date `main`.
2. **One branch per change** (bug, security fix, feature, refactor, chore). Name it `<type>/CHG-NNNN-<kebab-slug>` where type is one of `feat fix security refactor perf test docs chore`. Example: `security/CHG-0002-slack-signature-verification`.
3. **Every change has a tracker entry** in `.dev/changes/CHG-NNNN-<slug>/change.md` *before* code is touched. Allocate the next free id with `node scripts/dev-status.mjs next-id`. Never reuse an id.
4. **Pre-modification audit first** (skill `pre-change-audit`): confirm the problem still exists at current HEAD, record the baseline (`npm run dev:baseline`), map callers/blast radius, write `pre-audit.md`. No edits before it exists.
5. **Post-modification verification** (skill `post-change-verification`): `npm run dev:verify` must pass (typecheck clean, lint no worse than baseline, tests green, build ok). Write `post-audit.md` with the evidence.
6. **Commit locally in small logical commits**, Conventional Commits, each with a `Refs: CHG-NNNN` trailer. The git hooks in `.githooks/` enforce branch, name and message format. Do not bypass hooks.
7. **Keep tracking in sync with reality** (skill `tracking-and-handoff`): update `change.md` status and commit SHAs, `.dev/changelog/CHANGELOG.md`, and any affected `.dev/discovery/*` doc in the same working session. Run `node scripts/dev-status.mjs check` before ending a session; it must report no drift.
8. **Never push, open a PR, merge, or alter shared state (Supabase project, Slack/Teams apps, env vars, production) without explicit instruction from the user.** Agents prepare; the human releases.
9. **Treat discovery docs as claims, not facts.** Re-verify against code at HEAD before relying on them. If the code disagrees, fix the doc in the same change.
10. **Security-sensitive code** (anything under `app/api/**`, `lib/auth-helpers.ts`, Slack/Teams handlers) must also pass the skills `tenant-isolation-review` and `integration-safety` checklists.
<!-- agentic-workflow:end -->

## Where things live

| What | Where | Tracked in git? |
|---|---|---|
| Rules (this file) | `AGENTS.md` (imported by `CLAUDE.md`) | yes |
| Skills (canonical) | `.agents/skills/<name>/SKILL.md` | yes |
| Slash workflows (canonical) | `.agents/workflows/*.md` | yes |
| Tool mirrors (generated, do not hand-edit) | `.claude/skills`, `.claude/commands`, `.agent/skills`, `.agent/workflows`, `.agent/rules` | yes |
| Git hooks | `.githooks/` (enable: `npm run hooks:install`) | yes |
| Change tracking, changelog, audits, sessions, discovery docs | `.dev/` | **no** (git-ignored, shared by all branches in this checkout) |
| Tooling | `scripts/dev-status.mjs`, `scripts/sync-agent-assets.mjs` | yes |

After editing anything under `.agents/skills`, `.agents/workflows`, or the rules block above, run `npm run agent:sync` and commit the regenerated mirrors.
