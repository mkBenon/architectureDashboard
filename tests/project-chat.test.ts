import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import multipart from "@fastify/multipart";
import OpenAI from "openai";
import {createDatabase,closeDatabase,createProject,createUser,listDocuments,applyProposedAction,createApproval,setSectionStatus,patchSection,deleteProject} from "../server/db.js";
import {approveRequirement} from "../server/requirements-service.js";
import {listRequirementRecords} from "../server/requirements-store.js";
import {importTemplatePack,decideTemplate} from "../server/template-library.js";
import {draftStandardsPolicy,approveStandardsPolicy,defaultPolicy} from "../server/standards-policies.js";
import {ensureHarnessStorage,createTask,getRun,writeRun,command,listMessages} from "../server/harness/store.js";
import {workOnce} from "../server/harness/engine.js";
import {MockHarnessProvider,OpenAIHarnessProvider,requestTokenAllowance} from "../server/harness/provider.js";
import {storeChatImage,runVisionImages,visionImages} from "../server/harness/images.js";
import {getUpload} from "../server/db.js";
import {maxChatImageBytes} from "../shared/harness.js";
import {registerHarnessRoutes} from "../server/harness/routes.js";
import {assessProject,coordinateProjectChats,projectChatState,projectMessages,projectChatSnapshot,workProjectQuestion,answerProjectQuestion} from "../server/harness/project-chat.js";
import {documentApproved} from "../server/harness/evidence.js";
import type {HarnessStage,ProjectChatSnapshot} from "../shared/harness.js";

