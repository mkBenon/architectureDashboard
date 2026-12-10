import { useEffect, useState } from "react";
import { BadgeCheck, Save } from "lucide-react";

type Config = { requireQaDesignForFrs: boolean; requireApprovedMappings: boolean; requiredArchitectureViews: string[] };
type Version = { version: number; baseVersion: number; status: string; createdAt: string; approvedAt?: string; config: Config };
const viewNames = ["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"];
const defaults: Config = { requireQaDesignForFrs: false, requireApprovedMappings: false, requiredArchitectureViews: ["Business", "Information"] };

export default function StandardsPolicyEditor({ canEdit, actorRole, onSaved }: { canEdit: boolean; actorRole: string; onSaved: () => Promise<void> }) {
  const [versions, setVersions] = useState<Version[]>([]), [config, setConfig] = useState<Config>(defaults);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false; setLoaded(false); setError("");
    void fetch("/api/standards/policies").then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error); if (!cancelled) { const activeVersion = result.versions.find((item: Version) => item.status === "approved"); const draft = result.versions.find((item: Version) => item.status === "draft" && item.baseVersion === (activeVersion?.version ?? 0)); setVersions(result.versions); setConfig(draft?.config ?? activeVersion?.config ?? defaults); setLoaded(true); } }).catch(failure => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; };
  }, [reload]);
  const active = versions.find(item => item.status === "approved");
  const latestDraft = versions.find(item => item.status === "draft" && item.baseVersion === (active?.version ?? 0));
  const displayed = canEdit ? config : active?.config ?? defaults;
  async function post(url: string, body: unknown) {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Workbench-Role": actorRole }, body: JSON.stringify(body) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Policy update failed.");
      setVersions(result.versions); setConfig((url.endsWith("/approve") ? result.versions.find((item: Version) => item.status === "approved") : result.versions[0]).config); await onSaved();
    } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  return <section className="standards-policy-editor" aria-label="Global governance policy">
    <div className="object-toolbar"><h4>Global governance policy</h4><span>{active ? `Baseline v${active.version}` : "No approved typed baseline"}</span></div>
    {error && <p role="alert" className="mutation-error">{error}{!loaded && <button type="button" onClick={() => setReload(value => value + 1)}>Retry loading</button>}</p>}
    {canEdit && latestDraft && <p className="empty-copy">Draft v{latestDraft.version} · not enforced until approved</p>}
    <fieldset disabled={!canEdit || !loaded || busy} className="unframed-fieldset">
      <label className="policy-toggle"><input type="checkbox" checked={displayed.requireQaDesignForFrs} onChange={event => setConfig({ ...config, requireQaDesignForFrs: event.target.checked })} />QA design coverage before FRS approval</label>
      <label className="policy-toggle"><input type="checkbox" checked={displayed.requireApprovedMappings} onChange={event => setConfig({ ...config, requireApprovedMappings: event.target.checked })} />Human-reviewed eTOM mappings before requirement approval</label>
      <fieldset><legend>Required architecture views</legend><div className="policy-view-options">{viewNames.map(view => <label key={view}><input type="checkbox" checked={displayed.requiredArchitectureViews.includes(view)} onChange={event => setConfig({ ...config, requiredArchitectureViews: event.target.checked ? [...config.requiredArchitectureViews, view] : config.requiredArchitectureViews.filter(item => item !== view) })} />{view}</label>)}</div></fieldset>
    </fieldset>
    {canEdit && <div className="object-toolbar"><span><button type="button" disabled={!loaded || busy} onClick={() => void post("/api/standards/policies", { config, baseVersion: active?.version ?? 0 })}><Save size={14} />Save policy revision</button>
      {latestDraft && <button type="button" className="primary" disabled={busy || JSON.stringify(config) !== JSON.stringify(latestDraft.config)} onClick={() => void post(`/api/standards/policies/${latestDraft.version}/approve`, {})}><BadgeCheck size={14} />Approve baseline v{latestDraft.version}</button>}</span></div>}
    {versions.length > 0 && <details><summary>Policy history</summary>{versions.map(version => <p key={version.version}>v{version.version} · {version.status} · {new Date(version.approvedAt ?? version.createdAt).toLocaleString()}</p>)}</details>}
  </section>;
}
