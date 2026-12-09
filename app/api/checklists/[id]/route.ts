import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getUserContext } from "@/lib/auth-helpers";
import { departmentsInWorkspace } from "@/lib/tenant-guards";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const checklistId = Number((await params).id);

  const { data, error } = await supabaseAdmin
    .from("checklists")
    .select("*, checklist_sections(*, checklist_items(*)), checklist_departments(department_id)")
    .eq("id", checklistId)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 404 });

  const cdIds = (data.checklist_departments || []).map((cd: any) => cd.department_id);
  const departmentIds: number[] = cdIds.length > 0 ? cdIds : (data.department_id ? [data.department_id] : []);

  let departments: { id: number; name: string }[] = [];
  if (departmentIds.length > 0) {
    const { data: deptData } = await supabaseAdmin
      .from("departments")
      .select("id, name")
      .in("id", departmentIds);
    departments = deptData || [];
  }

  return NextResponse.json({ ...data, departments });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });

  const { title, sections, created_by, department_ids } = await req.json();
  const checklistId = Number((await params).id);

  if (!ctx.isMainAdmin) {
    if (!ctx.assignedChecklists.includes(checklistId)) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
  }

  if (!Array.isArray(department_ids) || department_ids.length === 0) {
    return NextResponse.json({ error: "少なくとも1つの部署を選択してください。" }, { status: 400 });
  }

  // Every write below is keyed by checklist/section/item id alone, so make
  // sure this checklist is in the caller's workspace before touching anything.
  const { data: owned } = await supabaseAdmin
    .from("checklists")
    .select("id")
    .eq("id", checklistId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!owned) return NextResponse.json({ error: "チェックリストが見つかりません" }, { status: 404 });

  if (!(await departmentsInWorkspace(department_ids, ctx.workspaceId)) || !Array.isArray(sections)) {
    return NextResponse.json({ error: "無効なリクエストです" }, { status: 400 });
  }

  const { error: clErr } = await supabaseAdmin
    .from("checklists")
    .update({
      title,
      created_by,
      is_large_checklist: department_ids.length > 1,
      department_id: null,
    })
    .eq("id", checklistId)
    .eq("workspace_id", ctx.workspaceId);
  if (clErr) return NextResponse.json({ error: clErr.message }, { status: 500 });

  const { error: delErr } = await supabaseAdmin
    .from("checklist_departments")
    .delete()
    .eq("checklist_id", checklistId);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });

  const { error: insErr } = await supabaseAdmin
    .from("checklist_departments")
    .insert(department_ids.map((dId: number) => ({ checklist_id: checklistId, department_id: dId })));
  if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });

  const { data: existingSections } = await supabaseAdmin
    .from("checklist_sections")
    .select("id")
    .eq("checklist_id", checklistId);

  const existingSectionIds = (existingSections || []).map((s) => s.id);
  const incomingSectionIds = sections.filter((s: any) => s.id).map((s: any) => s.id);
  if (incomingSectionIds.some((id: number) => !existingSectionIds.includes(id))) {
    return NextResponse.json({ error: "無効なセクションが含まれています" }, { status: 400 });
  }
  const sectionsToDelete   = existingSectionIds.filter((id) => !incomingSectionIds.includes(id));

  if (sectionsToDelete.length) {
    const { error } = await supabaseAdmin
      .from("checklist_sections")
      .delete()
      .in("id", sectionsToDelete);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  for (const sec of sections) {
    let sectionId: number;

    if (sec.id) {
      const { error } = await supabaseAdmin
        .from("checklist_sections")
        .update({ title: sec.title, order_index: sec.order_index })
        .eq("id", sec.id)
        .eq("checklist_id", checklistId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      sectionId = sec.id;
    } else {
      const { data: newSec, error } = await supabaseAdmin
        .from("checklist_sections")
        .insert({ checklist_id: checklistId, title: sec.title, order_index: sec.order_index })
        .select()
        .single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      sectionId = newSec.id;
    }

    const { data: existingItems } = await supabaseAdmin
      .from("checklist_items")
      .select("id")
      .eq("section_id", sectionId);

    const existingItemIds = (existingItems || []).map((i) => i.id);
    const incomingItemIds = (sec.tasks || []).filter((t: any) => t.id).map((t: any) => t.id);
    // Items may only be edited in place if they already live in this section.
    // (An item moved between sections is re-created by the client without an id.)
    if (incomingItemIds.some((id: number) => !existingItemIds.includes(id))) {
      return NextResponse.json({ error: "無効な項目が含まれています" }, { status: 400 });
    }
    const itemsToDelete   = existingItemIds.filter((id) => !incomingItemIds.includes(id));

    if (itemsToDelete.length) {
      const { error } = await supabaseAdmin
        .from("checklist_items")
        .delete()
        .in("id", itemsToDelete);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    for (const task of sec.tasks || []) {
      if (task.id) {
        const { error } = await supabaseAdmin
          .from("checklist_items")
          .update({ label: task.label, order_index: task.order_index, section_id: sectionId })
          .eq("id", task.id);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        const { error } = await supabaseAdmin
          .from("checklist_items")
          .insert({ checklist_id: checklistId, section_id: sectionId, label: task.label, order_index: task.order_index });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }
  }

  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  if (!ctx.isMainAdmin) return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { error } = await supabaseAdmin
    .from("checklists")
    .delete()
    .eq("id", (await params).id)
    .eq("workspace_id", ctx.workspaceId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
