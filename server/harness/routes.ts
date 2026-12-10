import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { workflowIds, workflowStages, interviewRequestId, interviewAnswers, type InterviewAnswer, type HarnessActor } from "../../shared/harness.js";
import { createTask, listTasks, getRun, writeRun, command, queueRun, expectVersion, listEvents, listMessages, appendMessage, now, terminal, appendEvent } from "./store.js";
import { requireAuthor, artifactHash, staleEvidence, targetDocument, documentApproved } from "./evidence.js";
import { getProject, getProposedAction, rejectProposedAction, createAuditEvent, HttpError, type WorkbenchDb } from "../db.js";
import { isAuthRequired } from "../auth.js";
import { WORKBENCH_ROLES } from "../../shared/role-capabilities.js";
import { registerProjectChatRoutes } from "./project-chat-routes.js";
import { attachedUploadIdsSchema, imageAttachments } from "./images.js";

export const harnessEnabled = () => process.env.HARNESS_ENABLED === "true";
export function configuredProvider(): "mock" | "openai" {
  const provider = process.env.HARNESS_PROVIDER || "openai";
  if (provider !== "mock" && provider !== "openai") throw new Error("HARNESS_PROVIDER must be explicitly mock or openai.");
  return provider;
}
export function assertLocalHarness(host: string) {
  if (harnessEnabled()) configuredProvider();
  if (harnessEnabled() && !["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error("The durable harness pilot must bind to localhost; ephemeral Cloudflare containers and remote access are not supported.");
}
const commandSchema = z.object({ expectedRunVersion: z.number().int().positive(), answers: z.record(z.string(), z.string().max(30000)).optional(), requestId: z.string().optional(), feedback: z.string().max(30000).optional(), rationale: z.string().max(5000).optional(), attachedUploadIds:attachedUploadIdsSchema });
function actor(request: FastifyRequest): HarnessActor {
  if (request.user) return { id: request.user.id, role: request.user.role, name: request.user.displayName };
  if (isAuthRequired()) throw new HttpError(401, "Authentication required.");
  const role = String(request.headers["x-workbench-role"] ?? "");
  if (!WORKBENCH_ROLES.includes(role as never)) throw new HttpError(403, "Select a local demonstration role before operating the harness.");
  return { id: "local-pilot", role, name: "Local pilot operator (demonstration roles)" };
}
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value); if (!parsed.success) throw new HttpError(400, parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ")); return parsed.data;
}
export function registerHarnessRoutes(app: FastifyInstance, db: WorkbenchDb) {
  app.get("/api/harness/config", async () => ({ enabled: harnessEnabled(), provider: configuredProvider(), localPilot: true, workflows: workflowIds }));
  if (!harnessEnabled()) return;
  registerProjectChatRoutes(app, db, actor);
  const base = "/api/projects/:projectId/harness";
  app.post(`${base}/tasks`, async (request, reply) => {
    const { projectId } = request.params as { projectId: string }; getProject(db, projectId);
    const who = actor(request);
    const body = parse(z.object({ workflowId: z.enum(workflowIds), objective: z.string().trim().min(8).max(3000), facts: z.string().max(30000).optional(), interactionMode: z.enum(["blocking", "guided_interview"]).optional(), successorOf: z.string().uuid().optional(), expectedRunVersion: z.number().int().positive().optional(), actorRole: z.string().optional() }).strict(), request.body);
    if (!body.successorOf) requireAuthor({ stage: workflowStages[body.workflowId][0] }, who.role);
    const run = command(db, projectId, String(request.headers["idempotency-key"] ?? ""), { kind: "create", body, who }, () => {
      const old = body.successorOf ? getRun(db, projectId, body.successorOf) : undefined;
      if (old) {
        expectVersion(old, Number(body.expectedRunVersion));
        if (!(["stale_inputs", "budget_exhausted"].includes(old.reason?.code ?? "")) && old.status !== "failed" && !staleEvidence(db, old, !old.appliedHash).length && !(old.appliedHash && artifactHash(db, old) !== old.appliedHash) && !(old.status === "completed" && old.stage !== "qa-assurance" && !documentApproved(db, projectId, old.stage))) throw new HttpError(409, "Only stale, budget-exhausted or failed work can create an explicit successor.");
        if (old.workflowId !== body.workflowId) throw new HttpError(409, "A successor must retain the pinned workflow.");
        requireAuthor(old, who.role);
      }
      const next = createTask(db, projectId, { ...body, interactionMode: old?.interactionMode ?? body.interactionMode, actor: who, provider: configuredProvider(), model: process.env.OPENAI_MODEL ?? "", facts: body.facts ?? old?.inputs.facts });
      if (old) {
        next.inputs = { ...old.inputs, ...next.inputs };
        next.stageIndex = old.stageIndex; next.stage = old.stage;
        // Inherited answer keys include generation. Keep the current-stage
        // sequence ahead of its predecessor so corrections never overwrite it.
        next.generation = old.generation + 1;
        next.steps = next.steps.map((step, index) => index < old.stageIndex ? old.steps[index] : step);
        if (old.proposalId && getProposedAction(db, old.proposalId).status === "pending") rejectProposedAction(db, old.proposalId, who.role);
        appendEvent(db, old, "run.superseded", { successorRunId: next.id });
        if (!terminal.has(old.status)) {
          old.status = "cancelled"; old.completedAt = now(); old.reason = { code: "superseded", message: "Rebased into a successor run; the original evidence and decisions are preserved.", nextAction: `Continue ${next.id}. Reopen approved target content explicitly before revising it.` };
          writeRun(db, old, { type: "run.cancelled" });
        }
        return writeRun(db, next, { type: "run.rebased", data: { successorOf: old.id } });
      } return next;
    });
    reply.code(202); return { run };
  });
  app.get(`${base}/tasks`, async request => { actor(request); const { projectId } = request.params as { projectId: string }; getProject(db, projectId); return { tasks: listTasks(db, projectId) }; });
  app.get(`${base}/runs/:runId`, async request => {
    actor(request); const { projectId, runId } = request.params as { projectId: string; runId: string }; const run = getRun(db, projectId, runId);
    const proposals = db.prepare("select id from proposed_actions where project_id=? and json_extract(payload_json,'$.harnessSource.runId')=? order by created_at").all(projectId, runId) as Array<{ id: string }>;
    const evidenceHistory = db.prepare("select operation_key as key,json_extract(result_json,'$.stage') as stage,json_extract(result_json,'$.capturedAt') as capturedAt,json_extract(result_json,'$.hash') as hash,json_array_length(json_extract(result_json,'$.sources')) as sourceCount from harness_operations where run_id=? and operation_key like 'evidence:%' order by created_at,operation_key").all(run.id);
    return { run, evidenceHistory, proposals: proposals.map(p => getProposedAction(db, p.id)), stale: staleEvidence(db, run, !run.appliedHash).length > 0 || Boolean(run.appliedHash && artifactHash(db, run) !== run.appliedHash) || (run.status === "completed" && run.stage !== "qa-assurance" && !documentApproved(db, projectId, run.stage)) };
  });
  app.get(`${base}/runs/:runId/evidence`, async request => {
    actor(request); const {projectId,runId} = request.params as {projectId:string;runId:string}; getRun(db,projectId,runId);
    const key = String((request.query as {key?:string}).key ?? "");
    if (!key.startsWith("evidence:")) throw new HttpError(400,"Select a pinned evidence snapshot.");
    const row = db.prepare("select result_json from harness_operations where run_id=? and operation_key=?").get(runId,key) as {result_json:string}|undefined;
    if (!row) throw new HttpError(404,"Evidence snapshot not found in this run.");
    return { manifest: JSON.parse(row.result_json) };
  });
  app.get(`${base}/runs/:runId/conversation`, async request => {
    actor(request);
    const {projectId,runId} = request.params as {projectId:string;runId:string};
    return db.transaction(() => ({ run: getRun(db, projectId, runId), messages: listMessages(db, projectId, runId) }))();
  });
  for (const kind of ["conversation", "prepare-draft"] as const) app.post(`${base}/runs/:runId/${kind}`, async request => {
    const {projectId,runId} = request.params as {projectId:string;runId:string}, who = actor(request);
    const body = parse(z.object({ expectedRunVersion: z.number().int().positive(), requestId: z.string().min(1).max(200), message: z.string().trim().max(30000).optional(), disposition: z.enum(["answer", "unknown"]).optional(), supersedes: z.string().max(300).optional(), actorRole: z.string().optional(), attachedUploadIds:attachedUploadIdsSchema }).strict(), request.body);
    return command(db, projectId, String(request.headers["idempotency-key"] ?? ""), {kind,runId,body,who}, () => {
      let run = getRun(db, projectId, runId); expectVersion(run, body.expectedRunVersion); requireAuthor(run, who.role);
      if (run.interactionMode !== "guided_interview" || run.status !== "waiting_input" || body.requestId !== interviewRequestId(run)) throw new HttpError(409, "Reply to the current interview request.");
      const changed = staleEvidence(db, run, true);
      if (changed.length) {
        run.status = "blocked"; run.reason = { code: "stale_inputs", message: `Pinned evidence changed: ${changed.join(", ")}.`, nextAction: "Rebase explicitly before continuing this interview." };
        return {run: writeRun(db, run, {type:"run.blocked"})};
      }
      if (kind === "prepare-draft") {
        if (run.phase !== "recap" || !run.recap || run.recap.blockers.length || run.questions.length) throw new HttpError(409, "Resolve the drafting blockers and review the recap first.");
        if (body.message || body.disposition || body.supersedes || body.attachedUploadIds?.length) throw new HttpError(400, "Submit corrections and images before confirming the recap.");
        appendMessage(db, run, `draft:${body.requestId}`, {role:"user",kind:"draft",text:"Prepare draft",requestId:body.requestId,actor:who});
        run.phase = "drafting";
      } else {
        const attachments=imageAttachments(db,projectId,body.attachedUploadIds);
        if (!body.message && !attachments.length && body.disposition !== "unknown") throw new HttpError(400, "Supply an answer or additional context.");
        const selectedPrevious = body.supersedes ? interviewAnswers(run).find(answer => answer.key === body.supersedes) : undefined;
        if (body.supersedes && (!selectedPrevious || run.phase !== "recap")) throw new HttpError(400, "Select a current answer to correct from the recap.");
        const question = selectedPrevious ? { id: selectedPrevious.questionId, question: selectedPrevious.question, blocking: selectedPrevious.blocking } : run.questions[0];
        // A topic may be revisited after new context. Answering its renewed
        // question explicitly replaces that topic's prior effective answer.
        const previous = selectedPrevious ?? (question && interviewAnswers(run, run.stage).find(answer => answer.questionId === question.id));
        const message = body.message || (attachments.length ? "See attached images." : "I don't know yet");
        const disposition = body.disposition === "unknown" || /^(?:i (?:do not|don['’]t) know(?: yet)?|unknown|not sure)[.!]?$/i.test(message) ? "unknown" : "answer";
        if (!question && disposition === "unknown") throw new HttpError(400, "Select the answer whose value is unknown.");
        const answerKey = question ? `answer:${run.stage}:${run.generation}:${question.id}` : undefined;
        if (question && answerKey) {
          const answer: InterviewAnswer = {question:question.question,questionId:question.id,answer:message,disposition,blocking:question.blocking ?? true,stage:previous?.stage ?? run.stage,answeredAt:now(),...(previous ? {supersedes:previous.key} : {})};
          run.inputs[answerKey] = JSON.stringify(answer);
          if (["facts","owner","given","when","then","success_signal"].includes(question.id)) {
            if (disposition === "answer") run.inputs[question.id] = message; else delete run.inputs[question.id];
          }
        } else run.inputs[`context:${run.stage}:${run.generation}`] = message;
        if(attachments.length)run.inputs[`image:${run.stage}:${run.generation}`]=JSON.stringify(attachments);
        appendMessage(db, run, `reply:${body.requestId}`, {role:"user",kind:question ? "answer" : "context",text:message,requestId:body.requestId,actor:who,...(answerKey ? {answerKey,disposition} : {}),...(previous ? {supersedes:previous.key} : {}),...(attachments.length?{attachments}:{})});
        run.phase = "interviewing"; run.recap = null;
      }
      // Preserve the source baseline until the worker checks it again. Only
      // accepted answer fields may differ when refreshing the manifest.
      run.questions = []; run.generation++; run.refreshEvidence = kind === "conversation"; run.actor = who; run.status = "queued"; run.reason = null;
      queueRun(db, run); run = writeRun(db, run, {type:`command.${kind}`,data:{actor:who,requestId:body.requestId}});
      return {run};
    });
  });
  for (const kind of ["input", "resume", "cancel", "accept-qa-design"] as const) app.post(`${base}/runs/:runId/${kind}`, async request => {
    const { projectId, runId } = request.params as { projectId: string; runId: string }, who = actor(request), body = parse(commandSchema, request.body);
    return command(db, projectId, String(request.headers["idempotency-key"] ?? ""), { kind, runId, body, who }, () => {
      let run = getRun(db, projectId, runId); expectVersion(run, body.expectedRunVersion);
      if(body.attachedUploadIds?.length&&(kind!=="resume"||!body.feedback?.trim()))throw new HttpError(400,"Attach revision images with revision feedback.");
      if (terminal.has(run.status)) throw new HttpError(409, "This run is terminal. Create a successor task if further work is needed.");
      if (kind === "cancel") {
        if (who.id !== run.actor.id && who.role !== "Admin") throw new HttpError(403, "Only the initiating operator or Admin may cancel this task.");
        if (run.proposalId && getProposedAction(db, run.proposalId).status === "pending") rejectProposedAction(db, run.proposalId, who.role);
        run.status = "cancelled"; run.reason = { code: "cancelled", message: "Cancelled by the operator. Applied artifacts are preserved.", nextAction: "Use explicit artifact revert if required." }; run.completedAt = now();
      } else if (kind === "accept-qa-design") {
        if (!["QA Lead", "Admin"].includes(who.role) || run.stage !== "qa-assurance" || run.status !== "waiting_approval" || !run.appliedHash) throw new HttpError(403, "Only a QA Lead may accept an applied QA design at its review boundary.");
        if (!body.rationale?.trim()) throw new HttpError(400, "A QA design acceptance rationale is required.");
        if (staleEvidence(db, run).length || artifactHash(db, run) !== run.appliedHash) throw new HttpError(409, "QA design or source revisions changed. Rebase before acceptance.");
        db.prepare("insert or ignore into harness_reviews values (?,?,?,?,?,?,?)").run(crypto.randomUUID(), run.id, projectId, run.appliedHash, JSON.stringify(who), body.rationale, now());
        appendEvent(db, run, "qa.design.accepted", { actor: who, rationale: body.rationale, outputHash: run.appliedHash });
        createAuditEvent(db, { action: "harness.qa_design.accepted", actorRole: who.role, projectId, targetType: "harness_run", targetId: run.id, details: { outputHash: run.appliedHash, rationale: body.rationale } });
        // Acceptance does not confer author privileges on the lead or sign off execution.
        run.actor = who; run.status = "queued"; queueRun(db, run);
      } else {
        requireAuthor(run, who.role);
        if (run.interactionMode === "guided_interview" && (kind === "input" || run.status === "waiting_input")) throw new HttpError(409, "Use the task conversation and confirm its recap before drafting.");
        if (run.status === "running" || run.status === "queued") throw new HttpError(409, "The run is already active.");
        const changed = staleEvidence(db, run, !run.appliedHash);
        if (changed.length || (run.appliedHash && artifactHash(db, run) !== run.appliedHash)) {
          run.status = "blocked"; run.reason = { code: "stale_inputs", message: `Pinned evidence or target changed: ${changed.join(", ") || "applied artifact"}.`, nextAction: "Rebase explicitly before supplying input or requesting revisions." };
          return { run: writeRun(db, run, { type: "run.blocked" }) };
        }
        if (run.reason?.code === "stale_inputs") throw new HttpError(409, "Rebase this task explicitly; stale inputs cannot be silently replaced.");
        if(run.reason?.code==="invalid_output")run.generation++;
        if (kind === "input") {
          if (run.status !== "waiting_input" || body.requestId !== `${run.stage}:${run.generation}`) throw new HttpError(409, "Answer the current clarification request.");
          const answers = body.answers ?? {};
          if (Object.keys(answers).some(id => !run.questions.some(q => q.id === id)) || run.questions.some(q => !answers[q.id]?.trim())) throw new HttpError(400, "Supply every requested answer and no unrelated fields.");
          for (const question of run.questions) {
            run.inputs[`answer:${run.stage}:${run.generation}:${question.id}`] = JSON.stringify({ question: question.question, answer: answers[question.id], answeredAt: now() });
            // Named demo fields remain convenient without allowing generic q1/q2
            // identifiers to overwrite answers from earlier requests.
            if (["facts","owner","given","when","then"].includes(question.id)) run.inputs[question.id] = answers[question.id];
          }
          run.questions = []; run.generation++; run.manifest = null;
        }
        if (body.feedback?.trim()) {
          const attachments=imageAttachments(db,projectId,body.attachedUploadIds);
          if (run.proposalId && getProposedAction(db, run.proposalId).status === "pending") rejectProposedAction(db, run.proposalId, who.role);
          run.feedback = body.feedback;
          if(attachments.length){
            run.inputs[`image:${run.stage}:revision:${run.generation}`]=JSON.stringify(attachments);
            appendMessage(db,run,`revision:${run.stage}:${run.generation}:${run.version}`,{role:"user",kind:"context",text:body.feedback,requestId:interviewRequestId(run),actor:who,attachments});
          }
        }
        run.actor = who; run.status = "queued"; run.reason = null; queueRun(db, run);
      }
      run = writeRun(db, run, { type: `command.${kind}`, data: { actor: who } });
      return { run };
    });
  });
  app.get(`${base}/runs/:runId/events`, async (request, reply) => {
    actor(request); const { projectId, runId } = request.params as { projectId: string; runId: string };
    getRun(db, projectId, runId);
    const cursor = Number(request.headers["last-event-id"] ?? (request.query as { after?: string }).after ?? 0);
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new HttpError(400, "Invalid event cursor.");
    if ((request.query as { format?: string }).format === "json") return { events: listEvents(db, projectId, runId, cursor) };
    reply.hijack(); reply.raw.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    let after = cursor, closed = false;
    const send = () => { if (closed) return; for (const event of listEvents(db, projectId, runId, after)) { reply.raw.write(`id: ${event.id}\nevent: harness\ndata: ${JSON.stringify(event)}\n\n`); after = event.id; } reply.raw.write(": heartbeat\n\n"); };
    send(); const timer = setInterval(send, 1000);
    const cleanup = () => { closed = true; clearInterval(timer); };
    request.raw.on("close", cleanup); reply.raw.on("close", cleanup);
  });
}
