import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  closeDatabase, createDatabase, createProject, createQaDefect, createQaTestCase, createQaTestEvidence, createQaTestRun,
  generateQaFromRequirements, getQaWorkbench, getSection, getSectionSyncMetadata, getWorkbench, listApiContractStates,
  patchSection, recordQaSignOff, setSectionSyncMetadata, updateQaDefect, updateQaTestCase, validateQaGate, createSectionVisual, updateSectionVisual, deleteSectionVisual,
} from "../server/db.js";
import { attemptSectionApproval } from "../server/governance.js";
import { acceptContractRisk, attachContractRiskEvidence, contractFingerprint, recordContractRun, saveContractDraft, listContractRuns } from "../server/contract-lifecycle.js";
import { hasDocumentCapability } from "../shared/role-capabilities.js";
import { listArchitectureViews, saveArchitectureView } from "../server/architecture-views.js";
import { exportDocument } from "../server/document-export.js";

function fixture(t: TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kente-lifecycle-"));
  const db = createDatabase(`file:${path.join(dir, "test.sqlite")}`);
  t.after(() => { closeDatabase(db); rmSync(dir, { recursive: true, force: true }); });
  return db;
}

const contract = {
  id: "order-api", name: "Orders", method: "POST", path: "/orders",
  preprodBaseUrl: "https://test.example/api", prodBaseUrl: "https://prod.example/api",
  preprodOpenApi: JSON.stringify({ openapi: "3.0.3", paths: { "/orders": { post: { responses: { "201": { description: "Created" } } } } } }),
  prodOpenApi: JSON.stringify({ openapi: "3.0.3", paths: { "/orders": { post: { responses: { "200": { description: "OK" } } } } } }),
};

test("blank project contains structures, not demo content or fake requirements", (t) => {
  const db = fixture(t); const project = createProject(db, "Blank");
  const snapshot = getWorkbench(db, String(project.id));
  assert.ok(snapshot.documents.filter(d => d.stageKey !== "standards").every(d => d.sections.every(s => s.status === "Draft" && s.body.length === 0)));
  assert.equal(snapshot.qa.coverageRows.length, 0);
  assert.equal(generateQaFromRequirements(db, String(project.id)).testCases.length, 0);
});

test("QA generation is isolated and regeneration preserves edited test design", (t) => {
  const db = fixture(t); const a = String(createProject(db, "A", "demo").id); const b = String(createProject(db, "B", "demo").id);
  const first = generateQaFromRequirements(db, a);
  const edited = updateQaTestCase(db, first.testCases[0].id, { title: "Reviewed bespoke test" });
  const second = generateQaFromRequirements(db, b);
  assert.equal(second.testCases.length, 3);
  assert.equal(getQaWorkbench(db, a).testCases.find(c => c.id === edited.id)?.title, "Reviewed bespoke test");
  assert.ok(second.testCases.every(c => !first.testCases.some(previous => previous.id === c.id)));
  assert.equal(generateQaFromRequirements(db, a).testCases.find(c => c.id === edited.id)?.title, "Reviewed bespoke test");
});

test("contract records and results stay in their owning projects", (t) => {
  const db = fixture(t); const a = String(createProject(db, "A").id); const b = String(createProject(db, "B").id);
  saveContractDraft(db, a, contract); saveContractDraft(db, b, { ...contract, name: "B orders" });
  assert.equal(listApiContractStates(db, a)[0].name, "Orders");
  assert.equal(listApiContractStates(db, b)[0].name, "B orders");
  recordContractRun(db, a, contract.id, "preprod", "201", { pass: true, actualStatus: 201 });
  assert.equal(listContractRuns(db, a).length, 1); assert.equal(listContractRuns(db, b).length, 0);
});

test("an approved posted section reopens on edit and rejects stale saves", (t) => {
  const db = fixture(t);
  const approved = attemptSectionApproval(db, { documentId: "brs", sectionId: "exec-summary", actorRole: "Business Lead" });
  assert.equal(approved.validation.pass, true);
  setSectionSyncMetadata(db, "brs", "exec-summary", { syncStatus: "posted", lastPushedAt: new Date().toISOString() });
  const before = getSection(db, "brs", "exec-summary");
  const edited = patchSection(db, "brs", "exec-summary", ["The business improves digital bundle fulfilment."], "Business Owner", "edit", "Changed scope", before.revision);
  assert.equal(edited.status, "Draft"); assert.equal(edited.revision, before.revision + 1);
  const sync = getSectionSyncMetadata(db, "brs", "exec-summary");
  assert.equal(sync.syncStatus, "local changes"); assert.equal(sync.approvedRevision, undefined);
  assert.throws(() => patchSection(db, "brs", "exec-summary", ["Stale text"], "Business Owner", "edit", "Old", before.revision), /changed/);
});

