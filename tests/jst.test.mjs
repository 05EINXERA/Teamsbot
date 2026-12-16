import test from "node:test";
import assert from "node:assert/strict";
import {
  getJstDateString,
  getJstDayRange,
  getPreviousJstMonthRange,
  isJstWeekend,
  toJstDateString,
} from "../lib/jst.ts";

test("getJstDateString flips date at 15:00 UTC (00:00 JST)", () => {
  assert.equal(getJstDateString(new Date("2026-04-10T14:59:59.999Z")), "2026-04-10");
  assert.equal(getJstDateString(new Date("2026-04-10T15:00:00.000Z")), "2026-04-11");
});

test("isJstWeekend follows JST day boundaries around 15:00 UTC", () => {
  // 2026-04-10 is Friday UTC; 14:59Z = Fri 23:59 JST, 15:00Z = Sat 00:00 JST
  assert.equal(isJstWeekend(new Date("2026-04-10T14:59:59.999Z")), false);
  assert.equal(isJstWeekend(new Date("2026-04-10T15:00:00.000Z")), true);

  // 2026-04-12 is Sunday UTC; 14:59Z = Sun 23:59 JST, 15:00Z = Mon 00:00 JST
  assert.equal(isJstWeekend(new Date("2026-04-12T14:59:59.999Z")), true);
  assert.equal(isJstWeekend(new Date("2026-04-12T15:00:00.000Z")), false);
});

test("getJstDayRange returns half-open UTC ISO range for the JST day", () => {
  // 2026-03-31T15:00:00Z is 2026-04-01 00:00 JST
  const range = getJstDayRange(new Date("2026-03-31T15:00:00.000Z"));
  assert.deepEqual(range, {
    date: "2026-04-01",
    start: "2026-03-31T15:00:00.000Z",
    end: "2026-04-01T15:00:00.000Z",
  });

  // 2026-03-31T14:59:59.999Z is still 2026-03-31 23:59:59.999 JST
  const prev = getJstDayRange(new Date("2026-03-31T14:59:59.999Z"));
  assert.deepEqual(prev, {
    date: "2026-03-31",
    start: "2026-03-30T15:00:00.000Z",
    end: "2026-03-31T15:00:00.000Z",
  });
});

test("toJstDateString converts ISO timestamps to JST YYYY-MM-DD and handles empty/invalid", () => {
  assert.equal(toJstDateString("2026-05-01T14:59:59.999Z"), "2026-05-01");
  assert.equal(toJstDateString("2026-05-01T15:00:00.000Z"), "2026-05-02");
  assert.equal(toJstDateString(""), "");
  assert.equal(toJstDateString(null), "");
  assert.equal(toJstDateString(undefined), "");
  assert.equal(toJstDateString("not-a-date"), "");
});

test("getPreviousJstMonthRange handles month ends, year boundary and leap February", () => {
  // 2026-03-31T14:59:59Z is still March 31 JST -> previous month is February 2026
  assert.deepEqual(getPreviousJstMonthRange(new Date("2026-03-31T14:59:59.999Z")), {
    start: "2026-01-31T15:00:00.000Z",
    end: "2026-02-28T15:00:00.000Z",
    label: "February 2026",
  });

  // 2026-03-31T15:00:00Z is April 1 00:00 JST -> previous month is March 2026
  assert.deepEqual(getPreviousJstMonthRange(new Date("2026-03-31T15:00:00.000Z")), {
    start: "2026-02-28T15:00:00.000Z",
    end: "2026-03-31T15:00:00.000Z",
    label: "March 2026",
  });

  // 2025-12-31T15:00:00Z is Jan 1 2026 00:00 JST -> previous month is December 2025
  assert.deepEqual(getPreviousJstMonthRange(new Date("2025-12-31T15:00:00.000Z")), {
    start: "2025-11-30T15:00:00.000Z",
    end: "2025-12-31T15:00:00.000Z",
    label: "December 2025",
  });

  // Leap year Feb 2028 (29 days)
  assert.deepEqual(getPreviousJstMonthRange(new Date("2028-03-01T00:00:00.000Z")), {
    start: "2028-01-31T15:00:00.000Z",
    end: "2028-02-29T15:00:00.000Z",
    label: "February 2028",
  });
});
