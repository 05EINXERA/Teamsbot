import { supabaseAdmin } from "./supabase-admin";

/**
 * The server talks to the database with the service-role key, which ignores
 * row-level security. So "does this row belong to the caller's workspace?"
 * has to be asked in code. These helpers answer it for ids that arrive from
 * the browser.
 */

function cleanIds(ids: unknown): number[] | null {
  if (!Array.isArray(ids)) return null;
  const out = ids.map(Number);
  return out.every((n) => Number.isInteger(n)) ? [...new Set(out)] : null;
}

async function allInWorkspace(table: "departments" | "checklists", ids: unknown, workspaceId: string) {
  const clean = cleanIds(ids);
  if (!clean) return false;
  if (clean.length === 0) return true;
  const { data } = await supabaseAdmin
    .from(table)
    .select("id")
    .eq("workspace_id", workspaceId)
    .in("id", clean);
  return (data ?? []).length === clean.length;
}

export const departmentsInWorkspace = (ids: unknown, workspaceId: string) =>
  allInWorkspace("departments", ids, workspaceId);

export const checklistsInWorkspace = (ids: unknown, workspaceId: string) =>
  allInWorkspace("checklists", ids, workspaceId);

/** Never send a Slack bot token to the browser; "connected" is all the UI needs. */
export function redactBotToken<T extends { bot_token?: string | null } | null | undefined>(cfg: T): T {
  if (!cfg || typeof cfg !== "object") return cfg;
  return { ...cfg, bot_token: cfg.bot_token ? "connected" : null };
}
