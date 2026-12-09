---
description: Show tracker vs git state - in-flight changes, drift, protected-branch violations
---

1. Run `node scripts/dev-status.mjs check` and `node scripts/dev-status.mjs list`.
2. Run `git status --short` and `git branch --show-current`.
3. Report: current branch, in-flight CHGs (owner/branch/status), any drift, uncommitted tracked changes, and the next `ready` change by priority. Do not modify anything.
