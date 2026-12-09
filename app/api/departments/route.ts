import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getUserContext } from "@/lib/auth-helpers";
import { departmentsInWorkspace, redactBotToken } from "@/lib/tenant-guards";

export async function GET(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });

  const { data, error } = await supabaseAdmin
    .from("departments")
    .select("*, department_slack_configs(*)")
    .eq("workspace_id", ctx.workspaceId)
    .order("name");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(
    (data ?? []).map((d) => ({ ...d, department_slack_configs: redactBotToken(d.department_slack_configs) }))
  );
}

export async function POST(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { names } = await req.json();
  if (!Array.isArray(names)) return NextResponse.json({ error: "配列が必要です" }, { status: 400 });
  if (names.length == 0) return NextResponse.json({ error: "入力が空です"}, {status: 400})
  
  const { data: existingDepts, error: fetchError } = await supabaseAdmin
    .from("departments")
    .select("name")
    .eq("workspace_id", ctx.workspaceId);
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  const existingNames = existingDepts.map(u => u.name);
  const newNames = names.filter(name => !existingNames.includes(name));
  const skipped = names.filter(name => existingNames.includes(name));
  if (newNames.length == 0) return NextResponse.json({ error: "部署名は既に存在します。別の名前を入力してください。" }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("departments")
    .insert(newNames.map(name => ({ name: name, workspace_id: ctx.workspaceId })))
    .select();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({data,skipped}, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { id, name, approval_url, security_url, reminder_url } = await req.json();
  if (!name?.trim()) return NextResponse.json({ error: "名前は必須です" }, { status: 400 });

  // The Slack config below is keyed by department id alone, so confirm the
  // department is ours first; otherwise another workspace's webhooks could be
  // overwritten by guessing an id.
  if (!(await departmentsInWorkspace([id], ctx.workspaceId))) {
    return NextResponse.json({ error: "部署が見つかりません" }, { status: 404 });
  }

  const { error } = await supabaseAdmin
    .from("departments")
    .update({ name: name.trim() })
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (approval_url || security_url || reminder_url) {
    const { error: slackError } = await supabaseAdmin
      .from("department_slack_configs")
      .upsert({ department_id: id, approval_url, security_url, reminder_url }
  , { onConflict: "department_id" });
    if (slackError) return NextResponse.json({ error: slackError.message }, { status: 500 });
}

  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { id } = await req.json();
  const { error } = await supabaseAdmin
    .from("departments")
    .delete()
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
