# Office Checklist: First-Time Setup from GitHub

From a fresh machine, the app runs locally in about 20 minutes: clone the repo, install packages, create a Supabase project, run two SQL migrations, fill `.env.local`, then log in as admin with an emailed magic link. Slack and Microsoft Teams are optional and can be added afterwards.

The app is a Next.js 16 (App Router) "Office Checklist" tool with a Japanese UI. It uses Supabase for the database and login, and sends checklist and approval messages through Slack or Teams.

> **Read this first:** this Next.js version has breaking changes. If you edit code, read the guides in `node_modules/next/dist/docs/` first (see `AGENTS.md`).

## Prerequisites

| Need | Why | Required |
| --- | --- | --- |
| Node.js 20.9 or newer (22 LTS is fine) | Runs Next.js 16 | Yes |
| Git | Clone the repo | Yes |
| Supabase account (free tier works) | Database and magic-link login | Yes |
| Resend account and a verified domain | Sends the magic-link email through Supabase SMTP | Yes, unless you use the dev login script |
| Docker Desktop | Only for the fully local Supabase stack (Part B) | Optional |
| Slack app | Slack notifications and buttons | Optional |
| Microsoft 365 tenant, Entra app, Azure Bot | Teams notifications and buttons | Optional |
| cloudflared | Public HTTPS URL for Slack or Teams callbacks | Only for Slack or Teams testing |

On Windows, if PowerShell says `npm.ps1 cannot be loaded because running scripts is disabled`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use Command Prompt instead.

---

# Part A: First-time setup

## Steps 1-3: clone, install, create the database

**1. Clone the repo and switch to `dev`**

```bash
git clone https://github.com/seinxera11-boop/NextJS-Form-with-Slack-Interactivity.git
cd NextJS-Form-with-Slack-Interactivity
git checkout dev
```

**2. Install packages**

```bash
npm install
```

If npm reports blocked install scripts, approve them with `npm install-scripts approve <package-name>`, using a real package name from the message, not the literal `<pkg>`.

**3. Create the Supabase project and run the migrations**

