import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifySlackSignature,
  isAllowedSlackResponseUrl,
  parseApprovalPayload,
  slackTeamMatches,
} from "../lib/slack-security.ts";

const SECRET = "slack-signing-secret";
const NOW = 1_800_000_000;
const sign = (body, ts, secret = SECRET) =>
  "v0=" + createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");
const verify = (o = {}) => {
  const body = o.body ?? "payload=%7B%7D";
  const ts = o.ts ?? String(NOW);
  return verifySlackSignature({
    signingSecret: "secret" in o ? o.secret : SECRET,
    timestamp: "timestamp" in o ? o.timestamp : ts,
    signature: "signature" in o ? o.signature : sign(body, ts),
    rawBody: body,
    nowSeconds: NOW,
  });
};

test("valid signature is ok", () => assert.equal(verify(), "ok"));

test("missing secret fails closed as misconfigured", () => {
  for (const secret of [undefined, "", "  "]) assert.equal(verify({ secret }), "misconfigured");
});

test("bad, missing or wrong-version signatures are invalid", () => {
  assert.equal(verify({ signature: sign("payload=%7B%7D", String(NOW), "other") }), "invalid");
  assert.equal(verify({ signature: null }), "invalid");
  assert.equal(verify({ signature: "" }), "invalid");
  assert.equal(verify({ signature: "v1=abc" }), "invalid");
  assert.equal(verify({ signature: "v0=short" }), "invalid");
});

test("tampered body is invalid", () => {
  const ts = String(NOW);
  const signature = sign("payload=%7B%7D", ts);
  assert.equal(
    verifySlackSignature({ signingSecret: SECRET, timestamp: ts, signature, rawBody: "payload=%7B%22x%22%3A1%7D", nowSeconds: NOW }),
    "invalid",
  );
});

test("stale, future, missing or non-numeric timestamps are rejected", () => {
  for (const delta of [-301, 301, -86400]) {
    const ts = String(NOW + delta);
    assert.equal(verify({ ts }), "stale", String(delta));
  }
  assert.equal(verify({ ts: String(NOW - 299) }), "ok");
  assert.equal(verify({ timestamp: null }), "invalid");
  assert.equal(verify({ timestamp: "abc", signature: sign("payload=%7B%7D", "abc") }), "invalid");
});

test("response_url allow-list", () => {
  const ok = "https://hooks.slack.com/actions/T123/456/abcDEF";
  assert.equal(isAllowedSlackResponseUrl(ok), true);
  assert.equal(isAllowedSlackResponseUrl("https://hooks.slack.com/commands/T1/2/x"), true);
  for (const bad of [
    "http://hooks.slack.com/actions/T1/2/x",
    "https://hooks.slack.com.evil.com/actions/T1/2/x",
    "https://evil.com/hooks.slack.com/actions/T1/2/x",
    "https://hooks.slack.com@evil.com/actions/T1/2/x",
    "https://user:pw@hooks.slack.com/actions/T1/2/x",
    "https://hooks.slack.com:8443/actions/T1/2/x",
    "https://hooks.slack.com/services/T1/2/x",
    "https://169.254.169.254/latest/meta-data",
    "http://localhost:3000/api",
    "javascript:alert(1)",
    "not a url",
    "",
    undefined,
    null,
    42,
  ]) {
    assert.equal(isAllowedSlackResponseUrl(bad), false, String(bad));
  }
});

const body = (payload) => "payload=" + encodeURIComponent(typeof payload === "string" ? payload : JSON.stringify(payload));
const goodPayload = (over = {}) => ({
  type: "block_actions",
  team: { id: "T1" },
  user: { id: "U1", username: "kim" },
  response_url: "https://hooks.slack.com/actions/T1/2/x",
  message: { blocks: [] },
  actions: [{ action_id: "approve_action", value: JSON.stringify({ response_id: 42 }) }],
  ...over,
});

test("parseApprovalPayload accepts a real approval click", () => {
  const r = parseApprovalPayload(body(goodPayload()));
  assert.equal(r.ok, true);
  assert.equal(r.responseId, 42);
  assert.equal(r.payload.team.id, "T1");
});

test("parseApprovalPayload rejects malformed input instead of throwing", () => {
  const cases = [
    "",
    "foo=bar",
    body("{not json"),
    body("null"),
    body(goodPayload({ type: "view_submission" })),
    body(goodPayload({ actions: [] })),
    body(goodPayload({ actions: undefined })),
    body(goodPayload({ actions: [{ action_id: "other", value: "{}" }] })),
    body(goodPayload({ actions: [{ action_id: "approve_action", value: "{bad" }] })),
    body(goodPayload({ actions: [{ action_id: "approve_action", value: "{}" }] })),
    body(goodPayload({ actions: [{ action_id: "approve_action", value: JSON.stringify({ response_id: "1; drop" }) }] })),
    body(goodPayload({ actions: [{ action_id: "approve_action", value: JSON.stringify({ response_id: -3 }) }] })),
    body(goodPayload({ team: undefined })),
    body(goodPayload({ user: undefined })),
  ];
  for (const c of cases) assert.equal(parseApprovalPayload(c).ok, false, c);
});

test("slackTeamMatches requires the click's team among the registered teams", () => {
  assert.equal(slackTeamMatches("T1", ["T1", null, undefined]), true);
  assert.equal(slackTeamMatches("T2", ["T1"]), false);
  assert.equal(slackTeamMatches("T1", []), false);
  assert.equal(slackTeamMatches("T1", [null, undefined, ""]), false);
  assert.equal(slackTeamMatches("", [""]), false);
});