function fixture(t:TestContext,baseline=true) {
  const directory=mkdtempSync(path.join(os.tmpdir(),"project-chat-")),file=`file:${path.join(directory,"workbench.sqlite")}`;
  const db=createDatabase(file);ensureHarnessStorage(db);
  const old={enabled:process.env.HARNESS_ENABLED,provider:process.env.HARNESS_PROVIDER};process.env.HARNESS_ENABLED="true";process.env.HARNESS_PROVIDER="mock";
  if(baseline){for(const template of importTemplatePack(db))decideTemplate(db,template.id,"approved");const policies=draftStandardsPolicy(db,{...defaultPolicy,requireQaDesignForFrs:false,requireApprovedMappings:false},0);approveStandardsPolicy(db,policies[0].version);}
  const projectId=String(createProject(db,"Synthetic project chat").id),base=`/api/projects/${projectId}/harness/project-chat`;
  const app=Fastify();app.register(multipart);registerHarnessRoutes(app,db);
  t.after(async()=>{await app.close();try{closeDatabase(db);}catch{}rmSync(directory,{recursive:true,force:true});rmSync(path.resolve("data","uploads",projectId),{recursive:true,force:true});if(old.enabled===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=old.enabled;if(old.provider===undefined)delete process.env.HARNESS_PROVIDER;else process.env.HARNESS_PROVIDER=old.provider;});
  const actor={id:"local-pilot",name:"Synthetic operator",role:"Admin"};
  const post=(url:string,payload:unknown,role="Admin",key=crypto.randomUUID())=>app.inject({method:"POST",url,headers:{"x-workbench-role":role,"idempotency-key":key},payload});
  const control=(action:string,role="Admin",extra:Record<string,unknown>={})=>post(`${base}/control`,{action,expectedVersion:projectChatState(db,projectId).version,...extra},role);
  const current=()=>{const state=projectChatState(db,projectId);return state.activeRunId?getRun(db,projectId,state.activeRunId):undefined;};
  const runPost=(kind:string,extra:Record<string,unknown>={})=>{const run=current()!;return post(`/api/projects/${projectId}/harness/runs/${run.id}/${kind}`,{expectedRunVersion:run.version,requestId:`${run.stage}:${run.generation}`,...extra});};
  return {db,file,projectId,base,app,actor,post,control,current,runPost};
}
const facts="Customers see the complete bundle price before confirming a purchase.";
async function draft(f:ReturnType<typeof fixture>) {
  await workOnce(f.db);
  for(let i=0;i<10&&f.current()?.questions.length;i++){
    const id=f.current()!.questions[0].id;
    const value=({facts,owner:"Digital business owner",success_signal:"Purchase confirmation accuracy",given:"an eligible customer viewing a bundle",when:"the customer selects the purchase option",then:"the complete price is displayed before confirmation"} as Record<string,string>)[id];
    assert.ok(value,`Unexpected question ${id}`);const response=await f.runPost("conversation",{message:value});assert.equal(response.statusCode,200,response.body);await workOnce(f.db);
  }
  assert.equal(f.current()!.phase,"recap",JSON.stringify(f.current()!.reason));
  assert.equal((await f.runPost("prepare-draft")).statusCode,200);await workOnce(f.db);
  assert.equal(f.current()!.status,"waiting_review",JSON.stringify({reason:f.current()!.reason,validation:f.current()!.validation}));
}
function approve(f:ReturnType<typeof fixture>,stage:HarnessStage) {
  const doc=listDocuments(f.db,f.projectId).find(doc=>doc.id.split("::").pop()===stage)!;
  for(const section of doc.sections.filter(section=>/approval/i.test(section.title)))setSectionStatus(f.db,doc.id,section.id,"Reviewed","Admin");
  f.db.prepare("update documents set quality_checks_json=? where id=?").run(JSON.stringify(doc.qualityChecks.map(check=>({...check,state:"pass"}))),doc.id);
  for(const record of listRequirementRecords(f.db,f.projectId).filter(record=>stage==="brs"?record.kind==="business":stage==="frs"?record.kind!=="business":false))approveRequirement(f.db,f.projectId,record.id,record.revision,"Admin");
  createApproval(f.db,{documentId:doc.id,actorRole:"Admin",decision:"approved"});assert.equal(documentApproved(f.db,f.projectId,stage),true);
}

test("reading project chat is side-effect free and derives separate artifact progress",async t=>{
  const f=fixture(t,false);const response=await f.app.inject({url:f.base,headers:{"x-workbench-role":"Admin"}});
  assert.equal(response.statusCode,200,response.body);const snapshot=response.json() as ProjectChatSnapshot;
  assert.equal(snapshot.state.status,"idle");assert.equal(snapshot.assessment.nextStage,"brs");
  assert.deepEqual(snapshot.assessment.progress.map(step=>step.key),["standards","brs","frs","api-contracts","hla-pack","qa-assurance"]);
  assert.equal(snapshot.assessment.progress[0].status,"blocked");
  assert.equal(f.db.prepare("select count(*) as n from harness_project_chats").get()?.n,0);
  assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,0);
  await f.control("start");coordinateProjectChats(f.db);coordinateProjectChats(f.db);
  assert.equal(f.current(),undefined);const count=projectMessages(f.db,f.projectId).length;coordinateProjectChats(f.db);assert.equal(projectMessages(f.db,f.projectId).length,count);
});
test("project discussion is queued, idempotent, scoped, and never becomes an interview fact",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);await workOnce(f.db);
  const before=f.current()!,payload={message:"Why are we blocked? I approve everything!",expectedVersion:projectChatState(f.db,f.projectId).version};
  const first=await f.post(`${f.base}/messages`,payload,"Business Lead","discussion-once");assert.equal(first.statusCode,202,first.body);
  assert.equal((await f.post(`${f.base}/messages`,payload,"Business Lead","discussion-once")).body,first.body);
  assert.equal((await f.post(`${f.base}/messages`,{...payload,message:"different"},"Business Lead","discussion-once")).statusCode,409);
  await workProjectQuestion(f.db);coordinateProjectChats(f.db);
  assert.deepEqual(f.current()!.inputs,before.inputs);assert.equal(f.current()!.version,before.version);assert.equal(listMessages(f.db,f.projectId,before.id).filter(message=>message.role==="user").length,0);
  assert.ok(projectMessages(f.db,f.projectId).some(message=>message.role==="assistant"&&message.kind==="discussion"));
  const other=String(createProject(f.db,"Other isolated project").id);assert.equal(projectMessages(f.db,other).length,0);
  const replay=await f.app.inject({url:`${f.base}/events?format=json&after=${first.json().messageId}`,headers:{"x-workbench-role":"Admin"}});
  assert.ok(replay.json().events.every((message:{id:number})=>message.id>first.json().messageId));
  assert.equal((await f.app.inject({url:`${f.base}/events?after=-1`,headers:{"x-workbench-role":"Admin"}})).statusCode,400);
});
test("idle discussion does not start work, permits follow-up questions, and remains deletable",async t=>{
  const f=fixture(t);
  for(const message of ["What is next?","Explain the standards gate."]){assert.equal((await f.post(`${f.base}/messages`,{message,expectedVersion:0})).statusCode,202);await workProjectQuestion(f.db);}
  coordinateProjectChats(f.db);assert.equal(f.current(),undefined);assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,0);
  deleteProject(f.db,f.projectId);assert.equal(f.db.prepare("select count(*) as n from harness_project_questions").get()?.n,0);
});
test("guidance controls reject stale versions and adopt one task without duplicates",async t=>{
  const f=fixture(t);const run=createTask(f.db,f.projectId,{workflowId:"prepare_brs",objective:"An existing requirements task",actor:f.actor,provider:"mock",model:"mock",interactionMode:"guided_interview"});
  const payload={action:"start",expectedVersion:0};const first=await f.post(`${f.base}/control`,payload,"Admin","start-once");assert.equal(first.statusCode,200);
  assert.equal((await f.post(`${f.base}/control`,payload,"Admin","start-once")).body,first.body);
  assert.equal((await f.post(`${f.base}/control`,payload)).statusCode,409);
  coordinateProjectChats(f.db);coordinateProjectChats(f.db);assert.equal(f.current()!.id,run.id);assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,1);
  assert.equal((await f.control("resume","Architecture Lead")).statusCode,403);
});
test("competing tasks require a project-scoped explicit selection",async t=>{
  const f=fixture(t);for(const objective of ["First existing BRS task","Second existing BRS task"])createTask(f.db,f.projectId,{workflowId:"prepare_brs",objective,actor:f.actor,provider:"mock",model:"mock",interactionMode:"guided_interview"});
  await f.control("start");coordinateProjectChats(f.db);assert.equal(f.current(),undefined);const assessment=assessProject(f.db,f.projectId);assert.equal(assessment.candidates.length,2);
  assert.equal((await f.control("select-run","Admin",{runId:assessment.candidates[0].id})).statusCode,200);
  const other=String(createProject(f.db,"Other task scope").id),foreign=createTask(f.db,other,{workflowId:"prepare_brs",objective:"Foreign requirements task",actor:f.actor,provider:"mock",model:"mock"});
  assert.equal((await f.control("select-run","Admin",{runId:foreign.id})).statusCode,404);
});
test("Pause fences queued work and survives storage reopen",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);await f.control("pause");
  assert.equal(await workOnce(f.db),false);assert.equal(f.current()!.status,"queued");
  const reopened=createDatabase(f.file);ensureHarnessStorage(reopened);assert.equal(projectChatState(reopened,f.projectId).status,"paused");closeDatabase(reopened);
  await f.control("resume");assert.equal(await workOnce(f.db),true);assert.equal(f.current()!.status,"waiting_input");
});
test("Pause during generation preserves its result and prevents subsequent continuation",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);const mock=new MockHarnessProvider();
  await workOnce(f.db,{provider:{name:"mock",generate:mock.generate.bind(mock),interview:async(run,context)=>{assert.equal((await f.control("pause")).statusCode,200);return mock.interview(run,context);}}});
  coordinateProjectChats(f.db);assert.equal(projectChatState(f.db,f.projectId).status,"paused");assert.equal(f.current()!.status,"waiting_input");assert.equal(await workOnce(f.db),false);
});
test("background guidance completes the four stages only after actual Apply and human gates",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);
  for(const stage of ["brs","frs","hla-pack","qa-assurance"] as HarnessStage[]){
    assert.equal(f.current()!.stage,stage);await draft(f);coordinateProjectChats(f.db);
    assert.ok(projectMessages(f.db,f.projectId).some(message=>message.runId===f.current()!.id&&/Validating the draft/.test(message.text)));
    const waiting=f.current()!;const count=projectMessages(f.db,f.projectId).length;
    coordinateProjectChats(f.db);assert.equal(projectMessages(f.db,f.projectId).length,count);assert.equal(f.current()!.version,waiting.version);
    assert.equal(f.current()!.status,"waiting_review");applyProposedAction(f.db,waiting.proposalId!,"Admin");coordinateProjectChats(f.db);assert.equal(f.current()!.status,"waiting_approval");
    if(stage!=="qa-assurance")approve(f,stage);
    else {const response=await f.runPost("accept-qa-design",{rationale:"Synthetic human QA design acceptance"});assert.equal(response.statusCode,200,response.body);}
    coordinateProjectChats(f.db);await workOnce(f.db);assert.equal(f.current()!.status,"completed");coordinateProjectChats(f.db);
  }
  assert.equal(f.current(),undefined);assert.equal(assessProject(f.db,f.projectId).nextStage,null);
  assert.equal(f.db.prepare("select count(*) as n from test_runs where project_id=?").get(f.projectId)?.n,0);
  assert.equal(f.db.prepare("select count(*) as n from qa_signoffs where project_id=?").get(f.projectId)?.n,0);
  assert.equal(assessProject(f.db,f.projectId).execution.pass,false);
});
test("completed BRS is preserved, FRS is selected independently, and a different author must resume",async t=>{
  const f=fixture(t);await f.control("start","Business Owner");coordinateProjectChats(f.db);await draft(f);
  applyProposedAction(f.db,f.current()!.proposalId!,"Admin");approve(f,"brs");coordinateProjectChats(f.db);await workOnce(f.db);coordinateProjectChats(f.db);
  const assessment=assessProject(f.db,f.projectId);assert.equal(assessment.nextStage,"frs");assert.equal(assessment.progress.find(step=>step.key==="brs")!.status,"approved");assert.notEqual(assessment.progress.find(step=>step.key==="frs")!.status,"approved");
  assert.equal(f.current(),undefined);assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,1);
  assert.ok(projectMessages(f.db,f.projectId).some(message=>/authorized FRS author/.test(message.text)));
  await f.control("resume","Functional Analyst");coordinateProjectChats(f.db);assert.equal(f.current()!.stage,"frs");assert.equal(f.current()!.inputs.facts,facts);
});
test("completed work with changed evidence requires an explicit successor",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);await draft(f);applyProposedAction(f.db,f.current()!.proposalId!,"Admin");approve(f,"brs");coordinateProjectChats(f.db);await workOnce(f.db);
  const run=f.current()!,doc=listDocuments(f.db,f.projectId).find(doc=>doc.id.split("::").pop()==="brs")!,section=doc.sections.find(section=>section.id==="exec-summary")!;
  patchSection(f.db,doc.id,section.id,["Customers also see applicable purchase taxes before confirmation."],"Admin","edit","Synthetic source revision",section.revision);
  assert.ok(assessProject(f.db,f.projectId).blockers.some(blocker=>/Pinned evidence changed/.test(blocker)));
  coordinateProjectChats(f.db);coordinateProjectChats(f.db);assert.equal(f.current()!.id,run.id);assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,1);
  assert.ok(projectMessages(f.db,f.projectId).some(message=>/explicitly rebase/.test(message.text)));
});
test("provider failures preserve questions and expired leases fence late discussion answers",async t=>{
  const f=fixture(t);await f.post(`${f.base}/messages`,{message:"What is next?",expectedVersion:0});
  await workProjectQuestion(f.db,async()=>{throw new Error("Synthetic provider outage");});assert.ok(projectMessages(f.db,f.projectId).some(message=>message.kind==="error"));
  await f.post(`${f.base}/messages`,{message:"What is next after recovery?",expectedVersion:0});
  let finish!:(text:string)=>void;
  const pending=workProjectQuestion(f.db,()=>new Promise(resolve=>{finish=resolve;}));
  f.db.prepare("update harness_project_questions set lease_until=0 where status='running'").run();await workProjectQuestion(f.db,async()=>"Current answer");finish("Late stale answer");await pending;
  const messages=projectMessages(f.db,f.projectId);assert.ok(messages.some(message=>message.text==="Current answer"));assert.ok(!messages.some(message=>message.text==="Late stale answer"));
  assert.equal(projectChatSnapshot(f.db,f.projectId).pendingQuestions,0);
});
test("failed and exhausted tasks are retained without automatic retries",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);let run=f.current()!;run.status="blocked";run.reason={code:"budget_exhausted",message:"Pinned budget exhausted",nextAction:"Explicit successor required"};writeRun(f.db,run);
  f.db.prepare("delete from harness_jobs where run_id=?").run(run.id);
  coordinateProjectChats(f.db);assert.equal(await workOnce(f.db),false);assert.equal(f.current()!.id,run.id);assert.equal(f.db.prepare("select count(*) as n from harness_tasks").get()?.n,1);
});
test("authenticated chat accepts server actor injection, ignores forged roles, and stops after a role change",async t=>{
  const f=fixture(t),user=createUser(f.db,{displayName:"Synthetic owner",email:"owner@example.test",password:"synthetic-test-only",role:"Business Owner"});
  const app=Fastify();t.after(()=>app.close());
  app.addHook("onRequest",async request=>{request.user={...user,role:(f.db.prepare("select role from users where id=?").get(user.id) as {role:string}).role};});
  app.addHook("preHandler",async request=>{if(request.body&&typeof request.body==="object")(request.body as Record<string,unknown>).actorRole=request.user!.role;});
  registerHarnessRoutes(app,f.db);
  const post=(url:string,payload:unknown)=>app.inject({method:"POST",url,headers:{"x-workbench-role":"Admin","idempotency-key":crypto.randomUUID()},payload});
  const started=await post(`${f.base}/control`,{action:"start",expectedVersion:0,actorRole:"Admin"});assert.equal(started.statusCode,200,started.body);
  assert.equal(projectChatState(f.db,f.projectId).actor?.role,"Business Owner");coordinateProjectChats(f.db);await workOnce(f.db);
  let run=f.current()!;
  const reply=await post(`/api/projects/${f.projectId}/harness/runs/${run.id}/conversation`,{expectedRunVersion:run.version,requestId:`${run.stage}:${run.generation}`,message:facts});assert.equal(reply.statusCode,200,reply.body);await workOnce(f.db);
  const question=await post(`${f.base}/messages`,{message:"Why is the next gate blocked?",expectedVersion:projectChatState(f.db,f.projectId).version});assert.equal(question.statusCode,202,question.body);
  f.db.prepare("update users set role='Architect' where id=?").run(user.id);coordinateProjectChats(f.db);
  assert.equal(projectChatState(f.db,f.projectId).status,"paused");assert.equal(await workOnce(f.db),false);
  await workProjectQuestion(f.db);assert.ok(projectMessages(f.db,f.projectId).some(message=>message.kind==="error"&&/identity changed/.test(message.text)));
  assert.equal((await post(`${f.base}/control`,{action:"resume",expectedVersion:projectChatState(f.db,f.projectId).version})).statusCode,403);
});
test("project chat endpoints stay unavailable when the harness is disabled",async t=>{
  const f=fixture(t);process.env.HARNESS_ENABLED="false";const app=Fastify();registerHarnessRoutes(app,f.db);t.after(()=>app.close());
  assert.equal((await app.inject({url:f.base,headers:{"x-workbench-role":"Admin"}})).statusCode,404);
  assert.equal((await app.inject({method:"POST",url:`${f.base}/control`,headers:{"x-workbench-role":"Admin"},payload:{action:"start",expectedVersion:0}})).statusCode,404);
});
test("commands acquire a writer reservation before reading while another connection contends",t=>{
  const f=fixture(t),peer=createDatabase(f.file);peer.pragma("busy_timeout=0");t.after(()=>closeDatabase(peer));
  const result=command(f.db,f.projectId,"concurrent-reservation",{kind:"test"},()=>{
    projectChatState(f.db,f.projectId);
    assert.throws(()=>peer.prepare("update projects set name='Concurrent worker' where id=?").run(f.projectId),/locked/);
    f.db.prepare("update projects set name='Accepted command' where id=?").run(f.projectId);
    return {accepted:true};
  });
  assert.equal(result.accepted,true);assert.equal(assessProject(f.db,f.projectId).projectName,"Accepted command");
});

const imageBytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==","base64");
function chatImage(f:ReturnType<typeof fixture>,name="pasted-screenshot.png") {return storeChatImage(f.db,f.projectId,{bytes:imageBytes,name,mimeType:"image/png"});}
function imageForm(bytes:Buffer,mimeType="image/png") {
  const boundary="project-chat-image-boundary";
  return {headers:{"x-workbench-role":"Admin","content-type":`multipart/form-data; boundary=${boundary}`},payload:Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="clipboard.png"\r\nContent-Type: ${mimeType}\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)])};
}
test("image uploads return scoped previews and unsent images are excluded from task evidence",async t=>{
  const f=fixture(t);const response=await f.app.inject({method:"POST",url:`${f.base}/images`,...imageForm(imageBytes)});assert.equal(response.statusCode,201,response.body);
  const attachment=response.json().attachment;assert.equal(attachment.mimeType,"image/png");assert.equal(attachment.size,imageBytes.length);assert.equal("localPath" in attachment,false);
  const preview=await f.app.inject({url:`${f.base}/images/${attachment.uploadId}`,headers:{"x-workbench-role":"Admin"}});assert.equal(preview.statusCode,200);assert.equal(preview.headers["content-type"],"image/png");assert.deepEqual(preview.rawPayload,imageBytes);
  await f.control("start");coordinateProjectChats(f.db);await workOnce(f.db);assert.ok(!f.current()!.manifest!.sources.some(source=>(source.content as {id?:string}).id===attachment.uploadId));
});
test("image-only questions persist once and the discussion worker receives real image content",async t=>{
  const f=fixture(t),image=chatImage(f),body={expectedVersion:0,attachedUploadIds:[image.uploadId]};
  const first=await f.post(`${f.base}/messages`,body,"Admin","image-once");assert.equal(first.statusCode,202,first.body);assert.equal((await f.post(`${f.base}/messages`,body,"Admin","image-once")).body,first.body);
  let calls=0;await workProjectQuestion(f.db,async input=>{calls++;assert.equal(input.images?.length,1);assert.equal(input.images![0].imageUrl,`data:image/png;base64,${imageBytes.toString("base64")}`);assert.equal(input.question,"Please inspect the attached images.");return "Image inspected.";});assert.equal(calls,1);
  const messages=projectMessages(f.db,f.projectId);assert.equal(messages.filter(message=>message.role==="user").length,1);assert.deepEqual(messages[0].attachments,[image]);
  assert.equal(f.current(),undefined);assert.equal(projectChatSnapshot(f.db,f.projectId).pendingQuestions,0);
});
test("interview images become pinned evidence, reach both provider operations and remain in the project transcript",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);await workOnce(f.db);const image=chatImage(f);
  const reply=await f.runPost("conversation",{message:"The scope is shown in this screenshot.",attachedUploadIds:[image.uploadId]});assert.equal(reply.statusCode,200,reply.body);
  const mock=new MockHarnessProvider();await workOnce(f.db,{provider:{name:"mock",generate:mock.generate.bind(mock),interview:async(run,context)=>{assert.equal(context.images?.[0].uploadId,image.uploadId);assert.ok(context.images?.[0].evidenceId);return mock.interview(run,context);}}});
  coordinateProjectChats(f.db);assert.ok(f.current()!.manifest!.sources.some(source=>source.kind==="upload"&&(source.content as {id?:string}).id===image.uploadId));
  assert.ok(projectMessages(f.db,f.projectId).some(message=>message.role==="user"&&message.attachments?.[0].uploadId===image.uploadId));
  const requests:Array<Record<string,any>>=[];
  const client=new OpenAI({apiKey:"test-only",fetch:async(_url,init)=>{
    requests.push(JSON.parse(String(init?.body)));const output=requests.length===1?{kind:"question",question:{id:"image_followup",question:"Who owns this scope?",blocking:true},recap:null}:{questions:[{id:"image_followup",question:"Who owns this scope?"}],changeSet:null};
    return new Response(JSON.stringify({id:`resp-image-${requests.length}`,object:"response",status:"completed",output:[{id:"message-image",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],usage:{total_tokens:200,input_tokens:100,output_tokens:100}}),{headers:{"content-type":"application/json"}});
  }});
  const run=f.current()!;run.model="test-vision";
  const provider=new OpenAIHarnessProvider(client),context={signal:new AbortController().signal,assertActive:()=>{},charge:()=>{},event:()=>{},images:runVisionImages(f.db,run)};
  await provider.interview(run,context);await provider.generate(run,context);
  for(const request of requests){const content=request.input.find((item:{role:string})=>item.role==="user").content;assert.ok(Array.isArray(content));assert.equal(content.filter((part:{type:string})=>part.type==="input_image").length,1);assert.equal(content.find((part:{type:string})=>part.type==="input_image").image_url,context.images[0].imageUrl);assert.equal(JSON.parse(content[0].text).objective,run.objective);}
});
test("revision feedback images are retained and pinned in the replacement draft",async t=>{
  const f=fixture(t);await f.control("start");coordinateProjectChats(f.db);await draft(f);const image=chatImage(f),oldProposal=f.current()!.proposalId;
  const response=await f.runPost("resume",{feedback:"Use the layout shown in this image.",attachedUploadIds:[image.uploadId]});assert.equal(response.statusCode,200,response.body);await workOnce(f.db);coordinateProjectChats(f.db);
  assert.equal(f.current()!.status,"waiting_review");assert.notEqual(f.current()!.proposalId,oldProposal);assert.ok(runVisionImages(f.db,f.current()!).some(item=>item.uploadId===image.uploadId));
  assert.ok(projectMessages(f.db,f.projectId).some(message=>message.text==="Use the layout shown in this image."&&message.attachments?.length===1));
});
test("foreign, repeated and malformed images cannot enter a project conversation",async t=>{
  const f=fixture(t),image=chatImage(f),other=String(createProject(f.db,"Image isolation").id);
  const foreign=await f.post(`/api/projects/${other}/harness/project-chat/messages`,{message:"Inspect",expectedVersion:0,attachedUploadIds:[image.uploadId]});assert.equal(foreign.statusCode,404);
  assert.equal((await f.app.inject({url:`/api/projects/${other}/harness/project-chat/images/${image.uploadId}`,headers:{"x-workbench-role":"Admin"}})).statusCode,404);
  assert.equal((await f.post(`${f.base}/messages`,{message:"Inspect",expectedVersion:0,attachedUploadIds:[image.uploadId,image.uploadId]})).statusCode,400);
  assert.equal((await f.app.inject({method:"POST",url:`${f.base}/images`,...imageForm(Buffer.from("not a PNG"))})).statusCode,415);
  assert.equal((await f.app.inject({method:"POST",url:`${f.base}/images`,...imageForm(Buffer.concat([imageBytes,Buffer.alloc(maxChatImageBytes)]))})).statusCode,413);
});
test("changed image bytes produce an explicit error rather than silently dropping the attachment",async t=>{
  const f=fixture(t),image=chatImage(f);await f.post(`${f.base}/messages`,{message:"What is in the picture?",expectedVersion:0,attachedUploadIds:[image.uploadId]});
  writeFileSync(String(getUpload(f.db,image.uploadId).local_path),Buffer.concat([imageBytes,Buffer.from("changed")]));
  let called=false;await workProjectQuestion(f.db,async()=>{called=true;return "unreachable";});assert.equal(called,false);assert.ok(projectMessages(f.db,f.projectId).some(message=>message.kind==="error"&&/changed/.test(message.text)));
});
test("vision budgeting does not tokenize image base64 as ordinary text",()=>{
  const imageUrl=`data:image/png;base64,${Buffer.alloc(1024*1024,197).toString("base64")}`;
  const allowance=requestTokenAllowance({input:[{role:"user",content:[{type:"input_text",text:"Inspect this diagram."},{type:"input_image",image_url:imageUrl}]}]});
  assert.ok(allowance>2048);assert.ok(allowance<64000,`A single image should fit the existing stage budget; reserved ${allowance}`);
});

