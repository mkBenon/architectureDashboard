import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  applyProposedAction,
  buildChatContext,
  attachSectionReference,
  cleanScenarioTitle,
  clearSeedQaArtifacts,
  closeDatabase,
  completeAgentRun,
  countUsers,
  createAgentRun,
  createAuditEvent,
  createAuthSession,
  createDatabase,
  createChatSession,
  createProject,
  createUser,
  deleteAuthSession,
  getSessionUser,
  listAuditEvents,
  verifyUserCredentials,
  createQaTestEvidence,
  createQaTestRun,
  createReferenceMaterial,
  createSectionVisual,
  createStandardsDocument,
  createQaTestCase,
  createUploadRecord,
  deleteProject,
  deleteStandardsDocument,
  dismissMonitorFinding,
  generateBddFromRequirements,
  insertMonitorFinding,
  listMonitorFindings,
  listProjectFindingRows,
  getStandardsDocument,
  GLOBAL_STANDARDS_SCOPE_ID,
  getQaWorkbench,
  getDefaultProjectId,
  getProject,
  getQaEvidence,
  getSection,
  getSectionSyncMetadata,
  getTraceabilityMap,
  getWorkbench,
  insertProposedAction,
  listAdoRemoteRefs,
  listAgentRuns,
  listInboxActions,
  listProjects,
  listReferenceMaterials,
  listWebhookEvents,
  listSectionVersions,
  listStandardsDocuments,
  logicalArtifactId,
  patchSection,
  reconcileSeedDocuments,
  reconcileSeedQaArtifacts,
  recordAgentStep,
  rejectProposedAction,
  revertAppliedAction,
  renderSectionVisual,
  setProjectAdoMetadata,
  setSectionStatus,
  setSectionSyncMetadata,
  updateProject,
  updateStandardsDocument,
  upsertAdoRemoteRefs,
  upsertApiContractState,
} from "../server/db.js";
import {
  assertAdoWebhookSecret,
  handleAdoWebhook,
  handleAdoWebhookIntake,
  normalizeAdoWebhookPayload,
  routeAdoWebhookEvent,
} from "../server/ado-webhook.js";
import {
  classifyDocumentIntakeSource,
  createDerivedWorkItemPlanProposal,
  createDocumentIntakeProposals,
} from "../server/workflow-context.js";
import {
  pullAdoProjectIntoWorkbench,
  searchAdoProjectsForWorkbench,
} from "../server/ado-projects.js";
import { triageWebhookCommentAction } from "../server/comment-triage.js";
import { attemptSectionApproval, validateDocumentGate } from "../server/governance.js";
import { validateDocumentReadyText } from "../server/document-readiness.js";
import {
  buildSystemPrompt,
  buildDeterministicAssistantResult,
  generateAssistantText,
  normalizeProposedSectionText,
  retargetChatContextForPrompt,
} from "../server/openai-service.js";
import { subscribeWorkbenchEvents, type WorkbenchEvent } from "../server/events.js";
import { AGENT_TOOL_DEFINITIONS, executeAgentTool, isAgentToolName } from "../server/agent/tools.js";
import { assistantAnswerResponseFormat, isAdviceOnlyAnswer, parseAssistantAnswer } from "../server/agent/schema.js";
import { evaluateAgentActionPolicy } from "../server/agent/policy.js";
import { maybeAutoApplyAgentAction } from "../server/agent/autoapply.js";
import { isAuthRequired, isPublicRoute } from "../server/auth.js";
import { runWithRequestActor } from "../server/request-context.js";
import { checkBrsCompleteness, checkBrsFrsCoverage } from "../server/business-alignment.js";
import { computeProjectFindings, runProjectMonitorScan } from "../server/monitor.js";
import type { ChatContext } from "../server/types.js";
import {
  BMAD_CONTRIBUTIONS,
  buildBmadPrompt,
  extractBmadSourceFromPrompt,
  listBmadContributions,
} from "../src/bmadCatalog.js";

function tempDb() {
  return createDatabase(`file:${path.join(os.tmpdir(), `workbench-${crypto.randomUUID()}.sqlite`)}`);
}

function createAdoProjectPullFetch() {
  const organizationUrl = "https://dev.azure.com/mtn-demo";
  const project = {
    description: "Governed order orchestration project.",
    id: "ado-project-1",
    name: "Customer Order API Enablement",
    state: "wellFormed",
    url: `${organizationUrl}/_apis/projects/ado-project-1`,
    visibility: "private",
    webUrl: `${organizationUrl}/Customer%20Order%20API%20Enablement`,
  };
  const wiki = {
    id: "wiki-1",
    name: "Customer Order API Enablement.wiki",
    type: "projectWiki",
    url: `${organizationUrl}/Customer%20Order%20API%20Enablement/_apis/wiki/wikis/wiki-1`,
  };

  return async (url: string | URL, options: { method?: string } = {}) => {
    const requestUrl = new URL(String(url));
    const method = String(options.method ?? "GET").toUpperCase();
    const pagePath = requestUrl.searchParams.get("path") ?? "";

    if (requestUrl.pathname.endsWith("/_apis/projects") && method === "GET") {
      return adoJsonResponse(200, {
        count: 2,
        value: [
          project,
          {
            description: "Mobile channel project.",
            id: "ado-project-2",
            name: "Mobile Self Service",
            state: "wellFormed",
            url: `${organizationUrl}/_apis/projects/ado-project-2`,
            visibility: "private",
          },
        ],
      });
    }

    if (requestUrl.pathname.includes("/_apis/projects/") && method === "GET") {
      return adoJsonResponse(200, project);
    }

    if (
      requestUrl.pathname.includes("/_apis/wiki/wikis") &&
      !requestUrl.pathname.includes("/pages") &&
      method === "GET"
    ) {
      return adoJsonResponse(200, { count: 1, value: [wiki] });
    }

    if (requestUrl.pathname.includes("/pages") && method === "GET") {
      if (pagePath === "/Business/BRS") {
        return adoJsonResponse(
          200,
          {
            content: "# Business Requirements Specification\n\n## Business Requirements\n\nImported BRS requirement from ADO wiki.",
            id: "page-brs",
            path: pagePath,
            remoteUrl: `${organizationUrl}/Customer%20Order%20API%20Enablement/_wiki/wikis/wiki-1?pagePath=${encodeURIComponent(pagePath)}`,
            url: `${wiki.url}/pages/page-brs`,
          },
          { etag: "etag-brs" },
        );
      }
      if (pagePath === "/Architecture/HLA") {
        return adoJsonResponse(
          200,
          {
            content: "# High-Level Architecture Pack\n\n## Architecture Context\n\nImported HLA context from ADO wiki.",
            id: "page-hla",
            path: pagePath,
            remoteUrl: `${organizationUrl}/Customer%20Order%20API%20Enablement/_wiki/wikis/wiki-1?pagePath=${encodeURIComponent(pagePath)}`,
            url: `${wiki.url}/pages/page-hla`,
          },
          { etag: "etag-hla" },
        );
      }
      return adoJsonResponse(404, { message: `${pagePath} not found.` });
    }

    return adoJsonResponse(500, { message: `Unexpected ADO mock request: ${method} ${requestUrl.toString()}` });
  };
}

function adoJsonResponse(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    status,
  });
}

function adoWorkItemPayload(
  eventType: "workitem.created" | "workitem.updated" | "workitem.commented",
  input: {
    comment?: string;
    eventId?: string;
    fields?: Record<string, unknown>;
    message?: string;
    projectId?: string;
    state?: string;
    title?: string;
    type?: string;
    workItemId?: string | number;
  } = {},
) {
  const workItemId = input.workItemId ?? 101;
  const fields = {
    "System.Rev": { newValue: 1, oldValue: 0 },
    "System.State": { newValue: input.state ?? "New", oldValue: "New" },
    "System.Tags": { newValue: "" },
    "System.Title": { newValue: input.title ?? "Workbench task" },
    "System.WorkItemType": { newValue: input.type ?? "Task" },
    ...input.fields,
  };
  return {
    id: input.eventId ?? `${eventType}-${workItemId}`,
    eventType,
    message: {
      text:
        input.message ??
        `${input.type ?? "Task"} #${workItemId} ${eventType.replace("workitem.", "")}: ${
          input.title ?? "Workbench task"
        }`,
    },
    resource: {
      _links: {
        html: {
          href: `https://dev.azure.com/example/Project/_workitems/edit/${workItemId}`,
        },
      },
      comment: input.comment ? { id: `${workItemId}-comment`, text: input.comment } : undefined,
      fields,
      id: workItemId,
      url: `https://dev.azure.com/example/_apis/wit/workItems/${workItemId}`,
    },
    resourceContainers: {
      project: {
        id: input.projectId ?? "ado-project",
        name: "ADO Project",
      },
    },
  };
}

function adoProjectPayload(input: {
  eventId?: string;
  name?: string;
  projectId?: string;
  url?: string;
} = {}) {
  const name = input.name ?? "Network Intake";
  const projectId = input.projectId ?? "ado-project-intake";
  return {
    id: input.eventId ?? `project.created-${projectId}`,
    eventType: "project.created",
    message: {
      text: `Project ${name} creation completed.`,
    },
    resource: {
      id: projectId,
      name,
      url: input.url ?? `https://dev.azure.com/example/_apis/projects/${projectId}`,
      webUrl: `https://dev.azure.com/example/${encodeURIComponent(name)}`,
    },
  };
}

test("SQLite workbench seeds and reloads project documents", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);
  const workbench = getWorkbench(db, projectId);

  assert.equal(projectId, "default-project");
  assert.ok(workbench.documents.some((document) => document.id === "brs"));
  assert.ok(workbench.documents.some((document) => document.id === "api-contracts"));
  assert.equal(workbench.documents.find((document) => document.id === "standards-os")?.stageKey, "standards");
  assert.equal(workbench.documents.find((document) => document.id === "qa-assurance")?.stageKey, "quality");
  assert.equal(
    (db.prepare("select project_id from documents where id = ?").get("standards-os") as { project_id: string })
      .project_id,
    GLOBAL_STANDARDS_SCOPE_ID,
  );
  assert.equal(listProjects(db).some((project) => project.id === GLOBAL_STANDARDS_SCOPE_ID), false);

  closeDatabase(db);
});

test("ADO project search returns normalized projects from the configured organization", async () => {
  const result = await searchAdoProjectsForWorkbench(
    {
      organizationUrl: "https://dev.azure.com/mtn-demo",
      query: "order",
    },
    {
      fetchImpl: createAdoProjectPullFetch(),
      token: "server-token",
    },
  );
  const projects = result.projects as Array<Record<string, unknown>>;

  assert.equal(projects.length, 1);
  assert.equal(projects[0].id, "ado-project-1");
  assert.equal(projects[0].name, "Customer Order API Enablement");
  assert.equal(projects[0].webUrl, "https://dev.azure.com/mtn-demo/Customer%20Order%20API%20Enablement");
});

test("pulling an ADO project creates a shell workbench project with imported wiki drafts", async () => {
  const db = tempDb();
  const result = await pullAdoProjectIntoWorkbench(
    db,
    {
      organizationUrl: "https://dev.azure.com/mtn-demo",
      projectReference: "Customer Order API Enablement",
    },
    {
      fetchImpl: createAdoProjectPullFetch(),
      token: "server-token",
    },
  );
  const importedDrafts = result.importedDrafts as Array<Record<string, unknown>>;
  const workbench = getWorkbench(db, result.projectId);
  const brs = workbench.documents.find((document) => logicalArtifactId(document.id) === "brs");
  const brsBody = brs?.sections.flatMap((section) => section.body).join(" ") ?? "";
  const brsDraft = importedDrafts.find((draft) => draft.documentId === "brs") as
    | { sections?: Array<{ body?: string[]; title?: string }> }
    | undefined;

  assert.equal(result.created, true);
  assert.equal(workbench.project.ado_project_id, "ado-project-1");
  assert.equal(workbench.project.ado_project_name, "Customer Order API Enablement");
  assert.equal(workbench.project.sync_status, "synced");
  assert.ok(importedDrafts.some((draft) => draft.documentId === "brs"));
  assert.match(brsDraft?.sections?.[0]?.body?.join(" ") ?? "", /Imported BRS requirement/);
  assert.doesNotMatch(brsBody, /Imported BRS requirement/);
  assert.match(brsBody, /waiting for source-document intake/i);

  closeDatabase(db);
});

