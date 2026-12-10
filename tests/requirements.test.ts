import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDatabase, createDatabase, createProject, createQaTestCase, createQaTestRun, generateQaFromRequirements, getQaWorkbench, getSection, getTraceabilityMap, getWorkbench, patchSection, previewQaGeneration, setSectionStatus, updateQaTestCase } from "../server/db.js";
import { approveRequirement, getRequirementWorkbench, updateCriterion, updateRequirement } from "../server/requirements-service.js";
import { listArchitectureViews, saveArchitectureView } from "../server/architecture-views.js";
import { validateSectionGate } from "../server/governance.js";
import { computeProjectReadiness } from "../server/readiness.js";

function setup(t: TestContext) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kente-requirements-"));
  const db = createDatabase(`file:${path.join(directory, "workbench.sqlite")}`);
  t.after(() => { closeDatabase(db); rmSync(directory, { recursive: true, force: true }); });
  const projectId = String(createProject(db, "Requirements journey").id);
  const br = updateRequirement(db, projectId, { kind: "business", key: "BR-001", title: "Make purchase prices clear", outcome: "Every checkout shows the total before confirmation.", owner: "Business owner" }, "Business Owner").requirements[0];
  const fr = updateRequirement(db, projectId, { kind: "functional", key: "FR-001", title: "Display total price", parentId: br.id, outcome: "Total price is visible before confirmation.", owner: "Checkout FA" }, "Functional Analyst").requirements.find(item => item.key === "FR-001")!;
  return { db, projectId, br, fr };
}

test("structured requirements support project-local IDs without cross-project parent links", t => {
  const { db, projectId, br } = setup(t);
  const other = String(createProject(db, "Independent").id);
  const result = updateRequirement(db, other, { kind: "business", key: "BR-001", title: "Independent business outcome" }, "Business Owner");
  assert.notEqual(result.requirements[0].id, br.id);
  assert.equal(getRequirementWorkbench(db, projectId).requirements.length, 2);
  assert.throws(() => updateRequirement(db, other, { kind: "functional", key: "FR-001", title: "Invalid parent", parentId: br.id }, "Functional Analyst"), /this project/);
  assert.throws(() => updateRequirement(db, projectId, { id: br.id, title: "Stale update", expectedRevision: br.revision + 1 }, "Business Owner"), /changed/);
});

test("criterion-level QA generation covers each behaviour and preserves edited tests on source changes", t => {
  const { db, projectId, fr } = setup(t);
  assert.equal(previewQaGeneration(db, projectId).drafts.length, 0);
  const first = updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Valid selection", given: "a valid bundle", when: "pricing is requested", then: "the total price is shown" }, "Functional Analyst").criteria[0];
  const second = updateCriterion(db, projectId, { key: "AC-002", requirementId: fr.id, title: "Expired selection", given: "an expired bundle", when: "pricing is requested", then: "a clear availability error is shown" }, "Functional Analyst").criteria.find(item => item.key === "AC-002")!;
  let qa = generateQaFromRequirements(db, projectId, "Quality Engineer");
  assert.equal(qa.testCases.length, 2); assert.equal(qa.coverageRows.length, 2);
  assert.deepEqual(new Set(qa.testCases.map(item => item.acceptanceCriterionId)), new Set([first.id, second.id]));
  assert.ok(qa.testCases.some(item => /availability error/.test(item.bddThen)));
  const bespoke = updateQaTestCase(db, qa.testCases[0].id, { title: "Reviewed price behaviour" });
  updateCriterion(db, projectId, { ...second, then: "a clear availability error and recovery action are shown", expectedRevision: second.revision }, "Functional Analyst");
  qa = generateQaFromRequirements(db, projectId, "Quality Engineer");
  assert.equal(qa.testCases.length, 2);
  assert.equal(qa.testCases.find(item => item.id === bespoke.id)?.title, "Reviewed price behaviour");
  assert.ok(qa.coverageRows.some(row => row.sourceStale));
  assert.ok(qa.gate.reasons.some(reason => /changed source criteria/.test(reason)));
});

test("requirement approvals use the owning lead, linked business intent and current criteria", t => {
  const { db, projectId, br, fr } = setup(t);
  assert.throws(() => approveRequirement(db, projectId, br.id, br.revision, "Business Owner"), /lead role/);
  approveRequirement(db, projectId, br.id, br.revision, "Business Lead");
  assert.throws(() => approveRequirement(db, projectId, fr.id, fr.revision, "FA Lead"), /acceptance criterion/);
  updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Price", given: "a selected product", when: "checkout opens", then: "the price is shown" }, "Functional Analyst");
  const current = getRequirementWorkbench(db, projectId).requirements.find(item => item.id === fr.id)!;
  approveRequirement(db, projectId, fr.id, current.revision, "FA Lead");
  assert.equal(getQaWorkbench(db, projectId).coverageRows[0].sourceApproved, true);
  updateRequirement(db, projectId, { ...br, title: "Make tax-inclusive prices clear", expectedRevision: br.revision }, "Business Owner");
  assert.equal(getRequirementWorkbench(db, projectId).requirements.find(item => item.id === fr.id)?.status, "draft");
});

