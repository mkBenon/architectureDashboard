import { randomUUID } from "node:crypto";
import type { WorkbenchDb } from "./db.js";

export type RequirementRecord = {
  id: string; projectId: string; key: string; kind: "business" | "functional" | "nonfunctional";
  title: string; outcome: string; owner: string; priority: string; parentId?: string;
  etom: string; sid: string; mappingStatus: "suggested" | "approved"; status: "draft" | "approved";
  revision: number; sourceDocumentId?: string; sourceSectionId?: string; sourceRevision?: number; updatedAt: string;
};
export type CriterionRecord = { id: string; projectId: string; requirementId: string; key: string; title: string; given: string; when: string; then: string; revision: number; sourceDocumentId?: string; sourceSectionId?: string; sourceRevision?: number };
const fail = (statusCode: number, message: string): never => { throw Object.assign(new Error(message), { statusCode }); };

export function ensureRequirementStorage(db: WorkbenchDb) {
  db.exec(`create table if not exists requirement_records (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    local_key text not null, kind text not null, title text not null, outcome text not null default '',
    owner text not null default '', priority text not null default 'Medium', parent_id text references requirement_records(id) on delete set null,
    etom text not null default '', sid text not null default '', mapping_status text not null default 'suggested',
    status text not null default 'draft', revision integer not null default 1,
    source_document_id text, source_section_id text, source_revision integer, updated_at text not null,
    unique(project_id, local_key)
  );
  create table if not exists acceptance_criterion_records (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    requirement_id text not null references requirement_records(id) on delete cascade, local_key text not null,
    title text not null, given_text text not null, when_text text not null, then_text text not null,
    revision integer not null default 1, unique(project_id, local_key)
  );`);
  const columns = new Set((db.prepare("pragma table_info(acceptance_criterion_records)").all() as Array<{ name: string }>).map(column => column.name));
  for (const [name, type] of [["source_document_id", "text"], ["source_section_id", "text"], ["source_revision", "integer"]]) {
    if (!columns.has(name)) db.exec(`alter table acceptance_criterion_records add column ${name} ${type}`);
  }
}

export function listRequirementRecords(db: WorkbenchDb, projectId: string): RequirementRecord[] {
  ensureRequirementStorage(db);
  return (db.prepare("select * from requirement_records where project_id = ? order by local_key").all(projectId) as Array<Record<string, unknown>>).map(row => ({
    id: String(row.id), projectId, key: String(row.local_key), kind: row.kind as RequirementRecord["kind"], title: String(row.title), outcome: String(row.outcome), owner: String(row.owner), priority: String(row.priority),
    parentId: row.parent_id ? String(row.parent_id) : undefined, etom: String(row.etom), sid: String(row.sid), mappingStatus: row.mapping_status as RequirementRecord["mappingStatus"], status: row.status as RequirementRecord["status"],
    revision: Number(row.revision), sourceDocumentId: row.source_document_id ? String(row.source_document_id) : undefined, sourceSectionId: row.source_section_id ? String(row.source_section_id) : undefined,
    sourceRevision: row.source_revision ? Number(row.source_revision) : undefined, updatedAt: String(row.updated_at),
  }));
}

export function listCriterionRecords(db: WorkbenchDb, projectId: string): CriterionRecord[] {
  ensureRequirementStorage(db);
  return (db.prepare("select * from acceptance_criterion_records where project_id = ? order by local_key").all(projectId) as Array<Record<string, unknown>>).map(row => ({ id: String(row.id), projectId, requirementId: String(row.requirement_id), key: String(row.local_key), title: String(row.title), given: String(row.given_text), when: String(row.when_text), then: String(row.then_text), revision: Number(row.revision), sourceDocumentId: row.source_document_id ? String(row.source_document_id) : undefined, sourceSectionId: row.source_section_id ? String(row.source_section_id) : undefined, sourceRevision: row.source_revision ? Number(row.source_revision) : undefined }));
}

