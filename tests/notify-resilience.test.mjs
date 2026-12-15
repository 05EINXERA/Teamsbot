import test from "node:test";
import assert from "node:assert/strict";
import { postWebhook } from "../lib/webhook-post.ts";
import { memoizeUntilFailure } from "../lib/memoize-until-failure.ts";

const quiet = () => {};
const VALID_WEBHOOK = "https://hooks.slack.com/services/T1/B2/test-token";

test("postWebhook reports success for 2xx", async () => {
  const f = async () => new Response("ok", { status: 200 });
  assert.deepEqual(await postWebhook(VALID_WEBHOOK, { a: 1 }, { fetchImpl: f, log: quiet }), { ok: true });
});

test("postWebhook does not throw on 4xx/5xx and reports status", async () => {
  for (const status of [400, 404, 500]) {
    const f = async () => new Response("no", { status });
    const r = await postWebhook(VALID_WEBHOOK, {}, { fetchImpl: f, log: quiet });
    assert.equal(r.ok, false);
    assert.equal(r.status, status);
  }
});

test("postWebhook does not throw on network errors", async () => {
  const f = async () => { throw new Error("ECONNRESET"); };
  const r = await postWebhook(VALID_WEBHOOK, {}, { fetchImpl: f, log: quiet });
  assert.equal(r.ok, false);
  assert.match(r.error, /ECONNRESET/);
});

test("postWebhook sends JSON POST", async () => {
  let seen;
  const f = async (url, init) => { seen = { url, init }; return new Response("", { status: 200 }); };
  await postWebhook(VALID_WEBHOOK, { a: 1 }, { fetchImpl: f, log: quiet });
  assert.equal(seen.url, VALID_WEBHOOK);
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers["Content-Type"], "application/json");
  assert.equal(seen.init.body, '{"a":1}');
  assert.equal(seen.init.redirect, "manual");
});

test("memoizeUntilFailure caches success but retries after a rejection", async () => {
  let calls = 0;
  const get = memoizeUntilFailure(async () => {
    calls++;
    if (calls === 1) throw new Error("init failed");
    return { app: calls };
  });
  await assert.rejects(get(), /init failed/);
  const a = await get();              // retried, not the cached rejection
  const b = await get();              // now cached
  assert.equal(a, b);
  assert.equal(calls, 2);
});

test("memoizeUntilFailure shares one in-flight call", async () => {
  let calls = 0;
  const get = memoizeUntilFailure(async () => { calls++; return calls; });
  const [x, y] = await Promise.all([get(), get()]);
  assert.equal(x, y);
  assert.equal(calls, 1);
});

test("postWebhook refuses disallowed URLs without calling fetchImpl", async () => {
  let called = false;
  const f = async () => { called = true; return new Response("ok", { status: 200 }); };
  for (const bad of [
    "https://hooks.slack.com@evil.com/services/T1/B1/x",
    "http://169.254.169.254/latest/meta-data",
  ]) {
    const r = await postWebhook(bad, { text: "hi" }, { fetchImpl: f, log: quiet });
    assert.equal(r.ok, false, bad);
    assert.equal(r.error, "disallowed webhook URL");
  }
  assert.equal(called, false);
});

test("postWebhook disables redirects and treats 302 as failure", async () => {
  let seenRedirect;
  const f = async (_url, init) => {
    seenRedirect = init.redirect;
    return new Response("", { status: 302, headers: { location: "https://evil.com" } });
  };
  const r = await postWebhook(
    VALID_WEBHOOK,
    { text: "hi" },
    { fetchImpl: f, log: quiet },
  );
  assert.equal(seenRedirect, "manual");
  assert.equal(r.ok, false);
  assert.equal(r.status, 302);
});
