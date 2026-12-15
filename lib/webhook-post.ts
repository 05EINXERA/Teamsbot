export type WebhookResult = { ok: true } | { ok: false; status?: number; error: string };

const SLACK_WEBHOOK_PATH = /^\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;

/** Only Slack incoming webhook URLs (`https://hooks.slack.com/services/...`) are allowed (SSRF guard). */
export function isAllowedSlackWebhook(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (value !== value.trim() || /[\r\n\t]/.test(value)) return false;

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
    url.search === "" &&
    url.hash === "" &&
    SLACK_WEBHOOK_PATH.test(url.pathname)
  );
}

/** Validate optional webhook URL fields (`undefined`/`null`/`""` allowed; any non-empty value must pass allow-list). */
export function validateOptionalSlackWebhookUrls(
  fields: Record<string, unknown>,
): { ok: true } | { ok: false; field: string } {
  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue;
    if (!isAllowedSlackWebhook(value)) return { ok: false, field };
  }
  return { ok: true };
}

type Options = {
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  log?: (msg: string) => void;
};

/**
 * POST a JSON payload to a Slack webhook. Never throws: disallowed URLs,
 * redirects, network errors and non-2xx responses come back as `{ ok: false }`
 * so one failed send cannot abort the other notifications or turn a saved
 * submission into a 500.
 */
export async function postWebhook(
  url: string,
  payload: unknown,
  { fetchImpl = fetch, log = console.error }: Options = {},
): Promise<WebhookResult> {
  if (!isAllowedSlackWebhook(url)) {
    log("[slack] refusing to post to disallowed webhook URL");
    return { ok: false, error: "disallowed webhook URL" };
  }

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "manual",
    });
    if (!res.ok) {
      log(`[slack] webhook responded ${res.status}`);
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`[slack] webhook send failed: ${message}`);
    return { ok: false, error: message };
  }
}
