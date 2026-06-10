import { buildBoardWorkItems } from "../ado-client.mjs";
import {
  createAuditEvent,
  createChatSession,
  getProject,
  getWorkbench,
  insertProposedAction,
  listAdoRemoteRefs,
  listDocuments,
  logicalArtifactId,
  setProjectAdoMetadata,
  type AdoRemoteRef,
  type WorkbenchDb,
} from "./db.js";
import type {
  DerivedWorkItemPlan,
  DerivedWorkItemPlanItem,
  DocumentIntakeEvent,
  ProposedAction,
  StageKey,
} from "./types.js";

type IntakeTarget = {
  documentId: string;
  sectionId: string;
  stageKey: StageKey;
};

type UploadLike = {
  id?: string;
  local_path?: string;
  mime_type?: string;
  original_name?: string;
};

const DOCUMENT_TARGETS: Record<DocumentIntakeEvent["documentType"], { documentId: string; sectionId: string; stageKey: StageKey }> = {
  "API Contracts": { documentId: "api-contracts", sectionId: "api-contract-library", stageKey: "business" },
  BRS: { documentId: "brs", sectionId: "exec-summary", stageKey: "business" },
  Evidence: { documentId: "qa-assurance", sectionId: "api-evidence", stageKey: "quality" },
  FRS: { documentId: "frs", sectionId: "overview", stageKey: "business" },
  HLA: { documentId: "hla-pack", sectionId: "context", stageKey: "hla" },
  QA: { documentId: "qa-assurance", sectionId: "qa-strategy", stageKey: "quality" },
  Unknown: { documentId: "brs", sectionId: "exec-summary", stageKey: "business" },
};

export function classifyDocumentIntakeSource(sourceName: string, mimeType = ""): DocumentIntakeEvent["documentType"] {
  const value = `${sourceName} ${mimeType}`.toLowerCase();
  if (/\bbrs\b|business requirement|business-requirement/.test(value)) {
    return "BRS";
  }
  if (/\bfrs\b|functional requirement|functional-requirement/.test(value)) {
    return "FRS";
  }
  if (/\bhla\b|high[- ]level architecture|architecture pack/.test(value)) {
    return "HLA";
  }
  if (/\bqa\b|test assurance|test plan|test case|uat/.test(value)) {
    return "QA";
  }
  if (/api|openapi|contract|curl/.test(value)) {
    return "API Contracts";
  }
  if (/evidence|har|screenshot|recording/.test(value)) {
    return "Evidence";
  }
  return "Unknown";
}

export function createDocumentIntakeProposals(
  db: WorkbenchDb,
  projectId: string,
  upload: UploadLike,
): ProposedAction[] {
  const sourceName = String(upload.original_name ?? upload.local_path ?? "uploaded source document");
  const documentType = classifyDocumentIntakeSource(sourceName, String(upload.mime_type ?? ""));
  const intake: DocumentIntakeEvent = {
    documentType,
    extractionStatus: documentType === "Unknown" ? "not-required" : "pending",
    sourceLocation: typeof upload.local_path === "string" ? upload.local_path : undefined,
    sourceName,
    uploadId: typeof upload.id === "string" ? upload.id : undefined,
  };
  const target = resolveIntakeTarget(db, projectId, documentType);

  if (!target || documentType === "Unknown") {
    createAuditEvent(db, {
      action: "document.intake.unclassified",
      actorRole: "Functional Analyst",
      details: intake,
      projectId,
      targetId: intake.uploadId ?? projectId,
      targetType: "upload",
    });
    return [];
  }

  const session = createChatSession(db, {
    documentId: target.documentId,
    projectId,
    sectionId: target.sectionId,
    stageKey: target.stageKey,
    title: `${documentType} intake`,
  });
  const paragraph = buildDocumentIntakeParagraph(intake);
  const action = insertProposedAction(db, {
    payload: {
      documentDraft: [paragraph],
      documentId: target.documentId,
      documentIntake: intake,
      eventContext: "document_intake",
      paragraph,
      previewMode: "append",
      sectionId: target.sectionId,
      status: "AI-generated",
    },
    projectId,
    rationale: `${documentType} source document was received. Review extraction and apply only after the source has been checked.`,
    sessionId: String(session.id),
    title: `Review ${documentType} source intake`,
    type: "append_section_paragraph",
  });

  setProjectAdoMetadata(db, projectId, {
    lastAdoSyncAt: new Date().toISOString(),
    syncStatus: "intake-source-received",
  });
  createAuditEvent(db, {
    action: "document.intake.proposal_created",
    actorRole: "Functional Analyst",
    details: { actionId: action.id, documentType, uploadId: intake.uploadId },
    projectId,
    targetId: action.id,
    targetType: "proposed_action",
  });

  return [action];
}

