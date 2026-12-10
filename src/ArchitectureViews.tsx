import { useEffect, useState } from "react";
import { Layers3, PenLine } from "lucide-react";
import RecordDialog from "./RecordDialog";

type ArchitectureView = { view: string; state: string; body: string; requirementIds: string[]; revision: number; sourceStale?: boolean; unresolvedRequirementIds?: string[] };
const names = ["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"];

export default function ArchitectureViews({ projectId, selectedView, onSelectView, canEdit, actorRole, onSaved }: {
  projectId: string; selectedView: string; onSelectView: (view: string) => void; canEdit: boolean; actorRole: string; onSaved: () => Promise<void>;
}) {
  const [views, setViews] = useState<ArchitectureView[]>([]);
  const [editing, setEditing] = useState<string>();
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false), [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false; setViews([]); setLoaded(false); setError("");
    void fetch(`/api/projects/${projectId}/architecture-views`).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error); if (!cancelled) { setViews(result.views); setLoaded(true); } }).catch(failure => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; };
  }, [projectId, reload]);
  const current = views.find(row => row.view === selectedView && row.state === editing);
  return <section className="architecture-matrix" aria-label="Architecture state model">
    <div className="matrix-header"><h3><Layers3 size={17} /> {selectedView} Architecture</h3><div className="view-switcher">{names.map(name => <button key={name} type="button" className={name === selectedView ? "active" : ""} onClick={() => onSelectView(name)}>{name}</button>)}</div></div>
    {error && <p role="alert">{error}{!loaded && <button type="button" onClick={() => setReload(value => value + 1)}>Retry loading</button>}</p>}
    <div className="state-grid">{["baseline", "transition", "target"].map(state => {
      const row = views.find(item => item.view === selectedView && item.state === state);
      return <div key={state}><span>{state === "baseline" ? "As-is / baseline" : state}</span><p>{row?.body ?? "Not captured"}</p>{row?.requirementIds.length ? <small>{row.requirementIds.join(", ")}</small> : null}
        {row?.sourceStale && <p className="source-warning">Source requirements changed · review this state</p>}
        {Boolean(row?.unresolvedRequirementIds?.length) && <p className="source-warning">Unresolved links: {row!.unresolvedRequirementIds!.join(", ")}</p>}
        {canEdit && <button type="button" disabled={!loaded} onClick={() => setEditing(state)}><PenLine size={14} />{row ? "Edit" : "Add"} {state}</button>}
      </div>;
    })}</div>
    {editing && <RecordDialog title={`${selectedView} · ${editing}`} initial={{ body: current?.body ?? "", requirementIds: current?.requirementIds.join(", ") ?? "" }} fields={[{ name: "body", label: "Architecture state", kind: "textarea", required: true }, { name: "requirementIds", label: "Linked requirement / NFR IDs" }]} onClose={() => setEditing(undefined)} onSave={async values => {
      const response = await fetch(`/api/projects/${projectId}/architecture-views`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ view: selectedView, state: editing, body: values.body, requirementIds: values.requirementIds.split(",").map(item => item.trim()).filter(Boolean), expectedRevision: current?.revision ?? 0, actorRole }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Could not save the architecture view."); setViews(result.views); await onSaved();
    }} />}
  </section>;
}
