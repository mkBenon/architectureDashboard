import { useEffect, useRef, useState } from "react";
import { reviewParagraphs } from "./change-review";
import "./change-workspace.css";

export type ChangeTask = { id: string; title: string; detail: string; kind: string; severity: string };
export type ChangeProposal = {
  status: string;
  artifact?: string;
  revision?: number;
  before?: string[];
  after?: string[];
  preview: string;
  sources: string[];
  canApply: boolean;
  canReject: boolean;
  limitation?: string;
  busy: boolean;
  apply: () => void;
  reject: () => void;
};

const labels: Record<string, string> = {
  proposal: "Proposal", review: "Review", clarification: "Question",
  readiness: "Readiness", monitor: "Finding", start: "Get started",
};

type Props = {
  project: string;
  role: string;
  tasks: ChangeTask[];
  item?: ChangeTask;
  missing: boolean;
  diff: boolean;
  proposal?: ChangeProposal;
  message?: string;
  onSelect: (task: ChangeTask) => void;
  onBack: () => void;
  onDiff: (open: boolean) => void;
  onArtifact: () => void;
  onExit: () => void;
};

export default function ChangeWorkspace(props: Props) {
  const { item, proposal, diff, tasks } = props;
  const [query, setQuery] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef<{ id: string | undefined; diff: boolean }>({ id: undefined, diff: false });
  useEffect(() => {
    if (previous.current.id !== item?.id || previous.current.diff !== diff) heading.current?.focus();
    previous.current = { id: item?.id, diff };
  }, [item?.id, diff]);
  const normalized = query.trim().toLowerCase();
  const visible = tasks.filter(task => [task.title, task.detail, labels[task.kind]].some(value => value?.toLowerCase().includes(normalized)));

  return (
    <main className="change-shell">
      <header className="change-top">
        <div><strong>KENTE Studio</strong><span>{props.project} · {props.role}</span></div>
        <button type="button" onClick={props.onExit}>Open existing workspace</button>
      </header>
      <div className="change-main">
        {item || props.missing ? (
          <>
            <button type="button" className="change-back" onClick={diff ? () => props.onDiff(false) : props.onBack}>{diff ? "← Change detail" : "← My Work"}</button>
            <p className="change-eyebrow">{diff ? "Change detail" : labels[item?.kind ?? ""] ?? "Change detail"}</p>
            <h1 ref={heading} tabIndex={-1}>{diff ? "Review diff" : item?.title ?? "Work item unavailable"}</h1>
            {props.message && <p className="change-notice" role="status">{props.message}</p>}
            {!item ? <p>This item may no longer be in this project’s queue.</p> : (
              <>
                <p className="change-context">{diff ? item.title : item.detail}</p>
                {proposal?.artifact && <p className="change-meta">{proposal.artifact}{proposal.revision !== undefined ? ` · Revision ${proposal.revision}` : ""} · {proposal.status}</p>}
                {diff && proposal ? (
                  <>
                    {proposal.before && proposal.after ? <div className="change-diff" aria-label="Paragraph diff">
                      {reviewParagraphs(proposal.before, proposal.after).map((line, index) => (
                        <div className={`change-line change-${line.kind}`} key={index}>
                          <span>{line.kind === "unchanged" ? "Context" : line.kind === "added" ? "Added" : "Removed"}</span>
                          <p>{line.text || "(empty paragraph)"}</p>
                        </div>
                      ))}
                      {!proposal.before.length && !proposal.after.length && <p>No text in either revision.</p>}
                    </div> : <><p className="change-notice">This proposal does not have a comparable section-text diff. Review its native details before acting.</p><pre className="change-preview">{proposal.preview}</pre></>}
                    {proposal.sources.length > 0 && <details className="change-sources"><summary>Sources cited by the proposal</summary><ul>{proposal.sources.map(source => <li key={source}>{source}</li>)}</ul></details>}
                    {proposal.limitation && <p className="change-notice">{proposal.limitation}</p>}
                    <div className="change-actions">
                      {proposal.canApply && <button type="button" className="change-primary" disabled={proposal.busy} onClick={proposal.apply}>Apply proposal</button>}
                      {proposal.canReject && <button type="button" disabled={proposal.busy} onClick={proposal.reject}>Reject proposal</button>}
                      <button type="button" onClick={props.onArtifact}>Open in existing workspace</button>
                    </div>
                  </>
                ) : <div className="change-actions">
                  {proposal && <button className="change-primary" type="button" onClick={() => props.onDiff(true)}>Review diff</button>}
                  <button type="button" onClick={props.onArtifact}>Open in existing workspace</button>
                </div>}
              </>
            )}
          </>
        ) : (
          <>
            <p className="change-eyebrow">Project inbox</p>
            <h1 ref={heading} tabIndex={-1}>My Work</h1>
            <p className="change-context">Open an item to see what needs attention and why.</p>
            <label className="change-search">Filter work <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search titles and details" /></label>
            <p className="change-meta">{visible.length} {visible.length === 1 ? "item" : "items"}</p>
            {visible.length ? <ul className="change-queue" aria-label="Project work items">
              {visible.map(task => <li key={task.id}>
                <button type="button" onClick={() => props.onSelect(task)}>
                  <span><strong>{task.title}</strong><span className="change-task-detail">{task.detail}</span></span>
                  <span className="change-tag">{task.severity === "critical" ? "Blocked · " : ""}{labels[task.kind] ?? "Work"} <span aria-hidden="true">›</span></span>
                </button>
              </li>)}
            </ul> : <p>{query.trim() ? "No work matches your search." : "Nothing needs attention in this queue yet."}</p>}
          </>
        )}
      </div>
    </main>
  );
}
