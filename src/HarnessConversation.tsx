import { useEffect, useRef, useState } from "react";
import { interviewAnswers, interviewRequestId, stageLabels, type HarnessMessage, type HarnessRun, type HarnessTask } from "../shared/harness";
import { hasDocumentCapability } from "../shared/role-capabilities";
import "./harness.css";

type Conversation = {run: HarnessRun; messages: HarnessMessage[]};
type Binding = {runId: string; requestId: string; version: number};

export default function HarnessConversation({projectId, role, runId, onSelect, onReview, onClose}: {
  projectId: string; role: string; runId: string; onSelect: (id: string) => void; onReview: () => void; onClose: () => void;
}) {
  const [tasks, setTasks] = useState<HarnessTask[]>([]), [conversation, setConversation] = useState<Conversation>();
  const [draft, setDraft] = useState(""), [supersedes, setSupersedes] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const binding = useRef<Binding>(), keys = useRef(new Map<string,string>()), scroll = useRef<HTMLDivElement>(null);
  const base = `/api/projects/${encodeURIComponent(projectId)}/harness`;
  const selected = runId === "select" ? "" : runId;
  async function read<T>(url: string): Promise<T> {
    const response = await fetch(url, {headers:{"x-workbench-role":role}}), value = await response.json();
    if (!response.ok) throw new Error(value.error ?? "Could not load the task conversation.");
    return value;
  }
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [list, detail] = await Promise.all([read<{tasks:HarnessTask[]}>(`${base}/tasks`), selected ? read<Conversation>(`${base}/runs/${selected}/conversation`) : Promise.resolve(undefined)]);
        if (alive) { setTasks(list.tasks); setConversation(old => old && detail && old.run.id === detail.run.id && old.run.version > detail.run.version ? old : detail); }
      } catch (e) { if (alive) setError((e as Error).message); }
    };
    void load(); const timer = setInterval(load, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [base, selected, role]);
  useEffect(() => {
    const element = scroll.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [conversation?.messages.length]);
  const run = conversation?.run;
  const stage = run?.stage;
  const canAuthor = stage && hasDocumentCapability(role, stage === "hla-pack" ? "hla" : stage === "qa-assurance" ? "quality" : "business", stage, "author");
  const waiting = run?.status === "waiting_input" && run.interactionMode === "guided_interview";
  const question = run?.questions[0];
  const editingAnswers = run ? interviewAnswers(run) : [];
  const currentBinding = (): Binding | undefined => run ? {runId:run.id,requestId:interviewRequestId(run),version:run.version} : undefined;
  function edit(value: string) { binding.current ??= currentBinding(); setDraft(value); }
  async function send(kind: "conversation" | "prepare-draft", unknown = false) {
    if (!run || busy) return;
    const target = kind === "prepare-draft" ? currentBinding()! : binding.current ?? currentBinding()!;
    if (target.runId !== run.id || target.requestId !== interviewRequestId(run) || target.version !== run.version) {
      setError("The interview changed while you were writing. Your reply is retained. Review the current question, then choose Use current question."); return;
    }
    const body = {expectedRunVersion:target.version,requestId:target.requestId,...(kind === "conversation" ? {message:unknown ? "I don't know yet" : draft.trim(),disposition:unknown ? "unknown" : "answer",...(supersedes ? {supersedes} : {})} : {})};
    const url = `${base}/runs/${target.runId}/${kind}`, signature = `${role}:${url}:${JSON.stringify(body)}`;
    if (!keys.current.has(signature)) keys.current.set(signature,crypto.randomUUID());
    setBusy(true); setError("");
    try {
      const response = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","x-workbench-role":role,"Idempotency-Key":keys.current.get(signature)!},body:JSON.stringify(body)});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save your reply.");
      keys.current.delete(signature);
      if (result.run.status !== "queued") throw new Error(result.run.reason?.message ?? "The task paused before accepting your reply.");
      binding.current = undefined; setDraft(""); setSupersedes("");
      setConversation(old => old ? {...old,run:result.run} : old);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <aside className="agent-panel stage-assistant-card harness-conversation" aria-label="Task conversation">
    <header className="panel-heading"><div><p className="eyebrow">Stage Assistant · {run?.provider === "mock" ? "MOCK provider" : "SDLC task"}</p><h2 title={run?.objective}>{run?.objective ?? "Task conversations"}</h2></div><button type="button" aria-label="Close task conversation" title="Close task conversation" onClick={onClose}>×</button></header>
    <div className="harness-task-select"><select aria-label="Task conversation" value={selected} onChange={event => onSelect(event.target.value || "select")}><option value="">Choose a task</option>{tasks.map(task => <option key={task.run.id} value={task.run.id}>{task.objective} · {task.run.status.replace(/_/g," ")}</option>)}</select></div>
    {!selected && <p>Select the task you want to continue.</p>}
    {run && <>
      <p>{stageLabels[run.stage]} · <span role="status">{run.status.replace(/_/g," ")}</span></p>
      <div className="assistant-scroll-body" ref={scroll}>
        <div className="chat-stream" aria-label="Task transcript" aria-live="polite">{conversation.messages.map(message => <div className={`message ${message.role}`} key={message.id}><span className="message-role">{message.role === "user" ? "You" : "Stage specialist"} · {stageLabels[message.stage]}</span><p>{message.text}</p>{message.supersedes && <small>Corrects an earlier answer; its history is preserved.</small>}</div>)}</div>
        {waiting && question && <section className="interview-focus-card" aria-label="Current harness question"><h3>Current question</h3><p>{question.question}</p></section>}
        {waiting && run.phase === "recap" && run.recap && <section className="interview-focus-card" aria-label="Interview recap"><h3>Review before drafting</h3><h4>Captured facts</h4><ul>{run.recap.facts.map((fact,i) => <li key={i}>{fact}</li>)}</ul><h4>Unknowns</h4>{run.recap.unknowns.length ? <ul>{run.recap.unknowns.map((gap,i) => <li key={i}>{gap}</li>)}</ul> : <p>None recorded.</p>}<h4>Drafting blockers</h4>{run.recap.blockers.length ? <ul>{run.recap.blockers.map((gap,i) => <li key={i}>{gap}</li>)}</ul> : <p>No drafting blockers. Choose Prepare draft when the recap is correct.</p>}<button type="button" disabled={busy || !canAuthor || run.recap.blockers.length > 0 || Boolean(draft.trim()) || Boolean(supersedes)} onClick={() => void send("prepare-draft")}>Prepare draft</button></section>}
        {run.reason && !waiting && <div className="harness-reason"><strong>{run.reason.message}</strong><p>{run.reason.nextAction}</p></div>}
        {run.interactionMode !== "guided_interview" && <p>This task uses the original clarification form. Open its task details to continue.</p>}
        <button type="button" onClick={onReview}>{run.proposalId ? "Review proposal" : "Open task details"}</button>
      </div>
      {waiting && <form className="assistant-composer" aria-label="Task conversation composer" onSubmit={event => {event.preventDefault();void send("conversation");}}>
        {run.phase === "recap" && <label>Reply target<select value={supersedes} disabled={busy} onChange={event => {binding.current = currentBinding();setSupersedes(event.target.value);}}><option value="">Additional context</option>{editingAnswers.map(answer => <option key={answer.key} value={answer.key}>Correct: {answer.question}</option>)}</select></label>}
        <label>{question ? "Your answer" : "Corrections or additional context"}<textarea aria-label="Task message" maxLength={30000} value={draft} disabled={busy || !canAuthor} onChange={event => edit(event.target.value)} onKeyDown={event => {if (event.key === "Enter" && !event.shiftKey) {event.preventDefault();if (draft.trim() && !busy && canAuthor) void send("conversation");}}} /></label>
        <div className="harness-actions"><button type="submit" disabled={busy || !canAuthor || !draft.trim()}>Send answer</button>{question && <button type="button" disabled={busy || !canAuthor} onClick={() => void send("conversation",true)}>I don’t know yet</button>}</div>
        {!canAuthor && <p>An authorized stage author must answer this question.</p>}
      </form>}
      {!waiting && draft && <label className="assistant-composer">Unsent reply<textarea aria-label="Unsent task message" readOnly value={draft} /></label>}
    </>}
    {error && <div role="alert" className="mutation-error"><p>{error}</p>{waiting && <button type="button" onClick={() => {binding.current = currentBinding();setError("");}}>Use current question</button>}</div>}
  </aside>;
}
