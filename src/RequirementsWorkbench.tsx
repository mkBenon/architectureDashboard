import { useEffect, useState, type ComponentProps } from "react";
import { CheckCircle2, PenLine, Plus } from "lucide-react";
import RecordDialog from "./RecordDialog";

type Requirement = { id: string; key: string; kind: "business" | "functional" | "nonfunctional"; title: string; outcome: string; owner: string; priority: string; parentId?: string; etom: string; sid: string; mappingStatus: "suggested" | "approved"; status: string; revision: number };
type Criterion = { id: string; key: string; requirementId: string; title: string; given: string; when: string; then: string; revision: number };
type RequirementData = { requirements: Requirement[]; criteria: Criterion[]; warnings: string[]; legacyKeys?: string[] };
type Dialog = Omit<ComponentProps<typeof RecordDialog>, "onClose">;

function nextKey(prefix: string, keys: string[]) {
  let number = 1;
  while (keys.includes(`${prefix}-${String(number).padStart(3, "0")}`)) number++;
  return `${prefix}-${String(number).padStart(3, "0")}`;
}

export default function RequirementsWorkbench({ projectId, business, canAuthor, canApprove, actorRole, onSaved, selectedRecordId, onSelectRecord }: {
  projectId: string; business: boolean; canAuthor: boolean; canApprove: boolean; actorRole: string; onSaved: () => Promise<void>; selectedRecordId?: string; onSelectRecord?: (id: string) => void;
}) {
  const [data, setData] = useState<RequirementData>({ requirements: [], criteria: [], warnings: [] });
  const [selectedId, setSelectedId] = useState("");
  const [dialog, setDialog] = useState<Dialog>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => { setSelectedId(selectedRecordId ?? ""); }, [selectedRecordId]);
  useEffect(() => {
    let cancelled = false; setLoaded(false); setError("");
    void fetch(`/api/projects/${projectId}/requirements`).then(async response => {
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      if (!cancelled) { setData(result); setLoaded(true); }
    }).catch(failure => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; };
  }, [projectId, reload]);
  const rows = data.requirements.filter(item => business ? item.kind === "business" : item.kind !== "business");
  const selected = rows.find(item => item.id === selectedId) ?? rows[0];
  const criteria = data.criteria.filter(item => item.requirementId === selected?.id);
  async function save(endpoint: string, values: Record<string, unknown>) {
    const response = await fetch(`/api/projects/${projectId}/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, actorRole }) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Could not save the requirement.");
    setData(result); setError("");
    try { await onSaved(); } catch { setError("Saved. The document preview could not refresh; reload it to see the saved projection."); }
    return result as RequirementData;
  }
  function editRequirement(requirement?: Requirement) {
    setDialog({ title: requirement ? `Edit ${requirement.key}` : business ? "Add business requirement" : "Add functional requirement", submitLabel: "Save requirement", initial: {
      kind: requirement?.kind ?? (business ? "business" : "functional"), key: requirement?.key ?? nextKey(business ? "BR" : "FR", [...data.requirements.map(item => item.key), ...(data.legacyKeys ?? [])]),
      title: requirement?.title ?? "", outcome: requirement?.outcome ?? "", owner: requirement?.owner ?? "", priority: requirement?.priority ?? "Medium", parentId: requirement?.parentId ?? "", etom: requirement?.etom ?? "", sid: requirement?.sid ?? "", mappingStatus: requirement?.mappingStatus ?? "suggested",
    }, fields: [
      ...(!business ? [{ name: "kind", label: "Requirement type", kind: "select" as const, disabled: Boolean(requirement), options: [{ value: "functional", label: "Functional" }, { value: "nonfunctional", label: "Non-functional" }] }] : []),
      { name: "key", label: "Requirement ID", required: true, disabled: Boolean(requirement) }, { name: "title", label: "Requirement title", required: true },
      { name: "outcome", label: "Measurable outcome", kind: "textarea", required: true }, { name: "owner", label: "Accountable owner", required: true },
      { name: "priority", label: "Priority", kind: "select", options: ["Low", "Medium", "High", "Critical"].map(value => ({ value, label: value })) },
      ...(!business ? [{ name: "parentId", label: "Source business requirement", kind: "select" as const, options: [{ value: "", label: "Not linked" }, ...data.requirements.filter(item => item.kind === "business").map(item => ({ value: item.id, label: `${item.key}: ${item.title} (${item.status})` }))] }] : []),
      { name: "etom", label: "eTOM process reference" }, { name: "sid", label: "SID information reference" },
      { name: "mappingStatus", label: "Mapping review", kind: "select", options: [{ value: "suggested", label: "Suggested / not reviewed" }, { value: "approved", label: "Human reviewed" }] },
    ], onSave: async values => {
      const result = await save("requirements", { ...values, id: requirement?.id, expectedRevision: requirement?.revision });
      setSelectedId(result.requirements.find(item => item.key === values.key)?.id ?? "");
    } });
  }
  function editCriterion(criterion?: Criterion) {
    if (!selected) return;
    setDialog({ title: criterion ? `Edit ${criterion.key}` : "Add acceptance criterion", submitLabel: "Save criterion", initial: { key: criterion?.key ?? nextKey("AC", data.criteria.map(item => item.key)), title: criterion?.title ?? "", given: criterion?.given ?? "", when: criterion?.when ?? "", then: criterion?.then ?? "" }, fields: [
      { name: "key", label: "Acceptance criterion ID", required: true, disabled: Boolean(criterion) }, { name: "title", label: "Behaviour name", required: true },
      { name: "given", label: "Given", kind: "textarea", required: true }, { name: "when", label: "When", kind: "textarea", required: true }, { name: "then", label: "Then", kind: "textarea", required: true },
    ], onSave: async values => { await save("acceptance-criteria", { ...values, id: criterion?.id, requirementId: selected.id, expectedRevision: criterion?.revision }); } });
  }
  return <section className="requirements-workbench" aria-label="Structured requirements">
    <div className="object-toolbar"><h4>{business ? "Business requirements" : "Requirements & acceptance criteria"}</h4>{canAuthor && <button type="button" disabled={!loaded} onClick={() => editRequirement()}><Plus size={15} />Add requirement</button>}</div>
    {error && <p role="alert" className="mutation-error">{error}{!loaded && <button type="button" onClick={() => setReload(value => value + 1)}>Retry loading</button>}</p>}
    {data.warnings.length > 0 && <details className="source-warning"><summary>{data.warnings.length} source changes to reconcile</summary>{data.warnings.map(warning => <p key={warning}>{warning}</p>)}</details>}
    {Boolean(data.legacyKeys?.length) && <details className="source-warning"><summary>Existing document requirements</summary><p>{data.legacyKeys!.join(", ")} remain in document text. New records use unused IDs.</p></details>}
    {rows.length ? <div className="requirements-record-grid"><div className="requirement-list" aria-label="Requirements list">{rows.map(row => <button key={row.id} type="button" aria-pressed={selected?.id === row.id} onClick={() => { setSelectedId(row.id); onSelectRecord?.(row.id); }}><strong>{row.key}</strong><span>{row.title}</span><small>{row.status} · r{row.revision}{!business ? ` · ${data.criteria.filter(item => item.requirementId === row.id).length} criteria` : ""}</small></button>)}</div>
      {selected && <div className="requirement-detail"><div className="object-toolbar"><strong>{selected.key}</strong><span>
        {canAuthor && <button type="button" onClick={() => editRequirement(selected)}><PenLine size={14} />Edit requirement</button>}
        {canApprove && selected.status !== "approved" && <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await save(`requirements/${selected.id}/approve`, { revision: selected.revision }); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); } }}><CheckCircle2 size={14} />Approve requirement</button>}
      </span></div><h4>{selected.title}</h4><p>{selected.outcome}</p><dl><dt>Owner</dt><dd>{selected.owner || "Not assigned"}</dd><dt>Priority</dt><dd>{selected.priority}</dd>{selected.parentId && <><dt>Business source</dt><dd>{data.requirements.find(item => item.id === selected.parentId)?.key}</dd></>}{selected.etom && <><dt>eTOM</dt><dd>{selected.etom} ({selected.mappingStatus})</dd></>}{selected.sid && <><dt>SID</dt><dd>{selected.sid} ({selected.mappingStatus})</dd></>}</dl>
        {!business && <><div className="object-toolbar"><strong>Acceptance criteria</strong>{canAuthor && <button type="button" onClick={() => editCriterion()}><Plus size={14} />Add criterion</button>}</div>{criteria.map(criterion => <details key={criterion.id} className="criterion-record"><summary>{criterion.key}: {criterion.title}</summary><p><b>Given</b> {criterion.given}</p><p><b>When</b> {criterion.when}</p><p><b>Then</b> {criterion.then}</p>{canAuthor && <button type="button" onClick={() => editCriterion(criterion)}><PenLine size={14} />Edit {criterion.key}</button>}</details>)}{!criteria.length && <p className="empty-copy">No acceptance criteria linked.</p>}</>}
      </div>}</div> : <p className="empty-copy" role="status">{loaded ? `No structured ${business ? "business" : "functional"} requirements yet. Existing document text is retained.` : "Loading requirements..."}</p>}
    {dialog && <RecordDialog {...dialog} onClose={() => setDialog(undefined)} />}
  </section>;
}
