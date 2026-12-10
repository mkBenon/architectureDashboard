import { useState } from "react";
import { ArrowRight, ExternalLink, Search } from "lucide-react";
import type { TraceMap, TraceTarget } from "../shared/traceability";

export default function TraceabilityWorkbench({ map, onOpen, compact = false, onExpand }: {
  map: TraceMap; onOpen: (target: TraceTarget) => void; compact?: boolean; onExpand?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const links = map.links.filter(link => (!incompleteOnly || link.status !== "complete") && `${link.fromLabel} ${link.toLabel} ${link.fromType} ${link.toType}`.toLowerCase().includes(query.toLowerCase()));
  const cell = (label: string, type: string, target?: TraceTarget) => <>
    <small>{type}</small>
    {target ? <button type="button" onClick={() => onOpen(target)} title={`Open ${label}`}>{label}<ExternalLink size={12} aria-hidden="true" /></button> : <span>{label}</span>}
  </>;
  return <section className={`traceability-workbench ${compact ? "compact" : ""}`} aria-label="Requirement traceability">
    <div className="object-toolbar"><strong>{map.links.length} links · {map.blockers.length} gaps</strong>{onExpand && <button type="button" onClick={onExpand}>Open matrix</button>}</div>
    <div className="traceability-filters">
      <label className="traceability-search"><Search size={14} aria-hidden="true" /><input type="search" aria-label="Search traceability" placeholder="Find a requirement or test" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label><input type="checkbox" checked={incompleteOnly} onChange={event => setIncompleteOnly(event.target.checked)} />Gaps only</label>
    </div>
    {links.length ? compact ? <ol className="traceability-relationships">{links.map(link => <li key={link.id}>
      <div>{cell(link.fromLabel, link.fromType, link.fromTarget)}</div><ArrowRight size={14} aria-hidden="true" /><div>{cell(link.toLabel, link.toType, link.toTarget)}</div><em className={`trace-status ${link.status}`}>{link.status === "complete" ? "Linked" : link.status === "missing" ? "Missing link" : "Review needed"}</em>
    </li>)}</ol> : <div className="traceability-table-wrap"><table><thead><tr><th>Source</th><th>Relationship</th><th>Destination</th><th>Link state</th></tr></thead><tbody>{links.map(link => <tr key={link.id}><td>{cell(link.fromLabel, link.fromType, link.fromTarget)}</td><td>{link.fromType} → {link.toType}</td><td>{cell(link.toLabel, link.toType, link.toTarget)}</td><td><span className={`trace-status ${link.status}`}>{link.status === "complete" ? "Linked" : link.status === "missing" ? "Missing link" : "Review needed"}</span></td></tr>)}</tbody></table></div>
      : <p className="empty-copy">{map.links.length ? "No links match these filters." : "Add requirements and acceptance criteria to build traceability."}</p>}
  </section>;
}
