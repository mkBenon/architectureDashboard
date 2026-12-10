import fs from "node:fs";
import path from "node:path";
import { getDocument, getSection, getUpload, listDocuments, listUploads, GLOBAL_STANDARDS_SCOPE_ID, type WorkbenchDb, HttpError } from "../db.js";
import { listRequirementRecords, listCriterionRecords } from "../requirements-store.js";
import { listArchitectureViews } from "../architecture-views.js";
import { getActiveStandardsPolicy } from "../standards-policies.js";
import { getTemplate, getTemplateSelection, isTemplateCompatible, listTemplates } from "../template-library.js";
import { getStageAgentSkill } from "../agent/stage-skills.js";
import { buildOkfSkillContext } from "../okf-skills.js";
import { runImageAttachments } from "./images.js";
import { validateDocumentGate } from "../governance.js";
import { hasDocumentCapability } from "../../shared/role-capabilities.js";
import type { EvidenceManifest, EvidenceRef, HarnessRun, HarnessStage } from "../../shared/harness.js";
import { digest, now } from "./store.js";

export const stageKey = (stage: HarnessStage) => stage === "hla-pack" ? "hla" as const : stage === "qa-assurance" ? "quality" as const : "business" as const;
export function targetDocument(db: WorkbenchDb, run: Pick<HarnessRun, "projectId" | "stage">) {
  const document = listDocuments(db, run.projectId).find(doc => doc.id.split("::").pop() === run.stage);
  if (!document) throw new HttpError(404, "Target artifact does not exist in this project.");
  return document;
}
export function requireAuthor(run: Pick<HarnessRun, "stage">, role: string) {
  if (!hasDocumentCapability(role, stageKey(run.stage), run.stage, "author")) throw new HttpError(403, `${role} cannot author ${run.stage}. An authorized specialist must continue this stage.`);
}
export function documentApproved(db: WorkbenchDb, projectId: string, logicalId: string) {
  const doc = listDocuments(db, projectId).find(item => item.id.split("::").pop() === logicalId);
  if (!doc) return false;
  const approvals = db.prepare("select role,decision,blocked,created_at from approvals where document_id=? order by created_at desc").all(doc.id) as Array<{ role: string; decision: string; blocked: number; created_at: string }>;
  const latest = approvals[0];
  const edited = db.prepare("select max(updated_at) as at from document_sections where document_id=?").get(doc.id) as { at?: string };
  return Boolean(latest && latest.decision === "approved" && !latest.blocked && hasDocumentCapability(latest.role, stageKey(logicalId as HarnessStage), logicalId, "approve") && latest.created_at >= (edited.at ?? "") && validateDocumentGate(db, doc.id).pass);
}
function approvalEvidence(db:WorkbenchDb,projectId:string,documentId:string) {
  return { approved:documentApproved(db,projectId,documentId.split("::").pop()!), decision:db.prepare("select id,role,decision,blocked from approvals where document_id=? order by created_at desc limit 1").get(documentId) ?? null };
}
export function prerequisiteBlockers(db: WorkbenchDb, run: Pick<HarnessRun, "projectId" | "stage" | "workflowId">): string[] {
  const document = targetDocument(db, run), reasons: string[] = [];
  if (!getActiveStandardsPolicy(db)) reasons.push("An Admin must approve a global standards policy.");
  if (!listTemplates(db).some(item => item.status === "approved" && isTemplateCompatible(item.definition, stageKey(run.stage), document.id))) reasons.push(`An Admin must import and approve a compatible ${run.stage} template.`);
  for(const section of document.sections){const selection=getTemplateSelection(db,document.id,section.id);if(selection&&getTemplate(db,selection.templateVersionId).status!=="approved")reasons.push(`Select an approved template for ${section.title}; its pinned version was retired.`);}
  const required = run.stage === "brs" ? [] : run.stage === "frs" ? ["brs"] : ["brs", "frs"];
  if (run.stage === "qa-assurance" && run.workflowId === "guided_sdlc") required.push("hla-pack");
  for (const id of required) if (!documentApproved(db, run.projectId, id)) reasons.push(`The current ${id} artifact must pass its existing gate and be approved by its lead.`);
  if (run.stage !== "brs") {
    const requirements = listRequirementRecords(db, run.projectId);
    if (!requirements.some(r => r.kind === "business" && r.status === "approved")) reasons.push("Approved structured business requirements are required; reconcile legacy narrative explicitly.");
    if (run.stage === "qa-assurance" && (!listCriterionRecords(db,run.projectId).length || requirements.some(r => r.kind === "functional" && r.status === "approved" && !listCriterionRecords(db,run.projectId).some(c => c.requirementId === r.id)))) reasons.push("QA design requires actual acceptance criteria for every approved functional requirement.");
    if (["hla-pack", "qa-assurance"].includes(run.stage) && !requirements.some(r => r.kind === "functional" && r.status === "approved")) reasons.push("Approved structured functional requirements are required.");
  }
  return reasons;
}
const ref = (kind: string, key: string, label: string, content: unknown, consulted = false): EvidenceRef => ({ id: `${kind}:${digest(key).slice(0,16)}`, kind, key, label, hash: digest(content), content, consulted });
function fileContent(upload: Record<string, unknown>) {
  const file = String(upload.local_path ?? "");
  return { id: upload.id, name: upload.original_name, text: upload.extracted_text ?? "", fileHash: file && fs.existsSync(file) ? digest(fs.readFileSync(file).toString("base64")) : "missing" };
}
export async function captureManifest(db: WorkbenchDb, run: HarnessRun): Promise<EvidenceManifest> {
  const document = targetDocument(db, run), stage = stageKey(run.stage), skill = getStageAgentSkill(stage);
  const selected = await buildOkfSkillContext({ stage, currentDocumentId: document.id, prompt: run.objective, stageSkillId: skill.skillId });
  const sources: EvidenceRef[] = [], allowedDocuments = new Set<string>();
  for (const doc of listDocuments(db, run.projectId)) {
    const target = doc.id === document.id;
    if (!target && !(run.stage !== "brs" && ["brs", "frs", ...(run.stage==="qa-assurance"&&run.workflowId==="guided_sdlc"?["hla-pack"]:[])].includes(doc.id.split("::").pop()!))) continue;
    allowedDocuments.add(doc.id);
    if(!target)sources.push(ref("approval",doc.id,`${doc.type} source approval`,approvalEvidence(db,run.projectId,doc.id)));
    for (const section of doc.sections) {
      if (!target && section.status !== "Approved" && !documentApproved(db, run.projectId, doc.id.split("::").pop()!)) continue;
      sources.push(ref(target ? "target_section" : "section", JSON.stringify([doc.id, section.id]), `${doc.type}: ${section.title}`, { revision: section.revision, body: section.body, status: section.status }));
    }
  }
  const records = listRequirementRecords(db, run.projectId);
  for(const record of records.filter(r=>run.stage==="brs"?r.kind==="business":run.stage==="frs"?r.kind!=="business":false))sources.push(ref("target_requirement",record.id,record.key,record));
  if(run.stage==="frs")for(const criterion of listCriterionRecords(db,run.projectId))sources.push(ref("target_criterion",criterion.id,criterion.key,criterion));
  if(run.stage==="hla-pack")for(const view of listArchitectureViews(db,run.projectId))sources.push(ref("target_view",`${view.view}:${view.state}`,`${view.view}/${view.state}`,view));
  for (const record of records.filter(item => run.stage === "brs" ? false : run.stage === "frs" ? item.kind === "business" : true)) sources.push(ref("requirement", record.id, record.key, record));
  if (["hla-pack", "qa-assurance"].includes(run.stage)) for (const criterion of listCriterionRecords(db, run.projectId)) sources.push(ref("criterion", criterion.id, criterion.key, criterion));
  sources.push(ref("policy", "active", "Approved global standards", getActiveStandardsPolicy(db)));
  const templates=listTemplates(db);
  sources.push(ref("template_selection", document.id, "Pinned section template selections", document.sections.map(s => [s.id, getTemplateSelection(db, document.id, s.id)])));
  const selections=document.sections.map(s=>getTemplateSelection(db,document.id,s.id)).filter(Boolean);
  const chosen = selections.length ? templates.filter(t=>selections.some(s=>s!.templateVersionId===t.id)) : [templates.find(item => item.status === "approved" && isTemplateCompatible(item.definition, stage, document.id))!];
  for(const template of chosen)sources.push(ref("template", template.id, `${template.templateId}@${template.version}`, { checksum: template.checksum, status: template.status, definition: template.definition }));
  const interviewAnswers = db.prepare("select id,field_id,answer_text,document_id,section_id,actor_role,updated_at from stage_interview_answers where project_id=? order by updated_at,id").all(run.projectId) as Array<{id:string;field_id:string;document_id:string}>;
  for (const answer of interviewAnswers.filter(row => allowedDocuments.has(row.document_id))) sources.push(ref("interview", answer.id, `Captured chat fact: ${answer.field_id}`, answer));
  const attachedImages=new Set(runImageAttachments(run).map(image=>image.uploadId));
  for (const upload of listUploads(db, run.projectId)) {
    // Images pasted in discussion or removed from a draft are not task evidence.
    if(db.prepare("select upload_id from harness_chat_images where upload_id=?").get(upload.id)&&!attachedImages.has(String(upload.id)))continue;
    sources.push(ref("upload", String(upload.id), String(upload.original_name), fileContent(upload)));
  }
  // Global uploaded references are evidence, never executable instructions.
  for (const upload of listUploads(db, GLOBAL_STANDARDS_SCOPE_ID)) sources.push(ref("upload", String(upload.id), String(upload.original_name), fileContent(upload)));
  for (const [key, value] of Object.entries(run.inputs).sort()) sources.push(ref("input", key, key, value));
  for (const skill of selected.skills) { const file = path.resolve(process.env.OKF_SKILLS_ROOT ?? "agent-knowledge", skill.path); sources.push(ref("skill", file, skill.id, fs.readFileSync(file, "utf8"))); }
  sources.push(ref("target_artifact", document.id, "Target artifact revisions", artifactHash(db, run)));
  return { stage: run.stage, documentId: document.id, capturedAt: now(), sources, hash: digest(sources.map(({ id, hash }) => ({ id, hash }))),
    skillId: skill.skillId, skillDigest: digest(skill), skills: selected.skills.map(s => ({ id: s.id, digest: s.contentDigest })), targetRevisions: Object.fromEntries(document.sections.map(s => [s.id, s.revision])) };
}
export function staleEvidence(db: WorkbenchDb, run: HarnessRun, includeTargets = false, ignoreRunInputs = run.refreshEvidence ?? false): string[] {
  if (!run.manifest) return [];
  const changed: string[] = [];
  for (const source of run.manifest.sources) {
    if (ignoreRunInputs && source.kind === "input") continue;
    if (source.kind.startsWith("target_") && !includeTargets) continue;
    let current: unknown;
    try {
      if (source.kind === "section" || source.kind === "target_section") { const [docId, id] = JSON.parse(source.key); const doc = getDocument(db, docId); if (![run.projectId, GLOBAL_STANDARDS_SCOPE_ID].includes(String(doc.project_id))) throw new Error("Scope changed"); const s = getSection(db, docId, id); current = { revision: s.revision, body: s.body, status: s.status }; }
      else if (source.kind === "requirement") current = listRequirementRecords(db, run.projectId).find(r => r.id === source.key);
      else if (source.kind === "criterion") current = listCriterionRecords(db, run.projectId).find(r => r.id === source.key);
      else if (source.kind === "policy") current = getActiveStandardsPolicy(db);
      else if (source.kind === "template") { const t = getTemplate(db, source.key); current = { checksum: t.checksum, status: t.status, definition: t.definition }; }
      else if (source.kind === "template_selection") { const doc = targetDocument(db, run); current = doc.sections.map(s => [s.id, getTemplateSelection(db, doc.id, s.id)]); }
      else if (source.kind === "interview") current = db.prepare("select id,field_id,answer_text,document_id,section_id,actor_role,updated_at from stage_interview_answers where project_id=? and id=?").get(run.projectId,source.key);
      else if (source.kind === "input") current = run.inputs[source.key];
      else if (source.kind === "upload") current = fileContent(getUpload(db, source.key));
      else if (source.kind === "skill") current = fs.readFileSync(source.key, "utf8");
      else if (source.kind === "target_artifact") current = artifactHash(db, run);
      else if (source.kind === "approval") current = approvalEvidence(db,run.projectId,source.key);
      else if (source.kind === "target_requirement") current=listRequirementRecords(db,run.projectId).find(r=>r.id===source.key);
      else if (source.kind === "target_criterion") current=listCriterionRecords(db,run.projectId).find(c=>c.id===source.key);
      else if (source.kind === "target_view") current=listArchitectureViews(db,run.projectId).find(v=>`${v.view}:${v.state}`===source.key);
      else continue;
      if (digest(current) !== source.hash) changed.push(source.label);
    } catch { changed.push(source.label); }
  }
  if (digest(getStageAgentSkill(stageKey(run.stage))) !== run.manifest.skillDigest) changed.push("Stage skill changed");
  return changed;
}
export function artifactHash(db: WorkbenchDb, run: HarnessRun) {
  const document = targetDocument(db, run);
  return digest({ document: document.sections.filter(s => !/approval|sign-off|closure/i.test(s.title)).map(({ id, body, revision, visuals }) => ({ id, body, revision, visuals })),
    requirements: listRequirementRecords(db, run.projectId).filter(r => run.stage === "brs" ? r.kind === "business" : run.stage === "frs" ? r.kind !== "business" : false).map(({ status, updatedAt, mappingStatus, ...r }) => r),
    criteria: run.stage === "frs" ? listCriterionRecords(db, run.projectId) : [],
    views: run.stage === "hla-pack" ? listArchitectureViews(db, run.projectId) : [],
    qa: run.stage === "qa-assurance" ? db.prepare("select id,title,revision,bdd_given,bdd_when,bdd_then,acceptance_criterion_id from test_cases where project_id=? order by id").all(run.projectId) : [],
  });
}