test("re-pulling the same ADO project is idempotent and opens the existing local project", async () => {
  const db = tempDb();
  const first = await pullAdoProjectIntoWorkbench(
    db,
    {
      organizationUrl: "https://dev.azure.com/mtn-demo",
      projectReference: "Customer Order API Enablement",
    },
    {
      fetchImpl: createAdoProjectPullFetch(),
      token: "server-token",
    },
  );
  const second = await pullAdoProjectIntoWorkbench(
    db,
    {
      organizationUrl: "https://dev.azure.com/mtn-demo",
      projectId: "ado-project-1",
      projectReference: "Customer Order API Enablement",
    },
    {
      fetchImpl: createAdoProjectPullFetch(),
      token: "server-token",
    },
  );

  assert.equal(second.created, false);
  assert.equal(second.projectId, first.projectId);
  assert.equal(listProjects(db).filter((project) => project.ado_project_id === "ado-project-1").length, 1);

  closeDatabase(db);
});

test("chat context pins the workbench to MTN Zambia as the only OpCo", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "business",
    projectId: "default-project",
  });
  const systemPrompt = buildSystemPrompt(context);

  assert.equal(context.opco, "Zambia");
  assert.equal(context.summary?.opco, "Zambia");
  assert.match(systemPrompt, /The only supported OpCo in this workbench is MTN Zambia\./);
  assert.match(systemPrompt, /Current OpCo: MTN Zambia\./);

  closeDatabase(db);
});

test("ADO webhook normalization supports created, updated, and commented work item events", () => {
  const created = normalizeAdoWebhookPayload(
    adoWorkItemPayload("workitem.created", {
      fields: {
        "System.Tags": "Architecture; HLA",
        "System.Title": "Architecture governance task",
      },
      workItemId: 201,
    }),
  );
  const updated = normalizeAdoWebhookPayload(
    adoWorkItemPayload("workitem.updated", {
      fields: {
        "System.State": { newValue: "Ready for QA", oldValue: "Architecture Review" },
      },
      workItemId: 202,
    }),
  );
  const commented = normalizeAdoWebhookPayload(
    adoWorkItemPayload("workitem.commented", {
      comment: "QA failed in preprod and requires defect triage.",
      type: "Test Case",
      workItemId: 203,
    }),
  );

  assert.equal(created.workItemId, "201");
  assert.equal(created.workItemTitle, "Architecture governance task");
  assert.ok(created.tags.includes("Architecture"));
  assert.equal(updated.changedFields["System.State"].newValue, "Ready for QA");
  assert.equal(commented.commentText, "QA failed in preprod and requires defect triage.");
  assert.match(commented.dedupeKey, /ado:workitem.commented-203:workitem.commented:203/);
});

test("ADO webhook routing detects architecture, QA, workflow, and irrelevant events", () => {
  const db = tempDb();
  const architecture = routeAdoWebhookEvent(
    db,
    "default-project",
    normalizeAdoWebhookPayload(
      adoWorkItemPayload("workitem.commented", {
        comment: "Architecture governance needs an ADR for the target state.",
      }),
    ),
  );
  const qa = routeAdoWebhookEvent(
    db,
    "default-project",
    normalizeAdoWebhookPayload(
      adoWorkItemPayload("workitem.commented", {
        comment: "BDD test case failed during UAT.",
      }),
    ),
  );
  const workflow = routeAdoWebhookEvent(
    db,
    "default-project",
    normalizeAdoWebhookPayload(
      adoWorkItemPayload("workitem.updated", {
        fields: {
          "System.State": { newValue: "Ready for Architecture", oldValue: "Active" },
        },
      }),
    ),
  );
  const ignored = routeAdoWebhookEvent(
    db,
    "default-project",
    normalizeAdoWebhookPayload(
      adoWorkItemPayload("workitem.updated", {
        title: "Update button label",
      }),
    ),
  );

  assert.equal(architecture.architecture, true);
  assert.equal(qa.qa, true);
  assert.equal(workflow.workflow, true);
  assert.equal(ignored.relevant, false);

  closeDatabase(db);
});

test("ADO webhook secret validation is optional unless configured", () => {
  assert.doesNotThrow(() => assertAdoWebhookSecret({}, ""));
  assert.doesNotThrow(() => assertAdoWebhookSecret({ "x-workbench-webhook-secret": "shared" }, "shared"));
  assert.throws(() => assertAdoWebhookSecret({ "x-workbench-webhook-secret": "wrong" }, "shared"), {
    statusCode: 401,
  });
});

test("ADO webhook rejects unknown local projects before storing events", () => {
  const db = tempDb();

  assert.throws(
    () =>
      handleAdoWebhook(
        db,
        "missing-project",
        adoWorkItemPayload("workitem.commented", {
          comment: "Architecture governance needs review.",
        }),
      ),
    { statusCode: 404 },
  );
  assert.equal((db.prepare("select count(*) as count from webhook_events").get() as { count: number }).count, 0);

  closeDatabase(db);
});

test("relevant ADO architecture comments create human-triggered triage actions and dedupe repeated deliveries", async () => {
  const db = tempDb();
  const payload = adoWorkItemPayload("workitem.commented", {
    comment: "Architecture governance needs an ADR for the target state.",
    eventId: "ado-architecture-comment",
    title: "Target-state architecture decision",
    workItemId: 301,
  });

  const first = handleAdoWebhook(db, "default-project", payload);
  const second = handleAdoWebhook(db, "default-project", payload);
  const workbench = getWorkbench(db, "default-project");
  const hla = workbench.documents.find((document) => document.id === "hla-pack");

  assert.equal(first.statusCode, 202);
  assert.equal(first.body.decision, "proposal_created");
  assert.equal(first.body.actionsCreated, 1);
  assert.equal(first.body.autoExecuted, 0);
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(listWebhookEvents(db, "default-project").length, 1);
  assert.equal(workbench.pendingActions.length, 1);
  assert.equal(workbench.pendingActions[0].type, "triage_webhook_comment");
  assert.equal(workbench.pendingActions[0].payload.commentInteraction?.status, "waiting_for_human");
  assert.equal(workbench.pendingActions[0].payload.webhookSource?.eventType, "workitem.commented");
  assert.deepEqual(hla?.sections.find((section) => section.id === "adrs")?.body, [
    "ADRs capture significant choices such as canonical data strategy, gateway usage, eventing boundaries, and migration sequencing.",
  ]);

  const previousOpenAiKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const triaged = await triageWebhookCommentAction(db, workbench.pendingActions[0].id, "Architect");
    const afterTriage = getWorkbench(db, "default-project");
    const generated = afterTriage.pendingActions.find((action) => action.id === triaged.generatedAction.id);
    const hlaAfterTriage = afterTriage.documents.find((document) => document.id === "hla-pack");

    assert.equal(triaged.action.status, "applied");
    assert.equal(triaged.action.payload.commentInteraction?.status, "triaged");
    assert.equal(triaged.action.payload.commentInteraction?.generatedActionId, triaged.generatedAction.id);
    assert.equal(generated?.type, "append_section_paragraph");
    assert.equal(generated?.payload.webhookSource?.comment, "Architecture governance needs an ADR for the target state.");
    assert.ok(afterTriage.auditEvents.some((event) => event.action === "webhook.comment.triaged"));
    assert.ok(afterTriage.governedActions.some((item) => item.id === triaged.action.id && item.status === "applied"));
    assert.ok(afterTriage.governedActions.some((item) => item.id === triaged.generatedAction.id && item.status === "pending"));
    assert.deepEqual(hlaAfterTriage?.sections.find((section) => section.id === "adrs")?.body, [
      "ADRs capture significant choices such as canonical data strategy, gateway usage, eventing boundaries, and migration sequencing.",
    ]);

    const applied = applyProposedAction(db, triaged.generatedAction.id, "Architect");
    assert.equal(applied.action.status, "applied");
    assert.ok(applied.updatedSection?.body.length && applied.updatedSection.body.length > 1);
  } finally {
    if (previousOpenAiKey) {
      process.env.OPENAI_API_KEY = previousOpenAiKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  }

  closeDatabase(db);
});

test("ADO QA failure comments create triage actions without auto-recording status", () => {
  const db = tempDb();
  const testCase = getQaWorkbench(db, "default-project").testCases[0];
  upsertAdoRemoteRefs(db, "default-project", {
    testCases: [
      {
        adoId: "401",
        kind: "test_case",
        localId: testCase.id,
        localType: "test_case",
        name: testCase.title,
        webUrl: "https://dev.azure.com/example/Project/_workitems/edit/401",
      },
    ],
  });

  const result = handleAdoWebhook(
    db,
    "default-project",
    adoWorkItemPayload("workitem.commented", {
      comment: "QA failed in preprod and requires defect triage.",
      eventId: "ado-qa-failed-comment",
      state: "QA Failed",
      title: testCase.title,
      type: "Test Case",
      workItemId: 401,
    }),
  );
  const qa = getQaWorkbench(db, "default-project");
  const updatedTestCase = qa.testCases.find((item) => item.id === testCase.id);

  assert.equal(result.statusCode, 202);
  assert.equal(result.body.decision, "proposal_created");
  assert.equal(result.body.actionsCreated, 1);
  assert.equal(result.body.autoExecuted, 0);
  assert.notEqual(updatedTestCase?.status, "failed");
  assert.equal(qa.testRuns.some((run) => run.testCaseId === testCase.id && run.status === "failed"), false);
  const pending = getWorkbench(db, "default-project").pendingActions;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].type, "triage_webhook_comment");

  closeDatabase(db);
});

test("ADO QA failure status updates auto-record explicit test runs and leave content changes as proposals", () => {
  const db = tempDb();
  const testCase = getQaWorkbench(db, "default-project").testCases[0];
  upsertAdoRemoteRefs(db, "default-project", {
    testCases: [
      {
        adoId: "401",
        kind: "test_case",
        localId: testCase.id,
        localType: "test_case",
        name: testCase.title,
        webUrl: "https://dev.azure.com/example/Project/_workitems/edit/401",
      },
    ],
  });

  const result = handleAdoWebhook(
    db,
    "default-project",
    adoWorkItemPayload("workitem.updated", {
      eventId: "ado-qa-failed-update",
      state: "QA Failed",
      title: testCase.title,
      type: "Test Case",
      workItemId: 401,
    }),
  );
  const qa = getQaWorkbench(db, "default-project");
  const updatedTestCase = qa.testCases.find((item) => item.id === testCase.id);

  assert.equal(result.statusCode, 202);
  assert.equal(result.body.decision, "auto_executed_and_proposal_created");
  assert.equal(result.body.actionsCreated, 1);
  assert.ok((result.body.autoExecuted ?? 0) >= 2);
  assert.equal(updatedTestCase?.status, "failed");
  assert.ok(qa.testRuns.some((run) => run.testCaseId === testCase.id && run.status === "failed"));
  assert.equal(getWorkbench(db, "default-project").pendingActions.length, 1);
  assert.equal(getWorkbench(db, "default-project").pendingActions[0].type, "append_section_paragraph");

  closeDatabase(db);
});

test("rejecting an ADO comment triage action creates no generated proposal", () => {
  const db = tempDb();
  const result = handleAdoWebhook(
    db,
    "default-project",
    adoWorkItemPayload("workitem.commented", {
      comment: "Architecture governance needs an ADR before target-state approval.",
      eventId: "ado-architecture-reject-comment",
      title: "Target-state architecture decision",
      workItemId: 302,
    }),
  );
  const pending = getWorkbench(db, "default-project").pendingActions;

  assert.equal(result.statusCode, 202);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].type, "triage_webhook_comment");

  rejectProposedAction(db, pending[0].id, "Architect");

  const afterReject = getWorkbench(db, "default-project");
  assert.equal(afterReject.pendingActions.length, 0);
  assert.equal(afterReject.governedActions.some((item) => item.id === pending[0].id && item.status === "rejected"), true);

  closeDatabase(db);
});

test("irrelevant ADO work item updates are stored and audited without proposals", () => {
  const db = tempDb();

  const result = handleAdoWebhook(
    db,
    "default-project",
    adoWorkItemPayload("workitem.updated", {
      eventId: "ado-irrelevant-update",
      fields: {
        "System.Title": { newValue: "Update button label", oldValue: "Update CTA label" },
      },
      title: "Update button label",
      workItemId: 501,
    }),
  );
  const workbench = getWorkbench(db, "default-project");

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.decision, "ignored");
  assert.equal(listWebhookEvents(db, "default-project")[0].status, "ignored");
  assert.equal(workbench.pendingActions.length, 0);
  assert.ok(workbench.auditEvents.some((event) => event.action === "webhook.ignored"));

  closeDatabase(db);
});

