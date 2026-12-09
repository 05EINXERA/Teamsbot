import test from "node:test";
import assert from "node:assert/strict";
import { escapeSlack } from "../lib/slack-text.ts";
import { parseSubmission, valueKeysBelongToChecklist } from "../lib/submit-validation.ts";

test("escapeSlack neutralises mentions, links and entities, leaves normal text", () => {
  assert.equal(escapeSlack("<!channel> hi"), "&lt;!channel&gt; hi");
  assert.equal(escapeSlack("<https://evil.example|click>"), "&lt;https://evil.example|click&gt;");
  assert.equal(escapeSlack("A & B"), "A &amp; B");
  assert.equal(escapeSlack("山田 太郎：問題なし"), "山田 太郎：問題なし");
  assert.equal(escapeSlack("&lt;"), "&amp;lt;");
  assert.equal(escapeSlack(undefined), "");
});

const good = {
  checklist_id: 5, submitted_by: "山田", reason: "ok",
  values: { 10: "true", 11: "false" },
  completedItems: 1, totalItems: 2, department_id: 3, user_id: 7,
};

test("parseSubmission accepts what the public forms send", () => {
  const r = parseSubmission(good);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, {
    checklistId: 5, submittedBy: "山田", reason: "ok",
    values: { "10": "true", "11": "false" }, departmentId: 3, userId: 7,
  });
});

test("parseSubmission accepts the small-form payload (no dept/user, reason omitted)", () => {
  const r = parseSubmission({ checklist_id: "5", submitted_by: "x", values: { 1: "true" } });
  assert.equal(r.ok, true);
  assert.equal(r.value.departmentId, null);
  assert.equal(r.value.userId, null);
  assert.equal(r.value.reason, null);
});

test("parseSubmission rejects malformed input", () => {
  const bad = [
    null, "x", [],
    { ...good, checklist_id: "abc" },
    { ...good, checklist_id: -1 },
    { ...good, submitted_by: "" },
    { ...good, submitted_by: 5 },
    { ...good, reason: { a: 1 } },
    { ...good, values: null },
    { ...good, values: [] },
    { ...good, values: { abc: "true" } },
    { ...good, values: { 1: { x: 1 } } },
    { ...good, department_id: "x" },
    { ...good, user_id: 0 },
  ];
  for (const b of bad) assert.equal(parseSubmission(b).ok, false, JSON.stringify(b));
});

test("valueKeysBelongToChecklist", () => {
  assert.equal(valueKeysBelongToChecklist(["10", "11"], [10, 11, 12]), true);
  assert.equal(valueKeysBelongToChecklist(["10", "99"], [10, 11, 12]), false);
  assert.equal(valueKeysBelongToChecklist([], [10]), true);
});
