import {
  getProject,
  listDocuments,
  listPendingActions,
  logicalArtifactId,
  type WorkbenchDb,
} from "./db.js";
import { computeProjectFindings } from "./monitor.js";
import { computeProjectReadiness } from "./readiness.js";
import type { StageKey } from "./types.js";
import { getRoleCapabilities } from "../shared/role-capabilities.js";

export type WorkQueueTask = {
  detail: string;
  documentId?: string;
  id: string;
  kind: "start" | "clarification" | "proposal" | "readiness" | "monitor" | "review";
  sectionId?: string;
  severity: "critical" | "warning" | "info";
  stageKey: StageKey;
  title: string;
};

export type ProjectWorkQueue = {
  generatedAt: string;
  projectId: string;
  role: string;
  summary: { blocked: number; pending: number; review: number };
  tasks: WorkQueueTask[];
};

const stageOrder: StageKey[] = ["standards", "business", "hla", "quality"];
const severityRank = { critical: 0, warning: 1, info: 2 } as const;

export function getProjectWorkQueue(db: WorkbenchDb, projectId: string, role = "Functional Analyst"): ProjectWorkQueue {
  getProject(db, projectId);
  const documents = listDocuments(db, projectId);
  const documentStage = new Map(documents.map((document) => [document.id, document.stageKey]));
  const readiness = computeProjectReadiness(db, projectId);
  const tasks: WorkQueueTask[] = [];

  for (const action of listPendingActions(db, projectId)) {
    const documentId = action.payload.documentId ?? action.payload.targetDocumentId;
    const stageKey = documentId
      ? documentStage.get(documentId)
      : asStageKey(action.payload.agentSource?.stageKey);
    if (!stageKey) {
      continue;
    }
    const isClarification = action.type === "request_clarification";
    tasks.push({
      detail: isClarification
        ? action.payload.clarification?.questions[0] ?? action.rationale
        : action.rationale,
      documentId,
      id: `action:${action.id}`,
      kind: isClarification ? "clarification" : "proposal",
      sectionId: action.payload.sectionId ?? action.payload.targetSectionId,
      severity: isClarification ? "warning" : "info",
      stageKey,
      title: isClarification ? "Answer agent question" : action.title,
    });
  }

  for (const stage of stageOrder) {
    if (readiness.stages[stage].status === "not_started") {
      const document = documents.find((item) => item.stageKey === stage && (role !== "Functional Analyst" || stage !== "business" || logicalArtifactId(item.id) === "frs"));
      if (document) tasks.push({ id: `start:${stage}`, stageKey: stage, kind: "start", severity: "info", documentId: document.id, sectionId: document.sections[0]?.id, title: `Start ${document.type}`, detail: `Add source material or draft ${document.sections[0]?.title ?? "the first section"}.` });
      continue;
    }
    for (const blocker of readiness.stages[stage].blockers) {
      tasks.push({
        detail: blocker.message,
        documentId: blocker.documentId,
        id: `readiness:${stage}:${blocker.kind}:${blocker.sectionId ?? blocker.message}`,
        kind: "readiness",
        sectionId: blocker.sectionId,
        severity: blocker.severity,
        stageKey: stage,
        title: `${stageLabel(stage)} needs attention`,
      });
    }
  }

  for (const finding of computeProjectFindings(db, projectId)) {
    const stageKey = asStageKey(finding.stageKey) ?? resolveStageForDocument(finding.documentId, documents) ?? "business";
    if (readiness.stages[stageKey].status === "not_started") continue;
    tasks.push({
      detail: finding.detail || finding.title,
      documentId: finding.documentId,
      id: `monitor:${finding.key}`,
      kind: "monitor",
      sectionId: finding.sectionId,
      severity: finding.severity,
      stageKey,
      title: finding.title,
    });
  }

  for (const document of documents) {
    const reviewSection = document.sections.find((section) => section.status === "Reviewed");
    if (!reviewSection) {
      continue;
    }
    tasks.push({
      detail: `${document.type} / ${reviewSection.title} is ready for a human decision.`,
      documentId: document.id,
      id: `review:${document.id}:${reviewSection.id}`,
      kind: "review",
      sectionId: reviewSection.id,
      severity: "info",
      stageKey: document.stageKey,
      title: "Review approved-ready section",
    });
  }

  const allowedStages = stagesForRole(role);
  const deduped = Array.from(new Map(tasks.map((task) => [task.id, task])).values())
    .filter((task) => allowedStages.includes(task.stageKey))
    .sort((left, right) => {
      const severityDifference = severityRank[left.severity] - severityRank[right.severity];
      if (severityDifference !== 0) {
        return severityDifference;
      }
      const stageDifference = stageOrder.indexOf(left.stageKey) - stageOrder.indexOf(right.stageKey);
      return stageDifference || left.title.localeCompare(right.title);
    });

  return {
    generatedAt: new Date().toISOString(),
    projectId,
    role,
    summary: {
      blocked: deduped.filter((task) => task.severity === "critical" || task.kind === "clarification").length,
      pending: deduped.filter((task) => task.kind === "proposal").length,
      review: deduped.filter((task) => task.kind === "review").length,
    },
    tasks: deduped,
  };
}

function resolveStageForDocument(documentId: string | undefined, documents: ReturnType<typeof listDocuments>) {
  if (!documentId) {
    return undefined;
  }
  return documents.find((document) => logicalArtifactId(document.id) === logicalArtifactId(documentId))?.stageKey;
}

function stageLabel(stage: StageKey) {
  return {
    business: "Business requirements",
    hla: "Architecture",
    quality: "Quality engineering",
    standards: "Global standards",
  }[stage];
}

function asStageKey(value: unknown): StageKey | undefined {
  return typeof value === "string" && stageOrder.includes(value as StageKey) ? (value as StageKey) : undefined;
}

function stagesForRole(role: string): StageKey[] {
  const permissions = getRoleCapabilities(role).permissions;
  const stages = stageOrder.filter((stage) => Boolean(permissions[stage]?.length));
  return stages.length ? stages : stageOrder;
}
