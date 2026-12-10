import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { createAuditEvent, getDocument, getSection, GLOBAL_STANDARDS_SCOPE_ID, HttpError, listDocuments, listUploads, logicalArtifactId, type WorkbenchDb } from "./db.js";
import type { ManagedTemplate, TemplateDefinition, TemplatePreview, TemplateSelection } from "../shared/templates.js";
import { listCriterionRecords, listRequirementRecords } from "./requirements-store.js";

const packRoot = path.resolve("templates/kente-sdlc/v1");
const definitionSchema = z.object({
  id: z.string().regex(/^KENTE-TPL-\d{2}$/), version: z.string().regex(/^\d+\.\d+\.\d+$/), title: z.string().min(1),
  stage: z.string(), category: z.enum(["templates", "patterns"]), purpose: z.string(), owner: z.string(), workspaceAvailability: z.string(),
  relatedWorkbenchDocumentIds: z.array(z.string()), requiredInputs: z.array(z.string()), authoringGuidance: z.array(z.string()), completionChecks: z.array(z.string()),
  sectionMappings: z.array(z.object({ documentId: z.string(), sectionId: z.string(), title: z.string() })),
  contentSections: z.array(z.object({ title: z.string(), sectionId: z.string().nullable(), fields: z.array(z.object({ label: z.string(), value: z.string() })), paragraphs: z.array(z.string()), tables: z.array(z.unknown()), code: z.unknown(), recommended: z.boolean() })),
  files: z.object({ word: z.string(), markdown: z.string() }), sha256: z.object({ word: z.string(), markdown: z.string() }),
}).passthrough();
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

export function ensureTemplateStorage(db: WorkbenchDb) {
  db.exec(`create table if not exists template_versions (
    id text primary key, template_id text not null, version text not null, checksum text not null,
    definition_json text not null, word_file blob not null, markdown_file blob not null,
    status text not null default 'draft', imported_at text not null, approved_at text,
    unique(template_id, version)
  );
  create table if not exists template_decisions (
    id text primary key, template_version_id text not null references template_versions(id), decision text not null, actor_role text not null, created_at text not null
  );
  create table if not exists template_selections (
    document_id text not null references documents(id) on delete cascade, section_id text not null,
    template_version_id text not null references template_versions(id), inputs_json text not null, selected_at text not null,
    primary key(document_id, section_id)
  );
  create trigger if not exists template_version_content_immutable before update of template_id, version, checksum, definition_json, word_file, markdown_file on template_versions
  begin select raise(abort, 'Template version content is immutable. Import a new version.'); end;`);
}

export function readTemplatePack(root = packRoot) {
  const parsed = z.object({ schemaVersion: z.literal(1), packId: z.literal("kente-v1"), templates: z.array(definitionSchema).length(20) }).parse(JSON.parse(fs.readFileSync(path.join(root, "definitions.json"), "utf8")));
  const ids = new Set<string>();
  return parsed.templates.map(raw => {
    const definition = raw as TemplateDefinition;
    if (ids.has(definition.id)) throw new HttpError(409, "Duplicate template ID in pack.");
    ids.add(definition.id);
    const files = {} as Record<"word" | "markdown", Buffer>;
    for (const format of ["word", "markdown"] as const) {
      const file = path.resolve(root, definition.files[format]);
      if (!file.startsWith(path.resolve(root) + path.sep) || !fs.realpathSync(file).startsWith(fs.realpathSync(root) + path.sep)) throw new HttpError(400, "Invalid template asset path.");
      files[format] = fs.readFileSync(file);
      if (hash(files[format]) !== definition.sha256[format]) throw new HttpError(409, `Checksum mismatch for ${definition.id} ${format}.`);
    }
    return { definition, checksum: hash(canonical(definition)), files };
  });
}

