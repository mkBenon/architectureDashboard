import { createHash, timingSafeEqual } from "node:crypto";
import {
  createAuditEvent,
  createChatSession,
  createOrUpdateProjectFromAdoIntake,
  createQaTestRun,
  findProjectByAdoMetadata,
  getWebhookEventByDedupeKey,
  getProject,
  getQaWorkbench,
  HttpError,
  insertProposedAction,
  insertWebhookEvent,
  listAdoRemoteRefs,
  listDocuments,
  logicalArtifactId,
  updateWebhookEventResult,
  upsertAdoRemoteRefs,
  type AdoRemoteRef,
  type QaTestCase,
  type WorkbenchDb,
} from "./db.js";
import type {
  ProposedAction,
  StageKey,
  WebhookDecision,
  WebhookSourceMetadata,
  WorkflowExecution,
  ProjectIntakeEvent,
} from "./types.js";

const SUPPORTED_ADO_WORK_ITEM_EVENTS = new Set(["workitem.created", "workitem.updated", "workitem.commented"]);
const SUPPORTED_ADO_PROJECT_EVENTS = new Set([
  "project.created",
  "project.create.completed",
  "Project.CreateQueued",
  "Project.CreateCompleted",
]);
const SUPPORTED_ADO_EVENTS = new Set([...SUPPORTED_ADO_WORK_ITEM_EVENTS, ...SUPPORTED_ADO_PROJECT_EVENTS]);

const ARCHITECTURE_TERMS = [
  "adr",
  "architecture",
  "approval",
  "decision",
  "dependency",
  "governance",
  "hla",
  "risk",
  "target state",
  "target architecture",
  "transition state",
  "transition architecture",
];

const QA_TERMS = [
  "bdd",
  "blocked",
  "bug",
  "defect",
  "evidence",
  "failed",
  "passed",
  "qa",
  "test case",
  "test plan",
  "uat",
];

const WORKFLOW_TERMS = [
  "architecture review",
  "done",
  "qa failed",
  "qa passed",
  "ready for architecture",
  "ready for qa",
];

export type NormalizedAdoWebhookEvent = {
  changedFields: Record<string, { newValue?: string; oldValue?: string }>;
  commentText?: string;
  dedupeKey: string;
  detailedMessageText?: string;
  eventId: string;
  eventType: "workitem.created" | "workitem.updated" | "workitem.commented";
  messageText?: string;
  project: {
    id?: string;
    name?: string;
    url?: string;
  };
  revision?: string;
  searchText: string;
  source: "ado";
  state?: string;
  tags: string[];
  workItemId?: string;
  workItemTitle?: string;
  workItemType?: string;
  workItemUrl?: string;
};

export type NormalizedAdoProjectWebhookEvent = {
  adoOrgUrl?: string;
  dedupeKey: string;
  eventId: string;
  eventType: "project.created" | "project.create.completed" | "Project.CreateQueued" | "Project.CreateCompleted";
  project: {
    id?: string;
    name: string;
    restUrl?: string;
    webUrl?: string;
  };
  rawEventType: string;
  searchText: string;
  source: "ado";
  triggeredBy?: string;
};

type RouteDecision = {
  architecture: boolean;
  matchedRemoteRef?: AdoRemoteRef;
  qa: boolean;
  reason: string;
  relevant: boolean;
  workflow: boolean;
};

export type AdoWebhookHandlerResult = {
  body: {
    accepted: true;
    actionsCreated?: number;
    autoExecuted?: number;
    decision?: WebhookDecision;
    duplicate?: boolean;
    eventId: string;
    projectId?: string;
    reason?: string;
  };
  statusCode: number;
};

export function assertAdoWebhookSecret(
  headers: Record<string, string | string[] | undefined>,
  configuredSecret = process.env.WEBHOOK_SECRET,
) {
  if (!configuredSecret) {
    return;
  }

  const headerValue = headers["x-workbench-webhook-secret"];
  const supplied = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof supplied !== "string" || !timingSafeEqualStrings(supplied, configuredSecret)) {
    throw new HttpError(401, "Webhook secret is invalid.");
  }
}

function timingSafeEqualStrings(supplied: string, expected: string) {
  const suppliedHash = createHash("sha256").update(supplied).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(suppliedHash, expectedHash);
}

