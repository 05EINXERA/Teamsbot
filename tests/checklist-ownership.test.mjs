import test from "node:test";
import assert from "node:assert/strict";
import { parseRowId, normalizeIdList, allIdsOwned, validateChecklistTree } from "../lib/checklist-ownership.ts";

test("parseRowId accepts positive integer ids only", () => {
  assert.equal(parseRowId("12"), 12);
  assert.equal(parseRowId(7), 7);
  for (const bad of ["0", "-1", "1.5", "abc", "", "1; drop", null, undefined, {}, NaN, 0, 9999999999999999999]) {
    assert.equal(parseRowId(bad), null, String(bad));
  }
});

test("normalizeIdList validates, dedupes and bounds", () => {
  assert.deepEqual(normalizeIdList([1, 2, 2, "3"]), { ok: true, ids: [1, 2, 3] });
  for (const bad of [undefined, null, "1", {}, [1, "x"], [0], [-5], Array.from({ length: 501 }, (_, i) => i + 1)]) {
    assert.equal(normalizeIdList(bad).ok, false);
  }
  assert.equal(normalizeIdList([]).ok, true);
});

test("allIdsOwned", () => {
  assert.equal(allIdsOwned([1, 2], [1, 2, 3]), true);
  assert.equal(allIdsOwned([1, 9], [1, 2, 3]), false);
  assert.equal(allIdsOwned([], []), true);
});

const own = { sections: [10, 11], items: [100, 101, 102] };
const tree = (sections) => validateChecklistTree(sections, own.sections, own.items);

test("tree: own ids and brand-new rows are accepted", () => {
  assert.deepEqual(
    tree([
      { id: 10, title: "a", tasks: [{ id: 100, label: "x" }, { label: "new" }] },
      { title: "new section", tasks: [{ id: 101 }, { id: null, label: "n" }] },
      { id: 11 },
    ]),
    { ok: true },
  );
  assert.deepEqual(tree([]), { ok: true });
});

test("tree: foreign section id is rejected", () => {
  assert.deepEqual(tree([{ id: 999, tasks: [] }]), { ok: false, reason: "foreign_section" });
});

test("tree: foreign item id is rejected even inside an own section", () => {
  assert.deepEqual(tree([{ id: 10, tasks: [{ id: 555 }] }]), { ok: false, reason: "foreign_item" });
  assert.deepEqual(tree([{ title: "n", tasks: [{ id: 555 }] }]), { ok: false, reason: "foreign_item" });
});

test("tree: malformed shapes are rejected", () => {
  for (const bad of [undefined, null, "x", {}, [null], [1], [{ id: "abc" }], [{ id: 0 }], [{ id: 10, tasks: "x" }], [{ id: 10, tasks: [null] }], [{ id: 10, tasks: [{ id: "x" }] }]]) {
    const r = tree(bad);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(r.reason, "shape", JSON.stringify(bad));
  }
});