function mapTemplate(row: Record<string, unknown>): ManagedTemplate {
  const definition = JSON.parse(String(row.definition_json)) as TemplateDefinition;
  return { id: String(row.id), templateId: definition.id, version: definition.version, title: definition.title, stage: definition.stage, category: definition.category,
    status: row.status as ManagedTemplate["status"], checksum: String(row.checksum), importedAt: String(row.imported_at), approvedAt: row.approved_at ? String(row.approved_at) : undefined, definition };
}
export function listTemplates(db: WorkbenchDb) {
  ensureTemplateStorage(db);
  return (db.prepare("select id, template_id, version, checksum, definition_json, status, imported_at, approved_at from template_versions order by template_id, imported_at desc").all() as Record<string, unknown>[]).map(mapTemplate);
}
export function getTemplate(db: WorkbenchDb, id: string) {
  const item = listTemplates(db).find(template => template.id === id);
  if (!item) throw new HttpError(404, "Managed template not found.");
  return item;
}
export function previewTemplateImport(db: WorkbenchDb, root = packRoot) {
  const current = listTemplates(db);
  return readTemplatePack(root).map(item => {
    const existing = current.find(template => template.templateId === item.definition.id && template.version === item.definition.version);
    return { ...item.definition, checksum: item.checksum, disposition: !existing ? "new draft" : existing.checksum === item.checksum ? "already imported" : "version collision" };
  });
}
export function importTemplatePack(db: WorkbenchDb, root = packRoot) {
  const pack = readTemplatePack(root);
  return db.transaction(() => {
    for (const item of pack) {
      const existing = listTemplates(db).find(template => template.templateId === item.definition.id && template.version === item.definition.version);
      if (existing && existing.checksum !== item.checksum) throw new HttpError(409, `${item.definition.id} ${item.definition.version} already exists with different content. Increment the version.`);
      if (existing) continue;
      const id = randomUUID();
      db.prepare("insert into template_versions (id, template_id, version, checksum, definition_json, word_file, markdown_file, imported_at) values (?, ?, ?, ?, ?, ?, ?, ?)").run(id, item.definition.id, item.definition.version, item.checksum, JSON.stringify(item.definition), item.files.word, item.files.markdown, new Date().toISOString());
      createAuditEvent(db, { action: "template.imported", actorRole: "Admin", projectId: GLOBAL_STANDARDS_SCOPE_ID, targetType: "template_version", targetId: id, details: { templateId: item.definition.id, version: item.definition.version, checksum: item.checksum } });
    }
    return listTemplates(db);
  })();
}
export function decideTemplate(db: WorkbenchDb, id: string, decision: "approved" | "retired") {
  const template = getTemplate(db, id);
  if (template.status === decision) return template;
  if (template.status === "retired" || decision === "approved" && template.status !== "draft") throw new HttpError(409, "Retired versions cannot be reactivated. Import a new version.");
  return db.transaction(() => {
    const now = new Date().toISOString();
    db.prepare("update template_versions set status = ?, approved_at = case when ? = 'approved' then ? else approved_at end where id = ?").run(decision, decision, now, id);
    db.prepare("insert into template_decisions values (?, ?, ?, 'Admin', ?)").run(randomUUID(), id, decision, now);
    createAuditEvent(db, { action: `template.${decision}`, actorRole: "Admin", projectId: GLOBAL_STANDARDS_SCOPE_ID, targetType: "template_version", targetId: id, details: { templateId: template.templateId, version: template.version } });
    return getTemplate(db, id);
  })();
}
export function isTemplateCompatible(definition: TemplateDefinition, stage: string, documentId: string, sectionId?: string) {
  const logicalId = logicalArtifactId(documentId);
  return definition.workspaceAvailability !== "lifecycle-asset" && definition.stage === stage && definition.sectionMappings.some(mapping => mapping.documentId === logicalId && (!sectionId || mapping.sectionId === sectionId));
}
export function getTemplateSelection(db: WorkbenchDb, documentId: string, sectionId: string): TemplateSelection | undefined {
  ensureTemplateStorage(db);
  const row = db.prepare("select * from template_selections where document_id = ? and section_id = ?").get(documentId, sectionId) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const template = getTemplate(db, String(row.template_version_id));
  return { templateVersionId: template.id, templateId: template.templateId, version: template.version, documentId, sectionId, inputs: JSON.parse(String(row.inputs_json)), selectedAt: String(row.selected_at) };
}
export function previewTemplate(db: WorkbenchDb, documentId: string, templateVersionId: string, sectionId: string): TemplatePreview {
  const document = getDocument(db, documentId);
  const template = getTemplate(db, templateVersionId);
  if (!isTemplateCompatible(template.definition, String(document.stage_key), documentId, sectionId)) throw new HttpError(409, "This template has no compatible section in this workspace. Download it as a reference instead.");
  getSection(db, documentId, sectionId);
  const evidence = [
    { label: "Uploaded sources", count: listUploads(db, String(document.project_id)).length },
    { label: "Project sections", count: listDocuments(db, String(document.project_id)).flatMap(doc => doc.sections).filter(section => section.body.some(text => text.trim()) && section.status === "Approved").length },
    { label: "Requirements", count: listRequirementRecords(db, String(document.project_id)).length },
    { label: "Acceptance criteria", count: listCriterionRecords(db, String(document.project_id)).length },
  ];
  return { template, sections: listDocuments(db, String(document.project_id)).find(doc => doc.id === documentId)!.sections.filter(section => isTemplateCompatible(template.definition, String(document.stage_key), documentId, section.id)).map(({ id, title, revision, status }) => ({ id, title, revision, status })), evidence,
    requiredInputs: template.definition.requiredInputs, questions: ["What verified facts and outcomes should this section capture?", "Which source revisions or evidence support these facts?"], selection: getTemplateSelection(db, documentId, sectionId) };
}
export function selectTemplate(db: WorkbenchDb, documentId: string, templateVersionId: string, sectionIds: string[], inputs: Record<string, string>, actorRole: string) {
  const template = getTemplate(db, templateVersionId);
  if (template.status !== "approved") throw new HttpError(409, "Only approved template versions may be selected.");
  if (!sectionIds.length || sectionIds.length > 50) throw new HttpError(400, "Select at least one compatible section.");
  sectionIds.forEach(sectionId => previewTemplate(db, documentId, templateVersionId, sectionId));
  const document = getDocument(db, documentId);
  return db.transaction(() => sectionIds.map(sectionId => {
    db.prepare("insert into template_selections values (?, ?, ?, ?, ?) on conflict(document_id, section_id) do update set template_version_id = excluded.template_version_id, inputs_json = excluded.inputs_json, selected_at = excluded.selected_at").run(documentId, sectionId, template.id, JSON.stringify(inputs), new Date().toISOString());
    createAuditEvent(db, { action: "template.selected", actorRole, projectId: String(document.project_id), targetType: "document_section", targetId: `${documentId}:${sectionId}`, details: { templateId: template.templateId, version: template.version, templateVersionId } });
    return getTemplateSelection(db, documentId, sectionId)!;
  }))();
}
export function getTemplateContext(db: WorkbenchDb, documentId: string, sectionId: string) {
  const selection = getTemplateSelection(db, documentId, sectionId);
  if (!selection) return undefined;
  const template = getTemplate(db, selection.templateVersionId);
  const document = getDocument(db, documentId);
  const evidence = listDocuments(db, String(document.project_id)).flatMap(doc => doc.sections.filter(section => section.status === "Approved").map(section => ({ documentId: doc.id, sectionId: section.id, title: section.title, revision: section.revision, body: section.body })));
  const projectId = String(document.project_id);
  const uploads = listUploads(db, projectId).map(upload => ({ id: upload.id, name: upload.original_name, text: typeof upload.extracted_text === "string" ? upload.extracted_text.slice(0, 20000) : undefined }));
  const architecture = db.prepare("select name from sqlite_master where type = 'table' and name = 'architecture_views'").get()
    ? db.prepare("select view_key, state_key, body, revision from architecture_views where project_id = ?").all(projectId) : [];
  const testCases = db.prepare("select id, title, bdd_given, bdd_when, bdd_then from test_cases where project_id = ?").all(projectId);
  return { selection, definition: template.definition, status: template.status, targetRevision: getSection(db, documentId, sectionId).revision, checksum: template.checksum, evidence,
    requirements: listRequirementRecords(db, projectId), criteria: listCriterionRecords(db, projectId), uploads, architecture, testCases };
}
export function getTemplateFile(db: WorkbenchDb, id: string, format: "word" | "markdown") {
  getTemplate(db, id);
  return (db.prepare(`select ${format === "word" ? "word_file" : "markdown_file"} as file from template_versions where id = ?`).get(id) as { file: Buffer }).file;
}
