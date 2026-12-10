import { createAuditEvent, getProject, getSection, HttpError, listDocuments, logicalArtifactId, patchSection, type WorkbenchDb } from "./db.js";
import { listCriterionRecords, listRequirementRecords, saveCriterionRecord, saveRequirementRecord, type CriterionRecord, type RequirementRecord } from "./requirements-store.js";
import { hasDocumentCapability } from "../shared/role-capabilities.js";
import { z } from "zod";
import { getActiveStandardsPolicy } from "./standards-policies.js";

const requirementSchema = z.object({
  id: z.string().uuid().optional(), key: z.string().optional(), kind: z.enum(["business", "functional", "nonfunctional"]).optional(),
  title: z.string().optional(), outcome: z.string().optional(), owner: z.string().optional(), priority: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
  parentId: z.string().optional(), etom: z.string().optional(), sid: z.string().optional(), mappingStatus: z.enum(["suggested", "approved"]).optional(), expectedRevision: z.number().int().positive().optional(),
});
const criterionSchema = z.object({ id: z.string().uuid().optional(), key: z.string().optional(), requirementId: z.string().uuid().optional(), title: z.string().optional(), given: z.string().optional(), when: z.string().optional(), then: z.string().optional(), expectedRevision: z.number().int().positive().optional() });

export function getRequirementWorkbench(db: WorkbenchDb, projectId: string) {
  getProject(db, projectId);
  const requirements = listRequirementRecords(db, projectId);
  const criteria = listCriterionRecords(db, projectId);
  const legacyKeys = listDocuments(db, projectId).filter(document => ["brs", "frs"].includes(logicalArtifactId(document.id))).flatMap(document => document.sections.filter(section => /^(Business Requirements|Functional Requirements|Non-Functional Requirement References)$/i.test(section.title)).flatMap(section => section.body.flatMap(paragraph => [...paragraph.matchAll(/^\s*((?:BR|FR|NFR)-[A-Z0-9-]+)\b/gm)].map(match => match[1])))).filter(key => !requirements.some(requirement => requirement.key === key));
  return { requirements, criteria, legacyKeys: [...new Set(legacyKeys)], warnings: requirements.flatMap(requirement => {
    if (!requirement.sourceDocumentId || !requirement.sourceSectionId) return [];
    const criterionChanged = criteria.some(criterion => criterion.requirementId === requirement.id && criterion.sourceDocumentId && criterion.sourceSectionId && getSection(db, criterion.sourceDocumentId, criterion.sourceSectionId).revision !== criterion.sourceRevision);
    return criterionChanged || getSection(db, requirement.sourceDocumentId, requirement.sourceSectionId).revision !== requirement.sourceRevision
      ? [`${requirement.key}: the document changed after these records were projected. Reconcile the requirement before approval.`] : [];
  }) };
}

function requireAuthor(role: string, kind: RequirementRecord["kind"]) {
  if (!hasDocumentCapability(role, "business", kind === "business" ? "brs" : "frs", "author")) throw new HttpError(403, `${role} cannot author this requirement.`);
}

export function updateRequirement(db: WorkbenchDb, projectId: string, input: Partial<RequirementRecord> & { expectedRevision?: number }, actorRole: string) {
  const parsed = requirementSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "Requirement fields have invalid types or values.");
  input = parsed.data;
  getProject(db, projectId);
  requireAuthor(actorRole, input.kind ?? listRequirementRecords(db, projectId).find(item => item.id === input.id)?.kind ?? "functional");
  if (!input.id && input.key && getRequirementWorkbench(db, projectId).legacyKeys.includes(input.key)) throw new HttpError(409, `${input.key} already exists in document text. Choose an unused ID; existing narrative is retained until a reviewed import is available.`);
  return db.transaction(() => {
    const previous = input.id ? listRequirementRecords(db, projectId).find(item => item.id === input.id) : undefined;
    const requirement = saveRequirementRecord(db, projectId, input);
    if (requirement.kind === "business" && requirement.revision !== previous?.revision) db.prepare("update requirement_records set status = 'draft', revision = revision + 1 where parent_id = ?").run(requirement.id);
    projectRequirementDocuments(db, projectId, actorRole);
    createAuditEvent(db, { actorRole, projectId, action: "requirement.updated", targetType: "requirement", targetId: requirement.id, details: { key: requirement.key, revision: requirement.revision } });
    return getRequirementWorkbench(db, projectId);
  })();
}

export function updateCriterion(db: WorkbenchDb, projectId: string, input: Partial<CriterionRecord> & { expectedRevision?: number }, actorRole: string) {
  const parsed = criterionSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "Acceptance criterion fields have invalid types or values.");
  input = parsed.data;
  getProject(db, projectId);
  requireAuthor(actorRole, "functional");
  return db.transaction(() => {
    const criterion = saveCriterionRecord(db, projectId, input);
    projectRequirementDocuments(db, projectId, actorRole);
    createAuditEvent(db, { actorRole, projectId, action: "acceptance_criterion.updated", targetType: "acceptance_criterion", targetId: criterion.id, details: { key: criterion.key, revision: criterion.revision } });
    return getRequirementWorkbench(db, projectId);
  })();
}

