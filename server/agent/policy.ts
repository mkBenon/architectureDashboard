import type { ProposedAction, SectionStatus } from "../types.js";

// The governance contract for agent-originated actions. This is the one place that
// decides whether a proposed change is blocked, must be human-applied, or may be
// auto-applied within policy. It is a security surface — keep it small and explicit.

export type PolicyDisposition = "auto_apply" | "propose" | "block";
export type AutonomyLevel = "suggest" | "act";

export type PolicyDecision = {
  contentClass: string;
  disposition: PolicyDisposition;
  reason: string;
};

export type PolicyInput = {
  actionType: ProposedAction["type"];
  autonomyLevel: AutonomyLevel;
  confidence?: number;
  desiredStatus?: SectionStatus;
  bmadSource?: boolean;
  sectionStatus?: SectionStatus;
  sectionTitle?: string;
};

const SECTION_EDIT_TYPES = new Set<ProposedAction["type"]>([
  "append_section_paragraph",
  "replace_section_body",
  "add_section_visuals",
]);

// Only the lowest-risk action may ever auto-apply: appending grounded prose to a
// section that is still being drafted. Everything else requires a human.
const AUTO_APPLY_TYPES = new Set<ProposedAction["type"]>(["append_section_paragraph"]);
const AUTO_APPLY_STATUSES = new Set<SectionStatus>(["Draft", "AI-generated"]);
const AUTO_APPLY_MIN_CONFIDENCE = Number(process.env.AGENT_AUTO_APPLY_MIN_CONFIDENCE ?? 0.85);

export function getAutonomyLevel(): AutonomyLevel {
  // `act` enables the auto-apply lane. It must stay off until applied agent
  // actions carry an immutable, revocable actor identity (auth is a prerequisite).
  return process.env.AGENT_AUTONOMY_LEVEL === "act" ? "act" : "suggest";
}

export function classifyContent(input: PolicyInput): string {
  if (input.actionType === "set_section_status" && input.desiredStatus === "Approved") {
    return "status_approval";
  }
  if (input.actionType === "propose_ado_work_item_plan") {
    return "backlog_publish";
  }
  const title = (input.sectionTitle ?? "").toLowerCase();
  if (/\badrs?\b|architecture decision/.test(title)) {
    return "architecture_decision";
  }
  if (/target state|target architecture|transition (state|architecture)/.test(title)) {
    return "hla_target_state";
  }
  if (/sign-?off|qa gate|assurance gate/.test(title)) {
    return "qa_signoff";
  }
  return "routine_draft";
}

const HIGH_STAKES_CLASSES = new Set([
  "architecture_decision",
  "hla_target_state",
  "qa_signoff",
  "status_approval",
  "backlog_publish",
]);

export function evaluateAgentActionPolicy(input: PolicyInput): PolicyDecision {
  const contentClass = classifyContent(input);

  // 1. Never let a proposal silently overwrite Approved content. Reopen first.
  if (SECTION_EDIT_TYPES.has(input.actionType) && input.sectionStatus === "Approved") {
    return {
      contentClass: "approved_section",
      disposition: "block",
      reason: "Target section is Approved. Reopen it (set status below Approved) before applying agent changes.",
    };
  }

  // 2. High-stakes classes always require explicit human approval.
  if (HIGH_STAKES_CLASSES.has(contentClass)) {
    return {
      contentClass,
      disposition: "propose",
      reason: `${humanLabel(contentClass)} requires human approval and cannot be auto-applied.`,
    };
  }

  // 3. BMAD is a governed method overlay. It can guide and draft, but the
  // workbench remains the Apply/Reject authority.
  if (input.bmadSource) {
    return {
      contentClass,
      disposition: "propose",
      reason: "BMAD-guided workflow output requires human Apply.",
    };
  }

  // 4. Bounded auto-apply lane (gated by autonomy level + confidence + section state).
  const confidence = input.confidence ?? 0;
  if (
    input.autonomyLevel === "act" &&
    AUTO_APPLY_TYPES.has(input.actionType) &&
    contentClass === "routine_draft" &&
    AUTO_APPLY_STATUSES.has(input.sectionStatus ?? "Draft") &&
    confidence >= AUTO_APPLY_MIN_CONFIDENCE
  ) {
    return {
      contentClass,
      disposition: "auto_apply",
      reason: `Routine draft grounded at ${Math.round(confidence * 100)}% under "act" autonomy.`,
    };
  }

  // 5. Default: governed proposal, human Apply required.
  return {
    contentClass,
    disposition: "propose",
    reason: "Default governance: human Apply required.",
  };
}

function humanLabel(contentClass: string) {
  switch (contentClass) {
    case "architecture_decision":
      return "An architecture decision (ADR)";
    case "hla_target_state":
      return "A target-state architecture change";
    case "qa_signoff":
      return "A QA sign-off change";
    case "status_approval":
      return "Approving a section";
    case "backlog_publish":
      return "A backlog publish plan";
    default:
      return "This change";
  }
}
