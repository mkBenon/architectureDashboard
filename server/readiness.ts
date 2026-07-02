import {
  getProject,
  listDocuments,
  listPendingActions,
  logicalArtifactId,
  type WorkbenchDb,
} from "./db.js";
import { computeProjectFindings } from "./monitor.js";
import type { SectionStatus, StageKey } from "./types.js";

// Project readiness: one server-derived answer to "where does each stage
// stand and what is blocking it". The UI must never invent stage status from
// partial client state — especially not a misleading "complete" while a
// clarification is still waiting for the owner's answer.

export type StageReadinessStatus = "not_started" | "in_progress" | "blocked" | "ready_for_review" | "approved";

export type StageReadinessBlocker = {
  documentId?: string;
  kind: string;
  message: string;
  sectionId?: string;
  severity: "info" | "warning" | "critical";
};

export type StageReadiness = {
  approvedSectionCount: number;
  blockers: StageReadinessBlocker[];
  clarificationPending: boolean;
  pendingActionCount: number;
  sectionCount: number;
  sectionsWithContentCount: number;
  stageKey: StageKey;
  status: StageReadinessStatus;
};

export type ProjectReadiness = {
  generatedAt: string;
  projectId: string;
  stages: Record<StageKey, StageReadiness>;
};

const STAGE_KEYS: StageKey[] = ["standards", "business", "hla", "quality"];
const INTAKE_PLACEHOLDER = /waiting for source-document intake/i;
const REVIEWED_STATUSES = new Set<SectionStatus>(["Reviewed", "Approved"]);

export function computeProjectReadiness(db: WorkbenchDb, projectId: string, now: Date = new Date()): ProjectReadiness {
  getProject(db, projectId);
  const documents = listDocuments(db, projectId);
  const docStageByLogicalId = new Map(documents.map((document) => [logicalArtifactId(document.id), document.stageKey]));
  const pendingActions = listPendingActions(db, projectId);
  const findings = computeProjectFindings(db, projectId, now);

  const stages = {} as Record<StageKey, StageReadiness>;
  for (const stageKey of STAGE_KEYS) {
    const sections = documents
      .filter((document) => document.stageKey === stageKey)
      .flatMap((document) => document.sections);
    const sectionsWithContent = sections.filter((section) => sectionHasContent(section.body));
    const approvedSections = sections.filter((section) => section.status === "Approved");

    const stageActions = pendingActions.filter(
      (action) => resolveActionStage(action, docStageByLogicalId) === stageKey,
    );
    const clarifications = stageActions.filter((action) => action.type === "request_clarification");

    const blockers: StageReadinessBlocker[] = clarifications.map((action) => ({
      documentId: action.payload.documentId ?? action.payload.targetDocumentId,
      kind: "clarification",
      message: `Inputs captured; answer still needed — "${action.title}" is waiting for the owner's reply.`,
      sectionId: action.payload.sectionId ?? action.payload.targetSectionId,
      severity: "warning",
    }));
    for (const finding of findings) {
      const findingStage = finding.stageKey ?? (finding.type === "traceability_blocker" ? "hla" : undefined);
      if (findingStage !== stageKey) {
        continue;
      }
      blockers.push({
        documentId: finding.documentId,
        kind: finding.type,
        message: finding.detail ? `${finding.title} — ${finding.detail}` : finding.title,
        sectionId: finding.sectionId,
        severity: finding.severity,
      });
    }

    stages[stageKey] = {
      approvedSectionCount: approvedSections.length,
      blockers,
      clarificationPending: clarifications.length > 0,
      pendingActionCount: stageActions.length,
      sectionCount: sections.length,
      sectionsWithContentCount: sectionsWithContent.length,
      stageKey,
      status: deriveStageStatus({
        approvedSections: approvedSections.length,
        blockers,
        clarificationPending: clarifications.length > 0,
        pendingActions: stageActions.length,
        reviewedOrApprovedSections: sections.filter((section) => REVIEWED_STATUSES.has(section.status)).length,
        sections: sections.length,
        sectionsWithContent: sectionsWithContent.length,
      }),
    };
  }

  return { generatedAt: now.toISOString(), projectId, stages };
}

function deriveStageStatus({
  approvedSections,
  blockers,
  clarificationPending,
  pendingActions,
  reviewedOrApprovedSections,
  sections,
  sectionsWithContent,
}: {
  approvedSections: number;
  blockers: StageReadinessBlocker[];
  clarificationPending: boolean;
  pendingActions: number;
  reviewedOrApprovedSections: number;
  sections: number;
  sectionsWithContent: number;
}): StageReadinessStatus {
  if (sectionsWithContent === 0 && pendingActions === 0 && !clarificationPending) {
    return "not_started";
  }
  if (clarificationPending || blockers.some((blocker) => blocker.severity !== "info")) {
    return "blocked";
  }
  if (sections > 0 && approvedSections === sections) {
    return "approved";
  }
  if (sections > 0 && sectionsWithContent === sections && reviewedOrApprovedSections === sections) {
    return "ready_for_review";
  }
  return "in_progress";
}

function sectionHasContent(body: string[] | undefined) {
  const text = (body ?? []).join(" ").trim();
  return text.length > 0 && !INTAKE_PLACEHOLDER.test(text);
}

function resolveActionStage(
  action: {
    payload: { agentSource?: { stageKey?: StageKey }; documentId?: string; targetDocumentId?: string };
  },
  docStageByLogicalId: Map<string, StageKey>,
): StageKey | undefined {
  const documentId = action.payload.documentId ?? action.payload.targetDocumentId;
  if (documentId) {
    const byDocument = docStageByLogicalId.get(logicalArtifactId(documentId));
    if (byDocument) {
      return byDocument;
    }
  }
  return action.payload.agentSource?.stageKey;
}
