import { NextRequest, NextResponse } from "next/server";
import { getUserContext } from "@/lib/auth-helpers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isValidEmail } from "@/lib/utils";
import { normalizeChecklistIds } from "@/lib/sub-admin-rules";
import { checklistsBelongToWorkspace } from "@/lib/sub-admin-checklists";

export async function GET(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { data, error } = await supabaseAdmin
    .from("admin_users")
    .select("id, email, sub_admin_checklists(checklist_id)")
    .eq("is_main_admin", false)
    .eq("workspace_id", ctx.workspaceId)
    .order("email");

  if (error) {
    console.error("[sub-admins GET] failed:", error);
    return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
  }
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  let body: { email?: unknown; checklist_ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }
  const { email, checklist_ids } = body;
  if (typeof email !== "string" || !email.trim()) return NextResponse.json({ error: "メールアドレスは必須です" }, { status: 400 });
  if (!isValidEmail(email)) return NextResponse.json({ error: "メールアドレスの形式が正しくありません" }, { status: 400 });

  let checklistIds: number[] = [];
  if (checklist_ids !== undefined) {
    const parsed = normalizeChecklistIds(checklist_ids);
    if (!parsed.ok) return NextResponse.json({ error: "チェックリストの指定が不正です" }, { status: 400 });
    try {
      if (!(await checklistsBelongToWorkspace(ctx.workspaceId, parsed.ids))) {
        return NextResponse.json({ error: "チェックリストの指定が不正です" }, { status: 400 });
      }
    } catch (err) {
      console.error("[sub-admins POST] checklist lookup failed:", err);
      return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
    }
    checklistIds = parsed.ids;
  }

  const lowerEmail = email.trim().toLowerCase();

  const { data: existing } = await supabaseAdmin
    .from("admin_users")
    .select("id")
    .eq("email", lowerEmail)
    .maybeSingle();

  //let subAdminId: string;

  if (existing) {
  return NextResponse.json(
    { error: "このメールアドレスはすでに登録されています" },
    { status: 409 }
  );
}

const { data: inserted, error: insertError } = await supabaseAdmin
  .from("admin_users")
  .insert({ email: lowerEmail, is_main_admin: false, workspace_id: ctx.workspaceId })
  .select("id")
  .single();
if (insertError?.code === "23505") {
  return NextResponse.json({ error: "このメールアドレスはすでに登録されています" }, { status: 409 });
}
if (insertError) {
  console.error("[sub-admins POST] insert failed:", insertError);
  return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
}

const subAdminId = inserted.id;

  await supabaseAdmin.from("sub_admin_checklists").delete().eq("sub_admin_id", subAdminId);

  if (checklistIds.length > 0) {
    const rows = checklistIds.map((c) => ({ sub_admin_id: subAdminId, checklist_id: c }));
    const { error: insError } = await supabaseAdmin.from("sub_admin_checklists").insert(rows);
    if (insError) {
      console.error("[sub-admins POST] grant insert failed:", insError);
      return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
    }
  }

  return NextResponse.json({ id: subAdminId, email: lowerEmail }, { status: 201 });
}
