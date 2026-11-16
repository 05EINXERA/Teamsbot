# Office Checklist — Application & Microsoft Teams Overview

This document explains what the application does and how Microsoft Teams is
implemented in it, as it exists in the code today. For the original design
rationale see [TEAMS_MIGRATION.md](TEAMS_MIGRATION.md) (a plan; it references an
`ARCHITECTURE.md` that is not in the repo).

---

## 1. What the application is

A multi-tenant **office checklist and sign-off tool** (UI text is Japanese).

1. An admin builds a **checklist** (sections → items; checkbox items and others).
2. A staff member opens the public form `/office-checklist/[id]`, ticks the items,
   adds an optional comment, and submits. This is typically the "last person to
   leave" closing checklist.
3. The submission is saved, then the app **posts to chat**:
   - **Approval channel** — a message with the missing items, the comment, a
     reason input and an **承認 (Approve)** button.
   - **Security channel** — a plain log line: "*dept*の *name* が最終退出しました", with
     any unchecked items.
4. When a manager clicks Approve, the approval (who, when, reason) is stored in
   `response_approvals`.
5. A weekday **cron** posts a **reminder** to a channel if a checklist has had no
   submission that day (skips weekends and per-workspace holidays).
6. A monthly cron **emails a CSV report** (SMTP / nodemailer). No chat involved.

### Roles and tenancy

| Concept | Details |
|---|---|
| Workspace | One customer/tenant (`workspaces`). Everything is scoped by `workspace_id`. |
| Super admin | Emails in `SUPER_ADMIN_EMAILS`; creates workspaces at `/super-admin`. |
| Main admin | Full control of a workspace, including Settings. |
| Sub-admin | Limited to assigned checklists (`sub_admin_checklists`). |
| Login | Passwordless magic link via Supabase Auth (`/admin/login`). |

Admin dashboard (`/admin`) tabs: Checklists, Responses, Approvals, Departments,
Settings (main admin only — this is where chat integration is configured).

### Stack

Next.js 16 (App Router, route handlers), React 19, Supabase (Postgres + Auth,
accessed server-side with the service-role client; RLS enabled with no policies),
Tailwind 4, deployed on Vercel with two crons ([vercel.json](vercel.json)).
`@microsoft/teams.apps|api|cards` v2.1.0 for Teams.

> This project uses a Next.js version with breaking changes ([AGENTS.md](AGENTS.md)).
> The middleware file is `proxy.ts`, not `middleware.ts`.

---

## 2. Slack vs Teams at a glance

The app supports **both**, chosen **per workspace** by `workspaces.messaging_provider`
(`'slack'` default, or `'teams'`). Slack code was left intact so workspaces can be
cut over one at a time.

| | Slack | Microsoft Teams |
|---|---|---|
| How a channel is connected | Admin clicks Connect → OAuth → Slack returns an **Incoming Webhook URL** | Admin installs the Teams app in the channel → app receives `install.add` → admin posts a **claim code** to link it |
| What is stored per channel | Webhook URL (+ bot token) | `conversationId` only |
| Credentials | Bot token per workspace/dept/checklist | **One** Entra app (`CLIENT_ID`/`CLIENT_SECRET`) for all tenants |
| Sending | `fetch(webhookUrl)` | `app.send(conversationId, activity)` via Bot Framework |
| Message format | Block Kit | Adaptive Card |
| Button click endpoint | `/api/slack/interactivity` (**no signature check**) | `/api/teams/activities` (**JWT validated by SDK**) |
| Approver name | `users.info` API call | `activity.from.name` |
| Card after approval | Rewritten via `response_url` | Not edited; a confirmation reply is returned (button stays clickable) |
| `@channel` ping | `<!channel>` | Dropped (no clean equivalent) |

Why a bot rather than a webhook: Teams' Office 365 connector webhooks are being
retired and Workflows webhooks cannot route a button click back to the app, so
the interactive Approve button is only possible with a bot.

---

## 3. Teams architecture

```mermaid
flowchart LR
  Staff[Staff] -->|submits form| Form["/office-checklist/[id]"]
  Form --> CK["POST /api/checklist"]
  CK <--> DB[(Supabase)]
  CK -->|"app.send(conversationId, Adaptive Card)"| TeamsCh[Teams channel]
  TeamsCh -->|"Action.Execute verb=approve"| ACT["POST /api/teams/activities"]
  TeamsCh -->|"install.add / message"| ACT
  ACT -->|"JWT validated by SDK"| DB
  Cron["Vercel cron daily-check"] -->|"app.send(reminder)"| TeamsCh
  Admin[Admin dashboard] -->|claim code, role assignment| API["/api/teams/*"]
  API <--> DB
```