test("ADO project-created intake creates an idempotent shell workbench project", () => {
  const db = tempDb();
  const payload = adoProjectPayload({
    eventId: "ado-project-created-intake",
    name: "Digital Intake Project",
    projectId: "ado-intake-1",
  });

  const first = handleAdoWebhookIntake(db, payload);
  const second = handleAdoWebhookIntake(db, payload);
  const projects = listProjects(db).filter((project) => project.ado_project_id === "ado-intake-1");
  const projectId = String(first.body.projectId);
  const workbench = getWorkbench(db, projectId);

  assert.equal(first.statusCode, 202);
  assert.equal(first.body.decision, "auto_executed");
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(projects.length, 1);
  assert.equal(projects[0].sync_status, "intake-waiting");
  assert.ok(
    workbench.documents
      .filter((document) => document.stageKey !== "standards")
      .every((document) =>
        document.sections.every(
          (section) =>
            section.status === "Draft" &&
            section.body.some((paragraph) => paragraph.includes("waiting for source-document intake")),
        ),
      ),
  );
  assert.equal(workbench.qa.testCases.length, 0);

  closeDatabase(db);
});

test("document intake classifies uploaded source documents and creates proposals only", () => {
  const db = tempDb();
  const created = handleAdoWebhookIntake(
    db,
    adoProjectPayload({
      eventId: "ado-project-created-document-intake",
      name: "Document Intake Project",
      projectId: "ado-document-intake",
    }),
  );
  const projectId = String(created.body.projectId);
  const upload = createUploadRecord(db, {
    localPath: "/tmp/source-brs.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    originalName: "Digital Journey BRS.docx",
    projectId,
    size: 2048,
  });

  const actions = createDocumentIntakeProposals(db, projectId, upload);
  const workbench = getWorkbench(db, projectId);
  const brs = workbench.documents.find((document) => logicalArtifactId(document.id) === "brs");

  assert.equal(classifyDocumentIntakeSource("Digital Journey FRS.pdf"), "FRS");
  assert.equal(actions.length, 1);
  assert.equal(actions[0].payload.eventContext, "document_intake");
  assert.equal(actions[0].payload.documentIntake?.documentType, "BRS");
  assert.equal(workbench.pendingActions.length, 1);
  assert.ok(
    brs?.sections
      .find((section) => section.id === "exec-summary")
      ?.body.some((paragraph) => paragraph.includes("waiting for source-document intake")),
  );

  closeDatabase(db);
});

test("derived backlog plans are proposed and skip existing ADO work item references", () => {
  const db = tempDb();
  upsertAdoRemoteRefs(db, "default-project", {
    workItems: [
      {
        adoId: "9001",
        kind: "work_item",
        localId: "epic-project",
        localType: "work_item",
        name: "Requirements-to-Architecture Control Room delivery scope",
      },
    ],
  });

  const { action, plan } = createDerivedWorkItemPlanProposal(db, "default-project");
  const workbench = getWorkbench(db, "default-project");

  assert.equal(action.type, "propose_ado_work_item_plan");
  assert.equal(action.payload.eventContext, "backlog_derivation");
  assert.ok(plan.workItems.some((item) => item.type === "Feature"));
  assert.ok(plan.workItems.some((item) => item.type === "User Story"));
  assert.equal(plan.skippedExisting.some((item) => item.temporaryId === "epic-project"), true);
  assert.equal(workbench.pendingActions.some((item) => item.id === action.id), true);
  assert.equal(workbench.governedActions.some((item) => item.id === action.id && item.status === "pending"), true);
  assert.equal(listAdoRemoteRefs(db, "default-project").some((ref) => ref.adoId !== "9001" && ref.kind === "work_item"), false);

  const applied = applyProposedAction(db, action.id, "Functional Analyst");
  const afterApply = getWorkbench(db, "default-project");

  assert.equal(applied.action.status, "applied");
  assert.equal(applied.action.payload.derivedWorkItemPlan?.publishStatus, "approved");
  assert.equal(afterApply.pendingActions.some((item) => item.id === action.id), false);
  assert.equal(
    afterApply.governedActions.some(
      (item) =>
        item.id === action.id &&
        item.status === "applied" &&
        item.payload.derivedWorkItemPlan?.publishStatus === "approved",
    ),
    true,
  );
  assert.ok(afterApply.auditEvents.some((event) => event.action === "backlog.derivation.plan_approved"));
  assert.equal(listAdoRemoteRefs(db, "default-project").some((ref) => ref.adoId !== "9001" && ref.kind === "work_item"), false);

  closeDatabase(db);
});

test("BMAD-guided backlog plan approval does not push ADO work items", () => {
  const db = tempDb();
  const { action } = createDerivedWorkItemPlanProposal(db, "default-project");
  const contribution = BMAD_CONTRIBUTIONS.find((item) => item.id === "bmad-hla-epic-story-slicing")!;
  const bmadSource = extractBmadSourceFromPrompt(buildBmadPrompt(contribution));
  assert.ok(bmadSource);
  db.prepare("update proposed_actions set payload_json = ? where id = ?").run(
    JSON.stringify({ ...action.payload, bmadSource }),
    action.id,
  );

  const beforeRefs = listAdoRemoteRefs(db, "default-project").filter((ref) => ref.kind === "work_item").length;
  const applied = applyProposedAction(db, action.id, "Architect");
  const afterRefs = listAdoRemoteRefs(db, "default-project").filter((ref) => ref.kind === "work_item").length;

  assert.equal(applied.action.status, "applied");
  assert.equal(applied.action.payload.derivedWorkItemPlan?.publishStatus, "approved");
  assert.deepEqual(applied.action.payload.bmadSource, bmadSource);
  assert.equal(afterRefs, beforeRefs);

  closeDatabase(db);
});

test("local projects can be created, listed, renamed, and loaded independently", () => {
  const db = tempDb();
  const created = createProject(db, "Network Rollout Workbench");
  const createdId = String(created.id);
  const projects = listProjects(db);

  assert.ok(projects.some((project) => project.id === createdId && project.name === "Network Rollout Workbench"));

  const workbench = getWorkbench(db, createdId);
  const logicalDocumentIds = workbench.documents.map((document) => logicalArtifactId(document.id));
  assert.ok(logicalDocumentIds.includes("brs"));
  assert.ok(logicalDocumentIds.includes("frs"));
  assert.ok(logicalDocumentIds.includes("standards-os"));
  assert.ok(logicalDocumentIds.includes("qa-assurance"));
  assert.equal(workbench.qa.testCases.length, 0, "new projects start with an empty QA workbench");
  assert.equal(workbench.qa.scenarios.length, 0);
  assert.equal(
    (db.prepare("select count(*) as count from documents where project_id = ? and stage_key = 'standards'").get(
      createdId,
    ) as { count: number }).count,
    0,
  );

  const renamed = updateProject(db, createdId, {
    currentRole: "Architect",
    name: "Network Rollout Updated",
  });
  assert.equal(renamed.name, "Network Rollout Updated");
  assert.equal(renamed.current_role, "Architect");
  assert.equal(getWorkbench(db, "default-project").documents.some((document) => document.id === "brs"), true);

  closeDatabase(db);
});

test("section edits and statuses persist", () => {
  const db = tempDb();
  const body = ["Updated executive summary from test."];

  patchSection(db, "brs", "exec-summary", body, "Functional Analyst");
  setSectionStatus(db, "brs", "exec-summary", "Reviewed", "Functional Analyst");

  const section = getSection(db, "brs", "exec-summary");
  assert.deepEqual(section.body, body);
  assert.equal(section.status, "Reviewed");

  closeDatabase(db);
});

test("seed reconciliation adds missing BRS sections without overwriting existing content", () => {
  const db = tempDb();
  patchSection(db, "brs", "exec-summary", ["Keep my edited executive summary."], "Functional Analyst");
  db.prepare("delete from document_sections where document_id = ? and id = ?").run("brs", "problem");

  reconcileSeedDocuments(db);

  const existing = getSection(db, "brs", "exec-summary");
  const missing = getSection(db, "brs", "problem");
  assert.deepEqual(existing.body, ["Keep my edited executive summary."]);
  assert.equal(missing.title, "Business Problem / Opportunity");

  closeDatabase(db);
});

test("document-readiness validation rejects assistant phrasing and accepts document prose", () => {
  const blocked = validateDocumentReadyText([
    "If you want, I can produce concise user-flow diagrams. Which do you prefer next?",
  ]);
  const clean = validateDocumentReadyText([
    "The initiative improves digital self-service by aligning customer journeys, process ownership, and API evidence before FRS sign-off.",
  ]);

  assert.equal(blocked.documentReady, false);
  assert.ok(blocked.documentReadyBlockers.some((blocker) => blocker.includes("follow-up offers")));
  assert.equal(clean.documentReady, true);
});

test("normalizing proposed section text removes headings and assistant prefixes", () => {
  const normalized = normalizeProposedSectionText(
    "## Executive Summary\nAI proposal for Executive Summary: The initiative improves digital self-service.",
    {
      activeStage: "business",
      currentDocumentId: "brs",
      projectId: "default-project",
      selectedSectionId: "exec-summary",
      summary: { sectionTitle: "Executive Summary" },
    } as never,
  );

  assert.equal(normalized, "The initiative improves digital self-service.");
});

test("applying a proposed action updates a section and writes an audit event", () => {
  const db = tempDb();
  const action = insertProposedAction(db, {
    payload: {
      documentId: "brs",
      paragraph: "The proposal strengthens customer self-service readiness for the selected business requirement.",
      sectionId: "exec-summary",
      status: "AI-generated",
    },
    projectId: "default-project",
    rationale: "Test rationale.",
    sessionId: String(
      createChatSession(db, {
        documentId: "brs",
        projectId: "default-project",
        sectionId: "exec-summary",
        stageKey: "business",
        title: "Test Session",
      }).id,
    ),
    title: "Append paragraph",
    type: "append_section_paragraph",
  });

  const result = applyProposedAction(db, action.id, "Functional Analyst");

  assert.equal(result.action.status, "applied");
  assert.ok(result.updatedSection?.body.some((paragraph) => paragraph.includes("self-service readiness")));
  assert.ok(getWorkbench(db, "default-project").auditEvents.some((event) => event.action === "chat.action.applied"));

  closeDatabase(db);
});

test("applying a contaminated proposed action is blocked before section update", () => {
  const db = tempDb();
  const action = insertProposedAction(db, {
    payload: {
      documentId: "brs",
      paragraph: "If you want, I can turn this into an FRS table. Which do you prefer next?",
      sectionId: "exec-summary",
      status: "AI-generated",
    },
    projectId: "default-project",
    rationale: "Test rationale.",
    sessionId: String(
      createChatSession(db, {
        documentId: "brs",
        projectId: "default-project",
        sectionId: "exec-summary",
        stageKey: "business",
        title: "Blocked Session",
      }).id,
    ),
    title: "Append contaminated paragraph",
    type: "append_section_paragraph",
  });

  assert.equal(action.payload.documentReady, false);
  assert.throws(
    () => applyProposedAction(db, action.id, "Functional Analyst"),
    /Document draft is not ready/,
  );

  closeDatabase(db);
});

test("applying a proposed action can use the selected section target as fallback", () => {
  const db = tempDb();
  const action = insertProposedAction(db, {
    payload: {
      paragraph: "The selected section target is repaired before the document-ready draft is applied.",
      status: "AI-generated",
    },
    projectId: "default-project",
    rationale: "Test rationale.",
    sessionId: String(
      createChatSession(db, {
        projectId: "default-project",
        stageKey: "business",
        title: "Stage Session",
      }).id,
    ),
    title: "Append paragraph",
    type: "append_section_paragraph",
  });

  const result = applyProposedAction(db, action.id, "Functional Analyst", {
    documentId: "brs",
    sectionId: "exec-summary",
  });

  assert.equal(result.action.payload.documentId, "brs");
  assert.equal(result.action.payload.sectionId, "exec-summary");
  assert.ok(result.updatedSection?.body.some((paragraph) => paragraph.includes("repaired")));

  closeDatabase(db);
});

