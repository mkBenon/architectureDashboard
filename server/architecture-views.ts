import { createAuditEvent, getProject, HttpError, listDocuments, logicalArtifactId, patchSection, type WorkbenchDb } from "./db.js";
import { createHash } from "node:crypto";
import { listRequirementRecords } from "./requirements-store.js";

export const architectureViewNames = ["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"] as const;
export const architectureStateNames = ["baseline", "transition", "target"] as const;

export function architectureSectionMatches(view: string, title: string) {
  if (view === "Security") return title === "Security and Technology Notes";
  if (view === "Technology" || view === "Deployment") return title === "Technology and Deployment Architecture";
  if (view === "Application" || view === "Integration") return title === "Application and Integration Architecture";
  return title === `${view} Architecture`;
}

function ensureStorage(db: WorkbenchDb) {
  db.exec(`create table if not exists architecture_views (
    project_id text not null references projects(id) on delete cascade, view_key text not null, state_key text not null,
    body text not null, requirement_ids_json text not null default '[]', revision integer not null default 1,
    updated_at text not null, primary key (project_id, view_key, state_key)
  )`);
  if (!(db.prepare("pragma table_info(architecture_views)").all() as Array<{ name: string }>).some(column => column.name === "source_signature")) db.exec("alter table architecture_views add column source_signature text not null default ''");
}

function requirementBasis(db: WorkbenchDb, projectId: string, ids: string[]) {
  const records = listRequirementRecords(db, projectId), documents = listDocuments(db, projectId);
  const unresolved: string[] = [];
  const basis = [...new Set(ids)].sort().map(key => {
    const record = records.find(item => item.key === key);
    if (record) {
      const source = documents.find(item => item.id === record.sourceDocumentId)?.sections.find(item => item.id === record.sourceSectionId);
      return { key, revision: record.revision, status: record.status, sourceRevision: source?.revision };
    }
    const source = documents.filter(item => ["brs", "frs"].includes(logicalArtifactId(item.id))).flatMap(document => document.sections)
      .find(section => section.body.some(paragraph => paragraph.trim().startsWith(`${key}:`) || paragraph.trim().startsWith(`${key} (`)));
    if (source) return { key, sectionId: source.id, revision: source.revision };
    unresolved.push(key); return { key, missing: true };
  });
  return { signature: createHash("sha256").update(JSON.stringify(basis)).digest("hex"), unresolved };
}

export function listArchitectureViews(db: WorkbenchDb, projectId: string) {
  getProject(db, projectId); ensureStorage(db);
  return (db.prepare("select * from architecture_views where project_id = ? order by view_key, state_key").all(projectId) as Array<Record<string, unknown>>)
    .map(row => {
      const requirementIds = JSON.parse(String(row.requirement_ids_json)) as string[];
      const basis = requirementBasis(db, projectId, requirementIds);
      return { view: String(row.view_key), state: String(row.state_key), body: String(row.body), requirementIds, revision: Number(row.revision), updatedAt: String(row.updated_at), sourceStale: requirementIds.length > 0 && row.source_signature !== basis.signature, unresolvedRequirementIds: basis.unresolved };
    });
}

export function saveArchitectureView(db: WorkbenchDb, projectId: string, input: { view: string; state: string; body: string; requirementIds: string[]; expectedRevision: number }, actorRole: string) {
  ensureStorage(db); getProject(db, projectId);
  if (!architectureViewNames.includes(input.view as never) || !architectureStateNames.includes(input.state as never) || typeof input.body !== "string" || !input.body.trim()) throw new HttpError(400, "Choose a valid architecture view/state and enter its content.");
  if (!Array.isArray(input.requirementIds) || !input.requirementIds.every(id => typeof id === "string")) throw new HttpError(400, "Requirement links must be a list of IDs.");
  const current = listArchitectureViews(db, projectId).find(row => row.view === input.view && row.state === input.state);
  if (Number(input.expectedRevision) !== (current?.revision ?? 0)) throw new HttpError(409, "This architecture state changed. Reload before saving.");
  const basis = requirementBasis(db, projectId, input.requirementIds);
  return db.transaction(() => {
  db.prepare(`insert into architecture_views (project_id, view_key, state_key, body, requirement_ids_json, revision, updated_at, source_signature) values (?, ?, ?, ?, ?, ?, ?, ?)
    on conflict(project_id, view_key, state_key) do update set body = excluded.body, requirement_ids_json = excluded.requirement_ids_json, revision = excluded.revision, updated_at = excluded.updated_at, source_signature = excluded.source_signature`)
    .run(projectId, input.view, input.state, input.body.trim(), JSON.stringify([...new Set(input.requirementIds)]), (current?.revision ?? 0) + 1, new Date().toISOString(), basis.signature);
  createAuditEvent(db, { actorRole, projectId, action: "architecture.view.updated", targetType: "architecture_view", targetId: `${input.view}:${input.state}`, details: { revision: (current?.revision ?? 0) + 1, requirementIds: input.requirementIds } });
  const document = listDocuments(db, projectId).find(item => logicalArtifactId(item.id) === "hla-pack");
  const section = document?.sections.find(item => architectureSectionMatches(input.view, item.title));
  if (document && section) {
    const paragraphs = listArchitectureViews(db, projectId).filter(item => architectureSectionMatches(item.view, section.title))
      .sort((a, b) => a.view.localeCompare(b.view) || architectureStateNames.indexOf(a.state as never) - architectureStateNames.indexOf(b.state as never))
      .map(item => `${item.view} / ${item.state === "baseline" ? "As-is / baseline" : item.state}: ${item.body}${item.requirementIds.length ? `\nRequirement links: ${item.requirementIds.join(", ")}` : ""}`);
    patchSection(db, document.id, section.id, paragraphs, actorRole, "edit", "Architecture state and requirement basis reviewed.", undefined, true);
  }
  return listArchitectureViews(db, projectId);
  })();
}