export function normalizeAdoWebhookPayload(payload: unknown): NormalizedAdoWebhookEvent | NormalizedAdoProjectWebhookEvent {
  if (!isRecord(payload)) {
    throw new HttpError(400, "ADO webhook payload must be a JSON object.");
  }

  const eventType = stringValue(payload.eventType);
  if (!eventType || !SUPPORTED_ADO_EVENTS.has(eventType)) {
    throw new HttpError(400, "Unsupported ADO webhook event type.");
  }
  if (SUPPORTED_ADO_PROJECT_EVENTS.has(eventType)) {
    return normalizeAdoProjectWebhookPayload(payload, eventType) as unknown as NormalizedAdoWebhookEvent;
  }

  const resource = isRecord(payload.resource) ? payload.resource : {};
  const fields = normalizeFields(isRecord(resource.fields) ? resource.fields : {});
  const workItemId = stringValue(resource.id) ?? stringValue(resource.workItemId);
  const workItemTitle = fieldValue(fields, "System.Title") ?? stringValue(resource.title);
  const workItemType = fieldValue(fields, "System.WorkItemType") ?? stringValue(resource.workItemType);
  const state = fieldValue(fields, "System.State") ?? stringValue(resource.state);
  const tags = splitTags(fieldValue(fields, "System.Tags") ?? stringValue(resource.tags));
  const revision = fieldValue(fields, "System.Rev") ?? stringValue(resource.rev) ?? stringValue(resource.revision);
  const messageText = getMessageText(payload.message);
  const detailedMessageText = getMessageText(payload.detailedMessage);
  const commentText =
    extractCommentText(resource) ??
    (eventType === "workitem.commented" ? fieldValue(fields, "System.History") ?? detailedMessageText : undefined);
  const eventId =
    stringValue(payload.id) ??
    stringValue(payload.notificationId) ??
    [eventType, workItemId ?? "unknown", stringValue(payload.createdDate) ?? Date.now()].join(":");
  const projectContainer = isRecord(payload.resourceContainers)
    ? isRecord(payload.resourceContainers.project)
      ? payload.resourceContainers.project
      : {}
    : {};
  const workItemUrl = extractWorkItemUrl(resource, messageText, detailedMessageText);
  const dedupeKey = [
    "ado",
    eventId,
    eventType,
    workItemId ?? "no-work-item",
    revision ?? extractCommentId(resource) ?? hashStable(commentText ?? detailedMessageText ?? messageText ?? ""),
  ].join(":");
  const changedFields = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value.oldValue !== undefined || value.newValue !== undefined),
  );
  const searchText = [
    eventType,
    workItemId,
    workItemTitle,
    workItemType,
    state,
    tags.join(" "),
    commentText,
    messageText,
    detailedMessageText,
    Object.keys(changedFields).join(" "),
    Object.values(changedFields)
      .flatMap((value) => [value.oldValue, value.newValue])
      .join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return {
    changedFields,
    commentText: cleanText(commentText),
    dedupeKey,
    detailedMessageText: cleanText(detailedMessageText),
    eventId,
    eventType: eventType as NormalizedAdoWebhookEvent["eventType"],
    messageText: cleanText(messageText),
    project: {
      id: stringValue(projectContainer.id),
      name: stringValue(projectContainer.name),
      url: stringValue(projectContainer.url),
    },
    revision,
    searchText,
    source: "ado",
    state,
    tags,
    workItemId,
    workItemTitle,
    workItemType,
    workItemUrl,
  };
}

