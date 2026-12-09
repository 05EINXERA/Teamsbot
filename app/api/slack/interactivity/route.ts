import { NextRequest, NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { escapeSlack } from "@/lib/slack-text";
import {
  isAllowedSlackResponseUrl,
  parseApprovalPayload,
  slackTeamMatches,
  verifySlackSignature,
} from "@/lib/slack-security";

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

async function registeredTeamIds(resp: {
  workspace_id: string;
  checklist_id: number;
  department_id: number | null;
}): Promise<(string | null)[]> {
  const [ws, cl, dept] = await Promise.all([
    supabaseAdmin.from("workspaces").select("slack_team_id").eq("id", resp.workspace_id).maybeSingle(),
    supabaseAdmin.from("checklist_slack_configs").select("slack_team_id").eq("checklist_id", resp.checklist_id).maybeSingle(),
    resp.department_id == null
      ? Promise.resolve({ data: null })
      : supabaseAdmin.from("department_slack_configs").select("slack_team_id").eq("department_id", resp.department_id).maybeSingle(),
  ]);
  return [ws.data?.slack_team_id ?? null, cl.data?.slack_team_id ?? null, dept.data?.slack_team_id ?? null];
}

/** Post back to Slack's response_url after the HTTP response was sent (Slack needs an ack within 3 s). */
function respondToSlack(responseUrl: unknown, body: Record<string, unknown>) {
  if (!isAllowedSlackResponseUrl(responseUrl)) {
    console.error("[slack/interactivity] refusing to call non-Slack response_url");
    return;
  }
  after(async () => {
    try {
      const res = await fetch(responseUrl as string, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) console.error("[slack/interactivity] response_url returned", res.status);
    } catch (err) {
      console.error("[slack/interactivity] response_url call failed:", err);
    }
  });
}

function approvedBlocks(originalBlocks: unknown, approver: string, reason: string) {
  const blocks = Array.isArray(originalBlocks) ? originalBlocks : [];
  const cleaned = blocks.filter(
    (block) => {
      const id = (block as { block_id?: string } | null)?.block_id;
      return id !== "reason_block" && id !== "actions_block" && id !== "approved_block";
    }
  );
  cleaned.push({
    type: "section",
    block_id: "approved_block",
    text: { type: "mrkdwn", text: `${escapeSlack(approver)}が承認しました
*コメント:* ${escapeSlack(reason)}` },
  });
  return cleaned;
}

export async function POST(req: NextRequest) {
  // Raw body is required for the signature; never parse before verifying.
  const rawBody = await req.text();

  const sig = verifySlackSignature({
    signingSecret: process.env.SLACK_SIGNING_SECRET,
    timestamp: req.headers.get("x-slack-request-timestamp"),
    signature: req.headers.get("x-slack-signature"),
    rawBody,
  });
  if (sig === "misconfigured") {
    console.error("[slack/interactivity] SLACK_SIGNING_SECRET not set; refusing request");
    return NextResponse.json({ error: "Slack not configured" }, { status: 500 });
  }
  if (sig !== "ok") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = parseApprovalPayload(rawBody);
  if (!parsed.ok) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const { payload, responseId } = parsed;

  // The click must come from a Slack team registered for this response's scope.
  const { data: resp, error: respErr } = await supabaseAdmin
    .from("responses")
    .select("id, workspace_id, checklist_id, department_id")
    .eq("id", responseId)
    .maybeSingle();
  if (respErr) {
    console.error("[slack/interactivity] response lookup failed:", respErr);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
  if (!resp || !slackTeamMatches(payload.team.id, await registeredTeamIds(resp))) {
    console.error("[slack/interactivity] team/response mismatch", { team: payload.team.id, responseId });
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const reason =
    payload.state?.values?.reason_block?.input_reason?.value || "コメントありませんでした。";

  const showStored = async () => {
    const { data: stored } = await supabaseAdmin
      .from("response_approvals")
      .select("approved_by, reason")
      .eq("response_id", responseId)
      .maybeSingle();
    if (!stored) return false;
    respondToSlack(payload.response_url, {
      replace_original: true,
      blocks: approvedBlocks(payload.message?.blocks, stored.approved_by ?? "", stored.reason ?? ""),
    });
    return true;
  };

  // Retry / double click: keep the stored approver, do not overwrite.
  if (await showStored()) {
    console.log("[slack/interactivity] already processed response_id:", responseId);
    return NextResponse.json({ ok: true });
  }

  const fallbackName = payload.user.username || payload.user.name || payload.user.id;
  const userName = await resolveUserName(payload.team.id, payload.user.id, fallbackName);

  const { error } = await supabaseAdmin
    .from("response_approvals")
    .insert({ response_id: responseId, reason, approved_by: userName });

  if (error) {
    if (error.code === "23505" && (await showStored())) {
      return NextResponse.json({ ok: true });
    }
    console.error("DB登録エラー:", error);
    // Do not claim approval: leave the message as is and tell the clicker.
    respondToSlack(payload.response_url, {
      response_type: "ephemeral",
      replace_original: false,
      text: "承認を保存できませんでした。もう一度お試しください。",
    });
    return NextResponse.json({ ok: false }, { status: 200 });
  }

  respondToSlack(payload.response_url, {
    replace_original: true,
    blocks: approvedBlocks(payload.message?.blocks, userName, reason),
  });

  return NextResponse.json({ ok: true });
}
