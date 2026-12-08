import type { NextRequest } from "next/server";
import { getUserContext } from "./auth-helpers";
import { supabaseAdmin } from "./supabase-admin";

/** Cookie that ties a Slack OAuth return to the browser that started it. */
export const SLACK_STATE_COOKIE = "slack_oauth_state";

export type SlackConnectTarget = {
  workspaceSlug: string;
  channel: string;
  departmentId: number | null;
  checklistId: number | null;
};

const CHANNELS = ["approval", "security", "reminder"];

/**
 * Check that the caller may connect a Slack channel to this target.
 * Returns an error code for the `slack_error` query parameter, or null.
 *
 * Both OAuth routes sit under /api, which proxy.ts does not guard, so this is
 * their only authorization.
 */
export async function checkSlackConnectAccess(
  req: NextRequest,
  target: SlackConnectTarget
): Promise<string | null> {
  const ctx = await getUserContext(req);
  if (!ctx) return "not_signed_in";
  if (!ctx.isMainAdmin || ctx.workspaceSlug !== target.workspaceSlug) return "forbidden";
  if (!CHANNELS.includes(target.channel)) return "invalid_channel";

  const owned: [string, number | null][] = [
    ["departments", target.departmentId],
    ["checklists", target.checklistId],
  ];
  for (const [table, id] of owned) {
    if (id === null) continue;
    if (!Number.isInteger(id)) return "forbidden";

    const { data } = await supabaseAdmin
      .from(table)
      .select("id")
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!data) return "forbidden";
  }

  return null;
}