test("document projection preserves unmanaged requirements and flags manual divergence", t => {
  const { db, projectId, fr } = setup(t);
  const document = getWorkbench(db, projectId).documents.find(item => item.type === "FRS")!;
  const section = document.sections.find(item => item.title === "Functional Requirements")!;
  patchSection(db, document.id, section.id, [...section.body, "FR-099: Preserve this unconverted legacy requirement."]);
  assert.ok(getRequirementWorkbench(db, projectId).warnings.some(warning => warning.startsWith("FR-001:")));
  updateRequirement(db, projectId, { ...fr, title: "Display the full price", expectedRevision: fr.revision }, "Functional Analyst");
  assert.ok(getSection(db, document.id, section.id).body.some(paragraph => paragraph.includes("FR-099")));
  assert.equal(getRequirementWorkbench(db, projectId).warnings.length, 0);
  assert.equal(getQaWorkbench(db, projectId).coverageRows.length, 2);
  assert.throws(() => updateRequirement(db, projectId, { kind: "functional", key: "FR-099", title: "Overwrite legacy text", parentId: fr.parentId }, "Functional Analyst"), /already exists in document text/);
  assert.deepEqual(getRequirementWorkbench(db, projectId).legacyKeys, ["FR-099"]);
});

test("manual acceptance text changes invalidate criterion-based QA and requirement approval", t => {
  const { db, projectId, fr } = setup(t);
  updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Price", given: "an offer", when: "checkout opens", then: "the total is shown" }, "Functional Analyst");
  generateQaFromRequirements(db, projectId);
  const document = getWorkbench(db, projectId).documents.find(item => item.type === "FRS")!;
  const section = document.sections.find(item => item.title === "Acceptance Criteria")!;
  patchSection(db, document.id, section.id, ["AC-001 (FR-001): A revised price outcome needs reconciliation."]);
  assert.ok(getRequirementWorkbench(db, projectId).warnings.some(warning => warning.startsWith("FR-001:")));
  assert.equal(getQaWorkbench(db, projectId).coverageRows[0].sourceStale, true);
  assert.ok(getTraceabilityMap(db, projectId).links.some(link => link.fromType === "Acceptance criterion" && link.status === "blocked"));
});

test("traceability derives stable navigable BR to FR to AC to test links and actionable gaps", t => {
  const { db, projectId, br, fr } = setup(t);
  let map = getTraceabilityMap(db, projectId);
  assert.ok(map.links.some(link => link.fromId === br.id && link.toId === fr.id && link.toTarget?.requirementId === fr.id));
  assert.ok(map.links.some(link => link.fromId === fr.id && link.toType === "Acceptance criterion" && link.status === "missing"));
  const criterion = updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Price", given: "an offer", when: "checkout opens", then: "the total is shown" }, "Functional Analyst").criteria[0];
  map = getTraceabilityMap(db, projectId);
  assert.ok(map.links.some(link => link.fromId === criterion.id && link.status === "missing" && link.toTarget?.qaTab === "Coverage"));
  const qa = generateQaFromRequirements(db, projectId);
  map = getTraceabilityMap(db, projectId);
  assert.ok(map.links.some(link => link.fromId === criterion.id && link.toId === qa.testCases[0].id && link.toTarget?.testCaseId === qa.testCases[0].id && link.status === "complete"));
  const other = String(createProject(db, "Other traceability").id);
  assert.equal(getTraceabilityMap(db, other).links.length, 0);
});

test("architecture states retain their source basis and block review on changed or unresolved links", t => {
  const { db, projectId, fr } = setup(t);
  saveArchitectureView(db, projectId, { view: "Application", state: "target", body: "The checkout service exposes the total price.", requirementIds: ["FR-001"], expectedRevision: 0 }, "Architect");
  assert.equal(listArchitectureViews(db, projectId)[0].sourceStale, false);
  updateRequirement(db, projectId, { ...fr, title: "Display the tax-inclusive total", expectedRevision: fr.revision }, "Functional Analyst");
  assert.equal(listArchitectureViews(db, projectId)[0].sourceStale, true);
  const hla = getWorkbench(db, projectId).documents.find(item => item.type === "HLA")!;
  const section = hla.sections.find(item => item.title === "Application and Integration Architecture")!;
  assert.ok(validateSectionGate(db, hla.id, section.id).reasons.some(reason => /Review changed requirements/.test(reason)));
  saveArchitectureView(db, projectId, { view: "Application", state: "target", body: "The checkout service exposes the tax-inclusive total price.", requirementIds: ["FR-001"], expectedRevision: 1 }, "Architect");
  assert.equal(listArchitectureViews(db, projectId)[0].sourceStale, false);
  saveArchitectureView(db, projectId, { view: "Application", state: "baseline", body: "The current service lacks currency normalization.", requirementIds: ["NFR-404"], expectedRevision: 0 }, "Architect");
  assert.ok(validateSectionGate(db, hla.id, section.id).reasons.some(reason => /NFR-404/.test(reason)));
});

