import {
  applyProposedAction,
  createAuditEvent,
  getSection,
  type WorkbenchDb,
} from "../db.js";
import { runWithRequestActor, type RequestActor } from "../request-context.js";
import type { ProposedAction } from "../types.js";
import { evaluateAgentActionPolicy, getAutonomyLevel } from "./policy.js";

// Reserved identity for actions the agent applies on its own. Auto-applied
// changes are audited against this actor (with the initiating persona in the
// details), never against the requesting user.
export const AGENT_ACTOR: RequestActor = {
  email: "agent@workbench.local",
  name: "Workbench Agent (auto-apply)",
  role: "Agent",
  userId: "workbench-agent",
};

export type AutoApplyResult = ReturnType<typeof applyProposedAction>;

// Applies a freshly created agent proposal when — and only when — the policy
// engine still classifies it auto_apply against the section's live state.
// Returns undefined when the action must stay a pending proposal; never throws.
export function maybeAutoApplyAgentAction(
  db: WorkbenchDb,
  action: ProposedAction,
  initiatedByRole?: string,
): AutoApplyResult | undefined {
  if (action.payload.templateSource || action.payload.harnessSource) return undefined;
  if (getAutonomyLevel() !== "act") {
    return undefined;
  }
  if (action.status !== "pending") {
    return undefined;
  }
  const documentId = action.payload.documentId ?? action.payload.targetDocumentId;
  const sectionId = action.payload.sectionId ?? action.payload.targetSectionId;
  if (!documentId || !sectionId) {
    return undefined;
  }

  try {
    const current = getSection(db, documentId, sectionId);
    const decision = evaluateAgentActionPolicy({
      actionType: action.type,
      autonomyLevel: "act",
      bmadSource: Boolean(action.payload.bmadSource),
      confidence: action.payload.confidence,
      sectionStatus: current.status,
      sectionTitle: current.title,
    });
    if (decision.disposition !== "auto_apply") {
      return undefined;
    }

    const result = runWithRequestActor(AGENT_ACTOR, () =>
      applyProposedAction(db, action.id, AGENT_ACTOR.role, { documentId, sectionId }),
    );
    const autoAppliedAt = new Date().toISOString();
    const payload = {
      ...result.action.payload,
      autoApplied: { at: autoAppliedAt, initiatedByRole },
      policy: decision,
    };
    db.prepare("update proposed_actions set payload_json = ? where id = ?").run(
      JSON.stringify(payload),
      action.id,
    );
    runWithRequestActor(AGENT_ACTOR, () => {
      createAuditEvent(db, {
        action: "agent.action.auto_applied",
        actorRole: AGENT_ACTOR.role,
        details: {
          actionTitle: action.title,
          confidence: action.payload.confidence,
          initiatedByRole,
          policyReason: decision.reason,
        },
        projectId: String(action.projectId),
        targetId: action.id,
        targetType: "proposed_action",
      });
    });
    return { ...result, action: { ...result.action, payload } };
  } catch {
    // Any failure (policy re-check, readiness, races) leaves the action pending
    // for normal human review — auto-apply must never surface as an error.
    return undefined;
  }
}