test("uploading evidence does not accept risk; acceptance is authorized and revision-bound", (t) => {
  const db = fixture(t); const project = String(createProject(db, "Risk").id);
  saveContractDraft(db, project, contract);
  attachContractRiskEvidence(db, project, contract.id, { localPath: "/tmp/business-decision.pdf", fileName: "decision.pdf" });
  assert.equal(listApiContractStates(db, project)[0].riskAccepted, false);
  const approval = { actorRole: "Business Lead", approver: "Business Lead", rationale: "Accepted migration window", fingerprint: contractFingerprint(contract) };
  assert.throws(() => acceptContractRisk(db, project, contract.id, { ...approval, actorRole: "Functional Analyst" }), /Business Lead/);
  acceptContractRisk(db, project, contract.id, approval);
  assert.equal(listApiContractStates(db, project)[0].riskAccepted, true);
  saveContractDraft(db, project, { ...contract, path: "/orders/v2" });
  assert.equal(listApiContractStates(db, project)[0].riskAccepted, false);
});

test("QA sign-off cannot be replaced by a filename or a failed/outdated execution", (t) => {
  const db = fixture(t); const project = String(createProject(db, "Execution").id);
  patchSection(db, `${project}::frs`, "functional-reqs", ["FR-001: Retrieve the current balance."]);
  const qa = generateQaFromRequirements(db, project); const c = qa.testCases[0];
  createQaTestEvidence(db, { projectId: project, testCaseId: c.id, fileName: "uat-signoff.md", notes: "UAT sign-off", evidenceType: "note" });
  assert.equal(validateQaGate(db, project).pass, false);
  assert.equal(validateQaGate(db, project, undefined, undefined, undefined, { designOnly: true }).pass, true);
  const run = createQaTestRun(db, { projectId: project, testCaseId: c.id, status: "passed", environment: "preprod" });
  const evidence = createQaTestEvidence(db, { projectId: project, testCaseId: c.id, runId: run.id, fileName: "result.png", evidenceType: "image", localPath: "/tmp/result.png" });
  recordQaSignOff(db, project, { actorRole: "QA Lead", evidenceId: evidence.id, environment: "preprod", rationale: "UAT completed against the approved scope." });
  assert.equal(validateQaGate(db, project).pass, true);
  createQaTestRun(db, { projectId: project, testCaseId: c.id, status: "failed", environment: "preprod" });
  assert.equal(validateQaGate(db, project).pass, false);
  updateQaTestCase(db, c.id, { bddThen: "The updated balance is shown with its currency." });
  assert.equal(validateQaGate(db, project).pass, false);
});

test("a defect needs a passing current retest and resolution before closure", (t) => {
  const db = fixture(t); const project = String(createProject(db, "Defect").id);
  const c = createQaTestCase(db, project, { title: "Retrieve balance" });
  const defect = createQaDefect(db, { projectId: project, testCaseId: c.id, severity: "High", title: "Missing currency" });
  assert.throws(() => updateQaDefect(db, project, defect.id, { status: "closed", resolution: "Fixed" }, "Quality Engineer"), /retest/);
  const retest = createQaTestRun(db, { projectId: project, testCaseId: c.id, status: "passed" });
  const closed = updateQaDefect(db, project, defect.id, { status: "closed", resolution: "Currency rendered", retestRunId: retest.id }, "Quality Engineer");
  assert.equal(closed.status, "closed");
  const other = String(createProject(db, "Other").id);
  assert.throws(() => createQaTestRun(db, { projectId: other, testCaseId: c.id, status: "passed" }), /another project/);
});

test("business and functional approval authority is artifact-specific", () => {
  assert.equal(hasDocumentCapability("Business Owner", "business", "frs", "author"), false);
  assert.equal(hasDocumentCapability("Business Lead", "business", "brs", "approve"), true);
  assert.equal(hasDocumentCapability("Business Lead", "business", "frs", "approve"), false);
  assert.equal(hasDocumentCapability("FA Lead", "business", "brs", "approve"), false);
  assert.equal(hasDocumentCapability("FA Lead", "business", "frs", "approve"), true);
});