1. In the [Supabase dashboard](https://supabase.com/dashboard), create a new project and wait until it shows as healthy. Free projects pause after inactivity; if you later see `fetch failed`, restore the project from the dashboard.
2. Open **SQL Editor**, paste the contents of `supabase/migrations/20261001_base_schema.sql`, and run it.
3. Paste and run `supabase/migrations/20261007_teams_configs.sql` second. Order matters: the filenames are dated.
4. Open **Table Editor** and confirm the tables exist (workspaces, admin_users, teams_configs and the rest).

Alternative with the Supabase CLI: `npx supabase link --project-ref <your-project-ref>` then `npx supabase db push`.

## Step 4: create .env.local

Create a file named `.env.local` in the project root (it is git-ignored, so it does not come with the clone). Get the Supabase values from **Project Settings > API**. Never paste secret values into chat, tickets or commits.

| Variable | Value | Needed for |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL, `https://<ref>.supabase.co` | Everything |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key | Everything (note: `ANON`, not `ANNON`) |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (secret, server only) | Admin login, all API routes |
| `NEXT_PUBLIC_PUBLIC_SITE_URL` | `http://localhost:3000`, no trailing slash | Magic-link redirect |
| `SUPER_ADMIN_EMAILS` | Your email, comma-separated for several | Who may open the super-admin area |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_FROM` | Resend: `smtp.resend.com`, 587, `resend`, API key, false | Monthly report email |
| `CRON_SECRET` | Any long random string | **Required.** Protects the daily and monthly cron routes; they return 500 if it is unset |
| `NEXT_PUBLIC_BASE_URL` | Public HTTPS URL of the app, no trailing slash | Slack and Teams only |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | From your Slack app | Slack only |
| `SLACK_SIGNING_SECRET` | Slack app > Basic Information > Signing Secret | **Required for Slack approvals**; the interactivity route returns 500 if unset |
| `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` | From your Entra app registration | Teams only |

Two mistakes cost us time: a service-role key saved under a `NEXT_PUBLIC_` name is exposed to the browser and is not read by the server, and a trailing slash on the site URL produces a broken `//admin/login/callback` redirect.

**Supabase settings the login needs**

- **Authentication > URL Configuration:** set Site URL to `http://localhost:3000` and add `http://localhost:3000/admin/login/callback` to Redirect URLs.
- **Authentication > SMTP:** turn on custom SMTP with host `smtp.resend.com` (no `http://` prefix), port 587, username `resend`, password = your Resend API key, and a sender on a domain verified in Resend. Without this, Supabase's built-in mailer stops after a few emails per hour and shows the "送信上限に達しました" rate-limit message.
- Add your email as an admin: insert a row into `admin_users`, or list it in `SUPER_ADMIN_EMAILS`.

## Steps 5-6: run the app and log in

**5. Start the dev server**

```bash
npm run dev
```

Open `http://localhost:3000`. Restart the server after every change to `.env.local` or `next.config.ts`; neither is reloaded live. For a production check, run `npm run build` then `npm start`.

**6. Log in as admin**

1. Go to `http://localhost:3000/admin/login`, enter an email from `SUPER_ADMIN_EMAILS` or `admin_users`, and click **Send Magic Link**.
2. Open the email and click the link. It expires in an hour and works once.
3. You land in the admin dashboard. Super admins also get the super-admin area.

**No email? Use the dev login script.** It prints a one-time link without sending mail, and refuses any address that is not an admin:

```bash
node --env-file=.env.local scripts/dev-login-link.mjs you@example.com
```

Paste the printed URL into the browser. Use it for local development only.

---

# Part B: Create a dev environment and run it

A dev environment is a copy of the stack that you can break without touching production data. There are two ways to get one. Option 1 is simpler; Option 2 needs Docker but works offline and needs no email setup.

**Rule for both options:** the dev `.env.local` must never contain the production `SUPABASE_SERVICE_ROLE_KEY` or production Slack/Teams credentials. Production values live only in the hosting provider's environment settings (for example Vercel).

## Option 1: a separate hosted Supabase project (recommended)

1. **Create a second Supabase project** named e.g. `office-checklist-dev`. Do not reuse the production project.
2. **Run both migrations** on it, in order (Step 3 above), or `npx supabase link --project-ref <dev-ref>` then `npx supabase db push`.
3. **Create `.env.local`** with the dev project's URL, anon key and service-role key (Step 4 above). Set `NEXT_PUBLIC_PUBLIC_SITE_URL=http://localhost:3000` and put your own address in `SUPER_ADMIN_EMAILS`.
4. **Configure auth on the dev project:** Site URL `http://localhost:3000`, redirect `http://localhost:3000/admin/login/callback`, and custom SMTP (or skip SMTP and use the dev login script).
5. **Work on the `dev` branch**, and run it:

   ```bash
   git checkout dev
   git pull
   npm install
   npm run dev
   ```

6. **Log in** with the magic link or the dev login script (Step 6 above).
7. **Seed data:** open the super-admin area and create a test workspace, then log in as that workspace's admin to try the checklist and approval flow.

## Option 2: a fully local Supabase stack (Docker)

This runs Postgres, Auth and an email catcher on your machine. Nothing leaves your computer, and magic-link emails appear in a local inbox, so Resend is not needed.

1. **Start Docker Desktop**, then in the project root:

   ```bash
   npx supabase init      # once; creates supabase/config.toml
   npx supabase start     # first run downloads images and applies supabase/migrations
   ```

2. **Read the local credentials:**

   ```bash
   npx supabase status
   ```

   Use the printed API URL (normally `http://127.0.0.1:54321`), anon key and service_role key in `.env.local`.
3. **Allow the redirect.** In `supabase/config.toml`, under `[auth]`, set `site_url = "http://localhost:3000"` and add `http://localhost:3000/admin/login/callback` to `additional_redirect_urls`, then run `npx supabase stop` and `npx supabase start` again.
4. **Run the app:** `npm run dev`, open `http://localhost:3000/admin/login`, and send the magic link.
5. **Read the email** in the local inbox the CLI prints (Studio is normally `http://127.0.0.1:54323` and the mail catcher `http://127.0.0.1:54324`), and click the link.
6. **Reset the database any time:** `npx supabase db reset` re-applies every migration to an empty database.

The migration filenames here (`20261001_...`) are shorter than the CLI's usual 14-digit timestamps. If `supabase start` rejects them, rename the files to `20261001000000_base_schema.sql` and `20261007000000_teams_configs.sql`; the order is unchanged.

## Day-to-day dev workflow

| Task | Command |
| --- | --- |
| Start the app | `npm run dev` |
| Lint | `npm run lint` |
| Type and build check before a PR | `npm run build` |
| Get a login link without email | `node --env-file=.env.local scripts/dev-login-link.mjs you@example.com` |
| Public URL for Slack/Teams testing | `cloudflared tunnel --url http://localhost:3000`, then set `NEXT_PUBLIC_BASE_URL` and restart |
| New database change | Add a new dated file in `supabase/migrations/`, run it on the dev project first, then on production |

Branches: do work on `dev` (or a branch off it), open a pull request into `main`, and run `npm run build` first.

---

# Optional: Slack and Microsoft Teams

Slack and Teams call back into your app, so `localhost` is not enough; each needs a public HTTPS URL. Skip this section until the admin login works.

1. Install cloudflared (`winget install --id Cloudflare.cloudflared` on Windows) and open a new terminal so it is on PATH.
2. With `npm run dev` running, start a tunnel: `cloudflared tunnel --url http://localhost:3000`. It prints a `https://<words>.trycloudflare.com` address that changes every restart.
3. Put that address in `NEXT_PUBLIC_BASE_URL` (no trailing slash), then restart the dev server. `next.config.ts` already allows `*.trycloudflare.com`, so buttons work through the tunnel.
4. To log in through the tunnel, add `<tunnel-url>/admin/login/callback` to Supabase Redirect URLs.

**Slack:** create a Slack app, set its OAuth redirect to `<base-url>/api/slack/oauth/callback`, add `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` to `.env.local`, then install it from the admin dashboard.

**Teams:** register an Entra app and an Azure Bot whose messaging endpoint is `<base-url>/api/teams/activities`, add `CLIENT_ID`, `CLIENT_SECRET` and `TENANT_ID`, and upload the Teams app package. The admin panel's setup checklist and test-message button confirm each step. See also `TEAMS_OVERVIEW.md` and `TEAMS_MIGRATION.md`.

# Troubleshooting

Every row below is an error we actually hit while setting this up.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Login returns 500 or "Missing SUPABASE_SERVICE_ROLE_KEY" | The server-only key is missing or under another name | Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local`, restart |
| "Invalid API key" | Key line is malformed, truncated or has stray quotes | Re-copy the service_role key onto one clean line |
| "fetch failed" | Supabase project is paused, or the URL is wrong | Restore the project in the dashboard; check `NEXT_PUBLIC_SUPABASE_URL` |
| "送信上限に達しました" (send limit reached) | Supabase built-in email rate limit | Set up custom SMTP with Resend, or use the dev login script |
| "Error sending magic link email" | Wrong SMTP host (a `http://` prefix), bad password (535), or unverified sender domain (550) | Host `smtp.resend.com`, re-enter the API key, verify the domain in Resend |
| Redirect goes to `//admin/login/callback` | Trailing slash in `NEXT_PUBLIC_PUBLIC_SITE_URL` | Remove the slash, restart |
| Link says invalid or expired | Link older than an hour, or already used | Request a new link |
| Buttons do nothing through the tunnel | The dev server blocks the tunnel origin | Keep `*.trycloudflare.com` in `allowedDevOrigins`, restart |
| Hydration mismatch warning on the login input | A browser extension edits the input | Already silenced with `suppressHydrationWarning`; try a private window |
| `cloudflared` not recognized | Terminal opened before install | Open a new terminal |
| `supabase start` fails | Docker is not running | Start Docker Desktop and retry |

If a secret was ever pasted into chat or committed, rotate it in its dashboard (Resend, Supabase) and update `.env.local`.
