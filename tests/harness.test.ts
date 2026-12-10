import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import Fastify from "fastify";
import OpenAI from "openai";
import { createDatabase, closeDatabase, createProject, getSection, listDocuments, applyProposedAction, getProposedAction, patchSection, createApproval, setSectionStatus, rejectProposedAction } from "../server/db.js";
import { approveRequirement } from "../server/requirements-service.js";
import { listRequirementRecords } from "../server/requirements-store.js";
import { artifactHash, documentApproved } from "../server/harness/evidence.js";
import { importTemplatePack, decideTemplate } from "../server/template-library.js";
import { draftStandardsPolicy, approveStandardsPolicy, defaultPolicy } from "../server/standards-policies.js";
import { ensureHarnessStorage, createTask, getRun, writeRun, queueRun, command, claimJob, listEvents, listMessages } from "../server/harness/store.js";
import { workOnce } from "../server/harness/engine.js";
import { registerHarnessRoutes } from "../server/harness/routes.js";
import { MockHarnessProvider, OpenAIHarnessProvider, requestTokenAllowance } from "../server/harness/provider.js";
import { executeHarnessTool } from "../server/harness/tools.js";
import { validateChangeSet } from "../server/harness/changeset.js";
import { providerOutputSchema, interviewOutputSchema, interviewAnswers, type HarnessRun } from "../shared/harness.js";

function fixture(t: TestContext, baseline = true) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kente-harness-"));
  const db = createDatabase(`file:${path.join(directory, "workbench.sqlite")}`); ensureHarnessStorage(db);
  t.after(() => { try { closeDatabase(db); } catch {} rmSync(directory, { recursive: true, force: true }); });
  const projectId = String(createProject(db, "Harness test").id);
  if (baseline) { for (const template of importTemplatePack(db)) decideTemplate(db, template.id, "approved"); const policies = draftStandardsPolicy(db, defaultPolicy, 0); approveStandardsPolicy(db, policies[0].version); }
  const run = createTask(db, projectId, { workflowId: "prepare_brs", objective: "Prepare requirements from the supplied workshop facts", facts: "Customers see the full bundle price before they confirm a purchase.", actor: { id: "local-pilot", name: "Test operator", role: "Admin" }, provider: "mock", model: "mock" });
  return { db, projectId, run, directory };
}
function answer(db: ReturnType<typeof createDatabase>, run: HarnessRun, answers: Record<string,string>) {
  run.inputs = { ...run.inputs, ...answers }; run.generation++; run.manifest = null; run.status = "queued"; run.questions=[]; const next = writeRun(db, run); queueRun(db, next); return next;
}
function guidedFixture(t: TestContext, facts: string | undefined = "Customers see the complete price before confirming a purchase.", workflowId: HarnessRun["workflowId"] = "prepare_brs") {
  const f = fixture(t);
  f.db.prepare("delete from harness_jobs where run_id=?").run(f.run.id);
  const run = createTask(f.db, f.projectId, {workflowId,objective:"Gather facts for a governed requirements draft",facts,actor:f.run.actor,provider:"mock",model:"mock",interactionMode:"guided_interview"});
  const old = process.env.HARNESS_ENABLED; process.env.HARNESS_ENABLED = "true";
  t.after(() => {if (old === undefined) delete process.env.HARNESS_ENABLED; else process.env.HARNESS_ENABLED = old;});
  const app = Fastify(); registerHarnessRoutes(app,f.db); t.after(() => app.close());
  const url = `/api/projects/${f.projectId}/harness/runs/${run.id}`;
  const post = (kind:string, data:Record<string,unknown> = {}, key = crypto.randomUUID()) => {
    const current = getRun(f.db,f.projectId,run.id);
    return app.inject({method:"POST",url:`${url}/${kind}`,headers:{"x-workbench-role":"Admin","idempotency-key":key},payload:{expectedRunVersion:current.version,requestId:`${current.stage}:${current.generation}`,...data}});
  };
  return {...f,run,app,url,post,current:() => getRun(f.db,f.projectId,run.id)};
}
async function prepared(t: TestContext) {
  const f = fixture(t); await workOnce(f.db); let run = getRun(f.db, f.projectId, f.run.id);
  assert.equal(run.status, "waiting_input"); answer(f.db, run, { owner: "Business owner" }); await workOnce(f.db);
  run = getRun(f.db, f.projectId, run.id); assert.equal(run.status, "waiting_review", JSON.stringify(run.reason)); return { ...f, run };
}

test("guided interviews collect one answer at a time and require recap confirmation before proposing changes", async t => {
  const f = guidedFixture(t); await workOnce(f.db);
  let run = f.current(); assert.equal(run.phase,"interviewing");assert.equal(run.questions.length,1);assert.equal(run.questions[0].id,"owner");
  assert.equal((await f.post("resume")).statusCode,409);
  assert.equal((await f.post("input",{answers:{owner:"Owner"}})).statusCode,409);
  assert.equal((await f.post("prepare-draft")).statusCode,409);
  assert.equal((await f.post("conversation",{message:"Prepare customer reports — the Digital Business Team owns them."})).statusCode,200);
  await workOnce(f.db);run=f.current();assert.equal(run.questions[0].id,"success_signal");
  assert.equal((await f.post("conversation",{disposition:"unknown"})).statusCode,200);
  await workOnce(f.db);run=f.current();assert.equal(run.phase,"recap");assert.equal(run.status,"waiting_input");assert.equal(run.proposalId,null);assert.equal(run.recap!.blockers.length,0);assert.ok(run.recap!.unknowns.length);
  assert.equal(listRequirementRecords(f.db,f.projectId).length,0);
  const usage = run.usage.brs.modelCalls;
  assert.equal(await workOnce(f.db),false);assert.equal(f.current().usage.brs.modelCalls,usage);
  const confirmed = await f.post("prepare-draft");assert.equal(confirmed.statusCode,200,confirmed.body);
  await workOnce(f.db);run=f.current();assert.equal(run.phase,"drafting");assert.equal(run.status,"waiting_review");assert.ok(run.proposalId);
  const set=getProposedAction(f.db,run.proposalId!).payload.artifactChangeSet!;
  assert.ok(set.gaps.some(gap => /measure/.test(gap)));assert.equal(listRequirementRecords(f.db,f.projectId).length,0);
  const conversation=await f.app.inject({url:`${f.url}/conversation`,headers:{"x-workbench-role":"Admin"}});
  assert.equal(conversation.statusCode,200);assert.equal(conversation.json().messages.length,7);
  assert.equal(f.db.prepare("select count(*) as n from chat_messages").get()?.n,0);
});

