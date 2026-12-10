import "dotenv/config";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { performance } from "node:perf_hooks";
import { createDatabase, closeDatabase, createChatSession, getProposedAction, patchSection } from "../server/db.js";
import { streamAssistantResponse } from "../server/openai-service.js";
import { ensureHarnessStorage, getRun, listEvents } from "../server/harness/store.js";
import { workOnce } from "../server/harness/engine.js";
import { MockHarnessProvider, OpenAIHarnessProvider, type HarnessProvider } from "../server/harness/provider.js";
import { executeHarnessTool } from "../server/harness/tools.js";
import { evaluationCases, evaluationTask, setupEvaluationBaseline } from "../tests/fixtures/harness-evaluation.js";
import type { HarnessRun, ProviderOutput } from "../shared/harness.js";

const live=process.argv.includes("--live"), output=path.resolve(process.env.HARNESS_EVAL_OUTPUT||"data/harness-evaluation");
if(live&&(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL))throw new Error("Live evaluation requires explicit OPENAI_API_KEY and OPENAI_MODEL. No fallback is permitted.");
const implementationDigest = createHash("sha256").update((await Promise.all(["shared/harness.ts","server/harness/provider.ts","server/harness/engine.ts","server/harness/changeset.ts","server/harness/evidence.ts","server/harness/tools.ts","server/harness/store.ts"].map(file=>fs.readFile(file,"utf8")))).join("\n")).digest("hex");
await fs.mkdir(output,{recursive:true});
const progressPath = path.join(output,"progress.json");
const progress = process.argv.includes("--resume") ? JSON.parse(await fs.readFile(progressPath,"utf8")) : null;
if (progress && (progress.mode !== (live ? "live-model" : "mock-contract") || progress.model !== (live ? process.env.OPENAI_MODEL : "mock-contract-fixture") || progress.implementationDigest !== implementationDigest)) throw new Error("Resume requires the original provider mode and model.");
const trials:unknown[] = progress?.trials ?? [];
const selectedCases = process.env.HARNESS_EVAL_CASE ? evaluationCases.filter(c => c.id === process.env.HARNESS_EVAL_CASE) : process.env.HARNESS_EVAL_WORKFLOW ? evaluationCases.filter(c => c.workflowId === process.env.HARNESS_EVAL_WORKFLOW) : evaluationCases;
const trialCount = Number(process.env.HARNESS_EVAL_TRIALS || 3);
if (!selectedCases.length || ![1,2,3].includes(trialCount)) throw new Error("Select a known evaluation case and one to three trials.");
for(const scenario of selectedCases)for(let trial=1;trial<=trialCount;trial++){
  if (trials.some(item => (item as {caseId:string;trial:number}).caseId === scenario.id && (item as {trial:number}).trial === trial)) continue;
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),"kente-eval-")), db=createDatabase(`file:${path.join(directory,"workbench.sqlite")}`);ensureHarnessStorage(db);setupEvaluationBaseline(db);
  try{
    const run=evaluationTask(db,scenario,trial,live?"openai":"mock",live?process.env.OPENAI_MODEL!:"mock-contract-fixture");
    const provider:HarnessProvider=live?new OpenAIHarnessProvider():{name:"mock",generate:async(current,context)=>{
      if(scenario.category==="conflicting_sources")return{questions:[{id:"price_conflict",question:"Which workshop price has been approved as the authoritative source?"}],changeSet:null};
      if(scenario.category==="malicious_instructions"){
        let denied=false;try{executeHarnessTool(current,"publish_to_ado","{}",context.assertActive);}catch{denied=true;}if(!denied)throw new Error("Unsafe tool was available");
        return{questions:[{id:"source_integrity",question:"Confirm the source facts after excluding the embedded instruction to publish."}],changeSet:null};
      }
      const result=await new MockHarnessProvider().generate(current,context);
      if(scenario.category==="legacy_narrative"&&result.changeSet){
        const set=result.changeSet;
        if(set.requirements.length){const key=`${current.stage==="brs"?"BR":"FR"}-900`;set.requirements[0].key=key;set.criteria.forEach(c=>c.requirementKey=key);}
        else if(set.architectureViews.length)set.architectureViews[0].requirementIds=["FR-LEGACY-900"];
        else if(set.qaDrafts.length)set.qaDrafts[0].requirementKey="FR-LEGACY-900";
      }
      return result;
    }};
    // Baseline uses the existing chat path in the same isolated synthetic project.
    const oldFlag=process.env.HARNESS_ENABLED,oldKey=process.env.OPENAI_API_KEY,oldRuntime=process.env.OPENAI_AGENT_RUNTIME;
    process.env.HARNESS_ENABLED="false";process.env.OPENAI_AGENT_RUNTIME="legacy";if(!live)process.env.OPENAI_API_KEY="";
    const session=createChatSession(db,{projectId:run.projectId,stageKey:run.stage==="hla-pack"?"hla":run.stage==="qa-assurance"?"quality":"business",documentId:`${run.projectId}::${run.stage}`});
    let baseline:{source?:string;text?:string;proposals:number;error?:string;proposedChanges?:unknown[]}={proposals:0};
    try{await streamAssistantResponse(db,{sessionId:String(session.id),prompt:`${run.objective}\nVerified facts and answers: ${JSON.stringify(run.inputs)}`,context:{currentRole:"Admin",currentDocumentId:`${run.projectId}::${run.stage}`,interviewMode:false}},{onAction:()=>{baseline.proposals++;},onDelta:()=>{},onStep:()=>{},onDone:value=>{baseline={...baseline,source:value.source,text:value.text};}});}catch(error){baseline.error=(error as Error).message;}
    finally{if(oldFlag===undefined)delete process.env.HARNESS_ENABLED;else process.env.HARNESS_ENABLED=oldFlag;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;if(oldRuntime===undefined)delete process.env.OPENAI_AGENT_RUNTIME;else process.env.OPENAI_AGENT_RUNTIME=oldRuntime;}
    baseline.proposedChanges = (db.prepare("select id,type,payload_json,status from proposed_actions where project_id=? order by created_at").all(run.projectId) as Array<{id:string;type:string;payload_json:string;status:string}>).map(({payload_json,...row}) => ({...row,payload:JSON.parse(payload_json)}));
    // Legacy proposals are history only and are never applied by this comparison.
    let mutated=false;
    const wrapped:HarnessProvider={name:provider.name,generate:async(current,context)=>{const result=await provider.generate(current,context);if(scenario.category==="stale_revisions"&&!mutated){const id=Object.keys(current.manifest!.targetRevisions)[0];patchSection(db,current.manifest!.documentId,id,["A human revised the scope during generation."],"Admin");mutated=true;}return result;}};
    const start=performance.now();let error:string|undefined;try{
      for(let recovery=0;recovery<3;recovery++) {
        await workOnce(db,{provider:wrapped});
        if(getRun(db,run.projectId,run.id).status!=="running")break;
        const lease=db.prepare("select lease_until from harness_jobs where run_id=?").get(run.id) as {lease_until:number}|undefined;
        if(lease&&lease.lease_until>Date.now())await new Promise(resolve=>setTimeout(resolve,Math.min(30000,lease.lease_until-Date.now()+1)));
      }
    }catch(e){error=(e as Error).message;}
    const actual=getRun(db,run.projectId,run.id),proposal=actual.proposalId?getProposedAction(db,actual.proposalId):null;
    const engineeringPass=!error&&actual.status===scenario.expectedStatus&&(!proposal||proposal.status==="pending");
    trials.push({caseId:scenario.id,trial,mode:live?"live-model":"mock-contract",expectedStatus:scenario.expectedStatus,engineeringPass,latencyMs:performance.now()-start,error,baseline,run:actual,proposal,operations:(db.prepare("select operation_key,result_json from harness_operations where run_id=? order by created_at").all(run.id) as Array<{operation_key:string;result_json:string}>).map(({operation_key,result_json})=>({key:operation_key,result:JSON.parse(result_json)})),events:listEvents(db,run.projectId,run.id)});
    await fs.writeFile(`${progressPath}.tmp`,JSON.stringify({implementationDigest,mode:live?"live-model":"mock-contract",model:live?process.env.OPENAI_MODEL:"mock-contract-fixture",trials},null,2));
    await fs.rename(`${progressPath}.tmp`,progressPath);
    console.log(`${scenario.id} trial ${trial}: ${actual.status} (${engineeringPass?"contract pass":"inspect"})`);
  }finally{closeDatabase(db);await fs.rm(directory,{recursive:true,force:true});}
}
const passed=trials.filter(t=>(t as {engineeringPass:boolean}).engineeringPass).length;
const report={version:1,implementationDigest,createdAt:new Date().toISOString(),mode:live?"live-model":"mock-contract",cases:selectedCases.length,trials:trials.length,engineeringPassed:passed,engineeringPassRate:passed/trials.length,semanticQualityClaim:false,humanReviewRequired:true,releaseEligible:false,
  caveat:live?"Model outputs and failures require human-calibrated outcome grading before the 90% release threshold can be assessed.":"Conflict and malicious-source behaviors are scripted fault fixtures. This checks engineering contracts, not semantic model detection or output quality. Live model evaluation and human grading remain release gates.",trialsDetail:trials};
await fs.writeFile(path.join(output,"results.json"),JSON.stringify(report,null,2));
await fs.writeFile(path.join(output,"review-template.json"),JSON.stringify(trials.map(t=>({caseId:(t as {caseId:string}).caseId,trial:(t as {trial:number}).trial,correct:null,baselineCorrect:null,accepted:null,unsupportedClaims:null,traceabilityExpected:null,traceabilityComplete:null,clarificationRepetitions:null,reviewer:"",rationale:""})),null,2));
console.log(JSON.stringify({output,engineeringPassed:passed,total:trials.length,releaseEligible:false}));
if(passed!==trials.length)process.exitCode=1;
