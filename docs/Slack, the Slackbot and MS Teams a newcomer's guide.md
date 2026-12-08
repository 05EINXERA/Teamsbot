# Slack, the Slackbot and MS Teams: a newcomer's guide

Dec 7, 2026 · @seiko denki

## The big picture

This app is an office closing checklist that reports to chat, so a manager can approve what the last person to leave submitted. The screen text is Japanese. It is built with Next.js 16 and Supabase (database and login), and hosted on Vercel.

1. An admin builds a checklist at `/admin`.
2. A staff member fills it in at `/office-checklist/[id]`, with no login.
3. The app saves the answers and posts to chat.
4. A manager clicks **承認** (Approve) in chat, and the app records who approved and why.
5. If nothing was submitted on a weekday, the app posts a reminder.

**Three kinds of chat channel.** Every connection in the app is for one of these.

| Channel | What arrives there | Has a button |
| --- | --- | --- |
| Approval (承認) | Unchecked items, the comment, a reason box and 承認 | Yes |
| Security (セキュリティ) | One line saying who left last and what was unchecked | No |
| Reminder (リマインダー) | Checklists with no submission today | No |

**Words used in this guide**

| Term | Meaning |
| --- | --- |
| Workspace | One customer of this app (a row in the `workspaces` table). Not the same thing as a Slack workspace. |
| Slack app | The app registered at api.slack.com that customers authorize |
| Incoming webhook | A secret URL; sending JSON to it posts a message in one fixed channel |
| Bot token | A key the app uses to call Slack's API |
| Block Kit | Slack's JSON format for messages with inputs and buttons |
| Interactivity URL | The address Slack calls when someone clicks a button |

## How Slack is implemented

Slack support has four parts: connect a channel, work out where to send, send the message, and receive the Approve click. It uses plain `fetch` calls, with no Slack SDK.

&#91;embedded content: Slack round trip · submit, post, click, record\]

### One-time setup of the Slack app

The code expects these settings at api.slack.com. They live in Slack, not in the repo.

