import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { checkSlackConnectAccess, SLACK_STATE_COOKIE } from "@/lib/slack-oauth";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const workspace    = searchParams.get("workspace") ?? "";
  const channel      = searchParams.get("channel") ?? "approval";
  const departmentId = searchParams.get("department_id") ?? "";
  const checklistId  = searchParams.get("checklist_id") ?? "";

  const baseUrl       = process.env.NEXT_PUBLIC_BASE_URL;
  const slackClientId = process.env.SLACK_CLIENT_ID;

  const fail = (code: string) =>
    NextResponse.redirect(
      new URL(`/admin?tab=settings&slack_error=${code}`, baseUrl || req.url)
    );

  if (!baseUrl || !slackClientId || !process.env.SLACK_CLIENT_SECRET) {
    return fail("not_configured");
  }

  const denied = await checkSlackConnectAccess(req, {
    workspaceSlug: workspace,
    channel,
    departmentId: departmentId ? Number(departmentId) : null,
    checklistId:  checklistId ? Number(checklistId) : null,
  });
  if (denied) return fail(denied);

  let state = `${workspace}:${channel}`;
  if (departmentId) state += `:dept:${departmentId}`;
  else if (checklistId) state += `:checklist:${checklistId}`;
  state += `|${randomUUID()}`;

  const redirectUri = `${baseUrl}/api/slack/oauth/callback`;
  const url =
    `https://slack.com/oauth/v2/authorize` +
    `?client_id=${slackClientId}` +
    `&scope=chat:write,incoming-webhook,channels:read,users:read,users.profile:read` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`;

  const res = NextResponse.redirect(url);
  res.cookies.set(SLACK_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // must survive the top-level redirect back from slack.com
    secure: baseUrl.startsWith("https://"),
    path: "/api/slack",
    maxAge: 10 * 60,
  });
  return res;
}