export function saveRequirementRecord(db: WorkbenchDb, projectId: string, input: Partial<RequirementRecord> & { expectedRevision?: number }) {
  ensureRequirementStorage(db);
  const current = input.id ? listRequirementRecords(db, projectId).find(item => item.id === input.id) : undefined;
  if (input.id && !current) fail(404, "Requirement not found in this project.");
  if (current && input.expectedRevision !== current.revision) fail(409, "This requirement changed. Reload before saving.");
  const next = { ...current, ...input };
  const prefix = next.kind === "business" ? "BR" : next.kind === "nonfunctional" ? "NFR" : "FR";
  if (!["business", "functional", "nonfunctional"].includes(next.kind ?? "") || !new RegExp(`^${prefix}-[A-Z0-9-]+$`).test(next.key ?? "") || !next.title?.trim()) fail(400, `Enter a ${prefix}-ID, title and valid requirement type.`);
  if (current && (current.key !== next.key || current.kind !== next.kind)) fail(400, "Requirement type and ID are immutable. Create a new record for a different requirement.");
  if (next.parentId) {
    const parent = listRequirementRecords(db, projectId).find(item => item.id === next.parentId && item.kind === "business");
    if (!parent || next.kind === "business") fail(400, "Choose a business requirement in this project as the source.");
  }
  if (next.mappingStatus === "approved" && (!next.etom?.trim() && !next.sid?.trim())) fail(400, "Enter a mapping before approving it.");
  if (current && ["title", "outcome", "owner", "priority", "parentId", "etom", "sid", "mappingStatus"].every(key => (next[key as keyof RequirementRecord] ?? "") === (current[key as keyof RequirementRecord] ?? ""))) return current;
  const id = current?.id ?? randomUUID();
  try {
    db.prepare(`insert into requirement_records (id, project_id, local_key, kind, title, outcome, owner, priority, parent_id, etom, sid, mapping_status, status, revision, updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
      on conflict(id) do update set title = excluded.title, outcome = excluded.outcome, owner = excluded.owner, priority = excluded.priority,
      parent_id = excluded.parent_id, etom = excluded.etom, sid = excluded.sid, mapping_status = excluded.mapping_status, status = 'draft', revision = excluded.revision, updated_at = excluded.updated_at`)
      .run(id, projectId, next.key, next.kind, next.title!.trim(), next.outcome ?? "", next.owner ?? "", next.priority ?? "Medium", next.parentId || null, next.etom ?? "", next.sid ?? "", next.mappingStatus === "approved" ? "approved" : "suggested", (current?.revision ?? 0) + 1, new Date().toISOString());
  } catch (error) {
    if ((error as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") fail(409, "That requirement ID already exists in this project.");
    throw error;
  }
  return listRequirementRecords(db, projectId).find(item => item.id === id)!;
}

export function saveCriterionRecord(db: WorkbenchDb, projectId: string, input: Partial<CriterionRecord> & { expectedRevision?: number }) {
  ensureRequirementStorage(db);
  const current = input.id ? listCriterionRecords(db, projectId).find(item => item.id === input.id) : undefined;
  if (input.id && !current) fail(404, "Acceptance criterion not found in this project.");
  if (current && current.revision !== input.expectedRevision) fail(409, "This acceptance criterion changed. Reload before saving.");
  const next = { ...current, ...input };
  const requirement = listRequirementRecords(db, projectId).find(item => item.id === next.requirementId);
  if (!requirement || requirement.kind === "business") fail(400, "Link the criterion to a functional or non-functional requirement in this project.");
  if (!/^AC-[A-Z0-9-]+$/.test(next.key ?? "") || !next.title?.trim() || !next.given?.trim() || !next.when?.trim() || !next.then?.trim()) fail(400, "Enter an AC-ID, title and Given / When / Then behaviour.");
  if (current && (current.key !== next.key || current.requirementId !== next.requirementId)) fail(400, "Criterion ID and parent requirement are immutable.");
  if (current && ["title", "given", "when", "then"].every(key => next[key as keyof CriterionRecord] === current[key as keyof CriterionRecord])) return current;
  const id = current?.id ?? randomUUID();
  return db.transaction(() => {
    try {
      db.prepare(`insert into acceptance_criterion_records (id, project_id, requirement_id, local_key, title, given_text, when_text, then_text, revision) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(id) do update set title = excluded.title, given_text = excluded.given_text, when_text = excluded.when_text, then_text = excluded.then_text, revision = excluded.revision`)
        .run(id, projectId, requirement!.id, next.key, next.title!.trim(), next.given!.trim(), next.when!.trim(), next.then!.trim(), (current?.revision ?? 0) + 1);
    } catch (error) { if ((error as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") fail(409, "That AC-ID already exists in this project."); throw error; }
    db.prepare("update requirement_records set status = 'draft', revision = revision + 1, updated_at = ? where id = ?").run(new Date().toISOString(), requirement!.id);
    return listCriterionRecords(db, projectId).find(item => item.id === id)!;
  })();
}
