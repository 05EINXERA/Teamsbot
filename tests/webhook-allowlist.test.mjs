import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedSlackWebhook,
  validateOptionalSlackWebhookUrls,
} from "../lib/webhook-post.ts";

const VALID = "https://hooks.slack.com/services/T1/B2/test-token";

test("isAllowedSlackWebhook accepts standard Slack incoming webhook URLs", () => {
  assert.equal(isAllowedSlackWebhook(VALID), true);
  const longTokenUrl = ["https://hooks.slack.com", "services", "T" + "0".repeat(8), "B" + "0".repeat(8), "X".repeat(24)].join("/");
  assert.equal(isAllowedSlackWebhook(longTokenUrl), true);
  assert.equal(
    isAllowedSlackWebhook("https://hooks.slack.com/services/T1/B2/abc_123-XYZ"),
    true,
  );
});

test("isAllowedSlackWebhook rejects non-Slack, userinfo, port, path, and control tricks", () => {
  for (const bad of [
    // Non-HTTPS / other schemes
    "http://hooks.slack.com/services/T1/B2/x",
    "javascript:alert(1)",
    "file:///etc/passwd",
    // Userinfo tricks
    "https://hooks.slack.com@evil.com/services/T1/B2/x",
    "https://user:pass@hooks.slack.com/services/T1/B2/x",
    "https://hooks.slack.com:443@evil.com/services/T1/B2/x",
    // Port tricks
    "https://hooks.slack.com:8443/services/T1/B2/x",
    "https://hooks.slack.com:80/services/T1/B2/x",
    // Hostname tricks
    "https://hooks.slack.com.evil.com/services/T1/B2/x",
    "https://evil.com/hooks.slack.com/services/T1/B2/x",
    "https://slack.com/services/T1/B2/x",
    "https://169.254.169.254/latest/meta-data",
    "http://localhost:3000/api",
    // Path / traversal / redirect-param tricks
    "https://hooks.slack.com/actions/T1/2/x",
    "https://hooks.slack.com/commands/T1/2/x",
    "https://hooks.slack.com/services/",
    "https://hooks.slack.com/services/T1",
    "https://hooks.slack.com/services/T1/B2",
    "https://hooks.slack.com/services/T1/B2/x/extra",
    "https://hooks.slack.com/services/../actions/T1/2/x",
    "https://hooks.slack.com/services/%2e%2e/actions/T1/2/x",
    "https://hooks.slack.com/services/T1/B2/x?redirect=https://evil.com",
    "https://hooks.slack.com/services/T1/B2/x#frag",
    // Whitespace / CRLF & non-strings
    ` ${VALID}`,
    `${VALID} `,
    `${VALID}\r\n`,
    "",
    null,
    undefined,
    42,
    {},
  ]) {
    assert.equal(isAllowedSlackWebhook(bad), false, String(bad));
  }
});

test("validateOptionalSlackWebhookUrls allows omitted/null/empty and valid URLs", () => {
  assert.deepEqual(validateOptionalSlackWebhookUrls({}), { ok: true });
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      approval_url: undefined,
      security_url: null,
      reminder_url: "",
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      approval_url: VALID,
      security_url: null,
      reminder_url: "",
    }),
    { ok: true },
  );
});

test("validateOptionalSlackWebhookUrls rejects invalid URLs and non-strings by field", () => {
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      approval_url: "https://hooks.slack.com@evil.com/services/T1/B2/x",
      security_url: VALID,
    }),
    { ok: false, field: "approval_url" },
  );
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      approval_url: VALID,
      security_url: "http://127.0.0.1:8080/hook",
    }),
    { ok: false, field: "security_url" },
  );
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      reminder_url: 123,
    }),
    { ok: false, field: "reminder_url" },
  );
  assert.deepEqual(
    validateOptionalSlackWebhookUrls({
      reminder_url: {},
    }),
    { ok: false, field: "reminder_url" },
  );
});
