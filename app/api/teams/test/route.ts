import { NextRequest, NextResponse } from "next/server";
import { MessageActivity } from "@microsoft/teams.api";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getUserContext } from "@/lib/auth-helpers";
import { getTeamsApp } from "@/lib/teams-app";

export const runtime = "nodejs";

const ROLES = [
  { role: "approval", label: "承認チャンネル" },
  { role: "security", label: "セキュリティチャンネル" },
  { role: "reminder", label: "リマインダーチャンネル" },
] as const;

type RoleResult = {
  role: string;
  label: string;
  status: "sent" | "skipped" | "failed";
  error?: string;
};

/**
 * Post a plain test message to each channel assigned to this workspace
 * (main admin only). Sends text only: no Approve button, so nothing in the
 * test can write an approval.
 */
export async function POST(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  if (!ctx.isMainAdmin) {
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });
  }

  if (!process.env.CLIENT_ID || !process.env.CLIENT_SECRET || !process.env.TENANT_ID) {
    return NextResponse.json(
      { error: "Botの認証情報（CLIENT_ID / CLIENT_SECRET / TENANT_ID）が未設定です" },
      { status: 400 }
    );
  }

  const [{ data: config }, { data: owned }] = await Promise.all([
    supabaseAdmin
      .from("teams_configs")
      .select("approval_conversation_id, security_conversation_id, reminder_conversation_id")
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle(),
    supabaseAdmin
      .from("teams_installations")
      .select("conversation_id")
      .eq("workspace_id", ctx.workspaceId)
      .is("removed_at", null),
  ]);
  const ownedIds = new Set((owned ?? []).map((r) => r.conversation_id));

  let app;
  try {
    app = await getTeamsApp();
  } catch (err) {
    console.error("[teams] test: app init failed:", err);
    return NextResponse.json({ error: "Teams Botの初期化に失敗しました" }, { status: 500 });
  }

  // The same conversation can serve several roles; only message it once.
  const sentTo = new Map<string, RoleResult["status"]>();
  const results: RoleResult[] = [];

  for (const { role, label } of ROLES) {
    const conversationId = config?.[`${role}_conversation_id` as keyof typeof config] as
      | string
      | null
      | undefined;

    if (!conversationId || !ownedIds.has(conversationId)) {
      results.push({ role, label, status: "skipped" });
      continue;
    }
    if (sentTo.has(conversationId)) {
      results.push({ role, label, status: sentTo.get(conversationId)! });
      continue;
    }

    try {
      await app.send(
        conversationId,
        new MessageActivity(
          `✅ テスト送信: 「${ctx.workspaceName}」の${label}に接続できました（${ctx.email} が送信）。`
        )
      );
      sentTo.set(conversationId, "sent");
      results.push({ role, label, status: "sent" });
    } catch (err) {
      console.error(`[teams] test send to ${role} failed:`, err);
      sentTo.set(conversationId, "failed");
      results.push({
        role,
        label,
        status: "failed",
        error: err instanceof Error ? err.message : "送信に失敗しました",
      });
    }
  }

  return NextResponse.json({ results });
}
