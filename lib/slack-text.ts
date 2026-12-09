/**
 * Escape user-supplied text for a Slack `mrkdwn` field. Slack requires only
 * `&`, `<` and `>` to be escaped; this stops `<!channel>`, `<@U..>` and
 * `<url|label>` in a name or comment from acting as mentions or links.
 */
export function escapeSlack(text: unknown): string {
  if (text === null || text === undefined) return "";
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
