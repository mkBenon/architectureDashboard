import { useEffect, useRef, useState } from "react";
import { ExternalLink, PenLine, Plus, Save, X } from "lucide-react";

export type AgentSkill = {
  agentMode: "single_agent" | "multi_agent_review";
  allowedAgents: string[];
  allowedTools: string[];
  approvalMode: "none" | "before_execution" | "before_merge" | "before_release";
  artifactKinds: string[];
  body: string;
  contractYaml: string;
  contentDigest: string;
  dependsOn: string[];
  description: string;
  domain: string;
  eligibleStages: Array<"standards" | "business" | "hla" | "quality">;
  evidenceRequired: string[];
  executionAuthority: "propose" | "execute" | "independently_verify" | "attest";
  failureRoutes: string[];
  id: string;
  kenteDomain: "paragon" | "microfrontend" | "microservice" | "testing" | "qa";
  method: "workbench" | "bmad" | "openspec" | "hybrid";
  methodRole?: string;
  owner: string;
  path: string;
  priority: number;
  promptSignals: string[];
  requiresPromptSignal: boolean;
  requiredEvidence: string[];
  resource: string;
  retestTriggers: string[];
  riskLevel: "low" | "medium" | "high" | "critical";
  sourceUrls: string[];
  stage: "standards" | "business" | "hla" | "quality" | "shared";
  status: "draft" | "active" | "deprecated";
  subagentRoles: string[];
  successCriteria: string[];
  tags: string[];
  taskTypes: string[];
  targetDocuments: string[];
  targetSections: string[];
  title: string;
  version: string;
  verificationRequired: boolean;
  verificationTestTypes: string[];
  workflowIds: string[];
};

export type AgentSkillDraft = {
  agentMode: AgentSkill["agentMode"];
  allowedAgents: string;
  allowedTools: string;
  approvalMode: AgentSkill["approvalMode"];
  artifactKinds: string;
  body: string;
  dependsOn: string;
  description: string;
  domain: string;
  eligibleStages: string;
  executionAuthority: AgentSkill["executionAuthority"];
  failureRoutes: string;
  id: string;
  kenteDomain: AgentSkill["kenteDomain"];
  method: AgentSkill["method"];
  methodRole: string;
  owner: string;
  priority: number;
  promptSignals: string;
  requiresPromptSignal: boolean;
  requiredEvidence: string;
  riskLevel: AgentSkill["riskLevel"];
  sourceUrls: string;
  stage: AgentSkill["stage"];
  subagentRoles: string;
  successCriteria: string;
  taskTypes: string;
  targetDocuments: string;
  targetSections: string;
  title: string;
  version: string;
  workflowIds: string;
};

type Props = {
  creating: boolean;
  message?: string;
  onClose: () => void;
  onSave: (draft: AgentSkillDraft, status: AgentSkill["status"]) => Promise<boolean>;
  open: boolean;
  skill?: AgentSkill;
};

export function createAgentSkillDraft(skill?: AgentSkill): AgentSkillDraft {
  return {
    agentMode: skill?.agentMode ?? "single_agent",
    allowedAgents: skill?.allowedAgents.join(", ") ?? "",
    allowedTools: skill?.allowedTools.join(", ") ?? "",
    approvalMode: skill?.approvalMode ?? "before_merge",
    artifactKinds: skill?.artifactKinds.join(", ") ?? "",
    body: skill?.body ?? "# Purpose\n\nDescribe when this skill should be used and the governed outcome it must produce.\n\n# Workflow\n\n1. Define the governed workflow.",
    dependsOn: skill?.dependsOn.join(", ") ?? "",
    description: skill?.description ?? "",
    domain: skill?.domain ?? "shared",
    eligibleStages: skill?.eligibleStages.join(", ") ?? "",
    executionAuthority: skill?.executionAuthority ?? "propose",
    failureRoutes: skill?.failureRoutes.join(", ") ?? "",
    id: skill?.id ?? "",
    kenteDomain: skill?.kenteDomain ?? "microservice",
    method: skill?.method ?? "workbench",
    methodRole: skill?.methodRole ?? "",
    owner: skill?.owner ?? "kente-sdlc-governance",
    priority: skill?.priority ?? 50,
    promptSignals: skill?.promptSignals.join(", ") ?? "",
    requiresPromptSignal: skill?.requiresPromptSignal ?? false,
    requiredEvidence: skill?.requiredEvidence.join(", ") ?? "",
    riskLevel: skill?.riskLevel ?? "medium",
    sourceUrls: skill?.sourceUrls.join(", ") ?? "",
    stage: skill?.stage ?? "standards",
    subagentRoles: skill?.subagentRoles.join(", ") ?? "",
    successCriteria: skill?.successCriteria.join(", ") ?? "",
    taskTypes: skill?.taskTypes.join(", ") ?? "",
    targetDocuments: skill?.targetDocuments.join(", ") ?? "",
    targetSections: skill?.targetSections.join(", ") ?? "",
    title: skill?.title ?? "",
    version: skill?.version ?? "0.1.0",
    workflowIds: skill?.workflowIds.join(", ") ?? "",
  };
}