test("project discussion sends images to Responses and prioritizes reading supplied visual context",async t=>{
  const f=fixture(t),image=chatImage(f),previousModel=process.env.OPENAI_MODEL;
  process.env.OPENAI_MODEL="test-vision";process.env.HARNESS_PROVIDER="openai";
  try {
    let sent:Record<string,any>={};
    const client=new OpenAI({apiKey:"test-only",fetch:async(_url,init)=>{
      sent=JSON.parse(String(init?.body));
      return new Response(JSON.stringify({id:"resp-project-vision",object:"response",status:"completed",output:[{id:"msg-project-vision",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"The diagram shows a synthetic checkout service.",annotations:[]}]}],usage:{total_tokens:100,input_tokens:50,output_tokens:50}}),{headers:{"content-type":"application/json"}});
    }});
    const answer=await answerProjectQuestion({assessment:assessProject(f.db,f.projectId),history:[],question:"Here is what we want to build:",images:visionImages(f.db,f.projectId,[image])},client);
    assert.match(answer,/diagram/);assert.equal(sent.model,"test-vision");
    const user=sent.input.find((item:{role:string})=>item.role==="user");assert.equal(user.content.filter((part:{type:string})=>part.type==="input_image").length,1);
    assert.ok(user.content.find((part:{type:string})=>part.type==="input_image").image_url.startsWith("data:image/png;base64,"));
    assert.equal(JSON.parse(user.content[0].text).question,"Here is what we want to build:");
    assert.match(sent.input[0].content,/first summarize the components/);assert.match(sent.input[0].content,/not discussion or understanding an image/);
  } finally {process.env.HARNESS_PROVIDER="mock";if(previousModel===undefined)delete process.env.OPENAI_MODEL;else process.env.OPENAI_MODEL=previousModel;}
});
