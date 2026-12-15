---
name: integration-safety
description: "Use when changing Slack or Microsoft Teams code, outbound webhooks/fetches, cron jobs, the monthly CSV/email report, OAuth, claim codes, or anything that renders user-supplied text into Slack mrkdwn, Adaptive Cards or CSV. Checklist for inbound authenticity, replay, SSRF allow-lists, output escaping, delivery failure handling, idempotency and JST date logic."
metadata:
  owner: project
  version: "1.0.0"
---

# Integration safety (Slack, Teams, cron, email/CSV)

Lessons from the 2026-12-09 audit (SEC-01/06/09, INT-01..06, BUG-01..09). Apply each item that matches your change.

## Inbound requests
- **Slack** (`/api/slack/interactivity`): read the **raw body** (`await req.text()`), verify `X-Slack-Signature` = `v0=` + HMAC-SHA256(`SLACK_SIGNING_SECRET`, `v0:{X-Slack-Request-Timestamp}:{body}`) with `crypto.timingSafeEqual`, reject if timestamp older than 5 min, *then* parse `payload`. Bind the action to the owning workspace: `payload.team.id` must equal that workspace's stored Slack team id. Missing `SLACK_SIGNING_SECRET` -> fail closed (500), not open.
- **Teams** (`/api/teams/activities`): the SDK validates the Bot Framework JWT. `DANGEROUSLY_ALLOW_UNAUTHENTICATED_REQUESTS` must never be set outside local mock tests. Authorize `card.action` by tenant **and** conversation ownership; cap user text lengths.
- **Cron** (`/api/cron/*`): `if (!secret || !safeEqual(header, \`Bearer ${secret}\`)) return 401`. Never return emails/PII or raw `err.message` in the body.
- Parse failures (`JSON.parse`, `req.json()`, missing `actions`) -> 400/200-ignore, never an unhandled 500 (Slack/Teams retry on 5xx).
- Slack must be answered within 3 s: do minimal work before responding or bound it.

## Outbound requests
- **SSRF:** server-side fetches of stored or inbound URLs (`response_url`, `webhook_url`) are allow-listed: `https://hooks.slack.com/` (+ `https://slack.com/` for `response_url` only if needed). Reject other schemes/hosts at **write time** (settings PATCH) and re-check at send time.
- Check `res.ok` for every webhook/API call; wrap each send in its own try/catch (`Promise.allSettled`) so one failure does not skip the next or turn a saved submission into a 500.
- Once the DB write succeeded, the user-facing response must be success even if notification fails; log and (optionally) mark the response for retry. Awaited work is fine on Vercel; un-awaited work is lost after the response.
- Cache hazards: never memoize a rejected promise (`lib/teams-app.ts` `appPromise`) — reset on failure.

## Output escaping
- **Slack mrkdwn:** escape `&`, `<`, `>` in all user text (`submitted_by`, `reason`, titles, department/user names) and neutralize `<!channel>`, `<!here>`, `<!everyone>`, `<@U..>`, `<url|text>`. Cap lengths (name 100, reason 1000).
- **Adaptive Cards (Teams):** treat text as plain; avoid markdown/links from user input; cap lengths.
- **CSV:** prefix cells starting with `=`, `+`, `-`, `@`, tab or CR with `'`; keep the UTF-8 BOM (Excel + Japanese); double quotes. Paginate reads (`.range`) beyond 1000 rows.

## Idempotency and failure handling
- Claim-then-work patterns (`reminder_runs`) must release the claim if work fails, treat only unique violation `23505` as "already done", and isolate failures per workspace.
- Approvals: unique `response_approvals.response_id` is the arbiter. On insert error, **do not** update the Slack/Teams message as approved; map `23505` to "already approved" and show the stored approver.
- Check every Supabase `{ error }` before using `data`; a failed read must not be interpreted as "nothing found" (false reminders).

## Dates
- Users are in Japan (JST, UTC+9). Cron `15 14 * * 1-5` UTC = 23:15 JST. Compute "today", weekend, holiday and month ranges in `Asia/Tokyo`; use half-open ranges (`>= start`, `< next`). Add tests with timestamps around 15:00 UTC and month ends.

## Secrets and logs
- Never log tokens, webhook URLs, signing secrets, full payloads or personal names. Redact in errors. Do not echo env values in docs or tracker files.
- **Secret-scanner-safe test fixtures:** never commit literal dummy strings that match provider secret formats (e.g. Slack webhooks `https://hooks.slack.com/services/T<8+>/B<8+>/<24+>`, `xoxb-` tokens, API keys) in tests or docs — GitHub Push Protection blocks the push. Use short synthetic segments (e.g. `.../services/T1/B2/test-token`) or assemble long segments dynamically in code.

## Teams/Slack parity
Changes to one provider's path usually need the mirror change (`lib/slack-helpers.ts` <-> `lib/teams-helpers.ts`, `app/api/slack/*` <-> `lib/teams-app.ts`). Update `.dev/discovery/09-slack-vs-teams-parity.md`.
