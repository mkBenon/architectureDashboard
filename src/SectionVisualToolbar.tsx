import { useEffect, useState } from "react";
import { ImagePlus, Network, PenLine, Trash2 } from "lucide-react";
import { WorkbenchDialog } from "./RecordDialog";

type Visual = { id: string; kind: "image" | "mermaid" | "plantuml"; title: string; altText: string; placement: string; paragraphIndex?: number; sourceText?: string };

export default function SectionVisualToolbar({ projectId, documentId, sectionId, paragraphCount, actorRole, visuals, onSaved }: {
  projectId: string; documentId: string; sectionId: string; paragraphCount: number; actorRole: string; visuals: Visual[]; onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Partial<Visual>>();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const start = (kind: Visual["kind"], visual?: Visual) => {
    setError(""); setFile(undefined);
    setDraft(visual ?? { kind, title: "", altText: "", placement: "after-section", paragraphIndex: 0, sourceText: kind === "plantuml" ? "@startuml\n\n@enduml" : "" });
  };
  const update = (patch: Partial<Visual>) => setDraft(current => ({ ...current, ...patch }));
  const mutation = async (url: string, method: string, body: unknown) => {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "The visual could not be saved."); return result;
  };
  return <section className="visual-authoring" aria-label="Section visuals">
    <div className="object-toolbar">
      <details><summary>Add visual</summary><div className="visual-add-actions">
        <button type="button" onClick={() => start("image")}><ImagePlus size={15} />Add image</button>
        <button type="button" onClick={() => start("mermaid")}><Network size={15} />Add Mermaid</button>
        <button type="button" onClick={() => start("plantuml")}><Network size={15} />Add PlantUML</button>
      </div></details>
      {visuals.length > 0 && <details><summary>Manage visuals ({visuals.length})</summary>{visuals.map(visual => <div className="visual-management-row" key={visual.id}><span>{visual.title}</span>
        <button type="button" title={`Edit ${visual.title}`} aria-label={`Edit ${visual.title}`} onClick={() => start(visual.kind, visual)}><PenLine size={14} /></button>
        <button type="button" title={`Remove ${visual.title}`} aria-label={`Remove ${visual.title}`} onClick={async () => {
          if (!window.confirm(`Remove "${visual.title}" from this section?`)) return;
          try { await mutation(`/api/section-visuals/${visual.id}`, "DELETE", { actorRole }); await onSaved(); } catch (failure) { setError((failure as Error).message); }
        }}><Trash2 size={14} /></button>
      </div>)}</details>}
    </div>
    {error && !draft && <p role="alert" className="mutation-error">{error}</p>}
    {draft && <WorkbenchDialog title={`${draft.id ? "Edit" : "Add"} ${draft.kind === "plantuml" ? "PlantUML" : draft.kind === "mermaid" ? "Mermaid" : "image"}`} onClose={() => { if (!busy) setDraft(undefined); }}>
      <form onSubmit={async event => {
        event.preventDefault(); setBusy(true); setError("");
        try {
          let uploadId: string | undefined;
          if (draft.kind === "image" && !draft.id) {
            if (!file) throw new Error("Select or paste an image before adding it.");
            const form = new FormData(); form.append("file", file);
            const response = await fetch(`/api/projects/${projectId}/uploads`, { method: "POST", headers: { "X-Workbench-Role": actorRole }, body: form });
            const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Image upload failed."); uploadId = result.upload.id;
          }
          await mutation(draft.id ? `/api/section-visuals/${draft.id}` : `/api/documents/${documentId}/sections/${sectionId}/visuals`, draft.id ? "PATCH" : "POST", { ...draft, uploadId, actorRole });
          await onSaved(); setDraft(undefined); setFile(undefined);
        } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
      }} onPaste={event => {
        const image = [...event.clipboardData.files].find(item => /image\/(png|jpeg|webp|gif)/.test(item.type));
        if (image && draft.kind === "image" && !draft.id) { event.preventDefault(); setFile(image); }
      }}>
        <label>Title<input required value={draft.title ?? ""} onChange={event => update({ title: event.target.value })} /></label>
        <label>Alternative text<input required value={draft.altText ?? ""} onChange={event => update({ altText: event.target.value })} /></label>
        {draft.kind === "image" ? !draft.id && <label>Image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => setFile(event.target.files?.[0])} />{preview && <img className="visual-upload-preview" src={preview} alt={draft.altText || "Image preview"} />}</label>
          : <label>{draft.kind === "plantuml" ? "PlantUML source" : "Mermaid source"}<textarea required className="diagram-source" value={draft.sourceText ?? ""} onChange={event => update({ sourceText: event.target.value })} /></label>}
        <label>Placement<select value={draft.placement} onChange={event => update({ placement: event.target.value })}><option value="before-section">Before section</option><option value="after-section">After section</option>{paragraphCount > 0 && <option value="after-paragraph">After paragraph</option>}</select></label>
        {draft.placement === "after-paragraph" && <label>Paragraph<select value={draft.paragraphIndex ?? 0} onChange={event => update({ paragraphIndex: Number(event.target.value) })}>{Array.from({ length: paragraphCount }, (_, index) => <option key={index} value={index}>{index + 1}</option>)}</select></label>}
        {error && <p role="alert" className="mutation-error">{error}</p>}
        <footer><button type="button" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</button><button type="submit" disabled={busy} className="primary">{busy ? "Saving..." : draft.id ? "Save visual" : "Add to section"}</button></footer>
      </form>
    </WorkbenchDialog>}
  </section>;
}