export function createDerivedWorkItemPlanProposal(
  db: WorkbenchDb,
  projectId: string,
): { action: ProposedAction; plan: DerivedWorkItemPlan } {
  const project = getProject(db, projectId);
  const snapshot = getWorkbench(db, projectId);
  const mapping = buildBoardWorkItems({
    ...snapshot,
    organizationUrl: String(project.ado_org_url ?? ""),
    projectName: String(project.name ?? "Architecture Workbench Project"),
    projectReference: String(project.ado_project_reference ?? project.ado_project_name ?? project.name ?? ""),
    qa: snapshot.qa,
  });
  const plan = buildDerivedWorkItemPlan(mapping, listAdoRemoteRefs(db, projectId));
  const target = resolveIntakeTarget(db, projectId, "FRS") ?? resolveIntakeTarget(db, projectId, "HLA");
  const session = createChatSession(db, {
    documentId: target?.documentId,
    projectId,
    sectionId: target?.sectionId,
    stageKey: target?.stageKey ?? "business",
    title: "Derived ADO work item plan",
  });
  const preview = formatDerivedWorkItemPlan(plan);
  const action = insertProposedAction(db, {
    payload: {
      derivedWorkItemPlan: plan,
      documentDraft: [preview],
      documentId: target?.documentId,
      eventContext: "backlog_derivation",
      previewMode: "create",
      sectionId: target?.sectionId,
      targetDocumentId: target?.documentId,
      targetSectionId: target?.sectionId,
    },
    projectId,
    rationale:
      "Derived from reviewed workbench content. Existing ADO references are excluded from the creation list to prevent duplicates.",
    sessionId: String(session.id),
    title: "Review derived ADO work item plan",
    type: "propose_ado_work_item_plan",
  });

  createAuditEvent(db, {
    action: "backlog.derivation.proposal_created",
    actorRole: "Functional Analyst",
    details: {
      actionId: action.id,
      existingCount: plan.skippedExisting.length,
      newCount: plan.workItems.length,
    },
    projectId,
    targetId: action.id,
    targetType: "proposed_action",
  });

  return { action, plan };
}

function buildDerivedWorkItemPlan(
  mapping: { hierarchy?: string; workItems?: Array<Record<string, unknown>> },
  remoteRefs: AdoRemoteRef[],
): DerivedWorkItemPlan {
  const existingByLocalId = new Map(
    remoteRefs
      .filter((ref) => ref.kind === "work_item" || ref.kind === "test_case" || ref.kind === "bug")
      .flatMap((ref) => [ref.localId, ref.name].filter(Boolean).map((key) => [String(key), ref] as const)),
  );
  const newItems: DerivedWorkItemPlanItem[] = [];
  const skippedExisting: DerivedWorkItemPlanItem[] = [];

  for (const workItem of mapping.workItems ?? []) {
    const item = normalizePlanItem(workItem);
    const existing = existingByLocalId.get(item.temporaryId) ?? existingByLocalId.get(item.title);
    if (existing) {
      skippedExisting.push({
        ...item,
        existingAdoId: existing.adoId,
        publishStatus: "existing",
      });
    } else {
      newItems.push(item);
    }
  }

  return {
    createdAt: new Date().toISOString(),
    hierarchy: mapping.hierarchy ?? "Epic -> Feature -> User Story",
    publishStatus: "proposed",
    skippedExisting,
    source: "workbench",
    workItems: newItems,
  };
}

function normalizePlanItem(workItem: Record<string, unknown>): DerivedWorkItemPlanItem {
  return {
    description: typeof workItem.description === "string" ? workItem.description : undefined,
    parentTemporaryId: typeof workItem.parentTemporaryId === "string" ? workItem.parentTemporaryId : undefined,
    publishStatus: "new",
    tags: Array.isArray(workItem.tags) ? workItem.tags.map(String) : [],
    temporaryId: String(workItem.temporaryId ?? workItem.title ?? "work-item"),
    title: String(workItem.title ?? "Untitled work item"),
    type: String(workItem.type ?? "User Story"),
  };
}

function buildDocumentIntakeParagraph(intake: DocumentIntakeEvent) {
  return [
    `${intake.documentType} source document ${quote(intake.sourceName)} has been received for governed intake.`,
    "Section content remains in draft until the source is extracted, reviewed, and applied through the workbench proposal flow.",
    "Derived backlog, architecture, and QA artifacts must use reviewed BRS and FRS content as their source.",
  ].join(" ");
}

function formatDerivedWorkItemPlan(plan: DerivedWorkItemPlan) {
  const lines = [
    `${plan.hierarchy} creation plan contains ${plan.workItems.length} new item(s) and ${plan.skippedExisting.length} existing item(s).`,
    ...plan.workItems.slice(0, 20).map((item) => `${item.type}: ${item.title}`),
  ];
  if (plan.workItems.length > 20) {
    lines.push(`${plan.workItems.length - 20} additional item(s) are included in the structured plan payload.`);
  }
  if (plan.skippedExisting.length) {
    lines.push(`${plan.skippedExisting.length} item(s) were skipped because matching ADO references already exist.`);
  }
  return lines.join("\n");
}

function resolveIntakeTarget(
  db: WorkbenchDb,
  projectId: string,
  documentType: DocumentIntakeEvent["documentType"],
): IntakeTarget | undefined {
  const configured = DOCUMENT_TARGETS[documentType];
  const document = listDocuments(db, projectId).find((item) => logicalArtifactId(item.id) === configured.documentId);
  const section = document?.sections.find((item) => item.id === configured.sectionId);
  if (!document || !section) {
    return undefined;
  }
  return {
    documentId: document.id,
    sectionId: section.id,
    stageKey: configured.stageKey,
  };
}

function quote(value: string) {
  return `"${value.replace(/"/g, "'")}"`;
}