test("section rewrite prompts produce a replace-section proposal", () => {
  const result = buildDeterministicAssistantResult("Please rephrase this as a problem/opportunity", {
    activeStage: "business",
    currentDocumentId: "brs",
    projectId: "default-project",
    selectedSectionId: "problem-opportunity",
    summary: {
      documentTitle: "Business Requirements Specification",
      sectionTitle: "Business Problem / Opportunity",
    },
  });

  assert.equal(result.action.type, "replace_section_body");
  assert.equal(result.action.payload.documentId, "brs");
  assert.equal(result.action.payload.sectionId, "problem-opportunity");
  assert.ok(result.action.payload.body?.[0].includes("current state"));
  assert.doesNotMatch(result.action.payload.body?.[0] ?? "", /Business Problem \/ Opportunity|AI proposal|If you want/i);
  assert.equal(result.action.payload.paragraph, undefined);
});

test("additive prompts still produce append-section proposals", () => {
  const result = buildDeterministicAssistantResult("Add a traceability note", {
    activeStage: "business",
    currentDocumentId: "brs",
    projectId: "default-project",
    selectedSectionId: "problem-opportunity",
    summary: {
      documentTitle: "Business Requirements Specification",
      sectionTitle: "Business Problem / Opportunity",
    },
  });

  assert.equal(result.action.type, "append_section_paragraph");
  assert.ok(result.action.payload.paragraph);
});

test("PlantUML prompts produce visual proposals that can be applied to a section", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "business",
    currentDocumentId: "frs",
    projectId: "default-project",
    selectedSectionId: "actors",
  });
  const result = buildDeterministicAssistantResult(
    "Create a PlantUML diagram showing the actors and personas",
    context,
    db,
  );

  assert.equal(result.action.type, "add_section_visuals");
  assert.equal(result.action.payload.visualDrafts?.[0].kind, "plantuml");
  assert.match(result.action.payload.visualDrafts?.[0].sourceText ?? "", /@startuml/);

  const session = createChatSession(db, {
    documentId: "frs",
    projectId: "default-project",
    sectionId: "actors",
    stageKey: "business",
    title: "Visual Session",
  });
  const action = insertProposedAction(db, {
    payload: result.action.payload,
    projectId: "default-project",
    rationale: result.action.rationale,
    sessionId: session.id,
    title: result.action.title,
    type: result.action.type,
  });
  const applied = applyProposedAction(db, action.id, "Functional Analyst");

  assert.equal(applied.updatedVisuals.length, 1);
  assert.equal(applied.updatedVisuals[0].sectionId, "actors");
  assert.equal(applied.updatedVisuals[0].renderStatus, "render-required");
  assert.ok(
    getWorkbench(db, "default-project").documents
      .find((document) => document.id === "frs")
      ?.sections.find((section) => section.id === "actors")
      ?.visuals.some((visual) => visual.kind === "plantuml"),
  );

  closeDatabase(db);
});

test("PlantUML sequence prompts produce deterministic sequence diagram proposals", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "hla",
    currentDocumentId: "hla-pack",
    projectId: "default-project",
    selectedSectionId: "adrs",
  });
  const result = buildDeterministicAssistantResult(
    "Create a PlantUML sequence diagram for bundle purchase showing Customer, Mobile App, API Gateway, Product Catalog, Order Service, Billing, Notification Service, and ADO Wiki traceability. Include success and failure paths.",
    context,
    db,
  );
  const sourceText = result.action.payload.visualDrafts?.[0].sourceText ?? "";

  assert.equal(result.action.type, "add_section_visuals");
  assert.equal(result.action.payload.visualDrafts?.[0].kind, "plantuml");
  assert.match(sourceText, /participant "Customer" as Customer/);
  assert.match(sourceText, /MobileApp -> Gateway: POST \/customerOrders/);
  assert.match(sourceText, /alt payment and fulfilment succeed/);
  assert.match(sourceText, /else eligibility, payment, or fulfilment fails/);

  closeDatabase(db);
});

test("mock PlantUML rendering creates an SVG visual file", async () => {
  const previousMockRender = process.env.PLANTUML_MOCK_RENDER;
  process.env.PLANTUML_MOCK_RENDER = "true";
  const db = tempDb();
  const visual = createSectionVisual(db, {
    documentId: "hla-pack",
    kind: "plantuml",
    sectionId: "adrs",
    sourceText:
      '@startuml\nparticipant "Customer" as Customer\nparticipant "Mobile App" as MobileApp\nCustomer -> MobileApp: Select bundle\n@enduml',
    title: "Bundle purchase sequence",
  });

  try {
    const rendered = await renderSectionVisual(db, visual.id);

    assert.equal(rendered.renderStatus, "rendered");
    assert.equal(rendered.renderMimeType, "image/svg+xml");
    assert.ok(rendered.localPath);
    assert.equal(fs.existsSync(rendered.localPath ?? ""), true);
    assert.match(fs.readFileSync(rendered.localPath ?? "", "utf8"), /MOCK SVG/);
    fs.rmSync(rendered.localPath ?? "", { force: true });
  } finally {
    if (previousMockRender === undefined) {
      delete process.env.PLANTUML_MOCK_RENDER;
    } else {
      process.env.PLANTUML_MOCK_RENDER = previousMockRender;
    }
    closeDatabase(db);
  }
});

test("governance blocks documents with open checks", () => {
  const db = tempDb();
  const validation = validateDocumentGate(db, "frs");

  assert.equal(validation.pass, false);
  assert.ok(validation.reasons.some((reason) => reason.includes("Open quality check")));

  closeDatabase(db);
});

test("section approval succeeds without full document gate completion", () => {
  const db = tempDb();
  const result = attemptSectionApproval(db, {
    actorRole: "Business Lead",
    documentId: "brs",
    sectionId: "exec-summary",
  });

  assert.equal(result.validation.pass, true);
  assert.equal(result.section.status, "Approved");
  assert.equal(getSectionSyncMetadata(db, "brs", "exec-summary").approvedBy, "Business Lead");

  const documentValidation = validateDocumentGate(db, "brs");
  assert.equal(documentValidation.pass, false);

  closeDatabase(db);
});

test("section approval blocks assistant-style document content", () => {
  const db = tempDb();
  patchSection(db, "brs", "exec-summary", ["Here are three options you can use. Which do you prefer next?"], "Functional Analyst");
  const result = attemptSectionApproval(db, {
    actorRole: "Business Lead",
    documentId: "brs",
    sectionId: "exec-summary",
  });

  assert.equal(result.validation.pass, false);
  assert.ok(result.validation.reasons.some((reason) => reason.includes("Document-ready check failed")));

  closeDatabase(db);
});

test("ADO metadata and remote refs persist on project and section records", () => {
  const db = tempDb();
  const syncedAt = "2026-05-22T12:00:00.000Z";

  setProjectAdoMetadata(db, "default-project", {
    adoOrgUrl: "https://dev.azure.com/mtn-demo",
    adoProjectId: "project-1",
    adoProjectName: "MTN Digital Journey",
    adoProjectReference: "MTN Digital Journey",
    adoProjectRestUrl: "https://dev.azure.com/mtn-demo/_apis/projects/project-1",
    adoProjectWebUrl: "https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey",
    lastAdoSyncAt: syncedAt,
    syncStatus: "synced",
    wikiId: "wiki-1",
    wikiName: "MTN Digital Journey.wiki",
    wikiRestUrl: "https://dev.azure.com/mtn-demo/_apis/wiki/wikis/wiki-1",
    wikiWebUrl: "https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey/_wiki/wikis/MTN%20Digital%20Journey.wiki",
  });
  upsertAdoRemoteRefs(db, "default-project", {
    project: {
      adoId: "project-1",
      kind: "project",
      lastSyncedAt: syncedAt,
      localId: "MTN Digital Journey",
      localType: "project",
      name: "MTN Digital Journey",
      restUrl: "https://dev.azure.com/mtn-demo/_apis/projects/project-1",
      status: "synced",
      webUrl: "https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey",
    },
    wikiPages: [
      {
        adoId: "page-1",
        etag: "etag-1",
        kind: "wiki_page",
        lastSyncedAt: syncedAt,
        localId: "brs:exec-summary",
        localType: "document_section",
        name: "Executive Summary",
        path: "/Business/BRS",
        restUrl: "https://dev.azure.com/mtn-demo/_apis/wiki/pages/page-1",
        status: "posted",
        webUrl: "https://dev.azure.com/mtn-demo/project/_wiki?pagePath=%2FBusiness%2FBRS",
      },
    ],
  });
  setSectionSyncMetadata(db, "brs", "exec-summary", {
    adoPageId: "page-1",
    adoPageRestUrl: "https://dev.azure.com/mtn-demo/_apis/wiki/pages/page-1",
    adoPageWebUrl: "https://dev.azure.com/mtn-demo/project/_wiki?pagePath=%2FBusiness%2FBRS",
    adoWikiPagePath: "/Business/BRS",
    etag: "etag-1",
    lastPushedAt: syncedAt,
    syncStatus: "posted",
  });

  const workbench = getWorkbench(db, "default-project");
  const sectionSync = getSectionSyncMetadata(db, "brs", "exec-summary");

  assert.equal(workbench.project.ado_project_id, "project-1");
  assert.equal(workbench.project.ado_project_web_url, "https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey");
  assert.equal(workbench.remoteRefs.project?.adoId, "project-1");
  assert.equal(workbench.remoteRefs.wikiPages[0].etag, "etag-1");
  assert.equal(listAdoRemoteRefs(db, "default-project").length, 2);
  assert.equal(sectionSync.adoPageId, "page-1");
  assert.equal(sectionSync.adoPageWebUrl, "https://dev.azure.com/mtn-demo/project/_wiki?pagePath=%2FBusiness%2FBRS");

  closeDatabase(db);
});

test("API contract section approval blocks unresolved contract mismatch", () => {
  const db = tempDb();
  upsertApiContractState(db, {
    data: { name: "Customer Order API" },
    id: "customer-order-api",
    parityStatus: "mismatch",
    projectId: "default-project",
  });
  const result = attemptSectionApproval(db, {
    documentId: "api-contracts",
    sectionId: "api-contract-library",
  });

  assert.equal(result.validation.pass, false);
  assert.ok(result.validation.reasons.some((reason) => reason.includes("API contract parity mismatch")));

  closeDatabase(db);
});

test("chat context is bounded to the active stage", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "business",
    currentDocumentId: "standards-os",
    projectId: "default-project",
    selectedSectionId: "standards-library",
  });

  assert.equal(context.activeStage, "business");
  assert.equal(context.currentDocumentId, "brs");
  assert.equal(context.selectedSectionId, "exec-summary");
  assert.deepEqual(context.summary?.stageDocumentTypes, ["BRS", "FRS", "API Contracts"]);

  closeDatabase(db);
});

test("quality engineering has its own chat context and QA document scope", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "quality",
    currentDocumentId: "brs",
    projectId: "default-project",
    selectedSectionId: "exec-summary",
  });

  assert.equal(context.activeStage, "quality");
  assert.equal(context.currentDocumentId, "qa-assurance");
  assert.equal(context.selectedSectionId, "qa-strategy");
  assert.deepEqual(context.summary?.stageDocumentTypes, ["QA"]);
  assert.equal(context.summary?.stageTitle, "Quality Engineering");

  closeDatabase(db);
});

test("BDD fields persist and reload through QA generation", () => {
  const db = tempDb();
  const qa = generateBddFromRequirements(db, "default-project", "Quality Engineer");
  const bundleCase = qa.testCases.find((testCase) => testCase.requirementId === "FR-002") ?? qa.testCases[0];
  const reloaded = getQaWorkbench(db, "default-project").testCases.find((testCase) => testCase.id === bundleCase.id);

  assert.ok(reloaded);
  assert.equal(reloaded?.bddStatus, "ready");
  assert.match(reloaded?.bddGiven ?? "", /approved|eligible|test data/i);
  assert.match(reloaded?.bddWhen ?? "", /approved|journey|contract|channel/i);
  assert.match(reloaded?.bddThen ?? "", /evidence|outcome|status/i);
  assert.ok(reloaded?.bddTags.includes("BDD"));

  closeDatabase(db);
});

