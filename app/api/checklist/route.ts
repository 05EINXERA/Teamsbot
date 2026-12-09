import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getWebhookUrl } from "@/lib/slack-helpers";
import { getConversationId, getMessagingProvider } from "@/lib/teams-helpers";
import { getTeamsApp } from "@/lib/teams-app";
import { buildApprovalCard } from "@/lib/teams-cards";
import { MessageActivity } from "@microsoft/teams.api";
import { parseSubmission, valueKeysBelongToChecklist } from "@/lib/submit-validation";
import { escapeSlack } from "@/lib/slack-text";
import { postWebhook } from "@/lib/webhook-post";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = parseSubmission(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const {
      checklistId: checklist_id, submittedBy: submitted_by, values,
      departmentId: department_id, userId: user_id,
    } = parsed.value;
    const reason = parsed.value.reason ?? undefined;

    // Fetch checklist (includes workspace_id)
    const { data: checklistData, error: checklistFetchErr } = await supabaseAdmin
      .from("checklists")
      .select("title, is_large_checklist, department_id, workspace_id, checklist_departments(department_id)")
      .eq("id", checklist_id)
      .single();
    if (checklistFetchErr) throw checklistFetchErr;

    const workspaceId = checklistData.workspace_id;

    const singleDeptId = (checklistData.checklist_departments as { department_id: number }[] | null)?.[0]?.department_id
      ?? checklistData.department_id ?? null;
    const resolvedDeptId = checklistData.is_large_checklist
      ? (department_id || null)
      : singleDeptId;

    // Reject ids that do not belong to this checklist / workspace.
    const { data: ownSections, error: ownSectionsErr } = await supabaseAdmin
      .from("checklist_sections")
      .select("checklist_items(id)")
      .eq("checklist_id", checklist_id);
    if (ownSectionsErr) throw ownSectionsErr;
    const ownItemIds = (ownSections ?? []).flatMap(
      (sec) => ((sec.checklist_items ?? []) as { id: number }[]).map((i) => i.id)
    );
    if (!valueKeysBelongToChecklist(Object.keys(values), ownItemIds)) {
      return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
    }

    if (checklistData.is_large_checklist && department_id !== null) {
      const { data: dept } = await supabaseAdmin
        .from("departments").select("id")
        .eq("id", department_id).eq("workspace_id", workspaceId).maybeSingle();
      if (!dept) return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
    }

    if (user_id !== null) {
      const { data: orgUser } = await supabaseAdmin
        .from("org_users").select("id, department_id")
        .eq("id", user_id).eq("workspace_id", workspaceId).maybeSingle();
      if (!orgUser || (resolvedDeptId && orgUser.department_id !== resolvedDeptId)) {
        return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
      }
    }

    // 1. Fetch department name upfront so it can be stored as a snapshot
    let departmentName = "";
    if (resolvedDeptId) {
      const { data: deptData } = await supabaseAdmin
        .from("departments")
        .select("name")
        .eq("id", resolvedDeptId)
        .single();
      departmentName = deptData?.name || "";
    }

    // 2. Insert response (with name snapshot so it survives dept deletion)
    const { data: responseData, error: responseError } = await supabaseAdmin
      .from("responses")
      .insert({
        checklist_id,
        submitted_by,
        reason,
        department_id:   resolvedDeptId,
        department_name: departmentName || null,
        user_id:         user_id || null,
        workspace_id:    workspaceId,
      })
      .select()
      .single();
    if (responseError) throw responseError;
    const responseId = responseData.id;

    // 3. Insert response_items
    const itemsToInsert = Object.entries(values).map(([itemId, value]) => ({
      response_id:       responseId,
      checklist_item_id: itemId,
      value:             String(value),
    }));
    if (itemsToInsert.length) {
      const { error: itemsError } = await supabaseAdmin
        .from("response_items")
        .insert(itemsToInsert);
      if (itemsError) {
        // Do not leave a response without its items: remove it so the user can resubmit cleanly.
        const { error: cleanupError } = await supabaseAdmin.from("responses").delete().eq("id", responseId);
        if (cleanupError) console.error("[checklist] could not remove partial response", responseId, cleanupError.message);
        throw itemsError;
      }
    }

    // 4. Fetch sections with items
    const { data: sections } = await supabaseAdmin
      .from("checklist_sections")
      .select("*, checklist_items(*)")
      .eq("checklist_id", checklist_id)
      .order("order_index");

    const sortedSections = (sections || []).sort((a, b) => a.order_index - b.order_index);

    const missingItems: string[] = [];
    for (const sec of sortedSections) {
      const secItems = [...(sec.checklist_items || [])].sort(
        (a: any, b: any) => a.order_index - b.order_index
      );
      for (const item of secItems) {
        if (item.type === "checkbox" && values[item.id] !== "true") {
          missingItems.push(`${item.label} (${sec.title})`);
        }
      }
    }

    const reasonText = reason?.trim() || "コメントありませんでした。";
    const hasMissing = missingItems.length > 0;

    const approvalBodyText = hasMissing
      ? `${missingItems.join("\n")} はチェックしませんでした。\n コメント： ${reasonText}`
      : `\nすべてのタスクが完了しました\n コメント：${reasonText}`;

    // Teams workspaces are posted via the bot instead of Slack webhooks.
    if ((await getMessagingProvider(workspaceId)) === "teams") {
      const [approvalConv, securityConv] = await Promise.all([
        getConversationId(checklist_id, resolvedDeptId, "approval", workspaceId),
        getConversationId(checklist_id, resolvedDeptId, "security", workspaceId),
      ]);
      // The submission is already saved: a Teams init or send failure must not
      // turn into a 500 (which invites a duplicate resubmit).
      let app: Awaited<ReturnType<typeof getTeamsApp>> | null = null;
      try {
        app = await getTeamsApp();
      } catch (err) {
        console.error("[teams] app init failed:", err);
      }

      if (app && approvalConv) {
        try {
          const card = buildApprovalCard({
            responseId, checklistId: checklist_id, submittedBy: submitted_by,
            departmentName, bodyText: approvalBodyText,
          });
          await app.send(approvalConv, new MessageActivity().addCard("adaptive", card));
        } catch (err) {
          console.error("[teams] approval send failed:", err);
        }
      }
      if (app && securityConv) {
        const text = hasMissing
          ? `${departmentName}の ${submitted_by} が最終退出しました。\n\n${missingItems.join("\n\n")} はチェックしませんでした。\n\nコメント：${reasonText}`
          : `${departmentName}の ${submitted_by} が最終退出しました。\n\nコメント：${reasonText}`;
        try {
          await app.send(securityConv, new MessageActivity(text));
        } catch (err) {
          console.error("[teams] security send failed:", err);
        }
      }
      return NextResponse.json({ success: true, responseId });
    }

    // Slack mrkdwn copies: user-typed text is escaped so <!channel> or <url|x> cannot act as a mention/link.
    const slackReason = escapeSlack(reasonText);
    const slackDept = escapeSlack(departmentName);
    const slackBy = escapeSlack(submitted_by);
    const slackMissing = missingItems.map(escapeSlack);
    const slackApprovalBody = hasMissing
      ? `${slackMissing.join("\n")} はチェックしませんでした。\n コメント： ${slackReason}`
      : `\nすべてのタスクが完了しました\n コメント：${slackReason}`;

    // 5. Fetch webhook URLs — dept-specific first, falls back to workspace
    const [approvalUrl, securityUrl] = await Promise.all([
      getWebhookUrl(checklist_id, resolvedDeptId, "approval", workspaceId),
      getWebhookUrl(checklist_id, resolvedDeptId, "security", workspaceId),
    ]);

    // ── Approval channel payload ───────────────────────────────────────────────
    const approvalPayload = {
      blocks: [
        {
          type: "section",
          text: { type: "mrkdwn", text: "<!channel> " },
        },
        {
          type: "header",
          text: {
            type: "plain_text",
            text: `${departmentName}の ${submitted_by} さんから新しい提出があります`,
            emoji: true,
          },
        },
        {
          type: "section",
          text: { type: "mrkdwn", text: slackApprovalBody },
        },
        {
          type: "input",
          block_id: "reason_block",
          element: {
            type: "plain_text_input",
            action_id: "input_reason",
          },
          label: {
            type: "plain_text",
            text: "承認の理由を教えてください",
          },
        },
        {
          type: "actions",
          block_id: "actions_block",
          elements: [
            {
              type: "button",
              text: { type: "plain_text", emoji: true, text: "承認" },
              style: "primary",
              value: JSON.stringify({ response_id: responseId, checklist_id, submitted_by }),
              action_id: "approve_action",
            },
          ],
        },
      ],
    };

    // ── Security channel payload ───────────────────────────────────────────────
    const securityText = hasMissing
      ? `*${slackDept}の ${slackBy} が最終退出しました。\n${slackMissing.join("\n")} はチェックしませんでした。 \nコメント：${slackReason}*`
      : `*${slackDept}の ${slackBy} が最終退出しました。\nコメント：${slackReason}*`;

    const securityPayload = { text: securityText };

    // Each send is independent and never throws: one failing webhook must not
    // skip the other or fail a submission that is already saved.
    await Promise.all([
      approvalUrl ? postWebhook(approvalUrl, approvalPayload) : null,
      securityUrl ? postWebhook(securityUrl, securityPayload) : null,
    ]);

    return NextResponse.json({ success: true, responseId });
  } catch (err: any) {
    console.error("❌ 送信エラー:", err);
    return NextResponse.json({ error: err.message || "サーバーエラー" }, { status: 500 });
  }
}
