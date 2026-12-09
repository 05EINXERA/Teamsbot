import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isSlackResponseUrl, verifySlackSignature } from "@/lib/slack-verify";

async function findBotTokenForTeam(teamId: string): Promise<string | null> {

  const { data: checklistConfigs } = await supabaseAdmin
    .from("checklist_slack_configs")
    .select("bot_token")
    .eq("slack_team_id", teamId)
    .limit(1);

  if (checklistConfigs?.[0]?.bot_token) return checklistConfigs[0].bot_token;

  const { data: deptConfigs } = await supabaseAdmin
    .from("department_slack_configs")
    .select("bot_token")
    .eq("slack_team_id", teamId)
    .limit(1);

  if (deptConfigs?.[0]?.bot_token) return deptConfigs[0].bot_token;

  const { data: workspace } = await supabaseAdmin
    .from("workspaces")
    .select("id")
    .eq("slack_team_id", teamId)
    .maybeSingle();

  if (!workspace) return null;

  const { data: config } = await supabaseAdmin
    .from("slack_configs")
    .select("bot_token")
    .eq("workspace_id", workspace.id)
    .maybeSingle();

  return config?.bot_token ?? null;
}

async function resolveUserName(teamId: string, userId: string, fallback: string) {
  const botToken = await findBotTokenForTeam(teamId);

  if (!botToken) {
    console.error("[slack/interactivity] no bot_token resolvable for slack_team_id:", teamId);
    return fallback;
  }

  try {
    const res = await fetch(
      `https://slack.com/api/users.info?user=${userId}`,
      { headers: { Authorization: `Bearer ${botToken}` } }
    );
    const data = await res.json();

    if (!data.ok) {
      console.error("[slack/interactivity] users.info error:", data.error);
      return fallback;
    }

    console.log("[slack/interactivity] users.info real_name:", data.user?.profile?.real_name, "| display_name:", data.user?.profile?.display_name);
    return data.user?.profile?.real_name || data.user?.real_name || fallback;
  } catch (err) {
    console.error("[slack/interactivity] users.info failed:", err);
    return fallback;
  }
}

/**
 * Slack team ids that legitimately own this submission: the workspace's own
 * team plus any per-checklist / per-department Slack connection.
 */
async function teamIdsForResponse(responseId: number): Promise<Set<string> | null> {
  const { data: response } = await supabaseAdmin
    .from("responses")
    .select("workspace_id, checklist_id, department_id")
    .eq("id", responseId)
    .maybeSingle();
  if (!response) return null;

  const ids = new Set<string>();
  const add = (v: string | null | undefined) => { if (v) ids.add(v); };

  const [{ data: ws }, { data: cl }, { data: dept }] = await Promise.all([
    supabaseAdmin.from("workspaces").select("slack_team_id").eq("id", response.workspace_id).maybeSingle(),
    supabaseAdmin.from("checklist_slack_configs").select("slack_team_id").eq("checklist_id", response.checklist_id),
    response.department_id
      ? supabaseAdmin.from("department_slack_configs").select("slack_team_id").eq("department_id", response.department_id)
      : Promise.resolve({ data: [] as { slack_team_id: string | null }[] }),
  ]);
  add(ws?.slack_team_id);
  (cl ?? []).forEach((r) => add(r.slack_team_id));
  (dept ?? []).forEach((r) => add(r.slack_team_id));
  return ids;
}

export async function POST(req: NextRequest) {
  // Only genuine Slack requests are accepted. The signature covers the raw
  // body, so read it as text first and parse it ourselves.
  const rawBody = await req.text();
  if (!verifySlackSignature(req, rawBody)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let payload: any;
  let parsedValue: any;
  try {
    payload = JSON.parse(new URLSearchParams(rawBody).get("payload") ?? "");
    parsedValue = JSON.parse(payload.actions?.[0]?.value || "{}");
  } catch {
    return NextResponse.json({ error: "bad payload" }, { status: 400 });
  }

  // response_url is attacker-influenced input from our point of view; only
  // ever call back to Slack itself.
  if (!isSlackResponseUrl(payload.response_url) || !payload.team?.id || !payload.user?.id) {
    return NextResponse.json({ error: "bad payload" }, { status: 400 });
  }

  const response_id = Number(parsedValue.response_id);
  if (!Number.isInteger(response_id)) {
    return NextResponse.json({ error: "bad payload" }, { status: 400 });
  }

  // The click must come from the Slack workspace that owns this submission.
  // A signature alone is not enough: anyone who installs this Slack app in
  // their own workspace gets validly signed clicks.
  const owners = await teamIdsForResponse(response_id);
  if (!owners || !owners.has(payload.team.id)) {
    console.warn("[slack/interactivity] team/response mismatch", { team: payload.team.id, response_id });
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (response_id) {
    const { data: existing } = await supabaseAdmin
      .from("response_approvals")
      .select("id")
      .eq("response_id", response_id)
      .maybeSingle();

    if (existing) {
      console.log("[slack/interactivity] already processed response_id:", response_id, "— skipping duplicate/retry");
      return NextResponse.json({ ok: true });
    }
  }

  // 👤 Slack user
  const fallbackName = payload.user.username || payload.user.name;
  const userName = await resolveUserName(payload.team.id, payload.user.id, fallbackName);

  // 📝 Reason input
  const reason =
    payload.state?.values?.reason_block?.input_reason?.value || "コメントありませんでした。";

  // ✅ 1. STORE IN DATABASE
  if (response_id) {
    const { error } = await supabaseAdmin
      .from("response_approvals")
      .insert({
        response_id,
        reason,
        approved_by: userName,
      });

    if (error) {
      console.error("DB登録エラー:", error);
    }
  }

  // 📦 Original message
  const originalBlocks = payload.message.blocks;

  // ❌ Remove input + button + any previous confirmation block
  const cleanedBlocks = originalBlocks.filter(
    (block: any) =>
      block.block_id !== "reason_block" &&
      block.block_id !== "actions_block" &&
      block.block_id !== "approved_block"
  );

  // ✅ Add final message
  cleanedBlocks.push({
    type: "section",
    block_id: "approved_block",
    text: {
      type: "mrkdwn",
      text: `${userName}が承認しました\n*コメント:* ${reason}`,
    },
  });

  // 🔁 Update Slack message
  await fetch(payload.response_url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      replace_original: true,
      blocks: cleanedBlocks,
    }),
  });

  return NextResponse.json({ ok: true });
}