export default function AgentSkillDialog({ creating, message, onClose, onSave, open, skill }: Props) {
  const [draft, setDraft] = useState<AgentSkillDraft>(() => createAgentSkillDraft(skill));
  const [editing, setEditing] = useState(creating);
  const [saving, setSaving] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    setDraft(createAgentSkillDraft(skill));
    setEditing(creating);
    setSaving(false);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    queueMicrotask(() => closeButtonRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [creating, open, skill?.id]);

  if (!open) return null;

  const save = async (status: AgentSkill["status"]) => {
    setSaving(true);
    try {
      if (await onSave(draft, status)) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="skill-dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-labelledby="skill-dialog-title"
        aria-modal="true"
        className="skill-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="skill-dialog-header">
          <div>
            <span className="mini-label">{creating ? "New global skill" : `${skill?.stage} · ${skill?.method}`}</span>
            <h2 id="skill-dialog-title">{creating ? "Create Agent Skill" : skill?.title}</h2>
            {!creating && skill ? <p>{skill.id} · v{skill.version} · {skill.status}</p> : null}
          </div>
          <button ref={closeButtonRef} type="button" aria-label="Close skill" title="Close" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {message ? <p className="skills-message skill-dialog-message">{message}</p> : null}

        {!editing && skill ? (
          <div className="skill-detail-view">
            <section>
              <span className="mini-label">Description</span>
              <p>{skill.description}</p>
            </section>

            <dl className="skill-detail-facts">
              <SkillFact label="Stage" value={skill.stage} />
              <SkillFact label="Domain" value={skill.domain} />
              <SkillFact label="KENTE domain" value={skill.kenteDomain} />
              <SkillFact label="Owner" value={skill.owner} />
              <SkillFact label="Risk" value={skill.riskLevel} />
              <SkillFact label="Resource" value={skill.resource} />
              <SkillFact label="Eligible stages" value={skill.eligibleStages.join(", ")} />
              <SkillFact label="Authority" value={skill.executionAuthority.replace(/_/g, " ")} />
              <SkillFact label="Approval" value={skill.approvalMode.replace(/_/g, " ")} />
              <SkillFact label="Method" value={skill.method} />
              <SkillFact label="Method role" value={skill.methodRole} />
              <SkillFact label="Execution" value={skill.agentMode === "multi_agent_review" ? "Multi-agent review" : "Root-only"} />
              <SkillFact label="Priority" value={String(skill.priority)} />
              <SkillFact label="Prompt signal" value={skill.requiresPromptSignal ? "Required" : "Context-selected"} />
              <SkillFact label="File" value={skill.path} />
              <SkillFact label="Digest" value={`sha256:${skill.contentDigest.slice(0, 16)}...`} />
            </dl>

            <section className="skill-instructions-section">
              <span className="mini-label">Complete instructions</span>
              <pre>{skill.body}</pre>
            </section>

            <details className="skill-metadata-editor skill-contract-view">
              <summary>Canonical KENTE OKF contract</summary>
              <pre>{skill.contractYaml}</pre>
            </details>

            <div className="skill-detail-groups">
              <SkillValues label="Target documents" values={skill.targetDocuments} />
              <SkillValues label="Target sections" values={skill.targetSections} />
              <SkillValues label="Workflow IDs" values={skill.workflowIds} />
              {skill.taskTypes.join("\0") !== skill.workflowIds.join("\0") ? <SkillValues label="Task types" values={skill.taskTypes} /> : null}
              <SkillValues label="Artifact kinds" values={skill.artifactKinds} />
              <SkillValues label="Prompt signals" values={skill.promptSignals} />
              <SkillValues label="Dependencies" values={skill.dependsOn} />
              <SkillValues label="Required evidence" values={skill.requiredEvidence} />
              <SkillValues label="Success criteria" values={skill.successCriteria} />
              <SkillValues label="Failure routes" values={skill.failureRoutes} />
              <SkillValues label="Allowed tools" values={skill.allowedTools} />
              <SkillValues label="Allowed agents" values={skill.allowedAgents} />
              <SkillValues label="Delegate roles" values={skill.subagentRoles} />
              <SkillValues label="Verification tests" values={skill.verificationTestTypes} />
              <SkillValues label="Verification evidence" values={skill.evidenceRequired} />
              <SkillValues label="Retest triggers" values={skill.retestTriggers} />
            </div>

            {skill.sourceUrls.length ? (
              <section className="skill-source-links">
                <span className="mini-label">Method sources</span>
                {skill.sourceUrls.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    {url}
                  </a>
                ))}
              </section>
            ) : null}

            <footer className="skill-dialog-actions">
              <button type="button" onClick={onClose}>Close</button>
              <button className="primary" type="button" onClick={() => setEditing(true)}>
                <PenLine size={15} aria-hidden="true" />
                Edit skill
              </button>
            </footer>
          </div>
        ) : (
          <form className="skill-detail-form" onSubmit={(event) => { event.preventDefault(); void save("draft"); }}>
            <label>Title<input required value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
            <label>Skill ID<input required disabled={!creating} value={draft.id} onChange={(event) => setDraft((current) => ({ ...current, id: event.target.value }))} placeholder="customer-journey-review" /></label>
            <label>Stage<select disabled={!creating} value={draft.stage} onChange={(event) => setDraft((current) => ({ ...current, stage: event.target.value as AgentSkill["stage"] }))}><option value="shared">Shared</option><option value="standards">Standards</option><option value="business">Business</option><option value="hla">Architecture</option><option value="quality">Quality</option></select></label>
            <label>Domain<input required value={draft.domain} onChange={(event) => setDraft((current) => ({ ...current, domain: event.target.value }))} placeholder="backlog" /></label>
            <label>KENTE domain<select value={draft.kenteDomain} onChange={(event) => setDraft((current) => ({ ...current, kenteDomain: event.target.value as AgentSkill["kenteDomain"] }))}><option value="paragon">Paragon</option><option value="microfrontend">Microfrontend</option><option value="microservice">Microservice</option><option value="testing">Testing</option><option value="qa">QA</option></select></label>
            <label>Owner<input required value={draft.owner} onChange={(event) => setDraft((current) => ({ ...current, owner: event.target.value }))} placeholder="quality-engineering" /></label>
            <label>Risk level<select value={draft.riskLevel} onChange={(event) => setDraft((current) => ({ ...current, riskLevel: event.target.value as AgentSkill["riskLevel"] }))}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label>
            <label>Authority<select value={draft.executionAuthority} onChange={(event) => setDraft((current) => ({ ...current, executionAuthority: event.target.value as AgentSkill["executionAuthority"] }))}><option value="propose">Propose</option><option value="execute">Execute</option><option value="independently_verify">Independently verify</option><option value="attest">Attest</option></select></label>
            <label>Method<select value={draft.method} onChange={(event) => setDraft((current) => ({ ...current, method: event.target.value as AgentSkill["method"] }))}><option value="workbench">Workbench</option><option value="bmad">BMAD</option><option value="openspec">OpenSpec</option><option value="hybrid">Hybrid</option></select></label>
            <label>Execution mode<select value={draft.agentMode} onChange={(event) => setDraft((current) => ({ ...current, agentMode: event.target.value as AgentSkill["agentMode"] }))}><option value="single_agent">Root-only</option><option value="multi_agent_review">Multi-agent review</option></select></label>
            <label>Approval mode<select value={draft.approvalMode} onChange={(event) => setDraft((current) => ({ ...current, approvalMode: event.target.value as AgentSkill["approvalMode"] }))}><option value="none">None</option><option value="before_execution">Before execution</option><option value="before_merge">Before merge</option><option value="before_release">Before release</option></select></label>
            <label>Version<input required value={draft.version} onChange={(event) => setDraft((current) => ({ ...current, version: event.target.value }))} /></label>
            <label className="skill-form-wide">Description<textarea required value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} rows={3} /></label>
            <label className="skill-form-wide">Instructions<textarea required className="skill-body-editor" value={draft.body} onChange={(event) => setDraft((current) => ({ ...current, body: event.target.value }))} rows={18} /></label>

            <details className="skill-form-wide skill-metadata-editor" open>
              <summary>Method targeting and provenance</summary>
              <div>
                <label>Method role<input value={draft.methodRole} onChange={(event) => setDraft((current) => ({ ...current, methodRole: event.target.value }))} /></label>
                <label>Eligible stages<input value={draft.eligibleStages} onChange={(event) => setDraft((current) => ({ ...current, eligibleStages: event.target.value }))} placeholder="business, hla, quality" /></label>
                <label>Priority<input type="number" value={draft.priority} onChange={(event) => setDraft((current) => ({ ...current, priority: Number(event.target.value) }))} /></label>
                <label>Target documents<input value={draft.targetDocuments} onChange={(event) => setDraft((current) => ({ ...current, targetDocuments: event.target.value }))} placeholder="brs, frs" /></label>
                <label>Target sections<input value={draft.targetSections} onChange={(event) => setDraft((current) => ({ ...current, targetSections: event.target.value }))} placeholder="requirements, acceptance" /></label>
                <label>Workflow IDs<input value={draft.workflowIds} onChange={(event) => setDraft((current) => ({ ...current, workflowIds: event.target.value }))} /></label>
                <label>Task types<input value={draft.taskTypes} onChange={(event) => setDraft((current) => ({ ...current, taskTypes: event.target.value }))} /></label>
                <label>Artifact kinds<input value={draft.artifactKinds} onChange={(event) => setDraft((current) => ({ ...current, artifactKinds: event.target.value }))} /></label>
                <label>Prompt signals<input value={draft.promptSignals} onChange={(event) => setDraft((current) => ({ ...current, promptSignals: event.target.value }))} /></label>
                <label>Source URLs<input value={draft.sourceUrls} onChange={(event) => setDraft((current) => ({ ...current, sourceUrls: event.target.value }))} /></label>
                <label>Dependencies<input value={draft.dependsOn} onChange={(event) => setDraft((current) => ({ ...current, dependsOn: event.target.value }))} /></label>
                <label>Required evidence<input value={draft.requiredEvidence} onChange={(event) => setDraft((current) => ({ ...current, requiredEvidence: event.target.value }))} /></label>
                <label>Success criteria<input value={draft.successCriteria} onChange={(event) => setDraft((current) => ({ ...current, successCriteria: event.target.value }))} /></label>
                <label>Failure routes<input value={draft.failureRoutes} onChange={(event) => setDraft((current) => ({ ...current, failureRoutes: event.target.value }))} /></label>
                <label>Allowed tools<input value={draft.allowedTools} onChange={(event) => setDraft((current) => ({ ...current, allowedTools: event.target.value }))} /></label>
                <label>Allowed agents<input value={draft.allowedAgents} onChange={(event) => setDraft((current) => ({ ...current, allowedAgents: event.target.value }))} placeholder="agent://kente-sdlc/functional-analyst" /></label>
                <label>Delegate roles<input value={draft.subagentRoles} onChange={(event) => setDraft((current) => ({ ...current, subagentRoles: event.target.value }))} /></label>
                <label className="skill-signal-toggle"><input type="checkbox" checked={draft.requiresPromptSignal} onChange={(event) => setDraft((current) => ({ ...current, requiresPromptSignal: event.target.checked }))} /> Require a prompt signal</label>
              </div>
            </details>

            <footer className="skill-dialog-actions">
              {!creating ? <button type="button" onClick={() => setEditing(false)}>Cancel edit</button> : <button type="button" onClick={onClose}>Cancel</button>}
              <button type="submit" disabled={saving}>
                <Save size={15} aria-hidden="true" />
                {saving ? "Saving..." : "Save draft"}
              </button>
              <button className="primary" type="button" disabled={saving} onClick={() => void save("active")}>
                <Plus size={15} aria-hidden="true" />
                {saving ? "Saving..." : "Activate version"}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}

function SkillFact({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function SkillValues({ label, values }: { label: string; values: string[] }) {
  return (
    <section>
      <span className="mini-label">{label}</span>
      {values.length ? <div>{values.map((value) => <span key={value}>{value}</span>)}</div> : <p>None configured</p>}
    </section>
  );
}
