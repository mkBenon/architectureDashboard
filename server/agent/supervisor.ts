import { extractBmadSourceFromPrompt } from "../../src/bmadCatalog.js";
import type { AgentRoutingDecision, ChatContext, StageKey } from "../types.js";
import { getStageAgentSkill } from "./stage-skills.js";

const STAGE_SIGNALS: Record<StageKey, string[]> = {
  business: [
    "brs",
    "frs",
    "business requirement",
    "functional requirement",
    "acceptance criteria",
    "use case",
    "user journey",
    "stakeholder",
  ],
  hla: ["hla", "architecture", "adr", "decision", "raid", "target state", "transition", "as-is", "as is", "dependency", "sequence diagram"],
  quality: ["qa", "test case", "bdd", "uat", "defect", "bug", "failed", "passed", "blocked", "evidence", "atdd"],
  standards: ["standard", "template", "pattern", "governance gate", "method", "framework", "reference architecture"],
};

export function selectStageAgentRouting(prompt: string, context: ChatContext): AgentRoutingDecision {
  const activeStage = context.activeStage;
  const skill = getStageAgentSkill(activeStage);
  const bmadSource = extractBmadSourceFromPrompt(prompt);
  const matchedSignals = collectMatchedSignals(prompt, activeStage);
  if (bmadSource?.workflowId) {
    matchedSignals.push(`bmad:${bmadSource.workflowId}`);
  }
  if (bmadSource?.stageKey && bmadSource.stageKey !== activeStage) {
    matchedSignals.push(`active-stage-boundary:${activeStage}`);
  }

  return {
    agentRole: skill.agentRole,
    confidence: matchedSignals.length ? 0.82 : 0.72,
    handoffReason:
      bmadSource?.stageKey && bmadSource.stageKey !== activeStage
        ? `BMAD referenced ${bmadSource.stageKey}, but the supervisor kept routing inside the active ${activeStage} stage.`
        : `Active ${activeStage} stage routed to ${skill.agentRole}.`,
    matchedSignals: matchedSignals.length ? matchedSignals : [`active-stage:${activeStage}`],
    skillId: skill.skillId,
    stageKey: skill.stageKey,
  };
}

export function applyStageAgentRouting(context: ChatContext, routing: AgentRoutingDecision): ChatContext {
  const skill = getStageAgentSkill(routing.stageKey);
  return {
    ...context,
    activeStage: routing.stageKey,
    agentRouting: routing,
    agentSkill: skill,
  };
}

export function stageAgentSourceMetadata(routing: AgentRoutingDecision) {
  return {
    agentRole: routing.agentRole,
    handoffReason: routing.handoffReason,
    skillId: routing.skillId,
    stageKey: routing.stageKey,
  };
}

function collectMatchedSignals(prompt: string, stage: StageKey) {
  const normalizedPrompt = prompt.toLowerCase();
  const matches = STAGE_SIGNALS[stage].filter((signal) => normalizedPrompt.includes(signal));
  return [...new Set(matches)].slice(0, 3);
}
