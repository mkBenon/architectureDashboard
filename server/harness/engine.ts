import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { randomUUID } from "node:crypto";
import { createAgentRun, completeAgentRun, createChatSession, insertProposedAction, getProposedAction, rejectProposedAction, type WorkbenchDb } from "../db.js";
import { getOkfSkill } from "../okf-skills.js";
import { listRequirementRecords } from "../requirements-store.js";
import { workflowStages, interviewOutputSchema, interviewAnswers, interviewRequestId, type InterviewOutput, type HarnessRun, type Usage, type ProviderOutput } from "../../shared/harness.js";
import { getRun, writeRun, appendEvent, appendMessage, claimJob, hasLease, saveOperation, storedOperation, digest, now, terminal } from "./store.js";
import { captureManifest, prerequisiteBlockers, requireAuthor, stageKey, staleEvidence, targetDocument, artifactHash, documentApproved } from "./evidence.js";
import { validateChangeSet } from "./changeset.js";
import { HarnessBlocked, MockHarnessProvider, OpenAIHarnessProvider, type HarnessProvider } from "./provider.js";
import { runVisionImages } from "./images.js";

export type FaultPoint = "after_generation" | "after_proposal" | "after_apply" | "after_interview";
type EngineOptions = { provider?: HarnessProvider; fault?: (point: FaultPoint) => void };
function waiting(run: HarnessRun, status: HarnessRun["status"], code: string, message: string, nextAction: string) {
  run.status = status; run.reason = { code, message, nextAction }; return run;
}
async function advance(db: WorkbenchDb, projectId: string, runId: string, signal: AbortSignal, assertLease: () => void, options: EngineOptions) {
  let run = getRun(db, projectId, runId);
  const assertActive = () => { assertLease(); const live = getRun(db, projectId, runId); if (live.status === "cancelled") throw new HarnessBlocked("cancelled", "Run was cancelled."); if(signal.aborted)throw signal.reason instanceof HarnessBlocked?signal.reason:new HarnessBlocked("cancelled","Execution was aborted.");
    if (run.actor.id !== "local-pilot") { const user=db.prepare("select role from users where id=?").get(run.actor.id) as {role:string}|undefined; if(!user || user.role!==run.actor.role)throw new HarnessBlocked("authorization_required","The initiating user's role changed; an authorized specialist must resume."); }
  };
  const persist = (type: string, data?: Record<string, unknown>) => { assertLease(); if(getRun(db,projectId,runId).status==="cancelled")throw new HarnessBlocked("cancelled","Run was cancelled."); if(run.steps[run.stageIndex]?.status!=="completed")run.steps[run.stageIndex].status=run.status; Object.assign(run, writeRun(db, run, { type, data })); };
  if (terminal.has(run.status)) return "end";
  // A process may die after saving a human boundary but before checkpointing it.
  // Recover that checkpoint without repeating generation or retrying a failure.
  if (["waiting_input", "waiting_review", "waiting_approval", "blocked"].includes(run.status)) return "wait";
  assertActive();
  // Replaying a node after a crash must reuse its committed output and proposal.
  if (run.proposalId) {
    const action = getProposedAction(db, run.proposalId);
    if (action.status === "pending") {
      const changed=staleEvidence(db,run,true);
      if(changed.length){waiting(run,"blocked","stale_inputs",`Pinned inputs changed: ${changed.join(", ")}`,"Rebase explicitly into a successor task.");persist("run.blocked");return "wait";}
      if (run.status !== "waiting_review") { waiting(run, "waiting_review", "review_required", "Artifact changes await human review and Apply.", "Review the change set."); persist("run.waiting"); } return "wait";
    }
    if (action.status === "rejected") {
      const changed = staleEvidence(db, run, true);
      if (changed.length) { waiting(run, "blocked", "stale_inputs", `Pinned inputs changed: ${changed.join(", ")}`, "Rebase explicitly before revising this proposal."); persist("run.blocked"); return "wait"; }
      if (!run.feedback.trim()) { waiting(run, "waiting_review", "revision_requested", "The proposal was rejected; it is not complete.", "Provide revision feedback and resume, or cancel."); persist("run.waiting"); return "wait"; }
      run.proposalId = null; run.outputHash = null; run.manifest = null; run.generation += 1;
    } else {
      options.fault?.("after_apply");
      const changed = staleEvidence(db, run);
      if (changed.length || (run.appliedHash && artifactHash(db, run) !== run.appliedHash)) { waiting(run, "blocked", "stale_inputs", `Artifact or source revisions changed: ${changed.join(", ") || "applied artifact"}.`, "Rebase into a successor run; historical decisions remain intact."); persist("run.blocked"); return "wait"; }
      const approved = run.stage === "qa-assurance"
        ? Boolean(db.prepare("select id from harness_reviews where run_id=? and output_hash=?").get(run.id, run.appliedHash))
        : documentApproved(db, run.projectId, run.stage) && listRequirementRecords(db, run.projectId).filter(r => run.stage === "brs" ? r.kind === "business" : run.stage === "frs" ? r.kind !== "business" : false).every(r => r.status === "approved");
      if (!approved) { waiting(run, "waiting_approval", "human_approval", run.stage === "qa-assurance" ? "QA design acceptance is pending. This is not execution sign-off." : "Current artifact gate and lead approvals are pending.", "Record the existing artifact approvals, or QA design acceptance, then resume."); persist("run.waiting"); return "wait"; }
      run.steps[run.stageIndex] = { stage: run.stage, status: "completed", proposalId: run.proposalId, outputHash: run.appliedHash ?? undefined };
      if (run.stageIndex + 1 === workflowStages[run.workflowId].length) { run.status = "completed"; run.reason = null; run.completedAt = now(); persist("run.completed", { steps: run.steps }); return "end"; }
      run.stageIndex++; run.stage = workflowStages[run.workflowId][run.stageIndex]; run.manifest = null; run.proposalId = null; run.outputHash = null; run.appliedHash = null; run.feedback = ""; run.generation = 0;
      if (run.interactionMode === "guided_interview") { run.phase = "interviewing"; run.recap = null; }
      persist("stage.advanced", { stage: run.stage });
    }
  }
  try { requireAuthor(run, run.actor.role); } catch (error) { waiting(run, "blocked", "authorization_required", (error as Error).message, "An authorized stage specialist must resume this task."); persist("run.blocked"); return "wait"; }
  const prereqs = prerequisiteBlockers(db, run);
  if (prereqs.length) { waiting(run, "blocked", "prerequisites", prereqs.join(" "), "Complete standards setup and upstream approvals, then resume."); persist("run.blocked"); return "wait"; }
  if (run.manifest) {
    const changed = staleEvidence(db, run, true, run.refreshEvidence);
    for (const skill of run.manifest.skills) { try { if ((await getOkfSkill(skill.id))?.contentDigest !== skill.digest) changed.push(skill.id); } catch { changed.push(skill.id); } }
    if (changed.length) { waiting(run, "blocked", "stale_inputs", `Pinned inputs changed: ${changed.join(", ")}`, "Rebase explicitly into a successor run."); persist("run.blocked"); return "wait"; }
  }
  if (!run.manifest || run.refreshEvidence) {
    run.manifest = await captureManifest(db, run);
    run.refreshEvidence = false;
    db.transaction(() => { saveOperation(db, run.id, `evidence:capture:${run.stage}:${run.generation}`, run.manifest); persist("evidence.captured", { hash: run.manifest!.hash, evidence: run.manifest!.sources.map(({ id, label, hash }) => ({ id, label, hash })) }); })();
  }
  run.status = "running"; run.reason = null; run.questions = []; run.steps[run.stageIndex] = { stage: run.stage, status: "running" }; persist("stage.started", { stage: run.stage });
  run.usage[run.stage] ??= { modelCalls: 0, toolCalls: 0, tokens: 0, activeMs: 0, repairs: 0, unknownUsage: false };
  let heartbeatAt = Date.now();
  const charge = (patch: Partial<Usage>) => {
    assertActive(); const usage = run.usage[run.stage];
    for (const key of ["modelCalls", "toolCalls", "tokens", "activeMs", "repairs"] as const) usage[key] += patch[key] ?? 0;
    if (patch.unknownUsage !== undefined) usage.unknownUsage = patch.unknownUsage;
    persist("usage.updated", { stage: run.stage, usage });
    if (usage.modelCalls > run.limits.modelCalls || usage.toolCalls > run.limits.toolCalls || usage.tokens > run.limits.tokens || usage.activeMs > run.limits.activeMs || usage.repairs > run.limits.repairs) throw new HarnessBlocked("budget_exhausted", "A pinned stage execution budget was exhausted; resume does not reset it.");
  };
  const heartbeat = setInterval(() => { try { const time = Date.now(); charge({ activeMs: time - heartbeatAt }); heartbeatAt = time; } catch { /* The worker cancellation signal handles terminal/lease changes. */ } }, 5000);
  const provider = options.provider ?? (run.provider === "mock" ? new MockHarnessProvider() : new OpenAIHarnessProvider());
  const modelRun = createAgentRun(db, { projectId, prompt: run.objective, runtime: `harness:${run.provider}`, skillId: run.manifest.skillId, stageKey: stageKey(run.stage), agentKind: "stage_specialist" });
  try {
    for (;;) {
      const op = `generation:${run.stage}:${run.generation}`;
      const interviewing = run.interactionMode === "guided_interview" && run.phase !== "drafting";
      let generated = storedOperation<{ output: ProviderOutput | InterviewOutput; consulted: string[]; retrievals?: NonNullable<HarnessRun["manifest"]>["retrievals"] }>(db, run.id, op);
      if (!generated) {
        const context = { signal, assertActive, charge, images:runVisionImages(db,run), event: (type: string, data: Record<string, unknown>) => { assertActive(); appendEvent(db, run, type, data); },
          cached: (key: string) => storedOperation(db, run.id, `${op}:${key}`), remember: (key: string, result: unknown) => { assertActive(); saveOperation(db, run.id, `${op}:${key}`, result); } };
        if (interviewing && !provider.interview) throw new HarnessBlocked("invalid_output", "This provider does not support guided interviews.");
        const output = interviewing ? interviewOutputSchema.parse(await provider.interview!(run, context)) : await provider.generate(run, context);
        charge({ activeMs: Date.now() - heartbeatAt }); heartbeatAt = Date.now();
        generated = { output, consulted: run.manifest!.sources.filter(s => s.consulted).map(s => s.id), retrievals: run.manifest!.retrievals };
        assertActive(); saveOperation(db, run.id, op, generated);
        options.fault?.("after_generation");
      }
      for (const source of run.manifest!.sources) source.consulted = generated.consulted.includes(source.id);
      run.manifest!.retrievals = generated.retrievals;
      saveOperation(db, run.id, `evidence:consulted:${run.stage}:${run.generation}`, run.manifest);
      const output = generated.output;
      const changed = staleEvidence(db, run, true);
      if (changed.length) throw new HarnessBlocked("stale_inputs", `Pinned evidence changed during generation: ${changed.join(", ")}. Rebase explicitly.`);
      const publishInterview = (turn: InterviewOutput) => {
        const parsed = interviewOutputSchema.parse(turn);
        const answers = interviewAnswers(run);
        const previous = parsed.question && answers.find(answer => answer.questionId === parsed.question!.id && answer.stage === run.stage);
        const hasNewContext = previous && Object.keys(run.inputs).some(key => key.startsWith(`context:${run.stage}:`) && Number(key.split(":")[2]) > Number(previous.key.split(":")[2]));
        if (previous && !hasNewContext) throw new HarnessBlocked("invalid_output", "The specialist repeated an answered or deferred topic. Retry explicitly with corrected interview context.");
        const unknowns = answers.filter(answer => answer.disposition === "unknown");
        run.questions = parsed.question ? [parsed.question] : [];
        run.phase = parsed.question ? "interviewing" : "recap";
        run.recap = parsed.recap ? {
          facts: parsed.recap.facts,
          unknowns: [...new Set([...parsed.recap.unknowns, ...unknowns.map(answer => answer.question)])],
          blockers: [...new Set([...parsed.recap.blockers, ...unknowns.filter(answer => answer.blocking).map(answer => answer.question)])],
        } : null;
        const body = parsed.question?.question ?? `Interview recap\n${run.recap!.facts.map(fact => `• ${fact}`).join("\n")}\nUnknowns: ${run.recap!.unknowns.join("; ") || "None"}\nDrafting blockers: ${run.recap!.blockers.join("; ") || "None"}`;
        waiting(run, "waiting_input", parsed.question ? "interview_question" : run.recap!.blockers.length ? "interview_blocked" : "interview_recap", parsed.question ? "The specialist has a question for you." : "Review the captured facts before preparing a draft.", parsed.question ? "Reply in the task conversation, or record that you do not know yet." : "Add corrections or choose Prepare draft when there are no drafting blockers.");
        assertActive();
        db.transaction(() => {
          appendMessage(db, run, `${op}:interview`, { role: "assistant", kind: parsed.question ? "question" : "recap", text: body, requestId: interviewRequestId(run), actor: { id: `harness:${run.provider}`, role: "stage_specialist", name: "Stage specialist" } });
          persist("interview.waiting", { phase: run.phase, requestId: interviewRequestId(run) });
        })();
        options.fault?.("after_interview");
      };
      if (interviewing) { publishInterview(interviewOutputSchema.parse(output)); break; }
      if ("kind" in output) throw new HarnessBlocked("invalid_output", "An interview response cannot be used as an artifact draft.");
      if (output.questions.length) {
        if (run.interactionMode === "guided_interview") {
          publishInterview({ kind: "question", question: { ...output.questions[0], blocking: true }, recap: null }); break;
        }
        run.questions = output.questions; waiting(run, "waiting_input", "missing_facts", "The specialist needs verified facts to continue.", "Answer the identified questions."); persist("run.waiting"); break;
      }
      if (run.interactionMode === "guided_interview" && output.changeSet) output.changeSet.gaps = [...new Set([...output.changeSet.gaps, ...(run.recap?.unknowns ?? [])])].slice(0, 100);
      persist("validation.started", { stage: run.stage });
      run.validation = validateChangeSet(db, run, output.changeSet);
      if (!run.validation.pass) {
        if (run.usage[run.stage].repairs >= run.limits.repairs) { waiting(run, "failed", "validation_failed", run.validation.errors.join(" "), "Review validation failures and rebase or retry with corrected inputs."); persist("run.failed"); break; }
        charge({ repairs: 1 }); run.feedback = run.validation.errors.join("\n"); run.generation++; persist("validation.repair", { errors: run.validation.errors }); continue;
      }
      assertActive();
      db.transaction(() => {
        const proposalOp = `proposal:${run.stage}:${run.generation}`;
        let result = storedOperation<{ id: string }>(db, run.id, proposalOp);
        if (!result) {
          const session = createChatSession(db, { projectId, stageKey: stageKey(run.stage), documentId: run.manifest!.documentId });
          const action = insertProposedAction(db, { projectId, sessionId: String(session.id), type: "apply_artifact_change_set", title: `${run.provider === "mock" ? "[MOCK] " : ""}${run.stage} artifact change set`, rationale: output.changeSet!.summary,
            payload: { documentId: run.manifest!.documentId, artifactChangeSet: output.changeSet!, harnessSource: { runId: run.id, stage: run.stage, manifestHash: run.manifest!.hash, outputHash: digest(output.changeSet) } } });
          result = { id: action.id }; saveOperation(db, run.id, proposalOp, result);
        }
        run.proposalId = result.id; run.outputHash = digest(output.changeSet);
        if (run.interactionMode === "guided_interview") appendMessage(db, run, `${op}:proposal`, { role: "assistant", kind: "proposal", text: "Your draft is ready for review. Review the proposed changes before choosing Apply.", requestId: interviewRequestId(run), actor: { id: `harness:${run.provider}`, role: "stage_specialist", name: "Stage specialist" } });
        waiting(run, "waiting_review", "review_required", "Validated changes are ready for human review. Nothing has been applied.", "Inspect evidence and changes, then Apply or reject with feedback."); persist("proposal.created", { actionId: result.id });
      })();
      options.fault?.("after_proposal"); break;
    }
    completeAgentRun(db, modelRun.id, { runtime: `harness:${run.provider}`, model: run.model, status: "completed", source: run.provider, trace: { harnessRunId: run.id, validation: run.validation, usage: run.usage[run.stage] } });
  } catch (error) {
    completeAgentRun(db, modelRun.id, { status: "failed", source: run.provider, trace: { harnessRunId: run.id, error: (error as Error).message } });
    if ((error as { simulatedCrash?: boolean }).simulatedCrash) throw error;
    assertLease();
    if(getRun(db,projectId,runId).status==="cancelled")return "end";
    if (run.proposalId) return "wait";
    const failure = signal.aborted && signal.reason instanceof HarnessBlocked ? signal.reason : error;
    const code = failure instanceof HarnessBlocked ? failure.code : "provider_unavailable";
    waiting(run, "blocked", code, failure instanceof HarnessBlocked ? failure.message : "The provider failed or returned invalid output. Progress is saved; no fallback was used.", code === "budget_exhausted" ? "Review the scope and limits, then create an explicit successor; resume never resets this budget." : "Inspect the recorded failure and retry, or rebase if inputs changed."); persist("run.blocked");
  } finally { clearInterval(heartbeat); }
  return "wait";
}

