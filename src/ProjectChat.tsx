import { useEffect, useRef, useState } from "react";
import { interviewAnswers, interviewRequestId, stageLabels, chatImageTypes, maxChatImages, maxChatImageBytes, type ChatImageAttachment, type ProjectChatSnapshot, type ProjectChatMessage } from "../shared/harness";
import { hasDocumentCapability } from "../shared/role-capabilities";
import ChatImage from "./ChatImage";
import "./harness.css";

type Binding = {runId:string;version:number;requestId:string};
type Mode = "ask" | "answer" | "revision";
type Draft = {text:string;mode:Mode;supersedes:string;binding?:Binding;projectVersion?:number;attachments?:ChatImageAttachment[]};
export default function ProjectChat({projectId,role,onReview,onOpenArtifact}: {
  projectId:string;role:string;onReview:(runId:string)=>void;onOpenArtifact:(documentId:string)=>void;
}) {
  const base=`/api/projects/${encodeURIComponent(projectId)}/harness`;
  const storageKey=`project-chat:${projectId}:${role}`;
  const commandStorageKey=`${storageKey}:commands`;
  const [snapshot,setSnapshot]=useState<ProjectChatSnapshot>(),[messages,setMessages]=useState<ProjectChatMessage[]>([]);
  const [draft,setDraft]=useState<Draft>(()=>{try{return JSON.parse(sessionStorage.getItem(storageKey)??"null")??{text:"",mode:"ask",supersedes:""};}catch{return {text:"",mode:"ask",supersedes:""};}});
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[clock,setClock]=useState(Date.now());
  const [uploading,setUploading]=useState(false),fileInput=useRef<HTMLInputElement>(null),uploadLock=useRef(false);
  const attachments=draft.attachments??[];
  const cursor=useRef(0),scroll=useRef<HTMLDivElement>(null),follow=useRef(true),alive=useRef(true);
  const keys=useRef<Map<string,string>>();
  if(!keys.current){try{keys.current=new Map(JSON.parse(sessionStorage.getItem(commandStorageKey)??"[]"));}catch{keys.current=new Map();}}
  function rememberCommands(){try{sessionStorage.setItem(commandStorageKey,JSON.stringify([...keys.current!]));}catch{/* Sending remains available if browser storage is full. */}}
  const loadSequence=useRef(0);
  async function request<T>(url:string,body?:unknown):Promise<T> {
    const signature=`${url}:${JSON.stringify(body)}`;
    if(body!==undefined&&!keys.current!.has(signature)){keys.current!.set(signature,crypto.randomUUID());rememberCommands();}
    const response=await fetch(url,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json","x-workbench-role":role,...(body===undefined?{}:{"Idempotency-Key":keys.current!.get(signature)!})},body:body===undefined?undefined:JSON.stringify(body)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error??"Could not load project chat.");
    if(body!==undefined){keys.current!.delete(signature);rememberCommands();}return result;
  }
  async function load() {
    const sequence=++loadSequence.current;
    const value=await request<ProjectChatSnapshot>(`${base}/project-chat?after=${cursor.current}`);
    if(!alive.current||sequence!==loadSequence.current)return;
    cursor.current=value.cursor;
    setSnapshot(value);
    setMessages(old=>{const merged=new Map(old.map(message=>[message.id,message]));value.messages.forEach(message=>merged.set(message.id,message));return [...merged.values()].sort((a,b)=>a.id-b.id);});
    return value;
  }
  useEffect(()=>{
    alive.current=true;let pending=false;
    const refresh=async()=>{if(pending)return;pending=true;try{await load();}catch(e){if(alive.current)setError((e as Error).message);}finally{pending=false;}};
    void refresh();const timer=setInterval(()=>{setClock(Date.now());void refresh();},1000);
    return()=>{alive.current=false;clearInterval(timer);};
  },[base,role]);
  useEffect(()=>{try{sessionStorage.setItem(storageKey,JSON.stringify(draft));}catch{/* Draft storage is best-effort; the visible reply remains editable. */}},[storageKey,draft]);
  useEffect(()=>{if(follow.current&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[messages.length]);
  const run=snapshot?.run;
  const waiting=run?.status==="waiting_input"&&run.interactionMode==="guided_interview";
  const canAuthor=run&&hasDocumentCapability(role,run.stage==="hla-pack"?"hla":run.stage==="qa-assurance"?"quality":"business",run.stage,"author");
  const binding=():Binding|undefined=>run?{runId:run.id,version:run.version,requestId:interviewRequestId(run)}:undefined;
  const chooseMode=(mode:Mode)=>setDraft(old=>({...old,mode,binding:mode==="ask"?undefined:binding(),supersedes:""}));
  async function mutate(operation:()=>Promise<void>) {
    if(busy)return;setBusy(true);setError("");
    try{await operation();await load();}catch(e){if(alive.current)setError((e as Error).message);}finally{if(alive.current)setBusy(false);}
  }
  function checkBinding() {
    const target=draft.binding??binding();
    if(!run||!target||target.runId!==run.id||target.version!==run.version||target.requestId!==interviewRequestId(run))throw new Error("The task changed while you were writing. Your message is retained. Review the current task and choose Use current task.");
    return target;
  }
  async function addImages(files:File[]) {
    if(!files.length||busy)return;
    if(uploadLock.current){setError("Wait for the current image upload to finish, then paste again.");return;}
    if(files.length+attachments.length>maxChatImages){setError(`Attach up to ${maxChatImages} images per message.`);return;}
    if(files.some(file=>!chatImageTypes.includes(file.type as typeof chatImageTypes[number]))){setError("Paste or choose PNG, JPEG or WebP images.");return;}
    if(files.some(file=>!file.size||file.size>maxChatImageBytes)){setError("Each image must be between 1 byte and 5 MB.");return;}
    uploadLock.current=true;setUploading(true);setError("");
    setDraft(old=>({...old,binding:old.mode!=="ask"?old.binding??binding():undefined}));
    try {
      for(const file of files) {
        const form=new FormData();form.append("file",file,file.name||`pasted-${Date.now()}.png`);
        const response=await fetch(`${base}/project-chat/images`,{method:"POST",headers:{"x-workbench-role":role},body:form});
        const result=await response.json();if(!response.ok)throw new Error(result.error??"Could not upload the image.");
        if(alive.current)setDraft(old=>({...old,attachments:[...(old.attachments??[]),result.attachment]}));
        else {try{const saved=JSON.parse(sessionStorage.getItem(storageKey)??"null");if(saved)sessionStorage.setItem(storageKey,JSON.stringify({...saved,attachments:[...(saved.attachments??[]),result.attachment]}));}catch{/* Keep late uploads scoped to their original project. */}}
      }
    } catch(e){if(alive.current)setError((e as Error).message);}
    finally{uploadLock.current=false;if(alive.current)setUploading(false);}
  }
  async function send(unknown=false) {
    if(!snapshot||uploading||busy)return;
    const images=attachments.length?{attachedUploadIds:attachments.map(image=>image.uploadId)}:{};
    const projectVersion=draft.projectVersion??snapshot.state.version;
    if(draft.mode==="ask")setDraft(old=>({...old,projectVersion}));
    await mutate(async()=>{
      if(draft.mode==="ask")await request(`${base}/project-chat/messages`,{message:draft.text.trim(),expectedVersion:projectVersion,...images});
      else {
        const target=checkBinding();
        if(draft.mode==="revision") {
          await request(`${base}/runs/${target.runId}/resume`,{expectedRunVersion:target.version,feedback:draft.text.trim()||"Please revise using the attached images.",...images});
        } else {
          const result=await request<{run:{status:string;reason?:{message:string}}}>(`${base}/runs/${target.runId}/conversation`,{expectedRunVersion:target.version,requestId:target.requestId,message:unknown?"I don't know yet":draft.text.trim(),disposition:unknown?"unknown":"answer",...(draft.supersedes?{supersedes:draft.supersedes}:{}),...images});
          if(result.run.status!=="queued")throw new Error(result.run.reason?.message??"The task paused before accepting your answer.");
        }
      }
      if(alive.current)setDraft({text:"",mode:"ask",supersedes:""});
      else {try{const saved=JSON.parse(sessionStorage.getItem(storageKey)??"null");if(saved?.text===draft.text&&saved?.mode===draft.mode&&JSON.stringify((saved?.attachments??[]).map((image:ChatImageAttachment)=>image.uploadId))===JSON.stringify(attachments.map(image=>image.uploadId)))sessionStorage.removeItem(storageKey);}catch{/* Do not affect another project's draft. */}}
    });
  }
  const active=run&&["running","queued"].includes(run.status);
  const started=messages.filter(message=>message.runId===run?.id&&message.kind==="progress").slice(-1)[0]?.at??run?.createdAt;
  return <aside className="agent-panel stage-assistant-card harness-conversation project-chat" aria-label="Project chat">
    <header className="panel-heading"><div><p className="eyebrow">Project guide {run?.provider==="mock"?"· MOCK":""}</p><h2>{snapshot?.assessment.projectName??"Project chat"}</h2></div><span role="status">{snapshot?.state.status??"Loading"}</span></header>
    {snapshot&&<>
      <ol className="project-chat-progress" aria-label="Project progress">{snapshot.assessment.progress.map(step=><li key={step.key} data-status={step.status}><strong>{step.label}</strong><span>{step.status.replace(/_/g," ")}</span></li>)}</ol>
      <div className="harness-actions">
        <button type="button" disabled={busy} onClick={()=>void mutate(async()=>{await request(`${base}/project-chat/control`,{action:snapshot.state.status==="idle"?"start":snapshot.state.status==="paused"?"resume":"pause",expectedVersion:snapshot.state.version});})}>{snapshot.state.status==="idle"?"Start guided work":snapshot.state.status==="paused"?"Resume guidance":"Pause guidance"}</button>
        {snapshot.state.status==="enabled"&&snapshot.state.actor?.role!==role&&<button type="button" disabled={busy} onClick={()=>void mutate(async()=>{await request(`${base}/project-chat/control`,{action:"resume",expectedVersion:snapshot.state.version});})}>Continue as {role}</button>}
      </div>
      <div className="assistant-scroll-body" ref={scroll} onScroll={()=>{const el=scroll.current;if(el)follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
        <section aria-label="Project assessment" className="interview-focus-card"><h3>Where we are</h3><p>{snapshot.assessment.summary}</p><p>{snapshot.assessment.nextAction}</p>{snapshot.assessment.blockers.length>0&&<details><summary>Current blockers</summary><ul>{snapshot.assessment.blockers.map((blocker,i)=><li key={i}>{blocker}</li>)}</ul></details>}</section>
        {!run&&snapshot.assessment.candidates.length>1&&<section aria-label="Choose project task"><h3>Choose an existing task</h3>{snapshot.assessment.candidates.map(task=><button type="button" key={task.id} disabled={busy} onClick={()=>void mutate(async()=>{await request(`${base}/project-chat/control`,{action:"select-run",runId:task.id,expectedVersion:snapshot.state.version});})}>{task.objective} · {task.status.replace(/_/g," ")}</button>)}</section>}
        <div className="chat-stream" aria-label="Project transcript" aria-live="polite" aria-relevant="additions">{messages.map(message=><div className={`message ${message.role} project-message-${message.kind}`} key={message.id}><span className="message-role">{message.role==="user"?"You":"Project guide"}{message.stage?` · ${stageLabels[message.stage]}`:""} · {new Date(message.at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</span><p>{message.text}</p>{message.attachments?.length&&<div className="project-chat-images" aria-label="Message images">{message.attachments.map(image=><ChatImage key={image.uploadId} attachment={image} projectId={projectId} role={role}/>)}</div>}{message.kind==="proposal"&&message.runId&&<button type="button" onClick={()=>onReview(message.runId!)}>Review this draft</button>}</div>)}</div>
        {active&&<p role="status">{snapshot.state.status==="paused"?"Pausing at the next saved boundary":"Working on the current task"} · {started?Math.max(0,Math.floor((clock-Date.parse(started))/1000)):0}s since the last recorded milestone</p>}
        {snapshot.pendingQuestions>0&&<p role="status">Answering {snapshot.pendingQuestions} project question{snapshot.pendingQuestions===1?"":"s"}…</p>}
        {waiting&&run.questions[0]&&<section className="interview-focus-card" aria-label="Current project question"><h3>Input needed</h3><p>{run.questions[0].question}</p><button type="button" disabled={busy||!canAuthor} onClick={()=>chooseMode("answer")}>Answer current question</button></section>}
        {waiting&&run.phase==="recap"&&run.recap&&<section className="interview-focus-card" aria-label="Project interview recap"><h3>Review before drafting</h3><h4>Captured facts</h4><ul>{run.recap.facts.map((fact,i)=><li key={i}>{fact}</li>)}</ul><h4>Unknowns</h4><p>{run.recap.unknowns.join("; ")||"None recorded."}</p><h4>Drafting blockers</h4><p>{run.recap.blockers.join("; ")||"No drafting blockers."}</p><div className="harness-actions"><button type="button" disabled={busy||uploading||attachments.length>0||!canAuthor||Boolean(draft.text.trim())||run.recap.blockers.length>0} onClick={()=>void mutate(async()=>{const result=await request<{run:{status:string;reason?:{message:string}}}>(`${base}/runs/${run.id}/prepare-draft`,{expectedRunVersion:run.version,requestId:interviewRequestId(run)});if(result.run.status!=="queued")throw new Error(result.run.reason?.message??"The task paused.");})}>Prepare draft</button><button type="button" disabled={busy||!canAuthor} onClick={()=>chooseMode("answer")}>Correct captured facts</button></div></section>}
        {run?.reason&&<p className="harness-reason">{run.reason.message}<br/>{run.reason.nextAction}</p>}
        {run&&<div className="harness-actions"><button type="button" onClick={()=>onReview(run.id)}>{run.proposalId?"Review proposal":"Open task details"}</button>{run.status==="waiting_review"&&<button type="button" disabled={!canAuthor||busy} onClick={()=>chooseMode("revision")}>Request draft revision</button>}</div>}
        <details><summary>Project artifacts and approvals</summary><div className="harness-actions">{snapshot.assessment.actions.filter(action=>action.kind==="artifact").map(action=><button type="button" key={action.documentId} onClick={()=>onOpenArtifact(action.documentId!)}>{action.label}</button>)}</div><h4>Execution, UAT and release</h4><p>{snapshot.assessment.execution.pass?"The current QA execution gate passes. Release remains a human decision.":snapshot.assessment.execution.reasons.slice(0,5).join(" ")}</p></details>
      </div>
      <form className="assistant-composer" aria-label="Project chat composer" onSubmit={event=>{event.preventDefault();void send();}}>
        <label>Message purpose<select aria-label="Message purpose" value={draft.mode} disabled={busy} onChange={event=>chooseMode(event.target.value as Mode)}><option value="ask">Ask about project</option><option value="answer" disabled={!waiting||!canAuthor}>Answer current question</option><option value="revision" disabled={run?.status!=="waiting_review"||!canAuthor}>Request draft revision</option></select></label>
        {draft.mode==="answer"&&run?.phase==="recap"&&<label>Reply target<select value={draft.supersedes} onChange={event=>setDraft(old=>({...old,supersedes:event.target.value,binding:binding()}))}><option value="">Additional verified context</option>{interviewAnswers(run).map(answer=><option key={answer.key} value={answer.key}>Correct: {answer.question}</option>)}</select></label>}
        <label>{draft.mode==="ask"?"Ask the project guide":draft.mode==="answer"?"Your verified answer":"Revision feedback"}<textarea aria-label="Project message" placeholder="Write a message or paste an image" onPaste={event=>{
          const files=event.clipboardData.files.length?Array.from(event.clipboardData.files):Array.from(event.clipboardData.items).filter(item=>item.kind==="file").map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));
          if(!files.length)return;event.preventDefault();
          const text=event.clipboardData.getData("text/plain"),start=event.currentTarget.selectionStart,end=event.currentTarget.selectionEnd;
          if(text)setDraft(old=>({...old,text:old.text.slice(0,start)+text+old.text.slice(end),projectVersion:undefined}));
          void addImages(files);
        }} maxLength={12000} value={draft.text} disabled={busy} onChange={event=>setDraft(old=>({...old,text:event.target.value,projectVersion:undefined,binding:old.mode!=="ask"?old.binding??binding():undefined}))}/></label>
        {attachments.length>0&&<div className="project-chat-images" aria-label="Pending image attachments">{attachments.map(image=><ChatImage key={image.uploadId} attachment={image} projectId={projectId} role={role} disabled={busy} onRemove={()=>setDraft(old=>({...old,projectVersion:undefined,attachments:(old.attachments??[]).filter(item=>item.uploadId!==image.uploadId)}))}/>)}</div>}
        {uploading&&<p role="status">Uploading image…</p>}
        <input ref={fileInput} type="file" hidden multiple accept={chatImageTypes.join(",")} aria-label="Choose project chat images" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";void addImages(files);}}/>
        <div className="harness-actions"><button type="button" disabled={busy||uploading||attachments.length>=maxChatImages} onClick={()=>fileInput.current?.click()}>Attach images</button><button type="submit" disabled={busy||uploading||(!draft.text.trim()&&!attachments.length)||(draft.mode!=="ask"&&(!canAuthor||(draft.mode==="answer"?!waiting:run?.status!=="waiting_review")))}>{draft.mode==="answer"?"Send answer":draft.mode==="revision"?"Send revision request":"Send question"}</button>{draft.mode==="answer"&&waiting&&run.questions[0]&&<button type="button" disabled={busy||uploading||!canAuthor} onClick={()=>void send(true)}>I don’t know yet</button>}</div>
      </form>
    </>}
    {error&&<div role="alert" className="mutation-error"><p>{error}</p><button type="button" disabled={busy} onClick={()=>void mutate(async()=>{const current=await load();if(current)setDraft(old=>({...old,binding:current.run?{runId:current.run.id,version:current.run.version,requestId:interviewRequestId(current.run)}:undefined,projectVersion:current.state.version}));})}>Use current task</button></div>}
  </aside>;
}
