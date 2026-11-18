# Office Checklist: Microsoft Teams Integration Status & Plan

Nov 18, 2026 · @seiko denki

## Summary

The Teams integration is built in code and the database is ready, but it has never run against Microsoft Teams because the bot is not registered yet. The Teams admin panel, approval card, bot endpoint and Supabase tables exist, and a public test tunnel is up. Admin login (magic link) now works after fixing Supabase email delivery. The one blocker is a Microsoft 365 work or school tenant with an Entra app registration and an Azure Bot: without them the server has no `CLIENT_ID`, `CLIENT_SECRET` or `TENANT_ID` and Teams cannot reach us.

## What the project is

Office Checklist is a multi-tenant sign-off tool for closing up an office. An admin builds a checklist, the last person to leave ticks it off on a public form, and the app posts to chat so a manager can approve. The interface text is Japanese.

**How it works today**

1. An admin builds a checklist of sections and items at `/admin`.
2. A staff member opens `/office-checklist/[id]`, ticks the items, adds an optional comment and submits.
3. The app saves the response, then posts an **approval message** (missing items, comment, reason box, 承認 button) and a **security log line** ("who left last, what was unchecked").
4. A manager clicks 承認 and the approval (who, when, reason) is stored.
5. On weekdays a cron job posts a **reminder** if a checklist has no submission that day, skipping weekends and workspace holidays.
6. Monthly, a cron job emails a CSV report over SMTP.

**Who uses it**

| Role | What they can do |
| --- | --- |
| Super admin | Emails in `SUPER_ADMIN_EMAILS`; creates workspaces at `/super-admin` |
| Main admin | Full control of one workspace, including Settings and chat integration |
| Sub-admin | Limited to assigned checklists |
| Staff | Fill in the public checklist form, no login |

Each customer is a **workspace**, and all data is scoped by `workspace_id`. Admins sign in with a passwordless **magic link** through Supabase Auth.

**Stack:** Next.js 16 (App Router; the middleware file is `proxy.ts`), React 19, Supabase (Postgres and Auth), Tailwind 4, deployed on Vercel with two crons. Slack is the original chat integration; Microsoft Teams is being added beside it, and each workspace picks one through `workspaces.messaging_provider`.

## How the Teams integration works

The app talks to Teams as a bot, not through a webhook, because only a bot can receive the click on an Approve button. Slack gives each channel an Incoming Webhook URL. Teams is retiring its Office 365 connector webhooks, and Power Automate webhooks cannot route a button click back to the app. So instead of storing a URL, the app stores a Teams **conversation ID** for each channel, which it receives when an admin installs the bot there.

&#91;embedded content: Teams integration architecture, 3 sources, 1 bot endpoint\]

The form, admin panel and cron all go through the app. The app sends cards to Teams, and Teams returns clicks, installs and claim codes to a single endpoint that checks the token before touching the database.

**What changes from Slack**

|  | Slack | Microsoft Teams |
| --- | --- | --- |
| Connecting a channel | Admin clicks Connect, OAuth returns a webhook URL | Admin installs the app in the channel, then posts a one-time claim code |
| What is stored | Webhook URL and bot token | Conversation ID only |
| Credentials | A bot token per workspace | One Entra app (`CLIENT_ID`, `CLIENT_SECRET`) for all tenants |
| Message format | Block Kit | Adaptive Card |
| Button click endpoint | `/api/slack/interactivity`, no signature check | `/api/teams/activities`, token verified by the SDK |
| Approver name | Extra `users.info` call | Already on the activity |

**The three flows**

1. **Connect.** Teams sends `install.add`, the app stores the channel unclaimed. The main admin issues an 8-character code (30 minutes, single use) and posts it in the channel with an @mention. The app links the channel and binds the workspace to that Microsoft tenant.
2. **Submit and approve.** The app saves the response, resolves the channel (checklist, then department, then workspace default) and sends the card. A click arrives as `Action.Execute` with verb `approve`; the app checks the tenant matches the workspace, ignores repeats, and stores the approval.
3. **Remind.** The weekday cron sends one reminder per channel, skipping holidays and channels that already received one that day.

## Progress so far

All the application code for Teams is written, and the Supabase project has the Teams tables, but nothing has been tested against a live Teams tenant. The tables below separate what exists from what has actually been checked.

**Teams integration, as found in the codebase**

