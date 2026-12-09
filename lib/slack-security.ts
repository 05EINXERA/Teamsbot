import { createHmac, timingSafeEqual } from "node:crypto";

export const SLACK_MAX_SKEW_SECONDS = 60 * 5;

export type SlackSignatureResult = "ok" | "misconfigured" | "invalid" | "stale";

/**
 * Verify a Slack request signature (v0 scheme).
 * `rawBody` must be the exact bytes Slack sent (read with `req.text()`).
 */
export function verifySlackSignature(opts: {
  signingSecret: string | undefined;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  rawBody: string;
  nowSeconds?: number;
}): SlackSignatureResult {
  const { signingSecret, timestamp, signature, rawBody } = opts;
  if (!signingSecret || signingSecret.trim() === "") return "misconfigured";
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || !signature) return "invalid";

  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > SLACK_MAX_SKEW_SECONDS) return "stale";

  const expected = Buffer.from(
    "v0=" + createHmac("sha256", signingSecret).update(`v0:${timestamp}:${rawBody}`).digest("hex"),
  );
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length) return "invalid";
  return timingSafeEqual(expected, actual) ? "ok" : "invalid";
}

/** Only Slack's own response_url endpoints may be called back (SSRF guard). */
export function isAllowedSlackResponseUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.hostname === "hooks.slack.com" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (url.pathname.startsWith("/actions/") || url.pathname.startsWith("/commands/"))
  );
}

export type ApprovalPayload = {
  type: string;
  team: { id: string };
  user: { id: string; username?: string; name?: string };
  response_url?: string;
  message?: { blocks?: unknown[] };
  state?: { values?: { reason_block?: { input_reason?: { value?: string | null } } } };
  actions: { action_id: string; value?: string }[];
};

export type ParsedApproval =
  | { ok: true; payload: ApprovalPayload; responseId: number }
  | { ok: false };

/** Safely parse the urlencoded `payload` of an approval button click. Never throws. */
export function parseApprovalPayload(rawBody: string): ParsedApproval {
  try {
    const raw = new URLSearchParams(rawBody).get("payload");
    if (!raw) return { ok: false };
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== "object") return { ok: false };
    if (payload.type !== "block_actions") return { ok: false };
    if (typeof payload.team?.id !== "string" || !payload.team.id) return { ok: false };
    if (typeof payload.user?.id !== "string" || !payload.user.id) return { ok: false };

    const action = Array.isArray(payload.actions) ? payload.actions[0] : undefined;
    if (!action || action.action_id !== "approve_action") return { ok: false };

    const value = JSON.parse(typeof action.value === "string" ? action.value : "{}");
    const id = value?.response_id;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return { ok: false };

    return { ok: true, payload: payload as ApprovalPayload, responseId: id };
  } catch {
    return { ok: false };
  }
}

/** The click's Slack team must be one the response's scope has registered. */
export function slackTeamMatches(
  clickTeamId: string,
  registeredTeamIds: (string | null | undefined)[],
): boolean {
  if (!clickTeamId) return false;
  return registeredTeamIds.some((t) => !!t && t === clickTeamId);
}