test("blocking unknowns are retained, never re-asked, and explicit corrections supersede immutable answers", async t => {
  const f=guidedFixture(t);await workOnce(f.db);
  await f.post("conversation",{message:"I don't know yet"});await workOnce(f.db);
  await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);
  let run=f.current();assert.equal(run.phase,"recap");assert.ok(run.recap!.blockers.some(blocker=>/owner/.test(blocker)));
  assert.equal((await f.post("prepare-draft")).statusCode,409);
  const original=interviewAnswers(run).find(answer=>answer.questionId==="owner")!;
  assert.equal(original.disposition,"unknown");
  await f.post("conversation",{message:"Digital Business Team",supersedes:original.key});await workOnce(f.db);
  run=f.current();assert.equal(run.phase,"recap");assert.equal(run.recap!.blockers.length,0);
  assert.equal(run.inputs[original.key],JSON.stringify((({key,...rest})=>rest)(original)));
  assert.equal(interviewAnswers(run).filter(answer=>answer.questionId==="owner").length,1);
  assert.equal(interviewAnswers(run).find(answer=>answer.questionId==="owner")!.answer,"Digital Business Team");
  assert.ok(run.manifest!.sources.some(source=>source.kind==="input" && source.key===original.key));
  assert.ok(listMessages(f.db,f.projectId,run.id).some(message=>message.supersedes===original.key));
});

test("conversation commands are atomic, idempotent, versioned and scoped to the current request and actor", async t => {
  const f=guidedFixture(t);await workOnce(f.db);const run=f.current();
  const payload={expectedRunVersion:run.version,requestId:`brs:${run.generation}`,message:"Owner"};
  const headers={"x-workbench-role":"Admin","idempotency-key":"answer-once"};
  const send=()=>f.app.inject({method:"POST",url:`${f.url}/conversation`,headers,payload});
  const first=await send(), repeated=await send();assert.equal(first.statusCode,200,first.body);assert.equal(repeated.body,first.body);
  assert.equal(listMessages(f.db,f.projectId,run.id).filter(message=>message.role==="user").length,1);
  await workOnce(f.db);
  assert.equal((await f.post("conversation",{message:"stale",requestId:"brs:0"})).statusCode,409);
  assert.equal((await f.app.inject({method:"POST",url:`${f.url}/conversation`,headers:{"x-workbench-role":"Architecture Lead","idempotency-key":"forbidden"},payload:{...payload,expectedRunVersion:f.current().version,requestId:`brs:${f.current().generation}`}})).statusCode,403);
  const other=String(createProject(f.db,"Other conversation project").id);
  assert.equal((await f.app.inject({url:`/api/projects/${other}/harness/runs/${run.id}/conversation`,headers})).statusCode,404);
  f.db.exec("create trigger fail_interview_command before insert on harness_events when new.type='command.conversation' begin select raise(abort,'injected reply failure'); end");
  const before=f.current(),count=listMessages(f.db,f.projectId,run.id).length;
  assert.equal((await f.post("conversation",{message:"A measured success signal"})).statusCode,500);
  assert.deepEqual(f.current(),before);assert.equal(listMessages(f.db,f.projectId,run.id).length,count);
});

test("changed evidence and cancellation prevent a pending interview reply from being recorded", async t => {
  const f=guidedFixture(t);await workOnce(f.db);const run=f.current();
  const document=listDocuments(f.db,f.projectId).find(doc=>doc.id.endsWith("brs"))!;
  patchSection(f.db,document.id,document.sections[0].id,["Human changed the source while waiting."],"Admin");
  assert.equal((await f.post("conversation",{message:"Owner"})).statusCode,200);
  assert.equal(f.current().reason?.code,"stale_inputs");assert.equal(listMessages(f.db,f.projectId,run.id).filter(message=>message.role==="user").length,0);
  const cancel=await f.app.inject({method:"POST",url:`${f.url}/cancel`,headers:{"x-workbench-role":"Admin","idempotency-key":"cancel-interview"},payload:{expectedRunVersion:f.current().version}});assert.equal(cancel.statusCode,200);
  assert.equal((await f.post("conversation",{message:"late answer"})).statusCode,409);
});

for (const boundary of ["reply", "confirmation"] as const) test(`evidence changed after ${boundary} is accepted still blocks the next worker turn`, async t => {
  const f=guidedFixture(t);await workOnce(f.db);
  if (boundary === "reply") await f.post("conversation",{message:"Owner"});
  else {
    await f.post("conversation",{message:"Owner"});await workOnce(f.db);await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);
    await f.post("prepare-draft");
  }
  const doc=listDocuments(f.db,f.projectId).find(document=>document.id.endsWith("brs"))!;
  patchSection(f.db,doc.id,doc.sections[0].id,["Changed after the command, before worker execution."],"Admin");
  await workOnce(f.db);assert.equal(f.current().reason?.code,"stale_inputs");assert.equal(f.current().proposalId,null);
});