| Piece | Where | Checked |
| --- | --- | --- |
| Bot messaging endpoint (JWT validated by the SDK) | `app/api/teams/activities/route.ts` | Health check returns `{"ok":true}` locally and through the public tunnel |
| Next.js adapter for the Teams SDK | `lib/teams-adapter.ts` | Code only |
| Install, remove, claim-code and approve handlers | `lib/teams-app.ts` | Code only |
| Approval Adaptive Card (reason box, 承認 button) | `lib/teams-cards.ts` | Code only |
| Three-tier channel routing (checklist, department, workspace) | `lib/teams-helpers.ts` | Code only |
| Claim-code issue and claim | `lib/teams-installations.ts`, `app/api/teams/claim-code/route.ts` | Code only |
| Teams reminders in the daily cron | `app/api/cron/daily-check/route.ts` | Code only |
| Database tables (`teams_installations`, `teams_claim_codes`, `teams_configs`, department and checklist overrides) | `supabase/migrations/20261007_teams_configs.sql` | Tables confirmed present in the Supabase project, all empty |
| Admin panel: claim code, channel assignment, destination toggle | `app/admin/TeamsConnectPanel.tsx` | Code only |

**Added in this session**

- **Setup status checklist** in the admin panel: six checks (bot credentials, public HTTPS URL, tenant linked, channel linked, approval channel set, destination is Teams), with a hint for each unfinished one and the endpoint to paste into Azure.
- **Send test message** button and `POST /api/teams/test`: posts a plain message to each assigned channel and reports sent, skipped or failed. It is main-admin only and has no Approve button.
- Both pass the TypeScript check and return 401 when logged out. Neither has been clicked through in a browser yet.

**Supporting fixes made while getting the app running**

- **Admin login works.** Supabase could not send email because the SMTP host was saved as `http://smtp.resend.com`, then the key, then the unverified sender domain. After fixing all three the magic-link request returns success. `seinxera.com` is verified in Resend (its DKIM, SPF and MX records resolve).
- **Service-role key is now server-only.** `lib/supabase-admin.ts` reads `SUPABASE_SERVICE_ROLE_KEY` and imports `server-only`; `.env.local` was repaired to match.
- **Local environment fixes:** the misspelled `SUPABASE_ANON_KEY` variable, the trailing slash on the site URL, the `http://` prefix on `SMTP_HOST` and a duplicate base-URL line.
- **Public test URL.** A Cloudflare quick tunnel serves the app, and `*.trycloudflare.com` is allowed in `next.config.ts` so the page works through it.
- **Dev-only login script** `scripts/dev-login-link.mjs` signs in without sending email, to get around Supabase's email rate limit.

## What we must do to make it real

Twelve steps remain, and steps 1, 3 and 4 happen in Microsoft's portals. Each step says how to confirm it worked. Steps 1 to 5 are the critical path; the admin panel's setup checklist turns green as they are completed.

1. **Get a Microsoft 365 work or school tenant.** A personal Microsoft account cannot register a Teams bot. The free Microsoft 365 Developer Program tenant works for testing. *Done when:* you can sign in to the Azure portal and to Teams with that account.
2. **Keep a public HTTPS URL for the bot.** The Cloudflare quick tunnel works for testing but its address changes every time it restarts. Production uses the Vercel domain. *Done when:* `https://<url>/api/teams/activities` returns `{"ok":true}`.
3. **Register the Entra app.** In Entra ID, create an app registration with account type "multiple organizations", then create a client secret and copy its value at once. *Done when:* you hold the application (client) ID, the secret value and the tenant ID.
4. **Create the Azure Bot.** Reuse that app ID, set the messaging endpoint to `<public URL>/api/teams/activities`, and enable the Microsoft Teams channel. *Done when:* the bot's "Test in Web Chat" gets a reply once step 5 is done.
5. **Add the credentials to `.env.local`.** Set `CLIENT_ID`, `CLIENT_SECRET` and `TENANT_ID` (never with a `NEXT_PUBLIC_` prefix) and restart `npm.cmd run dev`. *Done when:* the first two items in the setup checklist are green.
6. **Build the Teams app package.** A zip holding `manifest.json` (bot ID, `team` and `groupChat` scopes), a 192 px colour icon and a 32 px outline icon. This is not in the repo yet; it can be generated from the client ID.
7. **Install the app in a Teams channel.** In Teams, upload the zip as a custom app and add it to a team or channel. *Done when:* a row appears in `teams_installations` with no `workspace_id`.
8. **Link the channel to the workspace.** In Admin, Settings, Teams, issue a claim code and post it in the channel with an @mention of the bot. *Done when:* the bot replies that the workspace is linked and the checklist shows the tenant and channel as done.
9. **Assign channels and switch the destination.** Pick the approval, security and reminder channels, choose Microsoft Teams, save, then press **Send test message**. *Done when:* a test message shows in each assigned channel.
10. **Run the real flow end to end.** Submit a checklist from `/office-checklist/[id]`, click 承認 on the card in Teams. *Done when:* a row appears in `response_approvals` and the bot replies with the approver's name.
11. **Test the reminder.** Call `/api/cron/daily-check` with the `CRON_SECRET` bearer token for a checklist with no submission today. *Done when:* a reminder arrives in the reminder channel.
12. **Go to production.** Deploy on Vercel with the same environment variables, change the bot's messaging endpoint to the production domain, and have each customer's Teams admin approve or upload the app. Publishing it to the organization's app catalog avoids manual uploads.

