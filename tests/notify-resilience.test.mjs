import test from "node:test";
import assert from "node:assert/strict";
import { postWebhook } from "../lib/webhook-post.ts";
import { memoizeUntilFailure } from "../lib/memoize-until-failure.ts";

const quiet = () => {};

test("postWebhook reports success for 2xx", async () => {
  const f = async () => new Response("ok", { status: 200 });
  assert.deepEqual(await postWebhook("https://h/x", { a: 1 }, { fetchImpl: f, log: quiet }), { ok: true });
});

test("postWebhook does not throw on 4xx/5xx and reports status", async () => {
  for (const status of [400, 404, 500]) {
    const f = async () => new Response("no", { status });
    const r = await postWebhook("https://h/x", {}, { fetchImpl: f, log: quiet });
    assert.equal(r.ok, false);
    assert.equal(r.status, status);
  }
});

test("postWebhook does not throw on network errors", async () => {
  const f = async () => { throw new Error("ECONNRESET"); };
  const r = await postWebhook("https://h/x", {}, { fetchImpl: f, log: quiet });
  assert.equal(r.ok, false);
  assert.match(r.error, /ECONNRESET/);
});

test("postWebhook sends JSON POST", async () => {
  let seen;
  const f = async (url, init) => { seen = { url, init }; return new Response("", { status: 200 }); };
  await postWebhook("https://h/x", { a: 1 }, { fetchImpl: f, log: quiet });
  assert.equal(seen.url, "https://h/x");
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers["Content-Type"], "application/json");
  assert.equal(seen.init.body, '{"a":1}');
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