### Files

| File | Role |
|---|---|
| [lib/teams-adapter.ts](lib/teams-adapter.ts) | `NextAdapter`: lets the SDK (which expects to own an HTTP server) run inside Next.js route handlers. Captures the handler the SDK registers; no server is started. |
| [lib/teams-app.ts](lib/teams-app.ts) | Lazy singleton `App` + all inbound handlers: `install.add`, `install.remove`, `message` (claim code), `card.action` (approve). Exposes `getTeamsApp()` and `getTeamsHandler()`. |
| [lib/teams-cards.ts](lib/teams-cards.ts) | `buildApprovalCard()` — Adaptive Card with title, body, `reason` text input, and an `ExecuteAction` (`verb: "approve"`). |
| [lib/teams-helpers.ts](lib/teams-helpers.ts) | `getConversationId()` (three-tier routing) and `getMessagingProvider()`. |
| [lib/teams-installations.ts](lib/teams-installations.ts) | Install tracking, claim-code issuing and claiming. |
| [app/api/teams/activities/route.ts](app/api/teams/activities/route.ts) | The bot messaging endpoint. `GET` is a deploy health check. |
| [app/api/teams/claim-code/route.ts](app/api/teams/claim-code/route.ts) | Main admin issues a claim code. |
| [app/api/teams/settings/route.ts](app/api/teams/settings/route.ts) | Read/save provider and channel→role assignment. |
| [app/admin/TeamsConnectPanel.tsx](app/admin/TeamsConnectPanel.tsx) | Admin UI for the three steps below. |

### Database (`supabase/migrations/20261007_teams_configs.sql`, additive)

| Table / column | Purpose |
|---|---|
| `workspaces.teams_tenant_id` | The Entra tenant this workspace is bound to (set on first claim). |
| `workspaces.messaging_provider` | `'slack'` \| `'teams'`, check-constrained. |
| `teams_installations` | Every conversation the bot was installed in: `conversation_id`, `tenant_id`, nullable `workspace_id` (null = unclaimed), `removed_at`. |
| `teams_claim_codes` | One-time codes: `code`, `workspace_id`, `expires_at`, `used_at`. |
| `teams_configs` | Workspace default: `approval_/security_/reminder_conversation_id`. |
| `department_teams_configs`, `checklist_teams_configs` | Same three columns, per department / checklist overrides. |

No bot token is stored anywhere for Teams.

---

## 4. End-to-end flows

### 4.1 Connecting a channel (admin flow)

1. A Teams admin installs/sideloads the app into a team or channel.
2. Teams sends `install.add` → `recordInstallation()` upserts a row into
   `teams_installations` **unclaimed** (`workspace_id` null). The bot replies with
   instructions. A reinstall never unlinks an already-claimed channel.
3. In **Admin → Settings → Teams**, the main admin clicks **コードを発行**
   (`POST /api/teams/claim-code`): an 8-character code, alphabet without `0/O/1/I`,
   valid **30 minutes**, **single use**.
4. The admin posts that code in the channel **with an @mention of the bot**.
   The `message` handler strips mentions, matches the code format and calls
   `claimInstallation()`:
   - atomically marks the code used (only one caller can win),
   - rejects if the workspace is already bound to a **different** tenant,
   - sets `workspaces.teams_tenant_id` on first claim,
   - links `teams_installations.workspace_id`,
   - replies "「*workspace*」に連携しました".
5. Back in the panel the channel appears in dropdowns. The admin assigns
   **approval / security / reminder** channels and selects **Microsoft Teams** as
   the destination, then saves (`PUT /api/teams/settings`).
   Teams can't be enabled without an approval channel.

Removal (`install.remove`) sets `removed_at`, hiding it from the panel.

### 4.2 Submission → approval

`POST /api/checklist` ([app/api/checklist/route.ts](app/api/checklist/route.ts)):

1. Saves `responses` + `response_items`, computes unchecked checkbox items.
2. If `getMessagingProvider()` is `teams`:
   - resolves approval and security `conversationId`s via the three-tier fallback
     (**checklist → department → workspace**);
   - sends the **approval card** (`app.send(..., new MessageActivity().addCard("adaptive", card))`)
     and the **security text**;
   - each send is wrapped in try/catch — the submission is already saved, so a
     failed post is logged, not turned into a 500.
3. Otherwise it follows the original Slack webhook path.

