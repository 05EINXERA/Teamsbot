import test from "node:test";
import assert from "node:assert/strict";
import { fetchAllPages } from "../lib/paginate.ts";
import { toJstDateString } from "../lib/jst.ts";

function makePagedDataset(total) {
  return Array.from({ length: total }, (_, i) => ({
    id: i + 1,
    created_at: "2026-03-31T15:30:00.000Z", // 2026-04-01 00:30 JST
  }));
}

test("fetchAllPages returns empty array on 0 rows with 1 page call", async () => {
  const ranges = [];
  const rows = await fetchAllPages(async (from, to) => {
    ranges.push([from, to]);
    return { data: [], error: null };
  });
  assert.deepEqual(rows, []);
  assert.deepEqual(ranges, [[0, 999]]);
});

test("fetchAllPages handles <1000, exact 1000, and >1000 rows without truncation", async () => {
  for (const [total, expectedRanges] of [
    [350, [[0, 999]]],
    [1000, [[0, 999], [1000, 1999]]],
    [2500, [[0, 999], [1000, 1999], [2000, 2999]]],
  ]) {
    const dataset = makePagedDataset(total);
    const ranges = [];
    const rows = await fetchAllPages(async (from, to) => {
      ranges.push([from, to]);
      return { data: dataset.slice(from, to + 1), error: null };
    });
    assert.equal(rows.length, total);
    assert.equal(rows[0].id, 1);
    assert.equal(rows[total - 1].id, total);
    assert.deepEqual(ranges, expectedRanges);
  }
});

test("fetchAllPages throws immediately if any page returns an error", async () => {
  let calls = 0;
  await assert.rejects(
    fetchAllPages(async (from, to) => {
      calls++;
      if (from === 1000) return { data: null, error: { message: "connection lost" } };
      return { data: makePagedDataset(to - from + 1), error: null };
    }),
    /connection lost/,
  );
  assert.equal(calls, 2);
});

test("monthly-style >1000 row aggregation preserves all rows and JST dates", async () => {
  const dataset = Array.from({ length: 1205 }, (_, i) => ({
    id: i + 1,
    submitted_by: `user-${i + 1}`,
    created_at: i === 0 ? "2026-02-28T15:00:00.000Z" : "2026-03-31T14:59:59.000Z",
  }));

  const rows = await fetchAllPages(async (from, to) => ({
    data: dataset.slice(from, to + 1),
    error: null,
  }));

  const mapped = rows.map(r => ({
    submitted_by: r.submitted_by,
    submission_date: toJstDateString(r.created_at),
  }));

  assert.equal(mapped.length, 1205);
  assert.equal(mapped[0].submission_date, "2026-03-01");
  assert.equal(mapped[1204].submission_date, "2026-03-31");
  assert.equal(mapped[1204].submitted_by, "user-1205");
});
