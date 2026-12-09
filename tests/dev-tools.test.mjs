import test from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter, BRANCH_RE, renderIndex } from "../scripts/dev-status.mjs";

test("parseFrontmatter reads scalars, lists and strips inline comments", () => {
  const fm = parseFrontmatter("---\nid: CHG-0002\nstatus: ready  # note\nfindings: [SEC-01, INT-01]\ncommits: []\n---\nbody");
  assert.equal(fm.id, "CHG-0002");
  assert.equal(fm.status, "ready");
  assert.deepEqual(fm.findings, ["SEC-01", "INT-01"]);
  assert.deepEqual(fm.commits, []);
});

test("branch naming rule", () => {
  assert.ok(BRANCH_RE.test("security/CHG-0002-slack-signature-verification"));
  assert.ok(BRANCH_RE.test("chore/CHG-0000-agentic-workflow"));
  for (const bad of ["main", "fix/slack", "fix/CHG-2-x", "hotfix/CHG-0001-x", "fix/CHG-0001-Bad_Name", "fix/CHG-0001-"]) {
    assert.ok(!BRANCH_RE.test(bad), bad);
  }
});

test("renderIndex marks missing change.md", () => {
  const out = renderIndex([{ dir: "CHG-0009-x", fm: null }]);
  assert.match(out, /INVALID/);
});