function normalizeAdoProjectWebhookPayload(
  payload: Record<string, unknown>,
  eventType: string,
): NormalizedAdoProjectWebhookEvent {
  const resource = isRecord(payload.resource) ? payload.resource : {};
  const project = isRecord(resource.project)
    ? resource.project
    : isRecord(payload.project)
      ? payload.project
      : resource;
  const containers = isRecord(payload.resourceContainers) ? payload.resourceContainers : {};
  const projectContainer = isRecord(containers.project) ? containers.project : {};
  const projectId = stringValue(project.id) ?? stringValue(project.projectId) ?? stringValue(projectContainer.id);
  const projectName =
    cleanText(stringValue(project.name) ?? stringValue(project.projectName) ?? stringValue(projectContainer.name)) ??
    cleanText(getMessageText(payload.message)?.match(/Project\s+(.+?)\s+(?:creation|created|was)/i)?.[1]);
  if (!projectName) {
    throw new HttpError(400, "ADO project-created webhook payload is missing a project name.");
  }
  const restUrl = stringValue(project.url) ?? stringValue(project.restUrl);
  const webUrl =
    stringValue(project.webUrl) ??
    stringValue(project.web_url) ??
    (stringValue(projectName) && extractOrganizationUrl(restUrl)
      ? `${extractOrganizationUrl(restUrl)}/${encodeURIComponent(projectName)}`
      : undefined);
  const eventId =
    stringValue(payload.id) ??
    stringValue(payload.notificationId) ??
    [eventType, projectId ?? projectName, stringValue(payload.createdDate) ?? Date.now()].join(":");
  const triggeredBy =
    getIdentityName(resource.createdBy) ??
    getIdentityName(payload.createdBy) ??
    cleanText(getMessageText(payload.message)?.replace(/\s+/g, " "));

  return {
    adoOrgUrl: extractOrganizationUrl(webUrl ?? restUrl),
    dedupeKey: ["ado", eventId, eventType, projectId ?? projectName].join(":"),
    eventId,
    eventType: eventType as NormalizedAdoProjectWebhookEvent["eventType"],
    project: {
      id: projectId,
      name: projectName,
      restUrl,
      webUrl,
    },
    rawEventType: eventType,
    searchText: [eventType, projectId, projectName, restUrl, webUrl].filter(Boolean).join(" ").toLowerCase(),
    source: "ado",
    triggeredBy,
  };
}

export function routeAdoWebhookEvent(
  db: WorkbenchDb,
  projectId: string,
  event: NormalizedAdoWebhookEvent,
): RouteDecision {
  const refs = listAdoRemoteRefs(db, projectId);
  const matchedRemoteRef = findMatchedRemoteRef(refs, event);
  const architecture =
    includesAny(event.searchText, ARCHITECTURE_TERMS) ||
    /architecture|hla|adr|document_section/.test(`${matchedRemoteRef?.kind ?? ""} ${matchedRemoteRef?.localType ?? ""}`);
  const qa =
    includesAny(event.searchText, QA_TERMS) ||
    ["bug", "test_case", "test_run", "test_plan", "test_suite"].includes(matchedRemoteRef?.kind ?? "");
  const workflow = includesAny(event.searchText, WORKFLOW_TERMS) || hasWorkflowStateChange(event);
  const relevant = architecture || qa || workflow || Boolean(matchedRemoteRef);

  return {
    architecture,
    matchedRemoteRef,
    qa,
    reason: relevant
      ? [
          architecture ? "architecture trigger" : undefined,
          qa ? "QA trigger" : undefined,
          workflow ? "workflow state trigger" : undefined,
          matchedRemoteRef ? "matched ADO remote reference" : undefined,
        ]
          .filter(Boolean)
          .join(", ")
      : "No architecture, QA, workflow, or known remote-reference trigger was detected.",
    relevant,
    workflow,
  };
}

