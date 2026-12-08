// DEV ONLY: exercise the Teams bot endpoint locally, with no Microsoft account.
//
// It plays the part of Teams: posts install / message / card-click activities to
// the bot endpoint, captures the bot's replies on a fake Teams service, and
// checks the database after each step. Everything it creates is deleted again.
//
// The bot normally rejects any request without a valid Microsoft token. To let
// this script in, the dev server must run with the SDK's dev switch ON:
//
//   DANGEROUSLY_ALLOW_UNAUTHENTICATED_REQUESTS=true npx next dev -p 3100
//   node --env-file=.env.local scripts/test-teams-local.mjs http://localhost:3100
//
// That switch turns signature checking OFF. Never set it on a server that is
// reachable from the internet (no tunnel, never in Vercel env vars).
//
// It writes to the Supabase project in .env.local (rows named "local-test").

import http from "node:http";
import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const base = (process.argv[2] || "http://localhost:3100").replace(/\/+$/, "");
const endpoint = `${base}/api/teams/activities`;

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)) {
  console.error("Refusing to run: the target must be http://localhost[:port]. This script is for local use only.");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase env. Run with: node --env-file=.env.local scripts/test-teams-local.mjs");
  process.exit(1);
}
const db = createClient(url, key);

// ---------------------------------------------------------- fake Teams API ----

const received = [];
const mock = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { /* not JSON */ }
    received.push({ method: req.method, path: req.url, body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: `mock-${received.length}` }));
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const serviceUrl = `http://127.0.0.1:${mock.address().port}/`;

const botReplies = () =>
  received.filter((r) => r.method === "POST" && /\/activities/.test(r.path)).map((r) => r.body?.text ?? JSON.stringify(r.body));

async function waitForReply(sinceCount, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const now = botReplies();
    if (now.length > sinceCount) return now.slice(sinceCount);
    await new Promise((r) => setTimeout(r, 150));
  }
  return [];
}

// -------------------------------------------------------------- bookkeeping ----

let failures = 0;
const check = (ok, label, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? `  -> ${detail}` : ""}`);
};
const skip = (label, why) => console.log(`  SKIP  ${label}  (${why})`);

const stamp = Date.now();
const conversationId = `19:localtest${stamp}@thread.tacv2`;
const created = { responseIds: [], codes: [] };

// ---------------------------------------------------------------- activities ----

function baseActivity(type, tenantId, extra = {}) {
  return {
    type,
    id: `local-${stamp}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    serviceUrl,
    channelId: "msteams",
    from: { id: "29:local-test-user", name: "Local Tester", aadObjectId: "00000000-0000-0000-0000-000000000001" },
    conversation: { id: conversationId, conversationType: "channel", tenantId, name: "local-test channel", isGroup: true },
    recipient: { id: "28:local-test-bot", name: "Office Checklist" },
    channelData: { tenant: { id: tenantId } },
    ...extra,
  };
}

async function post(activity) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(activity),
  });
  let body = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { status: res.status, body };
}

const mentionText = (text) => ({
  text: `<at>Office Checklist</at> ${text}`,
  entities: [
    { type: "mention", text: "<at>Office Checklist</at>", mentioned: { id: "28:local-test-bot", name: "Office Checklist" } },
  ],
});

const approveClick = (tenantId, responseId, reason) =>
  baseActivity("invoke", tenantId, {
    name: "adaptiveCard/action",
    value: {
      action: {
        type: "Action.Execute",
        verb: "approve",
        data: { verb: "approve", response_id: responseId, reason },
      },
    },
  });

const textOf = (r) => JSON.stringify(r.body ?? "");

// -------------------------------------------------------------------- run ----

