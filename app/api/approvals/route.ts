import { NextRequest, NextResponse } from "next/server";
import { getUserContext } from "@/lib/auth-helpers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllPages } from "@/lib/paginate";

export async function GET(req: NextRequest) {
  const ctx = await getUserContext(req);
  if (!ctx) return NextResponse.json({ error: "認証が必要です" }, { status: 401 });

  if (!ctx.isMainAdmin && ctx.assignedChecklists.length === 0) {
    return NextResponse.json([]);
  }

  try {
    const data = await fetchAllPages(async (from, to) => {
      let query = supabaseAdmin
        .from("responses")
        .select(
          `*, checklists(title), departments(name), org_users(name),
           response_items(*, checklist_items(label, type)), response_approvals(*)`
        )
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);

      if (!ctx.isMainAdmin) {
        query = query.in("checklist_id", ctx.assignedChecklists);
      }

      return query;
    });

    return NextResponse.json(data);
  } catch (err) {
    console.error("[approvals] failed to fetch responses:", err);
    return NextResponse.json({ error: "データの取得に失敗しました" }, { status: 500 });
  }
}