export function handleAdoWebhook(
  db: WorkbenchDb,
  projectId: string,
  payload: unknown,
): AdoWebhookHandlerResult {
  getProject(db, projectId);
  const normalized = normalizeAdoWebhookPayload(payload);
  if (isProjectWebhookEvent(normalized)) {
    return handleAdoProjectWebhook(db, normalized);
  }
  const inserted = insertWebhookEvent(db, {
    dedupeKey: normalized.dedupeKey,
    eventId: normalized.eventId,
    eventType: normalized.eventType,
    normalized: normalized as unknown as Record<string, unknown>,
    payload: payload as Record<string, unknown>,
    projectId,
    source: "ado",
    workItemId: normalized.workItemId,
  });

  if (inserted.duplicate) {
    return {
      body: {
        accepted: true,
        duplicate: true,
        eventId: inserted.event.eventId,
      },
      statusCode: 200,
    };
  }

  const route = routeAdoWebhookEvent(db, projectId, normalized);
  if (!route.relevant) {
    updateWebhookEventResult(db, inserted.event.id, {
      decision: "ignored",
      reason: route.reason,
      status: "ignored",
    });
    createAuditEvent(db, {
      action: "webhook.ignored",
      actorRole: "Webhook",
      details: { eventId: normalized.eventId, eventType: normalized.eventType, reason: route.reason },
      projectId,
      targetId: inserted.event.id,
      targetType: "webhook_event",
    });
    return {
      body: {
        accepted: true,
        decision: "ignored",
        eventId: normalized.eventId,
        reason: route.reason,
      },
      statusCode: 200,
    };
  }

  const executions =
    normalized.eventType === "workitem.commented"
      ? []
      : executeGuardedWorkflow(db, projectId, normalized, route);
  const proposedActions = createWebhookProposals(db, projectId, normalized, route, executions);
  const autoExecuted = executions.filter((execution) => execution.status === "executed").length;
  const actionsCreated = proposedActions.length;
  const decision = resolveWebhookDecision(autoExecuted, actionsCreated);
  updateWebhookEventResult(db, inserted.event.id, {
    actionsCreated,
    autoExecuted,
    decision,
    reason: route.reason,
    status: "processed",
  });

  if (autoExecuted > 0) {
    createAuditEvent(db, {
      action: "workflow.auto_executed",
      actorRole: "Webhook",
      details: { eventId: normalized.eventId, executions },
      projectId,
      targetId: inserted.event.id,
      targetType: "webhook_event",
    });
  }
  if (actionsCreated > 0) {
    createAuditEvent(db, {
      action: "workflow.proposal_created",
      actorRole: "Webhook",
      details: {
        actionIds: proposedActions.map((action) => action.id),
        eventId: normalized.eventId,
        reason: route.reason,
      },
      projectId,
      targetId: inserted.event.id,
      targetType: "webhook_event",
    });
  }

  return {
    body: {
      accepted: true,
      actionsCreated,
      autoExecuted,
      decision,
      eventId: normalized.eventId,
    },
    statusCode: 202,
  };
}

export function handleAdoWebhookIntake(db: WorkbenchDb, payload: unknown): AdoWebhookHandlerResult {
  const normalized = normalizeAdoWebhookPayload(payload);
  if (isProjectWebhookEvent(normalized)) {
    return handleAdoProjectWebhook(db, normalized);
  }

  const project = findProjectByAdoMetadata(db, {
    adoProjectId: normalized.project.id,
    adoProjectName: normalized.project.name,
    adoProjectRestUrl: normalized.project.url,
  });
  if (!project) {
    throw new HttpError(404, "Workbench project was not found for the ADO webhook event.");
  }
  return handleAdoWebhook(db, String(project.id), payload);
}

function handleAdoProjectWebhook(
  db: WorkbenchDb,
  event: NormalizedAdoProjectWebhookEvent,
): AdoWebhookHandlerResult {
  const duplicate = getWebhookEventByDedupeKey(db, event.dedupeKey);
  if (duplicate) {
    return {
      body: {
        accepted: true,
        duplicate: true,
        eventId: duplicate.eventId,
        projectId: duplicate.projectId,
      },
      statusCode: 200,
    };
  }

  const intake: ProjectIntakeEvent = {
    adoOrgUrl: event.adoOrgUrl,
    adoProjectId: event.project.id,
    adoProjectName: event.project.name,
    adoProjectRestUrl: event.project.restUrl,
    adoProjectWebUrl: event.project.webUrl,
    createdAt: new Date().toISOString(),
    createdBy: event.triggeredBy,
    eventId: event.eventId,
  };
  const result = createOrUpdateProjectFromAdoIntake(db, intake);
  const projectId = String(result.project.id);
  const inserted = insertWebhookEvent(db, {
    dedupeKey: event.dedupeKey,
    eventId: event.eventId,
    eventType: event.eventType,
    normalized: event as unknown as Record<string, unknown>,
    payload: event as unknown as Record<string, unknown>,
    projectId,
    source: "ado",
    workItemId: undefined,
  });
  updateWebhookEventResult(db, inserted.event.id, {
    actionsCreated: 0,
    autoExecuted: 1,
    decision: "auto_executed",
    reason: result.created ? "ADO project intake created a shell workbench project." : "ADO project intake updated an existing workbench project.",
    status: "processed",
  });
  createAuditEvent(db, {
    action: "project.intake.webhook_processed",
    actorRole: "Webhook",
    details: { eventId: event.eventId, eventType: event.eventType, projectCreated: result.created },
    projectId,
    targetId: inserted.event.id,
    targetType: "webhook_event",
  });

  return {
    body: {
      accepted: true,
      autoExecuted: 1,
      decision: "auto_executed",
      eventId: event.eventId,
      projectId,
    },
    statusCode: 202,
  };
}

