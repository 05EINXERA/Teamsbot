import { supabaseAdmin } from "./supabase-admin";
import { allIdsOwned } from "./checklist-ownership";

/** True only if every department id exists in the given workspace. Throws on DB error. */
export async function departmentsBelongToWorkspace(
  workspaceId: string,
  departmentIds: number[],
): Promise<boolean> {
  if (departmentIds.length === 0) return true;
  const { data, error } = await supabaseAdmin
    .from("departments")
    .select("id")
    .eq("workspace_id", workspaceId)
    .in("id", departmentIds);
  if (error) throw error;
  return allIdsOwned(departmentIds, (data ?? []).map((r) => r.id as number));
}
