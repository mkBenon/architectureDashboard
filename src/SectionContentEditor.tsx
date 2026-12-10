import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, PenLine, RefreshCcw, Save, X } from "lucide-react";

export type SavedSection = { id: string; documentId?: string; revision?: number; body: string[]; status: string; sync?: unknown };
export type SaveState = "saved" | "unsaved" | "saving" | "failed";

export default function SectionContentEditor({ documentId, sectionId, title, body, revision = 1, actorRole, canEdit, onSaved, onSaveState, renderParagraph }: {
  documentId: string; sectionId: string; title: string; body: string[]; revision?: number; actorRole: string; canEdit: boolean;
  onSaved: (section: SavedSection) => void; onSaveState: (state: SaveState) => void; renderParagraph: (paragraph: string, index: number) => ReactNode;
}) {
  const recoveryKey = `workbench.unsaved.${documentId}.${sectionId}`;
  const [draft, setDraft] = useState(() => window.localStorage.getItem(recoveryKey) ?? body.join("\n\n"));
  const [editing, setEditing] = useState(() => !body.length || window.localStorage.getItem(recoveryKey) !== null);
  const [state, setState] = useState<SaveState>(() => window.localStorage.getItem(recoveryKey) !== null ? "unsaved" : "saved");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<SavedSection>();
  const [loadingLatest, setLoadingLatest] = useState(false);
  const currentRevision = useRef(revision);
  const draftRef = useRef(draft);
  const saving = useRef(false);
  const mounted = useRef(true);
  const callbackRef = useRef({ onSaved, onSaveState });
  callbackRef.current = { onSaved, onSaveState };
  useEffect(() => { callbackRef.current.onSaveState(state); }, [state]);
  useEffect(() => { if (state === "saved") { draftRef.current = body.join("\n\n"); setDraft(draftRef.current); currentRevision.current = revision; } }, [body, revision]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (state !== "unsaved" || conflict) return;
    const timeout = setTimeout(() => void save(), 800);
    return () => clearTimeout(timeout);
  }, [draft, state, conflict]);

  async function save() {
    if (saving.current || !canEdit || conflict) return;
    saving.current = true;
    const sent = draftRef.current;
    setState("saving"); setError("");
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/sections/${encodeURIComponent(sectionId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: sent.split(/\n\s*\n/).filter((p) => p.trim()), expectedRevision: currentRevision.current, actorRole }),
      });
      const result = await response.json();
      if (response.status === 409 && mounted.current) { setConflict(true); setLatest(undefined); }
      if (!response.ok) throw new Error(result.error ?? "The section could not be saved.");
      currentRevision.current = result.section.revision;
      if (sent === draftRef.current) window.localStorage.removeItem(recoveryKey);
      if (!mounted.current) return;
      callbackRef.current.onSaved(result.section);
      if (sent === draftRef.current) { window.localStorage.removeItem(recoveryKey); setState("saved"); }
      else setState("unsaved");
    } catch (failure) {
      if (mounted.current) { setState("failed"); setError(failure instanceof Error ? failure.message : "Save failed. Your draft is retained."); }
    } finally { saving.current = false; }
  }

  async function compareLatest() {
    setLoadingLatest(true);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/sections/${encodeURIComponent(sectionId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load the saved revision.");
      setLatest(result.section);
    } catch (failure) { setError((failure as Error).message); } finally { setLoadingLatest(false); }
  }

  function resolveConflict(useSaved: boolean) {
    if (!latest) return;
    currentRevision.current = latest.revision ?? revision;
    callbackRef.current.onSaved(latest);
    if (useSaved) {
      draftRef.current = latest.body.join("\n\n"); setDraft(draftRef.current);
      window.localStorage.removeItem(recoveryKey); setState("saved"); setError("");
    } else {
      setError("Your draft is retained against the newer revision. Review it, then retry save.");
    }
    setConflict(false); setLatest(undefined);
  }

  return <section className="section-content-editor" aria-label="Section content editor">
    <div className="object-toolbar editor-toolbar">
      <span role="status" aria-live="polite">{state === "saved" ? <Check size={14} /> : state === "saving" ? <RefreshCcw size={14} /> : null}{state === "saved" ? `Saved · revision ${revision}` : state === "saving" ? "Saving..." : state === "failed" ? "Save failed · draft retained" : "Unsaved changes"}</span>
      {canEdit && <div>
        {editing ? <>
          <button type="button" onClick={() => void save()} disabled={state === "saving" || state === "saved" || conflict}><Save size={15} />{state === "failed" ? "Retry save" : "Save"}</button>
          <button type="button" onClick={() => setEditing(false)} disabled={state !== "saved"}><X size={15} />Done</button>
        </> : <button type="button" onClick={() => setEditing(true)}><PenLine size={15} />Edit section</button>}
      </div>}
    </div>
    {error && <p role="alert" className="mutation-error">{error}</p>}
    {conflict && <div className="section-conflict" role="region" aria-label="Resolve section conflict">
      <button type="button" disabled={loadingLatest} onClick={() => void compareLatest()}><RefreshCcw size={14} />{loadingLatest ? "Loading..." : "Compare saved revision"}</button>
      {latest && <><details open><summary>Latest saved text · revision {latest.revision}</summary><div className="section-prose">{latest.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div></details><div className="object-toolbar"><button type="button" onClick={() => resolveConflict(true)}>Use latest saved version</button><button type="button" onClick={() => resolveConflict(false)}>Continue with my draft</button></div></>}
    </div>}
    {editing && canEdit ? <textarea className="section-textarea" aria-label={`${title} content`} value={draft} onChange={(event) => {
      const value = event.target.value;
      draftRef.current = value; setDraft(value); setState("unsaved");
      window.localStorage.setItem(recoveryKey, value);
    }} /> : <div className="section-prose">{body.length ? body.map(renderParagraph) : <p className="empty-copy">No content yet.</p>}</div>}
  </section>;
}