test("architecture states are project-specific, revisioned and projected into HLA", (t) => {
  const db = fixture(t); const a = String(createProject(db, "Architecture A").id), b = String(createProject(db, "Architecture B").id);
  saveArchitectureView(db, a, { view: "Technology", state: "target", body: "Azure containers run in two availability zones.", requirementIds: ["NFR-001"], expectedRevision: 0 }, "Architect");
  assert.equal(listArchitectureViews(db, a).length, 1); assert.equal(listArchitectureViews(db, b).length, 0);
  const hla = getWorkbench(db, a).documents.find(item => item.type === "HLA")!;
  assert.ok(hla.sections.some(section => section.body.join(" ").includes("Azure containers")));
  assert.throws(() => saveArchitectureView(db, a, { view: "Technology", state: "target", body: "Old edit", requirementIds: [], expectedRevision: 0 }, "Architect"), /changed/);
});

test("editing one architecture view preserves other views in the same HLA section", (t) => {
  const db = fixture(t); const id = String(createProject(db, "Architecture").id);
  saveArchitectureView(db, id, { view: "Application", state: "target", body: "The journey uses the order service.", requirementIds: ["FR-001"], expectedRevision: 0 }, "Architect");
  saveArchitectureView(db, id, { view: "Integration", state: "target", body: "The gateway publishes order events.", requirementIds: ["FR-001"], expectedRevision: 0 }, "Architect");
  const section = getWorkbench(db, id).documents.find(d => d.type === "HLA")!.sections.find(s => s.title === "Application and Integration Architecture")!;
  assert.equal(section.body.length, 2);
  assert.ok(section.body.some(p => p.includes("order service")));
  assert.ok(section.body.some(p => p.includes("order events")));
});

test("visual changes invalidate approval and old PlantUML renders", (t) => {
  const db = fixture(t);
  const visual = createSectionVisual(db, { documentId: "brs", sectionId: "exec-summary", kind: "plantuml", sourceText: "@startuml\nA -> B\n@enduml", title: "Flow" });
  updateSectionVisual(db, visual.id, { renderStatus: "rendered", localPath: "/private/tmp/previous.svg" });
  attemptSectionApproval(db, { documentId: "brs", sectionId: "exec-summary", actorRole: "Business Lead" });
  const before = getSection(db, "brs", "exec-summary");
  const changed = updateSectionVisual(db, visual.id, { sourceText: "@startuml\nB -> C\n@enduml" });
  assert.equal(changed.renderStatus, "render-required"); assert.equal(changed.localPath, undefined);
  assert.equal(getSection(db, "brs", "exec-summary").status, "Draft");
  assert.equal(getSection(db, "brs", "exec-summary").revision, before.revision + 1);
  deleteSectionVisual(db, visual.id);
  assert.equal(getSection(db, "brs", "exec-summary").visuals.length, 0);
});

test("document export includes saved revisions and escapes executable HTML", (t) => {
  const db = fixture(t);
  patchSection(db, "brs", "exec-summary", ["Customer outcomes <script>alert('unsafe')</script>"]);
  const markdown = exportDocument(db, "brs", "markdown")!;
  assert.ok(markdown.body.includes("Revision: 2")); assert.equal(markdown.filename, "brs.md");
  const word = exportDocument(db, "brs", "word")!;
  assert.ok(word.body.includes("&lt;script&gt;")); assert.ok(!word.body.includes("<script>"));
  assert.equal(word.filename, "brs.doc"); assert.equal(exportDocument(db, "brs", "invalid"), undefined);
});

test("QA preview derives supplied BDD behaviour instead of inventing bundle execution", (t) => {
  const db = fixture(t); const p = String(createProject(db, "Price").id);
  const doc = getWorkbench(db, p).documents.find(d => d.type === "FRS")!;
  patchSection(db, doc.id, doc.sections.find(s => s.title === "Functional Requirements")!.id, ["FR-001: Display bundle price."]);
  patchSection(db, doc.id, doc.sections.find(s => s.title === "Acceptance Criteria")!.id, ["Given a selected bundle, When pricing is requested, Then its total price is displayed."]);
  const qa = generateQaFromRequirements(db, p);
  assert.match(qa.testCases[0].bddThen, /total price/);
  assert.doesNotMatch(qa.testCases[0].bddWhen, /submits.*purchase/);
});
