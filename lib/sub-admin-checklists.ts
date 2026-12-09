import { supabaseAdmin } from "./supabase-admin";
import { allIdsOwned } from "./sub-admin-rules";

/** True only if every checklist id exists in the given workspace. Throws on DB error. */
export async function checklistsBelongToWorkspace(
  workspaceId: string,
  checklistIds: number[],
): Promise<boolean> {
  if (checklistIds.length === 0) return true;
  const { data, error } = await supabaseAdmin
    .from("checklists")
    .select("id")
    .eq("workspace_id", workspaceId)
    .in("id", checklistIds);
  if (error) throw error;
  return allIdsOwned(checklistIds, (data ?? []).map((r) => r.id as number));
}