function executeGuardedWorkflow(
  db: WorkbenchDb,
  projectId: string,
  event: NormalizedAdoWebhookEvent,
  route: RouteDecision,
): WorkflowExecution[] {
  const executions: WorkflowExecution[] = [];
  if (event.workItemId) {
    upsertAdoRemoteRefs(db, projectId, buildRemoteRefPatch(event, route.matchedRemoteRef));
    executions.push({
      action: "ado_remote_ref.upserted",
      details: { state: event.state, workItemId: event.workItemId },
      status: "executed",
      targetId: event.workItemId,
      targetType: "ado_work_item",
    });
  }

  const qaStatus = inferQaRunStatus(event);
  const testCaseId = qaStatus ? findExplicitTestCaseId(db, projectId, event, route.matchedRemoteRef) : undefined;
  if (qaStatus && testCaseId) {
    const run = createQaTestRun(db, {
      actualResult: buildQaRunActualResult(event, qaStatus),
      environment: inferQaEnvironment(event),
      projectId,
      status: qaStatus,
      testCaseId,
    });
    executions.push({
      action: "qa_test_run.recorded",
      details: { status: qaStatus, workItemId: event.workItemId },
      status: "executed",
      targetId: run.id,
      targetType: "test_run",
    });
  } else if (qaStatus) {
    executions.push({
      action: "qa_test_run.record_skipped",
      details: { reason: "No explicit local QA test case mapping was found.", status: qaStatus },
      status: "skipped",
    });
  }

  return executions;
}

function createWebhookProposals(
  db: WorkbenchDb,
  projectId: string,
  event: NormalizedAdoWebhookEvent,
  route: RouteDecision,
  executions: WorkflowExecution[],
): ProposedAction[] {
  const targets = resolveProposalTargets(db, projectId, event, route);
  if (event.eventType === "workitem.commented") {
    return targets.map((target) => {
      const session = createChatSession(db, {
        documentId: target.documentId,
        projectId,
        sectionId: target.sectionId,
        stageKey: target.stageKey,
        title: `ADO comment triage ${event.workItemId ?? event.eventId}`,
      });
      return insertProposedAction(db, {
        payload: {
          comment: event.commentText ?? summarizeSourceText(event.detailedMessageText ?? event.messageText),
          commentInteraction: {
            status: "waiting_for_human",
          },
          documentId: target.documentId,
          previewMode: "append",
          sectionId: target.sectionId,
          targetDocumentId: target.documentId,
          targetSectionId: target.sectionId,
          webhookSource: buildWebhookSourceMetadata(event, route.reason, executions),
        },
        projectId,
        rationale: `ADO comment matched ${target.label.toLowerCase()}: ${route.reason}. Triage before the agent drafts governed content.`,
        sessionId: String(session.id),
        title: `Triage ADO ${event.workItemType ?? "work item"} ${event.workItemId ?? ""} comment`.trim(),
        type: "triage_webhook_comment",
      });
    });
  }
  return targets.map((target) => {
    const session = createChatSession(db, {
      documentId: target.documentId,
      projectId,
      sectionId: target.sectionId,
      stageKey: target.stageKey,
      title: `ADO webhook ${event.workItemId ?? event.eventId}`,
    });
    const paragraph = buildProposalParagraph(event, target.label, route.reason, executions);
    return insertProposedAction(db, {
      payload: {
        documentDraft: [paragraph],
        documentId: target.documentId,
        paragraph,
        previewMode: "append",
        sectionId: target.sectionId,
        status: "AI-generated",
        webhookSource: buildWebhookSourceMetadata(event, route.reason, executions),
      },
      projectId,
      rationale: `Created from ADO ${event.eventType}: ${route.reason}. Review before applying.`,
      sessionId: String(session.id),
      title: `Review ADO ${event.workItemType ?? "work item"} ${event.workItemId ?? ""}`.trim(),
      type: "append_section_paragraph",
    });
  });
}

