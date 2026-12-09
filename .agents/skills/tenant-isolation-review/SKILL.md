---
name: tenant-isolation-review
description: "Use when adding or changing ANY Next.js API route, auth helper, or Supabase query in this multi-tenant app (workspaces -> departments/checklists/org_users/responses). Checklist for authentication, role gating, workspace scoping of every read/write, child-id validation, and error leakage. The backend uses the service_role key, so RLS does not protect anything: scoping in code is the only isolation."
metadata:
  owner: project
  version: "1.0.0"
---

# Tenant-isolation review (Office Manager)

## Why this exists
`supabaseAdmin` uses `SUPABASE_SERVICE_ROLE_KEY`; RLS is enabled with **zero policies**, so the database never refuses a request. The 2026-12-09 audit found 10+ cross-tenant holes (SEC-02/03/04, AUTHZ-01/02/04/05) all of one kind: a query keyed by a client-supplied id without a `workspace_id` check. Do not add another.

## Model
- `getUserContext(req)` (`lib/auth-helpers.ts`) -> `{ workspaceId, isMainAdmin, assigned checklist ids, ... }` from the validated Supabase session (`getUser()`), email lowercased -> `admin_users`.
- Roles: super-admin (`SUPER_ADMIN_EMAILS`), main admin, sub-admin (limited to `sub_admin_checklists`), anonymous (public checklist form).
- IDs are sequential bigints -> trivially enumerable.

## Checklist for each route x method
1. **Authn:** calls `getUserContext` (or `isSuperAdmin`) first, returns 401 before touching input. Public routes are an explicit, documented exception (`POST /api/checklist`, `GET /api/checklists/[id]`, `GET /api/org-users?checklist_id=`).
2. **Role:** mutations and anything revealing secrets require `ctx.isMainAdmin`. Sub-admin allowed only for assigned checklists, verified server-side against `ctx`, not the UI.
3. **Scope the target row:** every `select/update/delete/upsert` by a client id also filters `.eq("workspace_id", ctx.workspaceId)` (or joins to a parent that does). For tables without `workspace_id` (`checklist_sections`, `checklist_items`, `checklist_departments`, `*_slack_configs`, `sub_admin_checklists`, `response_*`), **first** load the parent with the workspace filter, 404 if missing, then operate with the parent id.
4. **Check the result of the scope step**, not just `error`: an update matching 0 rows is not an error. Use `.select()` / count and return 404; never continue to child-table writes after a 0-row parent update.
5. **Validate every client-supplied foreign id** (`department_ids`, `checklist_ids`, `department_id`, `user_id`, section/item ids, `values` keys) belongs to the same workspace (and, for the public form, to the same checklist).
6. **Unknown fields:** build inserts/updates from an explicit field list; validate types (`Array.isArray`, `typeof`, length caps) and parse JSON inside try/catch -> 400.
7. **Responses:** never return `bot_token`, webhook URLs, `workspace_id` of others, or raw `error.message`; return booleans (`bot_connected`) / generic messages and `console.error` details server-side.
8. **Deletes/lockouts:** no deleting your own account or the last main admin; no deleting `is_main_admin = true` rows via the sub-admin route.
9. **Next 16:** `const { id } = await params`; `Number(id)`/`parseInt` guarded against `NaN` -> 400.
10. **Multi-step writes:** if partial failure leaves inconsistent rows (delete-then-insert), prefer one Postgres function (RPC) or compensate on error; see `supabase-postgres-best-practices` (`lock-short-transactions`).

## Test matrix to record in `post-audit.md`
For each changed route: anonymous, sub-admin (assigned / not assigned), main admin same workspace, main admin **other** workspace, with a foreign id in each id position. Expected: 401 / 403 / 200 / 404 respectively, and **no row changed in the foreign workspace** (check by query).

## Reference
`.dev/audits/2026-12-09-initial/findings.md` (AUTHZ-*, SEC-02..08), `.dev/discovery/03-roles-and-access.md`, `.dev/discovery/05-api-reference.md`.
