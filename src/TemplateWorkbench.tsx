import { useEffect, useState } from "react";
import "./templates.css";
import { BookOpen, Check, Download, FileText, Library, Upload } from "lucide-react";
import { WorkbenchDialog } from "./RecordDialog";
import type { ManagedTemplate, TemplateDefinition, TemplatePreview, TemplateSelection } from "../shared/templates";

async function api<T>(url: string, role: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", "x-workbench-role": role }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  const result = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(result.error ?? "Template request failed.");
  return result;
}
function Downloads({ template }: { template: ManagedTemplate }) {
  return <span className="template-downloads"><a href={`/api/templates/${template.id}/files/word`}><Download size={14} />Word</a><a href={`/api/templates/${template.id}/files/markdown`}><Download size={14} />Markdown</a></span>;
}
function TemplateDetail({ template, onClose }: { template: ManagedTemplate; onClose: () => void }) {
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { let alive = true; void api<{ markdown: string }>(`/api/templates/${template.id}`, "").then(data => { if (alive) setMarkdown(data.markdown); }).catch(error => { if (alive) setError(error.message); }); return () => { alive = false; }; }, [template.id]);
  return <WorkbenchDialog title={template.title} onClose={onClose}><div className="template-dialog-body"><p>{template.templateId} · v{template.version} · {template.status}</p><Downloads template={template} />{error && <p role="alert">{error}</p>}<pre className="template-content-preview">{markdown || "Loading template..."}</pre></div></WorkbenchDialog>;
}