Click on **承認** → Teams POSTs an `Action.Execute` to `/api/teams/activities` →
`card.action` handler in [teams-app.ts](lib/teams-app.ts):

1. `verb` must be `approve`; `response_id` must be an integer.
2. **Tenant isolation:** load the response's workspace; its `teams_tenant_id` must
   equal `activity.conversation.tenantId`. Mismatch → refused and logged.
3. **Idempotency:** if a `response_approvals` row exists → "既に承認済みです".
   (Unique on `response_id`.) This matters because the button is not removed.
4. Inserts the approval with `approved_by = activity.from.name` and the entered
   reason (default "コメントありませんでした。").
5. Returns a message response "*name*が承認しました / コメント: …".

### 4.3 Daily reminder

[app/api/cron/daily-check/route.ts](app/api/cron/daily-check/route.ts), weekdays
14:15 UTC:

- Claims the day by inserting into `reminder_runs` (unique per workspace/date) —
  so reruns are no-ops.
- Skips holidays (`workspace_holidays`).
- Finds checklists without a submission today, resolves each one's **reminder**
  target (checklist → department(s) → workspace), groups titles per target, and
  sends one message per target.
- For Teams workspaces the target is a `conversationId` and the send is
  `app.send()` in a try/catch so one dead channel doesn't block the others.
- Protected by `CRON_SECRET` when set.

---

## 5. Security model (Teams)

- **Inbound auth:** `/api/teams/activities` passes the raw body and headers to the
  handler the SDK registered through the adapter, leaving `token` unset, so the SDK
  validates the Bot Framework JWT. **Never call `app.process()` from a route** —
  it skips validation.
- **Tenant isolation:** one credential reaches every tenant, so approvals check the
  click's tenant against the workspace's bound tenant, and claiming refuses a
  foreign tenant.
- **Channel assignment:** `PUT /api/teams/settings` only accepts conversation ids
  already claimed by the caller's workspace and not removed.
- **Authorization:** claim-code and settings writes are main-admin only; all use
  `getUserContext()`.
- **Claim codes:** random (`crypto.randomInt`), short-lived, atomic single use.

---

## 6. Configuration

| Variable | Purpose |
|---|---|
| `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` | Entra app registration, read directly by the Teams SDK. **Not currently in the local `.env` template** — add them for Teams to work. Never prefix `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_BASE_URL` | Public base URL used by Slack OAuth and Teams messaging. |
| `NEXT_PUBLIC_PUBLIC_SITE_URL` | Site URL used for Supabase auth redirects (for local development, `http://localhost:3000`). |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project URL and publishable/anon key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key. Server-only; never prefix it with `NEXT_PUBLIC_`. |
| `SUPER_ADMIN_EMAILS` | Comma-separated super admins. |
| `CRON_SECRET` | Bearer token for cron routes. |
| `SMTP_*`, `EMAIL_FROM` | Monthly report email. |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | Slack OAuth (still needed for Slack workspaces). |

### Registering the bot (one time)

Needs a **work/school Microsoft 365 tenant** — a personal Microsoft account cannot
register a Teams app (details in TEAMS_MIGRATION.md §10).

```bash
teams login
teams app create --name "Office Checklist" --sign-in-audience multipleOrgs --env .env.local
teams app bot update <appId> --endpoint https://<your-domain>/api/teams/activities
```

Each customer's Teams admin must then approve/sideload the app. Check
`GET /api/teams/activities` returns `{ ok: true }` after deploying.

---

## 7. Known gaps and things to watch

- The service-role key is server-only and must not use a `NEXT_PUBLIC_` prefix.
  If it was previously exposed in a browser bundle, rotate it in Supabase.
- **Slack interactivity still has no signature verification** (forgeable approvals);
  only the Teams path is authenticated.
- **Per-department / per-checklist Teams overrides** are read by the routing code
  and tables exist, but the admin panel only edits the **workspace-level** roles.
  Overrides currently need direct DB edits.
- **Approval card isn't updated** after approval, and the Approve button remains;
  second clicks get "既に承認済みです".
- **No @channel mention** in Teams approval/reminder messages.
- **Cold starts:** the `App` singleton is rebuilt on each cold start; handler
  registration happens before `initialize()` by design.
- **Base schema is reconstructed** from code usage (see header of
  `20261001_base_schema.sql`), not copied from the original DDL — verify types
  against the live database.
- Onboarding is slower than Slack's OAuth click: requires app install by a Teams
  admin plus the claim-code step.
- Not verified here: this document is from reading the code; the Teams flow was
  not run against a live tenant.
