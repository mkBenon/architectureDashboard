import { artifactChangeSetSchema, type ArtifactChangeSet, type HarnessRun, type ValidationReport } from "../../shared/harness.js";
import { getSection, getProposedAction, patchSection, createSectionVisualsFromDrafts, createQaTestCase, createAuditEvent, HttpError, type WorkbenchDb } from "../db.js";
import { listRequirementRecords, listCriterionRecords, saveRequirementRecord, saveCriterionRecord } from "../requirements-store.js";
import { getRequirementWorkbench, projectRequirementDocuments } from "../requirements-service.js";
import { architectureSectionMatches, listArchitectureViews, saveArchitectureView } from "../architecture-views.js";
import { validateDocumentReadyText } from "../document-readiness.js";
import { getRun, writeRun, now, digest, saveOperation, storedOperation } from "./store.js";
import { requireAuthor, staleEvidence, targetDocument, artifactHash } from "./evidence.js";

export function validateChangeSet(db: WorkbenchDb, run: HarnessRun, candidate: unknown): ValidationReport {
  const parsed = artifactChangeSetSchema.safeParse(candidate), errors: string[] = [], warnings: string[] = [];
  if (!parsed.success) return { pass: false, errors: parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`), warnings, evidenceIds: [], checkedAt: now() };
  const set = parsed.data, doc = targetDocument(db, run), manifest = run.manifest;
  if (!manifest || set.documentId !== doc.id) errors.push("Change set targets a different artifact or project.");
  errors.push(...staleEvidence(db, run, true).map(label => `Pinned input changed: ${label}`));
  const records = listRequirementRecords(db, run.projectId), criteria = listCriterionRecords(db, run.projectId), views = listArchitectureViews(db, run.projectId);
  const items = [...set.sections, ...set.requirements, ...set.criteria, ...set.architectureViews, ...set.visuals, ...set.qaDrafts];
  if (!items.length) errors.push("No artifact changes were proposed.");
  for (const item of items) {
    for (const id of item.evidenceIds) if (!manifest?.sources.some(s => s.id === id && s.consulted)) errors.push(`Evidence ${id} was not consulted within this run.`);
    if (item.classification !== "grounded") warnings.push(`Review an explicitly labelled ${item.classification}.`);
  }
  for (const section of [...set.sections, ...set.visuals]) {
    const target = doc.sections.find(s => s.id === section.sectionId);
    if (!target) errors.push(`Unknown section ${section.sectionId}.`);
    else if (target.status === "Approved") errors.push(`Reopen approved section ${target.title} before changing it.`);
    if (/approval|sign-off|closure/i.test(target?.title ?? "")) errors.push("Human decision sections must be authored by a person.");
    if ("body" in section) {
      errors.push(...validateDocumentReadyText(section.body, { documentId: doc.id, sectionId: section.sectionId, sectionTitle: target?.title }).documentReadyBlockers);
    }
  }
  const duplicates = (keys: string[], label: string) => { if (new Set(keys).size !== keys.length) errors.push(`Duplicate ${label} in change set.`); };
  duplicates(set.sections.map(s => s.sectionId), "sections"); duplicates(set.requirements.map(r => r.key), "requirements"); duplicates(set.criteria.map(c => c.key), "criteria"); duplicates(set.architectureViews.map(v => `${v.view}:${v.state}`), "architecture states");
  const legacy = getRequirementWorkbench(db, run.projectId).legacyKeys;
  if (legacy.length) warnings.push(`Legacy narrative is retained and requires explicit reconciliation: ${legacy.join(", ")}.`);
  if (run.stage === "brs" && !set.requirements.some(r => r.kind === "business") && !records.some(r => r.kind === "business")) errors.push("BRS preparation requires structured business requirements.");
  if (run.stage === "frs" && !set.requirements.some(r => r.kind === "functional") && !records.some(r => r.kind === "functional")) errors.push("FRS preparation requires structured functional requirements and criteria.");
  for (const r of set.requirements) {
    if ((run.stage === "brs" && r.kind !== "business") || (run.stage === "frs" && r.kind === "business") || !["brs", "frs"].includes(run.stage)) errors.push("Requirement kind is outside the stage's mutation scope.");
    const existing = records.find(item => item.id === r.id || item.key === r.key);
    if (r.id ? !existing || existing.id !== r.id || existing.key !== r.key || existing.revision !== r.expectedRevision : existing || r.expectedRevision !== 0) errors.push(`Revision or ID collision for ${r.key}.`);
    if (!r.id && legacy.includes(r.key)) errors.push(`${r.key} is reserved by legacy narrative; reconcile it explicitly.`);
    if (existing?.status === "approved") errors.push(`Approved requirement ${r.key} must be reopened before replacement.`);
    if (r.kind !== "business" && !records.some(p => p.key === r.parentKey && p.kind === "business" && p.status === "approved")) errors.push(`${r.key} requires an approved business parent.`);
    if (r.kind === "functional" && !set.criteria.some(c => c.requirementKey === r.key) && !criteria.some(c => c.requirementId === r.id)) errors.push(`${r.key} requires Given/When/Then acceptance criteria.`);
  }
  for (const c of set.criteria) {
    const existing = criteria.find(item => item.id === c.id || item.key === c.key);
    if (c.id ? !existing || existing.id !== c.id || existing.key !== c.key || existing.revision !== c.expectedRevision : existing || c.expectedRevision !== 0) errors.push(`Revision or ID collision for ${c.key}.`);
    if (records.some(r => r.key === c.requirementKey && r.status === "approved")) errors.push(`Reopen the approved parent requirement of ${c.key} before changing its criteria.`);
    if (run.stage !== "frs") errors.push("Criteria may only be changed by the FRS task.");
    if (!set.requirements.some(r => r.key === c.requirementKey && r.kind !== "business") && !records.some(r => r.key === c.requirementKey && r.kind !== "business")) errors.push(`${c.key} has an unknown functional parent.`);
  }
  for (const view of set.architectureViews) {
    if (run.stage !== "hla-pack") errors.push("Architecture changes are outside this stage.");
    const existing = views.find(v => v.view === view.view && v.state === view.state);
    if ((existing?.revision ?? 0) !== view.expectedRevision) errors.push(`Architecture revision changed for ${view.view}/${view.state}.`);
    if (view.requirementIds.some(key => !records.some(r => r.key === key && r.status === "approved"))) errors.push("Architecture links must reference approved requirements in this project.");
    const section = doc.sections.find(s => architectureSectionMatches(view.view, s.title));
    if (section?.status === "Approved") errors.push(`Reopen approved ${section.title} before changing architecture views.`);
    if (section && set.sections.some(s => s.sectionId === section.id)) errors.push("Architecture state projections cannot also be replaced as narrative in the same change set.");
  }
  if (run.stage === "hla-pack") {
    const policy = manifest?.sources.find(s => s.kind === "policy")?.content as { config?: { requiredArchitectureViews?: string[] } };
    for (const view of policy?.config?.requiredArchitectureViews ?? []) for (const state of ["baseline", "transition", "target"]) if (!set.architectureViews.some(v => v.view === view && v.state === state) && !views.some(v => v.view === view && v.state === state && !v.sourceStale)) errors.push(`Missing required architecture ${view}/${state}.`);
  }
  const projected = new Set(doc.sections.filter(s => run.stage === "brs" ? s.title === "Business Requirements" && set.requirements.length : run.stage === "frs" ? (/^(Functional Requirements|Non-Functional Requirement References)$/.test(s.title) && set.requirements.length) || (s.title === "Acceptance Criteria" && set.criteria.length) : false).map(s => s.id));
  for (const section of doc.sections.filter(s => projected.has(s.id) && s.status === "Approved")) errors.push(`Reopen approved ${section.title} before regenerating structured projections.`);
  if (set.sections.some(s => projected.has(s.sectionId))) errors.push("Typed requirement projections cannot also be overwritten as narrative.");
  for (const q of set.qaDrafts) {
    const parent = records.find(r => r.key === q.requirementKey && r.kind !== "business" && r.status === "approved");
    if (run.stage !== "qa-assurance" || !parent || !criteria.some(c => c.key === q.criterionKey && c.requirementId === parent.id)) errors.push("QA drafts must link an approved functional requirement and its actual criterion.");
  }
  if (run.stage === "qa-assurance") for (const criterion of criteria) {
    if (!set.qaDrafts.some(q => q.criterionKey === criterion.key)) errors.push(`Missing QA design coverage for ${criterion.key}.`);
  }
  return { pass: !errors.length, errors: [...new Set(errors)], warnings: [...new Set([...warnings, ...set.gaps])], checkedAt: now(), evidenceIds: [...new Set(items.flatMap(item => item.evidenceIds))] };
}

export function applyHarnessChangeSet(db: WorkbenchDb, actionId: string, actorRole: string) {
  const action = getProposedAction(db, actionId), source = action.payload.harnessSource;
  if (!source || !action.projectId) throw new HttpError(400, "Harness provenance is missing.");
  return db.transaction(() => {
    let run = getRun(db, action.projectId!, source.runId);
    requireAuthor(run, actorRole);
    const old = storedOperation<{ actionId: string }>(db, run.id, `applied:${actionId}`);
    if (old) return { action: { ...getProposedAction(db, actionId), appliedAt: getProposedAction(db, actionId).appliedAt! }, updatedSection: undefined, updatedQa: undefined, updatedVisuals: [] };
    if (getProposedAction(db, actionId).status !== "pending") throw new HttpError(409, "Only the current pending proposal can be applied; rejected proposals remain withdrawn.");
    if (run.status !== "waiting_review" || run.proposalId !== actionId || run.manifest?.hash !== source.manifestHash || run.outputHash !== source.outputHash) throw new HttpError(409, "This proposal is not the current reviewable run output.");
    const set = artifactChangeSetSchema.parse(action.payload.artifactChangeSet);
    const validation = validateChangeSet(db, run, set);
    if (!validation.pass) throw new HttpError(409, validation.errors.join(" "));
    for (const section of set.sections) patchSection(db, set.documentId, section.sectionId, section.body.map(p => section.classification === "grounded" ? p : `${section.classification}: ${p}`), actorRole, "ai_apply", "Applied harness change set", run.manifest!.targetRevisions[section.sectionId]);
    for (const r of set.requirements) {
      const parent = listRequirementRecords(db, run.projectId).find(p => p.key === r.parentKey);
      saveRequirementRecord(db, run.projectId, { ...r, mappingStatus: "suggested", parentId: parent?.id });
    }
    for (const c of set.criteria) {
      const parent = listRequirementRecords(db, run.projectId).find(r => r.key === c.requirementKey)!;
      saveCriterionRecord(db, run.projectId, { ...c, requirementId: parent.id });
    }
    if (set.requirements.length || set.criteria.length) projectRequirementDocuments(db, run.projectId, actorRole, run.stage === "brs" ? ["business"] : ["functional", "nonfunctional"]);
    for (const v of set.architectureViews) saveArchitectureView(db, run.projectId, v, actorRole);
    for (const visual of set.visuals) createSectionVisualsFromDrafts(db, set.documentId, visual.sectionId, [visual]);
    for (const q of set.qaDrafts) {
      const criterion = listCriterionRecords(db, run.projectId).find(c => c.key === q.criterionKey)!;
      createQaTestCase(db, run.projectId, { title: q.title, requirementId: q.requirementKey, acceptanceCriterionId: criterion.id, bddGiven: q.given, bddWhen: q.when, bddThen: q.then });
    }
    db.prepare("update proposed_actions set status='applied',applied_at=? where id=? and status='pending'").run(now(), actionId);
    saveOperation(db, run.id, `applied:${actionId}`, { actionId });
    run.appliedHash = artifactHash(db, run); run.status = "waiting_approval";
    run.reason = { code: "human_approval", message: run.stage === "qa-assurance" ? "QA Lead must accept this design; execution sign-off is separate." : "The current artifact and structured records need their existing lead approvals.", nextAction: "Review the artifact and record the required decision, then resume." };
    writeRun(db, run, { type: "changes.applied", data: { actionId, outputHash: run.appliedHash, actorRole } });
    createAuditEvent(db, { action: "harness.changes.applied", actorRole, projectId: run.projectId, targetType: "harness_run", targetId: run.id, details: { actionId, outputHash: digest(set) } });
    return { action: { ...getProposedAction(db, actionId), appliedAt: getProposedAction(db, actionId).appliedAt! }, updatedSection: undefined, updatedQa: undefined, updatedVisuals: [] };
  })();
}
