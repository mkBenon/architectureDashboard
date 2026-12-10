import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export type RecordField = { name: string; label: string; kind?: "textarea" | "select" | "text"; required?: boolean; disabled?: boolean; options?: Array<{ value: string; label: string }> };

export function WorkbenchDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current!;
    const focusables = () => [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]')];
    (focusables().find((element) => element.tagName !== "BUTTON") ?? focusables()[0] ?? dialog).focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); }
      if (event.key === "Tab") {
        const items = focusables(); const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    dialog.addEventListener("keydown", handle);
    return () => { dialog.removeEventListener("keydown", handle); previous?.focus(); };
  }, []);
  return <div className="workbench-dialog-backdrop"><div className="workbench-dialog" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
    <header><h2>{title}</h2><button type="button" aria-label="Close dialog" title="Close dialog" onClick={onClose}><X size={18} /></button></header>{children}
  </div></div>;
}

export default function RecordDialog({ title, fields, initial, submitLabel = "Save", onClose, onSave }: {
  title: string; fields: RecordField[]; initial: Record<string, string>; submitLabel?: string;
  onClose: () => void; onSave: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <WorkbenchDialog title={title} onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(""); try { await onSave(values); onClose(); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save."); } finally { setBusy(false); } }}>
      {fields.map((field) => <label key={field.name}>{field.label}
        {field.kind === "select" ? <select disabled={field.disabled} aria-label={field.label} required={field.required} value={values[field.name] ?? ""} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        : field.kind === "textarea" ? <textarea disabled={field.disabled} required={field.required} value={values[field.name] ?? ""} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />
        : <input disabled={field.disabled} required={field.required} value={values[field.name] ?? ""} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />}
      </label>)}
      {error && <p role="alert" className="mutation-error">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? "Saving..." : submitLabel}</button></footer>
    </form>
  </WorkbenchDialog>;
}
