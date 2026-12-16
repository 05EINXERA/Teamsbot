import { NextRequest, NextResponse } from "next/server";
import { cronAuthFailure } from "@/lib/cron-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { escapeSlack } from "@/lib/slack-text";
import { getWebhookUrl } from "@/lib/slack-helpers";
import { postWebhook } from "@/lib/webhook-post";
import { getConversationId, getMessagingProvider } from "@/lib/teams-helpers";
import { getTeamsApp } from "@/lib/teams-app";
import { getJstDayRange, isJstWeekend } from "@/lib/jst";
import { fetchAllPages } from "@/lib/paginate";
import { runWithDailyClaim, runWorkspacesIsolated } from "@/lib/daily-check";
import { MessageActivity } from "@microsoft/teams.api";

async function sendReminder(webhookUrl: string, titles: string[]): Promise<boolean> {
  const list = titles.map(t => `• ${escapeSlack(t)}`).join("\n");
  const text = `<!channel>\n本日、以下のチェックリストの提出を確認できませんでした。状況を確認いただけますか？\n${list}`;

  const res = await postWebhook(webhookUrl, {
    blocks: [{ type: "section", text: { type: "mrkdwn", text } }],
  });
  return res.ok;
}

// Teams has no <!channel>; the mention would need an entity, so it is dropped.
async function sendTeamsReminder(conversationId: string, titles: string[]): Promise<void> {
  const list = titles.map(t => `• ${t}`).join("\n\n");
  const text = `本日、以下のチェックリストの提出を確認できませんでした。状況を確認いただけますか？\n\n${list}`;

  const app = await getTeamsApp();
  await app.send(conversationId, new MessageActivity(text));
}

async function isHolidayForWorkspace(workspaceId: string, today: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("workspace_holidays")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("holiday_date", today)
    .maybeSingle();

  if (error) throw new Error(`Holiday lookup failed: ${error.message}`);
  return !!data;
}

async function processWorkspace(workspaceId: string, now: Date): Promise<string> {
  const { date: today, start: todayStart, end: todayEnd } = getJstDayRange(now);

  return runWithDailyClaim(
    async () =>
      supabaseAdmin
        .from("reminder_runs")
        .insert({ workspace_id: workspaceId, run_date: today }),
    async () =>
      supabaseAdmin
        .from("reminder_runs")
        .delete()
        .eq("workspace_id", workspaceId)
        .eq("run_date", today),
    async () => {
      if (await isHolidayForWorkspace(workspaceId, today)) return "holiday";

      const provider = await getMessagingProvider(workspaceId);
      const isTeams = provider === "teams";

      const { data: checklists, error: clErr } = await supabaseAdmin
        .from("checklists")
        .select("id, title, department_id, checklist_departments(department_id), checklist_slack_configs(reminder_url), checklist_teams_configs(reminder_conversation_id)")
        .eq("workspace_id", workspaceId);

      if (clErr) throw new Error(`Checklists lookup failed: ${clErr.message}`);
      if (!checklists || checklists.length === 0) return "no_checklists";

      const todayResponses = await fetchAllPages<{ checklist_id: number }>(async (from, to) =>
        supabaseAdmin
          .from("responses")
          .select("checklist_id")
          .eq("workspace_id", workspaceId)
          .gte("created_at", todayStart)
          .lt("created_at", todayEnd)
          .order("id", { ascending: true })
          .range(from, to),
      );

      const submittedIds = new Set(todayResponses.map(r => r.checklist_id));
      const unfilled = checklists.filter(cl => !submittedIds.has(cl.id));

      if (unfilled.length === 0) return "already_submitted";

      // The map key is a webhook URL (Slack) or a conversationId (Teams); the
      // grouping below is identical either way.
      const resolveReminderTarget = (deptId: number | null) =>
        isTeams
          ? getConversationId(null, deptId, "reminder", workspaceId)
          : getWebhookUrl(null, deptId, "reminder", workspaceId);

      const urlMap = new Map<string, Set<string>>();
      const deptUrlCache = new Map<number, string | null>();
      let workspaceDefaultUrl: string | null | undefined; // undefined = not yet fetched

      const addTitle = (url: string | null | undefined, title: string) => {
        if (!url) return;
        if (!urlMap.has(url)) urlMap.set(url, new Set());
        urlMap.get(url)!.add(title);
      };

      for (const cl of unfilled) {
        const ownUrl = (isTeams
          ? (cl as any).checklist_teams_configs?.reminder_conversation_id
          : (cl as any).checklist_slack_configs?.reminder_url) as string | null | undefined;

        if (ownUrl) {
          addTitle(ownUrl, cl.title);
          continue; // this checklist has its own channel — do not also fan out to departments
        }

        const cdDepts = ((cl as any).checklist_departments as { department_id: number }[] | null) ?? [];
        const deptIds = cdDepts.length > 0
          ? cdDepts.map(cd => cd.department_id)
          : (cl.department_id ? [cl.department_id as number] : []);

        if (deptIds.length === 0) {
          if (workspaceDefaultUrl === undefined) {
            workspaceDefaultUrl = await resolveReminderTarget(null);
          }
          addTitle(workspaceDefaultUrl, cl.title);
          continue;
        }

        for (const deptId of deptIds) {
          if (!deptUrlCache.has(deptId)) {
            deptUrlCache.set(deptId, await resolveReminderTarget(deptId));
          }
          addTitle(deptUrlCache.get(deptId), cl.title);
        }
      }

      let sent = 0;
      for (const [url, titleSet] of urlMap) {
        if (isTeams) {
          // app.send() throws; one unreachable channel must not stop the rest.
          try {
            await sendTeamsReminder(url, Array.from(titleSet));
            sent++;
          } catch (err) {
            console.error("[daily-check] teams reminder failed:", err);
          }
        } else {
          if (await sendReminder(url, Array.from(titleSet))) {
            sent++;
          }
        }
      }

      if (urlMap.size > 0 && sent === 0) {
        throw new Error("All reminder deliveries failed");
      }

      return sent > 0 ? "reminder_sent" : "no_reminder_url";
    },
  );
}

export async function GET(req: NextRequest) {
  const authFailure = cronAuthFailure(req);
  if (authFailure) return authFailure;

  try {
    const now = new Date();

    if (isJstWeekend(now)) {
      return NextResponse.json({ skipped: true, reason: "weekend" });
    }

    const workspaceFilter = req.nextUrl.searchParams.get("workspace");

    let wsQuery = supabaseAdmin.from("workspaces").select("id, name");
    if (workspaceFilter) wsQuery = wsQuery.ilike("name", workspaceFilter);

    const { data: workspaces, error: wsErr } = await wsQuery;
    if (wsErr) throw new Error(wsErr.message);

    const results = await runWorkspacesIsolated(
      workspaces || [],
      (ws) => processWorkspace(ws.id, now),
    );

    return NextResponse.json({ success: true, results });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("❌ Daily check error:", message);
    return NextResponse.json({ error: "Daily check failed" }, { status: 500 });
  }
}