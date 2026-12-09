import { NextRequest, NextResponse } from "next/server";
import { getUserContext } from "@/lib/auth-helpers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isValidEmail } from "@/lib/utils";
import { normalizeChecklistIds, parseRowId } from "@/lib/sub-admin-rules";
import { checklistsBelongToWorkspace } from "@/lib/sub-admin-checklists";

const FORBIDDEN = () => NextResponse.json({ error: "権限がありません" }, { status: 403 });
const NOT_FOUND = () => NextResponse.json({ error: "見つかりません" }, { status: 404 });
const SERVER_ERROR = () => NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return FORBIDDEN();

  const subAdminId = parseRowId((await params).id);
  if (subAdminId === null) return NOT_FOUND();

  let body: { checklist_ids?: unknown; email?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }
  const { checklist_ids, email } = body;

  // The target must be a sub-admin of the caller's own workspace.
  const { data: target, error: targetError } = await supabaseAdmin
    .from("admin_users")
    .select("id")
    .eq("id", subAdminId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("is_main_admin", false)
    .maybeSingle();
  if (targetError) {
    console.error("[sub-admins PATCH] target lookup failed:", targetError);
    return SERVER_ERROR();
  }
  if (!target) return NOT_FOUND();

  // Validate everything before the first write.
  let lowerEmail: string | undefined;
  if (email !== undefined) {
    if (typeof email !== "string" || !email.trim()) return NextResponse.json({ error: "メールアドレスは必須です" }, { status: 400 });
    if (!isValidEmail(email)) return NextResponse.json({ error: "メールアドレスの形式が正しくありません" }, { status: 400 });
    lowerEmail = email.trim().toLowerCase();
  }

  let checklistIds: number[] | undefined;
  if (checklist_ids !== undefined) {
    const parsed = normalizeChecklistIds(checklist_ids);
    if (!parsed.ok) return NextResponse.json({ error: "チェックリストの指定が不正です" }, { status: 400 });
    try {
      if (!(await checklistsBelongToWorkspace(ctx.workspaceId, parsed.ids))) {
        return NextResponse.json({ error: "チェックリストの指定が不正です" }, { status: 400 });
      }
    } catch (err) {
      console.error("[sub-admins PATCH] checklist lookup failed:", err);
      return SERVER_ERROR();
    }
    checklistIds = parsed.ids;
  }

  if (lowerEmail !== undefined) {
    const { data: existing } = await supabaseAdmin
      .from("admin_users")
      .select("id")
      .eq("email", lowerEmail)
      .neq("id", subAdminId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({ error: "このメールアドレスはすでに登録されています" }, { status: 409 });
    }

    const { error } = await supabaseAdmin
      .from("admin_users")
      .update({ email: lowerEmail })
      .eq("id", subAdminId)
      .eq("workspace_id", ctx.workspaceId)
      .eq("is_main_admin", false);
    if (error?.code === "23505") {
      return NextResponse.json({ error: "このメールアドレスはすでに登録されています" }, { status: 409 });
    }
    if (error) {
      console.error("[sub-admins PATCH] email update failed:", error);
      return SERVER_ERROR();
    }
  }

  if (checklistIds === undefined) return NextResponse.json({ ok: true });

  await supabaseAdmin.from("sub_admin_checklists").delete().eq("sub_admin_id", subAdminId);

  if (checklistIds.length > 0) {
    const rows = checklistIds.map((c) => ({ sub_admin_id: subAdminId, checklist_id: c }));
    const { error } = await supabaseAdmin.from("sub_admin_checklists").insert(rows);
    if (error) {
      console.error("[sub-admins PATCH] grant insert failed:", error);
      return SERVER_ERROR();
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await getUserContext(req);
  if (!ctx?.isMainAdmin) return FORBIDDEN();

  const subAdminId = parseRowId((await params).id);
  if (subAdminId === null) return NOT_FOUND();

  // Scoped to the caller's workspace and to sub-admins only: main admins
  // (including the caller and the last main admin) can never be deleted here.
  const { data, error } = await supabaseAdmin
    .from("admin_users")
    .delete()
    .eq("id", subAdminId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("is_main_admin", false)
    .select("id");

  if (error) {
    console.error("[sub-admins DELETE] failed:", error);
    return SERVER_ERROR();
  }
  if (!data || data.length === 0) return NOT_FOUND();
  return NextResponse.json({ ok: true });
}
