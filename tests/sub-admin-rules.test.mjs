import test from "node:test";
import assert from "node:assert/strict";
import { parseRowId, normalizeChecklistIds, allIdsOwned } from "../lib/sub-admin-rules.ts";

test("parseRowId accepts positive integer ids only", () => {
  assert.equal(parseRowId("12"), 12);
  assert.equal(parseRowId(7), 7);
  for (const bad of ["0", "-1", "1.5", "abc", "1; drop", "", " 3", "9999999999999999999", null, undefined, {}, NaN, 1.2]) {
    assert.equal(parseRowId(bad), null, String(bad));
  }
});

test("normalizeChecklistIds validates shape and dedupes", () => {
  assert.deepEqual(normalizeChecklistIds([1, 2, 2, "3"]), { ok: true, ids: [1, 2, 3] });
  assert.deepEqual(normalizeChecklistIds([]), { ok: true, ids: [] });
  for (const bad of [null, "1,2", {}, [1, "x"], [0], [-1], [1.5], [null], Array.from({ length: 501 }, (_, i) => i + 1)]) {
    assert.equal(normalizeChecklistIds(bad).ok, false, JSON.stringify(bad)?.slice(0, 30));
  }
});

test("allIdsOwned rejects any id outside the workspace", () => {
  assert.equal(allIdsOwned([1, 2], [1, 2, 3]), true);
  assert.equal(allIdsOwned([], []), true);
  assert.equal(allIdsOwned([1, 99], [1, 2, 3]), false);
  assert.equal(allIdsOwned([1], []), false);
});