test("run-level QA evidence stores file metadata and remains linked to the test case", () => {
  const db = tempDb();
  const run = createQaTestRun(db, {
    actualResult: "Screenshot captured for the passing journey.",
    environment: "preprod",
    projectId: "default-project",
    status: "passed",
    testCaseId: "tc-fr-001-balance-success",
  });
  const evidence = createQaTestEvidence(db, {
    evidenceType: "image",
    fileName: "balance-pass.png",
    fileSize: 2048,
    localPath: "/tmp/balance-pass.png",
    mimeType: "image/png",
    notes: "Run screenshot evidence.",
    projectId: "default-project",
    runId: run.id,
    testCaseId: run.testCaseId,
    thumbnailPath: "/tmp/balance-pass.png",
  });
  const reloaded = getQaEvidence(db, evidence.id);
  const qa = getQaWorkbench(db, "default-project");
  const testCase = qa.testCases.find((item) => item.id === run.testCaseId);

  assert.equal(reloaded.runId, run.id);
  assert.equal(reloaded.testCaseId, "tc-fr-001-balance-success");
  assert.equal(reloaded.evidenceType, "image");
  assert.equal(reloaded.mimeType, "image/png");
  assert.equal(reloaded.fileSize, 2048);
  assert.ok(testCase?.evidence.some((item) => item.id === evidence.id && item.runId === run.id));
  assert.throws(
    () =>
      createQaTestEvidence(db, {
        evidenceType: "image",
        fileName: "wrong-case.png",
        runId: run.id,
        testCaseId: "tc-fr-002-bundle-created",
      }),
    /does not belong/,
  );

  closeDatabase(db);
});

test("chat BDD proposals preview first and apply into QA artifacts", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "quality",
    currentDocumentId: "qa-assurance",
    projectId: "default-project",
    selectedSectionId: "test-cases",
  });
  const result = buildDeterministicAssistantResult("Create BDD scenarios for FR-002 API contract 201 and 400 cases", context, db);

  assert.equal(result.action.type, "upsert_bdd_test_cases");
  assert.ok(result.action.payload.bddDrafts?.[0]);
  assert.equal(result.action.payload.documentDraft?.length, 0);

  const session = createChatSession(db, {
    documentId: "qa-assurance",
    projectId: "default-project",
    sectionId: "test-cases",
    stageKey: "quality",
    title: "BDD Session",
  });
  const action = insertProposedAction(db, {
    payload: result.action.payload,
    projectId: "default-project",
    rationale: result.action.rationale,
    sessionId: session.id,
    title: result.action.title,
    type: result.action.type,
  });
  const applied = applyProposedAction(db, action.id, "Quality Engineer");

  assert.equal(applied.action.status, "applied");
  assert.ok(applied.updatedQa?.testCases.some((testCase) => testCase.bddStatus === "ready"));
  assert.ok(applied.updatedQa?.testCases.some((testCase) => testCase.bddTags.includes("API Contract")));

  closeDatabase(db);
});

test("chat context retargets to an explicitly named section in the active stage", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "hla",
    currentDocumentId: "hla",
    projectId: "default-project",
    selectedSectionId: "context",
  });
  const retargeted = retargetChatContextForPrompt(
    db,
    "write the business drivers for lower cost and better customer experience",
    context,
  );

  assert.equal(retargeted.currentDocumentId, "hla-pack");
  assert.equal(retargeted.selectedSectionId, "drivers");
  assert.equal(retargeted.summary?.sectionTitle, "Business Drivers");

  closeDatabase(db);
});

test("uploads are stored as local metadata before OpenAI indexing", () => {
  const db = tempDb();
  const upload = createUploadRecord(db, {
    localPath: "/tmp/source.pdf",
    mimeType: "application/pdf",
    originalName: "source.pdf",
    projectId: "default-project",
    size: 128,
  });

  assert.equal(upload.original_name, "source.pdf");
  assert.equal(upload.indexing_status, "stored");

  closeDatabase(db);
});

test("standards template and pattern documents can be created, updated, listed, and deleted", () => {
  const db = tempDb();
  const templateUpload = createUploadRecord(db, {
    localPath: "/tmp/brs-template.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    originalName: "brs-template.docx",
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    size: 2048,
  });
  const patternUpload = createUploadRecord(db, {
    localPath: "/tmp/login-pattern.pdf",
    mimeType: "application/pdf",
    originalName: "login-pattern.pdf",
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    size: 4096,
  });

  const template = createStandardsDocument(db, {
    category: "templates",
    description: "BRS baseline template",
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    title: "BRS Template",
    uploadId: String(templateUpload.id),
  });
  createStandardsDocument(db, {
    category: "patterns",
    description: "Reusable login journey pattern",
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    title: "Login Pattern",
    uploadId: String(patternUpload.id),
  });

  assert.equal(template.fileName, "brs-template.docx");
  assert.equal(listStandardsDocuments(db, "default-project", "templates").length, 1);
  assert.equal(listStandardsDocuments(db, "default-project", "patterns").length, 1);
  const secondProject = createProject(db, "Second Standards Consumer");
  assert.equal(listStandardsDocuments(db, String(secondProject.id), "templates").length, 1);

  const updated = updateStandardsDocument(db, template.id, {
    description: "Updated BRS and FRS baseline template",
    title: "Requirements Template",
  });
  assert.equal(updated.title, "Requirements Template");
  assert.equal(getStandardsDocument(db, template.id).description, "Updated BRS and FRS baseline template");

  deleteStandardsDocument(db, template.id);
  assert.equal(listStandardsDocuments(db, "default-project", "templates").length, 0);
  assert.equal(listStandardsDocuments(db, String(secondProject.id), "templates").length, 0);

  closeDatabase(db);
});

test("reference materials filter by stage, document, and selected section", () => {
  const db = tempDb();
  const references = listReferenceMaterials(db, "default-project", {
    documentType: "BRS",
    sectionTitle: "eTOM Process Mapping",
    stage: "business",
  });

  assert.ok(references.some((reference) => reference.title.includes("eTOM")));
  assert.equal(references.some((reference) => reference.title.includes("TOGAF")), false);

  closeDatabase(db);
});

test("BMAD contribution catalog covers every stage and targets valid governed sections", () => {
  const db = tempDb();
  const workbench = getWorkbench(db, "default-project");
  const stages = ["standards", "business", "hla", "quality"] as const;

  for (const stage of stages) {
    assert.ok(listBmadContributions(stage).length > 0, `${stage} has BMAD contributions`);
  }

  for (const contribution of BMAD_CONTRIBUTIONS) {
    assert.ok(contribution.workflowId, "workflow id is required");
    assert.ok(contribution.agent, "agent role is required");
    assert.ok(contribution.artifact, "artifact is required");
    const document = workbench.documents.find(
      (item) =>
        item.stageKey === contribution.stageKey &&
        (item.id === contribution.targetDocumentId ||
          logicalArtifactId(item.id) === contribution.targetDocumentId),
    );
    assert.ok(document, `${contribution.id} targets an existing document`);
    assert.ok(
      document?.sections.some((section) => section.id === contribution.targetSectionId),
      `${contribution.id} targets an existing section`,
    );
    if (contribution.stageKey === "quality") {
      assert.notEqual(contribution.targetDocumentId, "hla-pack");
      assert.notEqual(contribution.targetSectionId, "hla-approval");
    }
  }

  const references = listReferenceMaterials(db, "default-project").filter(
    (reference) => reference.source === "BMad Method",
  );
  assert.ok(references.some((reference) => reference.id.endsWith("bmad-method")));
  assert.ok(references.some((reference) => reference.id.endsWith("bmad-test-architect")));

  closeDatabase(db);
});

test("BMAD-guided assistant proposals preserve lineage and remain pending", async () => {
  const db = tempDb();
  const contribution = BMAD_CONTRIBUTIONS.find((item) => item.id === "bmad-hla-architecture-decisions")!;
  const prompt = buildBmadPrompt(contribution);
  const source = extractBmadSourceFromPrompt(prompt);
  const context = buildChatContext(db, {
    activeStage: "hla",
    currentDocumentId: "hla-pack",
    projectId: "default-project",
    selectedSectionId: "adrs",
  });
  const previousApiKey = process.env.OPENAI_API_KEY;
  const previousAutonomy = process.env.AGENT_AUTONOMY_LEVEL;

  try {
    delete process.env.OPENAI_API_KEY;
    process.env.AGENT_AUTONOMY_LEVEL = "act";
    const result = await generateAssistantText(db, prompt, context);
    const session = createChatSession(db, {
      documentId: "hla-pack",
      projectId: "default-project",
      sectionId: "adrs",
      stageKey: "hla",
      title: "BMAD ADR session",
    });
    const action = insertProposedAction(db, {
      payload: result.action.payload,
      projectId: "default-project",
      rationale: result.action.rationale,
      sessionId: String(session.id),
      title: result.action.title,
      type: result.action.type,
    });

    assert.deepEqual(result.action.payload.bmadSource, source);
    assert.equal(result.action.payload.policy?.disposition, "propose");
    assert.ok(result.action.payload.citations?.includes("BMad Method"));
    assert.doesNotMatch(
      [result.action.payload.assistantMessage, ...(result.action.payload.documentDraft ?? [])].join("\n"),
      /BMAD-GOVERNED-SOURCE|Run BMAD workflow|Governance constraints/,
    );
    assert.equal(getWorkbench(db, "default-project").pendingActions.some((item) => item.id === action.id), true);
    assert.equal(maybeAutoApplyAgentAction(db, action, "Architect"), undefined);
  } finally {
    if (previousApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = previousApiKey;
    }
    if (previousAutonomy === undefined) {
      delete process.env.AGENT_AUTONOMY_LEVEL;
    } else {
      process.env.AGENT_AUTONOMY_LEVEL = previousAutonomy;
    }
    closeDatabase(db);
  }
});

test("BMAD references are not cited by ordinary assistant prompts", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "hla",
    currentDocumentId: "hla-pack",
    projectId: "default-project",
    selectedSectionId: "context",
  });

  const result = buildDeterministicAssistantResult(
    "Draft the Architecture Context architecture content",
    context,
    db,
  );

  assert.equal(result.action.payload.citations?.some((citation) => /bmad/i.test(citation)), false);
  assert.equal(result.action.payload.sourceReferences?.some((reference) => reference.source === "BMad Method"), false);

  closeDatabase(db);
});

test("custom references can be created and linked to a section", () => {
  const db = tempDb();
  const reference = createReferenceMaterial(db, "default-project", {
    accessLevel: "internal",
    documentType: "BRS",
    owner: "Business Governance",
    sectionTags: ["executive summary", "brs"],
    source: "MTN",
    stage: "business",
    title: "MTN Executive Summary Guidance",
    type: "Template",
    url: "ado://wiki/Business/Executive-Summary",
  });
  const link = attachSectionReference(db, "brs", "exec-summary", reference.id);
  const workbench = getWorkbench(db, "default-project");
  const secondProject = createProject(db, "Reference Consumer");
  const secondProjectReferences = listReferenceMaterials(db, String(secondProject.id), {
    documentType: "BRS",
    sectionTitle: "Executive Summary",
    stage: "business",
  });

  assert.equal(link.referenceId, reference.id);
  assert.ok(workbench.sectionReferences.some((sectionReference) => sectionReference.id === link.id));
  assert.ok(secondProjectReferences.some((item) => item.id === reference.id));

  closeDatabase(db);
});

test("traceability map exposes missing and blocked links as blockers", () => {
  const db = tempDb();
  const traceabilityMap = getTraceabilityMap(db, "default-project");

  assert.ok(traceabilityMap.nodes.length > 0);
  assert.ok(traceabilityMap.links.some((link) => link.status === "blocked"));
  assert.ok(traceabilityMap.blockers.some((blocker) => blocker.includes("Customer Order API")));

  closeDatabase(db);
});

test("section version history records edits and section approval events", () => {
  const db = tempDb();
  patchSection(db, "brs", "exec-summary", ["Versioned section body."], "Functional Analyst");
  attemptSectionApproval(db, {
    actorRole: "Business Lead",
    documentId: "brs",
    sectionId: "exec-summary",
  });
  const versions = listSectionVersions(db, "default-project");

  assert.ok(versions.some((version) => version.eventType === "edit"));
  assert.ok(versions.some((version) => version.eventType === "approval"));
  assert.ok(versions.some((version) => version.sectionId === "exec-summary"));

  closeDatabase(db);
});

test("deterministic chat actions include target section and source reference metadata", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "business",
    currentDocumentId: "brs",
    projectId: "default-project",
    selectedSectionId: "etom",
  });
  const result = buildDeterministicAssistantResult("Draft the eTOM mapping", context, db);

  assert.equal(result.action.payload.documentId, "brs");
  assert.equal(result.action.payload.sectionId, "etom");
  assert.equal(result.action.payload.targetDocumentId, "brs");
  assert.equal(result.action.payload.targetSectionId, "etom");
  assert.equal(result.action.payload.documentReady, true);
  assert.doesNotMatch(result.action.payload.documentDraft?.join(" ") ?? "", /If you want|AI proposal/i);
  assert.doesNotMatch(result.text, /If you want|deterministic workbench fallback|Request timed out/i);
  assert.ok(result.action.payload.sourceReferences?.some((reference) => reference.title.includes("eTOM")));

  closeDatabase(db);
});

