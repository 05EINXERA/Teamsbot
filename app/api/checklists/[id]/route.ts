import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getUserContext } from "@/lib/auth-helpers";
import { normalizeIdList, parseRowId, validateChecklistTree } from "@/lib/checklist-ownership";
import { departmentsBelongToWorkspace } from "@/lib/workspace-ownership";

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

type TaskIn = { id?: number | string | null; label?: string; order_index?: number };
type SectionIn = { id?: number | string | null; title?: string; order_index?: number; tasks?: TaskIn[] | null };

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });

  const checklistId = parseRowId((await params).id);
  if (checklistId === null) return NextResponse.json({ error: "見つかりません" }, { status: 404 });

  if (!ctx.isMainAdmin) {
    if (!ctx.assignedChecklists.includes(checklistId)) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
  }

  let body: { title?: string; sections?: unknown; created_by?: string; department_ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }
  const { title, created_by } = body;

  const deptIds = normalizeIdList(body.department_ids);
  if (!deptIds.ok || deptIds.ids.length === 0) {
    return NextResponse.json({ error: "少なくとも1つの部署を選択してください。" }, { status: 400 });
  }

  // 1. The checklist must exist in the caller's workspace.
  const { data: parent, error: parentErr } = await supabaseAdmin
    .from("checklists")
    .select("id")
    .eq("id", checklistId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (parentErr) {
    console.error("[checklists PUT] parent lookup failed:", parentErr);
    return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
  }
  if (!parent) return NextResponse.json({ error: "見つかりません" }, { status: 404 });

  // 2. Every referenced id must belong to this checklist / workspace, before any write.
  try {
    if (!(await departmentsBelongToWorkspace(ctx.workspaceId, deptIds.ids))) {
      return NextResponse.json({ error: "部署の指定が不正です" }, { status: 400 });
    }
  } catch (err) {
    console.error("[checklists PUT] department lookup failed:", err);
    return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
  }

  const [{ data: ownSections, error: secLookupErr }, { data: ownItems, error: itemLookupErr }] = await Promise.all([
    supabaseAdmin.from("checklist_sections").select("id").eq("checklist_id", checklistId),
    supabaseAdmin.from("checklist_items").select("id").eq("checklist_id", checklistId),
  ]);
  if (secLookupErr || itemLookupErr) {
    console.error("[checklists PUT] tree lookup failed:", secLookupErr ?? itemLookupErr);
    return NextResponse.json({ error: "サーバーエラーが発生しました" }, { status: 500 });
  }
  const check = validateChecklistTree(
    body.sections,
    (ownSections ?? []).map((s) => s.id as number),
    (ownItems ?? []).map((i) => i.id as number),
  );
  if (!check.ok) return NextResponse.json({ error: "セクションまたは項目の指定が不正です" }, { status: 400 });
  const sections = body.sections as SectionIn[];

  // 3. Writes (all child statements are also filtered by checklist_id).
  const { data: updated, error: clErr } = await supabaseAdmin
    .from("checklists")
    .update({
      title,
      created_by,
      is_large_checklist: deptIds.ids.length > 1,
      department_id: null,
    })
    .eq("id", checklistId)
    .eq("workspace_id", ctx.workspaceId)
    .select("id");
  if (clErr) return NextResponse.json({ error: clErr.message }, { status: 500 });
  if (!updated || updated.length === 0) return NextResponse.json({ error: "見つかりません" }, { status: 404 });

  const { error: delErr } = await supabaseAdmin
    .from("checklist_departments")
    .delete()
    .eq("checklist_id", checklistId);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });

  const { error: insErr } = await supabaseAdmin
    .from("checklist_departments")
    .insert(deptIds.ids.map((dId) => ({ checklist_id: checklistId, department_id: dId })));
  if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });

  const existingSectionIds = (ownSections || []).map((s) => s.id);
  const incomingSectionIds = sections.filter((s) => s.id).map((s) => Number(s.id));
  const sectionsToDelete   = existingSectionIds.filter((id) => !incomingSectionIds.includes(id));

  if (sectionsToDelete.length) {
    const { error } = await supabaseAdmin
      .from("checklist_sections")
      .delete()
      .in("id", sectionsToDelete)
      .eq("checklist_id", checklistId);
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
      sectionId = Number(sec.id);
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
      .eq("section_id", sectionId)
      .eq("checklist_id", checklistId);

    const existingItemIds = (existingItems || []).map((i) => i.id);
    const incomingItemIds = (sec.tasks || []).filter((t) => t.id).map((t) => Number(t.id));
    const itemsToDelete   = existingItemIds.filter((id) => !incomingItemIds.includes(id));

    if (itemsToDelete.length) {
      const { error } = await supabaseAdmin
        .from("checklist_items")
        .delete()
        .in("id", itemsToDelete)
        .eq("checklist_id", checklistId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    for (const task of sec.tasks || []) {
      if (task.id) {
        const { error } = await supabaseAdmin
          .from("checklist_items")
          .update({ label: task.label, order_index: task.order_index, section_id: sectionId })
          .eq("id", task.id)
          .eq("checklist_id", checklistId);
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
