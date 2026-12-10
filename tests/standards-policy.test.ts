import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDatabase, createDatabase, createProject, getWorkbench } from "../server/db.js";
import { approveStandardsPolicy, defaultPolicy, draftStandardsPolicy, getActiveStandardsPolicy } from "../server/standards-policies.js";
import { validateDocumentGate } from "../server/governance.js";
import { approveRequirement, updateRequirement } from "../server/requirements-service.js";

function setup(t: TestContext) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kente-policies-"));
  const db = createDatabase(`file:${path.join(directory, "workbench.sqlite")}`);
  t.after(() => { closeDatabase(db); rmSync(directory, { recursive: true, force: true }); });
  const projectId = String(createProject(db, "Policy consumer").id);
  return { db, projectId };
}

test("policy drafts are inert until approved and stale revisions cannot replace the baseline", t => {
  const { db } = setup(t);
  const config = { ...defaultPolicy, requireQaDesignForFrs: true };
  draftStandardsPolicy(db, config, 0);
  assert.equal(getActiveStandardsPolicy(db), undefined);
  draftStandardsPolicy(db, { ...config, requireApprovedMappings: true }, 0);
  approveStandardsPolicy(db, 1);
  assert.equal(getActiveStandardsPolicy(db)?.version, 1);
  assert.throws(() => approveStandardsPolicy(db, 2), /newer baseline/);
  assert.throws(() => draftStandardsPolicy(db, config, 0), /baseline changed/);
  assert.throws(() => draftStandardsPolicy(db, { requireQaDesignForFrs: "yes" }, 1), /valid standards/);
});

test("approved global policy applies to every project's FRS, mappings and architecture", t => {
  const { db, projectId } = setup(t);
  const other = String(createProject(db, "Second consumer").id);
  const requirement = updateRequirement(db, projectId, { kind: "business", key: "BR-001", title: "Clear prices", owner: "Business", outcome: "All customers see the total." }, "Business Owner").requirements[0];
  draftStandardsPolicy(db, { requireQaDesignForFrs: true, requireApprovedMappings: true, requiredArchitectureViews: ["Technology"] }, 0);
  approveStandardsPolicy(db, 1);
  for (const id of [projectId, other]) {
    const snapshot = getWorkbench(db, id);
    assert.ok(validateDocumentGate(db, snapshot.documents.find(item => item.type === "FRS")!.id).reasons.some(reason => /QA coverage required/.test(reason)));
    assert.ok(validateDocumentGate(db, snapshot.documents.find(item => item.type === "HLA")!.id).reasons.some(reason => /Technology \/ target/.test(reason)));
  }
  assert.throws(() => approveRequirement(db, projectId, requirement.id, requirement.revision, "Business Lead"), /human-reviewed eTOM/);
});