test("standards chat context uses the global standards scope", () => {
  const db = tempDb();
  const secondProject = createProject(db, "Standards Consumer");
  const context = buildChatContext(db, {
    activeStage: "standards",
    currentDocumentId: "standards-os",
    projectId: String(secondProject.id),
    selectedSectionId: "standards-library",
  });

  assert.equal(context.projectId, GLOBAL_STANDARDS_SCOPE_ID);
  assert.equal(context.currentDocumentId, "standards-os");
  assert.equal(context.summary?.documentType, "Standards");

  closeDatabase(db);
});

test("workbench events fire for action lifecycle and inbox lists pending actions across projects", async () => {
  const db = tempDb();
  const received: WorkbenchEvent[] = [];
  const unsubscribe = subscribeWorkbenchEvents((event) => {
    received.push(event);
  });

  try {
    const projectId = getDefaultProjectId(db);
    const session = createChatSession(db, {
      documentId: "brs",
      projectId,
      sectionId: "exec-summary",
      stageKey: "business",
      title: "Events test session",
    });
    const action = insertProposedAction(db, {
      payload: { documentId: "brs", paragraph: "Event bus test paragraph.", sectionId: "exec-summary" },
      projectId,
      rationale: "Event bus test.",
      sessionId: String(session.id),
      title: "Event bus test action",
      type: "append_section_paragraph",
    });

    const inbox = listInboxActions(db);
    const inboxEntry = inbox.find((item) => item.id === action.id);
    assert.ok(inboxEntry, "pending action should appear in the inbox");
    assert.equal(inboxEntry?.status, "pending");
    assert.ok(inboxEntry?.projectName, "inbox entries carry the project name");

    rejectProposedAction(db, action.id, "Functional Analyst");
    assert.ok(!listInboxActions(db).some((item) => item.id === action.id), "rejected actions leave the inbox");

    await new Promise((resolve) => setImmediate(resolve));

    const created = received.find(
      (event) => event.type === "action.created" && (event.data.action as { id?: string })?.id === action.id,
    );
    assert.ok(created, "action.created event should fire");
    assert.equal(created?.projectId, projectId);

    const updated = received.find(
      (event) => event.type === "action.updated" && (event.data.action as { id?: string })?.id === action.id,
    );
    assert.ok(updated, "action.updated event should fire on reject");
    assert.equal((updated?.data.action as { status?: string })?.status, "rejected");

    assert.ok(
      received.some((event) => event.type === "audit.created" && event.projectId === projectId),
      "audit.created events should fire",
    );
  } finally {
    unsubscribe();
    closeDatabase(db);
  }
});

test("agent read tools return grounded workbench data and reject unknown tools", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);
  const context = { activeStage: "business", opco: "Zambia", projectId } as unknown as ChatContext;

  // Every advertised tool is a read-only function with a JSON-schema parameter object.
  assert.ok(AGENT_TOOL_DEFINITIONS.length >= 5);
  for (const tool of AGENT_TOOL_DEFINITIONS) {
    assert.equal(tool.type, "function");
    assert.equal(typeof tool.description, "string");
    assert.equal(isAgentToolName(tool.name), true);
  }

  const outline = JSON.parse(executeAgentTool(db, context, "list_stage_outline", "{}")) as {
    documents: Array<{ documentId: string; sections: Array<{ sectionId: string }> }>;
  };
  assert.ok(outline.documents.length > 0, "stage outline lists documents");
  const firstDoc = outline.documents[0];
  const firstSection = firstDoc.sections[0];
  assert.ok(firstSection?.sectionId, "documents expose section ids");

  const section = JSON.parse(
    executeAgentTool(
      db,
      context,
      "read_section",
      JSON.stringify({ documentId: firstDoc.documentId, sectionId: firstSection.sectionId }),
    ),
  ) as { body: string[]; status: string };
  assert.ok(Array.isArray(section.body), "read_section returns the section body");
  assert.ok(typeof section.status === "string");

  const refs = JSON.parse(executeAgentTool(db, context, "search_references", JSON.stringify({ query: "eTOM" }))) as {
    matches: unknown[];
  };
  assert.ok(Array.isArray(refs.matches), "search_references returns matches array");

  const qa = JSON.parse(executeAgentTool(db, context, "read_qa_summary", "{}")) as { testCases: unknown[] };
  assert.ok(Array.isArray(qa.testCases), "read_qa_summary returns test cases");

  const trace = JSON.parse(executeAgentTool(db, context, "get_traceability", "{}")) as { links: unknown[] };
  assert.ok(Array.isArray(trace.links), "get_traceability returns links");

  const missing = JSON.parse(executeAgentTool(db, context, "read_section", JSON.stringify({ documentId: "nope", sectionId: "nope" })));
  assert.ok(missing.error, "missing section returns a structured error");

  const unknown = JSON.parse(executeAgentTool(db, context, "no_such_tool", "{}"));
  assert.ok(unknown.error, "unknown tool returns a structured error");
  assert.equal(isAgentToolName("no_such_tool"), false);

  closeDatabase(db);
});

test("structured assistant answers parse with zod, clamp confidence, and self-check tool validates drafts", () => {
  const format = assistantAnswerResponseFormat() as {
    format: { name: string; schema: Record<string, unknown>; strict: boolean; type: string };
  };
  assert.equal(format.format.type, "json_schema");
  assert.equal(format.format.strict, true);
  assert.equal(format.format.schema.$schema, undefined, "root $schema key is stripped for the API");
  assert.equal(format.format.schema.additionalProperties, false);
  assert.ok(Array.isArray(format.format.schema.required), "all answer fields are required for strict mode");

  const parsed = parseAssistantAnswer(
    JSON.stringify({
      assistantMessage: "Grounded summary prepared.",
      bddDrafts: [],
      citations: ["TOGAF Standard"],
      confidence: 3.2,
      documentDraft: ["The initiative improves digital self-service."],
      visualDrafts: [],
    }),
  );
  assert.ok(parsed, "valid structured answer parses");
  assert.equal(parsed?.confidence, 1, "confidence clamps into [0, 1]");
  assert.deepEqual(parsed?.citations, ["TOGAF Standard"]);

  assert.equal(parseAssistantAnswer("not json at all"), undefined);
  assert.equal(
    parseAssistantAnswer(JSON.stringify({ assistantMessage: "missing the other required fields" })),
    undefined,
    "schema violations are rejected rather than regex-salvaged",
  );

  const db = tempDb();
  const context = {
    activeStage: "business",
    opco: "Zambia",
    projectId: getDefaultProjectId(db),
    summary: { sectionTitle: "Executive Summary" },
  } as unknown as ChatContext;

  const blocked = JSON.parse(
    executeAgentTool(db, context, "validate_document_draft", JSON.stringify({
      paragraphs: ["If you want, I can produce concise user-flow diagrams. Which do you prefer next?"],
    })),
  ) as { blockers: string[]; documentReady: boolean };
  assert.equal(blocked.documentReady, false);
  assert.ok(blocked.blockers.length > 0, "assistant phrasing surfaces blockers to the model");

  const clean = JSON.parse(
    executeAgentTool(db, context, "validate_document_draft", JSON.stringify({
      paragraphs: ["The initiative improves digital self-service by aligning customer journeys and API evidence before FRS sign-off."],
    })),
  ) as { blockers: string[]; documentReady: boolean };
  assert.equal(clean.documentReady, true);
  assert.deepEqual(clean.blockers, []);

  const empty = JSON.parse(executeAgentTool(db, context, "validate_document_draft", JSON.stringify({ paragraphs: [] })));
  assert.ok(empty.error, "empty drafts return a structured error");

  closeDatabase(db);
});

test("agent policy blocks Approved-section edits and high-stakes classes, gates auto-apply", () => {
  // Editing an Approved section is always blocked, regardless of confidence.
  for (const actionType of ["append_section_paragraph", "replace_section_body"] as const) {
    const decision = evaluateAgentActionPolicy({
      actionType,
      autonomyLevel: "act",
      confidence: 0.99,
      sectionStatus: "Approved",
    });
    assert.equal(decision.disposition, "block");
  }

  // High-stakes content (an ADR) never auto-applies even with full autonomy and confidence.
  const adr = evaluateAgentActionPolicy({
    actionType: "replace_section_body",
    autonomyLevel: "act",
    confidence: 0.99,
    sectionStatus: "Draft",
    sectionTitle: "Architecture Decisions / ADRs",
  });
  assert.equal(adr.disposition, "propose");
  assert.equal(adr.contentClass, "architecture_decision");

  // Routine draft: proposes under "suggest", auto-applies only under "act" with high confidence.
  const base = {
    actionType: "append_section_paragraph" as const,
    confidence: 0.92,
    sectionStatus: "Draft" as const,
    sectionTitle: "Executive Summary",
  };
  assert.equal(evaluateAgentActionPolicy({ ...base, autonomyLevel: "suggest" }).disposition, "propose");
  assert.equal(evaluateAgentActionPolicy({ ...base, autonomyLevel: "act" }).disposition, "auto_apply");
  assert.equal(
    evaluateAgentActionPolicy({ ...base, autonomyLevel: "act", confidence: 0.5 }).disposition,
    "propose",
    "confidence below threshold falls back to human Apply",
  );
  // replace is never in the auto-apply whitelist even when routine and confident.
  assert.equal(
    evaluateAgentActionPolicy({ ...base, actionType: "replace_section_body", autonomyLevel: "act" }).disposition,
    "propose",
  );
});

test("applyProposedAction refuses to overwrite an Approved section", () => {
  const db = tempDb();
  setSectionStatus(db, "brs", "exec-summary", "Approved", "Architecture Lead");

  const action = insertProposedAction(db, {
    payload: {
      documentId: "brs",
      paragraph: "The initiative aligns customer journeys, process ownership, and API evidence before FRS sign-off.",
      sectionId: "exec-summary",
      status: "AI-generated",
    },
    projectId: "default-project",
    rationale: "Policy enforcement test.",
    sessionId: String(
      createChatSession(db, {
        documentId: "brs",
        projectId: "default-project",
        sectionId: "exec-summary",
        stageKey: "business",
        title: "Policy Session",
      }).id,
    ),
    title: "Append to approved section",
    type: "append_section_paragraph",
  });

  assert.throws(() => applyProposedAction(db, action.id, "Functional Analyst"), /governance policy/i);
  // Reopening the section lets the change through, proving the block is the gate, not a hard wall.
  setSectionStatus(db, "brs", "exec-summary", "Reviewed", "Architecture Lead");
  const applied = applyProposedAction(db, action.id, "Functional Analyst");
  assert.equal(applied.action.status, "applied");

  closeDatabase(db);
});

test("users, sessions, and immutable audit actor identity", async () => {
  const db = tempDb();

  const user = createUser(db, {
    displayName: "Ada Architect",
    email: "Ada@Example.COM",
    password: "correct-horse-9",
    role: "Architecture Lead",
  });
  assert.equal(user.email, "ada@example.com", "emails normalize to lowercase");
  assert.equal(countUsers(db), 1);
  assert.throws(
    () => createUser(db, { displayName: "Dup", email: "ada@example.com", password: "password-99" }),
    /already exists/,
  );
  assert.throws(
    () => createUser(db, { displayName: "Short", email: "short@example.com", password: "short" }),
    /at least 8/,
  );

  assert.equal(verifyUserCredentials(db, "ada@example.com", "wrong-password"), undefined);
  assert.equal(verifyUserCredentials(db, "nobody@example.com", "whatever-123"), undefined);
  const verified = verifyUserCredentials(db, "ADA@example.com", "correct-horse-9");
  assert.equal(verified?.id, user.id);

  const session = createAuthSession(db, user.id);
  assert.equal(getSessionUser(db, session.token)?.id, user.id);
  assert.equal(getSessionUser(db, "not-a-real-token"), undefined);
  deleteAuthSession(db, session.token);
  assert.equal(getSessionUser(db, session.token), undefined, "deleted sessions stop resolving");

  // Audit events created inside a request-actor context carry immutable identity.
  const projectId = getDefaultProjectId(db);
  runWithRequestActor(
    { email: user.email, name: user.displayName, role: user.role, userId: user.id },
    () => {
      createAuditEvent(db, {
        action: "test.identity.stamped",
        actorRole: "Functional Analyst",
        details: {},
        projectId,
        targetId: "test-target",
        targetType: "test",
      });
    },
  );
  const stamped = listAuditEvents(db, projectId).find((event) => event.action === "test.identity.stamped") as
    | Record<string, unknown>
    | undefined;
  assert.ok(stamped, "audit event exists");
  assert.equal(stamped?.actor_user_id, user.id, "actor user id is stamped server-side");
  assert.equal(stamped?.actor_name, "Ada Architect");

  // Outside a request context the columns stay null (system/webhook actors).
  createAuditEvent(db, {
    action: "test.identity.absent",
    actorRole: "Webhook",
    details: {},
    projectId,
    targetId: "test-target-2",
    targetType: "test",
  });
  const unstamped = listAuditEvents(db, projectId).find((event) => event.action === "test.identity.absent") as
    | Record<string, unknown>
    | undefined;
  assert.equal(unstamped?.actor_user_id, null);

  closeDatabase(db);
});

