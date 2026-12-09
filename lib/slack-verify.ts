import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies that a request really came from Slack, using the app's Signing
 * Secret (Slack console → Basic Information → App Credentials).
 * https://api.slack.com/authentication/verifying-requests-from-slack
 *
 * `rawBody` must be the exact bytes Slack sent, before any parsing.
 * Fails closed: no secret configured means every request is rejected.
 */
export function verifySlackSignature(req: Request, rawBody: string): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret) {
    console.error("[slack] SLACK_SIGNING_SECRET is not set; rejecting request");
    return false;
  }

  const timestamp = req.headers.get("x-slack-request-timestamp");
  const signature = req.headers.get("x-slack-signature");
  if (!timestamp || !signature) return false;

  // Reject replays older than 5 minutes.
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 60 * 5) return false;

  const expected =
    "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex");

  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Slack only ever gives out response URLs on hooks.slack.com. */
export function isSlackResponseUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "hooks.slack.com";
  } catch {
    return false;
  }
}