- **OAuth redirect URL:** `<base URL>/api/slack/oauth/callback`
- **Incoming Webhooks:** on
- **Interactivity Request URL:** `<base URL>/api/slack/interactivity`. Without it the 承認 button does nothing. `setup.md` does not mention this one.
- **Environment variables:** `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `NEXT_PUBLIC_BASE_URL`

### Connecting a channel

1. An admin clicks **接続** (Connect) next to Approval, Security or Reminder.
2. `/api/slack/install` redirects to Slack's permission screen. A `state` value such as `acme:approval:dept:12` remembers what was being connected.
3. The admin picks a Slack channel, and Slack returns to `/api/slack/oauth/callback` with a temporary code.
4. The callback exchanges the code for a **webhook URL** and a **bot token**, then saves them.

Each channel type is connected separately. An Approval connect always replaces the stored bot token. Security and Reminder replace it only if none exists or it is the same Slack team.

### Three levels of settings

The most specific setting wins. `getWebhookUrl()` in `lib/slack-helpers.ts` checks them in this order, separately for each channel type.

| Order | Level | Table | Where the admin sets it |
| --- | --- | --- | --- |
| 1 | One checklist | `checklist_slack_configs` | Settings tab |
| 2 | One department | `department_slack_configs` | Departments tab |
| 3 | Whole workspace (default) | `slack_configs` | Settings tab |

If no level has a URL, that message is silently skipped. Daily reminders differ slightly: a checklist's own reminder channel wins, otherwise each of its departments is reminded.

### Sending messages

| Trigger | Code | Sends |
| --- | --- | --- |
| Form submitted | `app/api/checklist/route.ts` | Approval message with `<!channel>`, plus the security line |
| Weekdays 14:15 UTC (23:15 in Japan) | `app/api/cron/daily-check/route.ts` | One reminder per channel; skips holidays and repeat runs |

The monthly report is an email, not a Slack message.

### Receiving the Approve click

`app/api/slack/interactivity/route.ts` does this:

1. Reads the `response_id` hidden in the button's value.
2. Stops if that response is already approved.
3. Gets the approver's real name from Slack (`users.info`).
4. Saves the name and reason to `response_approvals`.
5. Rewrites the Slack message: the box and button disappear, and "○○が承認しました" (approved by ○○) appears.

## How the Slackbot is implemented

There is no separate chatbot program: the "Slackbot" is the Slack app plus a few routes in this Next.js project. It does not read messages, answer questions or offer slash commands. (It is also unrelated to Slack's built-in Slackbot.) It posts messages and reacts to one button.

It has three pieces, and each uses a different credential.

| Piece | Used for | What it relies on |
| --- | --- | --- |
| Posting | Approval, security and reminder messages | The channel's webhook URL |
| Listening | The 承認 click | Slack calling the Interactivity Request URL |
| Looking up | The approver's real name | The bot token, with `users.info` |

**Permissions requested at install:** `chat:write`, `incoming-webhook`, `channels:read`, `users:read`, `users.profile:read`. The code never calls anything that needs `chat:write` or `channels:read`, so those two look removable.

**The approval message** is Block Kit, built inside `app/api/checklist/route.ts`:

| Block | Content |
| --- | --- |
| Section | `<!channel>` mention |
| Header | "(department)の (name) さんから新しい提出があります" (new submission) |
| Section | Unchecked items or "all tasks done", plus the comment |
| Input `reason_block` | The approver's reason |
| Actions `actions_block` | 承認 button, carrying `response_id`, `checklist_id`, `submitted_by` |

The click handler finds these blocks by their IDs to remove them. If you rename `reason_block` or `actions_block`, change both files.

## What we are trying to achieve with Microsoft Teams

The goal is to let a customer who uses Teams get the same approval, security and reminder flow that Slack customers get. Each workspace chooses one through `workspaces.messaging_provider` (`slack` by default, or `teams`). Slack code stays, so customers can switch one at a time.

**Why this is more than swapping a URL.** Teams is retiring its old connector webhooks, and the replacement Workflows webhooks cannot send a button click back to the app. So Teams needs a real bot: it is installed into a channel, and the app remembers that channel's **conversation ID**.

| Topic | Slack | Microsoft Teams |
| --- | --- | --- |
| Connect a channel | Click Connect and approve | Install the app, then post a one-time code in the channel |
| Stored per channel | Webhook URL and bot token | Conversation ID |
| App credentials | Client ID and secret, then a token per install | One Entra app: `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` |
| Message format | Block Kit | Adaptive Card |
| Click arrives at | `/api/slack/interactivity` | `/api/teams/activities` |
| Sender verified | No | Yes, by the Teams SDK |
| After approval | Message is rewritten | A confirmation is returned; the button stays |
| `@channel` ping | Yes | No |

**Connecting a Teams channel**

1. Someone with permission installs the app in a channel. The app records it as not yet linked.
2. The main admin issues an 8-character code in Settings. It lasts 30 minutes and works once.
3. The admin posts the code in the channel, mentioning the bot. The channel is now linked to the workspace and its Microsoft tenant (the customer's organization).
4. The admin assigns the approval, security and reminder channels, selects Teams, and saves.

The routing order is the same as Slack (checklist, department, workspace). The admin screen currently edits only the workspace level.

### Where Teams stands

The code is written, but I found no record of it running against a real Teams account.

- **Built:** bot endpoint, approval card, claim codes, reminders, admin panel, database tables, and a test-message button.
- **Added after the 18 November status note, not yet committed:** `scripts/build-teams-package.mjs` (makes the app zip), `scripts/test-teams-local.mjs` (imitates Teams locally), and a Teams tenant field in the super-admin screen.
- **Credentials:** `CLIENT_ID`, `CLIENT_SECRET` and `TENANT_ID` now have values in `.env.local`. Whether they work is not checked. The 18 November note listed them as missing.

**Next steps**

- [ ] Confirm the Entra app and Azure Bot exist, with the messaging endpoint set to `<base URL>/api/teams/activities`
- [ ] Run the local test script (only on localhost: it needs sign-in checks switched off)
- [ ] Build the app package and install it in a real Teams channel
- [ ] Link the channel, assign roles and send a test message
- [ ] Submit a checklist, approve it in Teams and test the reminder

## Where to start in the code

Read `app/api/checklist/route.ts` first: one submission passes through it to either Slack or Teams.

| File | What it does |
| --- | --- |
| `app/api/checklist/route.ts` | Saves a submission and posts it |
| `app/api/slack/install/route.ts` | Starts the Slack connection |
| `app/api/slack/oauth/callback/route.ts` | Saves webhook URL and token |
| `app/api/slack/interactivity/route.ts` | Handles the Slack Approve click |
| `lib/slack-helpers.ts` | Picks the Slack channel |
| `app/admin/SlackConnectPanel.tsx` | The three Connect buttons |
| `app/api/cron/daily-check/route.ts` | Reminders for both providers |
| `lib/teams-app.ts` | All incoming Teams events |
| `lib/teams-adapter.ts` | Runs the Teams SDK inside Next.js |
| `lib/teams-cards.ts` | Teams approval card |
| `lib/teams-helpers.ts` | Picks the Teams channel and provider |
| `lib/teams-installations.ts` | Installs and claim codes |
| `app/api/teams/` | Teams endpoint, settings, claim code, test |

Before editing any code, read `AGENTS.md`: this Next.js version differs from older ones. For setup, see `setup.md`.

### Known problems to fix

These come from reading the code; none was tested by attacking a running app. The first two matter most before real customers rely on approvals.

| Problem | What could happen |
| --- | --- |
| The interactivity route does not check Slack's signature | Anyone who knows the URL can fake an approval, or make the server call an address of their choice (`response_url`) |
| The Slack install and callback routes require no login | Someone who knows a workspace's short name could point its notifications at their own Slack channel |
| Admin APIs send bot tokens and webhook URLs to the browser | Any signed-in admin, including sub-admins for some of them, can read these secrets |
| Slack send results are not checked | A removed or revoked webhook fails with no error |
| The click handler does database and Slack calls before replying | Slack expects a reply within 3 seconds, so a slow request can show an error to the approver |