export function approveRequirement(db: WorkbenchDb, projectId: string, id: string, revision: number, actorRole: string) {
  const requirement = listRequirementRecords(db, projectId).find(item => item.id === id);
  if (!requirement) throw new HttpError(404, "Requirement not found in this project.");
  if (!hasDocumentCapability(actorRole, "business", requirement.kind === "business" ? "brs" : "frs", "approve")) throw new HttpError(403, "Use the lead role responsible for this requirement.");
  const reasons: string[] = [];
  if (revision !== requirement.revision) reasons.push("Review the current requirement revision.");
  if (!requirement.owner.trim() || !requirement.outcome.trim()) reasons.push("Add an accountable owner and measurable outcome.");
  const criteria = listCriterionRecords(db, projectId).filter(item => item.requirementId === id);
  if (requirement.kind === "functional" && (!requirement.parentId || !criteria.length)) reasons.push("Link the business requirement and at least one Given / When / Then acceptance criterion.");
  if (getActiveStandardsPolicy(db)?.config.requireApprovedMappings && requirement.kind !== "nonfunctional" && (!requirement.etom.trim() || requirement.mappingStatus !== "approved")) reasons.push("Global standards require a human-reviewed eTOM mapping.");
  if (requirement.parentId && listRequirementRecords(db, projectId).find(item => item.id === requirement.parentId)?.status !== "approved") reasons.push("Approve the source business requirement first.");
  if (getRequirementWorkbench(db, projectId).warnings.some(message => message.startsWith(`${requirement.key}:`))) reasons.push("Reconcile the changed document projection before approval.");
  if (reasons.length) {
    createAuditEvent(db, { actorRole, projectId, action: "requirement.approval.blocked", targetType: "requirement", targetId: id, details: { revision, reasons } });
    throw new HttpError(409, reasons.join(" "));
  }
  return db.transaction(() => {
    db.prepare("update requirement_records set status = 'approved', updated_at = ? where id = ?").run(new Date().toISOString(), id);
    createAuditEvent(db, { actorRole, projectId, action: "requirement.approved", targetType: "requirement", targetId: id, details: { revision, reasons } });
    return getRequirementWorkbench(db, projectId);
  })();
}

export function projectRequirementDocuments(db: WorkbenchDb, projectId: string, actorRole: string, onlyKinds?: Array<RequirementRecord["kind"]>) {
  const requirements = listRequirementRecords(db, projectId), criteria = listCriterionRecords(db, projectId);
  const documents = listDocuments(db, projectId);
  for (const kind of ["business", "functional", "nonfunctional"] as const) {
    if (onlyKinds && !onlyKinds.includes(kind)) continue;
    const records = requirements.filter(item => item.kind === kind);
    if (!records.length) continue;
    const document = documents.find(item => logicalArtifactId(item.id) === (kind === "business" ? "brs" : "frs"))!;
    const section = document.sections.find(item => kind === "business" ? item.title === "Business Requirements" : kind === "functional" ? item.title === "Functional Requirements" : /non-functional/i.test(item.title));
    if (!section) continue;
    const keys = new Set(records.map(item => item.key));
    const retained = section.body.flatMap(paragraph => {
      if (paragraph.includes("\nOutcome:") && keys.has(paragraph.match(/^\s*((?:BR|FR|NFR)-[A-Z0-9-]+)\b/)?.[1] ?? "")) return [];
      return paragraph.split(/\r?\n/).filter(line => !keys.has(line.match(/^\s*((?:BR|FR|NFR)-[A-Z0-9-]+)\b/)?.[1] ?? ""));
    });
    const projected = records.map(item => `${item.key}${item.parentId ? ` (${requirements.find(parent => parent.id === item.parentId)?.key})` : ""}: ${item.title}\nOutcome: ${item.outcome}\nOwner: ${item.owner}\nPriority: ${item.priority}${item.etom ? `\neTOM (${item.mappingStatus}): ${item.etom}` : ""}${item.sid ? `\nSID (${item.mappingStatus}): ${item.sid}` : ""}`);
    const body = [...retained.filter(Boolean), ...projected];
    const updated = JSON.stringify(body) === JSON.stringify(section.body) ? getSection(db, document.id, section.id) : patchSection(db, document.id, section.id, body, actorRole);
    for (const record of records) db.prepare("update requirement_records set source_document_id = ?, source_section_id = ?, source_revision = ? where id = ?").run(document.id, section.id, updated.revision, record.id);
  }
  const frs = documents.find(item => logicalArtifactId(item.id) === "frs"), acSection = frs?.sections.find(item => item.title === "Acceptance Criteria");
  if (frs && acSection && criteria.length && (!onlyKinds || onlyKinds.some(kind => kind !== "business"))) {
    const keys = new Set(criteria.map(item => item.key));
    const retained = acSection.body.filter(paragraph => !keys.has(paragraph.match(/^\s*(AC-[A-Z0-9-]+)\b/)?.[1] ?? ""));
    const body = [...retained, ...criteria.map(item => `${item.key} (${requirements.find(requirement => requirement.id === item.requirementId)?.key}): ${item.title}\nGiven ${item.given}\nWhen ${item.when}\nThen ${item.then}`)];
    const updated = JSON.stringify(body) === JSON.stringify(acSection.body) ? getSection(db, frs.id, acSection.id) : patchSection(db, frs.id, acSection.id, body, actorRole);
    for (const criterion of criteria) db.prepare("update acceptance_criterion_records set source_document_id = ?, source_section_id = ?, source_revision = ? where id = ?").run(frs.id, acSection.id, updated.revision, criterion.id);
  }
}
