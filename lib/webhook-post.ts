export type WebhookResult = { ok: true } | { ok: false; status?: number; error: string };

type Options = {
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  log?: (msg: string) => void;
};

/**
 * POST a JSON payload to a Slack webhook. Never throws: network errors and
 * non-2xx responses come back as `{ ok: false }` so one failed send cannot
 * abort the other notifications or turn a saved submission into a 500.
 */
export async function postWebhook(
  url: string,
  payload: unknown,
  { fetchImpl = fetch, log = console.error }: Options = {},
): Promise<WebhookResult> {
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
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