test("saving unchanged records preserves review and section approval cannot bypass record review", t => {
  const { db, projectId, br, fr } = setup(t);
  approveRequirement(db, projectId, br.id, br.revision, "Business Lead");
  updateRequirement(db, projectId, { ...br, expectedRevision: br.revision }, "Business Owner");
  assert.equal(getRequirementWorkbench(db, projectId).requirements.find(item => item.id === br.id)?.status, "approved");
  const criterion = updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Price", given: "an offer", when: "checkout opens", then: "the total is shown" }, "Functional Analyst").criteria[0];
  const before = getRequirementWorkbench(db, projectId).requirements.find(item => item.id === fr.id)!;
  updateCriterion(db, projectId, { ...criterion, expectedRevision: criterion.revision }, "Functional Analyst");
  assert.equal(getRequirementWorkbench(db, projectId).requirements.find(item => item.id === fr.id)?.revision, before.revision);
  const document = getWorkbench(db, projectId).documents.find(item => item.type === "FRS")!;
  const section = document.sections.find(item => item.title === "Acceptance Criteria")!;
  assert.ok(validateSectionGate(db, document.id, section.id).reasons.some(reason => /Approve structured requirement FR-001/.test(reason)));
  approveRequirement(db, projectId, fr.id, before.revision, "FA Lead");
  assert.equal(validateSectionGate(db, document.id, section.id).pass, true);
});

test("stage readiness includes operational QA and cannot infer approval from document badges alone", t => {
  const { db, projectId } = setup(t);
  assert.equal(computeProjectReadiness(db, projectId).stages.quality.status, "not_started");
  const testCase = createQaTestCase(db, projectId, { title: "Price visibility", requirementId: "FR-001" });
  const started = computeProjectReadiness(db, projectId).stages.quality;
  assert.notEqual(started.status, "not_started");
  const document = getWorkbench(db, projectId).documents.find(item => item.type === "QA")!;
  for (const section of document.sections) {
    patchSection(db, document.id, section.id, [`Recorded ${section.title.toLowerCase()} evidence.`]);
    setSectionStatus(db, document.id, section.id, "Approved");
  }
  createQaTestRun(db, { projectId, testCaseId: testCase.id, status: "failed", environment: "test", actualResult: "The price is absent." });
  const readiness = computeProjectReadiness(db, projectId).stages.quality;
  assert.equal(readiness.status, "blocked");
  assert.ok(readiness.blockers.some(blocker => /Passing execution/.test(blocker.message)));
});

test("reassigning a QA case updates scenario ownership and unlinking a criterion exposes the coverage gap", t => {
  const { db, projectId, br, fr } = setup(t);
  const other = updateRequirement(db, projectId, { key: "FR-002", kind: "functional", parentId: br.id, title: "Show currency", owner: "FA", outcome: "Customers can identify the currency." }, "Functional Analyst").requirements.find(item => item.key === "FR-002")!;
  const first = updateCriterion(db, projectId, { key: "AC-001", requirementId: fr.id, title: "Price", given: "an offer", when: "checkout opens", then: "the total is shown" }, "Functional Analyst").criteria[0];
  const second = updateCriterion(db, projectId, { key: "AC-002", requirementId: other.id, title: "Currency", given: "a priced offer", when: "checkout opens", then: "the currency is shown" }, "Functional Analyst").criteria.find(item => item.key === "AC-002")!;
  const qa = generateQaFromRequirements(db, projectId);
  const initial = qa.testCases.find(item => item.acceptanceCriterionId === first.id)!;
  const moved = updateQaTestCase(db, initial.id, { requirementId: "FR-002", acceptanceCriterionId: second.id, expectedRevision: initial.revision });
  assert.equal(getQaWorkbench(db, projectId).scenarios.find(item => item.id === moved.scenarioId)?.requirementId, "FR-002");
  const unlinked = updateQaTestCase(db, moved.id, { acceptanceCriterionId: "", expectedRevision: moved.revision });
  assert.equal(unlinked.acceptanceCriterionId, undefined);
  assert.equal(getQaWorkbench(db, projectId).coverageRows.find(row => row.acceptanceCriterionId === first.id)?.coverageStatus, "missing");
});
