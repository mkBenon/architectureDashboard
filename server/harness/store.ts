import { createHash, randomUUID } from "node:crypto";
import type { WorkbenchDb } from "../db.js";
import { getProject, HttpError, createAuditEvent } from "../db.js";
import { defaultLimits, workflowStages, stageAcceptanceCriteria, type HarnessRun, type HarnessTask, type HarnessEvent, type HarnessActor, type HarnessMessage, type WorkflowId, type RunStatus } from "../../shared/harness.js";

export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const now = () => new Date().toISOString();
export const terminal = new Set<RunStatus>(["completed", "failed", "cancelled"]);
export function configuredLimits() {
  const limits={...defaultLimits};
  const variables={modelCalls:"HARNESS_MAX_MODEL_CALLS",toolCalls:"HARNESS_MAX_TOOL_CALLS",tokens:"HARNESS_MAX_TOKENS",activeMs:"HARNESS_MAX_ACTIVE_MS",repairs:"HARNESS_MAX_REPAIRS"};
  for(const key of Object.keys(variables) as Array<keyof typeof limits>) {
    const value=process.env[variables[key]];if(value===undefined||value==="")continue;
    const number=Number(value);if(!Number.isSafeInteger(number)||number<(key==="repairs"?0:1))throw new Error(`${variables[key]} must be a finite positive integer (repairs may be zero).`);limits[key]=number;
  }
  return limits;
}
export function ensureHarnessStorage(db: WorkbenchDb) {
  db.pragma("journal_mode = WAL"); db.pragma("busy_timeout = 5000"); db.pragma("synchronous = FULL");
  db.exec(`create table if not exists harness_migrations (version integer primary key, applied_at text not null);
    create table if not exists harness_tasks (id text primary key, project_id text not null references projects(id), objective text not null, workflow_id text not null, created_at text not null);
    create table if not exists harness_runs (id text primary key, task_id text not null references harness_tasks(id), project_id text not null references projects(id), status text not null, version integer not null, data_json text not null, created_at text not null);
    create table if not exists harness_jobs (run_id text primary key references harness_runs(id), available_at integer not null, lease_owner text, lease_until integer, fence integer not null default 0);
    create table if not exists harness_events (id integer primary key autoincrement, run_id text not null references harness_runs(id), project_id text not null, type text not null, data_json text not null, created_at text not null);
    create index if not exists harness_events_run on harness_events(run_id, id);
    create table if not exists harness_commands (project_id text not null, command_key text not null, request_hash text not null, response_json text not null, primary key(project_id, command_key));
    create table if not exists harness_operations (run_id text not null, operation_key text not null, result_json text not null, created_at text not null, primary key(run_id, operation_key));
    create table if not exists harness_reviews (id text primary key, run_id text not null, project_id text not null, output_hash text not null, actor_json text not null, rationale text not null, created_at text not null, unique(run_id, output_hash));
    insert or ignore into harness_migrations values (1, datetime('now'));
    create table if not exists harness_messages (id integer primary key autoincrement, run_id text not null references harness_runs(id), operation_key text not null, data_json text not null, unique(run_id,operation_key));
    insert or ignore into harness_migrations values (2, datetime('now'));
    create table if not exists harness_project_chats (project_id text primary key references projects(id) on delete cascade, version integer not null, data_json text not null);
    create table if not exists harness_project_messages (id integer primary key autoincrement, project_id text not null references projects(id) on delete cascade, source_key text not null, data_json text not null, unique(project_id,source_key));
    create index if not exists harness_project_messages_project on harness_project_messages(project_id,id);
    create table if not exists harness_project_questions (id text primary key, project_id text not null references projects(id) on delete cascade, message_id integer not null references harness_project_messages(id) on delete cascade, actor_json text not null, status text not null default 'queued', lease_token text, lease_until integer, attempts integer not null default 0);
    insert or ignore into harness_migrations values (3, datetime('now'));
    create table if not exists harness_chat_images (upload_id text primary key references uploads(id) on delete cascade, project_id text not null references projects(id) on delete cascade, sha256 text not null);
    insert or ignore into harness_migrations values (4, datetime('now'));`);
}
export function appendMessage(db: WorkbenchDb, run: HarnessRun, operationKey: string, message: Omit<HarnessMessage, "id" | "runId" | "stage" | "at">) {
  const data = { ...message, runId: run.id, stage: run.stage, at: now() };
  db.prepare("insert or ignore into harness_messages(run_id,operation_key,data_json) values (?,?,?)").run(run.id, operationKey, JSON.stringify(data));
}
export function listMessages(db: WorkbenchDb, projectId: string, runId: string): HarnessMessage[] {
  getRun(db, projectId, runId);
  return (db.prepare("select id,data_json from harness_messages where run_id=? order by id").all(runId) as Array<{id:number;data_json:string}>).map(row => ({ ...JSON.parse(row.data_json), id: row.id }));
}
export function getRun(db: WorkbenchDb, projectId: string, id: string): HarnessRun {
  const row = db.prepare("select data_json from harness_runs where id = ? and project_id = ?").get(id, projectId) as { data_json: string } | undefined;
  if (!row) throw new HttpError(404, "Harness run not found in this project.");
  return JSON.parse(row.data_json);
}
export function writeRun(db: WorkbenchDb, run: HarnessRun, event?: { type: string; data?: Record<string, unknown> }) {
  return db.transaction(() => {
    const previous = run.version;
    const next = { ...run, version: previous + 1, updatedAt: now() };
    const result = db.prepare("update harness_runs set status = ?, version = ?, data_json = ? where id = ? and version = ?").run(next.status, next.version, JSON.stringify(next), next.id, previous);
    if (!result.changes) throw new HttpError(409, "The task changed. Refresh before continuing.");
    if (event) appendEvent(db, next, event.type, event.data ?? { status: next.status, reason: next.reason });
    return next;
  })();
}
export function appendEvent(db: WorkbenchDb, run: Pick<HarnessRun, "id" | "projectId"> & Partial<Pick<HarnessRun,"stage">>, type: string, data: Record<string, unknown> = {}) {
  const at = now();
  db.prepare("insert into harness_events(run_id,project_id,type,data_json,created_at) values (?,?,?,?,?)").run(run.id, run.projectId, type, JSON.stringify({...(run.stage?{stage:run.stage}:{}),...data}), at);
}
export function listEvents(db: WorkbenchDb, projectId: string, runId: string, after = 0): HarnessEvent[] {
  getRun(db, projectId, runId);
  return (db.prepare("select * from harness_events where project_id = ? and run_id = ? and id > ? order by id limit 500").all(projectId, runId, after) as Record<string, unknown>[]).map(row => ({ id: Number(row.id), runId, projectId, type: String(row.type), data: JSON.parse(String(row.data_json)), at: String(row.created_at) }));
}
export function command<T>(db: WorkbenchDb, projectId: string, key: string, request: unknown, fn: () => T): T {
  if (!key || key.length > 160) throw new HttpError(400, "A bounded Idempotency-Key is required.");
  const hash = digest(request);
  return db.transaction(() => {
    const old = db.prepare("select * from harness_commands where project_id = ? and command_key = ?").get(projectId, key) as { request_hash: string; response_json: string } | undefined;
    if (old) { if (old.request_hash !== hash) throw new HttpError(409, "Idempotency key was already used for another command."); return JSON.parse(old.response_json) as T; }
    const result = fn();
    db.prepare("insert into harness_commands values (?,?,?,?)").run(projectId, key, hash, JSON.stringify(result));
    return result;
  }).immediate();
}
export function queueRun(db: WorkbenchDb, run: HarnessRun) {
  db.prepare("insert into harness_jobs(run_id,available_at) values (?,?) on conflict(run_id) do update set available_at = excluded.available_at").run(run.id, Date.now());
}
export function createTask(db: WorkbenchDb, projectId: string, input: { workflowId: WorkflowId; objective: string; facts?: string; actor: HarnessActor; provider: "mock" | "openai"; model: string; successorOf?: string; interactionMode?: HarnessRun["interactionMode"] }) {
  getProject(db, projectId);
  return db.transaction(() => {
    const taskId = randomUUID(), id = randomUUID(), at = now();
    const run: HarnessRun = { id, taskId, projectId, workflowId: input.workflowId, workflowVersion: 1, objective: input.objective, acceptanceCriteria: workflowStages[input.workflowId].flatMap(stage => stageAcceptanceCriteria[stage]),
      status: "queued", version: 1, stageIndex: 0, stage: workflowStages[input.workflowId][0], actor: input.actor,
      provider: input.provider, model: input.model, limits: configuredLimits(), usage: {}, inputs: input.facts ? { facts: input.facts } : {},
      questions: [], reason: null, manifest: null, validation: null, proposalId: null, outputHash: null, appliedHash: null, feedback: "", generation: 0,
      interactionMode: input.interactionMode ?? "blocking", ...(input.interactionMode === "guided_interview" ? { phase: "interviewing" as const, recap: null } : {}),
      createdAt: at, updatedAt: at, completedAt: null, successorOf: input.successorOf ?? null, steps: workflowStages[input.workflowId].map(stage => ({ stage, status: "pending" })),
    };
    db.prepare("insert into harness_tasks values (?,?,?,?,?)").run(taskId, projectId, input.objective, input.workflowId, at);
    db.prepare("insert into harness_runs values (?,?,?,?,?,?,?)").run(id, taskId, projectId, run.status, run.version, JSON.stringify(run), at);
    queueRun(db, run); appendEvent(db, run, "run.created", { workflowId: input.workflowId, provider: input.provider });
    createAuditEvent(db, { action: "harness.task.created", actorRole: input.actor.role, projectId, targetType: "harness_run", targetId: id, details: { actorId: input.actor.id, workflowId: input.workflowId } });
    return run;
  })();
}
export function listTasks(db: WorkbenchDb, projectId: string): HarnessTask[] {
  return (db.prepare("select * from harness_tasks where project_id = ? order by created_at desc limit 50").all(projectId) as Record<string, unknown>[]).map(row => {
    const run = db.prepare("select data_json from harness_runs where task_id = ? order by created_at desc limit 1").get(row.id) as { data_json: string };
    return { id: String(row.id), projectId, objective: String(row.objective), workflowId: row.workflow_id as WorkflowId, createdAt: String(row.created_at), run: JSON.parse(run.data_json) };
  });
}
export function expectVersion(run: HarnessRun, version: number) { if (run.version !== version) throw new HttpError(409, "Task version changed. Refresh and review the current state."); }
export function storedOperation<T>(db: WorkbenchDb, runId: string, key: string): T | undefined {
  const row = db.prepare("select result_json from harness_operations where run_id = ? and operation_key = ?").get(runId, key) as { result_json: string } | undefined;
  return row ? JSON.parse(row.result_json) : undefined;
}
export function saveOperation(db: WorkbenchDb, runId: string, key: string, result: unknown) {
  db.prepare("insert or ignore into harness_operations values (?,?,?,?)").run(runId, key, JSON.stringify(result), now());
}
export function claimJob(db: WorkbenchDb, owner: string, time = Date.now()) {
  return db.transaction(() => {
    // One active worker lease globally, including accidentally started second workers.
    if (db.prepare("select run_id from harness_jobs where lease_until > ? limit 1").get(time)) return undefined;
    const row = db.prepare("select j.run_id,r.project_id from harness_jobs j join harness_runs r on r.id=j.run_id where available_at <= ? and (lease_until is null or lease_until <= ?) and not exists (select 1 from harness_project_chats p where json_extract(p.data_json,'$.activeRunId')=r.id and json_extract(p.data_json,'$.status')='paused') and (r.status in ('queued','running') or (j.lease_owner is not null and r.status in ('waiting_input','waiting_review','waiting_approval','blocked'))) order by available_at limit 1").get(time, time) as { run_id: string; project_id: string } | undefined;
    if (!row) return undefined;
    db.prepare("update harness_jobs set lease_owner=?, lease_until=?, fence=fence+1 where run_id=?").run(owner, time + 30000, row.run_id);
    const lease = db.prepare("select fence from harness_jobs where run_id=?").get(row.run_id) as { fence: number };
    return { runId: row.run_id, projectId: row.project_id, fence: lease.fence };
  }).immediate();
}
export function hasLease(db: WorkbenchDb, runId: string, owner: string, fence: number) {
  return Boolean(db.prepare("select run_id from harness_jobs where run_id=? and lease_owner=? and fence=? and lease_until>?").get(runId, owner, fence, Date.now()));
}
