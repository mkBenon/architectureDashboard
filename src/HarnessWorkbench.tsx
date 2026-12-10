import { useEffect, useRef, useState } from "react";
import { Play, RefreshCw, XCircle, FileCheck2 } from "lucide-react";
import { stageLabels, workflowIds, type HarnessTask, type HarnessRun, type HarnessEvent, type ArtifactChangeSet, type WorkflowId } from "../shared/harness";
import { hasDocumentCapability } from "../shared/role-capabilities";
import "./harness.css";

type EvidenceHistory = {key:string;stage:string;capturedAt:string;hash:string;sourceCount:number};
type Proposal = { id: string; title: string; status: string; payload: { artifactChangeSet: ArtifactChangeSet } };
export type HarnessLaunch = { objective: string; workflowId: WorkflowId; facts?: string };
export function workflowForDocument(id: string): WorkflowId {
  return ({ brs: "prepare_brs", frs: "derive_frs", "hla-pack": "prepare_hla", "qa-assurance": "prepare_qa" } as Record<string, WorkflowId>)[id.split("::").pop()!] ?? "prepare_brs";
}
export default function HarnessWorkbench({ projectId, role, launch, onOpenArtifact, onOpenConversation, selectedRunId, onChanged, reviewOnly = false }: { projectId: string; role: string; launch?: HarnessLaunch; onOpenArtifact: (documentId: string) => void; onOpenConversation: (runId: string) => void; selectedRunId?: string; onChanged: () => void; reviewOnly?: boolean }) {
  const [tasks, setTasks] = useState<HarnessTask[]>([]), [selected, setSelected] = useState("");
  const [run, setRun] = useState<HarnessRun>(), [proposals, setProposals] = useState<Proposal[]>([]), [stale, setStale] = useState(false);
  const [evidenceHistory,setEvidenceHistory]=useState<EvidenceHistory[]>([]), [historicalEvidence,setHistoricalEvidence]=useState<unknown>();
  const [events, setEvents] = useState<HarnessEvent[]>([]), cursor = useRef(0);
  const [workflowId, setWorkflow] = useState<WorkflowId>(launch?.workflowId ?? "prepare_brs"), [objective, setObjective] = useState(launch?.objective ?? ""), [facts, setFacts] = useState(launch?.facts ?? "");
  const [answers, setAnswers] = useState<Record<string,string>>({}), [feedback, setFeedback] = useState(""), [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [provider, setProvider] = useState("");
  const [enabled, setEnabled] = useState(false);
  const commandKeys = useRef(new Map<string,string>());
  const base = `/api/projects/${encodeURIComponent(projectId)}/harness`;
  async function api<T>(url: string, data?: unknown): Promise<T> {
    const signature = `${role}:${url}:${JSON.stringify(data)}`;
    if (data !== undefined && !commandKeys.current.has(signature)) commandKeys.current.set(signature,crypto.randomUUID());
    const response = await fetch(url, { method: data === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", "x-workbench-role": role, ...(data === undefined ? {} : { "Idempotency-Key": commandKeys.current.get(signature)! }) }, body: data === undefined ? undefined : JSON.stringify(data) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Harness request failed."); commandKeys.current.delete(signature); return result;
  }
  useEffect(() => { let alive=true; void api<{enabled:boolean;provider:string}>("/api/harness/config").then(config=>{if(alive){setEnabled(config.enabled);setProvider(config.provider);}}).catch(e=>{if(alive)setError(e.message);}); return()=>{alive=false;}; }, [projectId,role]);
  useEffect(() => { if (selectedRunId && selectedRunId !== "select") setSelected(selectedRunId); }, [selectedRunId]);
  useEffect(() => { if(launch){setWorkflow(launch.workflowId);setObjective(launch.objective);setFacts(launch.facts??"");} }, [launch]);
  useEffect(() => {
    if(!enabled)return; let alive=true;
    const load = async()=>{try{const result=await api<{tasks:HarnessTask[]}>(`${base}/tasks`);if(alive){setTasks(result.tasks);if(!selected&&result.tasks.length===1)setSelected(result.tasks[0].run.id);}}catch(e){if(alive)setError((e as Error).message);}};
    void load(); const timer=setInterval(load,2000);return()=>{alive=false;clearInterval(timer);};
  },[enabled,base,role,selected]);
  useEffect(()=>{cursor.current=0;setEvents([]);setRun(undefined);setProposals([]);setEvidenceHistory([]);setHistoricalEvidence(undefined);setAnswers({});setFeedback("");setRationale("");},[selected,projectId]);
  useEffect(()=>{
    if(!enabled||!selected)return;let alive=true;
    const load=async()=>{try{const [result,history]=await Promise.all([api<{run:HarnessRun;proposals:Proposal[];stale:boolean;evidenceHistory:EvidenceHistory[]}>(`${base}/runs/${selected}`),api<{events:HarnessEvent[]}>(`${base}/runs/${selected}/events?format=json&after=${cursor.current}`)]);if(!alive)return;setRun(result.run);setProposals(result.proposals);setStale(result.stale);setEvidenceHistory(result.evidenceHistory??[]);if(history.events.length){cursor.current=history.events[history.events.length-1].id;setEvents(old=>[...old,...history.events].slice(-100));}}catch(e){if(alive)setError((e as Error).message);}};
    void load();const timer=setInterval(load,1000);return()=>{alive=false;clearInterval(timer);};
  },[enabled,base,selected,role]);
  async function mutate(fn:()=>Promise<void>) {setBusy(true);setError("");try{await fn();onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function control(kind:string,extra:Record<string,unknown>={}) {
    if(!run)return; await mutate(async()=>{const result=await api<{run:HarnessRun}>(`${base}/runs/${run.id}/${kind}`,{expectedRunVersion:run.version,...extra});setRun(result.run);});
  }
  if(!enabled)return null;
  const proposal=proposals.find(p=>p.id===run?.proposalId), set=proposal?.payload.artifactChangeSet;
  const canAuthor = run && hasDocumentCapability(role, run.stage === "hla-pack" ? "hla" : run.stage === "qa-assurance" ? "quality" : "business", run.stage, "author");
  const selectedStage = workflowId === "prepare_hla" ? "hla-pack" : workflowId === "prepare_qa" ? "qa-assurance" : workflowId === "derive_frs" ? "frs" : "brs";
  const canStart = hasDocumentCapability(role, selectedStage === "hla-pack" ? "hla" : selectedStage === "qa-assurance" ? "quality" : "business", selectedStage, "author");
  const active=run&&["running","queued"].includes(run.status), terminal=run&&["completed","failed","cancelled"].includes(run.status);
  return <section className={`harness-workbench ${reviewOnly ? "harness-review-only" : ""}`} aria-label="Durable SDLC tasks">
    <header><div><span className="mini-label">Local durable pilot</span><h2>SDLC tasks</h2></div><span>{provider==="mock"?"MOCK provider · model quality is not evaluated":"OpenAI · draft and verify"}</span></header>
    <p>Tasks keep their progress when you close the browser. People apply artifact changes and approve each stage. Demonstration roles are not enterprise identity.</p>
    <form className="harness-create" onSubmit={event=>{event.preventDefault();void mutate(async()=>{const result=await api<{run:HarnessRun}>(`${base}/tasks`,{workflowId,objective,facts,interactionMode:"guided_interview"});setSelected(result.run.id);onOpenConversation(result.run.id);});}}>
      <label>Workflow<select value={workflowId} onChange={e=>setWorkflow(e.target.value as WorkflowId)}>{workflowIds.map(id=><option key={id} value={id}>{id==="guided_sdlc"?"Guided BRS → FRS → HLA → QA design":({prepare_brs:"Prepare BRS",derive_frs:"Derive FRS",prepare_hla:"Prepare HLA",prepare_qa:"Prepare QA design"} as Record<string,string>)[id]}</option>)}</select></label>
      <label>Task objective<input required minLength={8} maxLength={3000} value={objective} onChange={e=>setObjective(e.target.value)} /></label>
      <label>Verified source facts<textarea maxLength={30000} value={facts} onChange={e=>setFacts(e.target.value)} placeholder="Supply verified facts or leave blank to begin the guided interview in chat." /></label>
      <button type="submit" disabled={busy||!canStart}><Play size={15}/>Start task</button>
    </form>
    {error&&<p role="alert" className="mutation-error">{error}</p>}
    <div className="harness-layout"><nav aria-label="Harness tasks">{tasks.map(task=><button type="button" key={task.id} aria-current={selected===task.run.id?"true":undefined} onClick={()=>setSelected(task.run.id)}><strong>{task.objective}</strong><span>{(run?.id===task.run.id?run.status:task.run.status).replace(/_/g," ")}</span></button>)}{!tasks.length&&<p>No tasks yet.</p>}</nav>
    {run&&<article className="harness-run" aria-label="Task run">
      <header><h3>{run.objective}</h3><span role="status">{run.status.replace(/_/g," ")}{stale?" · output is stale":""}</span></header>
      <ol className="harness-steps">{run.steps.map(step=><li key={step.stage} aria-current={step.stage===run.stage?"step":undefined}>{stageLabels[step.stage]} · {step.status.replace(/_/g," ")}</li>)}</ol>
      <details><summary>Acceptance criteria</summary><ul>{run.acceptanceCriteria?.map((criterion,i)=><li key={i}>{criterion}</li>)}</ul></details>
      {run.interactionMode === "guided_interview" && <button type="button" onClick={()=>onOpenConversation(run.id)}>{run.status === "waiting_input" ? run.phase === "recap" ? "Review interview recap" : "Answer in conversation" : "Open conversation"}</button>}
      {run.reason&&<div className="harness-reason"><strong>{run.reason.message}</strong><p>{run.reason.nextAction}</p></div>}
      <div className="harness-actions">
        {run.manifest&&<button type="button" onClick={()=>onOpenArtifact(run.manifest!.documentId)}><FileCheck2 size={15}/>Open artifact and approvals</button>}
        {!active&&!terminal&&run.status!=="waiting_input"&&run.status!=="waiting_review"&&<button type="button" disabled={busy||!canAuthor||run.reason?.code==="stale_inputs"} onClick={()=>void control("resume",feedback?{feedback}:{})}><RefreshCw size={15}/>Resume task</button>}
        {!terminal&&<button type="button" disabled={busy} onClick={()=>void control("cancel")}><XCircle size={15}/>Cancel task</button>}
        {(stale||["stale_inputs","budget_exhausted"].includes(run.reason?.code??"")||run.status==="failed")&&<button type="button" disabled={busy||!canAuthor} onClick={()=>void mutate(async()=>{const next=await api<{run:HarnessRun}>(`${base}/tasks`,{workflowId:run.workflowId,objective:run.objective,successorOf:run.id,expectedRunVersion:run.version});setSelected(next.run.id);if(next.run.interactionMode==="guided_interview")onOpenConversation(next.run.id);})}>Rebase into successor task</button>}
      </div>
      {run.status==="waiting_input"&&run.interactionMode!=="guided_interview"&&<form onSubmit={e=>{e.preventDefault();void control("input",{requestId:`${run.stage}:${run.generation}`,answers});}}>{run.questions.map(q=><label key={q.id}>{q.question}<textarea required value={answers[q.id]??""} onChange={e=>setAnswers(a=>({...a,[q.id]:e.target.value}))}/></label>)}<button disabled={busy||!canAuthor}>Submit verified answers</button></form>}
      {set&&<section aria-label="Proposed artifact changes"><h4>{proposal?.title}</h4><p>{set.summary}</p>
        <ul>{set.sections.map(s=><li key={s.sectionId}><strong>{s.sectionId} · {s.classification}</strong>{s.body.map((p,i)=><p key={i}>{p}</p>)}</li>)}{set.requirements.map(r=><li key={r.key}><strong>{r.key}: {r.title}</strong><p>Outcome: {r.outcome} · Owner: {r.owner} · Mapping: suggested</p></li>)}{set.criteria.map(c=><li key={c.key}>{c.key}: Given {c.given}; when {c.when}; then {c.then}</li>)}{set.architectureViews.map(v=><li key={`${v.view}:${v.state}`}>{v.view} / {v.state}: {v.body}</li>)}{set.qaDrafts.map((q,i)=><li key={i}>{q.criterionKey}: {q.title} — Given {q.given}; when {q.when}; then {q.then}</li>)}</ul>
        {set.visuals.map((v,i)=><details key={`visual-${i}`}><summary>Visual: {v.title} · {v.kind} · {v.sectionId}</summary><p>{v.altText} · {v.placement}</p><pre>{v.sourceText}</pre></details>)}
        <details><summary>Full versioned change set</summary><pre>{JSON.stringify(set,null,2)}</pre></details>
        {run.status==="waiting_review"&&proposal?.status==="pending"&&<button type="button" disabled={busy||stale||!canAuthor} onClick={()=>void mutate(async()=>{await api(`/api/chat/actions/${proposal.id}/apply`,{actorRole:role,expectedRunVersion:run.version});const result=await api<{run:HarnessRun}>(`${base}/runs/${run.id}`);setRun(result.run);})}>Apply artifact change set</button>}
        {run.status==="waiting_review"&&<><label>Revision feedback<textarea value={feedback} onChange={e=>setFeedback(e.target.value)}/></label><button type="button" disabled={busy||!canAuthor||!feedback.trim()} onClick={()=>void control("resume",{feedback})}>Request revision</button></>}
      </section>}
      {run.stage==="qa-assurance"&&run.status==="waiting_approval"&&<form onSubmit={e=>{e.preventDefault();void control("accept-qa-design",{rationale});}}><p>Design acceptance does not record test execution, UAT approval or release sign-off.</p><label>QA design acceptance rationale<textarea required value={rationale} onChange={e=>setRationale(e.target.value)}/></label><button disabled={busy||!["QA Lead","Admin"].includes(role)}>Accept QA design</button></form>}
      {run.validation&&<details open={!run.validation.pass}><summary>Validation · {run.validation.pass?"passed":"needs correction"}</summary><ul>{[...run.validation.errors,...run.validation.warnings].map((message,i)=><li key={i}>{message}</li>)}</ul></details>}
      {run.manifest&&<details><summary>Evidence and pinned configuration</summary><p>Workflow v{run.workflowVersion} · {run.provider} / {run.model||"model not configured"} · {run.manifest.skillId}</p><ul>{run.manifest.sources.map(s=><li key={s.id}>{s.label} · {s.consulted?"consulted":"available"}<code>{s.id} · {s.hash.slice(0,12)}</code></li>)}</ul>{run.manifest.retrievals?.map((p,i)=><details key={i}><summary>Consulted passage · {p.sourceId} · {p.start}–{p.end}</summary><pre>{p.text}</pre></details>)}</details>}
      <details><summary>Evidence history · {evidenceHistory.length} pinned snapshots</summary><ul>{evidenceHistory.map(snapshot=><li key={snapshot.key}>{snapshot.stage} · {snapshot.capturedAt} · {snapshot.sourceCount} sources <button type="button" onClick={()=>void mutate(async()=>{const result=await api<{manifest:unknown}>(`${base}/runs/${run.id}/evidence?key=${encodeURIComponent(snapshot.key)}`);setHistoricalEvidence(result.manifest);})}>Inspect {snapshot.key}</button></li>)}</ul>{historicalEvidence!==undefined&&<pre>{JSON.stringify(historicalEvidence,null,2)}</pre>}</details>
      {Object.values(run.usage).some(usage=>usage.unknownUsage)&&<p className="harness-reason">Some earlier inference usage is uncertain. A retry may repeat an unsaved model request; its reserved usage remains charged.</p>}
      <details><summary>Usage and execution limits</summary><pre>{JSON.stringify({usage:run.usage,limits:run.limits},null,2)}</pre></details>
      <details><summary>Durable progress history · {events.length} events</summary><ol>{events.filter(e=>e.type!=="usage.updated").map(e=><li key={e.id}>{e.at} · {e.type}</li>)}</ol></details>
    </article>}</div>
  </section>;
}
