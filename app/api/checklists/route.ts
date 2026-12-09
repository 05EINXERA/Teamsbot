import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getUserContext } from "@/lib/auth-helpers";
import { normalizeIdList } from "@/lib/checklist-ownership";
import { departmentsBelongToWorkspace } from "@/lib/workspace-ownership";

export async function GET(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });

  let query = supabaseAdmin
    .from("checklists")
    .select("*, checklist_sections(*, checklist_items(*)), checklist_departments(department_id), checklist_slack_configs(*)")
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false });

  if (!ctx.isMainAdmin) {
    if (ctx.assignedChecklists.length === 0) return NextResponse.json([]);
    query = query.in("id", ctx.assignedChecklists);
  }

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  if (!ctx.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  let body: { title?: string; sections?: unknown; created_by?: string; department_ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }
  const { title, created_by } = body;
  const sections = Array.isArray(body.sections) ? body.sections : null;
  if (!sections) return NextResponse.json({ error: "セクションの指定が不正です" }, { status: 400 });

  const parsedDepts = normalizeIdList(body.department_ids);
  if (!parsedDepts.ok || parsedDepts.ids.length === 0) {
    return NextResponse.json({ error: "少なくとも1つの部署を選択してください。" }, { status: 400 });
  }
  const department_ids = parsedDepts.ids;

  try {
    if (!(await departmentsBelongToWorkspace(ctx.workspaceId, department_ids))) {
      return NextResponse.json({ error: "部署の指定が不正です" }, { status: 400 });
    }
  } catch (err) {
    console.error("[checklists POST] department lookup failed:", err);
    return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
  }

  const { data: cl, error: clErr } = await supabaseAdmin
    .from("checklists")
    .insert({
      title,
      created_by,
      is_large_checklist: department_ids.length > 1,
      department_id: null,
      workspace_id: ctx.workspaceId,
    })
    .select()
    .single();
  if (clErr) return NextResponse.json({ error: clErr.message }, { status: 500 });

  const { error: deptErr } = await supabaseAdmin
    .from("checklist_departments")
    .insert(department_ids.map((dId: number) => ({ checklist_id: cl.id, department_id: dId })));
  if (deptErr) return NextResponse.json({ error: deptErr.message }, { status: 500 });

  for (const sec of sections) {
    const { data: secRow, error: secErr } = await supabaseAdmin
      .from("checklist_sections")
      .insert({ checklist_id: cl.id, title: sec.title, order_index: sec.order_index })
      .select()
      .single();
    if (secErr) return NextResponse.json({ error: secErr.message }, { status: 500 });

    if (sec.tasks?.length) {
      const items = sec.tasks.map((t: any) => ({
        checklist_id: cl.id,
        section_id:   secRow.id,
        label:        t.label,
        order_index:  t.order_index,
      }));
      const { error: itemErr } = await supabaseAdmin.from("checklist_items").insert(items);
      if (itemErr) return NextResponse.json({ error: itemErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({ id: cl.id }, { status: 201 });
}