export function createHarnessGraph(db: WorkbenchDb, signal: AbortSignal, assertLease: () => void, options: EngineOptions = {}) {
  const State = Annotation.Root({ projectId: Annotation<string>(), runId: Annotation<string>(), route: Annotation<string>() });
  return new StateGraph(State)
    .addNode("advance", async state => ({ route: await advance(db, state.projectId, state.runId, signal, assertLease, options) }))
    .addNode("human_boundary", state => { interrupt({ runId: state.runId, status: getRun(db, state.projectId, state.runId).status }); return {}; })
    .addEdge(START, "advance").addConditionalEdges("advance", state => state.route === "end" ? END : "human_boundary")
    .addEdge("human_boundary", "advance").compile({ checkpointer: new SqliteSaver(db) });
}
export async function workOnce(db: WorkbenchDb, options: EngineOptions & { owner?: string } = {}) {
  const owner = options.owner ?? randomUUID(), job = claimJob(db, owner);
  if (!job) return false;
  const controller = new AbortController(); let activeAt = Date.now();
  const assertLease = () => { if (!hasLease(db, job.runId, owner, job.fence)) throw new HarnessBlocked("lease_lost", "Worker lease was lost."); };
  const leaseTimer = setInterval(() => {
    const run = getRun(db, job.projectId, job.runId);
    if (run.status === "cancelled" || !hasLease(db, job.runId, owner, job.fence)) { controller.abort(new HarnessBlocked("cancelled","Run cancelled or worker lease lost.")); return; }
    if(Date.now()-activeAt>run.limits.activeMs || (run.usage[run.stage]?.activeMs??0)>run.limits.activeMs){controller.abort(new HarnessBlocked("budget_exhausted","The active execution budget was exhausted."));return;}
    db.prepare("update harness_jobs set lease_until=? where run_id=? and lease_owner=? and fence=?").run(Date.now()+30000, job.runId, owner, job.fence);
  }, 5000);
  try {
    let run = getRun(db, job.projectId, job.runId);
    if (run.status === "queued") { run.status = "running"; run = writeRun(db, run, { type: "run.started" }); }
    const graph = createHarnessGraph(db, controller.signal, assertLease, options);
    const config = { configurable: { thread_id: run.id }, durability: "sync" as const, recursionLimit: 200 };
    const state = await graph.getState(config);
    const input = state.next.includes("human_boundary") ? new Command<unknown, { projectId?: string; runId?: string; route?: string }, "advance" | "human_boundary" | "__start__">({ resume: { command: "continue" } }) : state.values && Object.keys(state.values).length ? null : { projectId: run.projectId, runId: run.id, route: "" };
    await graph.invoke(input, config);
    assertLease();
    // A human can resume immediately after the boundary is visible, before its
    // checkpoint finishes. Preserve that queued command instead of deleting it.
    if(getRun(db,run.projectId,run.id).status==="queued")db.prepare("update harness_jobs set lease_owner=null,lease_until=null where run_id=? and lease_owner=? and fence=?").run(run.id,owner,job.fence);
    else db.prepare("delete from harness_jobs where run_id=? and lease_owner=? and fence=?").run(run.id, owner, job.fence);
    return true;
  } catch(error) {
    if((error as {simulatedCrash?:boolean}).simulatedCrash)throw error;
    if(hasLease(db,job.runId,owner,job.fence)) {
      const current=getRun(db,job.projectId,job.runId);
      if(current.status!=="cancelled"&&!terminal.has(current.status)) {
        waiting(current,"blocked",error instanceof HarnessBlocked ? error.code : "execution_error",error instanceof HarnessBlocked ? error.message : "Execution stopped before its next durable boundary. Existing artifacts and committed progress are preserved.","Inspect the failure, correct prerequisites and resume with an authorized specialist.");
        writeRun(db,current,{type:"execution.error",data:{errorType:(error as Error).name}});
      }
      db.prepare("delete from harness_jobs where run_id=? and lease_owner=? and fence=?").run(job.runId,owner,job.fence);
    }
    return true;
  } finally { clearInterval(leaseTimer); }
}