for (const point of ["after_generation","after_interview"] as const) test(`guided interview recovers actual worker termination ${point} without duplicating assistant messages`, async t => {
  const f=guidedFixture(t);
  const child=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",`
    import {createDatabase} from "./server/db.ts";
    import {workOnce} from "./server/harness/engine.ts";
    const db=createDatabase(process.argv[1]);
    await workOnce(db,{fault:point=>{if(point===process.argv[2])process.exit(89);}});
  `,`file:${path.join(f.directory,"workbench.sqlite")}`,point],{cwd:process.cwd(),encoding:"utf8",timeout:20000});
  assert.equal(child.status,89,child.stderr);
  f.db.prepare("update harness_jobs set lease_until=0").run();
  await workOnce(f.db);assert.equal(f.current().usage.brs.modelCalls,1);assert.equal(f.current().status,"waiting_input");
  assert.equal(listMessages(f.db,f.projectId,f.run.id).filter(message=>message.kind==="question").length,1);
});

test("interview budgets accumulate across replies and exhaustion cannot create a draft", async t => {
  const f=guidedFixture(t);const initial=f.current();initial.limits.modelCalls=1;writeRun(f.db,initial);
  await workOnce(f.db);await f.post("conversation",{message:"Owner"});await workOnce(f.db);
  assert.equal(f.current().reason?.code,"budget_exhausted");assert.equal(f.current().proposalId,null);assert.equal(f.current().usage.brs.modelCalls,2);
  assert.equal((await f.post("prepare-draft")).statusCode,409);
});

test("successor interviews preserve inherited answers when a user corrects a predecessor topic", async t => {
  const f=guidedFixture(t);await workOnce(f.db);await f.post("conversation",{message:"Original owner"});await workOnce(f.db);await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);
  let original=f.current();const inherited=interviewAnswers(original).find(answer=>answer.questionId==="owner")!;
  original.status="blocked";original.reason={code:"budget_exhausted",message:"Synthetic budget boundary",nextAction:"Rebase"};original=writeRun(f.db,original);
  const response=await f.app.inject({method:"POST",url:`/api/projects/${f.projectId}/harness/tasks`,headers:{"x-workbench-role":"Admin","idempotency-key":"successor-interview"},payload:{workflowId:original.workflowId,objective:original.objective,successorOf:original.id,expectedRunVersion:original.version}});
  assert.equal(response.statusCode,202,response.body);const id=response.json().run.id;
  await workOnce(f.db,{provider:new MockHarnessProvider()});let successor=getRun(f.db,f.projectId,id);
  assert.equal(successor.phase,"recap");assert.equal(successor.interactionMode,"guided_interview");
  const corrected=await f.app.inject({method:"POST",url:`/api/projects/${f.projectId}/harness/runs/${id}/conversation`,headers:{"x-workbench-role":"Admin","idempotency-key":"correct-successor"},payload:{expectedRunVersion:successor.version,requestId:`${successor.stage}:${successor.generation}`,supersedes:inherited.key,message:"Corrected owner"}});
  assert.equal(corrected.statusCode,200,corrected.body);successor=getRun(f.db,f.projectId,id);
  assert.equal(successor.inputs[inherited.key],original.inputs[inherited.key]);
  assert.equal(interviewAnswers(successor).find(answer=>answer.questionId==="owner")!.answer,"Corrected owner");
  assert.equal(listMessages(f.db,f.projectId,original.id).filter(message=>message.kind==="answer").length,2);
});

test("new context can revisit a deferred topic and its new answer supersedes the original", async t => {
  const f=guidedFixture(t);await workOnce(f.db);await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);
  const deferred=interviewAnswers(f.current()).find(answer=>answer.questionId==="owner")!;
  await f.post("conversation",{message:"The workshop has new ownership information; please ask about it again."});
  const mock=new MockHarnessProvider();
  await workOnce(f.db,{provider:{name:"mock",generate:mock.generate.bind(mock),interview:async(_run,context)=>{context.charge({modelCalls:1});return {kind:"question",question:{id:"owner",question:"Which team is now accountable?",blocking:true},recap:null};}}});
  assert.equal(f.current().phase,"interviewing");
  await f.post("conversation",{message:"Digital Business Team"});await workOnce(f.db);
  assert.equal(f.current().phase,"recap");assert.equal(f.current().recap!.blockers.length,0);
  assert.equal(interviewAnswers(f.current()).find(answer=>answer.questionId==="owner")!.supersedes,deferred.key);
  assert.equal(interviewAnswers(f.current()).filter(answer=>answer.questionId==="owner").length,1);
});

test("strict interview outputs exclude multiple questions, proposals and ambiguous outcomes", () => {
  assert.equal(interviewOutputSchema.safeParse({kind:"question",question:{id:"owner",question:"Who owns this?",blocking:true},recap:null}).success,true);
  assert.equal(interviewOutputSchema.safeParse({kind:"question",question:null,recap:null}).success,false);
  assert.equal(interviewOutputSchema.safeParse({kind:"recap",question:null,recap:{facts:[],unknowns:[],blockers:[]},changeSet:{}}).success,false);
  assert.equal(interviewOutputSchema.safeParse({kind:"question",question:[{id:"q1",question:"One?",blocking:true},{id:"q2",question:"Two?",blocking:true}],recap:null}).success,false);
});

test("each guided SDLC stage interviews and confirms its recap after the preceding human gate", async t => {
  const f=guidedFixture(t,"The complete bundle price is displayed before confirmation.","guided_sdlc");
  const replies:Record<string,string>={owner:"Business owner",success_signal:"Every checkout shows a full price",given:"an eligible customer",when:"a bundle is selected",then:"the full price is displayed"};
  for (const stage of ["brs","frs","hla-pack","qa-assurance"]) {
    await workOnce(f.db);let run=f.current();assert.equal(run.stage,stage);
    while (run.questions.length) {const reply=await f.post("conversation",{message:replies[run.questions[0].id]});assert.equal(reply.statusCode,200,reply.body);await workOnce(f.db);run=f.current();}
    assert.equal(run.phase,"recap");assert.equal(run.proposalId,null);
    assert.equal((await f.post("prepare-draft")).statusCode,200);await workOnce(f.db);run=f.current();
    assert.equal(run.status,"waiting_review",JSON.stringify(run.validation));
    applyProposedAction(f.db,run.proposalId!,"Admin");
    if (stage !== "qa-assurance") {approveFixtureArtifact(f.db,f.projectId,stage);assert.equal((await f.post("resume")).statusCode,200);}
    else assert.equal((await f.post("accept-qa-design",{rationale:"Synthetic human design review"})).statusCode,200);
  }
  await workOnce(f.db);assert.equal(f.current().status,"completed");
  assert.deepEqual(new Set(listMessages(f.db,f.projectId,f.run.id).filter(message=>message.kind==="recap").map(message=>message.stage)),new Set(["brs","frs","hla-pack","qa-assurance"]));
  assert.equal(f.db.prepare("select count(*) as n from test_runs where project_id=?").get(f.projectId)?.n,0);
});

test("new drafting blockers return to one question and require a fresh recap confirmation", async t => {
  const f=guidedFixture(t);await workOnce(f.db);await f.post("conversation",{message:"Owner"});await workOnce(f.db);await f.post("conversation",{disposition:"unknown"});await workOnce(f.db);
  await f.post("prepare-draft");
  const mock=new MockHarnessProvider();
  await workOnce(f.db,{provider:{name:"mock",interview:mock.interview.bind(mock),generate:async()=>({questions:[{id:"authority",question:"Which policy owns the exception?"},{id:"other",question:"Another blocker?"}],changeSet:null})}});
  assert.equal(f.current().phase,"interviewing");assert.equal(f.current().questions.length,1);assert.equal(f.current().proposalId,null);
  await f.post("conversation",{message:"Policy P-001"});await workOnce(f.db);
  assert.equal(f.current().phase,"recap");assert.equal(f.current().proposalId,null);assert.equal((await f.post("resume")).statusCode,409);
});

test("OpenAI interviews use a separate strict contract and include effective answers and stage evidence", async t => {
  const f=guidedFixture(t);await workOnce(f.db);await f.post("conversation",{message:"Owner"});
  let sent:Record<string,any>={};let calls=0;
  const client=new OpenAI({apiKey:"test-only",fetch:async(_url,init)=>{calls++;sent=JSON.parse(String(init?.body));return new Response(JSON.stringify({id:"interview-response",object:"response",status:"completed",output:[{id:"message",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify({kind:"recap",question:null,recap:{facts:["Owner"],unknowns:[],blockers:[]}}),annotations:[]}]}],usage:{total_tokens:100}}),{headers:{"content-type":"application/json"}});}});
  await workOnce(f.db,{provider:new OpenAIHarnessProvider(client)});
  assert.equal(calls,1);assert.equal(sent.text.format.name,"harness_interview");assert.equal(sent.store,false);
  assert.equal(sent.text.format.schema.properties.changeSet,undefined);
  const input=JSON.parse(sent.input.find((item:{role:string})=>item.role==="user").content);
  assert.equal(input.effectiveAnswers[0].answer,"Owner");assert.ok(input.evidence.some((source:{kind:string})=>source.kind==="input"));
  assert.equal(f.current().phase,"recap");assert.equal(f.current().proposalId,null);
});

test("interviews retrieve omitted pinned evidence through scoped tools and replay cached responses", async t => {
  const f=guidedFixture(t);await workOnce(f.db);const run=f.current();
  run.manifest!.sources.push({id:"upload:large-reference",kind:"upload",key:"synthetic-reference",label:"Pricing reference",hash:"synthetic",consulted:false,content:"Authoritative pricing facts ".repeat(3000)});
  let requests=0;const cache=new Map<string,unknown>();const charges:Array<Record<string,unknown>>=[];
  const client=new OpenAI({apiKey:"test-only",fetch:async()=>{
    requests++;
    const output=requests===1 ? [{id:"call",type:"function_call",call_id:"read-pricing",name:"search_references",arguments:JSON.stringify({query:"Authoritative pricing"})}] : [{id:"message",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify({kind:"recap",question:null,recap:{facts:["Authoritative pricing facts"],unknowns:[],blockers:[]}}),annotations:[]}]}];
    return new Response(JSON.stringify({id:`response-${requests}`,object:"response",status:"completed",output,usage:{total_tokens:100}}),{headers:{"content-type":"application/json"}});
  }});
  const context={signal:new AbortController().signal,assertActive:()=>{},charge:(patch:Record<string,unknown>)=>{charges.push(patch);},event:()=>{},cached:(key:string)=>cache.get(key),remember:(key:string,value:unknown)=>{cache.set(key,value);}};
  const provider=new OpenAIHarnessProvider(client);
  const first=await provider.interview(run,context),second=await provider.interview(run,context);
  assert.deepEqual(first,second);assert.equal(requests,2);assert.ok(charges.some(charge=>charge.toolCalls===1));
  assert.equal(run.manifest!.sources.find(source=>source.id==="upload:large-reference")!.consulted,true);
  assert.equal(run.manifest!.retrievals!.length,1);
});

test("API and worker initialize the same new database concurrently without losing seed records", { timeout: 20000 }, async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kente-startup-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (let attempt = 0; attempt < 3; attempt++) {
    const databasePath = path.join(directory, `startup-${attempt}.sqlite`);
    const children = [0, 1].map(() => {
      const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
        import { createDatabase, closeDatabase } from "./server/db.ts";
        import { ensureHarnessStorage } from "./server/harness/store.ts";
        process.once("message", () => {
          try {
            const db = createDatabase("file:" + process.argv[1]);
            ensureHarnessStorage(db);
            closeDatabase(db);
            process.exit(0);
          } catch (error) { console.error(error); process.exit(1); }
        });
        process.send("ready");
      `, databasePath], { cwd: process.cwd(), stdio: ["ignore", "ignore", "pipe", "ipc"] });
      t.after(() => { if (child.exitCode === null) child.kill(); });
      let stderr = "";
      child.stderr!.on("data", data => { stderr += data; });
      const ready = new Promise<void>((resolve, reject) => {
        child.once("message", () => resolve());
        child.once("error", reject);
        child.once("exit", code => reject(new Error(`Initializer exited before ready: ${code} ${stderr}`)));
      });
      const completed = new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", code => code === 0 ? resolve() : reject(new Error(`Initializer failed: ${code} ${stderr}`)));
      });
      return { child, ready, completed };
    });
    await Promise.all(children.map(child => child.ready));
    const completed = Promise.all(children.map(child => child.completed));
    for (const { child } of children) child.send("start");
    await completed;
    const db = createDatabase(`file:${databasePath}`);
    try {
      assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
      assert.equal(db.prepare("select count(*) as n from projects where id='default-project'").get()?.n, 1);
      assert.ok(listDocuments(db, "default-project").length > 0);
      assert.equal(db.prepare("select count(*) as n from harness_migrations").get()?.n, 4);
    } finally { closeDatabase(db); }
  }
});