test("auth route guards stay available for later SSO while local login is disabled by default", () => {
  const previous = process.env.AUTH_REQUIRED;
  try {
    delete process.env.AUTH_REQUIRED;
    assert.equal(isAuthRequired(), false, "local auth is disabled unless explicitly enabled");
    process.env.AUTH_REQUIRED = "true";
    assert.equal(isAuthRequired(), true, "deployment can still opt into an auth gate");
  } finally {
    if (previous === undefined) {
      delete process.env.AUTH_REQUIRED;
    } else {
      process.env.AUTH_REQUIRED = previous;
    }
  }

  for (const open of [
    "/api/health",
    "/api/auth/me",
    "/api/auth/login",
    "/api/webhooks/ado",
    "/api/projects/default-project/webhooks/ado",
    "/api/mock/customer-orders?scenario=200",
  ]) {
    assert.equal(isPublicRoute(open), true, `${open} should be public`);
  }
  for (const closed of [
    "/api/projects",
    "/api/projects/default/workbench",
    "/api/inbox",
    "/api/events",
    "/api/chat/actions/abc/apply",
    "/api/projects/default/webhooks/ado/extra",
  ]) {
    assert.equal(isPublicRoute(closed), false, `${closed} should require auth`);
  }
});

test("auto-apply lane: applies only under act autonomy with live policy approval, audited as the agent", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);
  const sessionId = String(
    createChatSession(db, {
      documentId: "brs",
      projectId,
      sectionId: "exec-summary",
      stageKey: "business",
      title: "Auto-apply session",
    }).id,
  );
  const makeAction = (confidence: number) =>
    insertProposedAction(db, {
      payload: {
        confidence,
        documentId: "brs",
        paragraph: "The initiative aligns customer journeys and API evidence before FRS sign-off.",
        sectionId: "exec-summary",
        status: "AI-generated",
      },
      projectId,
      rationale: "Auto-apply test.",
      sessionId,
      title: "Auto-apply candidate",
      type: "append_section_paragraph",
    });

  const previousAutonomy = process.env.AGENT_AUTONOMY_LEVEL;
  try {
    // suggest (default): never auto-applies.
    delete process.env.AGENT_AUTONOMY_LEVEL;
    assert.equal(maybeAutoApplyAgentAction(db, makeAction(0.99)), undefined);

    process.env.AGENT_AUTONOMY_LEVEL = "act";
    // Low confidence stays a pending proposal.
    assert.equal(maybeAutoApplyAgentAction(db, makeAction(0.4)), undefined);

    // High confidence on a Draft-tier section auto-applies, audited as the agent.
    const applied = maybeAutoApplyAgentAction(db, makeAction(0.95), "Functional Analyst");
    assert.ok(applied, "high-confidence routine draft auto-applies under act");
    assert.equal(applied?.action.status, "applied");
    assert.ok(applied?.action.payload.autoApplied?.at, "payload records auto-apply time");
    assert.equal(applied?.action.payload.autoApplied?.initiatedByRole, "Functional Analyst");
    assert.ok(applied?.action.payload.revert?.previousBody, "revert snapshot captured");
    const audit = listAuditEvents(db, projectId).find((event) => event.action === "agent.action.auto_applied") as
      | Record<string, unknown>
      | undefined;
    assert.ok(audit, "auto-apply audit event exists");
    assert.equal(audit?.actor_user_id, "workbench-agent");
    assert.equal(audit?.actor_name, "Workbench Agent (auto-apply)");

    // Approved sections never auto-apply, even under act with high confidence.
    setSectionStatus(db, "brs", "exec-summary", "Approved", "Architecture Lead");
    assert.equal(maybeAutoApplyAgentAction(db, makeAction(0.99)), undefined);
  } finally {
    if (previousAutonomy === undefined) {
      delete process.env.AGENT_AUTONOMY_LEVEL;
    } else {
      process.env.AGENT_AUTONOMY_LEVEL = previousAutonomy;
    }
  }

  closeDatabase(db);
});

test("revert restores section body and status and is one-shot", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);
  const before = getSection(db, "brs", "exec-summary");
  const action = insertProposedAction(db, {
    payload: {
      documentId: "brs",
      paragraph: "The programme links business outcomes to architecture evidence before sign-off.",
      sectionId: "exec-summary",
      status: "AI-generated",
    },
    projectId,
    rationale: "Revert test.",
    sessionId: String(
      createChatSession(db, {
        documentId: "brs",
        projectId,
        sectionId: "exec-summary",
        stageKey: "business",
        title: "Revert session",
      }).id,
    ),
    title: "Append for revert",
    type: "append_section_paragraph",
  });

  assert.throws(() => revertAppliedAction(db, action.id), /Only applied actions/);

  const applied = applyProposedAction(db, action.id, "Functional Analyst");
  assert.ok((applied.updatedSection?.body.length ?? 0) > before.body.length, "apply added a paragraph");

  const reverted = revertAppliedAction(db, applied.action.id, "Business Lead");
  assert.deepEqual(reverted.updatedSection.body, before.body, "body restored to pre-apply snapshot");
  assert.equal(reverted.updatedSection.status, before.status, "status restored");
  assert.equal(reverted.action.payload.reverted?.byRole, "Business Lead");
  assert.ok(
    listAuditEvents(db, projectId).some((event) => event.action === "chat.action.reverted"),
    "revert is audited",
  );
  assert.throws(() => revertAppliedAction(db, applied.action.id), /already been reverted/);

  closeDatabase(db);
});

test("prose prompts mentioning use case or flow no longer trigger diagram proposals", () => {
  const db = tempDb();
  const context = {
    activeStage: "business",
    currentDocumentId: "brs",
    opco: "Zambia",
    projectId: "default-project",
    selectedSectionId: "exec-summary",
    summary: { sectionTitle: "Executive Summary" },
  } as unknown as ChatContext;

  const prose = buildDeterministicAssistantResult(
    "Rewrite the Executive Summary covering the CDR use case, the retrieval flow, and the actors involved.",
    context,
    db,
  );
  assert.equal(prose.action.type, "replace_section_body", "prose intent stays prose");
  assert.equal(prose.action.payload.visualDrafts?.length ?? 0, 0);

  const visual = buildDeterministicAssistantResult(
    "Add a mermaid diagram of the usage retrieval flow.",
    context,
    db,
  );
  assert.equal(visual.action.type, "add_section_visuals", "explicit diagram requests still work");
  assert.equal(visual.action.payload.visualDrafts?.[0].kind, "mermaid");

  closeDatabase(db);
});

test("parseAssistantAnswer survives concatenated JSON objects and keeps the richest answer", () => {
  const thinking = JSON.stringify({
    assistantMessage: "I will validate the draft before returning.",
    bddDrafts: [],
    citations: [],
    confidence: 0.7,
    documentDraft: ["", ""],
    visualDrafts: [],
  });
  const real = JSON.stringify({
    assistantMessage: "Architecture context drafted.",
    bddDrafts: [],
    citations: ["TOGAF Standard"],
    confidence: 0.86,
    documentDraft: ["The service sits behind the MTN API gateway and fronts DAAS."],
    visualDrafts: [],
  });

  const parsed = parseAssistantAnswer(`${thinking}${real}`);
  assert.ok(parsed, "concatenated objects parse");
  assert.equal(parsed?.assistantMessage, "Architecture context drafted.");
  assert.equal(parsed?.documentDraft.length, 1);
  assert.equal(parsed?.confidence, 0.86);

  const reversed = parseAssistantAnswer(`${real}\n${thinking}`);
  assert.equal(
    reversed?.documentDraft[0],
    "The service sits behind the MTN API gateway and fronts DAAS.",
    "the richer answer wins regardless of order",
  );

  const single = parseAssistantAnswer(real);
  assert.equal(single?.assistantMessage, "Architecture context drafted.", "single objects still parse");

  closeDatabase(tempDb());
});

test("BRS completeness flags missing success definition and BR-IDs; coverage tracks BRS-to-FRS", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);

  // Vague objectives without measurable targets -> critical gap.
  patchSection(db, "brs", "objectives", ["Improve customer experience and grow revenue."], "Business Owner");
  // Requirements without BR-IDs -> critical gap (coverage cannot be traced).
  patchSection(db, "brs", "requirements", ["The platform must expose usage data to consumers."], "Business Owner");

  const incomplete = checkBrsCompleteness(db, projectId);
  assert.equal(incomplete.complete, false);
  assert.ok(
    incomplete.gaps.some((gap) => gap.sectionId === "objectives" && gap.severity === "critical"),
    "unmeasurable objectives are a critical gap",
  );
  assert.ok(
    incomplete.gaps.some((gap) => gap.sectionId === "requirements" && /BR-ID/i.test(gap.hint)),
    "missing BR-IDs are flagged with a hint",
  );

  // Coverage with no BR-IDs returns a guidance note, not rows.
  const noItems = checkBrsFrsCoverage(db, projectId);
  assert.equal(noItems.totalBrs, 0);
  assert.ok(noItems.note, "guidance note when BR items are not itemised");

  // Fix the BRS: measurable objectives + itemised BR requirements.
  patchSection(
    db,
    "brs",
    "objectives",
    ["Achieve 99.95% availability within 3 months of launch and reduce manual requests by 80%."],
    "Business Owner",
  );
  patchSection(
    db,
    "brs",
    "requirements",
    [
      "BR-001: Consumers can retrieve subscriber usage records through a governed API.",
      "BR-002: Usage retrieval supports CDR trends for analytics.",
      "BR-003: Usage data access is auditable per request.",
    ],
    "Business Owner",
  );
  const completeNow = checkBrsCompleteness(db, projectId);
  assert.ok(
    !completeNow.gaps.some((gap) => gap.sectionId === "objectives" || gap.sectionId === "requirements"),
    "objectives and requirements gaps clear once measurable and itemised",
  );

  // FRS covers BR-001 and BR-002 but not BR-003 -> BR-003 is a red descope candidate.
  patchSection(
    db,
    "frs",
    "functional-reqs",
    [
      "FR-001: The service shall expose GET /usage for subscriber usage retrieval (covers BR-001).",
      "FR-002: The service shall return TRENDS aggregates for analytics (covers BR-2).",
    ],
    "Functional Analyst",
  );
  const coverage = checkBrsFrsCoverage(db, projectId);
  assert.equal(coverage.totalBrs, 3);
  assert.deepEqual(coverage.uncovered, ["BR-003"]);
  const br2 = coverage.coverage.find((row) => row.brId === "BR-002");
  assert.equal(br2?.status, "covered", "BR-2 in FRS matches BR-002 (zero-padding insensitive)");

  closeDatabase(db);
});

test("incidental section-title mentions do not retarget the chat context", () => {
  const db = tempDb();
  const context = buildChatContext(db, {
    activeStage: "business",
    currentDocumentId: "frs",
    projectId: "default-project",
    selectedSectionId: "functional-reqs",
  });
  const kept = retargetChatContextForPrompt(
    db,
    "Check whether all BRS business requirements are covered by this FRS and append what is missing.",
    context,
  );
  assert.equal(kept.currentDocumentId, "frs", "incidental mention keeps the FRS target");
  assert.equal(kept.selectedSectionId, "functional-reqs");

  const explicit = retargetChatContextForPrompt(
    db,
    "Update the business requirements section with the latest scope.",
    context,
  );
  assert.equal(explicit.selectedSectionId, "requirements", "explicit '<title> section' still retargets");

  closeDatabase(db);
});