export function TemplateLibrary({ role, category }: { role: string; category: "templates" | "patterns" }) {
  const [templates, setTemplates] = useState<ManagedTemplate[]>([]);
  const [preview, setPreview] = useState<Array<TemplateDefinition & { disposition: string }>>();
  const [detail, setDetail] = useState<ManagedTemplate>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = async () => setTemplates((await api<{ templates: ManagedTemplate[] }>("/api/templates", role)).templates);
  useEffect(() => { void reload().catch(error => setError(error.message)).finally(() => setLoading(false)); }, []);
  async function mutate(action: () => Promise<void>) { setBusy(true); setError(""); try { await action(); } catch (error) { setError(error instanceof Error ? error.message : "Template action failed."); } finally { setBusy(false); } }
  const visible = templates.filter(item => item.category === category && `${item.title} ${item.templateId} ${item.stage}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="managed-template-library" aria-label="Managed template library">
    <header><div><h3><Library size={17} />Managed {category === "patterns" ? "patterns" : "templates"}</h3><span>Global baseline</span></div>{role === "Admin" && <button type="button" disabled={busy} onClick={() => void mutate(async () => setPreview((await api<{ templates: Array<TemplateDefinition & { disposition: string }> }>("/api/template-packs/kente-v1/import-preview", role, {})).templates))}><Upload size={15} />Import KENTE pack</button>}</header>
    {error && <p role="alert" className="mutation-error">{error}</p>}
    <input aria-label="Search managed templates" placeholder="Find a template or stage" value={search} onChange={event => setSearch(event.target.value)} />
    {loading ? <p role="status">Loading template library…</p> : !templates.length && !error ? <p>No managed templates imported. {role === "Admin" ? "Use Import KENTE pack to review the 20 bundled templates, import drafts, then approve the versions your team will use." : "Ask an Admin to import the KENTE pack and approve the versions your team will use."}</p> : !visible.length && !error ? <p>No {category} match {search ? "your search." : "this category."}</p> : null}
    <details><summary>Learning material</summary><a href="/api/template-packs/kente-v1/example">Download fictional bundle-purchase example</a></details>
    <div className="template-library-rows">{visible.map(template => <article key={template.id} className="template-library-row"><div><button type="button" className="template-name" onClick={() => setDetail(template)}><FileText size={16} />{template.title}</button><small>{template.templateId} · v{template.version} · {template.stage} · {template.status}{!template.definition.sectionMappings.length ? " · Reference only" : ""}</small></div><div className="template-row-actions"><Downloads template={template} />{role === "Admin" && template.status === "draft" && <button type="button" disabled={busy} onClick={() => void mutate(async () => { await api(`/api/templates/${template.id}/approve`, role, {}); await reload(); })}><Check size={14} />Approve version</button>}{role === "Admin" && template.status !== "retired" && <button type="button" disabled={busy} onClick={() => void mutate(async () => { await api(`/api/templates/${template.id}/retire`, role, {}); await reload(); })}>Retire</button>}</div></article>)}</div>
    {preview && <WorkbenchDialog title="Review KENTE pack import" onClose={() => { if (!busy) setPreview(undefined); }}><div className="template-dialog-body"><p>20 proposed templates · Draft on import · No document changes</p><div className="template-import-list">{preview.map(item => <div key={item.id}><strong>{item.id} · {item.title}</strong><span>v{item.version} · {item.category} · {item.disposition}</span><small>{item.sectionMappings.map(mapping => mapping.documentId).filter((id, index, items) => items.indexOf(id) === index).join(", ") || "Reference only"}</small></div>)}</div><p>The fictional worked example is learning material only and is excluded from activation.</p><a href="/api/template-packs/kente-v1/example">Download fictional example</a></div><footer><button type="button" disabled={busy} onClick={() => setPreview(undefined)}>Cancel</button><button type="button" className="primary" disabled={busy || preview.some(item => item.disposition === "version collision")} onClick={() => void mutate(async () => { await api("/api/template-packs/kente-v1/import", role, {}); await reload(); setPreview(undefined); })}>{busy ? "Importing..." : "Import as drafts"}</button></footer></WorkbenchDialog>}
    {detail && <TemplateDetail template={detail} onClose={() => setDetail(undefined)} />}
  </section>;
}

export function TemplateControl({ documentId, sectionId, role, canAuthor, onOpenLibrary, onDraft }: { documentId: string; sectionId: string; role: string; canAuthor: boolean; onOpenLibrary: () => void; onDraft: (sectionIds: string[]) => Promise<void> }) {
  const [templates, setTemplates] = useState<ManagedTemplate[]>([]);
  const [selection, setSelection] = useState<TemplateSelection>();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  const [preview, setPreview] = useState<TemplatePreview>();
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<string[]>([sectionId]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<ManagedTemplate>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    void api<{ templates: ManagedTemplate[]; selection?: TemplateSelection }>(`/api/templates?documentId=${encodeURIComponent(documentId)}&sectionId=${encodeURIComponent(sectionId)}`, role).then(result => { if (!alive) return; setTemplates(result.templates); setSelection(result.selection); setChosen(result.selection?.templateVersionId ?? result.templates.find(item => item.status === "approved")?.id ?? ""); }).catch(error => { if (alive) setError(error.message); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [documentId, sectionId, role, open]);
  async function review(id: string) {
    setChosen(id); setError(""); setPreview(undefined); if (!id) return;
    setBusy(true); try { const result = await api<TemplatePreview>(`/api/documents/${encodeURIComponent(documentId)}/template-preview`, role, { templateVersionId: id, sectionId }); setPreview(result); setInputs(result.selection?.templateVersionId === id ? result.selection.inputs : {}); setSections([sectionId]); } catch (error) { setError(error instanceof Error ? error.message : "Could not preview template."); } finally { setBusy(false); }
  }
  async function save(draft: boolean) {
    setError(""); setBusy(true);
    try { const result = await api<{ selections: TemplateSelection[] }>(`/api/documents/${encodeURIComponent(documentId)}/template-selection`, role, { templateVersionId: chosen, sectionIds: sections, inputs, actorRole: role }); setSelection(result.selections.find(item => item.sectionId === sectionId)); setOpen(false); if (draft) await onDraft(sections); } catch (error) { setError(error instanceof Error ? error.message : "Could not select template."); } finally { setBusy(false); }
  }
  const approvedCount = templates.filter(template => template.status === "approved").length;
  return <><button type="button" className="template-control" title="Select or review a section template" onClick={() => { setOpen(true); if (chosen) void review(chosen); }}><BookOpen size={15} />Template{selection ? `: ${selection.templateId} v${selection.version}` : loading ? " · Loading…" : error ? " · Unavailable" : approvedCount ? ` · ${approvedCount} available` : " · Setup needed"}</button>
    {open && <WorkbenchDialog title="Section template" onClose={() => { if (!busy) setOpen(false); }}><div className="template-dialog-body">
      <label>Approved template<select aria-label="Approved template" disabled={busy || loading || !approvedCount} value={chosen} onChange={event => void review(event.target.value)}><option value="">Select a template</option>{templates.filter(template => template.status === "approved" || template.id === selection?.templateVersionId).map(template => <option key={template.id} value={template.id} disabled={template.status !== "approved"}>{template.title} · v{template.version}{template.status !== "approved" ? " · Retired" : ""}</option>)}</select></label>
      {loading ? <p role="status">Checking templates for this section…</p> : !approvedCount && !error && <div className="template-setup-message"><p>{templates.some(template => template.status === "draft") ? "Compatible templates are awaiting Admin approval." : templates.length ? "Compatible template versions have been retired." : "No compatible templates have been imported for this section."}</p><p>{role === "Admin" ? "Open the template library to review the KENTE pack, import drafts and approve the versions to use." : "An Admin can import and approve versions under Global Standards → Document Templates."}</p>{templates.filter(template => template.status === "draft").map(template => <p key={template.id}><button type="button" onClick={() => setDetail(template)}>{template.title} · v{template.version} · Draft</button></p>)}</div>}
      <button type="button" disabled={busy} onClick={() => { setOpen(false); onOpenLibrary(); }}><Library size={14} />Open template library</button>
      {preview && <><p>{preview.template.definition.purpose}</p><button type="button" onClick={() => setDetail(preview.template)}><FileText size={14} />View full template</button><Downloads template={preview.template} /><h3>Available evidence</h3><ul>{preview.evidence.map(item => <li key={item.label}>{item.label}: {item.count}</li>)}</ul>
      <p><strong>Draft scope:</strong> {sections.length === 1 ? preview.sections.find(section => section.id === sections[0])?.title : `${sections.length} sections`}</p>
      <details><summary>Choose sections</summary><fieldset><legend>Sections to draft</legend>{preview.sections.map(section => <label className="template-section-option" key={section.id}><input type="checkbox" checked={sections.includes(section.id)} onChange={event => setSections(current => event.target.checked ? [...current, section.id] : current.filter(id => id !== section.id))} />{section.title}<small>{section.status}</small></label>)}</fieldset></details>
      <h3>Required inputs</h3>{preview.requiredInputs.map(input => <label key={input}>{input}<textarea value={inputs[input] ?? ""} onChange={event => setInputs(current => ({ ...current, [input]: event.target.value }))} /></label>)}
      <label>Source evidence or revisions<textarea value={inputs.sources ?? ""} onChange={event => setInputs(current => ({ ...current, sources: event.target.value }))} /></label>
      </>}{error && <p role="alert" className="mutation-error">{error}</p>}</div><footer><button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button><button type="button" disabled={busy || !canAuthor || !preview || !sections.length || preview.template.status !== "approved"} onClick={() => void save(false)}>Select version only</button><button type="button" className="primary" disabled={busy || !canAuthor || !preview || !sections.length || preview.template.status !== "approved"} onClick={() => void save(true)}>Use template</button></footer></WorkbenchDialog>}
    {detail && <TemplateDetail template={detail} onClose={() => setDetail(undefined)} />}
  </>;
}
