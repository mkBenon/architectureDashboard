import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import Fastify from "fastify";
import { createDatabase, closeDatabase, createProject, getSection, listDocuments, createChatSession, insertProposedAction, applyProposedAction, buildChatContext, patchSection, setSectionStatus, listAuditEvents, HttpError, GLOBAL_STANDARDS_SCOPE_ID, updateStandardsDocument, deleteStandardsDocument, getStandardsDocumentFile } from "../server/db.js";
import { decideTemplate, getTemplateContext, getTemplateFile, getTemplateSelection, importTemplatePack, isTemplateCompatible, listTemplates, previewTemplate, previewTemplateImport, readTemplatePack, selectTemplate } from "../server/template-library.js";
import { registerTemplateRoutes } from "../server/template-routes.js";
import { validateDocumentReadyText } from "../server/document-readiness.js";
import { buildDeterministicAssistantResult, buildSystemPrompt, streamAssistantResponse } from "../server/openai-service.js";
import { maybeAutoApplyAgentAction } from "../server/agent/autoapply.js";
import { attemptSectionApproval } from "../server/governance.js";

function setup() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "kente-templates-"));
  const db = createDatabase(`file:${folder}/db.sqlite`);
  const project = createProject(db, "Template test");
  return { db, project, cleanup: () => { closeDatabase(db); fs.rmSync(folder, { recursive: true, force: true }); } };
}
test("pack validates 20 definitions, snapshots assets and imports idempotently without external indexing", () => {
  const { db, cleanup } = setup();
  try {
    assert.equal(listTemplates(db).length, 0);
    assert.equal(previewTemplateImport(db).length, 20);
    assert.equal(listTemplates(db).length, 0);
    const uploadsBefore = db.prepare("select count(*) n from uploads").get();
    const templates = importTemplatePack(db);
    assert.equal(templates.length, 20);
    assert.ok(templates.every(item => item.status === "draft"));
    assert.ok(!templates.some(item => item.templateId.startsWith("KENTE-EX")));
    assert.equal(templates.filter(item => item.category === "patterns").length, 1);
    assert.equal(isTemplateCompatible(templates.find(item => item.templateId === "KENTE-TPL-02")!.definition, "standards", "standards-os", "patterns"), true);
    assert.equal(isTemplateCompatible(templates.find(item => item.templateId === "KENTE-TPL-08")!.definition, "hla", "hla-pack", "adrs"), true);
    assert.deepEqual(importTemplatePack(db).map(item => item.id), templates.map(item => item.id));
    assert.deepEqual(db.prepare("select count(*) n from uploads").get(), uploadsBefore);
    assert.equal(getTemplateFile(db, templates[0].id, "word").subarray(0, 2).toString(), "PK");
    assert.throws(() => updateStandardsDocument(db, templates[0].id, { title: "Replacement" }), /cannot be replaced/);
    assert.throws(() => deleteStandardsDocument(db, templates[0].id), /cannot be replaced/);
    assert.throws(() => getStandardsDocumentFile(db, templates[0].id), /cannot be replaced/);
    assert.throws(() => db.prepare("update template_versions set definition_json = '{}' where id = ?").run(templates[0].id), /immutable/);
    assert.match(getTemplateFile(db, templates[0].id, "markdown").toString(), /Authoring guide/);
  } finally { cleanup(); }
});
test("changed content at an existing version is rejected atomically; bumped versions are new drafts", () => {
  const { db, cleanup } = setup();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "kente-pack-"));
  try {
    const templates = importTemplatePack(db);
    decideTemplate(db, templates[0].id, "approved");
    fs.cpSync(path.resolve("templates/kente-sdlc/v1"), folder, { recursive: true });
    const file = path.join(folder, "definitions.json");
    const pack = JSON.parse(fs.readFileSync(file, "utf8"));
    pack.templates[0].purpose = "Changed definition";
    fs.writeFileSync(file, JSON.stringify(pack));
    assert.throws(() => importTemplatePack(db, folder), /different content/);
    assert.equal(listTemplates(db).length, 20);
    pack.templates[0].version = "1.1.0";
    fs.writeFileSync(file, JSON.stringify(pack));
    assert.equal(importTemplatePack(db, folder).length, 21);
    assert.equal(listTemplates(db).find(item => item.version === "1.1.0")!.status, "draft");
    const asset = path.join(folder, pack.templates[1].files.markdown);
    fs.appendFileSync(asset, "tampered");
    assert.throws(() => readTemplatePack(folder), /Checksum mismatch/);
  } finally { cleanup(); fs.rmSync(folder, { recursive: true, force: true }); }
});
test("compatibility, pins, retirement and selections are scoped to exact sections and projects", () => {
  const { db, project, cleanup } = setup();
  try {
    const template = importTemplatePack(db).find(item => item.templateId === "KENTE-TPL-03")!;
    const brs = listDocuments(db, project.id).find(item => item.type === "BRS")!;
    const section = brs.sections[0];
    assert.equal(isTemplateCompatible(template.definition, "business", brs.id, section.id), true);
    assert.equal(isTemplateCompatible(template.definition, "hla", brs.id, section.id), false);
    assert.throws(() => selectTemplate(db, brs.id, template.id, [section.id], {}, "Business Owner"), /Only approved/);
    decideTemplate(db, template.id, "approved");
    const before = getSection(db, brs.id, section.id);
    selectTemplate(db, brs.id, template.id, [section.id], { facts: "Verified project facts" }, "Business Owner");
    assert.deepEqual(getSection(db, brs.id, section.id), before);
    const other = createProject(db, "Other project");
    const otherBrs = listDocuments(db, other.id).find(item => item.type === "BRS")!;
    assert.equal(getTemplateSelection(db, otherBrs.id, section.id), undefined);
    assert.equal(getTemplateContext(db, brs.id, section.id)!.selection.version, "1.0.0");
    const reloaded = createDatabase(`file:${db.path}`);
    try { assert.equal(getTemplateSelection(reloaded, brs.id, section.id)!.templateVersionId, template.id); } finally { closeDatabase(reloaded); }
    assert.throws(() => previewTemplate(db, brs.id, template.id, "missing"), /compatible/);
    decideTemplate(db, template.id, "retired");
    assert.equal(getTemplateSelection(db, brs.id, section.id)!.templateVersionId, template.id);
    assert.throws(() => decideTemplate(db, template.id, "approved"), /Retired/);
    assert.throws(() => selectTemplate(db, otherBrs.id, template.id, [section.id], {}, "Business Owner"), /Only approved/);
  } finally { cleanup(); }
});
test("template drafting uses exact definition, requests missing facts and keeps guidance out of prose", async () => {
  const { db, project, cleanup } = setup();
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "";
  try {
    const template = importTemplatePack(db).find(item => item.templateId === "KENTE-TPL-03")!;
    decideTemplate(db, template.id, "approved");
    const brs = listDocuments(db, project.id).find(item => item.type === "BRS")!, section = brs.sections[0];
    selectTemplate(db, brs.id, template.id, [section.id], {}, "Business Owner");
    const context = buildChatContext(db, { projectId: project.id, activeStage: "business", currentDocumentId: brs.id, selectedSectionId: section.id, interviewMode: false, templateDraftRequested: true });
    assert.equal(buildDeterministicAssistantResult("Draft", context, db).action.type, "request_clarification");
    assert.match(buildSystemPrompt(context), /KENTE-TPL-03/);
    const facts = "Customers can buy a bundle with a displayed price and an explicit confirmation.";
    selectTemplate(db, brs.id, template.id, [section.id], { facts, sources: "Business owner discovery notes revision 2" }, "Business Owner");
    const session = createChatSession(db, { projectId: project.id, stageKey: "business", documentId: brs.id, sectionId: section.id });
    const actions: Array<Parameters<typeof maybeAutoApplyAgentAction>[1]> = [];
    await streamAssistantResponse(db, { sessionId: String(session.id), prompt: "Draft using the pinned template", context: { ...context, currentRole: "Business Owner" } }, { onAction: action => actions.push(action), onDelta: () => {}, onDone: () => {} , onStep: () => {} });
    assert.equal(actions.length, 1);
    assert.deepEqual(actions[0].payload.body, [facts]);
    assert.equal(actions[0].payload.templateSource!.templateId, "KENTE-TPL-03");
    assert.equal(actions[0].payload.expectedRevision, section.revision);
    assert.equal(maybeAutoApplyAgentAction(db, actions[0], "Business Owner"), undefined);
    assert.notDeepEqual(getSection(db, brs.id, section.id).body, [facts]);
    const applied = applyProposedAction(db, actions[0].id, "Business Owner");
    assert.deepEqual(applied.updatedSection!.body, [facts]);
    assert.ok(listAuditEvents(db, project.id).some(event => event.action === "template.draft.proposed"));
  } finally { if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key; cleanup(); }
});
test("template proposals cannot overwrite stale or approved revisions and reject placeholder leakage", () => {
  const { db, project, cleanup } = setup();
  try {
    const template = importTemplatePack(db).find(item => item.templateId === "KENTE-TPL-03")!;
    decideTemplate(db, template.id, "approved");
    const brs = listDocuments(db, project.id).find(item => item.type === "BRS")!, section = brs.sections[0];
    selectTemplate(db, brs.id, template.id, [section.id], {}, "Business Owner");
    const session = createChatSession(db, { projectId: project.id, stageKey: "business" });
    const draft = () => insertProposedAction(db, { projectId: project.id, sessionId: String(session.id), type: "replace_section_body", title: "Proposed section", rationale: "Review", payload: { documentId: brs.id, sectionId: section.id, body: ["Customers receive a purchase confirmation."] } });
    const stale = draft(); patchSection(db, brs.id, section.id, ["New user edit."]);
    assert.throws(() => applyProposedAction(db, stale.id), /changed after the proposal/);
    const approved = draft(); setSectionStatus(db, brs.id, section.id, "Approved", "Business Lead");
    assert.throws(() => applyProposedAction(db, approved.id), /Reopen this approved/);
    setSectionStatus(db, brs.id, section.id, "Draft");
    const blocked = insertProposedAction(db, { projectId: project.id, sessionId: String(session.id), type: "replace_section_body", title: "Blocked", rationale: "Review", payload: { documentId: brs.id, sectionId: section.id, body: ["Success is {{business_outcome}}."] } });
    assert.equal(blocked.payload.documentReady, false);
    assert.throws(() => applyProposedAction(db, blocked.id), /placeholders/);
    patchSection(db, brs.id, section.id, ["Success is {{business_outcome}}."]);
    const approval = attemptSectionApproval(db, { documentId: brs.id, sectionId: section.id, actorRole: "Business Lead" });
    assert.equal(approval.validation.pass, false);
    assert.ok(approval.validation.reasons.some(reason => /placeholders/.test(reason)));
    assert.equal(validateDocumentReadyText("Authoring guide\nFill in the placeholders.").documentReady, false);
    assert.equal(validateDocumentReadyText("The customer receives a confirmation and the order is recorded.").documentReady, true);
    assert.equal(validateDocumentReadyText('JSON: {"customer": {"id": "123"}}.').documentReady, true);
  } finally { cleanup(); }
});
test("template API enforces Admin transitions, previews without mutation, and restricts specialist selection", async () => {
  const { db, project, cleanup } = setup();
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => reply.code((error as { statusCode?: number }).statusCode ?? 400).send({ error: (error as Error).message }));
  registerTemplateRoutes(app, db, request => { if (request.headers["x-workbench-role"] !== "Admin") throw new HttpError(403, "Admin required"); });
  try {
    const post = (url: string, role = "Admin", payload: object = {}) => app.inject({ method: "POST", url, headers: { "x-workbench-role": role }, payload });
    assert.equal((await post("/api/template-packs/kente-v1/import", "Architect")).statusCode, 403);
    assert.equal((await post("/api/template-packs/kente-v1/import-preview")).json().templates.length, 20);
    assert.equal(listTemplates(db).length, 0);
    const templates = (await post("/api/template-packs/kente-v1/import")).json().templates;
    const template = templates.find((item: { templateId: string }) => item.templateId === "KENTE-TPL-03");
    assert.equal((await post(`/api/templates/${template.id}/approve`, "Functional Analyst")).statusCode, 403);
    assert.equal((await post(`/api/templates/${template.id}/approve`)).statusCode, 200);
    const brs = listDocuments(db, project.id).find(item => item.type === "BRS")!, section = brs.sections[0];
    const snapshot = getSection(db, brs.id, section.id);
    assert.equal((await post(`/api/documents/${brs.id}/template-preview`, "Business Owner", { templateVersionId: template.id, sectionId: section.id })).statusCode, 200);
    assert.deepEqual(getSection(db, brs.id, section.id), snapshot);
    assert.equal((await post(`/api/documents/${brs.id}/template-selection`, "Architect", { actorRole: "Architect", templateVersionId: template.id, sectionIds: [section.id] })).statusCode, 403);
    assert.equal((await post(`/api/documents/${brs.id}/template-selection`, "Business Owner", { actorRole: "Business Owner", templateVersionId: template.id, sectionIds: [section.id] })).statusCode, 200);
    assert.equal((await app.inject({ url: `/api/templates?documentId=${encodeURIComponent(brs.id)}&sectionId=${section.id}` })).json().selection.templateVersionId, template.id);
    assert.equal((await app.inject({ url: `/api/templates/${template.id}/files/word` })).headers["content-type"], "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    assert.equal((await post(`/api/documents/${brs.id}/template-selection`, "Admin", { templateVersionId: template.id, sectionIds: [] })).statusCode, 400);
    const future = templates.find((item: { templateId: string }) => item.templateId === "KENTE-TPL-09");
    await post(`/api/templates/${future.id}/approve`);
    assert.equal((await post(`/api/documents/${brs.id}/template-preview`, "Admin", { templateVersionId: future.id, sectionId: section.id })).statusCode, 409);
    assert.match((await app.inject({ url: "/api/template-packs/kente-v1/example" })).body, /fictional/i);
    assert.ok(listAuditEvents(db, GLOBAL_STANDARDS_SCOPE_ID).some(event => event.action === "template.approved"));
  } finally { await app.close(); cleanup(); }
});
