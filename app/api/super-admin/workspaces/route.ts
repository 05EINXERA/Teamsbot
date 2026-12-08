import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isSuperAdmin } from "@/lib/auth-helpers";
import { isValidEmail } from "@/lib/utils";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

// Microsoft's shared tenant for personal accounts. It is not an organisation,
// so it can never own a Teams install.
const PERSONAL_MSA_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(req: NextRequest) {
  if (!(await isSuperAdmin(req)))
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const [{ data, error }, { data: installs }] = await Promise.all([
    supabaseAdmin
      .from("workspaces")
      .select("*, admin_users(email, is_main_admin)")
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("teams_installations")
      .select("workspace_id")
      .not("workspace_id", "is", null)
      .is("removed_at", null),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Linked Teams channels per workspace, so the list can show connection state.
  const channelCounts = new Map<string, number>();
  for (const i of installs ?? []) {
    channelCounts.set(i.workspace_id, (channelCounts.get(i.workspace_id) ?? 0) + 1);
  }

  return NextResponse.json(
    (data ?? []).map((ws) => ({ ...ws, teams_channel_count: channelCounts.get(ws.id) ?? 0 }))
  );
}

export async function POST(req: NextRequest) {
  if (!(await isSuperAdmin(req)))
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { name, adminEmail } = await req.json();

  if (!name?.trim()) return NextResponse.json({ error: "ワークスペース名は必須です" }, { status: 400 });
  if (!adminEmail?.trim()) return NextResponse.json({ error: "管理者メールアドレスは必須です" }, { status: 400 });
  if (!isValidEmail(adminEmail)) return NextResponse.json({ error: "メールアドレスの形式が正しくありません" }, { status: 400 });

  const slug = slugify(name.trim());
  const email = adminEmail.trim().toLowerCase();

  // Check slug uniqueness
  const { data: existing } = await supabaseAdmin
    .from("workspaces")
    .select("id")
    .eq("slug", slug)
    .single();

  if (existing) {
    return NextResponse.json(
      { error: `スラッグ「${slug}」は既に使用されています。別の名前をお試しください。` },
      { status: 409 }
    );
  }

  // Check admin email uniqueness (email is unique across all workspaces)
  const { data: existingAdmin } = await supabaseAdmin
    .from("admin_users")
    .select("id")
    .eq("email", email)
    .single();

  if (existingAdmin) {
    return NextResponse.json(
      { error: "このメールアドレスは既に他の管理者として登録されています。" },
      { status: 409 }
    );
  }

  // Create workspace
  const { data: workspace, error: wsErr } = await supabaseAdmin
    .from("workspaces")
    .insert({ name: name.trim(), slug })
    .select()
    .single();

  if (wsErr) return NextResponse.json({ error: wsErr.message }, { status: 500 });

  // Create main admin user
  const { error: adminErr } = await supabaseAdmin
    .from("admin_users")
    .insert({ email, is_main_admin: true, workspace_id: workspace.id });

  if (adminErr) {
    // Rollback workspace
    await supabaseAdmin.from("workspaces").delete().eq("id", workspace.id);
    if (adminErr.code === "23505") {
      return NextResponse.json({ error: "このメールアドレスは既に他の管理者として登録されています。" }, { status: 409 });
    }
    return NextResponse.json({ error: adminErr.message }, { status: 500 });
  }

  // Send magic link invite
  const { error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: {
      redirectTo: `${process.env.NEXT_PUBLIC_PUBLIC_SITE_URL}/admin/login/callback`,
    },
  });

  if (linkErr) {
    // Workspace + admin created successfully, but email failed — not fatal
    console.error("Magic link send error:", linkErr.message);
    return NextResponse.json(
      { ok: true, workspace, warning: "ワークスペースは作成されましたが、招待メールの送信に失敗しました: " + linkErr.message },
      { status: 201 }
    );
  }

  return NextResponse.json({ ok: true, workspace }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!(await isSuperAdmin(req)))
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { id, slack_team_id, teams_tenant_id, name, adminEmail } = await req.json();
  if (!id) return NextResponse.json({ error: "ワークスペースIDは必須です" }, { status: 400 });

  // Validate the Teams tenant before any write so a bad value can't leave the
  // workspace half-updated. Empty string clears the link.
  let teamsTenant: string | null | undefined;
  if (teams_tenant_id !== undefined) {
    teamsTenant = typeof teams_tenant_id === "string" ? teams_tenant_id.trim().toLowerCase() : "";
    if (teamsTenant === "") {
      teamsTenant = null;
    } else {
      if (!GUID_RE.test(teamsTenant)) {
        return NextResponse.json(
          { error: "テナントIDの形式が正しくありません（GUID形式で入力してください）" },
          { status: 400 }
        );
      }
      if (teamsTenant === PERSONAL_MSA_TENANT) {
        return NextResponse.json(
          { error: "個人用Microsoftアカウントのテナントは使用できません。職場または学校のテナントIDを入力してください。" },
          { status: 400 }
        );
      }

      // One tenant maps to one workspace: approvals are authorised by tenant,
      // so a shared tenant would let one workspace approve another's responses.
      const { data: taken } = await supabaseAdmin
        .from("workspaces")
        .select("name")
        .eq("teams_tenant_id", teamsTenant)
        .neq("id", id)
        .limit(1)
        .maybeSingle();
      if (taken) {
        return NextResponse.json(
          { error: `このテナントIDは既にワークスペース「${taken.name}」に連携されています。` },
          { status: 409 }
        );
      }

      // Changing tenants while channels from the old tenant stay linked would
      // keep posting cards that nobody there is authorised to approve.
      const { count } = await supabaseAdmin
        .from("teams_installations")
        .select("conversation_id", { count: "exact", head: true })
        .eq("workspace_id", id)
        .is("removed_at", null)
        .neq("tenant_id", teamsTenant);
      if (count) {
        return NextResponse.json(
          { error: "別のテナントのTeamsチャンネルが連携中です。先にそのアプリをTeamsから削除してください。" },
          { status: 409 }
        );
      }
    }
  }

  // Update workspace name if provided
  if (name !== undefined) {
    if (!name.trim()) return NextResponse.json({ error: "ワークスペース名は必須です" }, { status: 400 });
    const { error } = await supabaseAdmin
      .from("workspaces")
      .update({ name: name.trim() })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Update main admin's email if provided
  if (adminEmail !== undefined) {
    if (!adminEmail.trim()) return NextResponse.json({ error: "管理者メールアドレスは必須です" }, { status: 400 });
    if (!isValidEmail(adminEmail)) return NextResponse.json({ error: "メールアドレスの形式が正しくありません" }, { status: 400 });
    const email = adminEmail.trim().toLowerCase();

    const { data: existingAdmin } = await supabaseAdmin
      .from("admin_users")
      .select("id")
      .eq("email", email)
      .neq("workspace_id", id)
      .single();

    if (existingAdmin) {
      return NextResponse.json(
        { error: "このメールアドレスは既に他の管理者として登録されています。" },
        { status: 409 }
      );
    }

    const { error } = await supabaseAdmin
      .from("admin_users")
      .update({ email })
      .eq("workspace_id", id)
      .eq("is_main_admin", true);
    if (error?.code === "23505") {
      return NextResponse.json({ error: "このメールアドレスは既に他の管理者として登録されています。" }, { status: 409 });
    }
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Update slack_team_id if provided (existing behavior)
  if (slack_team_id !== undefined) {
    const { error } = await supabaseAdmin
      .from("workspaces")
      .update({ slack_team_id: slack_team_id?.trim() || null })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (teamsTenant !== undefined) {
    const { error } = await supabaseAdmin
      .from("workspaces")
      .update({ teams_tenant_id: teamsTenant })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}


async function deleteWhere(table: string, column: string, value: string | number | (string | number)[]) {
  const query = supabaseAdmin.from(table).delete();
  const { error } = Array.isArray(value) ? await query.in(column, value) : await query.eq(column, value);
  if (error) throw new Error(`${table}の削除に失敗しました: ${error.message}`);
}

export async function DELETE(req: NextRequest) {
  if (!(await isSuperAdmin(req)))
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: "ワークスペースIDは必須です" }, { status: 400 });

  try {
    const [{ data: checklists }, { data: responses }, { data: departments }, { data: adminUsers }] = await Promise.all([
      supabaseAdmin.from("checklists").select("id").eq("workspace_id", id),
      supabaseAdmin.from("responses").select("id").eq("workspace_id", id),
      supabaseAdmin.from("departments").select("id").eq("workspace_id", id),
      supabaseAdmin.from("admin_users").select("id").eq("workspace_id", id),
    ]);

    const checklistIds  = (checklists ?? []).map(c => c.id);
    const responseIds   = (responses ?? []).map(r => r.id);
    const departmentIds = (departments ?? []).map(d => d.id);
    const adminUserIds  = (adminUsers ?? []).map(a => a.id);

    const { data: sections } = checklistIds.length
      ? await supabaseAdmin.from("checklist_sections").select("id").in("checklist_id", checklistIds)
      : { data: [] as { id: number }[] };
    const sectionIds = (sections ?? []).map(s => s.id);

    // Deepest children first, so nothing is left referencing a row we're
    // about to delete further up the chain (this is what "workspaces" itself
    // was blocked on — reminder_runs.workspace_id has no ON DELETE CASCADE,
    // and other tables below aren't guaranteed to either).
    if (responseIds.length) {
      await deleteWhere("response_approvals", "response_id", responseIds);
      await deleteWhere("response_items", "response_id", responseIds);
    }
    await deleteWhere("responses", "workspace_id", id);

    if (checklistIds.length) {
      await deleteWhere("sub_admin_checklists", "checklist_id", checklistIds);
      await deleteWhere("checklist_departments", "checklist_id", checklistIds);
    }
    if (sectionIds.length) await deleteWhere("checklist_items", "section_id", sectionIds);
    if (checklistIds.length) await deleteWhere("checklist_sections", "checklist_id", checklistIds);
    // checklist_slack_configs cascades automatically via ON DELETE CASCADE on checklist_id.
    await deleteWhere("checklists", "workspace_id", id);

    if (departmentIds.length) await deleteWhere("department_slack_configs", "department_id", departmentIds);
    await deleteWhere("org_users", "workspace_id", id);
    await deleteWhere("departments", "workspace_id", id);

    await deleteWhere("slack_configs", "workspace_id", id);
    await deleteWhere("reminder_runs", "workspace_id", id);
    await deleteWhere("workspace_holidays", "workspace_id", id);

    if (adminUserIds.length) await deleteWhere("sub_admin_checklists", "sub_admin_id", adminUserIds);
    await deleteWhere("admin_users", "workspace_id", id);

    const { error } = await supabaseAdmin.from("workspaces").delete().eq("id", id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "削除に失敗しました" }, { status: 500 });
  }
}
