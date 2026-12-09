import { createHash, timingSafeEqual } from "node:crypto";

export type CronAuthResult = "ok" | "misconfigured" | "unauthorized";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Fail-closed check of a cron `Authorization: Bearer <secret>` header.
 * - secret unset/blank  -> "misconfigured" (never run the job unauthenticated)
 * - header missing/wrong -> "unauthorized"
 * Digests are compared so length differences are not leaked.
 */
export function checkCronAuth(
  authHeader: string | null | undefined,
  secret: string | undefined,
): CronAuthResult {
  if (!secret || secret.trim() === "") return "misconfigured";
  const expected = digest(`Bearer ${secret}`);
  const actual = digest(authHeader ?? "");
  return timingSafeEqual(expected, actual) ? "ok" : "unauthorized";
}

/** Returns a Response to send when auth fails, or null when the request may proceed. */
export function cronAuthFailure(req: { headers: { get(name: string): string | null } }): Response | null {
  const result = checkCronAuth(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (result === "ok") return null;
  if (result === "misconfigured") {
    console.error("[cron] CRON_SECRET is not set; refusing to run");
    return Response.json({ error: "Cron not configured" }, { status: 500 });
  }
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