function resolveProposalTargets(
  db: WorkbenchDb,
  projectId: string,
  event: NormalizedAdoWebhookEvent,
  route: RouteDecision,
) {
  const targets: Array<{ documentId: string; label: string; sectionId: string; stageKey: StageKey }> = [];
  if (route.architecture || /ready for architecture|architecture review/.test(event.searchText)) {
    const sectionId = selectArchitectureSection(event);
    const target = resolveDocumentSection(db, projectId, "hla-pack", sectionId);
    if (target) {
      targets.push({ ...target, label: "Architecture governance", stageKey: "hla" });
    }
  }
  if (route.qa || /ready for qa|qa failed|qa passed/.test(event.searchText)) {
    const sectionId = selectQaSection(event);
    const target = resolveDocumentSection(db, projectId, "qa-assurance", sectionId);
    if (target) {
      targets.push({ ...target, label: "QA governance", stageKey: "quality" });
    }
  }

  if (!targets.length && route.workflow) {
    const target = resolveDocumentSection(db, projectId, "hla-pack", "context");
    if (target) {
      targets.push({ ...target, label: "Workflow governance", stageKey: "hla" });
    }
  }

  const seen = new Set<string>();
  return targets.filter((target) => {
    const key = `${target.documentId}:${target.sectionId}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function resolveDocumentSection(
  db: WorkbenchDb,
  projectId: string,
  documentId: string,
  sectionId: string,
): { documentId: string; sectionId: string } | undefined {
  const document = listDocuments(db, projectId).find((item) => logicalArtifactId(item.id) === documentId);
  const section = document?.sections.find((item) => logicalArtifactId(item.id) === sectionId || item.id === sectionId);
  if (!document || !section) {
    return undefined;
  }
  return { documentId: document.id, sectionId: section.id };
}

function selectArchitectureSection(event: NormalizedAdoWebhookEvent) {
  if (/\badr\b|decision/.test(event.searchText)) {
    return "adrs";
  }
  if (/risk|dependency|dependencies|assumption|issue|raid/.test(event.searchText)) {
    return "raids";
  }
  if (/target state|target architecture/.test(event.searchText)) {
    return "target";
  }
  if (/transition state|transition architecture/.test(event.searchText)) {
    return "transition";
  }
  if (/as-is|current state|baseline/.test(event.searchText)) {
    return "asis";
  }
  if (/scope/.test(event.searchText)) {
    return "architecture-scope";
  }
  return "context";
}

function selectQaSection(event: NormalizedAdoWebhookEvent) {
  if (/defect|bug|failed|qa failed/.test(event.searchText)) {
    return "defects-closure";
  }
  if (/uat|sign-off|signoff/.test(event.searchText)) {
    return "uat-evidence";
  }
  if (/api|evidence/.test(event.searchText)) {
    return "api-evidence";
  }
  if (/bdd|test case/.test(event.searchText)) {
    return "test-cases";
  }
  if (/coverage/.test(event.searchText)) {
    return "coverage-matrix";
  }
  return "test-cases";
}

function buildRemoteRefPatch(event: NormalizedAdoWebhookEvent, matchedRemoteRef?: AdoRemoteRef) {
  const ref: AdoRemoteRef = {
    adoId: event.workItemId,
    kind: inferRemoteRefKind(event),
    localId: matchedRemoteRef?.localId,
    localType: matchedRemoteRef?.localType,
    name: event.workItemTitle,
    restUrl: event.project.url,
    status: event.state,
    webUrl: event.workItemUrl,
  };
  if (ref.kind === "bug") {
    return { bugs: [ref] };
  }
  if (ref.kind === "test_case") {
    return { testCases: [ref] };
  }
  return { workItems: [ref] };
}

function inferRemoteRefKind(event: NormalizedAdoWebhookEvent): AdoRemoteRef["kind"] {
  const type = event.workItemType?.toLowerCase() ?? "";
  if (type.includes("bug")) {
    return "bug";
  }
  if (type.includes("test case")) {
    return "test_case";
  }
  return "work_item";
}

function findMatchedRemoteRef(refs: AdoRemoteRef[], event: NormalizedAdoWebhookEvent) {
  return refs.find((ref) => {
    if (event.workItemId && ref.adoId === event.workItemId) {
      return true;
    }
    if (event.workItemUrl && ref.webUrl === event.workItemUrl) {
      return true;
    }
    return false;
  });
}

function findExplicitTestCaseId(
  db: WorkbenchDb,
  projectId: string,
  event: NormalizedAdoWebhookEvent,
  matchedRemoteRef?: AdoRemoteRef,
) {
  const qa = getQaWorkbench(db, projectId);
  if (matchedRemoteRef?.kind === "test_case" && matchedRemoteRef.localId) {
    return qa.testCases.some((testCase) => testCase.id === matchedRemoteRef.localId)
      ? matchedRemoteRef.localId
      : undefined;
  }

  const match = qa.testCases.find((testCase) => testCaseMatchesEvent(testCase, event));
  return match?.id;
}

function testCaseMatchesEvent(testCase: QaTestCase, event: NormalizedAdoWebhookEvent) {
  if (event.workItemId && testCase.adoTestCaseId === event.workItemId) {
    return true;
  }
  const logicalId = logicalArtifactId(testCase.id).toLowerCase();
  return event.searchText.includes(testCase.id.toLowerCase()) || event.searchText.includes(logicalId);
}

function inferQaRunStatus(event: NormalizedAdoWebhookEvent): "passed" | "failed" | "blocked" | undefined {
  const hasPassed = /\b(pass|passed|qa passed)\b/.test(event.searchText);
  const hasFailed = /\b(fail|failed|qa failed)\b/.test(event.searchText);
  const hasBlocked = /\b(blocked)\b/.test(event.searchText);
  const matches = [hasPassed, hasFailed, hasBlocked].filter(Boolean).length;
  if (matches !== 1) {
    return undefined;
  }
  if (hasPassed) {
    return "passed";
  }
  if (hasFailed) {
    return "failed";
  }
  return "blocked";
}

function inferQaEnvironment(event: NormalizedAdoWebhookEvent) {
  if (/\bprod(?:uction)?\b/.test(event.searchText)) {
    return "prod";
  }
  if (/\buat\b/.test(event.searchText)) {
    return "uat";
  }
  return "preprod";
}

function buildQaRunActualResult(event: NormalizedAdoWebhookEvent, status: "passed" | "failed" | "blocked") {
  const comment = summarizeSourceText(event.commentText);
  const title = event.workItemTitle ? ` for ${event.workItemTitle}` : "";
  return `ADO webhook recorded ${status} QA status${title}.${comment ? ` Source note: ${comment}.` : ""}`;
}

function buildProposalParagraph(
  event: NormalizedAdoWebhookEvent,
  label: string,
  reason: string,
  executions: WorkflowExecution[],
) {
  const title = event.workItemTitle ? ` titled ${quote(event.workItemTitle)}` : "";
  const state = event.state ? ` in ${event.state} state` : "";
  const type = event.workItemType ?? "work item";
  const id = event.workItemId ? ` ${event.workItemId}` : "";
  const comment = summarizeSourceText(event.commentText);
  const autoActions = executions
    .filter((execution) => execution.status === "executed")
    .map((execution) => execution.action.replace(/[_.]/g, " "))
    .join(", ");
  return [
    `ADO ${type}${id}${title}${state} triggered ${label.toLowerCase()} review because ${reason}.`,
    comment ? `The source comment records ${comment}.` : undefined,
    autoActions ? `Safe metadata actions were recorded automatically: ${autoActions}.` : undefined,
    "Governed content, architecture decisions, QA updates, and approvals remain pending until reviewed and applied by an authorized workbench user.",
  ]
    .filter(Boolean)
    .join(" ");
}

function buildWebhookSourceMetadata(
  event: NormalizedAdoWebhookEvent,
  reason: string,
  executions: WorkflowExecution[],
): WebhookSourceMetadata {
  return {
    autoExecuted: executions
      .filter((execution) => execution.status === "executed")
      .map((execution) => execution.action),
    comment: summarizeSourceText(event.commentText),
    eventId: event.eventId,
    eventType: event.eventType,
    reason,
    source: "ado",
    workItemId: event.workItemId,
    workItemState: event.state,
    workItemTitle: event.workItemTitle,
    workItemType: event.workItemType,
    workItemUrl: event.workItemUrl,
  };
}

function resolveWebhookDecision(autoExecuted: number, actionsCreated: number): WebhookDecision {
  if (autoExecuted > 0 && actionsCreated > 0) {
    return "auto_executed_and_proposal_created";
  }
  if (autoExecuted > 0) {
    return "auto_executed";
  }
  return "proposal_created";
}

function hasWorkflowStateChange(event: NormalizedAdoWebhookEvent) {
  const stateChange = event.changedFields["System.State"];
  const stateText = `${stateChange?.oldValue ?? ""} ${stateChange?.newValue ?? ""} ${event.state ?? ""}`.toLowerCase();
  return includesAny(stateText, WORKFLOW_TERMS);
}

function includesAny(text: string, terms: string[]) {
  return terms.some((term) => text.includes(term));
}

function normalizeFields(fields: Record<string, unknown>) {
  const normalized: Record<string, { newValue?: string; oldValue?: string }> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (isRecord(value)) {
      normalized[name] = {
        newValue: stringValue(value.newValue) ?? stringValue(value.value),
        oldValue: stringValue(value.oldValue),
      };
    } else {
      normalized[name] = { newValue: stringValue(value) };
    }
  }
  return normalized;
}

function fieldValue(fields: Record<string, { newValue?: string; oldValue?: string }>, name: string) {
  return cleanText(fields[name]?.newValue ?? fields[name]?.oldValue);
}

function splitTags(value?: string) {
  return (value ?? "")
    .split(/[;,]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function getMessageText(value: unknown) {
  if (typeof value === "string") {
    return cleanText(value);
  }
  if (!isRecord(value)) {
    return undefined;
  }
  return cleanText(stringValue(value.text) ?? stringValue(value.markdown) ?? stringValue(value.html));
}

function extractCommentText(resource: Record<string, unknown>) {
  const comment = resource.comment;
  if (typeof comment === "string") {
    return cleanText(comment);
  }
  if (isRecord(comment)) {
    return cleanText(stringValue(comment.text) ?? stringValue(comment.markdown) ?? stringValue(comment.html));
  }
  return cleanText(stringValue(resource.commentText));
}

function extractCommentId(resource: Record<string, unknown>) {
  const comment = resource.comment;
  if (isRecord(comment)) {
    return stringValue(comment.id);
  }
  return stringValue(resource.commentId);
}

function extractWorkItemUrl(resource: Record<string, unknown>, ...messages: Array<string | undefined>) {
  const links = isRecord(resource._links) ? resource._links : {};
  const webLink = isRecord(links.html) ? links.html : isRecord(links.web) ? links.web : {};
  const direct =
    stringValue(resource.htmlUrl) ??
    stringValue(resource.webUrl) ??
    stringValue(webLink.href) ??
    stringValue(resource.url);
  if (direct?.startsWith("http")) {
    return direct;
  }
  const messageUrl = messages
    .filter(Boolean)
    .join(" ")
    .match(/https?:\/\/[^\s)"]+/i)?.[0];
  return messageUrl?.replace(/&amp;/g, "&");
}

function summarizeSourceText(value?: string) {
  const cleaned = cleanText(value)
    ?.replace(/\bi\s+(?:can|would|will|have|reviewed|prepared|recommend)\b/gi, "the reviewer noted")
    .replace(/\bif\s+you\s+want\b/gi, "where needed")
    .replace(/\?/g, ".")
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 240 ? `${cleaned.slice(0, 237).trim()}...` : cleaned;
}

function cleanText(value?: string) {
  const cleaned = value
    ?.replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

function quote(value: string) {
  return `"${value.replace(/"/g, "'")}"`;
}

function stringValue(value: unknown) {
  if (value === undefined || value === null) {
    return undefined;
  }
  return String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hashStable(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16);
}

function isProjectWebhookEvent(value: NormalizedAdoWebhookEvent | NormalizedAdoProjectWebhookEvent): value is NormalizedAdoProjectWebhookEvent {
  return SUPPORTED_ADO_PROJECT_EVENTS.has(value.eventType);
}

function getIdentityName(value: unknown) {
  if (typeof value === "string") {
    return cleanText(value);
  }
  if (!isRecord(value)) {
    return undefined;
  }
  return cleanText(stringValue(value.displayName) ?? stringValue(value.uniqueName) ?? stringValue(value.name));
}

function extractOrganizationUrl(value?: string) {
  if (!value) {
    return undefined;
  }
  const match = value.match(/^(https:\/\/dev\.azure\.com\/[^/]+)/i);
  return match?.[1];
}