async function main() {
  console.log(`Target: ${endpoint}`);
  console.log(`Fake Teams service: ${serviceUrl}\n`);

  // 0. Is the dev switch on? Without a token the bot must otherwise answer 401.
  const probe = await post(baseActivity("message", "probe", { text: "ping" }));
  if (probe.status === 401) {
    console.error(
      "The bot answered 401: signature checking is still on.\n" +
      "Start the dev server with DANGEROUSLY_ALLOW_UNAUTHENTICATED_REQUESTS=true (see the header of this file)."
    );
    process.exitCode = 2;
    return;
  }
  if (probe.status >= 500) {
    console.error(`The bot answered ${probe.status} (${textOf(probe)}). Check CLIENT_ID / CLIENT_SECRET / TENANT_ID and the dev server log.`);
    process.exitCode = 2;
    return;
  }

  // A workspace that already has a tenant: claiming then changes nothing on it.
  const { data: ws } = await db
    .from("workspaces")
    .select("id, name, teams_tenant_id")
    .not("teams_tenant_id", "is", null)
    .limit(1)
    .maybeSingle();
  if (!ws) {
    console.error("No workspace has a Teams tenant set. Set one in /super-admin first, then re-run.");
    process.exitCode = 2;
    return;
  }
  const tenantId = ws.teams_tenant_id;
  console.log(`Using workspace "${ws.name}" (tenant ${tenantId})\n`);

  // 1. Install event -> stored unclaimed.
  console.log("1. App installed in a channel");
  let n = botReplies().length;
  let r = await post(baseActivity("installationUpdate", tenantId, { action: "add" }));
  check(r.status === 200, "endpoint accepts installationUpdate", `HTTP ${r.status}`);
  const { data: inst1 } = await db.from("teams_installations").select("workspace_id, tenant_id").eq("conversation_id", conversationId).maybeSingle();
  check(!!inst1, "installation row stored");
  check(inst1 && inst1.workspace_id === null, "stored unclaimed (no workspace yet)");
  check(inst1?.tenant_id === tenantId, "tenant id recorded from the activity");
  const greet = await waitForReply(n);
  check(greet.length > 0, "bot sent its welcome reply", greet[0]?.slice(0, 40));

  // 2. Wrong code is refused.
  console.log("\n2. Wrong claim code");
  n = botReplies().length;
  r = await post(baseActivity("message", tenantId, mentionText("ZZZZZZZZ")));
  const bad = await waitForReply(n);
  check(bad.some((t) => /無効|期限切れ/.test(t)), "bot says the code is invalid", bad[0]?.slice(0, 40));
  const { data: inst2 } = await db.from("teams_installations").select("workspace_id").eq("conversation_id", conversationId).maybeSingle();
  check(inst2?.workspace_id === null, "channel is still unclaimed");

  // 3. Valid code from the WRONG tenant is refused.
  console.log("\n3. Valid code from a different tenant");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const makeCode = () => Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
  const code1 = makeCode();
  await db.from("teams_claim_codes").insert({ code: code1, workspace_id: ws.id, created_by: "local-test", expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
  created.codes.push(code1);
  n = botReplies().length;
  const otherTenant = "11111111-2222-3333-4444-555555555555";
  await post({ ...baseActivity("message", otherTenant, mentionText(code1)) });
  const mism = await waitForReply(n);
  check(mism.some((t) => /別の Microsoft 365 テナント/.test(t)), "bot refuses a foreign tenant", mism[0]?.slice(0, 50));
  const { data: inst3 } = await db.from("teams_installations").select("workspace_id").eq("conversation_id", conversationId).maybeSingle();
  check(inst3?.workspace_id === null, "channel was NOT linked");

  // 4. Valid code from the right tenant links the channel.
  console.log("\n4. Valid claim code");
  const code2 = makeCode();
  await db.from("teams_claim_codes").insert({ code: code2, workspace_id: ws.id, created_by: "local-test", expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
  created.codes.push(code2);
  n = botReplies().length;
  await post(baseActivity("message", tenantId, mentionText(code2)));
  const ok = await waitForReply(n);
  check(ok.some((t) => /連携しました/.test(t)), "bot confirms the workspace is linked", ok[0]?.slice(0, 50));
  const { data: inst4 } = await db.from("teams_installations").select("workspace_id").eq("conversation_id", conversationId).maybeSingle();
  check(inst4?.workspace_id === ws.id, "channel linked to the workspace");
  const { data: used } = await db.from("teams_claim_codes").select("used_at").eq("code", code2).maybeSingle();
  check(!!used?.used_at, "code marked as used");

  // 5. Approve button.
  console.log("\n5. Approve button");
  r = await post(approveClick(tenantId, 999999999, "x"));
  check(/見つかりません/.test(textOf(r)), "unknown response id is rejected", textOf(r).slice(0, 60));

  const { data: checklist } = await db.from("checklists").select("id").eq("workspace_id", ws.id).limit(1).maybeSingle();
  if (!checklist) {
    skip("approve a real submission", `workspace "${ws.name}" has no checklist; create one in /admin and re-run`);
    return;
  }
  const { data: resp, error: respErr } = await db
    .from("responses")
    .insert({ checklist_id: checklist.id, submitted_by: "local-test", workspace_id: ws.id })
    .select("id")
    .single();
  if (respErr) { check(false, "create test submission", respErr.message); return; }
  created.responseIds.push(resp.id);

  r = await post(approveClick(otherTenant, resp.id, "forged"));
  check(/権限がありません/.test(textOf(r)), "click from another tenant is refused", textOf(r).slice(0, 60));
  let { data: appr } = await db.from("response_approvals").select("id").eq("response_id", resp.id).maybeSingle();
  check(!appr, "no approval stored for the forged click");

  r = await post(approveClick(tenantId, resp.id, "ローカルテスト"));
  check(/承認しました/.test(textOf(r)), "click from the right tenant approves", textOf(r).slice(0, 70));
  ({ data: appr } = await db.from("response_approvals").select("approved_by, reason").eq("response_id", resp.id).maybeSingle());
  check(!!appr, "approval stored");
  check(appr?.approved_by === "Local Tester", "approver name taken from the activity", appr?.approved_by);
  check(appr?.reason === "ローカルテスト", "reason text from the card input stored", appr?.reason);

  r = await post(approveClick(tenantId, resp.id, "again"));
  check(/既に承認済み/.test(textOf(r)), "second click is ignored", textOf(r).slice(0, 50));
  const { count } = await db.from("response_approvals").select("id", { count: "exact", head: true }).eq("response_id", resp.id);
  check(count === 1, "still exactly one approval row", String(count));
}

try {
  await main();
} catch (err) {
  failures++;
  console.error("\nTest run crashed:", err);
} finally {
  // Remove everything this run created.
  for (const id of created.responseIds) {
    await db.from("response_approvals").delete().eq("response_id", id);
    await db.from("responses").delete().eq("id", id);
  }
  for (const c of created.codes) await db.from("teams_claim_codes").delete().eq("code", c);
  await db.from("teams_installations").delete().eq("conversation_id", conversationId);
  mock.close();
  console.log(`\nCleaned up test rows. ${failures ? `${failures} check(s) FAILED` : "All checks passed"}.`);
  if (process.exitCode === undefined && failures) process.exitCode = 1;
}
