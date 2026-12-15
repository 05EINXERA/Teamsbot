import test from "node:test";
import assert from "node:assert/strict";
import {
  isUniqueViolation,
  runWithDailyClaim,
  runWorkspacesIsolated,
} from "../lib/daily-check.ts";

const quiet = () => {};

test("isUniqueViolation matches Postgres 23505 only", () => {
  assert.equal(isUniqueViolation({ code: "23505" }), true);
  assert.equal(isUniqueViolation({ code: "42P01" }), false);
  assert.equal(isUniqueViolation(null), false);
  assert.equal(isUniqueViolation(undefined), false);
});

test("runWithDailyClaim skips without releasing when claim fails with 23505", async () => {
  let released = false;
  let worked = false;
  const result = await runWithDailyClaim(
    async () => ({ error: { code: "23505", message: "duplicate key" } }),
    async () => { released = true; },
    async () => { worked = true; return "ok"; },
    quiet,
  );
  assert.equal(result, "already_processed_today");
  assert.equal(released, false);
  assert.equal(worked, false);
});

test("runWithDailyClaim throws instead of skipping on non-23505 claim errors", async () => {
  let released = false;
  await assert.rejects(
    runWithDailyClaim(
      async () => ({ error: { code: "08006", message: "db connection failed" } }),
      async () => { released = true; },
      async () => "ok",
      quiet,
    ),
    /db connection failed/,
  );
  assert.equal(released, false);
});

test("runWithDailyClaim releases claim and rethrows when work fails", async () => {
  let released = false;
  await assert.rejects(
    runWithDailyClaim(
      async () => ({ error: null }),
      async () => { released = true; return { error: null }; },
      async () => { throw new Error("responses query failed"); },
      quiet,
    ),
    /responses query failed/,
  );
  assert.equal(released, true);
});

test("runWithDailyClaim preserves original error even if claim release fails", async () => {
  await assert.rejects(
    runWithDailyClaim(
      async () => ({ error: null }),
      async () => ({ error: { message: "delete failed" } }),
      async () => { throw new Error("holiday query failed"); },
      quiet,
    ),
    /holiday query failed/,
  );
});

test("runWorkspacesIsolated isolates failures so remaining workspaces continue", async () => {
  const workspaces = [
    { id: "ws-1", name: "Alpha" },
    { id: "ws-2", name: "Beta" },
    { id: "ws-3", name: "Gamma" },
  ];
  const results = await runWorkspacesIsolated(
    workspaces,
    async (ws) => {
      if (ws.id === "ws-2") throw new Error("boom");
      return `done:${ws.id}`;
    },
    quiet,
  );
  assert.deepEqual(results, {
    Alpha: "done:ws-1",
    Beta: "error",
    Gamma: "done:ws-3",
  });
});