test("harness stops for explicit standards setup without importing or approving", async t => {
  const f=fixture(t,false); await workOnce(f.db); const run=getRun(f.db,f.projectId,f.run.id); assert.equal(run.status,"blocked"); assert.equal(run.reason?.code,"prerequisites"); assert.equal(f.db.prepare("select count(*) as n from template_versions").get()?.n,0);
});
test("human input is checkpointed and draft generation produces a proposal without changing artifacts", async t => {
  const f=await prepared(t); assert.ok(f.run.manifest?.sources.some(s=>s.consulted)); assert.equal(f.run.validation?.pass,true);
  const doc=listDocuments(f.db,f.projectId).find(d=>d.type==="BRS")!; assert.ok(doc.sections.every(s=>!s.body.length));
  assert.equal(getProposedAction(f.db,f.run.proposalId!).status,"pending"); assert.ok(f.db.prepare("select * from checkpoints where thread_id=?").get(f.run.id));
});
test("atomic change set Apply is human-owned, idempotent, and never approves", async t => {
  const f=await prepared(t); const first=applyProposedAction(f.db,f.run.proposalId!,"Business Owner"); const again=applyProposedAction(f.db,f.run.proposalId!,"Business Owner");
  assert.equal(first.action.id,again.action.id); assert.equal(getRun(f.db,f.projectId,f.run.id).status,"waiting_approval");
  const records=f.db.prepare("select status,mapping_status from requirement_records where project_id=?").all(f.projectId) as {status:string;mapping_status:string}[]; assert.equal(records.length,1); assert.equal(records[0].status,"draft"); assert.equal(records[0].mapping_status,"suggested");
  assert.equal(f.db.prepare("select count(*) as n from approvals where project_id=?").get(f.projectId)?.n,0);
});
test("stale target revisions and cross-project mutation cannot be applied", async t => {
  const f=await prepared(t), doc=listDocuments(f.db,f.projectId).find(d=>d.type==="BRS")!; const section=doc.sections[0];
  patchSection(f.db,doc.id,section.id,["Human revised the scope."],"Business Owner");
  assert.throws(()=>applyProposedAction(f.db,f.run.proposalId!,"Business Owner"),/changed/i); assert.equal(getProposedAction(f.db,f.run.proposalId!).status,"pending"); assert.equal(f.db.prepare("select count(*) as n from requirement_records where project_id=?").get(f.projectId)?.n,0);
});
test("a failure halfway through Apply rolls back all artifact and proposal changes", async t => {
  const f=await prepared(t), action=getProposedAction(f.db,f.run.proposalId!); const set=action.payload.artifactChangeSet!;
  // A failure in the domain service after section writes exercises the transaction boundary.
  f.db.exec("create trigger harness_test_failure before insert on requirement_records begin select raise(abort,'injected domain failure'); end");
  assert.throws(()=>applyProposedAction(f.db,action.id,"Business Owner"),/injected domain failure/);
  assert.equal(getSection(f.db,set.documentId,set.sections[0].sectionId).revision,1); assert.equal(getProposedAction(f.db,action.id).status,"pending");
});
test("generation recovery reuses committed provider output after an actual database reopen", async t => {
  const f=fixture(t); answer(f.db,f.run,{owner:"Owner"}); let calls=0;
  const mock=new MockHarnessProvider(); const provider={name:"mock" as const,generate:async (...args:Parameters<typeof mock.generate>)=>{calls++;return mock.generate(...args);}};
  await assert.rejects(workOnce(f.db,{provider,fault:point=>{if(point==="after_generation")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}),/crash/);
  const file=f.db.path; closeDatabase(f.db); const reopened=createDatabase(`file:${file}`); t.after(()=>closeDatabase(reopened));
  reopened.prepare("update harness_jobs set lease_until=0").run(); await workOnce(reopened,{provider});
  assert.equal(calls,1); assert.equal(getRun(reopened,f.projectId,f.run.id).status,"waiting_review");
});
test("proposal recovery does not create duplicate proposals", async t => {
  const f=fixture(t); answer(f.db,f.run,{owner:"Owner"});
  await assert.rejects(workOnce(f.db,{fault:point=>{if(point==="after_proposal")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}),/crash/);
  f.db.prepare("update harness_jobs set lease_until=0").run(); assert.equal(await workOnce(f.db),true);
  assert.ok(f.db.prepare("select * from checkpoints where thread_id=?").get(f.run.id));
  assert.equal(f.db.prepare("select count(*) as n from proposed_actions where project_id=?").get(f.projectId)?.n,1);
});
test("dispatcher checks allowlists, JSON schemas and pinned project scope at execution time", async t => {
  const f=await prepared(t); assert.throws(()=>executeHarnessTool(f.run,"publish_to_ado","{}",()=>{}),/permissions/);
  assert.throws(()=>executeHarnessTool(f.run,"read_section",'{"documentId":"other","sectionId":"secret"}',()=>{}),/scope/);
  assert.throws(()=>executeHarnessTool(f.run,"read_section",'{"documentId":3}',()=>{}),/schema/);
  assert.throws(()=>executeHarnessTool(f.run,"read_section","{}",()=>{throw new Error("cancelled")}),/cancelled/);
});
test("unconsulted evidence, forged approval fields and foreign artifact IDs fail validation", async t => {
  const f=await prepared(t), set=getProposedAction(f.db,f.run.proposalId!).payload.artifactChangeSet!;
  const altered=structuredClone(set); altered.sections[0].evidenceIds=["fabricated-evidence"];
  assert.equal(validateChangeSet(f.db,f.run,altered).pass,false);
  assert.equal(validateChangeSet(f.db,f.run,{...set,status:"approved"}).pass,false);
  assert.equal(validateChangeSet(f.db,f.run,{...set,documentId:"other::brs"}).pass,false);
});
test("global lease prevents two workers from claiming work and expired leases are recoverable", t=>{
  const f=fixture(t);
  const other=createTask(f.db,f.projectId,{workflowId:"prepare_brs",objective:"Prepare another independently queued artifact",actor:{id:"local-pilot",name:"Test operator",role:"Admin"},provider:"mock",model:"mock"});
  f.db.prepare("update harness_jobs set available_at=case when run_id=? then 0 else 1 end").run(f.run.id);
  const first=claimJob(f.db,"first"); assert.ok(first); assert.equal(claimJob(f.db,"second"),undefined);
  f.db.prepare("update harness_jobs set lease_until=0").run(); const second=claimJob(f.db,"second"); assert.ok(second); assert.ok(second.fence>first.fence);
});
test("idempotency deduplicates commands and rejects reuse with a different payload",t=>{
  const f=fixture(t); let times=0; assert.deepEqual(command(f.db,f.projectId,"key",{a:1},()=>({n:++times})),{n:1}); assert.deepEqual(command(f.db,f.projectId,"key",{a:1},()=>({n:++times})),{n:1}); assert.equal(times,1); assert.throws(()=>command(f.db,f.projectId,"key",{a:2},()=>({})),/another command/);
});
test("model absence blocks transparently without legacy runtime or template fallback", async t=>{
  const f=fixture(t); answer(f.db,f.run,{owner:"Owner"}); const key=process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY=""; t.after(()=>{if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;});
  await workOnce(f.db,{provider:new OpenAIHarnessProvider()}); const run=getRun(f.db,f.projectId,f.run.id); assert.equal(run.reason?.code,"provider_unavailable"); assert.equal(run.proposalId,null);
});
test("project-scoped API enforces versions, clarification IDs, cancellation and event replay", async t=>{
  const f=fixture(t); await workOnce(f.db); const old=process.env.HARNESS_ENABLED; process.env.HARNESS_ENABLED="true"; t.after(()=>{if(old===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=old;});
  const app=Fastify(); registerHarnessRoutes(app,f.db); t.after(()=>app.close());
  const base=`/api/projects/${f.projectId}/harness/runs/${f.run.id}`, headers={"x-workbench-role":"Admin","idempotency-key":"input-1"}; let run=getRun(f.db,f.projectId,f.run.id);
  let response=await app.inject({method:"POST",url:`${base}/input`,headers,payload:{expectedRunVersion:run.version,requestId:`brs:${run.generation}`,answers:{owner:"Owner"}}}); assert.equal(response.statusCode,200,response.body);
  const repeated=await app.inject({method:"POST",url:`${base}/input`,headers,payload:{expectedRunVersion:run.version,requestId:`brs:${run.generation}`,answers:{owner:"Owner"}}});assert.equal(repeated.statusCode,200);
  run=getRun(f.db,f.projectId,f.run.id); response=await app.inject({method:"POST",url:`${base}/cancel`,headers:{...headers,"idempotency-key":"cancel-1"},payload:{expectedRunVersion:run.version}}); assert.equal(response.statusCode,200,response.body); assert.equal(getRun(f.db,f.projectId,f.run.id).status,"cancelled");
  await workOnce(f.db); assert.equal(getRun(f.db,f.projectId,f.run.id).proposalId,null);
  const events=listEvents(f.db,f.projectId,f.run.id); assert.ok(events.length); const replay=await app.inject({url:`${base}/events?format=json`,headers:{"x-workbench-role":"Admin","last-event-id":String(events[0].id)}}); assert.equal(replay.statusCode,200); assert.ok(replay.json().events.every((e:{id:number})=>e.id>events[0].id));
  const other=String(createProject(f.db,"Other project").id); assert.equal((await app.inject({url:`/api/projects/${other}/harness/runs/${f.run.id}`,headers})).statusCode,404);
});

function approveFixtureArtifact(db:ReturnType<typeof createDatabase>, projectId:string, stage:string) {
  const doc=listDocuments(db,projectId).find(d=>d.id.split("::").pop()===stage)!;
  // Explicit synthetic human actions in an isolated test project.
  for(const section of doc.sections.filter(s=>/approval/i.test(s.title))) setSectionStatus(db,doc.id,section.id,"Reviewed","Admin");
  db.prepare("update documents set quality_checks_json=? where id=?").run(JSON.stringify(doc.qualityChecks.map(check=>({...check,state:"pass"}))),doc.id);
  for(const record of listRequirementRecords(db,projectId).filter(r=>stage==="brs"?r.kind==="business":stage==="frs"?r.kind!=="business":false)) approveRequirement(db,projectId,record.id,record.revision,"Admin");
  createApproval(db,{documentId:doc.id,actorRole:"Admin",decision:"approved"});
  assert.equal(documentApproved(db,projectId,stage),true,`Fixture ${stage} must satisfy the actual gate`);
}
test("guided BRS → FRS → HLA → QA chain waits at every human gate and completes only at design acceptance",async t=>{
  const f=fixture(t); let run=createTask(f.db,f.projectId,{workflowId:"guided_sdlc",objective:"Prepare the governed delivery design pack",facts:"The bundle price is displayed before customer confirmation.",actor:{id:"local-pilot",name:"Test reviewer",role:"Admin"},provider:"mock",model:"mock"});
  // Remove the unused fixture task from the queue so the chain is the next job.
  f.db.prepare("delete from harness_jobs where run_id=?").run(f.run.id);
  answer(f.db,run,{owner:"Business owner",given:"an eligible customer",when:"a bundle is selected",then:"the complete price is displayed"});
  for(const stage of ["brs","frs","hla-pack","qa-assurance"]) {
    await workOnce(f.db);run=getRun(f.db,f.projectId,run.id);assert.equal(run.stage,stage);assert.equal(run.status,"waiting_review",JSON.stringify({reason:run.reason,validation:run.validation}));
    applyProposedAction(f.db,run.proposalId!,"Admin");run=getRun(f.db,f.projectId,run.id);assert.equal(run.status,"waiting_approval");
    if(stage!=="qa-assurance")approveFixtureArtifact(f.db,f.projectId,stage);
    else {
      assert.equal(f.db.prepare("select count(*) as n from test_runs where project_id=?").get(f.projectId)?.n,0);
      assert.equal(f.db.prepare("select count(*) as n from qa_signoffs where project_id=?").get(f.projectId)?.n,0);
      const old=process.env.HARNESS_ENABLED;process.env.HARNESS_ENABLED="true";
      const app=Fastify();registerHarnessRoutes(app,f.db);
      const url=`/api/projects/${f.projectId}/harness/runs/${run.id}/accept-qa-design`,payload={expectedRunVersion:run.version,rationale:"Synthetic design review only"};
      assert.equal((await app.inject({method:"POST",url,headers:{"x-workbench-role":"Business Owner","idempotency-key":"wrong-reviewer"},payload})).statusCode,403);
      const accepted=await app.inject({method:"POST",url,headers:{"x-workbench-role":"QA Lead","idempotency-key":"qa-accept"},payload});assert.equal(accepted.statusCode,200,accepted.body);
      await app.close();if(old===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=old;run=getRun(f.db,f.projectId,run.id);
    }
    run.status="queued";run=writeRun(f.db,run);queueRun(f.db,run);
  }
  await workOnce(f.db);run=getRun(f.db,f.projectId,run.id);assert.equal(run.status,"completed",JSON.stringify(run.reason));assert.ok(run.steps.every(s=>s.status==="completed"));
  const snapshots=f.db.prepare("select result_json from harness_operations where run_id=? and operation_key like 'evidence:consulted:%'").all(run.id) as Array<{result_json:string}>;
  assert.deepEqual(new Set(snapshots.map(row=>JSON.parse(row.result_json).stage)),new Set(["brs","frs","hla-pack","qa-assurance"]));
  assert.ok(snapshots.every(row=>JSON.parse(row.result_json).sources.some((source:{consulted:boolean})=>source.consulted)));
});
test("OpenAI adapter uses strict schemas, configured model and a durable response cache without network calls",async t=>{
  const f=await prepared(t),set=getProposedAction(f.db,f.run.proposalId!).payload.artifactChangeSet!;
  let requests=0;let sent:Record<string,unknown>={};
  const client=new OpenAI({apiKey:"test-only",fetch:async(_url,init)=>{requests++;sent=JSON.parse(String(init?.body));return new Response(JSON.stringify({id:"response-test",object:"response",status:"completed",output:[{id:"message-test",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify({questions:[],changeSet:set}),annotations:[]}]}],usage:{total_tokens:200,input_tokens:100,output_tokens:100}}),{headers:{"content-type":"application/json"}});}});
  const provider=new OpenAIHarnessProvider(client),cache=new Map<string,unknown>(),context={signal:new AbortController().signal,assertActive:()=>{},charge:()=>{},event:()=>{},cached:(key:string)=>cache.get(key),remember:(key:string,value:unknown)=>{cache.set(key,value);}};
  const first=await provider.generate(f.run,context),second=await provider.generate(f.run,context);assert.deepEqual(first,second);assert.equal(requests,1);assert.equal(sent.model,"mock");assert.equal(sent.store,false);assert.equal("multi_agent" in sent,false);
  const text=sent.text;
  const format = (text as {format:{schema:{properties:{changeSet:{anyOf:Array<{properties?:Record<string,any>}>}}}}}).format;
  const properties = format.schema.properties.changeSet.anyOf.find(item => item.properties)!.properties!;
  assert.equal(properties.criteria.maxItems, 0); assert.deepEqual(properties.requirements.items.properties.kind.enum, ["business"]);
  assert.ok(properties.sections.items.properties.sectionId.enum.includes("exec-summary"));
  assert.equal(properties.sections.items.properties.sectionId.enum.includes("approval"), false);
  assert.equal(properties.sections.items.properties.sectionId.enum.includes("requirements"), false);
  const userContent=(sent.input as Array<{role:string;content:string}>).find(item=>item.role==="user")!.content;
  assert.ok(JSON.parse(userContent).targetOutline.some((section:{sectionId:string})=>section.sectionId==="exec-summary"));
  assert.ok(JSON.stringify(text).includes('"null"'));assert.ok(JSON.stringify(text).includes('"additionalProperties":false'));
});
test("persistent stage budgets stop execution and are not reset by resume",async t=>{
  const f=fixture(t);let run=answer(f.db,f.run,{owner:"Owner"});run.limits.modelCalls=0;writeRun(f.db,run);
  await workOnce(f.db);run=getRun(f.db,f.projectId,run.id);assert.equal(run.reason?.code,"budget_exhausted");assert.equal(run.proposalId,null);
});
test("cancellation during generation fences late provider output",async t=>{
  const f=fixture(t);answer(f.db,f.run,{owner:"Owner"});const mock=new MockHarnessProvider();
  await workOnce(f.db,{provider:{name:"mock",generate:async(run,context)=>{const output=await mock.generate(run,context);let live=getRun(f.db,f.projectId,run.id);live.status="cancelled";writeRun(f.db,live);return output;}}});
  assert.equal(getRun(f.db,f.projectId,f.run.id).status,"cancelled");assert.equal(f.db.prepare("select count(*) as n from proposed_actions where project_id=?").get(f.projectId)?.n,0);
});

test("clarification and revision commands preserve pinned evidence when source revisions change", async t => {
  const f = fixture(t); await workOnce(f.db);
  const doc = listDocuments(f.db, f.projectId).find(d => d.type === "BRS")!;
  patchSection(f.db, doc.id, doc.sections[0].id, ["Human changed the scope while the agent was waiting."], "Admin");
  const old = process.env.HARNESS_ENABLED; process.env.HARNESS_ENABLED = "true";
  t.after(() => { if (old === undefined) delete process.env.HARNESS_ENABLED; else process.env.HARNESS_ENABLED = old; });
  const app = Fastify(); registerHarnessRoutes(app, f.db); t.after(() => app.close());
  const before = getRun(f.db, f.projectId, f.run.id);
  const response = await app.inject({ method: "POST", url: `/api/projects/${f.projectId}/harness/runs/${before.id}/input`, headers: { "x-workbench-role": "Admin", "idempotency-key": "stale-answer" }, payload: { expectedRunVersion: before.version, requestId: `brs:${before.generation}`, answers: { owner: "Owner" } } });
  assert.equal(response.statusCode, 200, response.body);
  const blocked = getRun(f.db, f.projectId, before.id);
  assert.equal(blocked.reason?.code, "stale_inputs"); assert.equal(blocked.manifest?.hash, before.manifest?.hash); assert.equal(blocked.inputs.owner, undefined);
  const successor = await app.inject({ method: "POST", url: `/api/projects/${f.projectId}/harness/tasks`, headers: { "x-workbench-role": "Admin", "idempotency-key": "successor" }, payload: { workflowId: before.workflowId, objective: before.objective, successorOf: before.id, expectedRunVersion: blocked.version } });
  assert.equal(successor.statusCode, 202, successor.body); assert.equal(successor.json().run.successorOf, before.id); assert.equal(getRun(f.db, f.projectId, before.id).status, "cancelled");
});
test("typed projections cannot overwrite an approved narrative section", async t => {
  const f = await prepared(t), set = getProposedAction(f.db, f.run.proposalId!).payload.artifactChangeSet!;
  const doc = listDocuments(f.db, f.projectId).find(d => d.type === "BRS")!;
  const projected = doc.sections.find(s => s.title === "Business Requirements")!;
  setSectionStatus(f.db, doc.id, projected.id, "Approved", "Admin");
  const report = validateChangeSet(f.db, f.run, set);
  assert.equal(report.pass, false); assert.ok(report.errors.some(message => message.includes("structured projections")));
  assert.throws(() => applyProposedAction(f.db, f.run.proposalId!, "Admin"), /Reopen approved/);
});
test("restarting after Apply preserves artifact changes and the human approval boundary", async t => {
  const f = await prepared(t); applyProposedAction(f.db, f.run.proposalId!, "Admin");
  const applied = getRun(f.db, f.projectId, f.run.id); applied.status = "queued"; queueRun(f.db, writeRun(f.db, applied));
  await assert.rejects(workOnce(f.db, { fault: point => { if (point === "after_apply") throw Object.assign(new Error("crash after Apply"), { simulatedCrash: true }); } }), /crash after Apply/);
  const file = f.db.path; closeDatabase(f.db); const reopened = createDatabase(`file:${file}`); t.after(() => closeDatabase(reopened));
  reopened.prepare("update harness_jobs set lease_until=0").run(); await workOnce(reopened);
  const recovered = getRun(reopened, f.projectId, f.run.id);
  assert.equal(recovered.status, "waiting_approval"); assert.equal(recovered.appliedHash, applied.appliedHash);
  assert.equal(listRequirementRecords(reopened, f.projectId).length, 1);
  assert.equal(reopened.prepare("select count(*) as n from approvals where project_id=?").get(f.projectId)?.n, 0);
});
test("authenticated actor permissions override forged local role and body fields", async t => {
  const f = fixture(t), old = process.env.HARNESS_ENABLED; process.env.HARNESS_ENABLED = "true";
  t.after(() => { if (old === undefined) delete process.env.HARNESS_ENABLED; else process.env.HARNESS_ENABLED = old; });
  const app = Fastify();
  app.addHook("onRequest", async request => { request.user = { id: "test-user", role: "Business Owner", displayName: "Business author" } as typeof request.user; });
  // Mirrors the application's authenticated actor injection.
  app.addHook("preHandler", async request => { if (request.body && typeof request.body === "object") (request.body as Record<string, unknown>).actorRole = request.user!.role; });
  registerHarnessRoutes(app, f.db); t.after(() => app.close());
  const create = (workflowId: string) => app.inject({ method: "POST", url: `/api/projects/${f.projectId}/harness/tasks`, headers: { "x-workbench-role": "Admin", "idempotency-key": workflowId }, payload: { workflowId, objective: "Prepare a governed project artifact", actorRole: "Admin" } });
  const allowed = await create("prepare_brs"); assert.equal(allowed.statusCode, 202, allowed.body); assert.equal(allowed.json().run.actor.role, "Business Owner");
  assert.equal((await create("prepare_hla")).statusCode, 403);
});
test("large uploaded references expose bounded consulted passages with durable source offsets", async t => {
  const f = await prepared(t), prefix = "Unrelated workshop background. ".repeat(1500), important = "approved price visibility decision";
  f.run.manifest!.sources.push({ id: "upload:large", kind: "upload", key: "fixture", label: "Large workshop notes", hash: "fixture-hash", consulted: false, content: { text: prefix + important + prefix } });
  const result = executeHarnessTool(f.run, "search_references", JSON.stringify({query: important}), () => {});
  assert.ok(JSON.stringify(result.result).includes(important)); assert.ok(JSON.stringify(result.result).length < 31000);
  assert.ok(f.run.manifest!.sources.find(s => s.id === "upload:large")!.consulted);
  const passage = f.run.manifest!.retrievals!.find(p => p.sourceId === "upload:large")!;
  assert.equal(JSON.stringify(f.run.manifest!.sources.find(s => s.id === passage.sourceId)!.content).slice(passage.start, passage.end), passage.text);
  writeRun(f.db, f.run); assert.deepEqual(getRun(f.db, f.projectId, f.run.id).manifest!.retrievals, f.run.manifest!.retrievals);
});

for (const point of ["after_generation", "after_proposal", "after_apply"] as const) test(`actual worker process termination recovers ${point}`, async t => {
  const f = point === "after_apply" ? await prepared(t) : fixture(t);
  if (point === "after_apply") {
    applyProposedAction(f.db, f.run.proposalId!, "Admin");
    const applied = getRun(f.db, f.projectId, f.run.id); applied.status = "queued"; queueRun(f.db, writeRun(f.db, applied));
  } else answer(f.db, f.run, { owner: "Owner" });
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import { createDatabase } from "./server/db.ts";
    import { workOnce } from "./server/harness/engine.ts";
    const db = createDatabase("file:" + process.argv[1]);
    await workOnce(db, { fault: point => { if (point === process.argv[2]) process.exit(77); } });
  `, f.db.path, point], { cwd: process.cwd(), encoding: "utf8", timeout: 20000 });
  assert.equal(child.status, 77, child.stderr);
  f.db.prepare("update harness_jobs set lease_until=0").run(); assert.equal(await workOnce(f.db), true);
  const run = getRun(f.db, f.projectId, f.run.id);
  assert.equal(run.status, point === "after_apply" ? "waiting_approval" : "waiting_review", JSON.stringify(run.reason));
  assert.equal(f.db.prepare("select count(*) as n from proposed_actions where project_id=?").get(f.projectId)?.n, 1);
  assert.equal(listRequirementRecords(f.db, f.projectId).length, point === "after_apply" ? 1 : 0);
  assert.equal(run.usage.brs.modelCalls, point === "after_apply" ? 2 : 1);
  assert.equal(f.db.prepare("pragma integrity_check").get()?.integrity_check, "ok");
});

test("rejected proposals cannot be applied through a stale review view", async t => {
  const f = await prepared(t); rejectProposedAction(f.db, f.run.proposalId!, "Admin");
  assert.throws(() => applyProposedAction(f.db, f.run.proposalId!, "Admin"), /pending proposal/);
  assert.equal(listRequirementRecords(f.db, f.projectId).length, 0);
});
test("token allowance counts schema and multilingual evidence without treating byte count as tokens", () => {
  const value = {input:"price visibility evidence ".repeat(3000), schema:{type:"object",properties:{price:{type:"number"}}}};
  const allowance = requestTokenAllowance(value);
  assert.ok(allowance < Buffer.byteLength(JSON.stringify(value)) / 2);
  assert.ok(requestTokenAllowance({input:"透明価格と手数料 <|endoftext|>".repeat(100)}) > 2048);
});

test("blocking questions and a reviewable draft are mutually exclusive provider outcomes", async t => {
  const f = await prepared(t), set = getProposedAction(f.db, f.run.proposalId!).payload.artifactChangeSet!;
  assert.equal(providerOutputSchema.safeParse({ questions: [{id:"optional",question:"Optional follow-up"}], changeSet: set }).success, false);
  assert.equal(providerOutputSchema.safeParse({ questions: [], changeSet: null }).success, false);
});

test("revoked actor authority visibly blocks without invoking a provider", async t => {
  const f = fixture(t); const run = getRun(f.db,f.projectId,f.run.id); run.actor.id = "removed-user"; writeRun(f.db,run);
  let called = false;
  await workOnce(f.db,{provider:{name:"mock",generate:async()=>{called=true;throw new Error("must not run");}}});
  assert.equal(called,false); assert.equal(getRun(f.db,f.projectId,run.id).reason?.code,"authorization_required");
});
test("approval records and durable domain notifications commit atomically", async t => {
  const f = await prepared(t), doc = listDocuments(f.db,f.projectId).find(d=>d.type==="BRS")!;
  f.db.exec("create trigger fail_domain_notification before insert on harness_events when new.type='domain.changed' begin select raise(abort,'injected notification failure'); end");
  assert.throws(()=>createApproval(f.db,{documentId:doc.id,actorRole:"Admin",decision:"approved"}),/injected notification failure/);
  assert.equal(f.db.prepare("select count(*) as n from approvals where project_id=?").get(f.projectId)?.n,0);
});
test("reused clarification IDs retain the original question and every prior answer", async t => {
  const f=fixture(t);let run=getRun(f.db,f.projectId,f.run.id);
  run.status="waiting_input";run.questions=[{id:"q1",question:"Which report measures the baseline?"}];run=writeRun(f.db,run);
  const old=process.env.HARNESS_ENABLED;process.env.HARNESS_ENABLED="true";t.after(()=>{if(old===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=old;});
  const app=Fastify();registerHarnessRoutes(app,f.db);t.after(()=>app.close());
  const submit=async(answer:string,key:string)=>{const response=await app.inject({method:"POST",url:`/api/projects/${f.projectId}/harness/runs/${run.id}/input`,headers:{"x-workbench-role":"Admin","idempotency-key":key},payload:{expectedRunVersion:run.version,requestId:`brs:${run.generation}`,answers:{q1:answer}}});assert.equal(response.statusCode,200,response.body);run=response.json().run;};
  await submit("Report M-001","report-answer");run.status="waiting_input";run.questions=[{id:"q1",question:"Which team owns that report?"}];run=writeRun(f.db,run);
  await submit("Digital Analytics Team","owner-answer");
  const history=Object.entries(run.inputs).filter(([key])=>key.startsWith("answer:")).map(([,value])=>JSON.parse(value));
  assert.equal(history.length,2);assert.equal(history[0].question,"Which report measures the baseline?");assert.equal(history[0].answer,"Report M-001");assert.equal(history[1].answer,"Digital Analytics Team");assert.equal(run.inputs.q1,undefined);
});
test("previously captured chat facts are pinned and become stale when edited", async t => {
  const f=fixture(t),doc=listDocuments(f.db,f.projectId).find(d=>d.type==="BRS")!;
  f.db.prepare("insert into stage_interview_answers(id,project_id,field_id,stage_key,document_id,section_id,answer_text,actor_role,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?)").run("chat-fact",f.projectId,"business_owner","business",doc.id,doc.sections[0].id,"Digital Business Team","Admin",new Date().toISOString(),new Date().toISOString());
  await workOnce(f.db);let run=getRun(f.db,f.projectId,f.run.id);assert.ok(run.manifest!.sources.some(source=>source.kind==="interview"&&source.key==="chat-fact"));
  f.db.prepare("update stage_interview_answers set answer_text='Changed owner' where id='chat-fact'").run();run.status="queued";queueRun(f.db,writeRun(f.db,run));await workOnce(f.db);
  assert.equal(getRun(f.db,f.projectId,run.id).reason?.code,"stale_inputs");
});
test("malformed provider output pauses and an explicit retry bypasses the old cached response",async t=>{
  const f=fixture(t);answer(f.db,f.run,{owner:"Owner"});let calls=0;
  const client=new OpenAI({apiKey:"test-only",fetch:async()=>{calls++;const text=calls===1?"{invalid-json":JSON.stringify({questions:[{id:"metric",question:"Which report measures this outcome?"}],changeSet:null});return new Response(JSON.stringify({id:`fake-${calls}`,object:"response",status:"completed",output:[{id:`message-${calls}`,type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text,annotations:[]}]}],usage:{total_tokens:100,input_tokens:50,output_tokens:50}}),{headers:{"content-type":"application/json"}});}});
  const provider=new OpenAIHarnessProvider(client);await workOnce(f.db,{provider});let run=getRun(f.db,f.projectId,f.run.id);assert.equal(run.reason?.code,"invalid_output");assert.equal(run.proposalId,null);const generation=run.generation;
  const old=process.env.HARNESS_ENABLED;process.env.HARNESS_ENABLED="true";t.after(()=>{if(old===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=old;});const app=Fastify();registerHarnessRoutes(app,f.db);t.after(()=>app.close());
  const resumed=await app.inject({method:"POST",url:`/api/projects/${f.projectId}/harness/runs/${run.id}/resume`,headers:{"x-workbench-role":"Admin","idempotency-key":"retry-malformed"},payload:{expectedRunVersion:run.version}});assert.equal(resumed.statusCode,200,resumed.body);await workOnce(f.db,{provider});run=getRun(f.db,f.projectId,run.id);
  assert.equal(calls,2);assert.equal(run.generation,generation+1);assert.equal(run.status,"waiting_input");assert.equal(run.questions[0].id,"metric");
});
test("provider timeouts preserve pinned evidence, uncertain usage and the next human action",async t=>{
  const f=fixture(t);answer(f.db,f.run,{owner:"Owner"});
  await workOnce(f.db,{provider:{name:"openai",generate:async(_run,context)=>{context.charge({modelCalls:1,tokens:1000,unknownUsage:true});throw Object.assign(new Error("Synthetic request timed out"),{name:"APIConnectionTimeoutError"});}}});
  const run=getRun(f.db,f.projectId,f.run.id);assert.equal(run.status,"blocked");assert.equal(run.reason?.code,"provider_unavailable");assert.ok(run.reason?.nextAction);assert.ok(run.manifest);assert.equal(run.usage.brs.unknownUsage,true);assert.equal(run.usage.brs.tokens,1000);assert.equal(run.inputs.owner,"Owner");assert.equal(run.proposalId,null);
});
