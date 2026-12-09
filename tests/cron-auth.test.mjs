import test from "node:test";
import assert from "node:assert/strict";
import { checkCronAuth } from "../lib/cron-auth.ts";

const S = "s3cret-value";

test("unset or blank secret fails closed as misconfigured", () => {
  for (const secret of [undefined, "", "   "]) {
    assert.equal(checkCronAuth(`Bearer ${secret ?? ""}`, secret), "misconfigured");
    assert.equal(checkCronAuth(null, secret), "misconfigured");
  }
});

test("missing, malformed or wrong credentials are unauthorized", () => {
  for (const h of [null, "", S, `Basic ${S}`, "Bearer ", "Bearer wrong", `Bearer ${S}x`, `bearer ${S}`, `Bearer ${S.slice(1)}`]) {
    assert.equal(checkCronAuth(h, S), "unauthorized", String(h));
  }
});

test("correct bearer secret is ok", () => {
  assert.equal(checkCronAuth(`Bearer ${S}`, S), "ok");
});