## Risks and known gaps

The largest risks are credentials that were exposed and a Slack approval path that anyone could forge. Neither blocks Teams, but both should be closed before launch.

**Secrets to rotate or clean up**

- The Resend API key was pasted into a chat during setup. Delete it in Resend, create a new one, and put it only in the Supabase SMTP settings and `SMTP_PASS`.
- `.env.local` still contains the old `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`. Any `NEXT_PUBLIC_` variable is bundled into browser code, so delete that line, and rotate the key in Supabase if it was ever deployed.
- `.env.local` also holds a stray second Supabase project URL and a `sb_publishable` key from a different project. Remove them so only one project is configured.

**Product and engineering gaps**

- **Slack interactivity has no signature check**, so approvals can be forged. Only the Teams path is authenticated.
- **Per-department and per-checklist Teams channels** exist in the database, but the admin panel edits only the workspace level.
- **The approval card is not updated** after approval and the button stays clickable. A second click returns "already approved".
- **No @channel mention** in Teams messages, because Teams has no direct equivalent.
- **Onboarding is slower than Slack.** A Teams admin must install the app and then the claim code is posted, where Slack needed one OAuth click.
- **The base schema was reconstructed from code**, not the original DDL. Compare it with any production database before relying on it.
- **The bot flow has never run against a live tenant**, so expect small fixes when it first does.

**Operational notes**

- The free Cloudflare tunnel address changes on every restart; update `NEXT_PUBLIC_BASE_URL` and the Azure bot endpoint each time.
- Supabase's built-in email limit is a few messages an hour, so keep custom SMTP enabled and use the dev login script while testing.

## Reference

These are the settings the Teams integration reads. Values come from `.env.local` locally and from Vercel in production.

| Variable | Purpose | Status |
| --- | --- | --- |
| `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` | Entra app credentials read by the Teams SDK; server-only | Missing |
| `NEXT_PUBLIC_BASE_URL` | Public HTTPS base URL; the bot endpoint is this plus `/api/teams/activities` | Set to the current tunnel URL |
| `NEXT_PUBLIC_PUBLIC_SITE_URL` | Site URL for Supabase login redirects | Set to `http://localhost:3000` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project URL and anon key | Set |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service key | Set |
| `SUPER_ADMIN_EMAILS` | Comma-separated super admin emails | Set |
| `CRON_SECRET` | Bearer token for the cron routes | Set |
| `SMTP_*`, `EMAIL_FROM` | Monthly report email through Resend | Set |

**Key files**

| File | Role |
| --- | --- |
| `lib/teams-app.ts` | The Teams app and all inbound handlers |
| `lib/teams-adapter.ts` | Runs the SDK inside Next.js route handlers |
| `lib/teams-cards.ts` | Approval Adaptive Card |
| `lib/teams-helpers.ts` | Channel routing and provider lookup |
| `lib/teams-installations.ts` | Installations and claim codes |
| `app/api/teams/activities/route.ts` | Bot messaging endpoint |
| `app/api/teams/settings/route.ts` | Panel settings and setup status |
| `app/api/teams/test/route.ts` | Test message sender |
| `app/admin/TeamsConnectPanel.tsx` | Admin panel UI |
| `TEAMS_OVERVIEW.md`, `TEAMS_MIGRATION.md` | Earlier design notes in the repo |