test("new projects start with an empty QA workbench; demo seeds stay in the default workspace", () => {
  const dbPath = path.join(os.tmpdir(), `workbench-qaseed-${crypto.randomUUID()}.sqlite`);
  let db = createDatabase(`file:${dbPath}`);

  const fresh = createProject(db, "Clean QA Project");
  const freshQa = getQaWorkbench(db, String(fresh.id));
  assert.equal(freshQa.scenarios.length, 0, "no demo scenarios");
  assert.equal(freshQa.testCases.length, 0, "no demo test cases");
  assert.equal(freshQa.defects.length, 0, "no demo defects (bundle parity noise)");

  const defaultQa = getQaWorkbench(db, "default-project");
  assert.ok(defaultQa.testCases.length > 0, "default demo workspace keeps its seeds");

  // Reopening the database (boot reconcile) must not resurrect demo seeds.
  const freshId = String(fresh.id);
  closeDatabase(db);
  db = createDatabase(`file:${dbPath}`);
  assert.equal(getQaWorkbench(db, freshId).testCases.length, 0, "boot reconcile leaves new projects clean");

  // Precise seed purge: clearing removes only seed rows, not real artifacts.
  reconcileSeedQaArtifacts(db, freshId);
  assert.ok(getQaWorkbench(db, freshId).testCases.length > 0, "explicit reseed works");
  const real = createQaTestCase(db, freshId, {
    description: "Real case",
    priority: "High",
    title: "Real usage retrieval case",
  } as never);
  clearSeedQaArtifacts(db, freshId);
  const afterClear = getQaWorkbench(db, freshId);
  assert.equal(afterClear.testCases.length, 1, "real test case survives seed purge");
  assert.equal(afterClear.testCases[0].id, real.id);
  assert.equal(afterClear.defects.length, 0, "seeded defect removed by purge");

  closeDatabase(db);
  fs.rmSync(dbPath, { force: true });
});

test("deleteProject cascades all project data and protects reserved scopes", () => {
  const db = tempDb();
  const project = createProject(db, "Disposable Project");
  const projectId = String(project.id);
  assert.ok(
    (db.prepare("select count(*) c from documents where project_id = ?").get(projectId) as { c: number }).c > 0,
  );

  const result = deleteProject(db, projectId);
  assert.equal(result.deleted, true);
  assert.equal(result.name, "Disposable Project");
  assert.throws(() => getProject(db, projectId), /not found/i);
  for (const table of ["documents", "proposed_actions", "chat_sessions", "audit_events", "test_scenarios"]) {
    const row = db.prepare(`select count(*) c from ${table} where project_id = ?`).get(projectId) as { c: number };
    assert.equal(row.c, 0, `${table} rows cascade away`);
  }
  assert.ok(
    listAuditEvents(db, getDefaultProjectId(db)).some((event) => event.action === "project.deleted"),
    "deletion is audited in the default workspace",
  );

  assert.throws(() => deleteProject(db, getDefaultProjectId(db)), /default/i);
  assert.throws(() => deleteProject(db, GLOBAL_STANDARDS_SCOPE_ID), /standards/i);
  assert.throws(() => deleteProject(db, "no-such-project"), /not found/i);

  closeDatabase(db);
});

test("advice-only structured answers are detected so no proposal is created", () => {
  const advice = {
    assistantMessage: "Two critical gaps: objectives lack targets; requirements need BR-IDs.",
    bddDrafts: [],
    citations: ["Business Requirements Specification"],
    confidence: 0.9,
    documentDraft: [],
    visualDrafts: [],
  };
  const parsedAdvice = parseAssistantAnswer(JSON.stringify(advice));
  assert.ok(parsedAdvice);
  assert.equal(isAdviceOnlyAnswer(parsedAdvice), true);

  const whitespaceOnly = parseAssistantAnswer(
    JSON.stringify({ ...advice, documentDraft: ["   ", ""] }),
  );
  assert.ok(whitespaceOnly);
  assert.equal(isAdviceOnlyAnswer(whitespaceOnly), true, "whitespace drafts count as advice-only");

  const withDraft = parseAssistantAnswer(
    JSON.stringify({ ...advice, documentDraft: ["The service exposes governed usage retrieval."] }),
  );
  assert.ok(withDraft);
  assert.equal(isAdviceOnlyAnswer(withDraft), false);

  const withVisuals = parseAssistantAnswer(
    JSON.stringify({
      ...advice,
      visualDrafts: [
        { altText: "flow", kind: "mermaid", placement: "after-section", sourceText: "flowchart TD", title: "Flow" },
      ],
    }),
  );
  assert.ok(withVisuals);
  assert.equal(isAdviceOnlyAnswer(withVisuals), false);
});

test("agent runs persist tool steps in order and expose them via listAgentRuns", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);

  const run = createAgentRun(db, { projectId, prompt: "Draft the architecture context", sessionId: "session-1" });
  const first = recordAgentStep(db, run.id, {
    kind: "tool",
    label: "Reading a section",
    name: "read_section",
    status: "ok",
  });
  const second = recordAgentStep(db, run.id, {
    detail: '"eTOM"',
    kind: "tool",
    label: "Searching reference materials",
    name: "search_references",
    status: "ok",
  });
  recordAgentStep(db, run.id, {
    kind: "tool",
    label: "Self-checking the draft",
    name: "validate_document_draft",
    status: "error",
  });
  assert.equal(first.ordinal, 1);
  assert.equal(second.ordinal, 2);
  completeAgentRun(db, run.id, { messageId: "message-1", source: "model", status: "completed" });

  const runs = listAgentRuns(db, projectId);
  const stored = runs.find((item) => item.id === run.id);
  assert.ok(stored, "run is listed");
  assert.equal(stored?.status, "completed");
  assert.equal(stored?.source, "model");
  assert.equal(stored?.messageId, "message-1");
  assert.equal(stored?.stepCount, 3);
  assert.deepEqual(
    stored?.steps.map((step) => step.name),
    ["read_section", "search_references", "validate_document_draft"],
    "steps preserve call order",
  );
  assert.equal(stored?.steps[1].detail, '"eTOM"');
  assert.equal(stored?.steps[2].status, "error");

  closeDatabase(db);
});

test("deleting a project cascades its agent runs and steps", () => {
  const db = tempDb();
  const project = createProject(db, "Run Cascade Project");
  const projectId = String(project.id);
  const run = createAgentRun(db, { projectId, prompt: "x" });
  recordAgentStep(db, run.id, { kind: "tool", label: "Reading a section", name: "read_section", status: "ok" });

  deleteProject(db, projectId);
  assert.equal(
    (db.prepare("select count(*) c from agent_runs where project_id = ?").get(projectId) as { c: number }).c,
    0,
  );
  assert.equal(
    (db.prepare("select count(*) c from agent_steps where run_id = ?").get(run.id) as { c: number }).c,
    0,
    "steps cascade with the run",
  );
  closeDatabase(db);
});

test("monitors compute deterministic findings and reconcile across scans", () => {
  const db = tempDb();
  const projectId = getDefaultProjectId(db);

  // Uncovered BR (BR-002 not in FRS) + missing QA coverage are real signals.
  patchSection(db, "brs", "requirements", [
    "BR-001: Consumers retrieve usage via a governed API.",
    "BR-002: Customers receive a monthly usage statement export.",
  ], "Business Owner");
  patchSection(db, "frs", "functional-reqs", [
    "FR-001: Expose GET /usage for retrieval (covers BR-001).",
  ], "Functional Analyst");

  const prev = process.env.MONITOR_STALE_ACTION_HOURS;
  process.env.MONITOR_STALE_ACTION_HOURS = "0"; // make any pending draft instantly stale
  try {
    const session = createChatSession(db, {
      documentId: "brs",
      projectId,
      sectionId: "exec-summary",
      stageKey: "business",
      title: "Stale session",
    });
    insertProposedAction(db, {
      payload: { documentId: "brs", paragraph: "Draft awaiting review.", sectionId: "exec-summary" },
      projectId,
      rationale: "Stale draft test.",
      sessionId: String(session.id),
      title: "Stale draft",
      type: "append_section_paragraph",
    });

    const findings = computeProjectFindings(db, projectId);
    const types = new Set(findings.map((finding) => finding.type));
    assert.ok(types.has("uncovered_br"), "uncovered BR is flagged");
    assert.ok(types.has("stale_pending_action"), "stale pending draft is flagged");
    const uncovered = findings.find((finding) => finding.type === "uncovered_br");
    assert.match(uncovered?.detail ?? "", /BR-002/);
    assert.equal(uncovered?.stageKey, "business");
    assert.ok(uncovered?.suggestedPrompt, "coverage finding carries a suggested fix prompt");

    // First scan creates findings (returns the new ones); a second identical scan creates none.
    const created = runProjectMonitorScan(db, projectId);
    assert.ok(created.length > 0, "first scan creates findings");
    assert.equal(runProjectMonitorScan(db, projectId).length, 0, "re-scan does not duplicate");
    const open = listMonitorFindings(db, projectId);
    assert.ok(open.some((finding) => finding.type === "uncovered_br"));

    // Dismissed findings stay hidden until resolved-and-recurring.
    const target = open.find((finding) => finding.type === "uncovered_br")!;
    dismissMonitorFinding(db, target.key);
    assert.ok(!listMonitorFindings(db, projectId).some((finding) => finding.key === target.key));

    // Resolve the coverage gap → the finding is removed on the next scan.
    patchSection(db, "frs", "functional-reqs", [
      "FR-001: Expose GET /usage for retrieval (covers BR-001).",
      "FR-002: Provide a monthly statement export (covers BR-002).",
    ], "Functional Analyst");
    runProjectMonitorScan(db, projectId);
    assert.ok(
      !listProjectFindingRows(db, projectId).some((finding) => finding.type === "uncovered_br"),
      "resolved coverage gap is cleared, even if previously dismissed",
    );
  } finally {
    if (prev === undefined) {
      delete process.env.MONITOR_STALE_ACTION_HOURS;
    } else {
      process.env.MONITOR_STALE_ACTION_HOURS = prev;
    }
  }

  closeDatabase(db);
});

test("deleting a project cascades its monitor findings", () => {
  const db = tempDb();
  const project = createProject(db, "Monitored Project");
  const projectId = String(project.id);
  insertMonitorFinding(
    db,
    { key: `${projectId}:traceability_blocker:traceability`, projectId, severity: "info", title: "x", type: "traceability_blocker" },
    new Date().toISOString(),
  );
  deleteProject(db, projectId);
  assert.equal(
    (db.prepare("select count(*) c from monitor_findings where project_id = ?").get(projectId) as { c: number }).c,
    0,
  );
  closeDatabase(db);
});

test("BDD titles are generated clean: no BDD/requirement-id prefixes duplicating the chip", () => {
  // The canonical cleaner handles every legacy prefix pattern.
  assert.equal(
    cleanScenarioTitle("BDD: FR-002: Bundle purchase — happy path", "FR-002"),
    "Bundle purchase — happy path",
  );
  assert.equal(cleanScenarioTitle("FR-001 Balance enquiry journey", "FR-001"), "Balance enquiry journey");
  assert.equal(cleanScenarioTitle("TC-FR-001: Balance enquiry success"), "Balance enquiry success");
  assert.equal(cleanScenarioTitle("bdd - br-003 monthly export behaviour", "BR-003"), "Monthly export behaviour");
  assert.equal(cleanScenarioTitle("Already clean behaviour"), "Already clean behaviour");
  assert.equal(cleanScenarioTitle("FR-001", "FR-001"), "FR-001", "id-only titles fall back to the raw value");

  // Generated BDD coverage produces clean titles end to end. Seeded demo cases
  // are untouched here (display-side normalisation covers them in the UI), so
  // assert only on cases this generation run created or retitled.
  const db = tempDb();
  const projectId = getDefaultProjectId(db);
  const before = new Map(getQaWorkbench(db, projectId).testCases.map((testCase) => [testCase.id, testCase.title]));
  const qa = generateBddFromRequirements(db, projectId, "QA Lead");
  const touched = qa.testCases.filter((testCase) => before.get(testCase.id) !== testCase.title);
  assert.ok(touched.length > 0, "BDD generation created or retitled cases");
  for (const testCase of touched) {
    assert.doesNotMatch(testCase.title, /^bdd\b/i, `"${testCase.title}" must not start with BDD`);
    assert.doesNotMatch(testCase.title, /^(?:tc[- ]?)?(?:fr|br|req)[- ]?\d/i, `"${testCase.title}" must not start with a requirement id`);
  }
  closeDatabase(db);
});
