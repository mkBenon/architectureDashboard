import Database from "better-sqlite3";
import { applyHarnessChangeSet } from "./harness/changeset.js";
import { getTemplateContext, getTemplate } from "./template-library.js";
import { listCriterionRecords, listRequirementRecords } from "./requirements-store.js";
import { getActiveStandardsPolicy } from "./standards-policies.js";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { documentsSeed, projectSeed } from "./seed.js";
import { publishWorkbenchEvent } from "./events.js";
import { evaluateAgentActionPolicy, getAutonomyLevel } from "./agent/policy.js";
import { BMAD_REFERENCE_MATERIALS } from "../src/bmadCatalog.js";
import { getRequestActor } from "./request-context.js";
import {
  assertDocumentReadyText,
  markPayloadDocumentReadiness,
} from "./document-readiness.js";
import {
  buildStageInterviewProgress,
  getInterviewFieldsForTarget,
} from "./stage-interview.js";
import type {
  ActionStatus,
  AgentKind,
  AgentRoutingDecision,
  StageAgentRole,
  BddDraft,
  ChatContext,
  DocumentSeed,
  ProposedAction,
  ProposedActionPayload,
  ProjectIntakeEvent,
  ReferenceAccessLevel,
  ReferenceMaterial,
  SectionStatus,
  StageInterviewAnswer,
  StageInterviewProgress,
  SectionVisual,
  SectionVisualAdoSyncStatus,
  SectionVisualDraft,
  SectionVisualKind,
  SectionVisualPlacement,
  SectionVisualRenderStatus,
  SectionVersion,
  StandardsDocument,
  StandardsDocumentCategory,
  StageKey,
  TraceabilityLink,
  UploadIndexingStatus,
  WebhookDecision,
  WebhookEvent,
  WebhookEventStatus,
} from "./types.js";
import { DEFAULT_OPCO } from "./types.js";

type JsonValue = unknown;

export type WorkbenchDb = Database.Database & {
  path: string;
};

export const GLOBAL_STANDARDS_SCOPE_ID = "global-standards";

export type WorkbenchDocument = Omit<DocumentSeed, "sections"> & {
  sections: Array<{
    badges: string[];
    body: string[];
    id: string;
    revision: number;
    sync?: SectionSyncMetadata;
    status: SectionStatus;
    title: string;
    visuals: SectionVisual[];
  }>;
};

export type SectionSyncMetadata = {
  approvedRevision?: number;
  adoPageId?: string;
  adoPageRestUrl?: string;
  adoPageWebUrl?: string;
  adoWikiPagePath?: string;
  approvedAt?: string;
  approvedBy?: string;
  etag?: string;
  lastPushedAt?: string;
  remoteUrl?: string;
  syncStatus: "not posted" | "posted" | "post failed" | "remote updated" | "local changes";
};

export type AdoRemoteRef = {
  adoId?: string;
  etag?: string;
  kind:
    | "project"
    | "wiki"
    | "wiki_page"
    | "work_item"
    | "test_plan"
    | "test_suite"
    | "test_case"
    | "test_run"
    | "bug"
    | "wiki_attachment"
    | "work_item_attachment";
  lastSyncedAt?: string;
  localId?: string;
  localType?: string;
  name?: string;
  path?: string;
  restUrl?: string;
  status?: string;
  webUrl?: string;
};

export type QaScenario = {
  bddFeature: string;
  bddRule: string;
  bddTags: string[];
  coverageStatus: "covered" | "missing" | "blocked";
  description: string;
  id: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  requirementId: string;
  title: string;
};

export type QaTestStep = {
  action: string;
  expectedResult: string;
  id: string;
  order: number;
};

export type QaTestDataSet = {
  classification: "Synthetic" | "Masked" | "Production-like";
  data: Record<string, unknown>;
  id: string;
  name: string;
  testCaseId: string;
};

export type QaTestRun = {
  caseRevision: number;
  actualResult: string;
  createdAt: string;
  durationMs?: number;
  environment: string;
  evidenceId?: string;
  id: string;
  projectId: string;
  status: "not run" | "passed" | "failed" | "blocked";
  testCaseId: string;
};

export type QaTestEvidence = {
  adoAttachmentUrl?: string;
  adoWebUrl?: string;
  createdAt: string;
  evidenceType: "image" | "file" | "api-run" | "ado-link" | "note";
  fileSize?: number;
  fileName: string;
  id: string;
  localPath?: string;
  mimeType?: string;
  notes: string;
  runId?: string;
  thumbnailPath?: string;
  testCaseId: string;
};

export type QaDefect = {
  owner?: string;
  notes?: string;
  resolution?: string;
  retestRunId?: string;
  adoBugId?: string;
  adoBugWebUrl?: string;
  createdAt: string;
  id: string;
  severity: "Low" | "Medium" | "High" | "Critical";
  status: "open" | "triaged" | "fixed" | "retested" | "closed" | "risk accepted";
  testCaseId: string;
  title: string;
  updatedAt: string;
};

export type QaAutomationType = "functional" | "api" | "performance" | "load";
export type QaAutomationTarget = "frontend" | "backend" | "api-contract";
export type QaAutomationStatus = "draft" | "ready" | "running" | "passed" | "failed" | "blocked";

export type QaAutomationSpec = {
  createdAt: string;
  enabled: boolean;
  environment: string;
  id: string;
  metadata: Record<string, unknown>;
  projectId: string;
  requirementId?: string;
  specPath?: string;
  target: QaAutomationTarget;
  testCaseId?: string;
  title: string;
  type: QaAutomationType;
  updatedAt: string;
};

export type QaAutomationRun = {
  createdAt: string;
  durationMs?: number;
  error?: string;
  failed: number;
  finishedAt?: string;
  id: string;
  jsonReportPath?: string;
  passed: number;
  projectId: string;
  reportPath?: string;
  skipped: number;
  specId?: string;
  startedAt: string;
  status: QaAutomationStatus;
  stderr?: string;
  stdout?: string;
  tracePath?: string;
};

export type QaAutomationMetric = {
  browser?: string;
  createdAt: string;
  id: string;
  journeyName?: string;
  metricName: string;
  metricValue: number;
  projectId: string;
  runId: string;
  specId?: string;
  target?: string;
  unit: string;
};

export type QaPlaywrightWorkbench = {
  metrics: QaAutomationMetric[];
  runs: QaAutomationRun[];
  specs: QaAutomationSpec[];
  warning: string;
};

export type QaTestCase = {
  acceptanceCriterionId?: string;
  sourceVersion?: string;
  revision: number;
  adoTestCaseId?: string;
  adoTestCaseWebUrl?: string;
  bddGiven: string;
  bddStatus: "draft" | "ready" | "approved";
  bddTags: string[];
  bddThen: string;
  bddWhen: string;
  dataSets: QaTestDataSet[];
  defects: QaDefect[];
  evidence: QaTestEvidence[];
  expectedResult: string;
  id: string;
  preconditions: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  requirementId: string;
  runs: QaTestRun[];
  scenarioId: string;
  status: "draft" | "ready" | "passed" | "failed" | "blocked";
  steps: QaTestStep[];
  title: string;
};

export type QaCoverageRow = {
  acceptanceCriterionId?: string;
  acceptanceCriterionKey?: string;
  sourceStale?: boolean;
  sourceApproved?: boolean;
  acceptanceCriteria: string;
  apiEvidenceStatus: "covered" | "missing" | "risk accepted" | "not linked";
  coverageStatus: "covered" | "missing" | "blocked";
  defectStatus: "clear" | "open" | "risk accepted";
  requirementId: string;
  requirementTitle: string;
  scenarioCount: number;
  testCaseCount: number;
};

export type QaWorkbench = {
  criteria: ReturnType<typeof listCriterionRecords>;
  coverageRows: QaCoverageRow[];
  defects: QaDefect[];
  evidence: QaTestEvidence[];
  gate: GateValidation;
  gateResults: Array<Record<string, unknown>>;
  scenarios: QaScenario[];
  testCases: QaTestCase[];
  testDataSets: QaTestDataSet[];
  testRuns: QaTestRun[];
  playwright: QaPlaywrightWorkbench;
};

export type GateValidation = {
  pass: boolean;
  reasons: string[];
};

export type WorkbenchSnapshot = {
  auditEvents: Array<Record<string, unknown>>;
  chatSessions: Array<Record<string, unknown>>;
  documents: WorkbenchDocument[];
  governedActions: ProposedAction[];
  interviewProgress: StageInterviewProgress[];
  pendingActions: ProposedAction[];
  project: Record<string, unknown>;
  qa: QaWorkbench;
  referenceMaterials: ReferenceMaterial[];
  remoteRefs: ReturnType<typeof groupAdoRemoteRefs>;
  sectionReferences: Array<Record<string, unknown>>;
  standardsDocuments: StandardsDocument[];
  sectionVersions: SectionVersion[];
  traceabilityMap: ReturnType<typeof getTraceabilityMap>;
  uploads: Array<Record<string, unknown>>;
  webhookEvents: WebhookEvent[];
};

const referenceMaterialSeed = [
  ...BMAD_REFERENCE_MATERIALS,
  {
    accessLevel: "public",
    documentType: "BRS",
    id: "tmf-etom",
    owner: "Architecture Governance",
    sectionTags: ["etom", "process", "business requirements", "scope", "business process"],
    source: "TM Forum",
    stage: "business",
    title: "Business Process Framework (eTOM)",
    type: "Process framework",
    url: "https://www.tmforum.org/oda/process-framework-etom/",
  },
  {
    accessLevel: "public",
    documentType: "FRS",
    id: "tmf-sid",
    owner: "Architecture Governance",
    sectionTags: ["sid", "information", "data", "entities", "information requirements"],
    source: "TM Forum",
    stage: "business",
    title: "Information Framework (SID)",
    type: "Information model",
    url: "https://www.tmforum.org/oda/information-systems/information-framework-sid/",
  },
  {
    accessLevel: "public",
    documentType: "API Contracts",
    id: "tmf-open-apis",
    owner: "FA Lead",
    sectionTags: ["api", "contract", "test", "open api", "acceptance criteria"],
    source: "TM Forum",
    stage: "business",
    title: "TM Forum Open APIs",
    type: "API standards",
    url: "https://www.tmforum.org/oda/open-apis/",
  },
  {
    accessLevel: "public",
    documentType: "HLA",
    id: "togaf-standard",
    owner: "Architecture Lead",
    sectionTags: ["togaf", "architecture", "hla", "viewpoint", "governance", "adm"],
    source: "The Open Group",
    stage: "hla",
    title: "TOGAF Standard",
    type: "Architecture method",
    url: "https://www.opengroup.org/togaf",
  },
  {
    accessLevel: "public",
    documentType: "BRS",
    id: "iiba-babok",
    owner: "FA Lead",
    sectionTags: ["brs", "business analysis", "elicitation", "requirements", "stakeholders"],
    source: "IIBA",
    stage: "business",
    title: "BABOK Guide and Business Analysis Standard",
    type: "Business analysis guidance",
    url: "https://www.iiba.org/standards-and-resources/babok/",
  },
  {
    accessLevel: "public",
    documentType: "FRS",
    id: "iso-29148",
    owner: "FA Lead",
    sectionTags: ["frs", "functional requirements", "requirements engineering", "quality"],
    source: "ISO / IEC / IEEE",
    stage: "business",
    title: "ISO/IEC/IEEE 29148 Requirements Engineering",
    type: "Requirements standard",
    url: "https://www.iso.org/standard/72089.html",
  },
  {
    accessLevel: "public",
    documentType: "QA",
    id: "ado-test-plans",
    owner: "QA Lead",
    sectionTags: ["qa", "test plan", "test case", "test suite", "ado", "evidence"],
    source: "Microsoft Learn",
    stage: "quality",
    title: "Azure DevOps Test Plans REST API",
    type: "Test management integration",
    url: "https://learn.microsoft.com/en-us/rest/api/azure/devops/testplan/",
  },
  {
    accessLevel: "public",
    documentType: "QA",
    id: "istqb-test-process",
    owner: "QA Lead",
    sectionTags: ["qa", "test strategy", "test design", "test execution", "defects", "closure"],
    source: "ISTQB",
    stage: "quality",
    title: "ISTQB Test Process Guidance",
    type: "Quality assurance reference",
    url: "https://www.istqb.org/certifications/certified-tester-foundation-level",
  },
  {
    accessLevel: "public",
    documentType: "All",
    id: "ado-wiki-traceability",
    owner: "Delivery Governance",
    sectionTags: ["ado", "wiki", "traceability", "work item", "publish"],
    source: "Microsoft Learn",
    stage: "all",
    title: "Azure DevOps Wiki and Work Item Traceability",
    type: "System of record guidance",
    url: "https://learn.microsoft.com/en-us/azure/devops/cross-service/end-to-end-traceability",
  },
  {
    accessLevel: "internal",
    documentType: "BRS",
    id: "mtn-brs-template",
    owner: "Business Governance",
    sectionTags: ["mtn", "brs", "template", "approval", "business requirements"],
    source: "MTN Zambia",
    stage: "business",
    title: "MTN BRS Template Placeholder",
    type: "Internal template",
    url: "ado://wiki/Business/BRS-template",
  },
  {
    accessLevel: "internal",
    documentType: "FRS",
    id: "mtn-frs-template",
    owner: "FA Lead",
    sectionTags: ["mtn", "frs", "template", "functional requirements", "acceptance criteria"],
    source: "MTN Zambia",
    stage: "business",
    title: "MTN FRS Template Placeholder",
    type: "Internal template",
    url: "ado://wiki/Business/FRS-template",
  },
] satisfies Array<Omit<ReferenceMaterial, "lastVerifiedAt">>;

const traceabilitySeed = [
  {
    fromLabel: "REQ-001 Balance enquiry",
    fromType: "Requirement",
    id: "trace-req-001-etom",
    status: "complete",
    toLabel: "eTOM Customer Information Management",
    toType: "eTOM",
  },
  {
    fromLabel: "REQ-002 Bundle purchase",
    fromType: "Requirement",
    id: "trace-req-002-sid",
    status: "complete",
    toLabel: "SID Product Offering / Customer Order",
    toType: "SID",
  },
  {
    fromLabel: "FR-002 Buy bundle",
    fromType: "FRS requirement",
    id: "trace-fr-002-api",
    status: "blocked",
    toLabel: "Customer Order API contract tests",
    toType: "API Contract",
  },
  {
    fromLabel: "FR-001 Balance retrieval",
    fromType: "FRS requirement",
    id: "trace-fr-001-test-case",
    status: "complete",
    toLabel: "TC-FR-001 Balance enquiry success",
    toType: "QA Test Case",
  },
  {
    fromLabel: "FR-002 Bundle purchase",
    fromType: "FRS requirement",
    id: "trace-fr-002-test-case",
    status: "blocked",
    toLabel: "TC-FR-002 Bundle purchase contract evidence",
    toType: "QA Test Case",
  },
  {
    fromLabel: "BRS Scope",
    fromType: "BRS section",
    id: "trace-brs-scope-hla",
    status: "missing",
    toLabel: "HLA Business Architecture view",
    toType: "Architecture View",
  },
] satisfies Array<Omit<TraceabilityLink, "projectId">>;

const standardsDocumentSeeds = documentsSeed.filter((document) => document.stageKey === "standards");
const projectDocumentSeeds = documentsSeed.filter((document) => document.stageKey !== "standards");

export function createDatabase(databaseUrl = process.env.DATABASE_URL ?? "file:./data/workbench.sqlite") {
  const databasePath = resolveDatabasePath(databaseUrl);
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new Database(databasePath) as WorkbenchDb;
  db.path = databasePath;
  db.pragma("foreign_keys = ON");
  try {
    // API and worker can start together. Acquire the write lock before reading
    // migration/seed state so another initializer cannot invalidate that snapshot.
    db.transaction(() => {
      migrate(db);
      seedDefaultProject(db);
      ensureGlobalStandardsBaseline(db);
      reconcileSeedDocuments(db);
      reconcileSeedReferenceMetadata(db);
      reconcileSeedQaArtifacts(db);
    }).immediate();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function closeDatabase(db: WorkbenchDb) {
  db.close();
}

export function getDefaultProjectId(db: WorkbenchDb) {
  const row = db.prepare("select id from projects where id <> ? order by created_at limit 1").get(
    GLOBAL_STANDARDS_SCOPE_ID,
  ) as
    | { id: string }
    | undefined;
  return row?.id ?? projectSeed.id;
}

export function logicalArtifactId(id: string) {
  const marker = "::";
  const index = id.lastIndexOf(marker);
  return index >= 0 ? id.slice(index + marker.length) : id;
}

function scopedProjectArtifactId(projectId: string, id: string) {
  if (projectId === projectSeed.id || projectId === GLOBAL_STANDARDS_SCOPE_ID || id.includes("::")) {
    if (id.includes("::") && !id.startsWith(`${projectId}::`)) {
      throw new HttpError(400, "Artifact ID does not belong to the active project.");
    }
    return id;
  }
  return `${projectId}::${id}`;
}

function seedDocumentIdForProject(projectId: string, documentId: string) {
  return scopedProjectArtifactId(projectId, documentId);
}

function scopedProjectIdsWithGlobalStandards(projectId: string) {
  return projectId === GLOBAL_STANDARDS_SCOPE_ID ? [GLOBAL_STANDARDS_SCOPE_ID] : [projectId, GLOBAL_STANDARDS_SCOPE_ID];
}

export function listProjects(db: WorkbenchDb) {
  return db
    .prepare(
      `select id, name, current_role, ado_org_url, ado_project_reference, ado_project_id,
              ado_project_name, ado_project_rest_url, ado_project_web_url, wiki_id, wiki_name,
              wiki_rest_url, wiki_web_url, last_ado_sync_at, sync_status, created_at, updated_at
       from projects
       where id <> ?
       order by updated_at desc, created_at desc`,
    )
    .all(GLOBAL_STANDARDS_SCOPE_ID) as Array<Record<string, unknown>>;
}

export function createProject(db: WorkbenchDb, name: string, mode: "blank" | "demo" = "blank") {
  const now = new Date().toISOString();
  const id = randomUUID();
  const insert = db.prepare(
    `insert into projects (id, name, current_role, created_at, updated_at)
     values (?, ?, ?, ?, ?)`,
  );
  const tx = db.transaction(() => {
    insert.run(id, name.trim() || "New Architecture Workbench Project", "Functional Analyst", now, now);
    const seeds = mode === "demo" ? projectDocumentSeeds : projectDocumentSeeds.map((document) => ({
      ...document,
      comments: [],
      traceability: [],
      qualityChecks: document.qualityChecks.map((check) => ({ ...check, state: "open" as const })),
      sections: document.sections.map((section) => ({ ...section, body: [], badges: [], status: "Draft" as const })),
    }));
    insertSeedDocuments(db, id, seeds, now);
    if (mode === "demo") insertSeedTraceabilityLinks(db, id);
    // New projects start with an empty QA workbench; demo QA artifacts (bundle
    // purchase scenarios, the seeded parity defect) belong to the default demo
    // workspace only. "Generate from FRS" builds the real coverage.
    createAuditEvent(db, {
      action: "project.created",
      actorRole: "Functional Analyst",
      details: { name },
      projectId: id,
      targetId: id,
      targetType: "project",
    });
  });
  tx();
  return getProject(db, id);
}

export function createOrUpdateProjectFromAdoIntake(
  db: WorkbenchDb,
  input: ProjectIntakeEvent,
): { created: boolean; project: Record<string, unknown> } {
  const existing = findProjectByAdoMetadata(db, {
    adoProjectId: input.adoProjectId,
    adoProjectName: input.adoProjectName,
    adoProjectRestUrl: input.adoProjectRestUrl,
    adoProjectWebUrl: input.adoProjectWebUrl,
  });
  const now = new Date().toISOString();
  const project = existing ?? createProject(db, input.adoProjectName || "New Architecture Workbench Project");
  const projectId = String(project.id);

  setProjectAdoMetadata(db, projectId, {
    adoOrgUrl: input.adoOrgUrl,
    adoProjectId: input.adoProjectId,
    adoProjectName: input.adoProjectName,
    adoProjectReference: input.adoProjectName,
    adoProjectRestUrl: input.adoProjectRestUrl,
    adoProjectWebUrl: input.adoProjectWebUrl,
    lastAdoSyncAt: now,
    syncStatus: "intake-waiting",
  });
  upsertAdoRemoteRefs(db, projectId, {
    project: {
      adoId: input.adoProjectId,
      kind: "project",
      name: input.adoProjectName,
      restUrl: input.adoProjectRestUrl,
      status: "intake-waiting",
      webUrl: input.adoProjectWebUrl,
    },
  });

  if (!existing) {
    markProjectSectionsAsIntakePlaceholders(db, projectId, input);
    clearSeedQaArtifacts(db, projectId);
  }

  createAuditEvent(db, {
    action: existing ? "project.intake.updated" : "project.intake.created",
    actorRole: "Webhook",
    details: input,
    projectId,
    targetId: projectId,
    targetType: "project",
  });

  return { created: !existing, project: getProject(db, projectId) };
}

export function findProjectByAdoMetadata(
  db: WorkbenchDb,
  input: {
    adoProjectId?: string;
    adoProjectName?: string;
    adoProjectRestUrl?: string;
    adoProjectWebUrl?: string;
  },
) {
  const conditions: string[] = [];
  const values: string[] = [];
  if (input.adoProjectId) {
    conditions.push("ado_project_id = ?");
    values.push(input.adoProjectId);
  }
  if (input.adoProjectRestUrl) {
    conditions.push("ado_project_rest_url = ?");
    values.push(input.adoProjectRestUrl);
  }
  if (input.adoProjectWebUrl) {
    conditions.push("ado_project_web_url = ?");
    values.push(input.adoProjectWebUrl);
  }
  if (input.adoProjectName) {
    conditions.push("ado_project_name = ? or ado_project_reference = ? or name = ?");
    values.push(input.adoProjectName, input.adoProjectName, input.adoProjectName);
  }
  if (!conditions.length) {
    return undefined;
  }

  return db
    .prepare(`select * from projects where id <> ? and (${conditions.join(" or ")}) order by updated_at desc limit 1`)
    .get(GLOBAL_STANDARDS_SCOPE_ID, ...values) as Record<string, unknown> | undefined;
}

function markProjectSectionsAsIntakePlaceholders(
  db: WorkbenchDb,
  projectId: string,
  input: ProjectIntakeEvent,
) {
  const now = new Date().toISOString();
  const rows = db
    .prepare(
      `select ds.id as section_id, ds.title as section_title, d.id as document_id, d.title as document_title
       from document_sections ds
       join documents d on d.id = ds.document_id
       where d.project_id = ?
       order by d.sort_order, ds.sort_order`,
    )
    .all(projectId) as Array<{
    document_id: string;
    document_title: string;
    section_id: string;
    section_title: string;
  }>;
  const update = db.prepare(
    `update document_sections set status = 'Draft', body_json = ?, updated_at = ? where document_id = ? and id = ?`,
  );

  for (const row of rows) {
    update.run(
      json([
        `${row.section_title} is waiting for source-document intake for ${input.adoProjectName}. Upload or link the relevant BRS, FRS, HLA, QA, API, or evidence source before generating governed content for this section.`,
      ]),
      now,
      row.document_id,
      row.section_id,
    );
  }

  createAuditEvent(db, {
    action: "project.intake.placeholders_created",
    actorRole: "Webhook",
    details: { adoProjectId: input.adoProjectId, adoProjectName: input.adoProjectName, sectionCount: rows.length },
    projectId,
    targetId: projectId,
    targetType: "project",
  });
}

const SEED_QA_SCENARIO_IDS = ["scenario-fr-001", "scenario-fr-002", "scenario-fr-003"];
const SEED_QA_TEST_CASE_IDS = [
  "tc-fr-001-balance-success",
  "tc-fr-002-bundle-created",
  "tc-fr-003-ticket-created",
];
const SEED_QA_GATE_IDS = ["qa-gate-initial"];

// Removes only the demo QA seed rows (scenarios, cases and their cascaded
// steps/data/runs/evidence/defects, and the seeded gate result). Artifacts
// generated from real project requirements are untouched.
export function clearSeedQaArtifacts(db: WorkbenchDb, projectId: string) {
  const scoped = (id: string) => scopedProjectArtifactId(projectId, id);
  const tx = db.transaction(() => {
    for (const id of SEED_QA_TEST_CASE_IDS) {
      db.prepare("delete from test_cases where project_id = ? and id = ?").run(projectId, scoped(id));
    }
    for (const id of SEED_QA_SCENARIO_IDS) {
      db.prepare("delete from test_scenarios where project_id = ? and id = ?").run(projectId, scoped(id));
    }
    for (const id of SEED_QA_GATE_IDS) {
      db.prepare("delete from qa_gate_results where project_id = ? and id = ?").run(projectId, scoped(id));
    }
  });
  tx();
  createAuditEvent(db, {
    action: "project.intake.qa_seed_cleared",
    actorRole: "Webhook",
    details: {},
    projectId,
    targetId: projectId,
    targetType: "qa_workbench",
  });
}

export function updateProject(
  db: WorkbenchDb,
  projectId: string,
  patch: {
    currentRole?: string;
    name?: string;
  },
) {
  getProject(db, projectId);
  const name = patch.name?.trim();
  const currentRole = patch.currentRole?.trim();
  if (patch.name !== undefined && !name) {
    throw new HttpError(400, "Project name is required.");
  }
  const now = new Date().toISOString();
  db.prepare(
    `update projects
     set name = coalesce(?, name),
         current_role = coalesce(?, current_role),
         updated_at = ?
     where id = ?`,
  ).run(name || null, currentRole || null, now, projectId);
  createAuditEvent(db, {
    action: "project.updated",
    actorRole: currentRole || "Functional Analyst",
    details: { fields: Object.keys(patch) },
    projectId,
    targetId: projectId,
    targetType: "project",
  });
  return getProject(db, projectId);
}

export function deleteProject(db: WorkbenchDb, projectId: string) {
  if (projectId === GLOBAL_STANDARDS_SCOPE_ID) {
    throw new HttpError(400, "The global standards scope cannot be deleted.");
  }
  if (projectId === getDefaultProjectId(db) || projectId === projectSeed.id) {
    throw new HttpError(400, "The default demo workspace cannot be deleted.");
  }
  const project = getProject(db, projectId);
  const name = String(project.name ?? projectId);

  // All project-scoped tables reference projects(id) with ON DELETE CASCADE,
  // and the connection enforces foreign keys (createDatabase).
  db.prepare("delete from projects where id = ?").run(projectId);

  for (const dir of ["uploads", "visuals", "qa-evidence"]) {
    fs.rmSync(path.resolve(process.cwd(), "data", dir, projectId), { force: true, recursive: true });
  }

  createAuditEvent(db, {
    action: "project.deleted",
    actorRole: "Workbench",
    details: { deletedProjectId: projectId, name },
    projectId: getDefaultProjectId(db),
    targetId: projectId,
    targetType: "project",
  });
  return { deleted: true, id: projectId, name };
}

export function clearProjectStageContent(
  db: WorkbenchDb,
  projectId: string,
  {
    actorRole = "Functional Analyst",
    stages = ["business", "hla", "quality"],
  }: { actorRole?: string; stages?: StageKey[] } = {},
) {
  if (projectId === GLOBAL_STANDARDS_SCOPE_ID) {
    throw new HttpError(400, "The global standards scope cannot be cleared this way.");
  }
  getProject(db, projectId);
  if (db.prepare("select name from sqlite_master where name='harness_runs'").get() && db.prepare("select id from harness_runs where project_id=? and status not in ('completed','failed','cancelled') limit 1").get(projectId)) {
    throw new HttpError(409, "Cancel active harness tasks before clearing their source artifacts.");
  }
  const downstreamStages = new Set<StageKey>(["business", "hla", "quality"]);
  const resetStages = stages.filter((stage) => downstreamStages.has(stage));
  if (!resetStages.length) {
    throw new HttpError(400, "At least one downstream stage is required.");
  }

  const stagePlaceholders = resetStages.map(() => "?").join(", ");
  const sectionRows = db
    .prepare(
      `select d.id as document_id, d.stage_key, ds.id as section_id, ds.status, ds.body_json
       from documents d
       join document_sections ds on ds.document_id = d.id
       where d.project_id = ? and d.stage_key in (${stagePlaceholders})
       order by d.sort_order, ds.sort_order`,
    )
    .all(projectId, ...resetStages) as Array<{
    body_json: string;
    document_id: string;
    section_id: string;
    stage_key: StageKey;
    status: SectionStatus;
  }>;
  const documentIds = Array.from(new Set(sectionRows.map((row) => row.document_id)));
  const documentIdSet = new Set(documentIds);
  const sectionIds = Array.from(new Set(sectionRows.map((row) => row.section_id)));
  const sectionIdSet = new Set(sectionIds);
  const documentPlaceholders = documentIds.map(() => "?").join(", ");
  const now = new Date().toISOString();
  const count = (sql: string, ...params: unknown[]) =>
    Number((db.prepare(sql).get(...params) as { count?: number } | undefined)?.count ?? 0);

  const visualsCleared = documentIds.length
    ? count(`select count(*) as count from section_visuals where project_id = ? and document_id in (${documentPlaceholders})`, projectId, ...documentIds)
    : 0;
  const chatSessionsToClear = db
    .prepare(`select id from chat_sessions where project_id = ? and stage_key in (${stagePlaceholders})`)
    .all(projectId, ...resetStages) as Array<{ id: string }>;
  const chatSessionIds = chatSessionsToClear.map((row) => String(row.id));
  const chatSessionIdSet = new Set(chatSessionIds);
  const chatSessionPlaceholders = chatSessionIds.map(() => "?").join(", ");
  const chatMessagesCleared = chatSessionIds.length
    ? count(`select count(*) as count from chat_messages where session_id in (${chatSessionPlaceholders})`, ...chatSessionIds)
    : 0;
  const projectActions = (db.prepare("select * from proposed_actions where project_id = ?").all(projectId) as Array<
    Record<string, unknown>
  >).map(mapActionRow);
  const actionsToClear = projectActions.filter((action) =>
    actionTargetsClearedContent(action, {
      documentIds: documentIdSet,
      resetStages: new Set(resetStages),
      sectionIds: sectionIdSet,
      sessionIds: chatSessionIdSet,
    }),
  );
  const actionIdsToClear = Array.from(new Set(actionsToClear.map((action) => action.id)));
  const actionPlaceholders = actionIdsToClear.map(() => "?").join(", ");
  const pendingActionsCleared = actionsToClear.filter((action) => action.status === "pending").length;
  const governedActionsCleared = actionsToClear.length;
  const agentRunsToClear = db
    .prepare(
      `select id from agent_runs
       where project_id = ?
         and (stage_key in (${stagePlaceholders})
              ${chatSessionIds.length ? `or session_id in (${chatSessionPlaceholders})` : ""})`,
    )
    .all(projectId, ...resetStages, ...chatSessionIds) as Array<{ id: string }>;
  const agentRunIds = agentRunsToClear.map((row) => String(row.id));
  const agentRunPlaceholders = agentRunIds.map(() => "?").join(", ");
  const agentStepsCleared = agentRunIds.length
    ? count(`select count(*) as count from agent_steps where run_id in (${agentRunPlaceholders})`, ...agentRunIds)
    : 0;
  const qaArtifactsCleared =
    count("select count(*) as count from test_scenarios where project_id = ?", projectId) +
    count("select count(*) as count from test_cases where project_id = ?", projectId) +
    count("select count(*) as count from test_steps where test_case_id in (select id from test_cases where project_id = ?)", projectId) +
    count("select count(*) as count from test_data_sets where project_id = ?", projectId) +
    count("select count(*) as count from test_runs where project_id = ?", projectId) +
    count("select count(*) as count from test_evidence where project_id = ?", projectId) +
    count("select count(*) as count from defects where project_id = ?", projectId) +
    count("select count(*) as count from qa_gate_results where project_id = ?", projectId);
  const apiContractsCleared = count("select count(*) as count from api_contracts where project_id = ?", projectId);
  const traceabilityCleared = count("select count(*) as count from traceability_links where project_id = ?", projectId);
  const sectionVersionsCleared = documentIds.length
    ? count(`select count(*) as count from section_versions where project_id = ? and document_id in (${documentPlaceholders})`, projectId, ...documentIds)
    : 0;
  const sectionApprovalsCleared = documentIds.length
    ? count(`select count(*) as count from section_approvals where project_id = ? and document_id in (${documentPlaceholders})`, projectId, ...documentIds) +
      count(`select count(*) as count from approvals where project_id = ? and document_id in (${documentPlaceholders})`, projectId, ...documentIds)
    : 0;
  const sectionReferencesCleared = documentIds.length
    ? count(`select count(*) as count from section_references where project_id = ? and document_id in (${documentPlaceholders})`, projectId, ...documentIds)
    : 0;
  const syncMetadataCleared = documentIds.length
    ? count(`select count(*) as count from section_sync_metadata where document_id in (${documentPlaceholders})`, ...documentIds)
    : 0;
  const adoRemoteRefsCleared = count(
    `select count(*) as count from ado_remote_refs
     where project_id = ?
       and not (kind in ('project', 'wiki') and coalesce(local_type, '') in ('', 'project', 'wiki'))`,
    projectId,
  );
  const webhookEventsCleared = count(
    "select count(*) as count from webhook_events where project_id = ? and event_type like 'workitem.%'",
    projectId,
  );
  const interviewAnswersCleared = count(
    `select count(*) as count from stage_interview_answers where project_id = ? and stage_key in (${stagePlaceholders})`,
    projectId,
    ...resetStages,
  );
  const monitorFindingsCleared = count("select count(*) as count from monitor_findings where project_id = ?", projectId);
  const uploadsToClear = db
    .prepare(
      `select id, local_path from uploads
       where project_id = ?
         and id not in (select upload_id from standards_documents)`,
    )
    .all(projectId) as Array<{ id: string; local_path?: string }>;
  const uploadsCleared = uploadsToClear.length;

  const tx = db.transaction(() => {
    if (documentIds.length) {
      db.prepare(`delete from section_versions where project_id = ? and document_id in (${documentPlaceholders})`).run(
        projectId,
        ...documentIds,
      );
      db.prepare(
        `update documents
         set traceability_json = ?, comments_json = ?, updated_at = ?
         where project_id = ? and stage_key in (${stagePlaceholders})`,
      ).run(json([]), json([]), now, projectId, ...resetStages);
    }

    const updateSection = db.prepare(
      `update document_sections
       set body_json = ?, status = 'Draft', updated_at = ?
       where document_id = ? and id = ?`,
    );
    for (const row of sectionRows) {
      updateSection.run(json([]), now, row.document_id, row.section_id);
      createSectionVersion(db, {
        actorRole,
        body: [],
        documentId: row.document_id,
        eventType: "edit",
        sectionId: row.section_id,
        status: "Draft",
        summary: "Section cleared by downstream stage reset.",
      });
    }

    if (documentIds.length) {
      db.prepare(`delete from section_visuals where project_id = ? and document_id in (${documentPlaceholders})`).run(
        projectId,
        ...documentIds,
      );
      db.prepare(`delete from section_sync_metadata where document_id in (${documentPlaceholders})`).run(...documentIds);
      db.prepare(`delete from section_approvals where project_id = ? and document_id in (${documentPlaceholders})`).run(
        projectId,
        ...documentIds,
      );
      db.prepare(`delete from approvals where project_id = ? and document_id in (${documentPlaceholders})`).run(
        projectId,
        ...documentIds,
      );
      db.prepare(`delete from section_references where project_id = ? and document_id in (${documentPlaceholders})`).run(
        projectId,
        ...documentIds,
      );
    }

    if (actionIdsToClear.length) {
      db.prepare(`delete from proposed_actions where id in (${actionPlaceholders})`).run(...actionIdsToClear);
    }
    if (agentRunIds.length) {
      db.prepare(`delete from agent_runs where id in (${agentRunPlaceholders})`).run(...agentRunIds);
    }
    if (chatSessionIds.length) {
      db.prepare(`delete from chat_sessions where id in (${chatSessionPlaceholders})`).run(...chatSessionIds);
    }

    db.prepare("delete from api_contracts where project_id = ?").run(projectId);
    db.prepare("delete from traceability_links where project_id = ?").run(projectId);
    db.prepare("delete from qa_signoffs where project_id = ?").run(projectId);
    if (db.prepare("select name from sqlite_master where type = 'table' and name = 'architecture_views'").get()) db.prepare("delete from architecture_views where project_id = ?").run(projectId);
    if (db.prepare("select name from sqlite_master where type = 'table' and name = 'requirement_records'").get()) db.prepare("delete from requirement_records where project_id = ?").run(projectId);
    db.prepare("delete from test_evidence where project_id = ?").run(projectId);
    db.prepare("delete from test_runs where project_id = ?").run(projectId);
    db.prepare("delete from defects where project_id = ?").run(projectId);
    db.prepare("delete from test_data_sets where project_id = ?").run(projectId);
    db.prepare("delete from test_steps where test_case_id in (select id from test_cases where project_id = ?)").run(projectId);
    db.prepare("delete from test_cases where project_id = ?").run(projectId);
    db.prepare("delete from test_scenarios where project_id = ?").run(projectId);
    db.prepare("delete from qa_gate_results where project_id = ?").run(projectId);
    db.prepare(
      `delete from ado_remote_refs
       where project_id = ?
         and not (kind in ('project', 'wiki') and coalesce(local_type, '') in ('', 'project', 'wiki'))`,
    ).run(projectId);
    db.prepare("delete from webhook_events where project_id = ? and event_type like 'workitem.%'").run(projectId);
    db.prepare(`delete from stage_interview_answers where project_id = ? and stage_key in (${stagePlaceholders})`).run(
      projectId,
      ...resetStages,
    );
    db.prepare("delete from monitor_findings where project_id = ?").run(projectId);
    if (uploadsToClear.length) {
      db.prepare(
        `delete from uploads
         where project_id = ?
           and id not in (select upload_id from standards_documents)`,
      ).run(projectId);
    }

    db.prepare("update projects set updated_at = ? where id = ?").run(now, projectId);
    createAuditEvent(db, {
      action: "project.stage_content.cleared",
      actorRole,
      details: {
        adoRemoteRefsCleared,
        agentRunsCleared: agentRunIds.length,
        agentStepsCleared,
        apiContractsCleared,
        chatMessagesCleared,
        chatSessionsCleared: chatSessionIds.length,
        documentsCleared: documentIds.length,
        governedActionsCleared,
        interviewAnswersCleared,
        monitorFindingsCleared,
        pendingActionsCleared,
        qaArtifactsCleared,
        sectionApprovalsCleared,
        sectionReferencesCleared,
        sectionsCleared: sectionRows.length,
        sectionVersionsCleared,
        stages: resetStages,
        syncMetadataCleared,
        traceabilityCleared,
        uploadsCleared,
        webhookEventsCleared,
        visualsCleared,
      },
      projectId,
      targetId: projectId,
      targetType: "project",
    });
  });
  tx();

  for (const dir of ["visuals", "qa-evidence"]) {
    fs.rmSync(path.resolve(process.cwd(), "data", dir, projectId), { force: true, recursive: true });
  }
  for (const upload of uploadsToClear) {
    if (upload.local_path) {
      fs.rmSync(String(upload.local_path), { force: true });
    }
  }
  fs.rmSync(path.resolve(process.cwd(), "data", "uploads", projectId), { force: true, recursive: true });

  return {
    adoRemoteRefsCleared,
    agentRunsCleared: agentRunIds.length,
    agentStepsCleared,
    apiContractsCleared,
    chatMessagesCleared,
    chatSessionsCleared: chatSessionIds.length,
    cleared: true,
    documentsCleared: documentIds.length,
    governedActionsCleared,
    interviewAnswersCleared,
    monitorFindingsCleared,
    pendingActionsCleared,
    qaArtifactsCleared,
    sectionApprovalsCleared,
    sectionReferencesCleared,
    sectionsCleared: sectionRows.length,
    sectionVersionsCleared,
    stages: resetStages,
    syncMetadataCleared,
    traceabilityCleared,
    uploadsCleared,
    webhookEventsCleared,
    visualsCleared,
  };
}

function actionTargetsClearedContent(
  action: ProposedAction,
  {
    documentIds,
    resetStages,
    sectionIds,
    sessionIds,
  }: {
    documentIds: Set<string>;
    resetStages: Set<StageKey>;
    sectionIds: Set<string>;
    sessionIds: Set<string>;
  },
) {
  if (action.type === "propose_ado_work_item_plan" || action.type === "upsert_bdd_test_cases") {
    return true;
  }
  const payload = action.payload ?? {};
  if (action.sessionId && sessionIds.has(action.sessionId)) {
    return true;
  }
  if (payload.agentSource?.stageKey && resetStages.has(payload.agentSource.stageKey)) {
    return true;
  }
  if (payload.bmadSource?.stageKey && resetStages.has(payload.bmadSource.stageKey)) {
    return true;
  }
  return (
    [payload.documentId, payload.targetDocumentId].some(
      (documentId) => typeof documentId === "string" && documentIds.has(documentId),
    ) ||
    [payload.sectionId, payload.targetSectionId].some((sectionId) => typeof sectionId === "string" && sectionIds.has(sectionId))
  );
}

export function getProject(db: WorkbenchDb, projectId = getDefaultProjectId(db)) {
  const row = db.prepare("select * from projects where id = ?").get(projectId) as
    | Record<string, unknown>
    | undefined;

  if (!row) {
    throw new HttpError(404, "Project was not found.");
  }

  return row;
}

export function getWorkbench(db: WorkbenchDb, projectId = getDefaultProjectId(db)): WorkbenchSnapshot {
  const project = getProject(db, projectId);
  return {
    auditEvents: listAuditEvents(db, projectId, 30),
    chatSessions: listChatSessions(db, projectId),
    documents: listDocuments(db, projectId),
    governedActions: listGovernedActions(db, projectId, 50),
    interviewProgress: listStageInterviewProgress(db, projectId),
    pendingActions: listPendingActions(db, projectId),
    project,
    qa: getQaWorkbench(db, projectId),
    referenceMaterials: listReferenceMaterials(db, projectId),
    remoteRefs: groupAdoRemoteRefs(listAdoRemoteRefs(db, projectId)),
    sectionReferences: listSectionReferences(db, projectId),
    standardsDocuments: listStandardsDocuments(db, projectId),
    sectionVersions: listSectionVersions(db, projectId),
    traceabilityMap: getTraceabilityMap(db, projectId),
    uploads: listUploads(db, projectId),
    webhookEvents: listWebhookEvents(db, projectId, 30),
  };
}

export function listDocuments(db: WorkbenchDb, projectId: string): WorkbenchDocument[] {
  const documents =
    projectId === GLOBAL_STANDARDS_SCOPE_ID
      ? (db
          .prepare(
            "select * from documents where project_id = ? and stage_key = 'standards' order by sort_order, title",
          )
          .all(GLOBAL_STANDARDS_SCOPE_ID) as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `select * from documents
             where (project_id = ? and stage_key <> 'standards')
                or (project_id = ? and stage_key = 'standards')
             order by sort_order, title`,
          )
          .all(projectId, GLOBAL_STANDARDS_SCOPE_ID) as Array<Record<string, unknown>>);
  const sections = db
    .prepare("select * from document_sections where document_id = ? order by sort_order, title");
  const visuals = db.prepare(
    "select * from section_visuals where document_id = ? and section_id = ? order by sort_order, created_at, title",
  );

  return documents.map((document) => ({
    approver: String(document.approver),
    approvals: parseJson<string[]>(document.approvals_json, []),
    comments: parseJson<string[]>(document.comments_json, []),
    gate: String(document.gate_name),
    id: String(document.id),
    owner: String(document.owner),
    qualityChecks: parseJson(document.quality_checks_json, []),
    sections: (sections.all(document.id) as Array<Record<string, unknown>>).map((section) => ({
      badges: parseJson<string[]>(section.badges_json, []),
      body: parseJson<string[]>(section.body_json, []),
      id: String(section.id),
      revision: Number(section.revision ?? 1),
      status: section.status as SectionStatus,
      sync: getSectionSyncMetadata(db, String(document.id), String(section.id)),
      title: String(section.title),
      visuals: (visuals.all(document.id, section.id) as Array<Record<string, unknown>>).map(mapSectionVisualRow),
    })),
    stageKey: document.stage_key as StageKey,
    summary: String(document.summary),
    title: String(document.title),
    traceability: parseJson<string[]>(document.traceability_json, []),
    type: String(document.type),
  }));
}

export function listStageInterviewProgress(db: WorkbenchDb, projectId: string): StageInterviewProgress[] {
  const documents = listDocuments(db, projectId);
  const answers = listStageInterviewAnswers(db, projectId);
  return documents.flatMap((document) =>
    document.sections.map((section) => {
      const answerProjectId = document.stageKey === "standards" ? GLOBAL_STANDARDS_SCOPE_ID : projectId;
      return buildStageInterviewProgress(
        document,
        section,
        answers.filter(
          (answer) =>
            answer.projectId === answerProjectId &&
            logicalArtifactId(answer.documentId) === logicalArtifactId(document.id) &&
            answer.sectionId === section.id,
        ),
        // Reuse pool: project documents may reuse source evidence captured
        // anywhere in the project (cross-document memory); the org-wide
        // standards scope stays isolated to its own documents.
        document.stageKey === "standards"
          ? answers.filter(
              (answer) =>
                answer.projectId === answerProjectId &&
                logicalArtifactId(answer.documentId) === logicalArtifactId(document.id) &&
                answer.stageKey === document.stageKey,
            )
          : answers.filter((answer) => answer.projectId === projectId),
      );
    }),
  );
}

export function getStageInterviewProgress(
  db: WorkbenchDb,
  projectId: string,
  {
    documentId,
    sectionId,
  }: {
    documentId?: string;
    sectionId?: string;
  },
): StageInterviewProgress | undefined {
  if (!documentId || !sectionId) {
    return undefined;
  }
  return listStageInterviewProgress(db, projectId).find(
    (progress) =>
      (progress.documentId === documentId || logicalArtifactId(progress.documentId) === logicalArtifactId(documentId)) &&
      progress.sectionId === sectionId,
  );
}

export function listStageInterviewAnswers(db: WorkbenchDb, projectId: string): StageInterviewAnswer[] {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return (db
    .prepare(
      `select * from stage_interview_answers
       where project_id in (${placeholders})
       order by updated_at desc, created_at desc`,
    )
    .all(...projectIds) as Array<Record<string, unknown>>).map(mapStageInterviewAnswerRow);
}

export function upsertStageInterviewAnswer(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    answer,
    documentId,
    fieldId,
    messageId,
    projectId,
    sectionId,
    sessionId,
    stageKey,
  }: {
    actorRole?: string;
    answer: string;
    documentId: string;
    fieldId?: string;
    messageId?: string;
    projectId: string;
    sectionId: string;
    sessionId?: string;
    stageKey: StageKey;
  },
) {
  const fields = getInterviewFieldsForTarget(documentId, sectionId, stageKey);
  const scopedAnswers = listStageInterviewAnswers(db, projectId).filter(
    (item) => item.projectId === projectId && item.documentId === documentId && item.sectionId === sectionId,
  );
  const progress = buildStageInterviewProgress(
    { id: documentId, sections: [{ id: sectionId, title: sectionId }], stageKey, type: "" },
    { id: sectionId, title: sectionId },
    scopedAnswers,
  );
  const field = fieldId
    ? fields.find((candidate) => candidate.fieldId === fieldId)
    : progress.nextMissingField ?? fields.find((candidate) => candidate.required);
  if (!field) {
    return undefined;
  }

  const now = new Date().toISOString();
  const existing = db
    .prepare(
      `select * from stage_interview_answers
       where project_id = ? and document_id = ? and section_id = ? and field_id = ?
       limit 1`,
    )
    .get(projectId, documentId, sectionId, field.fieldId) as Record<string, unknown> | undefined;

  if (existing) {
    db.prepare(
      `update stage_interview_answers
       set answer_text = ?, actor_role = ?, session_id = ?, message_id = ?, updated_at = ?
       where id = ?`,
    ).run(answer, actorRole, sessionId ?? null, messageId ?? null, now, existing.id);
  } else {
    db.prepare(
      `insert into stage_interview_answers
        (id, project_id, session_id, message_id, field_id, stage_key, document_id, section_id,
         answer_text, actor_role, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      projectId,
      sessionId ?? null,
      messageId ?? null,
      field.fieldId,
      stageKey,
      documentId,
      sectionId,
      answer,
      actorRole,
      now,
      now,
    );
  }

  const saved = db
    .prepare(
      `select * from stage_interview_answers
       where project_id = ? and document_id = ? and section_id = ? and field_id = ?
       limit 1`,
    )
    .get(projectId, documentId, sectionId, field.fieldId) as Record<string, unknown>;
  const mapped = mapStageInterviewAnswerRow(saved);
  createAuditEvent(db, {
    action: "stage_interview.answer_captured",
    actorRole,
    details: {
      documentId,
      fieldId: field.fieldId,
      sectionId,
      stageKey,
    },
    projectId,
    targetId: mapped.id,
    targetType: "stage_interview_answer",
  });
  return mapped;
}

export function getDocument(db: WorkbenchDb, documentId: string) {
  const row = db.prepare("select * from documents where id = ?").get(documentId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Document was not found.");
  }
  return row;
}

export function getSection(db: WorkbenchDb, documentId: string, sectionId: string) {
  const row = db
    .prepare("select * from document_sections where document_id = ? and id = ?")
    .get(documentId, sectionId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new HttpError(404, "Document section was not found.");
  }

  return {
    badges: parseJson<string[]>(row.badges_json, []),
    body: parseJson<string[]>(row.body_json, []),
    documentId,
    id: sectionId,
    revision: Number(row.revision ?? 1),
    status: row.status as SectionStatus,
    sync: getSectionSyncMetadata(db, documentId, sectionId),
    title: String(row.title),
    visuals: listSectionVisuals(db, documentId, sectionId),
  };
}

export function patchSection(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
  body: string[],
  actorRole = "Functional Analyst",
  eventType: SectionVersion["eventType"] = "edit",
  summary = "Section text updated.",
  expectedRevision?: number,
  forceRevision = false,
) {
  const current = getSection(db, documentId, sectionId);
  if (expectedRevision !== undefined && current.revision !== expectedRevision) {
    throw new HttpError(409, "This section changed since it was loaded. Reload the saved revision before retrying your edit.");
  }
  if (!forceRevision && JSON.stringify(current.body) === JSON.stringify(body)) return current;
  const now = new Date().toISOString();
  const result = db.prepare(
    `update document_sections
     set body_json = ?, updated_at = ?, revision = revision + 1,
         status = case when status in ('Approved', 'Reviewed') then 'Draft' else status end
     where document_id = ? and id = ? and revision = ?`,
  ).run(json(body), now, documentId, sectionId, current.revision);
  if (!result.changes) throw new HttpError(409, "The section was changed by another editor. Reload before saving.");
  setSectionSyncMetadata(db, documentId, sectionId, {
    approvedAt: undefined, approvedBy: undefined, approvedRevision: undefined,
    syncStatus: current.sync.lastPushedAt ? "local changes" : "not posted",
  });
  const document = getDocument(db, documentId);
  const updatedSection = getSection(db, documentId, sectionId);
  createSectionVersion(db, {
    actorRole,
    body: updatedSection.body,
    documentId,
    eventType,
    sectionId,
    status: updatedSection.status,
    summary,
  });
  createAuditEvent(db, {
    action: "document.section.updated",
    actorRole,
    details: { documentId, eventType, sectionId },
    projectId: String(document.project_id),
    targetId: `${documentId}:${sectionId}`,
    targetType: "document_section",
  });
  return updatedSection;
}

export function updateDocumentQualityCheck(
  db: WorkbenchDb,
  documentId: string,
  label: string,
  state: "pass" | "warn" | "open",
  actorRole = "Functional Analyst",
) {
  const document = getDocument(db, documentId);
  const qualityChecks = parseJson<Array<{ label: string; state: "pass" | "warn" | "open" }>>(
    document.quality_checks_json,
    [],
  );
  const index = qualityChecks.findIndex((check) => check.label === label);
  if (index < 0) {
    throw new HttpError(404, "Document quality check was not found.");
  }

  const now = new Date().toISOString();
  const nextChecks = qualityChecks.map((check, checkIndex) =>
    checkIndex === index ? { ...check, state } : check,
  );
  db.prepare(
    `update documents
     set quality_checks_json = ?, updated_at = ?
     where id = ?`,
  ).run(json(nextChecks), now, documentId);
  createAuditEvent(db, {
    action: "document.quality_check.updated",
    actorRole,
    details: { label, state },
    projectId: String(document.project_id),
    targetId: `${documentId}:${label}`,
    targetType: "document_quality_check",
  });
  return nextChecks[index];
}

export function setSectionStatus(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
  status: SectionStatus,
  actorRole = "Functional Analyst",
) {
  const previous = getSection(db, documentId, sectionId);
  const now = new Date().toISOString();
  db.prepare(
    `update document_sections
     set status = ?, updated_at = ?
     where document_id = ? and id = ?`,
  ).run(status, now, documentId, sectionId);
  if (previous.status === "Approved" && status !== "Approved") {
    setSectionSyncMetadata(db, documentId, sectionId, { approvedAt: undefined, approvedBy: undefined, approvedRevision: undefined, syncStatus: previous.sync.lastPushedAt ? "local changes" : "not posted" });
  }
  const document = getDocument(db, documentId);
  const updatedSection = getSection(db, documentId, sectionId);
  createSectionVersion(db, {
    actorRole,
    body: updatedSection.body,
    documentId,
    eventType: "status",
    sectionId,
    status,
    summary: `Section marked ${status}.`,
  });
  createAuditEvent(db, {
    action: "document.section.status",
    actorRole,
    details: { documentId, sectionId, status },
    projectId: String(document.project_id),
    targetId: `${documentId}:${sectionId}`,
    targetType: "document_section",
  });
  return updatedSection;
}

export function createChatSession(
  db: WorkbenchDb,
  {
    documentId,
    projectId,
    sectionId,
    stageKey,
    title,
  }: {
    documentId?: string;
    projectId: string;
    sectionId?: string;
    stageKey: StageKey;
    title?: string;
  },
) {
  const now = new Date().toISOString();
  const existing = db
    .prepare(
      `select * from chat_sessions
       where project_id = ? and stage_key = ? and coalesce(document_id, '') = coalesce(?, '')
         and coalesce(section_id, '') = coalesce(?, '')
       order by updated_at desc
       limit 1`,
    )
    .get(projectId, stageKey, documentId ?? "", sectionId ?? "") as
    | Record<string, unknown>
    | undefined;

  if (existing) {
    return existing;
  }

  const id = randomUUID();
  db.prepare(
    `insert into chat_sessions
      (id, project_id, stage_key, document_id, section_id, title, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, projectId, stageKey, documentId ?? null, sectionId ?? null, title ?? stageKey, now, now);
  return db.prepare("select * from chat_sessions where id = ?").get(id) as Record<string, unknown>;
}

export function getChatSession(db: WorkbenchDb, sessionId: string) {
  const session = db.prepare("select * from chat_sessions where id = ?").get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!session) {
    throw new HttpError(404, "Chat session was not found.");
  }
  return session;
}

export function listChatSessions(db: WorkbenchDb, projectId: string) {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return db
    .prepare(`select * from chat_sessions where project_id in (${placeholders}) order by updated_at desc limit 20`)
    .all(...projectIds) as Array<Record<string, unknown>>;
}

export function listChatMessages(db: WorkbenchDb, sessionId: string) {
  return (db
    .prepare("select * from chat_messages where session_id = ? order by created_at, rowid")
    .all(sessionId) as Array<Record<string, unknown>>).map((message) => ({
    ...message,
    attachments: parseJson(message.attachments_json, []),
    text: sanitizeChatMessageText(String(message.role ?? ""), String(message.text ?? "")),
  }));
}

export function insertChatMessage(
  db: WorkbenchDb,
  {
    attachments = [],
    role,
    sessionId,
    text,
  }: {
    attachments?: string[];
    role: "assistant" | "user" | "system";
    sessionId: string;
    text: string;
  },
) {
  const now = new Date().toISOString();
  const id = randomUUID();
  const persistedText = sanitizeChatMessageText(role, text);
  db.prepare(
    `insert into chat_messages (id, session_id, role, text, attachments_json, created_at)
     values (?, ?, ?, ?, ?, ?)`,
  ).run(id, sessionId, role, persistedText, json(attachments), now);
  db.prepare("update chat_sessions set updated_at = ? where id = ?").run(now, sessionId);
  return { attachments, created_at: now, id, role, session_id: sessionId, text: persistedText };
}

export function insertProposedAction(
  db: WorkbenchDb,
  {
    messageId,
    payload,
    projectId,
    rationale,
    sessionId,
    title,
    type,
  }: {
    messageId?: string;
    payload: ProposedActionPayload;
    projectId: string;
    rationale: string;
    sessionId: string;
    title: string;
    type: ProposedAction["type"];
  },
): ProposedAction {
  const now = new Date().toISOString();
  const id = randomUUID();
  let enrichedPayload =
    type === "replace_section_body" || type === "append_section_paragraph"
      ? markPayloadDocumentReadiness(payload, {
          documentId: payload.documentId ?? payload.targetDocumentId,
          sectionId: payload.sectionId ?? payload.targetSectionId,
          sectionTitle: payload.sectionTitle,
        })
      : payload;
  const targetDocumentId = payload.documentId ?? payload.targetDocumentId;
  const targetSectionId = payload.sectionId ?? payload.targetSectionId;
  if (targetDocumentId && targetSectionId && (type === "replace_section_body" || type === "append_section_paragraph")) {
    const templateContext = getTemplateContext(db, targetDocumentId, targetSectionId);
    if (templateContext && !payload.templateSource) {
      const template = getTemplate(db, templateContext.selection.templateVersionId);
      enrichedPayload = { ...enrichedPayload, expectedRevision: payload.expectedRevision ?? templateContext.targetRevision,
        templateSource: { templateVersionId: template.id, templateId: template.templateId, version: template.version, checksum: template.checksum } };
    }
  }
  db.prepare(
    `insert into proposed_actions
      (id, project_id, session_id, message_id, type, title, rationale, payload_json, status, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(id, projectId, sessionId, messageId ?? null, type, title, rationale, json(enrichedPayload), now);
  if (enrichedPayload.templateSource) createAuditEvent(db, { action: "template.draft.proposed", actorRole: "Agent", projectId, targetType: "proposed_action", targetId: id, details: { ...enrichedPayload.templateSource, documentId: targetDocumentId, sectionId: targetSectionId, expectedRevision: enrichedPayload.expectedRevision } });
  const action: ProposedAction = {
    createdAt: now,
    id,
    payload: enrichedPayload,
    projectId,
    rationale,
    sessionId,
    status: "pending",
    title,
    type,
  };
  publishWorkbenchEvent({ data: { action }, projectId, type: "action.created" });
  return action;
}

export function listPendingActions(db: WorkbenchDb, projectId: string) {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return (db
    .prepare(
      `select * from proposed_actions
       where project_id in (${placeholders}) and status = 'pending'
       order by created_at desc`,
    )
    .all(...projectIds) as Array<Record<string, unknown>>).map(mapActionRow);
}

export type InboxAction = ProposedAction & { projectName: string };

export function listInboxActions(db: WorkbenchDb, limit = 100): InboxAction[] {
  return (db
    .prepare(
      `select pa.*, p.name as project_name
       from proposed_actions pa
       join projects p on p.id = pa.project_id
       where pa.status = 'pending'
       order by pa.created_at desc
       limit ?`,
    )
    .all(limit) as Array<Record<string, unknown>>).map((row) => ({
    ...mapActionRow(row),
    projectName: String(row.project_name ?? ""),
  }));
}

export function listGovernedActions(db: WorkbenchDb, projectId: string, limit = 50) {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return (db
    .prepare(
      `select * from proposed_actions
       where project_id in (${placeholders})
       order by created_at desc
       limit ?`,
    )
    .all(...projectIds, limit) as Array<Record<string, unknown>>).map(mapActionRow);
}

export function findPendingClarificationAction(
  db: WorkbenchDb,
  {
    documentId,
    projectId,
    sectionId,
    sessionId,
    stageKey,
  }: {
    documentId?: string;
    projectId: string;
    sectionId?: string;
    sessionId: string;
    stageKey?: StageKey;
  },
) {
  return listPendingActions(db, projectId).find((action) => {
    if (action.type !== "request_clarification" || action.sessionId !== sessionId) {
      return false;
    }
    const clarificationStage = action.payload.agentSource?.stageKey;
    if (stageKey && clarificationStage && clarificationStage !== stageKey) {
      return false;
    }
    const actionDocumentId = action.payload.documentId ?? action.payload.targetDocumentId;
    const actionSectionId = action.payload.sectionId ?? action.payload.targetSectionId;
    if (documentId && actionDocumentId && actionDocumentId !== documentId) {
      return false;
    }
    if (sectionId && actionSectionId && actionSectionId !== sectionId) {
      return false;
    }
    return true;
  });
}

export function markClarificationAnswered(
  db: WorkbenchDb,
  actionId: string,
  {
    actorRole = "Functional Analyst",
    answerMessageId,
    answerText,
    answeredAt = new Date().toISOString(),
    resumedActionId,
  }: {
    actorRole?: string;
    answerMessageId: string;
    answerText: string;
    answeredAt?: string;
    resumedActionId?: string;
  },
) {
  const action = getProposedAction(db, actionId);
  if (action.status !== "pending") {
    throw new HttpError(409, "Clarification request is no longer pending.");
  }
  if (action.type !== "request_clarification" || !action.payload.clarification) {
    throw new HttpError(400, "Action is not a clarification request.");
  }

  const payload: ProposedActionPayload = {
    ...action.payload,
    clarification: {
      ...action.payload.clarification,
      answerMessageId,
      answeredAt,
      answeredByRole: actorRole,
      answerText,
      resumedActionId,
      status: "answered",
    },
  };
  db.prepare("update proposed_actions set status = 'applied', applied_at = ?, payload_json = ? where id = ?").run(
    answeredAt,
    json(payload),
    actionId,
  );
  createAuditEvent(db, {
    action: "agent.clarification.answered",
    actorRole,
    details: {
      actionTitle: action.title,
      questionCount: action.payload.clarification.questions.length,
      resumedActionId,
      stageKey: action.payload.agentSource?.stageKey,
    },
    projectId: String(action.projectId),
    targetId: actionId,
    targetType: "proposed_action",
  });
  const answeredAction = { ...action, appliedAt: answeredAt, payload, status: "applied" as ActionStatus };
  publishWorkbenchEvent({
    data: { action: answeredAction },
    projectId: String(action.projectId),
    type: "action.updated",
  });
  return answeredAction;
}

export function applyProposedAction(
  db: WorkbenchDb,
  actionId: string,
  actorRole = "Functional Analyst",
  target?: { documentId?: string; sectionId?: string; expectedReviewRevision?: number },
) {
  const action = getProposedAction(db, actionId);

  if (action.type === "apply_artifact_change_set") return applyHarnessChangeSet(db, actionId, actorRole);
  if (action.status !== "pending") {
    throw new HttpError(409, "Action is no longer pending.");
  }
  if (action.type === "triage_webhook_comment") {
    throw new HttpError(400, "Webhook comment triage actions must be processed with the triage endpoint.");
  }
  if (action.type === "request_clarification") {
    throw new HttpError(400, "Clarification requests must be answered in chat or dismissed.");
  }

  let updatedSection:
    | {
        body: string[];
        documentId: string;
        id: string;
        status: SectionStatus;
        title: string;
      }
    | undefined;
  let updatedVisuals: SectionVisual[] = [];
  let updatedQa: QaWorkbench | undefined;

  if (action.type === "upsert_bdd_test_cases") {
    const projectId = String(action.projectId);
    const drafts = action.payload.bddDrafts ?? [];
    if (!drafts.length) {
      throw new HttpError(400, "Action payload is missing BDD drafts.");
    }
    const tx = db.transaction(() => {
      for (const draft of drafts) {
        upsertBddDraft(db, projectId, draft, actorRole);
      }
    });
    tx();
    updatedQa = getQaWorkbench(db, projectId);
  }

  if (
    action.type === "replace_section_body" ||
    action.type === "append_section_paragraph" ||
    (action.payload.visualDrafts?.length ?? 0) > 0
  ) {
    const sessionTarget = getChatSessionTarget(db, action.sessionId);
    const documentId = action.payload.documentId ?? target?.documentId ?? sessionTarget.documentId;
    const sectionId = action.payload.sectionId ?? target?.sectionId ?? sessionTarget.sectionId;
    if (!documentId || !sectionId) {
      throw new HttpError(400, "Action payload is missing documentId or sectionId.");
    }
    const resolvedPayload = { ...action.payload, documentId, sectionId };

    if (action.type === "replace_section_body" || action.type === "append_section_paragraph") {
      const current = getSection(db, documentId, sectionId);
      if (target?.expectedReviewRevision !== undefined && target.expectedReviewRevision !== current.revision) {
        throw new HttpError(409, "The saved section changed since you reviewed the diff. Reopen the review before applying.");
      }
      if (action.payload.expectedRevision !== undefined && current.revision !== action.payload.expectedRevision) {
        throw new HttpError(409, "This section changed after the proposal was prepared. Compare the saved text with the proposal and request an updated draft before applying.");
      }
      if (action.payload.templateSource && current.status === "Approved") throw new HttpError(409, "Reopen this approved section as Draft before applying a template proposal.");
      const policy = evaluateAgentActionPolicy({
        actionType: action.type,
        autonomyLevel: getAutonomyLevel(),
        bmadSource: Boolean(action.payload.bmadSource),
        confidence: action.payload.confidence,
        sectionStatus: current.status,
        sectionTitle: current.title,
      });
      if (policy.disposition === "block") {
        throw new HttpError(409, `Blocked by governance policy: ${policy.reason}`);
      }
      const body =
        action.type === "replace_section_body"
          ? resolvedPayload.body ?? current.body
          : [...current.body, resolvedPayload.paragraph ?? ""].filter(Boolean);
      assertDocumentReadyText(body, {
        documentId,
        sectionId,
        sectionTitle: current.title,
      });
      // Snapshot the pre-apply state so the action can be reverted in one click.
      resolvedPayload.revert = { previousBody: current.body, previousStatus: current.status };
      updatedSection = patchSection(
        db,
        documentId,
        sectionId,
        body,
        actorRole,
        "ai_apply",
        `Applied assistant proposal: ${action.title}${action.payload.templateSource ? ` [${action.payload.templateSource.templateId}@${action.payload.templateSource.version}]` : ""}`,
        action.payload.expectedRevision ?? target?.expectedReviewRevision,
      );
      if (resolvedPayload.status) {
        updatedSection = setSectionStatus(db, documentId, sectionId, resolvedPayload.status === "Draft" ? "Draft" : "AI-generated", actorRole);
      }
    }
    updatedVisuals = createSectionVisualsFromDrafts(db, documentId, sectionId, resolvedPayload.visualDrafts ?? []);
    if (
      resolvedPayload.documentId !== action.payload.documentId ||
      resolvedPayload.sectionId !== action.payload.sectionId ||
      resolvedPayload.revert ||
      updatedVisuals.length
    ) {
      db.prepare("update proposed_actions set payload_json = ? where id = ?").run(
        json({ ...resolvedPayload, appliedVisualIds: updatedVisuals.map((visual) => visual.id) }),
        actionId,
      );
      action.payload = resolvedPayload;
    }
  }

  const now = new Date().toISOString();
  let appliedPayload = action.payload;
  const derivedWorkItemPlan = action.payload.derivedWorkItemPlan;
  if (action.type === "propose_ado_work_item_plan" && derivedWorkItemPlan) {
    appliedPayload = {
      ...action.payload,
      derivedWorkItemPlan: {
        ...derivedWorkItemPlan,
        publishStatus: "approved",
      },
    };
    db.prepare("update proposed_actions set status = 'applied', applied_at = ?, payload_json = ? where id = ?").run(
      now,
      json(appliedPayload),
      actionId,
    );
    action.payload = appliedPayload;
    createAuditEvent(db, {
      action: "backlog.derivation.plan_approved",
      actorRole,
      details: {
        actionTitle: action.title,
        existingCount: derivedWorkItemPlan.skippedExisting.length,
        newCount: derivedWorkItemPlan.workItems.length,
        publishStatus: "approved",
      },
      projectId: String(action.projectId),
      targetId: actionId,
      targetType: "proposed_action",
    });
  } else {
    db.prepare("update proposed_actions set status = 'applied', applied_at = ? where id = ?").run(now, actionId);
  }
  createAuditEvent(db, {
    action: "chat.action.applied",
    actorRole,
    details: { actionTitle: action.title, actionType: action.type, templateSource: action.payload.templateSource },
    projectId: String(action.projectId),
    targetId: actionId,
    targetType: "proposed_action",
  });
  const appliedAction = { ...action, appliedAt: now, payload: appliedPayload, status: "applied" as ActionStatus };
  publishWorkbenchEvent({
    data: { action: appliedAction },
    projectId: String(action.projectId),
    type: "action.updated",
  });
  return {
    action: appliedAction,
    updatedQa,
    updatedSection,
    updatedVisuals,
  };
}

export async function applyProposedActionAndRenderVisuals(
  db: WorkbenchDb,
  actionId: string,
  actorRole = "Functional Analyst",
  target?: { documentId?: string; sectionId?: string; expectedReviewRevision?: number },
) {
  const result = applyProposedAction(db, actionId, actorRole, target);
  if (!result.updatedVisuals.length) {
    return result;
  }

  const updatedVisuals = [];
  for (const visual of result.updatedVisuals) {
    updatedVisuals.push(visual.kind === "plantuml" ? await renderSectionVisual(db, visual.id) : visual);
  }

  return {
    ...result,
    updatedVisuals,
  };
}

function getChatSessionTarget(db: WorkbenchDb, sessionId?: string) {
  if (!sessionId || sessionId === "null") {
    return {};
  }

  const row = db.prepare("select document_id, section_id from chat_sessions where id = ?").get(sessionId) as
    | Record<string, unknown>
    | undefined;

  return {
    documentId: typeof row?.document_id === "string" ? row.document_id : undefined,
    sectionId: typeof row?.section_id === "string" ? row.section_id : undefined,
  };
}

export function rejectProposedAction(db: WorkbenchDb, actionId: string, actorRole = "Functional Analyst") {
  const action = getProposedAction(db, actionId);
  if(action.payload.harnessSource && action.status!=="pending")throw new HttpError(409,"Only pending harness changes may be rejected. Applied artifact history is preserved.");
  const now = new Date().toISOString();
  db.prepare("update proposed_actions set status = 'rejected', applied_at = ? where id = ?").run(now, actionId);
  createAuditEvent(db, {
    action: "chat.action.rejected",
    actorRole,
    details: { actionTitle: action.title, actionType: action.type },
    projectId: String(action.projectId),
    targetId: actionId,
    targetType: "proposed_action",
  });
  const rejectedAction = { ...action, appliedAt: now, status: "rejected" as ActionStatus };
  publishWorkbenchEvent({
    data: { action: rejectedAction },
    projectId: String(action.projectId),
    type: "action.updated",
  });
  return { action: rejectedAction };
}

export function revertAppliedAction(db: WorkbenchDb, actionId: string, actorRole = "Functional Analyst") {
  const action = getProposedAction(db, actionId);
  if (action.status !== "applied") {
    throw new HttpError(409, "Only applied actions can be reverted.");
  }
  if (action.payload.reverted) {
    throw new HttpError(409, "Action has already been reverted.");
  }
  const revert = action.payload.revert;
  const documentId = action.payload.documentId;
  const sectionId = action.payload.sectionId;
  if (!revert || !documentId || !sectionId) {
    throw new HttpError(400, "Action does not carry a revertible section snapshot.");
  }

  let updatedSection = patchSection(
    db,
    documentId,
    sectionId,
    revert.previousBody,
    actorRole,
    "edit",
    `Reverted applied proposal: ${action.title}`,
  );
  const currentStatus = updatedSection.status;
  if (revert.previousStatus && revert.previousStatus !== currentStatus) {
    updatedSection = setSectionStatus(db, documentId, sectionId, revert.previousStatus, actorRole);
  }

  const revertedAt = new Date().toISOString();
  const payload: ProposedActionPayload = {
    ...action.payload,
    reverted: { at: revertedAt, byRole: actorRole },
  };
  db.prepare("update proposed_actions set payload_json = ? where id = ?").run(json(payload), actionId);
  createAuditEvent(db, {
    action: "chat.action.reverted",
    actorRole,
    details: { actionTitle: action.title, actionType: action.type, documentId, sectionId },
    projectId: String(action.projectId),
    targetId: actionId,
    targetType: "proposed_action",
  });
  const revertedAction = { ...action, payload, status: "applied" as ActionStatus };
  publishWorkbenchEvent({
    data: { action: revertedAction },
    projectId: String(action.projectId),
    type: "action.updated",
  });
  return { action: revertedAction, updatedSection };
}

export function markWebhookCommentTriaged(
  db: WorkbenchDb,
  actionId: string,
  {
    actorRole = "Functional Analyst",
    generatedActionId,
    triagedAt = new Date().toISOString(),
  }: {
    actorRole?: string;
    generatedActionId: string;
    triagedAt?: string;
  },
) {
  const action = getProposedAction(db, actionId);
  if (action.status !== "pending") {
    throw new HttpError(409, "Action is no longer pending.");
  }
  if (action.type !== "triage_webhook_comment") {
    throw new HttpError(400, "Action is not a webhook comment triage action.");
  }

  const payload: ProposedActionPayload = {
    ...action.payload,
    commentInteraction: {
      ...action.payload.commentInteraction,
      generatedActionId,
      status: "triaged",
      triagedAt,
      triagedByRole: actorRole,
    },
  };
  db.prepare("update proposed_actions set status = 'applied', applied_at = ?, payload_json = ? where id = ?").run(
    triagedAt,
    json(payload),
    actionId,
  );
  createAuditEvent(db, {
    action: "webhook.comment.triaged",
    actorRole,
    details: {
      actionTitle: action.title,
      generatedActionId,
      webhookSource: action.payload.webhookSource,
    },
    projectId: String(action.projectId),
    targetId: actionId,
    targetType: "proposed_action",
  });

  const triagedAction = {
    ...action,
    appliedAt: triagedAt,
    payload,
    status: "applied" as ActionStatus,
  };
  publishWorkbenchEvent({
    data: { action: triagedAction },
    projectId: String(action.projectId),
    type: "action.updated",
  });
  return triagedAction;
}

export function getProposedAction(db: WorkbenchDb, actionId: string): ProposedAction {
  const row = db.prepare("select * from proposed_actions where id = ?").get(actionId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Proposed action was not found.");
  }
  return mapActionRow(row);
}

export function createUploadRecord(
  db: WorkbenchDb,
  {
    extractedText,
    textExtractionError,
    textExtractionStatus = "pending",
    localPath,
    mimeType,
    originalName,
    projectId,
    size,
  }: {
    extractedText?: string;
    localPath: string;
    mimeType: string;
    originalName: string;
    projectId: string;
    size: number;
    textExtractionError?: string;
    textExtractionStatus?: string;
  },
) {
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into uploads
      (id, project_id, original_name, mime_type, size, local_path, indexing_status,
       extracted_text, text_extraction_status, text_extraction_error, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, 'stored', ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    originalName,
    mimeType,
    size,
    localPath,
    extractedText ?? null,
    textExtractionStatus,
    textExtractionError ?? null,
    now,
    now,
  );
  createAuditEvent(db, {
    action: "upload.stored",
    actorRole: "Functional Analyst",
    details: { originalName, size, textExtractionStatus },
    projectId,
    targetId: id,
    targetType: "upload",
  });
  return getUpload(db, id);
}

export function getUpload(db: WorkbenchDb, uploadId: string) {
  const upload = db.prepare("select * from uploads where id = ?").get(uploadId) as
    | Record<string, unknown>
    | undefined;
  if (!upload) {
    throw new HttpError(404, "Upload was not found.");
  }
  return upload;
}

export function listUploads(db: WorkbenchDb, projectId: string) {
  return db
    .prepare("select * from uploads where project_id = ? order by created_at desc")
    .all(projectId) as Array<Record<string, unknown>>;
}

export function updateUploadIndexing(
  db: WorkbenchDb,
  uploadId: string,
  patch: {
    error?: string;
    openaiFileId?: string;
    openaiVectorStoreId?: string;
    status: UploadIndexingStatus;
  },
) {
  const now = new Date().toISOString();
  db.prepare(
    `update uploads
     set indexing_status = ?, openai_file_id = coalesce(?, openai_file_id),
         openai_vector_store_id = coalesce(?, openai_vector_store_id), error = ?, updated_at = ?
     where id = ?`,
  ).run(patch.status, patch.openaiFileId ?? null, patch.openaiVectorStoreId ?? null, patch.error ?? null, now, uploadId);
  return getUpload(db, uploadId);
}

export function updateUploadTextExtraction(
  db: WorkbenchDb,
  uploadId: string,
  patch: {
    error?: string;
    status: string;
    text?: string;
  },
) {
  const now = new Date().toISOString();
  db.prepare(
    `update uploads
     set extracted_text = ?, text_extraction_status = ?, text_extraction_error = ?, updated_at = ?
     where id = ?`,
  ).run(patch.text ?? null, patch.status, patch.error ?? null, now, uploadId);
  return getUpload(db, uploadId);
}

export function createStandardsDocument(
  db: WorkbenchDb,
  {
    category,
    description = "",
    projectId,
    title,
    uploadId,
  }: {
    category: StandardsDocumentCategory;
    description?: string;
    projectId: string;
    title: string;
    uploadId: string;
  },
) {
  getProject(db, projectId);
  getProject(db, GLOBAL_STANDARDS_SCOPE_ID);
  const upload = getUpload(db, uploadId) as Record<string, unknown>;
  const uploadProjectId = String(upload.project_id);
  if (uploadProjectId !== projectId && uploadProjectId !== GLOBAL_STANDARDS_SCOPE_ID) {
    throw new HttpError(400, "Upload does not belong to the selected project.");
  }
  if (uploadProjectId !== GLOBAL_STANDARDS_SCOPE_ID) {
    db.prepare("update uploads set project_id = ?, updated_at = ? where id = ?").run(
      GLOBAL_STANDARDS_SCOPE_ID,
      new Date().toISOString(),
      uploadId,
    );
  }
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into standards_documents
      (id, project_id, category, title, description, upload_id, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    GLOBAL_STANDARDS_SCOPE_ID,
    normalizeStandardsDocumentCategory(category),
    title.trim() || String(upload.original_name),
    description,
    uploadId,
    now,
    now,
  );
  createAuditEvent(db, {
    action: "standards_document.created",
    actorRole: "Admin",
    details: { category, originalName: upload.original_name, title },
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    targetId: id,
    targetType: "standards_document",
  });
  return getStandardsDocument(db, id);
}

export function getStandardsDocument(db: WorkbenchDb, standardsDocumentId: string): StandardsDocument {
  assertLegacyStandardsReference(db, standardsDocumentId);
  const row = db
    .prepare(
      `select sd.*, u.original_name, u.mime_type, u.size, u.local_path
       from standards_documents sd
       join uploads u on u.id = sd.upload_id
       where sd.id = ?`,
    )
    .get(standardsDocumentId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new HttpError(404, "Standards document was not found.");
  }

  return mapStandardsDocumentRow(row);
}

export function getStandardsDocumentFile(db: WorkbenchDb, standardsDocumentId: string) {
  assertLegacyStandardsReference(db, standardsDocumentId);
  const row = db
    .prepare(
      `select sd.*, u.original_name, u.mime_type, u.size, u.local_path
       from standards_documents sd
       join uploads u on u.id = sd.upload_id
       where sd.id = ?`,
    )
    .get(standardsDocumentId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new HttpError(404, "Standards document was not found.");
  }

  return {
    document: mapStandardsDocumentRow(row),
    localPath: String(row.local_path),
  };
}

export function listStandardsDocuments(
  db: WorkbenchDb,
  projectId: string,
  category?: StandardsDocumentCategory,
): StandardsDocument[] {
  void projectId;
  const normalizedCategory = category ? normalizeStandardsDocumentCategory(category) : undefined;
  const standardsProjectId = GLOBAL_STANDARDS_SCOPE_ID;
  const rows = normalizedCategory
    ? db
        .prepare(
          `select sd.*, u.original_name, u.mime_type, u.size, u.local_path
           from standards_documents sd
           join uploads u on u.id = sd.upload_id
           where sd.project_id = ? and sd.category = ?
           order by sd.updated_at desc, sd.title`,
        )
        .all(standardsProjectId, normalizedCategory)
    : db
        .prepare(
          `select sd.*, u.original_name, u.mime_type, u.size, u.local_path
           from standards_documents sd
           join uploads u on u.id = sd.upload_id
           where sd.project_id = ?
           order by sd.category, sd.updated_at desc, sd.title`,
        )
        .all(standardsProjectId);
  return (rows as Array<Record<string, unknown>>).map(mapStandardsDocumentRow);
}

export function updateStandardsDocument(
  db: WorkbenchDb,
  standardsDocumentId: string,
  patch: {
    category?: StandardsDocumentCategory;
    description?: string;
    title?: string;
    uploadId?: string;
  },
) {
  const current = getStandardsDocument(db, standardsDocumentId);
  if (patch.uploadId) {
    const upload = getUpload(db, patch.uploadId) as Record<string, unknown>;
    if (String(upload.project_id) !== current.projectId) {
      throw new HttpError(400, "Replacement upload does not belong to the selected project.");
    }
  }
  const now = new Date().toISOString();
  db.prepare(
    `update standards_documents
     set category = coalesce(?, category),
         title = coalesce(?, title),
         description = coalesce(?, description),
         upload_id = coalesce(?, upload_id),
         updated_at = ?
     where id = ?`,
  ).run(
    patch.category ? normalizeStandardsDocumentCategory(patch.category) : null,
    patch.title?.trim() || null,
    patch.description ?? null,
    patch.uploadId ?? null,
    now,
    standardsDocumentId,
  );
  createAuditEvent(db, {
    action: patch.uploadId ? "standards_document.file_replaced" : "standards_document.updated",
    actorRole: "Admin",
    details: patch,
    projectId: current.projectId,
    targetId: standardsDocumentId,
    targetType: "standards_document",
  });
  return getStandardsDocument(db, standardsDocumentId);
}

export function deleteStandardsDocument(db: WorkbenchDb, standardsDocumentId: string) {
  const current = getStandardsDocument(db, standardsDocumentId);
  db.prepare("delete from standards_documents where id = ?").run(standardsDocumentId);
  createAuditEvent(db, {
    action: "standards_document.deleted",
    actorRole: "Admin",
    details: { category: current.category, title: current.title, uploadId: current.uploadId },
    projectId: current.projectId,
    targetId: standardsDocumentId,
    targetType: "standards_document",
  });
  return { deleted: true, id: standardsDocumentId };
}

function assertLegacyStandardsReference(db: WorkbenchDb, id: string) {
  if (db.prepare("select name from sqlite_master where type = 'table' and name = 'template_versions'").get() && db.prepare("select id from template_versions where id = ?").get(id)) {
    throw new HttpError(409, "Managed template versions cannot be replaced or deleted through reference-file endpoints. Import a new draft version or retire the existing version.");
  }
}

export function createSectionVisual(
  db: WorkbenchDb,
  {
    altText,
    documentId,
    kind,
    paragraphIndex,
    placement,
    sectionId,
    sourceText,
    title,
    uploadId,
  }: SectionVisualDraft & {
    documentId: string;
    sectionId: string;
  },
): SectionVisual {
  const document = getDocument(db, documentId);
  getSection(db, documentId, sectionId);
  const projectId = String(document.project_id);
  const normalizedKind = normalizeVisualKind(kind);
  const now = new Date().toISOString();
  const id = randomUUID();
  const upload = uploadId ? getUpload(db, uploadId) : undefined;
  if (upload && String(upload.project_id) !== projectId) throw new HttpError(400, "The image belongs to another project.");
  if (normalizedKind === "image" && (!upload || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(String(upload.mime_type)))) throw new HttpError(400, "Choose an uploaded PNG, JPEG, WebP or GIF image from this project.");
  if (normalizedKind !== "image" && !sourceText?.trim()) throw new HttpError(400, "Diagram source is required.");
  const localPath =
    normalizedKind === "image" && upload && typeof upload.local_path === "string"
      ? upload.local_path
      : undefined;
  const renderStatus: SectionVisualRenderStatus =
    normalizedKind === "plantuml"
      ? "render-required"
      : "not-required";
  const sortOrder = countSectionVisuals(db, documentId, sectionId);

  db.prepare(
    `insert into section_visuals
      (id, project_id, document_id, section_id, kind, title, alt_text, placement, paragraph_index,
       source_text, upload_id, local_path, render_status, render_mime_type, sort_order, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    documentId,
    sectionId,
    normalizedKind,
    title?.trim() || defaultVisualTitle(normalizedKind),
    altText?.trim() || title?.trim() || defaultVisualTitle(normalizedKind),
    normalizeVisualPlacement(placement),
    Number.isFinite(paragraphIndex) ? Math.max(0, Number(paragraphIndex)) : null,
    sourceText?.trim() || "",
    uploadId ?? null,
    localPath ?? null,
    renderStatus,
    localPath && upload ? String(upload.mime_type ?? "") : null,
    sortOrder,
    now,
    now,
  );

  createAuditEvent(db, {
    action: "section.visual.created",
    actorRole: "Functional Analyst",
    details: { documentId, kind: normalizedKind, sectionId, title },
    projectId,
    targetId: id,
    targetType: "section_visual",
  });
  patchSection(db, documentId, sectionId, getSection(db, documentId, sectionId).body, "Functional Analyst", "edit", "Visual added.", undefined, true);
  return getSectionVisual(db, id);
}

export function createSectionVisualsFromDrafts(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
  drafts: SectionVisualDraft[] = [],
) {
  return drafts.map((draft) => createSectionVisual(db, { ...draft, documentId, sectionId }));
}

export function listSectionVisuals(db: WorkbenchDb, documentId: string, sectionId: string): SectionVisual[] {
  return (db
    .prepare(
      "select * from section_visuals where document_id = ? and section_id = ? order by sort_order, created_at, title",
    )
    .all(documentId, sectionId) as Array<Record<string, unknown>>).map(mapSectionVisualRow);
}

export function getSectionVisual(db: WorkbenchDb, visualId: string): SectionVisual {
  const row = db.prepare("select * from section_visuals where id = ?").get(visualId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Section visual was not found.");
  }
  return mapSectionVisualRow(row);
}

export function updateSectionVisual(
  db: WorkbenchDb,
  visualId: string,
  patch: Partial<SectionVisualDraft & { localPath: string; renderMimeType: string; renderStatus: SectionVisualRenderStatus }>,
) {
  const current = getSectionVisual(db, visualId);
  const now = new Date().toISOString();
  const contentChanged = ["title", "altText", "placement", "paragraphIndex", "sourceText", "uploadId"].some(key => key in patch && patch[key as keyof typeof patch] !== current[key as keyof SectionVisual]);
  if (patch.uploadId && patch.uploadId !== current.uploadId) throw new HttpError(400, "Add a new image visual to replace the uploaded file.");
  if (current.kind !== "image" && patch.sourceText !== undefined && !patch.sourceText.trim()) throw new HttpError(400, "Diagram source is required.");
  if (contentChanged && current.kind === "plantuml" && patch.sourceText !== undefined && patch.sourceText !== current.sourceText) {
    patch.renderStatus = "render-required";
    db.prepare("update section_visuals set local_path = null, render_mime_type = null, ado_attachment_path = null, ado_attachment_url = null where id = ?").run(visualId);
  }
  db.prepare(
    `update section_visuals
     set title = coalesce(?, title),
         alt_text = coalesce(?, alt_text),
         placement = coalesce(?, placement),
         paragraph_index = coalesce(?, paragraph_index),
         source_text = coalesce(?, source_text),
         upload_id = coalesce(?, upload_id),
         local_path = coalesce(?, local_path),
         render_status = coalesce(?, render_status),
         render_mime_type = coalesce(?, render_mime_type),
         updated_at = ?
     where id = ?`,
  ).run(
    patch.title?.trim() || null,
    patch.altText?.trim() || null,
    patch.placement ? normalizeVisualPlacement(patch.placement) : null,
    Number.isFinite(patch.paragraphIndex) ? Math.max(0, Number(patch.paragraphIndex)) : null,
    patch.sourceText?.trim() || null,
    patch.uploadId ?? null,
    patch.localPath ?? null,
    patch.renderStatus ?? null,
    patch.renderMimeType ?? null,
    now,
    visualId,
  );
  createAuditEvent(db, {
    action: "section.visual.updated",
    actorRole: "Functional Analyst",
    details: { documentId: current.documentId, sectionId: current.sectionId },
    projectId: current.projectId,
    targetId: visualId,
    targetType: "section_visual",
  });
  if (contentChanged) patchSection(db, current.documentId, current.sectionId, getSection(db, current.documentId, current.sectionId).body, "Functional Analyst", "edit", "Visual updated.", undefined, true);
  return getSectionVisual(db, visualId);
}

export function deleteSectionVisual(db: WorkbenchDb, visualId: string) {
  const current = getSectionVisual(db, visualId);
  db.prepare("delete from section_visuals where id = ?").run(visualId);
  patchSection(db, current.documentId, current.sectionId, getSection(db, current.documentId, current.sectionId).body, "Functional Analyst", "edit", "Visual removed.", undefined, true);
  createAuditEvent(db, {
    action: "section.visual.deleted",
    actorRole: "Functional Analyst",
    details: { documentId: current.documentId, sectionId: current.sectionId, title: current.title },
    projectId: current.projectId,
    targetId: visualId,
    targetType: "section_visual",
  });
  return { deleted: true, visual: current };
}

export async function renderSectionVisual(db: WorkbenchDb, visualId: string) {
  const visual = getSectionVisual(db, visualId);
  if (visual.kind !== "plantuml") {
    return visual;
  }
  if (process.env.PLANTUML_MOCK_RENDER === "true") {
    if (!visual.sourceText?.trim()) {
      return updateSectionVisual(db, visualId, { renderStatus: "failed" });
    }
    const visualDir = path.resolve(process.cwd(), "data", "visuals", visual.projectId);
    fs.mkdirSync(visualDir, { recursive: true });
    const localPath = path.join(visualDir, `${visual.id}.svg`);
    fs.writeFileSync(localPath, buildMockPlantUmlSvg(visual.title, visual.sourceText));
    return updateSectionVisual(db, visualId, {
      localPath,
      renderMimeType: "image/svg+xml",
      renderStatus: "rendered",
    });
  }
  if (!process.env.PLANTUML_SERVER_URL) {
    return updateSectionVisual(db, visualId, { renderStatus: "render-required" });
  }
  if (!visual.sourceText?.trim()) {
    return updateSectionVisual(db, visualId, { renderStatus: "failed" });
  }

  updateSectionVisual(db, visualId, { renderStatus: "rendering" });
  const encoded = encodePlantUml(visual.sourceText);
  const baseUrl = process.env.PLANTUML_SERVER_URL.replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/svg/${encoded}`);
  } catch {
    return updateSectionVisual(db, visualId, { renderStatus: "failed" });
  }
  if (!response.ok) {
    return updateSectionVisual(db, visualId, { renderStatus: "failed" });
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const visualDir = path.resolve(process.cwd(), "data", "visuals", visual.projectId);
  fs.mkdirSync(visualDir, { recursive: true });
  const localPath = path.join(visualDir, `${visual.id}.svg`);
  fs.writeFileSync(localPath, bytes);
  return updateSectionVisual(db, visualId, {
    localPath,
    renderMimeType: "image/svg+xml",
    renderStatus: "rendered",
  });
}

function buildMockPlantUmlSvg(title: string | undefined, sourceText: string) {
  const lines = sourceText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12);
  const width = 920;
  const lineHeight = 22;
  const height = Math.max(180, 70 + lines.length * lineHeight);
  const renderedTitle = escapeSvgText(title || "PlantUML sequence diagram");
  const renderedLines = lines
    .map((line, index) => {
      const y = 76 + index * lineHeight;
      return `<text x="28" y="${y}" class="line">${escapeSvgText(line)}</text>`;
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${renderedTitle}">`,
    "<style>",
    ".frame{fill:#fffaf0;stroke:#d6a800;stroke-width:2}.title{font:bold 20px Arial,sans-serif;fill:#111827}.line{font:14px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;fill:#1f2937}.badge{fill:#ffd400;stroke:#111827;stroke-width:1}",
    "</style>",
    '<rect class="frame" x="8" y="8" width="904" height="' + (height - 16) + '" rx="10"/>',
    '<rect class="badge" x="28" y="24" width="104" height="26" rx="13"/>',
    '<text x="48" y="43" class="line">MOCK SVG</text>',
    `<text x="148" y="44" class="title">${renderedTitle}</text>`,
    renderedLines,
    "</svg>",
  ].join("");
}

function escapeSvgText(value: string) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function setSectionVisualAdoMetadata(
  db: WorkbenchDb,
  visualId: string,
  patch: {
    adoAttachmentPath?: string;
    adoAttachmentUrl?: string;
    adoSyncStatus?: SectionVisualAdoSyncStatus;
  },
) {
  const now = new Date().toISOString();
  db.prepare(
    `update section_visuals
     set ado_attachment_path = coalesce(?, ado_attachment_path),
         ado_attachment_url = coalesce(?, ado_attachment_url),
         ado_sync_status = coalesce(?, ado_sync_status),
         updated_at = ?
     where id = ?`,
  ).run(patch.adoAttachmentPath ?? null, patch.adoAttachmentUrl ?? null, patch.adoSyncStatus ?? null, now, visualId);
  return getSectionVisual(db, visualId);
}

export function setProjectAdoMetadata(
  db: WorkbenchDb,
  projectId: string,
  patch: {
    adoOrgUrl?: string;
    adoProjectId?: string;
    adoProjectName?: string;
    adoProjectReference?: string;
    adoProjectRestUrl?: string;
    adoProjectWebUrl?: string;
    lastAdoSyncAt?: string;
    syncStatus?: string;
    wikiId?: string;
    wikiName?: string;
    wikiRestUrl?: string;
    wikiWebUrl?: string;
  },
) {
  const now = new Date().toISOString();
  db.prepare(
    `update projects
     set ado_org_url = coalesce(?, ado_org_url),
         ado_project_reference = coalesce(?, ado_project_reference),
         ado_project_id = coalesce(?, ado_project_id),
         ado_project_name = coalesce(?, ado_project_name),
         ado_project_rest_url = coalesce(?, ado_project_rest_url),
         ado_project_web_url = coalesce(?, ado_project_web_url),
         wiki_id = coalesce(?, wiki_id),
         wiki_name = coalesce(?, wiki_name),
         wiki_rest_url = coalesce(?, wiki_rest_url),
         wiki_web_url = coalesce(?, wiki_web_url),
         last_ado_sync_at = coalesce(?, last_ado_sync_at),
         sync_status = coalesce(?, sync_status),
         updated_at = ?
     where id = ?`,
  ).run(
    patch.adoOrgUrl ?? null,
    patch.adoProjectReference ?? null,
    patch.adoProjectId ?? null,
    patch.adoProjectName ?? null,
    patch.adoProjectRestUrl ?? null,
    patch.adoProjectWebUrl ?? null,
    patch.wikiId ?? null,
    patch.wikiName ?? null,
    patch.wikiRestUrl ?? null,
    patch.wikiWebUrl ?? null,
    patch.lastAdoSyncAt ?? null,
    patch.syncStatus ?? null,
    now,
    projectId,
  );
  return getProject(db, projectId);
}

export function listAdoRemoteRefs(db: WorkbenchDb, projectId: string): AdoRemoteRef[] {
  return (db
    .prepare("select * from ado_remote_refs where project_id = ? order by kind, name, path")
    .all(projectId) as Array<Record<string, unknown>>).map((row) => ({
    adoId: typeof row.ado_id === "string" ? row.ado_id : undefined,
    etag: typeof row.etag === "string" ? row.etag : undefined,
    kind: row.kind as AdoRemoteRef["kind"],
    lastSyncedAt: typeof row.last_synced_at === "string" ? row.last_synced_at : undefined,
    localId: typeof row.local_id === "string" ? row.local_id : undefined,
    localType: typeof row.local_type === "string" ? row.local_type : undefined,
    name: typeof row.name === "string" ? row.name : undefined,
    path: typeof row.path === "string" ? row.path : undefined,
    restUrl: typeof row.rest_url === "string" ? row.rest_url : undefined,
    status: typeof row.status === "string" ? row.status : undefined,
    webUrl: typeof row.web_url === "string" ? row.web_url : undefined,
  }));
}

export function upsertAdoRemoteRefs(
  db: WorkbenchDb,
  projectId: string,
  refs: {
    bugs?: AdoRemoteRef[];
    project?: AdoRemoteRef;
    sectionPublish?: AdoRemoteRef;
    testCases?: AdoRemoteRef[];
    testPlans?: AdoRemoteRef[];
    testRuns?: AdoRemoteRef[];
    testSuites?: AdoRemoteRef[];
    visualAttachments?: AdoRemoteRef[];
    wiki?: AdoRemoteRef;
    wikiPages?: AdoRemoteRef[];
    workItems?: AdoRemoteRef[];
  } = {},
) {
  const flatRefs = [
    refs.project,
    refs.wiki,
    refs.sectionPublish,
    ...(refs.testPlans ?? []),
    ...(refs.testSuites ?? []),
    ...(refs.testCases ?? []),
    ...(refs.testRuns ?? []),
    ...(refs.bugs ?? []),
    ...(refs.visualAttachments ?? []),
    ...(refs.wikiPages ?? []),
    ...(refs.workItems ?? []),
  ].filter((ref): ref is AdoRemoteRef => Boolean(ref?.kind));
  const statement = db.prepare(
    `insert into ado_remote_refs
      (id, project_id, kind, ado_id, name, path, rest_url, web_url, etag, status, local_type, local_id, last_synced_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       ado_id = excluded.ado_id,
       name = excluded.name,
       path = excluded.path,
       rest_url = excluded.rest_url,
       web_url = excluded.web_url,
       etag = excluded.etag,
       status = excluded.status,
       local_type = excluded.local_type,
       local_id = excluded.local_id,
       last_synced_at = excluded.last_synced_at`,
  );

  for (const ref of flatRefs) {
    statement.run(
      buildAdoRemoteRefId(projectId, ref),
      projectId,
      ref.kind,
      ref.adoId ?? null,
      ref.name ?? null,
      ref.path ?? null,
      ref.restUrl ?? null,
      ref.webUrl ?? null,
      ref.etag ?? null,
      ref.status ?? null,
      ref.localType ?? null,
      ref.localId ?? null,
      ref.lastSyncedAt ?? new Date().toISOString(),
    );
  }

  return groupAdoRemoteRefs(listAdoRemoteRefs(db, projectId));
}

export function setProjectVectorStore(db: WorkbenchDb, projectId: string, vectorStoreId: string) {
  const now = new Date().toISOString();
  db.prepare("update projects set openai_vector_store_id = ?, updated_at = ? where id = ?").run(
    vectorStoreId,
    now,
    projectId,
  );
  return getProject(db, projectId);
}

export function upsertApiContractState(
  db: WorkbenchDb,
  {
    data,
    id,
    parityStatus,
    projectId,
    riskAccepted = false,
  }: {
    data: Record<string, unknown>;
    id: string;
    parityStatus: string;
    projectId: string;
    riskAccepted?: boolean;
  },
) {
  getProject(db, projectId);
  id = scopedProjectArtifactId(projectId, id);
  const owner = db.prepare("select project_id from api_contracts where id = ?").get(id) as { project_id: string } | undefined;
  if (owner && owner.project_id !== projectId) throw new HttpError(409, "Contract belongs to another project.");
  const now = new Date().toISOString();
  db.prepare(
    `insert into api_contracts (id, project_id, name, parity_status, risk_accepted, data_json, updated_at)
     values (?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       name = excluded.name,
       parity_status = excluded.parity_status,
       risk_accepted = excluded.risk_accepted,
       data_json = excluded.data_json,
       updated_at = excluded.updated_at`,
  ).run(id, projectId, String(data.name ?? id), parityStatus, riskAccepted ? 1 : 0, json(data), now);
}

export function listApiContracts(db: WorkbenchDb, projectId: string) {
  return db
    .prepare("select * from api_contracts where project_id = ? order by updated_at desc")
    .all(projectId) as Array<Record<string, unknown>>;
}

export function listApiContractStates(db: WorkbenchDb, projectId: string) {
  return listApiContracts(db, projectId).map((row) => ({
    ...parseJson<Record<string, unknown>>(row.data_json, {}),
    id: String(row.id),
    name: String(row.name),
    parityStatus: String(row.parity_status),
    riskAccepted: Number(row.risk_accepted) === 1,
  }));
}

export function getApiContractState(db: WorkbenchDb, projectId: string, contractId: string) {
  contractId = scopedProjectArtifactId(projectId, contractId);
  const row = db
    .prepare("select * from api_contracts where project_id = ? and id = ?")
    .get(projectId, contractId) as Record<string, unknown> | undefined;
  if (!row) {
    return undefined;
  }
  return {
    data: parseJson<Record<string, unknown>>(row.data_json, {}),
    id: String(row.id),
    name: String(row.name),
    parityStatus: String(row.parity_status),
    riskAccepted: Number(row.risk_accepted) === 1,
  };
}

export function getQaWorkbench(db: WorkbenchDb, projectId: string): QaWorkbench {
  getProject(db, projectId);
  const scenarios = listQaScenarios(db, projectId);
  const testCases = listQaTestCases(db, projectId);
  const testDataSets = testCases.flatMap((testCase) => testCase.dataSets);
  const testRuns = testCases.flatMap((testCase) => testCase.runs);
  const evidence = testCases.flatMap((testCase) => testCase.evidence);
  const defects = testCases.flatMap((testCase) => testCase.defects);
  const coverageRows = buildQaCoverageRows(db, projectId, scenarios, testCases, defects);
  return {
    criteria: listCriterionRecords(db, projectId),
    coverageRows,
    defects,
    evidence,
    gate: validateQaGate(db, projectId, coverageRows, defects, evidence),
    gateResults: listQaGateResults(db, projectId),
    playwright: getQaPlaywrightWorkbench(db, projectId),
    scenarios,
    testCases,
    testDataSets,
    testRuns,
  };
}

export function getQaPlaywrightWorkbench(db: WorkbenchDb, projectId: string): QaPlaywrightWorkbench {
  getProject(db, projectId);
  return {
    metrics: listQaAutomationMetrics(db, projectId),
    runs: listQaAutomationRuns(db, projectId),
    specs: listQaAutomationSpecs(db, projectId),
    warning:
      "Playwright load runs use controlled concurrency for smoke, soak, and evidence capture. Use a dedicated load engine for high-scale benchmarking.",
  };
}

export function generateQaPlaywrightSpecs(
  db: WorkbenchDb,
  projectId: string,
  input: {
    environment?: string;
    mode?: "selected-case" | "api-contracts" | "suite";
    testCaseId?: string;
    types?: QaAutomationType[];
  } = {},
) {
  getProject(db, projectId);
  const qa = getQaWorkbench(db, projectId);
  const environment = input.environment?.trim() || "local";
  const selectedTypes = input.types?.length ? input.types : (["functional", "api", "performance", "load"] satisfies QaAutomationType[]);
  const targetCases = input.testCaseId
    ? qa.testCases.filter((testCase) => testCase.id === input.testCaseId)
    : input.mode === "selected-case"
      ? qa.testCases.slice(0, 1)
      : qa.testCases;
  const generated: QaAutomationSpec[] = [];

  const tx = db.transaction(() => {
    if (selectedTypes.includes("functional")) {
      for (const testCase of targetCases) {
        generated.push(
          upsertQaAutomationSpec(db, {
            environment,
            metadata: buildFunctionalAutomationMetadata(testCase),
            projectId,
            requirementId: testCase.requirementId,
            target: "frontend",
            testCaseId: testCase.id,
            title: `Functional: ${testCase.title}`,
            type: "functional",
          }),
        );
      }
    }

    if (selectedTypes.includes("performance")) {
      for (const testCase of targetCases.slice(0, Math.max(1, input.testCaseId ? 1 : 3))) {
        generated.push(
          upsertQaAutomationSpec(db, {
            environment,
            metadata: {
              ...buildFunctionalAutomationMetadata(testCase),
              thresholds: { navigationMs: 5000, p95Ms: 5000 },
            },
            projectId,
            requirementId: testCase.requirementId,
            target: "frontend",
            testCaseId: testCase.id,
            title: `Performance: ${testCase.title}`,
            type: "performance",
          }),
        );
      }
    }

    if (selectedTypes.includes("api")) {
      const contracts = listApiContracts(db, projectId);
      if (contracts.length) {
        for (const contract of contracts) {
          const contractData = parseJson<Record<string, unknown>>(contract.data_json, {});
          generated.push(
            upsertQaAutomationSpec(db, {
              environment,
              metadata: {
                contractId: String(contract.id),
                contractName: String(contract.name ?? contract.id),
                expectedStatuses: [200, 201, 400, 401],
                parityStatus: String(contract.parity_status ?? "unknown"),
                source: contractData,
              },
              projectId,
              requirementId: undefined,
              target: "api-contract",
              title: `API contract: ${String(contract.name ?? contract.id)}`,
              type: "api",
            }),
          );
        }
      } else {
        generated.push(
          upsertQaAutomationSpec(db, {
            environment,
            metadata: { endpoint: "/api/health", expectedStatuses: [200], source: "backend-health" },
            projectId,
            target: "backend",
            title: "API: backend health",
            type: "api",
          }),
        );
      }
    }

    if (selectedTypes.includes("load")) {
      generated.push(
        upsertQaAutomationSpec(db, {
          environment,
          metadata: {
            concurrency: 4,
            endpoint: "/api/health",
            expectedStatuses: [200],
            maxConcurrency: 8,
            warning: "Controlled Playwright API concurrency only; not high-scale load testing.",
          },
          projectId,
          target: "backend",
          title: "Load: backend health controlled concurrency",
          type: "load",
        }),
      );
    }

    createAuditEvent(db, {
      action: "qa.playwright.generated",
      actorRole: "Quality Engineer",
      details: { generatedCount: generated.length, mode: input.mode ?? "suite", types: selectedTypes },
      projectId,
      targetId: projectId,
      targetType: "qa_playwright",
    });
  });
  tx();

  return { generated, playwright: getQaPlaywrightWorkbench(db, projectId), qa: getQaWorkbench(db, projectId) };
}

export function getQaAutomationSpec(db: WorkbenchDb, specId: string): QaAutomationSpec {
  const row = db.prepare("select * from qa_automation_specs where id = ?").get(specId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Playwright automation spec was not found.");
  }
  return mapQaAutomationSpecRow(row);
}

export function listQaAutomationSpecs(db: WorkbenchDb, projectId: string): QaAutomationSpec[] {
  return (db
    .prepare("select * from qa_automation_specs where project_id = ? order by updated_at desc, title")
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaAutomationSpecRow);
}

export function listQaAutomationRuns(db: WorkbenchDb, projectId: string): QaAutomationRun[] {
  return (db
    .prepare("select * from qa_automation_runs where project_id = ? order by created_at desc limit 40")
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaAutomationRunRow);
}

export function listQaAutomationMetrics(db: WorkbenchDb, projectId: string): QaAutomationMetric[] {
  return (db
    .prepare(
      `select * from qa_automation_metrics
       where project_id = ?
       order by created_at desc
       limit 200`,
    )
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaAutomationMetricRow);
}

export function getQaAutomationRun(db: WorkbenchDb, runId: string): QaAutomationRun {
  const row = db.prepare("select * from qa_automation_runs where id = ?").get(runId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Playwright automation run was not found.");
  }
  return mapQaAutomationRunRow(row);
}

export function createQaAutomationRun(
  db: WorkbenchDb,
  input: {
    projectId: string;
    specId?: string;
    status?: QaAutomationStatus;
    startedAt?: string;
  },
): QaAutomationRun {
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into qa_automation_runs
      (id, project_id, spec_id, status, started_at, passed, failed, skipped, created_at)
     values (?, ?, ?, ?, ?, 0, 0, 0, ?)`,
  ).run(id, input.projectId, input.specId ?? null, normalizeAutomationStatus(input.status ?? "running"), input.startedAt ?? now, now);
  createAuditEvent(db, {
    action: "qa.playwright.run.started",
    actorRole: "Quality Engineer",
    details: { specId: input.specId },
    projectId: input.projectId,
    targetId: id,
    targetType: "qa_automation_run",
  });
  return getQaAutomationRun(db, id);
}

export function finishQaAutomationRun(
  db: WorkbenchDb,
  runId: string,
  patch: {
    durationMs?: number;
    error?: string;
    failed?: number;
    finishedAt?: string;
    jsonReportPath?: string;
    metrics?: Array<Omit<QaAutomationMetric, "createdAt" | "id" | "projectId" | "runId">>;
    passed?: number;
    reportPath?: string;
    skipped?: number;
    status: QaAutomationStatus;
    stderr?: string;
    stdout?: string;
    tracePath?: string;
  },
): QaAutomationRun {
  const current = getQaAutomationRun(db, runId);
  const finishedAt = patch.finishedAt ?? new Date().toISOString();
  db.prepare(
    `update qa_automation_runs
     set status = ?, finished_at = ?, duration_ms = ?, passed = ?, failed = ?, skipped = ?,
         report_path = ?, json_report_path = ?, trace_path = ?, stdout = ?, stderr = ?, error = ?
     where id = ?`,
  ).run(
    normalizeAutomationStatus(patch.status),
    finishedAt,
    Number.isFinite(patch.durationMs) ? Number(patch.durationMs) : null,
    Number(patch.passed ?? 0),
    Number(patch.failed ?? 0),
    Number(patch.skipped ?? 0),
    patch.reportPath ?? null,
    patch.jsonReportPath ?? null,
    patch.tracePath ?? null,
    truncateLog(patch.stdout),
    truncateLog(patch.stderr),
    truncateLog(patch.error),
    runId,
  );
  if (patch.metrics?.length) {
    const insertMetric = db.prepare(
      `insert into qa_automation_metrics
        (id, run_id, project_id, spec_id, metric_name, metric_value, unit, browser, target, journey_name, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const metric of patch.metrics) {
      insertMetric.run(
        randomUUID(),
        runId,
        current.projectId,
        metric.specId ?? current.specId ?? null,
        metric.metricName,
        metric.metricValue,
        metric.unit,
        metric.browser ?? null,
        metric.target ?? null,
        metric.journeyName ?? null,
        finishedAt,
      );
    }
  }
  createAuditEvent(db, {
    action: "qa.playwright.run.finished",
    actorRole: "Quality Engineer",
    details: { failed: patch.failed ?? 0, passed: patch.passed ?? 0, status: patch.status },
    projectId: current.projectId,
    targetId: runId,
    targetType: "qa_automation_run",
  });
  return getQaAutomationRun(db, runId);
}

export function attachQaAutomationRunToEvidence(
  db: WorkbenchDb,
  runId: string,
  input: {
    actorRole?: string;
    actualResult?: string;
    environment?: string;
    fileName?: string;
    localPath?: string;
    mimeType?: string;
    notes?: string;
  } = {},
) {
  const automationRun = getQaAutomationRun(db, runId);
  const spec = automationRun.specId ? getQaAutomationSpec(db, automationRun.specId) : undefined;
  if (!spec?.testCaseId) {
    return { automationRun, evidence: undefined, qaRun: undefined };
  }
  const qaRun = createQaTestRun(db, {
    actualResult:
      input.actualResult ??
      `Playwright ${spec.type} automation ${automationRun.status}. Passed: ${automationRun.passed}; failed: ${automationRun.failed}.`,
    durationMs: automationRun.durationMs,
    environment: input.environment ?? spec.environment,
    projectId: automationRun.projectId,
    status: automationRun.status === "passed" ? "passed" : automationRun.status === "failed" ? "failed" : "blocked",
    testCaseId: spec.testCaseId,
  });
  const evidence = createQaTestEvidence(db, {
    evidenceType: "file",
    fileName: input.fileName ?? "playwright-report.html",
    fileSize: input.localPath ? safeFileSize(input.localPath) : undefined,
    localPath: input.localPath,
    mimeType: input.mimeType ?? "text/html",
    notes: input.notes ?? `Playwright automation evidence for ${spec.title}.`,
    projectId: automationRun.projectId,
    runId: qaRun.id,
    testCaseId: spec.testCaseId,
  });
  return { automationRun, evidence, qaRun };
}

export function generateQaFromRequirements(
  db: WorkbenchDb,
  projectId: string,
  actorRole = "Functional Analyst",
): QaWorkbench {
  const requirements = extractFunctionalRequirements(db, projectId).filter(source => !source.sourceVersion || source.criterionId);
  const now = new Date().toISOString();
  const scenarioInsert = db.prepare(
    `insert into test_scenarios
      (id, project_id, requirement_id, title, description, priority, coverage_status, bdd_feature, bdd_rule, bdd_tags_json, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       id = test_scenarios.id`,
  );
  const caseInsert = db.prepare(
    `insert into test_cases
      (id, project_id, scenario_id, requirement_id, title, preconditions, expected_result, priority, status, bdd_given, bdd_when, bdd_then, bdd_tags_json, bdd_status, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       id = test_cases.id`,
  );
  const stepInsert = db.prepare(
    `insert into test_steps (id, test_case_id, step_order, action, expected_result)
     values (?, ?, ?, ?, ?)
     on conflict(id) do update set
       id = test_steps.id`,
  );
  const dataInsert = db.prepare(
    `insert into test_data_sets
      (id, project_id, test_case_id, name, data_json, classification, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       id = test_data_sets.id`,
  );

  const tx = db.transaction(() => {
    for (const requirement of requirements) {
      const sourceKey = `${slugifyId(requirement.id)}${requirement.criterionId ? `-${requirement.criterionId}` : ""}`;
      const scenarioId = scopedProjectArtifactId(projectId, `scenario-${sourceKey}`);
      const testCaseId = scopedProjectArtifactId(projectId, `tc-${sourceKey}-happy-path`);
      const existingCase = db.prepare("select id from test_cases where id = ?").get(testCaseId);
      const bdd = buildBddDraftForRequirement(requirement, {
        scenarioId,
        testCaseId,
      });
      scenarioInsert.run(
        scenarioId,
        projectId,
        requirement.id,
        cleanScenarioTitle(requirement.title, requirement.id),
        `Validate the customer and operations outcome for ${requirement.title.toLowerCase()}.`,
        requirement.priority ?? "Medium",
        "covered",
        bdd.feature,
        bdd.rule,
        json(bdd.tags),
        now,
        now,
      );
      caseInsert.run(
        testCaseId,
        projectId,
        scenarioId,
        requirement.id,
        cleanScenarioTitle(requirement.title, requirement.id),
        bdd.given,
        bdd.then,
        requirement.priority ?? "Medium",
        "ready",
        bdd.given,
        bdd.when,
        bdd.then,
        json(bdd.tags),
        "ready",
        now,
        now,
      );
      if (!existingCase) db.prepare("update test_cases set acceptance_criterion_id = ?, source_version = ? where id = ?").run(requirement.criterionId ?? null, requirement.sourceVersion ?? null, testCaseId);
      stepInsert.run(
        `${testCaseId}-step-1`,
        testCaseId,
        1,
        `Given ${bdd.given}`,
        "The stated preconditions are established.",
      );
      stepInsert.run(
        `${testCaseId}-step-2`,
        testCaseId,
        2,
        `When ${bdd.when}`,
        `Then ${bdd.then}`,
      );
      dataInsert.run(
        `${testCaseId}-data-1`,
        projectId,
        testCaseId,
        `${requirement.id} synthetic customer fixture`,
        json({
          channel: "MyMTN",
          customerId: `CUST-${requirement.id.replace(/\D+/g, "") || "001"}`,
          requirementId: requirement.id,
          reviewRequired: true,
        }),
        "Synthetic",
        now,
        now,
      );
      upsertTraceabilityLink(db, projectId, {
        fromLabel: `${requirement.id} ${requirement.title}`,
        fromType: "FRS requirement",
        id: `qa-${sourceKey}-test-case`,
        status: "complete",
        toLabel: `TC-${requirement.id}: ${requirement.title}`,
        toType: "QA Test Case",
      });
    }

    createAuditEvent(db, {
      action: "qa.generated_from_requirements",
      actorRole,
      details: { requirementCount: requirements.length },
      projectId,
      targetId: projectId,
      targetType: "qa_workbench",
    });
  });
  tx();

  return getQaWorkbench(db, projectId);
}

export function previewQaGeneration(db: WorkbenchDb, projectId: string) {
  const requirements = extractFunctionalRequirements(db, projectId);
  return {
    sourceFingerprint: createHash("sha256").update(json(requirements)).digest("hex"),
    drafts: requirements.filter(source => !source.sourceVersion || source.criterionId).map((requirement) => buildBddDraftForRequirement(requirement, {})),
  };
}

export function generateBddFromRequirements(
  db: WorkbenchDb,
  projectId: string,
  actorRole = "Functional Analyst",
): QaWorkbench {
  const qa = generateQaFromRequirements(db, projectId, actorRole);
  createAuditEvent(db, {
    action: "qa.bdd.generated_from_requirements",
    actorRole,
    details: { testCaseCount: qa.testCases.filter((testCase) => testCase.bddStatus !== "draft").length },
    projectId,
    targetId: projectId,
    targetType: "qa_workbench",
  });
  return qa;
}

export function createQaTestCase(
  db: WorkbenchDb,
  projectId: string,
  input: Partial<QaTestCase & { steps: Array<Partial<QaTestStep>>; dataSets: Array<Partial<QaTestDataSet>> }>,
) {
  getProject(db, projectId);
  const now = new Date().toISOString();
  const requirementId = input.requirementId?.trim() || "FR-NEW";
  const source = input.acceptanceCriterionId ? extractFunctionalRequirements(db, projectId).find(item => item.criterionId === input.acceptanceCriterionId && item.id === requirementId) : undefined;
  if (input.acceptanceCriterionId && !source) throw new HttpError(400, "Choose an acceptance criterion for this requirement in this project.");
  const rawScenarioId = input.scenarioId?.trim() || `scenario-${slugifyId(requirementId)}`;
  const scenarioId = scopedProjectArtifactId(projectId, rawScenarioId);
  const rawTestCaseId = input.id?.trim();
  const title = input.title?.trim() || `${requirementId} QA test case`;
  const generatedBdd = buildBddDraftForRequirement(
    { acceptanceCriteria: input.expectedResult ?? "", id: requirementId, title: title.replace(/^TC-[^:]+:\s*/i, "") },
    { scenarioId, testCaseId: rawTestCaseId ? scopedProjectArtifactId(projectId, rawTestCaseId) : undefined },
  );
  const bdd = {
    ...generatedBdd,
    given: input.bddGiven?.trim() || generatedBdd.given,
    when: input.bddWhen?.trim() || generatedBdd.when,
    then: input.bddThen?.trim() || generatedBdd.then,
    tags: input.bddTags?.length ? input.bddTags : generatedBdd.tags,
  };
  const normalizedBdd = normalizeBddDraft({
    ...bdd,
    scenarioId,
    scenarioTitle: title,
    testCaseId: rawTestCaseId ? scopedProjectArtifactId(projectId, rawTestCaseId) : undefined,
  });
  const scenario = db.prepare("select id, requirement_id from test_scenarios where project_id = ? and id = ?").get(projectId, scenarioId) as { id: string; requirement_id: string } | undefined;
  if (scenario && scenario.requirement_id !== requirementId) throw new HttpError(400, "The selected scenario belongs to a different requirement.");
  if (!scenario) {
    db.prepare(
      `insert into test_scenarios
        (id, project_id, requirement_id, title, description, priority, coverage_status, bdd_feature, bdd_rule, bdd_tags_json, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, 'covered', ?, ?, ?, ?, ?)`,
    ).run(
      scenarioId,
      projectId,
      requirementId,
      `${requirementId} generated QA scenario`,
      "Generated from test case creation.",
      normalizeQaPriority(input.priority),
      normalizedBdd.feature,
      normalizedBdd.rule,
      json(normalizedBdd.tags),
      now,
      now,
    );
  }
  const id = scopedProjectArtifactId(projectId, rawTestCaseId || `tc-${slugifyId(requirementId)}-${Date.now()}`);
  db.prepare(
    `insert into test_cases
      (id, project_id, scenario_id, requirement_id, title, preconditions, expected_result, priority, status, bdd_given, bdd_when, bdd_then, bdd_tags_json, bdd_status, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    scenarioId,
    requirementId,
    title,
    input.preconditions?.trim() || "Approved requirement and test data are available.",
    input.expectedResult?.trim() || "The expected business and system outcome is observed.",
    normalizeQaPriority(input.priority),
    normalizeTestCaseStatus(input.status),
    normalizedBdd.given,
    normalizedBdd.when,
    normalizedBdd.then,
    json(normalizedBdd.tags),
    normalizeBddStatus(input.bddStatus ?? "ready"),
    now,
    now,
  );
  db.prepare("update test_cases set acceptance_criterion_id = ?, source_version = ? where id = ?").run(source?.criterionId ?? null, source?.sourceVersion ?? null, id);
  for (const [index, step] of (input.steps?.length ? input.steps : [{ action: "Execute the test case.", expectedResult: "Expected result is observed." }]).entries()) {
    db.prepare(
      `insert into test_steps (id, test_case_id, step_order, action, expected_result)
       values (?, ?, ?, ?, ?)`,
    ).run(
      scopedProjectArtifactId(projectId, `${logicalArtifactId(id)}-step-${index + 1}`),
      id,
      index + 1,
      step.action?.trim() || "Execute the test case.",
      step.expectedResult?.trim() || "Expected result is observed.",
    );
  }
  for (const [index, dataSet] of (input.dataSets ?? []).entries()) {
    db.prepare(
      `insert into test_data_sets
        (id, project_id, test_case_id, name, data_json, classification, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      scopedProjectArtifactId(projectId, dataSet.id?.trim() || `${logicalArtifactId(id)}-data-${index + 1}`),
      projectId,
      id,
      dataSet.name?.trim() || "Synthetic fixture",
      json(dataSet.data ?? {}),
      normalizeDataClassification(dataSet.classification),
      now,
      now,
    );
  }
  createAuditEvent(db, {
    action: "qa.test_case.created",
    actorRole: "Functional Analyst",
    details: { requirementId, title: input.title },
    projectId,
    targetId: id,
    targetType: "test_case",
  });
  return getQaTestCase(db, id);
}

export function updateQaTestCase(
  db: WorkbenchDb,
  testCaseId: string,
  patch: Partial<QaTestCase> & { expectedRevision?: number },
) {
  const current = getQaTestCase(db, testCaseId);
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) throw new HttpError(409, "This test case changed. Reload before saving your revision.");
  for (const key of ["title", "requirementId", "preconditions", "expectedResult", "bddGiven", "bddWhen", "bddThen"] as const) {
    if (patch[key] !== undefined && typeof patch[key] !== "string") throw new HttpError(400, `${key} must be text.`);
  }
  if (patch.steps && (!Array.isArray(patch.steps) || !patch.steps.every(step => step && typeof step.action === "string" && typeof step.expectedResult === "string"))) throw new HttpError(400, "Steps must contain action and expectedResult text.");
  if (patch.dataSets && (!Array.isArray(patch.dataSets) || !patch.dataSets.every(data => data && typeof data.name === "string" && data.data !== undefined))) throw new HttpError(400, "Data sets must contain a name and JSON data.");
  const now = new Date().toISOString();
  const criterionId = patch.acceptanceCriterionId !== undefined ? patch.acceptanceCriterionId || undefined : current.acceptanceCriterionId;
  const source = criterionId ? extractFunctionalRequirements(db, getQaTestCaseProjectId(db, testCaseId)).find(item => item.criterionId === criterionId && item.id === (patch.requirementId ?? current.requirementId)) : undefined;
  if (criterionId && !source) throw new HttpError(400, "Choose an acceptance criterion for this requirement in this project.");
  const contentChanged = source?.sourceVersion !== current.sourceVersion || ["title", "requirementId", "acceptanceCriterionId", "preconditions", "expectedResult", "bddGiven", "bddWhen", "bddThen", "steps", "dataSets"]
    .some((key) => key in patch && JSON.stringify(patch[key as keyof QaTestCase]) !== JSON.stringify(current[key as keyof QaTestCase]));
  return db.transaction(() => {
  if (patch.requirementId && patch.requirementId !== current.requirementId) {
    const projectId = getQaTestCaseProjectId(db, testCaseId);
    let scenario = db.prepare("select id from test_scenarios where project_id = ? and requirement_id = ? order by id limit 1").get(projectId, patch.requirementId) as { id: string } | undefined;
    if (!scenario) {
      scenario = { id: scopedProjectArtifactId(projectId, `scenario-${randomUUID()}`) };
      db.prepare("insert into test_scenarios (id, project_id, requirement_id, title, description, priority, coverage_status, bdd_feature, bdd_rule, bdd_tags_json, created_at, updated_at) values (?, ?, ?, ?, ?, ?, 'covered', ?, '', '[]', ?, ?)")
        .run(scenario.id, projectId, patch.requirementId, patch.title ?? current.title, "Test case source reassigned by its author.", patch.priority ?? current.priority, patch.title ?? current.title, now, now);
    }
    db.prepare("update test_cases set scenario_id = ? where id = ?").run(scenario.id, testCaseId);
  }
  db.prepare("update test_cases set acceptance_criterion_id = ?, source_version = ? where id = ?").run(source?.criterionId ?? null, source?.sourceVersion ?? null, testCaseId);
  db.prepare(
    `update test_cases
     set title = coalesce(?, title),
         preconditions = coalesce(?, preconditions),
         expected_result = coalesce(?, expected_result),
         priority = coalesce(?, priority),
         status = coalesce(?, status),
         bdd_given = coalesce(?, bdd_given),
         bdd_when = coalesce(?, bdd_when),
         bdd_then = coalesce(?, bdd_then),
         bdd_tags_json = coalesce(?, bdd_tags_json),
         bdd_status = coalesce(?, bdd_status),
         requirement_id = coalesce(?, requirement_id), updated_at = ?, revision = revision + ?
     where id = ?`,
  ).run(
    patch.title?.trim() || null,
    patch.preconditions?.trim() || null,
    patch.expectedResult?.trim() || null,
    patch.priority ? normalizeQaPriority(patch.priority) : null,
    contentChanged ? "ready" : patch.status ? normalizeTestCaseStatus(patch.status) : null,
    patch.bddGiven?.trim() || null,
    patch.bddWhen?.trim() || null,
    patch.bddThen?.trim() || null,
    patch.bddTags ? json(normalizeBddTags(patch.bddTags)) : null,
    contentChanged ? "draft" : patch.bddStatus ? normalizeBddStatus(patch.bddStatus) : null,
    patch.requirementId?.trim() || null,
    now,
    contentChanged ? 1 : 0,
    testCaseId,
  );
  if (patch.steps) {
    db.prepare("delete from test_steps where test_case_id = ?").run(testCaseId);
    for (const [index, step] of patch.steps.entries()) {
      db.prepare("insert into test_steps (id, test_case_id, step_order, action, expected_result) values (?, ?, ?, ?, ?)")
        .run(randomUUID(), testCaseId, index + 1, step.action, step.expectedResult);
    }
  }
  if (patch.dataSets) {
    const projectId = getQaTestCaseProjectId(db, testCaseId);
    db.prepare("delete from test_data_sets where test_case_id = ?").run(testCaseId);
    for (const data of patch.dataSets) {
      db.prepare("insert into test_data_sets (id, project_id, test_case_id, name, data_json, classification, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(randomUUID(), projectId, testCaseId, data.name, json(data.data), normalizeDataClassification(data.classification), now, now);
    }
  }
  createAuditEvent(db, {
    action: "qa.test_case.updated",
    actorRole: "Functional Analyst",
    details: { patch: Object.keys(patch) },
    projectId: getQaTestCaseProjectId(db, testCaseId),
    targetId: testCaseId,
    targetType: "test_case",
  });
  return getQaTestCase(db, current.id);
  })();
}

export function createQaTestRun(
  db: WorkbenchDb,
  input: {
    actorRole?: string;
    actualResult?: string;
    durationMs?: number;
    environment?: string;
    evidenceId?: string;
    projectId?: string;
    status?: QaTestRun["status"];
    testCaseId: string;
  },
): QaTestRun {
  const testCase = getQaTestCase(db, input.testCaseId);
  const projectId = getQaTestCaseProjectId(db, input.testCaseId);
  if (input.projectId && input.projectId !== projectId) throw new HttpError(400, "Test case belongs to another project.");
  const now = new Date().toISOString();
  const status = normalizeTestRunStatus(input.status);
  const id = randomUUID();
  db.prepare(
    `insert into test_runs
      (id, project_id, test_case_id, environment, status, actual_result, evidence_id, duration_ms, created_at, case_revision)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.projectId ?? getQaTestCaseProjectId(db, input.testCaseId),
    input.testCaseId,
    input.environment?.trim() || "preprod",
    status,
    input.actualResult?.trim() || (status === "passed" ? "Observed result matched expected result." : "Run recorded."),
    input.evidenceId ?? null,
    Number.isFinite(input.durationMs) ? Number(input.durationMs) : null,
    now,
    testCase.revision,
  );
  db.prepare("update test_cases set status = ?, updated_at = ? where id = ?").run(
    status === "passed" ? "passed" : status === "failed" ? "failed" : testCase.status,
    now,
    input.testCaseId,
  );
  createAuditEvent(db, {
    action: "qa.test_run.recorded",
    actorRole: input.actorRole ?? "Quality Engineer",
    details: { environment: input.environment, status },
    projectId: input.projectId ?? getQaTestCaseProjectId(db, input.testCaseId),
    targetId: id,
    targetType: "test_run",
  });
  return mapQaTestRunRow(db.prepare("select * from test_runs where id = ?").get(id) as Record<string, unknown>);
}

export function createQaTestEvidence(
  db: WorkbenchDb,
  input: {
    adoAttachmentUrl?: string;
    adoWebUrl?: string;
    evidenceType?: QaTestEvidence["evidenceType"];
    fileSize?: number;
    fileName?: string;
    localPath?: string;
    mimeType?: string;
    notes?: string;
    projectId?: string;
    runId?: string;
    thumbnailPath?: string;
    testCaseId: string;
  },
): QaTestEvidence {
  getQaTestCase(db, input.testCaseId);
  if (input.runId) {
    const run = getQaTestRun(db, input.runId);
    if (run.testCaseId !== input.testCaseId) {
      throw new HttpError(400, "Evidence runId does not belong to the supplied testCaseId.");
    }
  }
  const projectId = input.projectId ?? getQaTestCaseProjectId(db, input.testCaseId);
  if (projectId !== getQaTestCaseProjectId(db, input.testCaseId)) throw new HttpError(400, "Evidence test case belongs to another project.");
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into test_evidence
      (id, project_id, test_case_id, run_id, file_name, evidence_type, local_path, mime_type, file_size, thumbnail_path, ado_attachment_url, ado_web_url, notes, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    input.testCaseId,
    input.runId ?? null,
    input.fileName?.trim() || "manual-evidence.md",
    normalizeEvidenceType(input.evidenceType),
    input.localPath ?? null,
    input.mimeType?.trim() || null,
    Number.isFinite(input.fileSize) ? Number(input.fileSize) : null,
    input.thumbnailPath ?? null,
    input.adoAttachmentUrl ?? null,
    input.adoWebUrl ?? null,
    input.notes?.trim() || "Evidence captured in the QA workbench.",
    now,
  );
  createAuditEvent(db, {
    action: "qa.evidence.created",
    actorRole: "Functional Analyst",
    details: { fileName: input.fileName, testCaseId: input.testCaseId },
    projectId,
    targetId: id,
    targetType: "test_evidence",
  });
  return mapQaEvidenceRow(db.prepare("select * from test_evidence where id = ?").get(id) as Record<string, unknown>);
}

export function getQaEvidence(db: WorkbenchDb, evidenceId: string): QaTestEvidence {
  const row = db.prepare("select * from test_evidence where id = ?").get(evidenceId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "QA evidence was not found.");
  }
  return mapQaEvidenceRow(row);
}

export function setQaEvidenceAdoMetadata(
  db: WorkbenchDb,
  evidenceId: string,
  patch: {
    adoAttachmentUrl?: string;
    adoWebUrl?: string;
  },
) {
  db.prepare(
    `update test_evidence
     set ado_attachment_url = coalesce(?, ado_attachment_url),
         ado_web_url = coalesce(?, ado_web_url)
     where id = ?`,
  ).run(patch.adoAttachmentUrl ?? null, patch.adoWebUrl ?? null, evidenceId);
  return getQaEvidence(db, evidenceId);
}

export function createQaDefect(
  db: WorkbenchDb,
  input: {
    projectId?: string;
    severity?: QaDefect["severity"];
    status?: QaDefect["status"];
    testCaseId: string;
    title?: string;
    owner?: string;
    notes?: string;
  },
): QaDefect {
  getQaTestCase(db, input.testCaseId);
  const projectId = input.projectId ?? getQaTestCaseProjectId(db, input.testCaseId);
  if (projectId !== getQaTestCaseProjectId(db, input.testCaseId)) throw new HttpError(400, "Defect test case belongs to another project.");
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into defects
      (id, project_id, test_case_id, title, severity, status, created_at, updated_at, owner, notes)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    input.testCaseId,
    input.title?.trim() || "QA defect requires triage",
    normalizeDefectSeverity(input.severity),
    normalizeDefectStatus(input.status),
    now,
    now,
    input.owner?.trim() ?? "",
    input.notes?.trim() ?? "",
  );
  createAuditEvent(db, {
    action: "qa.defect.created",
    actorRole: "Functional Analyst",
    details: { severity: input.severity, testCaseId: input.testCaseId, title: input.title },
    projectId,
    targetId: id,
    targetType: "defect",
  });
  return mapQaDefectRow(db.prepare("select * from defects where id = ?").get(id) as Record<string, unknown>);
}

export function updateQaDefect(db: WorkbenchDb, projectId: string, id: string, patch: Partial<QaDefect>, actorRole: string) {
  const row = db.prepare("select * from defects where id = ? and project_id = ?").get(id, projectId) as Record<string, unknown> | undefined;
  if (!row) throw new HttpError(404, "Defect was not found in this project.");
  const current = mapQaDefectRow(row);
  const status = patch.status ?? current.status;
  const resolution = patch.resolution?.trim() ?? current.resolution ?? "";
  const retestRunId = patch.retestRunId || current.retestRunId;
  if (["closed", "retested"].includes(status)) {
    const run = retestRunId ? getQaTestRun(db, retestRunId) : undefined;
    const testCase = getQaTestCase(db, current.testCaseId);
    if (!run || run.testCaseId !== testCase.id || run.status !== "passed" || run.caseRevision !== testCase.revision || run.createdAt < current.createdAt) {
      throw new HttpError(409, "Select a passing retest of the current test revision after the defect was created.");
    }
    if (!resolution) throw new HttpError(400, "A resolution is required before closing a defect.");
  }
  if (status === "risk accepted" && (!resolution || !["Admin", "QA Lead", "Business Lead"].includes(actorRole))) {
    throw new HttpError(403, "Risk acceptance requires a QA/Business Lead and documented rationale.");
  }
  db.prepare("update defects set title = ?, severity = ?, status = ?, owner = ?, notes = ?, resolution = ?, retest_run_id = ?, updated_at = ? where id = ?")
    .run(patch.title?.trim() || current.title, normalizeDefectSeverity(patch.severity ?? current.severity), normalizeDefectStatus(status), patch.owner ?? current.owner ?? "", patch.notes ?? current.notes ?? "", resolution, retestRunId ?? null, new Date().toISOString(), id);
  createAuditEvent(db, { action: "qa.defect.updated", actorRole, projectId, targetType: "defect", targetId: id, details: { status, resolution, retestRunId } });
  return mapQaDefectRow(db.prepare("select * from defects where id = ?").get(id) as Record<string, unknown>);
}

export function recordQaSignOff(db: WorkbenchDb, projectId: string, input: { actorRole: string; evidenceId: string; rationale: string; environment: string }) {
  if (!["Admin", "QA Lead", "Business Lead"].includes(input.actorRole)) throw new HttpError(403, "QA sign-off requires a QA or Business Lead.");
  if (!input.rationale.trim() || !input.environment.trim()) throw new HttpError(400, "Sign-off requires an environment and rationale.");
  const evidence = getQaEvidence(db, input.evidenceId);
  if (getQaTestCaseProjectId(db, evidence.testCaseId) !== projectId || (!evidence.localPath && !evidence.adoWebUrl && !evidence.adoAttachmentUrl)) {
    throw new HttpError(409, "Attach an evidence file or verified remote evidence before signing off. A generic note is not sufficient.");
  }
  const validation = validateQaGate(db, projectId, undefined, undefined, undefined, { requireSignOff: false, environment: input.environment });
  if (!validation.pass) throw new HttpError(409, validation.reasons.join(" "));
  const id = randomUUID();
  const revisionSignature = qaRevisionSignature(db, projectId);
  db.prepare("insert into qa_signoffs (id, project_id, actor_role, evidence_id, rationale, environment, revision_signature, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, projectId, input.actorRole, evidence.id, input.rationale.trim(), input.environment, revisionSignature, new Date().toISOString());
  createAuditEvent(db, { action: "qa.signoff.recorded", actorRole: input.actorRole, projectId, targetType: "qa_signoff", targetId: id, details: { evidenceId: evidence.id, environment: input.environment, revisionSignature } });
  return { id, revisionSignature };
}

function qaRevisionSignature(db: WorkbenchDb, projectId: string) {
  const cases = db.prepare("select id, revision from test_cases where project_id = ? order by id").all(projectId);
  return createHash("sha256").update(json({ cases, requirements: extractFunctionalRequirements(db, projectId) })).digest("hex");
}

export function validateQaGate(
  db: WorkbenchDb,
  projectId: string,
  coverageRows = buildQaCoverageRows(db, projectId, listQaScenarios(db, projectId), listQaTestCases(db, projectId), listQaDefects(db, projectId)),
  defects = listQaDefects(db, projectId),
  evidence = listQaEvidence(db, projectId),
  options: { designOnly?: boolean; requireSignOff?: boolean; environment?: string } = {},
): GateValidation {
  const reasons: string[] = [];
  const signoff = db.prepare("select * from qa_signoffs where project_id = ? order by created_at desc, rowid desc limit 1").get(projectId) as Record<string, unknown> | undefined;
  const executionEnvironment = options.environment ?? (options.requireSignOff !== false && signoff ? String(signoff.environment) : undefined);
  if (!coverageRows.length) reasons.push("Define functional requirements and acceptance criteria before QA review.");
  const missingCoverage = coverageRows.filter((row) => row.coverageStatus === "missing");
  for (const row of missingCoverage) {
    reasons.push(`Missing QA coverage for ${row.requirementId}${row.acceptanceCriterionKey ? ` / ${row.acceptanceCriterionKey}` : ""}: ${row.requirementTitle}`);
  }
  for (const row of coverageRows.filter(row => row.sourceStale)) reasons.push(`Review changed source criteria and the linked tests for ${row.requirementId}${row.acceptanceCriterionKey ? ` / ${row.acceptanceCriterionKey}` : ""}.`);
  if (options.designOnly) return { pass: reasons.length === 0, reasons };
  for (const row of coverageRows.filter(row => row.sourceApproved === false)) reasons.push(`Approve the source requirement ${row.requirementId} before execution sign-off.`);
  for (const row of coverageRows.filter(row => row.apiEvidenceStatus === "missing")) reasons.push(`Current passing API contract evidence is required for ${row.requirementId}.`);
  for (const testCase of listQaTestCases(db, projectId)) {
    const latest = testCase.runs.find((run) => !executionEnvironment || run.environment === executionEnvironment);
    if (!latest || latest.status !== "passed" || latest.caseRevision !== testCase.revision) {
      reasons.push(`Passing execution of the current revision is required: ${testCase.title}`);
    } else if (!testCase.evidence.some((item) => item.runId === latest.id && item.evidenceType !== "note")) {
      reasons.push(`Run evidence is required: ${testCase.title}`);
    }
  }
  const unresolvedDefects = defects.filter(
    (defect) =>
      (defect.severity === "High" || defect.severity === "Critical") &&
      !["closed", "risk accepted"].includes(defect.status),
  );
  for (const defect of unresolvedDefects) {
    reasons.push(`Unresolved ${defect.severity.toLowerCase()} defect: ${defect.title}`);
  }
  const apiContracts = listApiContracts(db, projectId);
  for (const contract of apiContracts) {
    if (contract.parity_status === "mismatch" && Number(contract.risk_accepted) !== 1) {
      reasons.push(`API-linked QA evidence is blocked by unresolved contract mismatch: ${contract.name}`);
    }
  }
  if (options.requireSignOff !== false) {
    if (!signoff || signoff.revision_signature !== qaRevisionSignature(db, projectId)) reasons.push("A QA Lead must record UAT evidence and sign-off for the current test revisions.");
  }
  return { pass: reasons.length === 0, reasons };
}

export function recordQaGateResult(db: WorkbenchDb, projectId: string, gateName = "QA sign-off") {
  const gate = validateQaGate(db, projectId);
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into qa_gate_results (id, project_id, gate_name, state, reason, created_at)
     values (?, ?, ?, ?, ?, ?)`,
  ).run(id, projectId, gateName, gate.pass ? "pass" : "blocked", gate.reasons.join(" "), now);
  return { createdAt: now, gateName, id, reason: gate.reasons.join(" "), state: gate.pass ? "pass" : "blocked" };
}

export function listReferenceMaterials(
  db: WorkbenchDb,
  projectId: string,
  filters: {
    documentType?: string;
    sectionTitle?: string;
    stage?: StageKey | "all";
  } = {},
): ReferenceMaterial[] {
  void projectId;
  const rows = db
    .prepare("select * from reference_materials where project_id = ? order by access_level, source, title")
    .all(GLOBAL_STANDARDS_SCOPE_ID) as Array<Record<string, unknown>>;
  const sectionWords = tokenize(`${filters.sectionTitle ?? ""} ${filters.documentType ?? ""}`);

  return rows
    .map(mapReferenceMaterialRow)
    .filter(
      (reference) =>
        reference.stage === "all" || !filters.stage || filters.stage === "all" || reference.stage === filters.stage,
    )
    .sort((left, right) => scoreReference(right, filters.documentType, sectionWords) - scoreReference(left, filters.documentType, sectionWords))
    .filter(dedupeReferenceMaterial);
}

export function createReferenceMaterial(
  db: WorkbenchDb,
  projectId: string,
  input: Partial<ReferenceMaterial>,
): ReferenceMaterial {
  getProject(db, projectId);
  getProject(db, GLOBAL_STANDARDS_SCOPE_ID);
  const now = new Date().toISOString();
  const id = input.id?.trim() || randomUUID();
  const reference: ReferenceMaterial = {
    accessLevel: normalizeAccessLevel(input.accessLevel),
    documentType: input.documentType?.trim() || "All",
    id,
    lastVerifiedAt: input.lastVerifiedAt || now,
    owner: input.owner?.trim() || "Architecture Governance",
    sectionTags: normalizeTags(input.sectionTags ?? []),
    source: input.source?.trim() || "Custom",
    stage:
      input.stage === "standards" ||
      input.stage === "business" ||
      input.stage === "hla" ||
      input.stage === "quality"
        ? input.stage
        : "all",
    title: input.title?.trim() || "Untitled reference",
    type: input.type?.trim() || "Reference",
    url: input.url?.trim() || "",
  };

  db.prepare(
    `insert into reference_materials
      (id, project_id, title, type, source, stage, document_type, section_tags_json, url, access_level,
       owner, last_verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    reference.id,
    GLOBAL_STANDARDS_SCOPE_ID,
    reference.title,
    reference.type,
    reference.source,
    reference.stage,
    reference.documentType ?? null,
    json(reference.sectionTags),
    reference.url,
    reference.accessLevel,
    reference.owner,
    reference.lastVerifiedAt ?? now,
    now,
    now,
  );
  createAuditEvent(db, {
    action: "reference.created",
    actorRole: reference.owner,
    details: { source: reference.source, title: reference.title },
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    targetId: reference.id,
    targetType: "reference_material",
  });
  return getReferenceMaterial(db, reference.id);
}

export function updateReferenceMaterial(
  db: WorkbenchDb,
  referenceId: string,
  patch: Partial<ReferenceMaterial>,
): ReferenceMaterial {
  const current = getReferenceMaterial(db, referenceId);
  const now = new Date().toISOString();
  const next: ReferenceMaterial = {
    ...current,
    ...patch,
    accessLevel: patch.accessLevel ? normalizeAccessLevel(patch.accessLevel) : current.accessLevel,
    sectionTags: patch.sectionTags ? normalizeTags(patch.sectionTags) : current.sectionTags,
    stage:
      patch.stage === "standards" ||
      patch.stage === "business" ||
      patch.stage === "hla" ||
      patch.stage === "quality" ||
      patch.stage === "all"
        ? patch.stage
        : current.stage,
  };
  db.prepare(
    `update reference_materials
     set title = ?, type = ?, source = ?, stage = ?, document_type = ?, section_tags_json = ?, url = ?,
         access_level = ?, owner = ?, last_verified_at = ?, updated_at = ?
     where id = ?`,
  ).run(
    next.title,
    next.type,
    next.source,
    next.stage,
    next.documentType ?? null,
    json(next.sectionTags),
    next.url,
    next.accessLevel,
    next.owner,
    next.lastVerifiedAt ?? now,
    now,
    referenceId,
  );
  createAuditEvent(db, {
    action: "reference.updated",
    actorRole: next.owner,
    details: { source: next.source, title: next.title },
    projectId: getReferenceProjectId(db, referenceId),
    targetId: referenceId,
    targetType: "reference_material",
  });
  return getReferenceMaterial(db, referenceId);
}

export function getReferenceMaterial(db: WorkbenchDb, referenceId: string): ReferenceMaterial {
  const row = db.prepare("select * from reference_materials where id = ?").get(referenceId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Reference material was not found.");
  }
  return mapReferenceMaterialRow(row);
}

export function attachSectionReference(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
  referenceId: string,
) {
  getSection(db, documentId, sectionId);
  const document = getDocument(db, documentId);
  getReferenceMaterial(db, referenceId);
  const now = new Date().toISOString();
  const id = `${documentId}:${sectionId}:${referenceId}`;
  db.prepare(
    `insert into section_references (id, project_id, document_id, section_id, reference_id, created_at)
     values (?, ?, ?, ?, ?, ?)
     on conflict(id) do update set created_at = excluded.created_at`,
  ).run(id, document.project_id, documentId, sectionId, referenceId, now);
  createAuditEvent(db, {
    action: "section.reference.linked",
    actorRole: "Functional Analyst",
    details: { documentId, referenceId, sectionId },
    projectId: String(document.project_id),
    targetId: `${documentId}:${sectionId}`,
    targetType: "document_section",
  });
  return { createdAt: now, documentId, id, referenceId, sectionId };
}

export function listSectionReferences(db: WorkbenchDb, projectId: string) {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return db
    .prepare(
      `select sr.*, rm.title, rm.source, rm.url, rm.type
       from section_references sr
       join reference_materials rm on rm.id = sr.reference_id
       where sr.project_id in (${placeholders})
       order by sr.created_at desc`,
    )
    .all(...projectIds) as Array<Record<string, unknown>>;
}

export function createSectionVersion(
  db: WorkbenchDb,
  input: Omit<SectionVersion, "createdAt" | "id">,
): SectionVersion {
  const document = getDocument(db, input.documentId);
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into section_versions
      (id, project_id, document_id, section_id, event_type, actor_role, status, body_json, summary, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    document.project_id,
    input.documentId,
    input.sectionId,
    input.eventType,
    input.actorRole,
    input.status,
    json(input.body),
    input.summary,
    now,
  );
  return { ...input, createdAt: now, id };
}

export function listSectionVersions(db: WorkbenchDb, projectId: string, limit = 80): SectionVersion[] {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return (db
    .prepare(`select * from section_versions where project_id in (${placeholders}) order by created_at desc limit ?`)
    .all(...projectIds, limit) as Array<Record<string, unknown>>).map(mapSectionVersionRow);
}

export function listTraceabilityLinks(db: WorkbenchDb, projectId: string): TraceabilityLink[] {
  return (db
    .prepare("select * from traceability_links where project_id = ? order by status desc, from_type, from_label")
    .all(projectId) as Array<Record<string, unknown>>).map((row) => ({
    fromLabel: String(row.from_label),
    fromType: String(row.from_type),
    id: String(row.id),
    projectId: String(row.project_id),
    status: row.status as TraceabilityLink["status"],
    toLabel: String(row.to_label),
    toType: String(row.to_type),
  }));
}

export function getTraceabilityMap(db: WorkbenchDb, projectId: string) {
  const links = [...listTraceabilityLinks(db, projectId), ...structuredTraceabilityLinks(db, projectId)];
  const nodes = new Map<string, { id: string; label: string; type: string }>();
  for (const link of links) {
    nodes.set(link.fromId ?? `${link.fromType}:${link.fromLabel}`, {
      id: link.fromId ?? `${link.fromType}:${link.fromLabel}`,
      label: link.fromLabel,
      type: link.fromType,
    });
    nodes.set(link.toId ?? `${link.toType}:${link.toLabel}`, {
      id: link.toId ?? `${link.toType}:${link.toLabel}`,
      label: link.toLabel,
      type: link.toType,
    });
  }
  return {
    blockers: links
      .filter((link) => link.status !== "complete")
      .map((link) => `${link.fromLabel} -> ${link.toLabel} is ${link.status}.`),
    links,
    nodes: Array.from(nodes.values()),
  };
}

function structuredTraceabilityLinks(db: WorkbenchDb, projectId: string): TraceabilityLink[] {
  const requirements = listRequirementRecords(db, projectId), criteria = listCriterionRecords(db, projectId);
  if (!requirements.length) return [];
  const documents = listDocuments(db, projectId), cases = listQaTestCases(db, projectId);
  const links: TraceabilityLink[] = [];
  const target = (documentKey: string, sectionTitle: string, requirementId?: string): TraceabilityLink["fromTarget"] => {
    const document = documents.find(item => logicalArtifactId(item.id) === documentKey);
    const section = document?.sections.find(item => item.title === sectionTitle) ?? document?.sections[0];
    if (!document || !section) return undefined;
    return { stage: documentKey === "qa-assurance" ? "quality" : "business", documentId: document.id, sectionId: section.id, requirementId };
  };
  for (const requirement of requirements) {
    const business = requirement.kind === "business";
    const fromTarget = target(business ? "brs" : "frs", business ? "Business Requirements" : requirement.kind === "nonfunctional" ? "Non-Functional Requirement References" : "Functional Requirements", requirement.id);
    const add = (suffix: string, toType: string, toLabel: string, toTarget: TraceabilityLink["toTarget"], toId?: string, status: TraceabilityLink["status"] = "complete") => links.push({ id: `record:${requirement.id}:${suffix}`, projectId, fromId: requirement.id, fromLabel: `${requirement.key}: ${requirement.title}`, fromType: business ? "Business requirement" : "Functional requirement", fromTarget, toId, toType, toLabel, toTarget, status });
    if (business) {
      const children = requirements.filter(item => item.parentId === requirement.id);
      for (const child of children) add(child.id, "Functional requirement", `${child.key}: ${child.title}`, target("frs", "Functional Requirements", child.id), child.id);
      if (!children.length) add("missing-fr", "Functional requirement", "Add functional coverage", target("frs", "Functional Requirements"), undefined, "missing");
    } else {
      const linked = criteria.filter(item => item.requirementId === requirement.id);
      for (const criterion of linked) {
        const criterionTarget = target("frs", "Acceptance Criteria", requirement.id);
        add(criterion.id, "Acceptance criterion", `${criterion.key}: ${criterion.title}`, criterionTarget, criterion.id);
        const testCases = cases.filter(item => item.acceptanceCriterionId === criterion.id);
        const sourceVersion = `${requirement.id}:${requirement.revision}:${criterion.id}:${criterion.revision}`;
        const projectionChanged = Boolean(criterion.sourceDocumentId && criterion.sourceSectionId && getSection(db, criterion.sourceDocumentId, criterion.sourceSectionId).revision !== criterion.sourceRevision)
          || Boolean(requirement.sourceDocumentId && requirement.sourceSectionId && getSection(db, requirement.sourceDocumentId, requirement.sourceSectionId).revision !== requirement.sourceRevision);
        const qaTarget = target("qa-assurance", "Test Cases");
        for (const testCase of testCases) links.push({ id: `criterion:${criterion.id}:${testCase.id}`, projectId, fromId: criterion.id, fromLabel: `${criterion.key}: ${criterion.title}`, fromType: "Acceptance criterion", fromTarget: criterionTarget, toId: testCase.id, toLabel: testCase.title, toType: "Test case", toTarget: qaTarget ? { ...qaTarget, testCaseId: testCase.id, qaTab: "Cases" } : undefined, status: projectionChanged || testCase.sourceVersion !== sourceVersion ? "blocked" : "complete" });
        if (!testCases.length) links.push({ id: `criterion:${criterion.id}:missing-test`, projectId, fromId: criterion.id, fromLabel: `${criterion.key}: ${criterion.title}`, fromType: "Acceptance criterion", fromTarget: criterionTarget, toLabel: "Generate or link a test case", toType: "Test case", toTarget: qaTarget ? { ...qaTarget, qaTab: "Coverage" } : undefined, status: "missing" });
      }
      if (!linked.length) add("missing-ac", "Acceptance criterion", "Add acceptance criteria", target("frs", "Acceptance Criteria", requirement.id), undefined, "missing");
      if (!requirement.parentId) links.push({ id: `record:${requirement.id}:missing-br`, projectId, fromId: requirement.id, fromLabel: `${requirement.key}: ${requirement.title}`, fromType: "Functional requirement", fromTarget, toLabel: "Link business intent", toType: "Business requirement", toTarget: target("brs", "Business Requirements"), status: "missing" });
    }
    for (const [type, value] of [["eTOM", requirement.etom], ["SID", requirement.sid]]) {
      if (value) add(type, type, value, fromTarget, `${type}:${value}`, requirement.mappingStatus === "approved" ? "complete" : "blocked");
    }
  }
  return links;
}

export function createAuditEvent(
  db: WorkbenchDb,
  {
    action,
    actorRole,
    details = {},
    projectId,
    targetId,
    targetType,
  }: {
    action: string;
    actorRole: string;
    details?: Record<string, unknown>;
    projectId: string;
    targetId: string;
    targetType: string;
  },
) {
  const now = new Date().toISOString();
  const id = randomUUID();
  const actor = getRequestActor();
  db.prepare(
    `insert into audit_events
      (id, project_id, actor_role, action, target_type, target_id, details_json, created_at, actor_user_id, actor_name)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    actorRole,
    action,
    targetType,
    targetId,
    json(details),
    now,
    actor?.userId ?? null,
    actor?.name ?? null,
  );
  // Durable domain notifications share the artifact transaction. They remain
  // available after a disconnect, independently of the legacy in-memory bus.
  if (!action.startsWith("harness.") && db.prepare("select name from sqlite_master where name='harness_events'").get()) {
    db.prepare(`insert into harness_events(run_id,project_id,type,data_json,created_at)
      select id,project_id,'domain.changed',?,? from harness_runs
      where (? = ? or project_id = ?) and status not in ('completed','failed','cancelled')`)
      .run(json({auditId:id,action,targetId,targetType,actorRole}),now,projectId,GLOBAL_STANDARDS_SCOPE_ID,projectId);
  }
  const auditEvent = {
    action,
    actorName: actor?.name,
    actorRole,
    actorUserId: actor?.userId,
    createdAt: now,
    details,
    id,
    projectId,
    targetId,
    targetType,
  };
  publishWorkbenchEvent({ data: { auditEvent }, projectId, type: "audit.created" });
  return auditEvent;
}

export function listAuditEvents(db: WorkbenchDb, projectId: string, limit = 100) {
  const projectIds = scopedProjectIdsWithGlobalStandards(projectId);
  const placeholders = projectIds.map(() => "?").join(", ");
  return (db
    .prepare(`select * from audit_events where project_id in (${placeholders}) order by created_at desc limit ?`)
    .all(...projectIds, limit) as Array<Record<string, unknown>>).map((event) => ({
    ...event,
    details: parseJson(event.details_json, {}),
  }));
}

export type WorkbenchUser = {
  createdAt: string;
  displayName: string;
  email: string;
  id: string;
  role: string;
};

const AUTH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function countUsers(db: WorkbenchDb) {
  const row = db.prepare("select count(*) as count from users").get() as { count: number };
  return row.count;
}

export function createUser(
  db: WorkbenchDb,
  input: { displayName: string; email: string; password: string; role?: string },
): WorkbenchUser {
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "A valid email address is required.");
  }
  if (!displayName) {
    throw new HttpError(400, "A display name is required.");
  }
  if (input.password.length < 8) {
    throw new HttpError(400, "Password must be at least 8 characters.");
  }
  if (db.prepare("select id from users where email = ?").get(email)) {
    throw new HttpError(409, "A user with this email already exists.");
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(input.password, salt, 64).toString("hex");
  const role = input.role?.trim() || "Functional Analyst";
  db.prepare(
    `insert into users (id, email, display_name, role, password_hash, password_salt, created_at)
     values (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, email, displayName, role, hash, salt, now);
  return { createdAt: now, displayName, email, id, role };
}

export function verifyUserCredentials(db: WorkbenchDb, email: string, password: string): WorkbenchUser | undefined {
  const row = db
    .prepare("select * from users where email = ?")
    .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
  if (!row) {
    // Burn comparable time so missing users are indistinguishable from bad passwords.
    scryptSync(password, "missing-user-salt", 64);
    return undefined;
  }
  const expected = Buffer.from(String(row.password_hash), "hex");
  const actual = scryptSync(password, String(row.password_salt), 64);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return undefined;
  }
  return mapUserRow(row);
}

export function createAuthSession(db: WorkbenchDb, userId: string) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db.prepare(
    "insert into auth_sessions (token_hash, user_id, created_at, expires_at) values (?, ?, ?, ?)",
  ).run(hashSessionToken(token), userId, new Date(now).toISOString(), new Date(now + AUTH_SESSION_TTL_MS).toISOString());
  return { expiresAt: new Date(now + AUTH_SESSION_TTL_MS).toISOString(), token };
}

export function getSessionUser(db: WorkbenchDb, token: string): WorkbenchUser | undefined {
  if (!token) {
    return undefined;
  }
  const row = db
    .prepare(
      `select u.* , s.expires_at as session_expires_at
       from auth_sessions s join users u on u.id = s.user_id
       where s.token_hash = ?`,
    )
    .get(hashSessionToken(token)) as Record<string, unknown> | undefined;
  if (!row) {
    return undefined;
  }
  if (new Date(String(row.session_expires_at)).getTime() < Date.now()) {
    deleteAuthSession(db, token);
    return undefined;
  }
  return mapUserRow(row);
}

export function deleteAuthSession(db: WorkbenchDb, token: string) {
  db.prepare("delete from auth_sessions where token_hash = ?").run(hashSessionToken(token));
}

function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function mapUserRow(row: Record<string, unknown>): WorkbenchUser {
  return {
    createdAt: String(row.created_at),
    displayName: String(row.display_name),
    email: String(row.email),
    id: String(row.id),
    role: String(row.role),
  };
}

export type AgentStepRecord = {
  createdAt: string;
  detail?: string;
  id: string;
  kind: string;
  label: string;
  name: string;
  ordinal: number;
  status: "ok" | "error";
};

export type AgentRunRecord = {
  agentKind?: AgentKind;
  agentRole?: StageAgentRole;
  completedAt?: string;
  createdAt: string;
  handoffReason?: string;
  id: string;
  messageId?: string;
  parentRunId?: string;
  projectId: string;
  prompt: string;
  routingDecision?: AgentRoutingDecision;
  runtime?: string;
  sessionId?: string;
  skillId?: string;
  trace?: Record<string, unknown>;
  providerResponseId?: string;
  model?: string;
  source?: string;
  stageKey?: StageKey;
  status: string;
  stepCount: number;
  steps: AgentStepRecord[];
};

export function createAgentRun(
  db: WorkbenchDb,
  input: {
    agentKind?: AgentKind;
    agentRole?: StageAgentRole;
    handoffReason?: string;
    parentRunId?: string;
    projectId: string;
    prompt: string;
    routingDecision?: AgentRoutingDecision;
    runtime?: string;
    sessionId?: string;
    skillId?: string;
    stageKey?: StageKey;
  },
) {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `insert into agent_runs (
       id, project_id, session_id, parent_run_id, prompt, status, source, step_count,
       agent_role, agent_kind, stage_key, skill_id, routing_decision_json, handoff_reason, runtime,
       created_at
     )
     values (?, ?, ?, ?, ?, 'running', null, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.projectId,
    input.sessionId ?? null,
    input.parentRunId ?? null,
    input.prompt,
    input.agentRole ?? null,
    input.agentKind ?? null,
    input.stageKey ?? null,
    input.skillId ?? null,
    input.routingDecision ? JSON.stringify(input.routingDecision) : null,
    input.handoffReason ?? null,
    input.runtime ?? null,
    now,
  );
  return { createdAt: now, id };
}

export function recordAgentStep(
  db: WorkbenchDb,
  runId: string,
  step: { detail?: string; kind: string; label: string; name: string; status: "ok" | "error" },
): AgentStepRecord {
  const id = randomUUID();
  const now = new Date().toISOString();
  const countRow = db.prepare("select count(*) as count from agent_steps where run_id = ?").get(runId) as {
    count: number;
  };
  const ordinal = Number(countRow.count) + 1;
  db.prepare(
    `insert into agent_steps (id, run_id, ordinal, kind, name, label, detail, status, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, runId, ordinal, step.kind, step.name, step.label, step.detail ?? null, step.status, now);
  db.prepare("update agent_runs set step_count = ? where id = ?").run(ordinal, runId);
  return { createdAt: now, detail: step.detail, id, kind: step.kind, label: step.label, name: step.name, ordinal, status: step.status };
}

export function completeAgentRun(
  db: WorkbenchDb,
  runId: string,
  input: {
    messageId?: string;
    model?: string;
    providerResponseId?: string;
    runtime?: string;
    source?: string;
    status: string;
    trace?: Record<string, unknown>;
  },
) {
  db.prepare(
    `update agent_runs
     set status = ?, source = ?, message_id = ?, provider_response_id = ?, model = ?, runtime = coalesce(?, runtime), trace_json = ?, completed_at = ?
     where id = ?`,
  ).run(
    input.status,
    input.source ?? null,
    input.messageId ?? null,
    input.providerResponseId ?? null,
    input.model ?? null,
    input.runtime ?? null,
    input.trace ? JSON.stringify(input.trace) : null,
    new Date().toISOString(),
    runId,
  );
}

export function listAgentRuns(db: WorkbenchDb, projectId: string, limit = 20): AgentRunRecord[] {
  const runs = db
    .prepare("select * from agent_runs where project_id = ? order by created_at desc limit ?")
    .all(projectId, limit) as Array<Record<string, unknown>>;
  const stepStmt = db.prepare("select * from agent_steps where run_id = ? order by ordinal");
  return runs.map((run) => ({
    agentKind: run.agent_kind === "supervisor" || run.agent_kind === "stage_specialist" ? run.agent_kind : undefined,
    agentRole:
      run.agent_role === "supervisor" ||
      run.agent_role === "standards_specialist" ||
      run.agent_role === "business_specialist" ||
      run.agent_role === "architecture_specialist" ||
      run.agent_role === "qa_specialist"
        ? run.agent_role
        : undefined,
    completedAt: typeof run.completed_at === "string" ? run.completed_at : undefined,
    createdAt: String(run.created_at),
    handoffReason: typeof run.handoff_reason === "string" ? run.handoff_reason : undefined,
    id: String(run.id),
    messageId: typeof run.message_id === "string" ? run.message_id : undefined,
    parentRunId: typeof run.parent_run_id === "string" ? run.parent_run_id : undefined,
    projectId: String(run.project_id),
    prompt: String(run.prompt),
    routingDecision: parseJson<AgentRoutingDecision | undefined>(run.routing_decision_json, undefined),
    runtime: typeof run.runtime === "string" ? run.runtime : undefined,
    sessionId: typeof run.session_id === "string" ? run.session_id : undefined,
    skillId: typeof run.skill_id === "string" ? run.skill_id : undefined,
    trace: parseJson<Record<string, unknown> | undefined>(run.trace_json, undefined),
    providerResponseId: typeof run.provider_response_id === "string" ? run.provider_response_id : undefined,
    model: typeof run.model === "string" ? run.model : undefined,
    source: typeof run.source === "string" ? run.source : undefined,
    stageKey:
      run.stage_key === "standards" || run.stage_key === "business" || run.stage_key === "hla" || run.stage_key === "quality"
        ? run.stage_key
        : undefined,
    status: String(run.status),
    stepCount: Number(run.step_count ?? 0),
    steps: (stepStmt.all(run.id) as Array<Record<string, unknown>>).map((step) => ({
      createdAt: String(step.created_at),
      detail: typeof step.detail === "string" ? step.detail : undefined,
      id: String(step.id),
      kind: String(step.kind),
      label: String(step.label),
      name: String(step.name),
      ordinal: Number(step.ordinal),
      status: step.status === "error" ? "error" : "ok",
    })),
  }));
}

export type MonitorFinding = {
  detail?: string;
  documentId?: string;
  firstSeenAt?: string;
  key: string;
  lastSeenAt?: string;
  projectId: string;
  sectionId?: string;
  severity: "info" | "warning" | "critical";
  stageKey?: string;
  status?: "open" | "dismissed";
  suggestedPrompt?: string;
  title: string;
  type: string;
};

function mapMonitorFindingRow(row: Record<string, unknown>): MonitorFinding {
  return {
    detail: typeof row.detail === "string" ? row.detail : undefined,
    documentId: typeof row.document_id === "string" ? row.document_id : undefined,
    firstSeenAt: String(row.first_seen_at),
    key: String(row.key),
    lastSeenAt: String(row.last_seen_at),
    projectId: String(row.project_id),
    sectionId: typeof row.section_id === "string" ? row.section_id : undefined,
    severity: row.severity === "critical" ? "critical" : row.severity === "info" ? "info" : "warning",
    stageKey: typeof row.stage_key === "string" ? row.stage_key : undefined,
    status: row.status === "dismissed" ? "dismissed" : "open",
    suggestedPrompt: typeof row.suggested_prompt === "string" ? row.suggested_prompt : undefined,
    title: String(row.title),
    type: String(row.type),
  };
}

export function listProjectFindingRows(db: WorkbenchDb, projectId: string): MonitorFinding[] {
  return (db
    .prepare("select * from monitor_findings where project_id = ?")
    .all(projectId) as Array<Record<string, unknown>>).map(mapMonitorFindingRow);
}

export function listMonitorFindings(db: WorkbenchDb, projectId: string): MonitorFinding[] {
  return (db
    .prepare(
      `select * from monitor_findings
       where project_id = ? and status = 'open'
       order by case severity when 'critical' then 0 when 'warning' then 1 else 2 end, first_seen_at`,
    )
    .all(projectId) as Array<Record<string, unknown>>).map(mapMonitorFindingRow);
}

export function insertMonitorFinding(db: WorkbenchDb, finding: MonitorFinding, now: string) {
  db.prepare(
    `insert into monitor_findings
       (key, project_id, type, severity, title, detail, document_id, section_id, stage_key,
        suggested_prompt, status, first_seen_at, last_seen_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
  ).run(
    finding.key,
    finding.projectId,
    finding.type,
    finding.severity,
    finding.title,
    finding.detail ?? null,
    finding.documentId ?? null,
    finding.sectionId ?? null,
    finding.stageKey ?? null,
    finding.suggestedPrompt ?? null,
    now,
    now,
  );
}

export function touchMonitorFinding(db: WorkbenchDb, finding: MonitorFinding, now: string) {
  db.prepare(
    `update monitor_findings
     set severity = ?, title = ?, detail = ?, document_id = ?, section_id = ?, stage_key = ?,
         suggested_prompt = ?, last_seen_at = ?
     where key = ?`,
  ).run(
    finding.severity,
    finding.title,
    finding.detail ?? null,
    finding.documentId ?? null,
    finding.sectionId ?? null,
    finding.stageKey ?? null,
    finding.suggestedPrompt ?? null,
    now,
    finding.key,
  );
}

export function deleteMonitorFinding(db: WorkbenchDb, key: string) {
  db.prepare("delete from monitor_findings where key = ?").run(key);
}

export function dismissMonitorFinding(db: WorkbenchDb, key: string): MonitorFinding {
  const row = db.prepare("select * from monitor_findings where key = ?").get(key) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Monitor finding was not found.");
  }
  db.prepare("update monitor_findings set status = 'dismissed' where key = ?").run(key);
  return { ...mapMonitorFindingRow(row), status: "dismissed" };
}

export function insertWebhookEvent(
  db: WorkbenchDb,
  input: {
    dedupeKey: string;
    eventId: string;
    eventType: string;
    normalized: Record<string, unknown>;
    payload: Record<string, unknown>;
    projectId: string;
    source: "ado";
    workItemId?: string;
  },
): { duplicate: boolean; event: WebhookEvent } {
  getProject(db, input.projectId);
  const existing = getWebhookEventByDedupeKey(db, input.dedupeKey);
  if (existing) {
    return { duplicate: true, event: existing };
  }

  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `insert into webhook_events
      (id, project_id, source, source_event_id, event_type, work_item_id, dedupe_key,
       payload_json, normalized_json, decision, status, reason, actions_created, auto_executed,
       created_at, processed_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, null, 'received', '', 0, 0, ?, null)`,
  ).run(
    id,
    input.projectId,
    input.source,
    input.eventId,
    input.eventType,
    input.workItemId ?? null,
    input.dedupeKey,
    json(input.payload),
    json(input.normalized),
    now,
  );

  createAuditEvent(db, {
    action: "webhook.received",
    actorRole: "Webhook",
    details: {
      eventId: input.eventId,
      eventType: input.eventType,
      source: input.source,
      workItemId: input.workItemId,
    },
    projectId: input.projectId,
    targetId: id,
    targetType: "webhook_event",
  });

  const event = getWebhookEvent(db, id);
  publishWorkbenchEvent({ data: { webhookEvent: event }, projectId: input.projectId, type: "webhook.received" });
  return { duplicate: false, event };
}

export function updateWebhookEventResult(
  db: WorkbenchDb,
  eventId: string,
  input: {
    actionsCreated?: number;
    autoExecuted?: number;
    decision?: WebhookDecision;
    reason?: string;
    status?: WebhookEventStatus;
  },
) {
  const now = new Date().toISOString();
  db.prepare(
    `update webhook_events
     set decision = coalesce(?, decision),
         status = coalesce(?, status),
         reason = coalesce(?, reason),
         actions_created = coalesce(?, actions_created),
         auto_executed = coalesce(?, auto_executed),
         processed_at = ?
     where id = ?`,
  ).run(
    input.decision ?? null,
    input.status ?? null,
    input.reason ?? null,
    Number.isFinite(input.actionsCreated) ? Number(input.actionsCreated) : null,
    Number.isFinite(input.autoExecuted) ? Number(input.autoExecuted) : null,
    now,
    eventId,
  );
  return getWebhookEvent(db, eventId);
}

export function getWebhookEvent(db: WorkbenchDb, eventId: string): WebhookEvent {
  const row = db.prepare("select * from webhook_events where id = ?").get(eventId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "Webhook event was not found.");
  }
  return mapWebhookEventRow(row);
}

export function getWebhookEventByDedupeKey(db: WorkbenchDb, dedupeKey: string): WebhookEvent | undefined {
  const row = db.prepare("select * from webhook_events where dedupe_key = ?").get(dedupeKey) as
    | Record<string, unknown>
    | undefined;
  return row ? mapWebhookEventRow(row) : undefined;
}

export function listWebhookEvents(db: WorkbenchDb, projectId: string, limit = 100): WebhookEvent[] {
  return (db
    .prepare("select * from webhook_events where project_id = ? order by created_at desc limit ?")
    .all(projectId, limit) as Array<Record<string, unknown>>).map(mapWebhookEventRow);
}

export function createApproval(db: WorkbenchDb, input: Parameters<typeof createApprovalRecord>[1]) {
  return db.transaction(() => createApprovalRecord(db, input))();
}
function createApprovalRecord(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    decision,
    documentId,
    reasons = [],
  }: {
    actorRole?: string;
    decision: string;
    documentId: string;
    reasons?: string[];
  },
) {
  const document = getDocument(db, documentId);
  const now = new Date().toISOString();
  const id = randomUUID();
  const blocked = reasons.length > 0 ? 1 : 0;
  db.prepare(
    `insert into approvals (id, project_id, document_id, role, decision, blocked, reasons_json, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, document.project_id, documentId, actorRole, decision, blocked, json(reasons), now);
  createAuditEvent(db, {
    action: blocked ? "approval.blocked" : "approval.recorded",
    actorRole,
    details: { decision, reasons },
    projectId: String(document.project_id),
    targetId: documentId,
    targetType: "document",
  });
  return {
    blocked: Boolean(blocked),
    createdAt: now,
    decision,
    documentId,
    id,
    reasons,
    role: actorRole,
  };
}

export function createSectionApproval(db: WorkbenchDb, input: Parameters<typeof createSectionApprovalRecord>[1]) {
  return db.transaction(() => createSectionApprovalRecord(db, input))();
}
function createSectionApprovalRecord(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    comment = "",
    decision,
    documentId,
    reasons = [],
    sectionId,
  }: {
    actorRole?: string;
    comment?: string;
    decision: string;
    documentId: string;
    reasons?: string[];
    sectionId: string;
  },
) {
  const document = getDocument(db, documentId);
  getSection(db, documentId, sectionId);
  const now = new Date().toISOString();
  const id = randomUUID();
  const blocked = reasons.length > 0 ? 1 : 0;
  db.prepare(
    `insert into section_approvals
      (id, project_id, document_id, section_id, role, decision, blocked, reasons_json, comment, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, document.project_id, documentId, sectionId, actorRole, decision, blocked, json(reasons), comment, now);

  if (!blocked && decision === "approved") {
    setSectionSyncMetadata(db, documentId, sectionId, {
      approvedAt: now,
      approvedBy: actorRole,
      approvedRevision: getSection(db, documentId, sectionId).revision,
    });
    const section = getSection(db, documentId, sectionId);
    createSectionVersion(db, {
      actorRole,
      body: section.body,
      documentId,
      eventType: "approval",
      sectionId,
      status: "Approved",
      summary: comment ? `Section approved: ${comment}` : "Section approved.",
    });
  }

  createAuditEvent(db, {
    action: blocked ? "section.approval.blocked" : "section.approval.recorded",
    actorRole,
    details: { comment, decision, reasons, sectionId },
    projectId: String(document.project_id),
    targetId: `${documentId}:${sectionId}`,
    targetType: "document_section",
  });
  return {
    blocked: Boolean(blocked),
    comment,
    createdAt: now,
    decision,
    documentId,
    id,
    reasons,
    role: actorRole,
    sectionId,
  };
}

export function getSectionSyncMetadata(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
): SectionSyncMetadata {
  const row = db
    .prepare("select * from section_sync_metadata where document_id = ? and section_id = ?")
    .get(documentId, sectionId) as Record<string, unknown> | undefined;

  if (!row) {
    return { syncStatus: "not posted" };
  }

  return {
    adoPageId: typeof row.ado_page_id === "string" ? row.ado_page_id : undefined,
    adoPageRestUrl: typeof row.ado_page_rest_url === "string" ? row.ado_page_rest_url : undefined,
    adoPageWebUrl: typeof row.ado_page_web_url === "string" ? row.ado_page_web_url : undefined,
    adoWikiPagePath: typeof row.ado_wiki_page_path === "string" ? row.ado_wiki_page_path : undefined,
    approvedAt: typeof row.approved_at === "string" ? row.approved_at : undefined,
    approvedBy: typeof row.approved_by === "string" ? row.approved_by : undefined,
    approvedRevision: typeof row.approved_revision === "number" ? row.approved_revision : undefined,
    etag: typeof row.etag === "string" ? row.etag : undefined,
    lastPushedAt: typeof row.last_pushed_at === "string" ? row.last_pushed_at : undefined,
    remoteUrl: typeof row.remote_url === "string" ? row.remote_url : undefined,
    syncStatus: (row.sync_status as SectionSyncMetadata["syncStatus"]) ?? "not posted",
  };
}

export function setSectionSyncMetadata(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
  patch: Partial<SectionSyncMetadata>,
) {
  const current = getSectionSyncMetadata(db, documentId, sectionId);
  const next: SectionSyncMetadata = {
    ...current,
    ...patch,
    syncStatus: patch.syncStatus ?? current.syncStatus ?? "not posted",
  };
  db.prepare(
    `insert into section_sync_metadata
      (document_id, section_id, ado_wiki_page_path, last_pushed_at, remote_url, sync_status, approved_by,
       approved_at, ado_page_id, ado_page_rest_url, ado_page_web_url, etag)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(document_id, section_id) do update set
       ado_wiki_page_path = excluded.ado_wiki_page_path,
       last_pushed_at = excluded.last_pushed_at,
       remote_url = excluded.remote_url,
       sync_status = excluded.sync_status,
       approved_by = excluded.approved_by,
       approved_at = excluded.approved_at,
       ado_page_id = excluded.ado_page_id,
       ado_page_rest_url = excluded.ado_page_rest_url,
       ado_page_web_url = excluded.ado_page_web_url,
       etag = excluded.etag`,
  ).run(
    documentId,
    sectionId,
    next.adoWikiPagePath ?? null,
    next.lastPushedAt ?? null,
    next.remoteUrl ?? null,
    next.syncStatus,
    next.approvedBy ?? null,
    next.approvedAt ?? null,
    next.adoPageId ?? null,
    next.adoPageRestUrl ?? null,
    next.adoPageWebUrl ?? null,
    next.etag ?? null,
  );
  db.prepare("update section_sync_metadata set approved_revision = ? where document_id = ? and section_id = ?").run(next.approvedRevision ?? null, documentId, sectionId);
  return getSectionSyncMetadata(db, documentId, sectionId);
}

export function buildChatContext(db: WorkbenchDb, context: Partial<ChatContext>): ChatContext {
  const activeStage = context.activeStage ?? "business";
  const projectId =
    activeStage === "standards" ? GLOBAL_STANDARDS_SCOPE_ID : context.projectId ?? getDefaultProjectId(db);
  const project = getProject(db, projectId);
  const stageDocuments = listDocuments(db, projectId).filter((document) => document.stageKey === activeStage);
  const requestedDocument = context.currentDocumentId
    ? stageDocuments.find((document) => document.id === context.currentDocumentId)
    : undefined;
  const currentDocument = requestedDocument ?? stageDocuments[0];
  const selectedSection =
    currentDocument?.sections.find((section) => section.id === context.selectedSectionId) ??
    currentDocument?.sections[0];
  const interviewProgress =
    currentDocument && selectedSection
      ? getStageInterviewProgress(db, projectId, {
          documentId: currentDocument.id,
          sectionId: selectedSection.id,
        })
      : undefined;
  const pendingDraftAction =
    currentDocument && selectedSection
      ? listPendingActions(db, projectId).find((action) => {
          if (action.type !== "replace_section_body" && action.type !== "append_section_paragraph") {
            return false;
          }
          const actionDocumentId = action.payload.documentId ?? action.payload.targetDocumentId;
          const actionSectionId = action.payload.sectionId ?? action.payload.targetSectionId;
          return (
            actionSectionId === selectedSection.id &&
            (!actionDocumentId || logicalArtifactId(actionDocumentId) === logicalArtifactId(currentDocument.id))
          );
        })
      : undefined;

  return {
    activeStage,
    templateDraftRequested: context.templateDraftRequested,
    adoProjectReference: context.adoProjectReference ?? String(project.ado_project_reference ?? ""),
    attachedUploadIds: context.attachedUploadIds ?? [],
    currentDocumentId: currentDocument?.id,
    currentRole: context.currentRole ?? String(project.current_role ?? "Functional Analyst"),
    interviewMode: context.interviewMode ?? true,
    interviewProgress,
    opco: DEFAULT_OPCO,
    pendingProposal: context.pendingProposal,
    pendingSectionDraft: pendingDraftAction
      ? { actionId: pendingDraftAction.id, title: pendingDraftAction.title, type: pendingDraftAction.type }
      : undefined,
    projectId,
    selectedSectionId: selectedSection?.id,
    summary: {
      documentTitle: currentDocument?.title,
      documentType: currentDocument?.type,
      opco: DEFAULT_OPCO,
      sectionBody: selectedSection?.body,
      sectionStatus: selectedSection?.status,
      sectionTitle: selectedSection?.title,
      interviewProgress,
      stageDocuments: stageDocuments.map((document) => ({
        id: document.id,
        sections: document.sections.map((section) => ({
          id: section.id,
          status: section.status,
          title: section.title,
        })),
        title: document.title,
        type: document.type,
      })),
      stageDocumentTypes: stageDocuments.map((document) => document.type),
      standardsPolicy: getActiveStandardsPolicy(db),
      templateContext: currentDocument && selectedSection ? getTemplateContext(db, currentDocument.id, selectedSection.id) : undefined,
      requirementRecords: activeStage !== "standards" ? listRequirementRecords(db, projectId) : [],
      acceptanceCriteria: activeStage !== "standards" ? listCriterionRecords(db, projectId) : [],
      stageTitle: stageTitleFor(activeStage),
      uploadCount: listUploads(db, projectId).length,
      selectedTestCase: activeStage === "quality" && context.currentTestCaseId
        ? listQaTestCases(db, projectId).find((item) => item.id === context.currentTestCaseId)
        : undefined,
      qaTab: activeStage === "quality" ? context.currentQaTab : undefined,
      architectureView: activeStage === "hla" ? context.currentArchitectureView : undefined,
      architectureStates: activeStage === "hla" && context.currentArchitectureView && db.prepare("select name from sqlite_master where type = 'table' and name = 'architecture_views'").get()
        ? db.prepare("select view_key as view, state_key as state, body, requirement_ids_json as requirementIds, revision from architecture_views where project_id = ? and view_key = ?").all(projectId, context.currentArchitectureView)
        : [],
    },
  };
}

export class HttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

function migrate(db: WorkbenchDb) {
  db.exec(`
    create table if not exists projects (
      id text primary key,
      name text not null,
      current_role text not null default 'Functional Analyst',
      ado_org_url text,
      ado_project_reference text,
      ado_project_id text,
      ado_project_name text,
      ado_project_rest_url text,
      ado_project_web_url text,
      wiki_id text,
      wiki_name text,
      wiki_rest_url text,
      wiki_web_url text,
      last_ado_sync_at text,
      sync_status text not null default 'local',
      openai_vector_store_id text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists documents (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      stage_key text not null,
      title text not null,
      type text not null,
      owner text not null,
      approver text not null,
      gate_name text not null,
      summary text not null,
      traceability_json text not null,
      approvals_json text not null,
      comments_json text not null,
      quality_checks_json text not null,
      sort_order integer not null default 0,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists document_sections (
      id text not null,
      document_id text not null references documents(id) on delete cascade,
      title text not null,
      status text not null,
      body_json text not null,
      badges_json text not null,
      sort_order integer not null default 0,
      updated_at text not null,
      primary key (id, document_id)
    );

    create table if not exists chat_sessions (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      stage_key text not null,
      document_id text,
      section_id text,
      title text not null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists chat_messages (
      id text primary key,
      session_id text not null references chat_sessions(id) on delete cascade,
      role text not null,
      text text not null,
      attachments_json text not null,
      created_at text not null
    );

    create table if not exists proposed_actions (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      session_id text not null references chat_sessions(id) on delete cascade,
      message_id text,
      type text not null,
      title text not null,
      rationale text not null,
      payload_json text not null,
      status text not null,
      created_at text not null,
      applied_at text
    );

    create table if not exists stage_interview_answers (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      session_id text references chat_sessions(id) on delete set null,
      message_id text references chat_messages(id) on delete set null,
      field_id text not null,
      stage_key text not null,
      document_id text not null,
      section_id text not null,
      answer_text text not null,
      actor_role text not null,
      created_at text not null,
      updated_at text not null,
      unique(project_id, document_id, section_id, field_id)
    );

    create table if not exists uploads (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      original_name text not null,
      mime_type text not null,
      size integer not null,
      local_path text not null,
      indexing_status text not null,
      extracted_text text,
      text_extraction_status text not null default 'pending',
      text_extraction_error text,
      openai_file_id text,
      openai_vector_store_id text,
      error text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists standards_documents (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      category text not null,
      title text not null,
      description text not null default '',
      upload_id text not null references uploads(id) on delete restrict,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists section_visuals (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      document_id text not null,
      section_id text not null,
      kind text not null,
      title text not null,
      alt_text text not null,
      placement text not null,
      paragraph_index integer,
      source_text text,
      upload_id text,
      local_path text,
      render_status text not null,
      render_mime_type text,
      ado_attachment_path text,
      ado_attachment_url text,
      ado_sync_status text not null default 'not posted',
      sort_order integer not null default 0,
      created_at text not null,
      updated_at text not null,
      foreign key (section_id, document_id) references document_sections(id, document_id) on delete cascade,
      foreign key (upload_id) references uploads(id) on delete set null
    );

    create table if not exists audit_events (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      actor_role text not null,
      action text not null,
      target_type text not null,
      target_id text not null,
      details_json text not null,
      created_at text not null
    );

    create table if not exists webhook_events (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      source text not null,
      source_event_id text not null,
      event_type text not null,
      work_item_id text,
      dedupe_key text not null unique,
      payload_json text not null,
      normalized_json text not null,
      decision text,
      status text not null,
      reason text not null default '',
      actions_created integer not null default 0,
      auto_executed integer not null default 0,
      created_at text not null,
      processed_at text
    );

    create table if not exists approvals (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      document_id text not null references documents(id) on delete cascade,
      role text not null,
      decision text not null,
      blocked integer not null,
      reasons_json text not null,
      created_at text not null
    );

    create table if not exists api_contracts (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      name text not null,
      parity_status text not null,
      risk_accepted integer not null default 0,
      data_json text not null,
      updated_at text not null
    );

    create table if not exists section_approvals (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      document_id text not null references documents(id) on delete cascade,
      section_id text not null,
      role text not null,
      decision text not null,
      blocked integer not null,
      reasons_json text not null,
      comment text not null default '',
      created_at text not null
    );

    create table if not exists section_sync_metadata (
      document_id text not null,
      section_id text not null,
      ado_wiki_page_path text,
      last_pushed_at text,
      remote_url text,
      sync_status text not null default 'not posted',
      approved_by text,
      approved_at text,
      ado_page_id text,
      ado_page_rest_url text,
      ado_page_web_url text,
      etag text,
      primary key (document_id, section_id),
      foreign key (section_id, document_id) references document_sections(id, document_id) on delete cascade
    );

    create table if not exists ado_remote_refs (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      kind text not null,
      ado_id text,
      name text,
      path text,
      rest_url text,
      web_url text,
      etag text,
      status text,
      local_type text,
      local_id text,
      last_synced_at text not null
    );

    create table if not exists reference_materials (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      title text not null,
      type text not null,
      source text not null,
      stage text not null,
      document_type text,
      section_tags_json text not null,
      url text not null,
      access_level text not null,
      owner text not null,
      last_verified_at text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists section_references (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      document_id text not null references documents(id) on delete cascade,
      section_id text not null,
      reference_id text not null references reference_materials(id) on delete cascade,
      created_at text not null,
      foreign key (section_id, document_id) references document_sections(id, document_id) on delete cascade
    );

    create table if not exists traceability_links (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      from_type text not null,
      from_label text not null,
      to_type text not null,
      to_label text not null,
      status text not null
    );

    create table if not exists test_scenarios (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      requirement_id text not null,
      title text not null,
      description text not null,
      priority text not null,
      coverage_status text not null,
      bdd_feature text,
      bdd_rule text,
      bdd_tags_json text not null default '[]',
      ado_suite_id text,
      ado_suite_web_url text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists test_cases (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      scenario_id text not null references test_scenarios(id) on delete cascade,
      requirement_id text not null,
      title text not null,
      preconditions text not null,
      expected_result text not null,
      priority text not null,
      status text not null,
      bdd_given text,
      bdd_when text,
      bdd_then text,
      bdd_tags_json text not null default '[]',
      bdd_status text not null default 'draft',
      ado_test_case_id text,
      ado_test_case_web_url text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists test_steps (
      id text primary key,
      test_case_id text not null references test_cases(id) on delete cascade,
      step_order integer not null,
      action text not null,
      expected_result text not null
    );

    create table if not exists test_data_sets (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      test_case_id text not null references test_cases(id) on delete cascade,
      name text not null,
      data_json text not null,
      classification text not null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists test_runs (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      test_case_id text not null references test_cases(id) on delete cascade,
      environment text not null,
      status text not null,
      actual_result text not null,
      evidence_id text,
      duration_ms integer,
      created_at text not null
    );

    create table if not exists test_evidence (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      test_case_id text not null references test_cases(id) on delete cascade,
      run_id text references test_runs(id) on delete set null,
      file_name text not null,
      evidence_type text not null,
      local_path text,
      mime_type text,
      file_size integer,
      thumbnail_path text,
      ado_attachment_url text,
      ado_web_url text,
      notes text not null,
      created_at text not null
    );

    create table if not exists defects (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      test_case_id text not null references test_cases(id) on delete cascade,
      title text not null,
      severity text not null,
      status text not null,
      ado_bug_id text,
      ado_bug_web_url text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists qa_gate_results (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      gate_name text not null,
      state text not null,
      reason text not null,
      created_at text not null
    );

    create table if not exists qa_automation_specs (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      test_case_id text references test_cases(id) on delete set null,
      requirement_id text,
      type text not null,
      target text not null,
      title text not null,
      environment text not null,
      enabled integer not null default 1,
      spec_path text,
      metadata_json text not null default '{}',
      created_at text not null,
      updated_at text not null
    );

    create table if not exists qa_automation_runs (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      spec_id text references qa_automation_specs(id) on delete set null,
      status text not null,
      started_at text not null,
      finished_at text,
      duration_ms integer,
      passed integer not null default 0,
      failed integer not null default 0,
      skipped integer not null default 0,
      report_path text,
      json_report_path text,
      trace_path text,
      stdout text,
      stderr text,
      error text,
      created_at text not null
    );

    create table if not exists qa_automation_metrics (
      id text primary key,
      run_id text not null references qa_automation_runs(id) on delete cascade,
      project_id text not null references projects(id) on delete cascade,
      spec_id text references qa_automation_specs(id) on delete set null,
      metric_name text not null,
      metric_value real not null,
      unit text not null,
      browser text,
      target text,
      journey_name text,
      created_at text not null
    );

    create table if not exists section_versions (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      document_id text not null references documents(id) on delete cascade,
      section_id text not null,
      event_type text not null,
      actor_role text not null,
      status text not null,
      body_json text not null,
      summary text not null,
      created_at text not null,
      foreign key (section_id, document_id) references document_sections(id, document_id) on delete cascade
    );

    create table if not exists users (
      id text primary key,
      email text not null unique,
      display_name text not null,
      role text not null,
      password_hash text not null,
      password_salt text not null,
      created_at text not null
    );

    create table if not exists auth_sessions (
      token_hash text primary key,
      user_id text not null references users(id) on delete cascade,
      created_at text not null,
      expires_at text not null
    );

    create table if not exists agent_runs (
      id text primary key,
      project_id text not null references projects(id) on delete cascade,
      session_id text,
      message_id text,
      parent_run_id text references agent_runs(id) on delete cascade,
      prompt text not null,
      status text not null,
      source text,
      step_count integer not null default 0,
      agent_role text,
      agent_kind text,
      stage_key text,
      skill_id text,
      routing_decision_json text,
      handoff_reason text,
      runtime text,
      provider_response_id text,
      model text,
      trace_json text,
      created_at text not null,
      completed_at text
    );

    create table if not exists agent_steps (
      id text primary key,
      run_id text not null references agent_runs(id) on delete cascade,
      ordinal integer not null,
      kind text not null,
      name text not null,
      label text not null,
      detail text,
      status text not null,
      created_at text not null
    );

    create table if not exists monitor_findings (
      key text primary key,
      project_id text not null references projects(id) on delete cascade,
      type text not null,
      severity text not null,
      title text not null,
      detail text,
      document_id text,
      section_id text,
      stage_key text,
      suggested_prompt text,
      status text not null,
      first_seen_at text not null,
      last_seen_at text not null
    );
  `);
  ensureColumn(db, "projects", "ado_project_name", "text");
  ensureColumn(db, "projects", "ado_project_rest_url", "text");
  ensureColumn(db, "projects", "ado_project_web_url", "text");
  ensureColumn(db, "projects", "wiki_name", "text");
  ensureColumn(db, "projects", "wiki_rest_url", "text");
  ensureColumn(db, "projects", "wiki_web_url", "text");
  ensureColumn(db, "projects", "last_ado_sync_at", "text");
  ensureColumn(db, "section_sync_metadata", "ado_page_id", "text");
  ensureColumn(db, "section_sync_metadata", "ado_page_rest_url", "text");
  ensureColumn(db, "section_sync_metadata", "ado_page_web_url", "text");
  ensureColumn(db, "section_sync_metadata", "etag", "text");
  ensureColumn(db, "test_scenarios", "bdd_feature", "text");
  ensureColumn(db, "test_scenarios", "bdd_rule", "text");
  ensureColumn(db, "test_scenarios", "bdd_tags_json", "text not null default '[]'");
  ensureColumn(db, "test_cases", "bdd_given", "text");
  ensureColumn(db, "test_cases", "bdd_when", "text");
  ensureColumn(db, "test_cases", "bdd_then", "text");
  ensureColumn(db, "test_cases", "bdd_tags_json", "text not null default '[]'");
  ensureColumn(db, "test_cases", "bdd_status", "text not null default 'draft'");
  ensureColumn(db, "test_evidence", "run_id", "text references test_runs(id) on delete set null");
  ensureColumn(db, "test_evidence", "mime_type", "text");
  ensureColumn(db, "test_evidence", "file_size", "integer");
  ensureColumn(db, "test_evidence", "thumbnail_path", "text");
  ensureColumn(db, "test_evidence", "ado_attachment_url", "text");
  ensureColumn(db, "test_evidence", "ado_web_url", "text");
  ensureColumn(db, "section_visuals", "ado_sync_status", "text not null default 'not posted'");
  ensureColumn(db, "audit_events", "actor_user_id", "text");
  ensureColumn(db, "audit_events", "actor_name", "text");
  ensureColumn(db, "agent_runs", "parent_run_id", "text references agent_runs(id) on delete cascade");
  ensureColumn(db, "agent_runs", "agent_role", "text");
  ensureColumn(db, "agent_runs", "agent_kind", "text");
  ensureColumn(db, "agent_runs", "stage_key", "text");
  ensureColumn(db, "agent_runs", "skill_id", "text");
  ensureColumn(db, "agent_runs", "routing_decision_json", "text");
  ensureColumn(db, "agent_runs", "handoff_reason", "text");
  ensureColumn(db, "agent_runs", "runtime", "text");
  ensureColumn(db, "agent_runs", "provider_response_id", "text");
  ensureColumn(db, "agent_runs", "model", "text");
  ensureColumn(db, "agent_runs", "trace_json", "text");
  ensureColumn(db, "uploads", "extracted_text", "text");
  ensureColumn(db, "uploads", "text_extraction_status", "text not null default 'pending'");
  ensureColumn(db, "uploads", "text_extraction_error", "text");
  ensureColumn(db, "document_sections", "revision", "integer not null default 1");
  ensureColumn(db, "section_sync_metadata", "approved_revision", "integer");
  ensureColumn(db, "test_cases", "revision", "integer not null default 1");
  ensureColumn(db, "test_cases", "acceptance_criterion_id", "text");
  ensureColumn(db, "test_cases", "source_version", "text");
  ensureColumn(db, "test_runs", "case_revision", "integer not null default 1");
  ensureColumn(db, "defects", "owner", "text");
  ensureColumn(db, "defects", "notes", "text");
  ensureColumn(db, "defects", "resolution", "text");
  ensureColumn(db, "defects", "retest_run_id", "text");
  db.exec(`create table if not exists qa_signoffs (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    actor_role text not null, evidence_id text not null references test_evidence(id) on delete cascade, rationale text not null,
    environment text not null, revision_signature text not null, created_at text not null
  );
  create table if not exists contract_runs (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    contract_id text not null references api_contracts(id) on delete cascade, environment text not null,
    test_case_id text not null, result_json text not null, created_at text not null
  );`);
}

function seedDefaultProject(db: WorkbenchDb) {
  const count = db.prepare("select count(*) as count from projects").get() as { count: number };
  if (count.count > 0) {
    return;
  }

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(
      `insert into projects (id, name, current_role, created_at, updated_at)
       values (?, ?, ?, ?, ?)`,
    ).run(projectSeed.id, projectSeed.name, projectSeed.currentRole, now, now);
    insertSeedDocuments(db, projectSeed.id, projectDocumentSeeds, now);
    insertSeedTraceabilityLinks(db, projectSeed.id);
    insertSeedQaArtifacts(db, projectSeed.id, now);
    createAuditEvent(db, {
      action: "project.seeded",
      actorRole: "System",
      details: { source: "server/seed.ts" },
      projectId: projectSeed.id,
      targetId: projectSeed.id,
      targetType: "project",
    });
  });
  tx();
}

function ensureGlobalStandardsBaseline(db: WorkbenchDb) {
  const now = new Date().toISOString();
  db.prepare(
    `insert or ignore into projects (id, name, current_role, created_at, updated_at)
     values (?, ?, ?, ?, ?)`,
  ).run(GLOBAL_STANDARDS_SCOPE_ID, "Global Standards", "Admin", now, now);

  const defaultProjectId = getDefaultProjectId(db);
  const globalStandards = db.prepare("select id from documents where project_id = ? and stage_key = 'standards'").get(
    GLOBAL_STANDARDS_SCOPE_ID,
  ) as { id: string } | undefined;
  const defaultStandards = db.prepare("select id from documents where project_id = ? and stage_key = 'standards' order by sort_order, title limit 1").get(
    defaultProjectId,
  ) as { id: string } | undefined;

  const tx = db.transaction(() => {
    if (!globalStandards && defaultStandards?.id) {
      db.prepare("update documents set project_id = ?, updated_at = ? where id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        now,
        defaultStandards.id,
      );
      db.prepare("update section_visuals set project_id = ?, updated_at = ? where document_id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        now,
        defaultStandards.id,
      );
      db.prepare("update section_versions set project_id = ? where document_id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        defaultStandards.id,
      );
      db.prepare("update approvals set project_id = ? where document_id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        defaultStandards.id,
      );
      db.prepare("update section_approvals set project_id = ? where document_id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        defaultStandards.id,
      );
      db.prepare("update section_references set project_id = ? where document_id = ?").run(
        GLOBAL_STANDARDS_SCOPE_ID,
        defaultStandards.id,
      );
    }

    const standardsAfterPromotion = db.prepare("select id from documents where project_id = ? and stage_key = 'standards'").get(
      GLOBAL_STANDARDS_SCOPE_ID,
    ) as { id: string } | undefined;
    if (!standardsAfterPromotion) {
      insertSeedDocuments(db, GLOBAL_STANDARDS_SCOPE_ID, standardsDocumentSeeds, now);
    }

    promoteDefaultStandardsDocuments(db, defaultProjectId, now);
    ensureGlobalReferenceMaterials(db, defaultProjectId, now);
    reconcileSeedReferenceStages(db, GLOBAL_STANDARDS_SCOPE_ID, now);
  });
  tx();
}

function promoteDefaultStandardsDocuments(db: WorkbenchDb, defaultProjectId: string, now: string) {
  const defaultStandardsDocuments = db
    .prepare("select id, upload_id from standards_documents where project_id = ?")
    .all(defaultProjectId) as Array<{ id: string; upload_id: string }>;
  if (!defaultStandardsDocuments.length) {
    return;
  }

  const uploadIds = defaultStandardsDocuments.map((document) => document.upload_id);
  const updateUpload = db.prepare("update uploads set project_id = ?, updated_at = ? where id = ?");
  for (const uploadId of uploadIds) {
    updateUpload.run(GLOBAL_STANDARDS_SCOPE_ID, now, uploadId);
  }
  db.prepare("update standards_documents set project_id = ?, updated_at = ? where project_id = ?").run(
    GLOBAL_STANDARDS_SCOPE_ID,
    now,
    defaultProjectId,
  );
}

function ensureGlobalReferenceMaterials(db: WorkbenchDb, defaultProjectId: string, now: string) {
  const globalCount = db.prepare("select count(*) as count from reference_materials where project_id = ?").get(
    GLOBAL_STANDARDS_SCOPE_ID,
  ) as { count: number };
  if (globalCount.count > 0) {
    return;
  }

  const defaultReferences = db
    .prepare("select * from reference_materials where project_id = ? order by source, title")
    .all(defaultProjectId) as Array<Record<string, unknown>>;

  if (!defaultReferences.length) {
    insertSeedReferenceMaterials(db, GLOBAL_STANDARDS_SCOPE_ID, now);
    return;
  }

  const insert = db.prepare(
    `insert or ignore into reference_materials
      (id, project_id, title, type, source, stage, document_type, section_tags_json, url, access_level,
       owner, last_verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const reference of defaultReferences) {
    const originalId = String(reference.id);
    const suffix = originalId.includes(":") ? originalId.slice(originalId.lastIndexOf(":") + 1) : originalId;
    insert.run(
      `${GLOBAL_STANDARDS_SCOPE_ID}:${suffix}`,
      GLOBAL_STANDARDS_SCOPE_ID,
      reference.title,
      reference.type,
      reference.source,
      reference.stage,
      reference.document_type,
      reference.section_tags_json,
      reference.url,
      reference.access_level,
      reference.owner,
      reference.last_verified_at ?? now,
      now,
      now,
    );
  }
}

export function reconcileSeedDocuments(db: WorkbenchDb) {
  ensureGlobalStandardsBaseline(db);
  const projects = db.prepare("select id from projects where id <> ?").all(GLOBAL_STANDARDS_SCOPE_ID) as Array<{ id: string }>;
  const documentExists = db.prepare("select id from documents where project_id = ? and id = ?");
  const sectionExists = db.prepare("select id from document_sections where document_id = ? and id = ?");
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    for (const project of projects) {
      if (project.id === projectSeed.id) insertSeedTraceabilityLinks(db, project.id);
      // Demo QA artifacts are reconciled separately and only for the default
      // demo workspace (reconcileSeedQaArtifacts); reseeding them here would
      // resurrect demo QA noise in real projects on every boot.

      for (const [documentIndex, document] of projectDocumentSeeds.entries()) {
        const documentId = seedDocumentIdForProject(project.id, document.id);
        const existingDocument = documentExists.get(project.id, documentId);

        const isDemo = project.id === projectSeed.id;
        if (!existingDocument) {
          insertSeedDocuments(db, project.id, [isDemo ? document : { ...document, comments: [], traceability: [], sections: document.sections.map((section) => ({ ...section, body: [], badges: [], status: "Draft" })) }], now);
          continue;
        }

        db.prepare("update documents set stage_key = ?, sort_order = ?, updated_at = ? where project_id = ? and id = ?").run(
          document.stageKey,
          documentIndex,
          now,
          project.id,
          documentId,
        );

        const sectionInsert = db.prepare(
          `insert into document_sections
            (id, document_id, title, status, body_json, badges_json, sort_order, updated_at)
           values (?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const [sectionIndex, section] of document.sections.entries()) {
          if (sectionExists.get(documentId, section.id)) {
            continue;
          }

          sectionInsert.run(
            section.id,
            documentId,
            section.title,
            isDemo ? section.status : "Draft",
            json(isDemo ? section.body : []),
            json(isDemo ? section.badges : []),
            sectionIndex,
            now,
          );
        }

        db.prepare("update documents set sort_order = coalesce(sort_order, ?) where id = ? and project_id = ?").run(
          documentIndex,
          documentId,
          project.id,
        );
      }
    }
  });
  tx();
}

function insertSeedDocuments(db: WorkbenchDb, projectId: string, documents: DocumentSeed[], now: string) {
  const documentInsert = db.prepare(
    `insert into documents
      (id, project_id, stage_key, title, type, owner, approver, gate_name, summary,
       traceability_json, approvals_json, comments_json, quality_checks_json, sort_order, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const sectionInsert = db.prepare(
    `insert into document_sections
      (id, document_id, title, status, body_json, badges_json, sort_order, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  documents.forEach((document, documentIndex) => {
    const documentId = seedDocumentIdForProject(projectId, document.id);
    documentInsert.run(
      documentId,
      projectId,
      document.stageKey,
      document.title,
      document.type,
      document.owner,
      document.approver,
      document.gate,
      document.summary,
      json(document.traceability),
      json(document.approvals),
      json(document.comments),
      json(document.qualityChecks),
      documentIndex,
      now,
      now,
    );

    document.sections.forEach((section, sectionIndex) => {
      sectionInsert.run(
        section.id,
        documentId,
        section.title,
        section.status,
        json(section.body),
        json(section.badges),
        sectionIndex,
        now,
      );
    });
  });
}

function stageTitleFor(stage: StageKey) {
  if (stage === "standards") {
    return "Standards Setup";
  }
  if (stage === "hla") {
    return "High-Level Architecture";
  }
  if (stage === "quality") {
    return "Quality Engineering";
  }
  return "Business Requirements";
}

function insertSeedReferenceMaterials(db: WorkbenchDb, projectId: string, now: string) {
  const insert = db.prepare(
    `insert or ignore into reference_materials
      (id, project_id, title, type, source, stage, document_type, section_tags_json, url, access_level,
       owner, last_verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const reference of referenceMaterialSeed) {
    insert.run(
      `${projectId}:${reference.id}`,
      projectId,
      reference.title,
      reference.type,
      reference.source,
      reference.stage,
      reference.documentType ?? "All",
      json(reference.sectionTags),
      reference.url,
      reference.accessLevel,
      reference.owner,
      now,
      now,
      now,
    );
  }
}

function reconcileSeedReferenceStages(db: WorkbenchDb, projectId: string, now: string) {
  const update = db.prepare("update reference_materials set stage = ?, updated_at = ? where project_id = ? and id = ?");

  for (const reference of referenceMaterialSeed) {
    update.run(reference.stage, now, projectId, `${projectId}:${reference.id}`);
  }
}

function reconcileSeedReferenceMetadata(db: WorkbenchDb) {
  const now = new Date().toISOString();
  const update = db.prepare(
    `update reference_materials
     set title = ?, type = ?, source = ?, stage = ?, document_type = ?, section_tags_json = ?,
         url = ?, access_level = ?, owner = ?, updated_at = ?
     where id = ?`,
  );

  const projects = db.prepare("select id from projects").all() as Array<{ id: string }>;
  for (const project of projects) {
    for (const reference of referenceMaterialSeed) {
      update.run(
        reference.title,
        reference.type,
        reference.source,
        reference.stage,
        reference.documentType ?? "All",
        json(reference.sectionTags),
        reference.url,
        reference.accessLevel,
        reference.owner,
        now,
        `${project.id}:${reference.id}`,
      );
    }
  }
}

function insertSeedTraceabilityLinks(db: WorkbenchDb, projectId: string) {
  const existing = db.prepare("select count(*) as count from traceability_links where project_id = ?").get(
    projectId,
  ) as { count: number };
  if (existing.count > 0) {
    return;
  }

  const insert = db.prepare(
    `insert into traceability_links (id, project_id, from_type, from_label, to_type, to_label, status)
     values (?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const link of traceabilitySeed) {
    insert.run(`${projectId}:${link.id}`, projectId, link.fromType, link.fromLabel, link.toType, link.toLabel, link.status);
  }
}

export function reconcileSeedQaArtifacts(db: WorkbenchDb, projectId?: string) {
  // Without an explicit target, only the default demo workspace is (re)seeded.
  // Reseeding every project on boot would resurrect demo QA noise in real
  // projects that intentionally start (or were cleaned) empty.
  const projects = projectId ? [{ id: projectId }] : [{ id: projectSeed.id }];
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    for (const project of projects) {
      if (project.id === GLOBAL_STANDARDS_SCOPE_ID) {
        continue;
      }
      insertSeedQaArtifacts(db, project.id, now);
    }
  });
  tx();
}

function insertSeedQaArtifacts(db: WorkbenchDb, projectId: string, now: string) {
  const existing = db.prepare("select count(*) as count from test_scenarios where project_id = ?").get(projectId) as
    | { count: number }
    | undefined;
  if (Number(existing?.count ?? 0) > 0) {
    return;
  }
  const scopeId = (id: string) => scopedProjectArtifactId(projectId, id);

  const scenarios = [
    {
      description: "Validate the customer can retrieve balance information through the approved digital channel.",
      id: "scenario-fr-001",
      priority: "Medium",
      requirementId: "FR-001",
      title: "FR-001 Balance enquiry journey",
    },
    {
      description: "Validate bundle purchase success, validation failure, unauthorized access, and API contract evidence.",
      id: "scenario-fr-002",
      priority: "High",
      requirementId: "FR-002",
      title: "FR-002 Bundle purchase journey",
    },
    {
      description: "Validate support ticket creation and customer reference visibility.",
      id: "scenario-fr-003",
      priority: "Medium",
      requirementId: "FR-003",
      title: "FR-003 Support ticket journey",
    },
  ];
  const testCases = [
    {
      expectedResult: "Customer balance details are retrieved and displayed with a traceable audit event.",
      id: "tc-fr-001-balance-success",
      preconditions: "Customer has an active account and valid channel session.",
      requirementId: "FR-001",
      scenarioId: "scenario-fr-001",
      status: "ready",
      title: "TC-FR-001 Balance enquiry success",
    },
    {
      expectedResult: "Bundle order is submitted, the API returns 201 created, and order status is shown to the customer.",
      id: "tc-fr-002-bundle-created",
      preconditions: "Customer is eligible, has consent, and product offering is available.",
      requirementId: "FR-002",
      scenarioId: "scenario-fr-002",
      status: "ready",
      title: "TC-FR-002 Bundle purchase created",
    },
    {
      expectedResult: "Trouble ticket is created and the customer receives a reference number.",
      id: "tc-fr-003-ticket-created",
      preconditions: "Customer is authenticated and provides valid issue details.",
      requirementId: "FR-003",
      scenarioId: "scenario-fr-003",
      status: "draft",
      title: "TC-FR-003 Support ticket creation",
    },
  ];

  const scenarioInsert = db.prepare(
    `insert into test_scenarios
      (id, project_id, requirement_id, title, description, priority, coverage_status, bdd_feature, bdd_rule, bdd_tags_json, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, 'covered', ?, ?, ?, ?, ?)`,
  );
  const caseInsert = db.prepare(
    `insert into test_cases
      (id, project_id, scenario_id, requirement_id, title, preconditions, expected_result, priority, status, bdd_given, bdd_when, bdd_then, bdd_tags_json, bdd_status, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const stepInsert = db.prepare(
    `insert into test_steps (id, test_case_id, step_order, action, expected_result)
     values (?, ?, ?, ?, ?)`,
  );
  const dataInsert = db.prepare(
    `insert into test_data_sets
      (id, project_id, test_case_id, name, data_json, classification, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const runInsert = db.prepare(
    `insert into test_runs
      (id, project_id, test_case_id, environment, status, actual_result, evidence_id, duration_ms, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const evidenceInsert = db.prepare(
    `insert into test_evidence
      (id, project_id, test_case_id, run_id, file_name, evidence_type, local_path, mime_type, file_size, thumbnail_path, ado_attachment_url, ado_web_url, notes, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const defectInsert = db.prepare(
    `insert into defects
      (id, project_id, test_case_id, title, severity, status, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const scenario of scenarios) {
    const scenarioId = scopeId(scenario.id);
    const bdd = buildBddDraftForRequirement(
      { acceptanceCriteria: "", id: scenario.requirementId, title: scenario.title },
      { scenarioId },
    );
    scenarioInsert.run(
      scenarioId,
      projectId,
      scenario.requirementId,
      scenario.title,
      scenario.description,
      scenario.priority,
      bdd.feature,
      bdd.rule,
      json(bdd.tags),
      now,
      now,
    );
  }

  for (const testCase of testCases) {
    const testCaseId = scopeId(testCase.id);
    const scenarioId = scopeId(testCase.scenarioId);
    const bdd = buildBddDraftForRequirement(
      { acceptanceCriteria: testCase.expectedResult, id: testCase.requirementId, title: testCase.title },
      { scenarioId, testCaseId },
    );
    caseInsert.run(
      testCaseId,
      projectId,
      scenarioId,
      testCase.requirementId,
      testCase.title,
      testCase.preconditions,
      testCase.expectedResult,
      testCase.requirementId === "FR-002" ? "High" : "Medium",
      testCase.status,
      bdd.given,
      bdd.when,
      bdd.then,
      json(bdd.tags),
      testCase.status === "draft" ? "draft" : "ready",
      now,
      now,
    );
    stepInsert.run(
      scopeId(`${testCase.id}-step-1`),
      testCaseId,
      1,
      "Start the journey using the defined actor, channel, and test data.",
      "The user is authenticated or rejected according to the acceptance criteria.",
    );
    stepInsert.run(
      scopeId(`${testCase.id}-step-2`),
      testCaseId,
      2,
      "Submit the request and capture the response, evidence, and traceability link.",
      testCase.expectedResult,
    );
    dataInsert.run(
      scopeId(`${testCase.id}-data-1`),
      projectId,
      testCaseId,
      `${testCase.requirementId} synthetic data`,
      json({
        channel: "MyMTN",
        customerId: `CUST-${testCase.requirementId.slice(-3)}`,
        expectedStatus: testCase.requirementId === "FR-002" ? 201 : 200,
        productOfferingId: testCase.requirementId === "FR-002" ? "BUNDLE-1GB" : undefined,
      }),
      "Synthetic",
      now,
      now,
    );
  }

  runInsert.run(
    scopeId("run-tc-fr-001-preprod"),
    projectId,
    scopeId("tc-fr-001-balance-success"),
    "preprod",
    "passed",
    "Balance enquiry returned the expected customer balance payload.",
    scopeId("evidence-tc-fr-001-api"),
    420,
    now,
  );
  evidenceInsert.run(
    scopeId("evidence-tc-fr-001-api"),
    projectId,
    scopeId("tc-fr-001-balance-success"),
    scopeId("run-tc-fr-001-preprod"),
    "balance-enquiry-preprod-api-run.json",
    "api-run",
    null,
    "application/json",
    null,
    null,
    null,
    null,
    "Preprod API run evidence captured for balance enquiry.",
    now,
  );
  defectInsert.run(
    scopeId("defect-tc-fr-002-parity"),
    projectId,
    scopeId("tc-fr-002-bundle-created"),
    "Bundle purchase contract parity evidence is pending",
    "High",
    "triaged",
    now,
    now,
  );
  db.prepare(
    `insert into qa_gate_results (id, project_id, gate_name, state, reason, created_at)
     values (?, ?, ?, ?, ?, ?)`,
  ).run(
    scopeId("qa-gate-initial"),
    projectId,
    "QA sign-off",
    "blocked",
    "UAT evidence and bundle purchase API evidence are still pending.",
    now,
  );
}

function listQaScenarios(db: WorkbenchDb, projectId: string): QaScenario[] {
  return (db
    .prepare("select * from test_scenarios where project_id = ? order by priority desc, requirement_id, title")
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaScenarioRow);
}

function listQaTestCases(db: WorkbenchDb, projectId: string): QaTestCase[] {
  const rows = db
    .prepare("select * from test_cases where project_id = ? order by requirement_id, title")
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((row) => hydrateQaTestCase(db, row));
}

function listQaDefects(db: WorkbenchDb, projectId: string): QaDefect[] {
  return (db
    .prepare("select * from defects where project_id = ? order by severity desc, updated_at desc")
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaDefectRow);
}

function listQaEvidence(db: WorkbenchDb, projectId: string): QaTestEvidence[] {
  return (db
    .prepare("select * from test_evidence where project_id = ? order by created_at desc")
    .all(projectId) as Array<Record<string, unknown>>).map(mapQaEvidenceRow);
}

function listQaGateResults(db: WorkbenchDb, projectId: string) {
  return db
    .prepare("select * from qa_gate_results where project_id = ? order by created_at desc limit 10")
    .all(projectId) as Array<Record<string, unknown>>;
}

function getQaTestCase(db: WorkbenchDb, testCaseId: string): QaTestCase {
  const row = db.prepare("select * from test_cases where id = ?").get(testCaseId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "QA test case was not found.");
  }
  return hydrateQaTestCase(db, row);
}

function getQaTestCaseProjectId(db: WorkbenchDb, testCaseId: string) {
  const row = db.prepare("select project_id from test_cases where id = ?").get(testCaseId) as
    | { project_id: string }
    | undefined;
  if (!row) {
    throw new HttpError(404, "QA test case was not found.");
  }
  return row.project_id;
}

export function getQaTestRun(db: WorkbenchDb, runId: string): QaTestRun {
  const row = db.prepare("select * from test_runs where id = ?").get(runId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new HttpError(404, "QA test run was not found.");
  }
  return mapQaTestRunRow(row);
}

function hydrateQaTestCase(db: WorkbenchDb, row: Record<string, unknown>): QaTestCase {
  const testCaseId = String(row.id);
  return {
    acceptanceCriterionId: typeof row.acceptance_criterion_id === "string" ? row.acceptance_criterion_id : undefined,
    sourceVersion: typeof row.source_version === "string" ? row.source_version : undefined,
    adoTestCaseId: typeof row.ado_test_case_id === "string" ? row.ado_test_case_id : undefined,
    adoTestCaseWebUrl: typeof row.ado_test_case_web_url === "string" ? row.ado_test_case_web_url : undefined,
    bddGiven: String(row.bdd_given ?? ""),
    bddStatus: normalizeBddStatus(String(row.bdd_status ?? "")),
    bddTags: normalizeBddTags(parseJson<string[]>(row.bdd_tags_json, [])),
    bddThen: String(row.bdd_then ?? ""),
    bddWhen: String(row.bdd_when ?? ""),
    dataSets: (db
      .prepare("select * from test_data_sets where test_case_id = ? order by name")
      .all(testCaseId) as Array<Record<string, unknown>>).map(mapQaDataSetRow),
    defects: (db
      .prepare("select * from defects where test_case_id = ? order by severity desc, updated_at desc")
      .all(testCaseId) as Array<Record<string, unknown>>).map(mapQaDefectRow),
    evidence: (db
      .prepare("select * from test_evidence where test_case_id = ? order by created_at desc")
      .all(testCaseId) as Array<Record<string, unknown>>).map(mapQaEvidenceRow),
    expectedResult: String(row.expected_result ?? ""),
    id: testCaseId,
    revision: Number(row.revision ?? 1),
    preconditions: String(row.preconditions ?? ""),
    priority: normalizeQaPriority(String(row.priority)),
    requirementId: String(row.requirement_id ?? ""),
    runs: (db
    .prepare("select * from test_runs where test_case_id = ? order by created_at desc, rowid desc")
      .all(testCaseId) as Array<Record<string, unknown>>).map(mapQaTestRunRow),
    scenarioId: String(row.scenario_id ?? ""),
    status: normalizeTestCaseStatus(String(row.status)),
    steps: (db
      .prepare("select * from test_steps where test_case_id = ? order by step_order")
      .all(testCaseId) as Array<Record<string, unknown>>).map(mapQaStepRow),
    title: String(row.title ?? ""),
  };
}

function buildQaCoverageRows(
  db: WorkbenchDb,
  projectId: string,
  scenarios: QaScenario[],
  testCases: QaTestCase[],
  defects: QaDefect[],
): QaCoverageRow[] {
  const requirements = extractFunctionalRequirements(db, projectId);
  const apiContracts = listApiContracts(db, projectId);
  return requirements.map((requirement) => {
    const requirementScenarios = scenarios.filter((scenario) => scenario.requirementId === requirement.id);
    const requirementCases = testCases.filter((testCase) => testCase.requirementId === requirement.id && (!requirement.criterionId || testCase.acceptanceCriterionId === requirement.criterionId));
    const sourceStale = requirement.sourceStale || Boolean(requirement.sourceVersion && requirementCases.some(testCase => testCase.sourceVersion !== requirement.sourceVersion));
    const requirementDefects = defects.filter((defect) =>
      requirementCases.some((testCase) => testCase.id === defect.testCaseId),
    );
    const openHighDefects = requirementDefects.some(
      (defect) =>
        (defect.severity === "High" || defect.severity === "Critical") &&
        !["closed", "risk accepted"].includes(defect.status),
    );
    const linkedContracts = apiContracts.filter(contract => {
      const data = parseJson<Record<string, unknown>>(contract.data_json, {});
      return String(data.linkedRequirement ?? "").match(/\bFR-\d+\b/gi)?.map(id => id.toUpperCase()).includes(requirement.id);
    });
    const apiMismatch = linkedContracts.some(
      (contract) => contract.parity_status === "mismatch" && Number(contract.risk_accepted) !== 1,
    );
    const riskAccepted = linkedContracts.some(
      (contract) => contract.parity_status === "mismatch" && Number(contract.risk_accepted) === 1,
    );
    return {
      acceptanceCriterionId: requirement.criterionId,
      acceptanceCriterionKey: requirement.criterionKey,
      sourceApproved: requirement.sourceApproved,
      sourceStale,
      acceptanceCriteria: requirement.acceptanceCriteria,
      apiEvidenceStatus: !linkedContracts.length ? "not linked" : apiMismatch ? "missing" : riskAccepted ? "risk accepted" : linkedContracts.every(contract => {
        const data = parseJson<Record<string, unknown>>(contract.data_json, {});
        const enabled = (Array.isArray(data.testCases) ? data.testCases as Array<Record<string, unknown>> : []).filter(item => item.enabled !== false);
        return enabled.length > 0 && enabled.every(testCase => {
          const latest = db.prepare("select result_json from contract_runs where project_id = ? and contract_id = ? and test_case_id = ? and environment = 'preprod' order by created_at desc, rowid desc limit 1").get(projectId, contract.id, testCase.id) as { result_json: string } | undefined;
          const stored = latest && parseJson<{ result?: { pass?: boolean }; fingerprint?: string }>(latest.result_json, {});
          return stored?.result?.pass === true && stored.fingerprint === data.executionFingerprint;
        });
      }) ? "covered" : "missing",
      coverageStatus:
        openHighDefects || apiMismatch || sourceStale
          ? "blocked"
          : requirementCases.length > 0
            ? "covered"
            : "missing",
      defectStatus: openHighDefects
        ? "open"
        : requirementDefects.some((defect) => defect.status === "risk accepted")
          ? "risk accepted"
          : "clear",
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      scenarioCount: requirementScenarios.length,
      testCaseCount: requirementCases.length,
    };
  });
}

type QaRequirementSource = { id: string; title: string; acceptanceCriteria: string; criterionId?: string; criterionKey?: string; sourceVersion?: string; sourceStale?: boolean; sourceApproved?: boolean; priority?: string };

function extractFunctionalRequirements(db: WorkbenchDb, projectId: string): QaRequirementSource[] {
  const documents = listDocuments(db, projectId);
  const frs = documents.find((document) => logicalArtifactId(document.id) === "frs");
  const requirementSection = frs?.sections.find((section) => /functional requirements/i.test(section.title));
  const acceptanceSection = frs?.sections.find((section) => /acceptance criteria/i.test(section.title));
  const acceptanceCriteria = acceptanceSection?.body.join(" ") || "Acceptance criteria must be captured before test execution.";
  const rows = (requirementSection?.body ?? []).flatMap((paragraph) => paragraph.split(/\r?\n/));
  const records = listRequirementRecords(db, projectId).filter(item => item.kind !== "business");
  const criteria = listCriterionRecords(db, projectId);
  const structured: QaRequirementSource[] = records.flatMap(record => {
    const linked = criteria.filter(criterion => criterion.requirementId === record.id);
    const sourceStale = Boolean(record.sourceDocumentId && record.sourceSectionId && getSection(db, record.sourceDocumentId, record.sourceSectionId).revision !== record.sourceRevision);
    const source = { id: record.key, title: record.title, priority: record.priority, sourceApproved: record.status === "approved", sourceStale };
    return linked.length ? linked.map(criterion => ({ ...source, sourceStale: sourceStale || Boolean(criterion.sourceDocumentId && criterion.sourceSectionId && getSection(db, criterion.sourceDocumentId, criterion.sourceSectionId).revision !== criterion.sourceRevision), title: `${record.title} / ${criterion.title}`, criterionId: criterion.id, criterionKey: criterion.key,
      acceptanceCriteria: `Given ${criterion.given}\nWhen ${criterion.when}\nThen ${criterion.then}`, sourceVersion: `${record.id}:${record.revision}:${criterion.id}:${criterion.revision}`,
    })) : [{ ...source, acceptanceCriteria: "", sourceVersion: `${record.id}:${record.revision}` }];
  });
  const requirements = rows
    .map((line) => line.match(/\b(FR-\d+)\b(?:\s*\([^)]*\))?\s*(?::|-|–|—)?\s*(.+)$/i))
    .filter((match): match is RegExpMatchArray => Boolean(match))
    .map((match) => ({
      acceptanceCriteria,
      id: match[1].toUpperCase(),
      title: match[2].replace(/\.$/, "").trim(),
    }));
  return [...structured, ...requirements.filter(requirement => !records.some(record => record.key === requirement.id))];
}

// Titles render next to a requirement chip and a BDD badge, so "BDD:" and
// requirement-id prefixes in the text itself are pure noise. One canonical
// cleaner keeps every generator consistent.
export function cleanScenarioTitle(rawTitle: string, requirementId?: string) {
  let title = rawTitle.trim();
  let changed = true;
  while (changed) {
    const before = title;
    title = title
      .replace(/^bdd\s*[:\-–—]\s*/i, "")
      .replace(/^(?:tc|ts)[- ]?(?:fr|req|br)[- ]?\d{1,4}\s*[:\-–—.]?\s*/i, "")
      .replace(/^(?:fr|req|br)[- ]?\d{1,4}\s*[:\-–—.]?\s*/i, "")
      .trim();
    if (requirementId) {
      title = title.replace(new RegExp(`^${requirementId.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\s*[:\\-–—.]?\\s*`, "i"), "").trim();
    }
    changed = before !== title;
  }
  if (!title) {
    return rawTitle.trim() || "Behaviour scenario";
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function buildBddDraftForRequirement(
  requirement: { acceptanceCriteria?: string; id: string; title: string },
  target: { scenarioId?: string; testCaseId?: string } = {},
): BddDraft {
  const requirementTitle = requirement.title.replace(/\.$/, "").trim() || "the functional requirement";
  const lowerTitle = requirementTitle.toLowerCase();
  const suppliedBehaviour = requirement.acceptanceCriteria?.match(/\bGiven\s+([\s\S]+?)\s*[,.;]?\s+When\s+([\s\S]+?)\s*[,.;]?\s+Then\s+([\s\S]+)/i);
  return normalizeBddDraft({
    feature: "Requirement behaviour assurance",
    given: suppliedBehaviour?.[1]?.trim() ?? `approved acceptance criteria and representative test inputs for ${requirement.id}`,
    requirementId: requirement.id,
    rule: `${requirement.id} ${requirementTitle}`,
    scenarioId: target.scenarioId,
    scenarioTitle: cleanScenarioTitle(requirementTitle, requirement.id),
    tags: ["BDD", "QA", requirement.id, "FRS"],
    testCaseId: target.testCaseId,
    then: suppliedBehaviour?.[3]?.trim() ?? requirement.acceptanceCriteria ?? `the acceptance criteria for ${requirement.id} are satisfied and observed evidence is recorded`,
    when: suppliedBehaviour?.[2]?.trim() ?? `the behaviour is exercised: ${lowerTitle}`,
  });
}

function upsertBddDraft(db: WorkbenchDb, projectId: string, draft: BddDraft, actorRole: string) {
  const normalized = normalizeBddDraft(draft);
  const requirementId = normalized.requirementId ?? "FR-BDD";
  const caseTitle = cleanScenarioTitle(normalized.scenarioTitle, requirementId);
  const scenarioId = scopedProjectArtifactId(projectId, normalized.scenarioId ?? `scenario-${slugifyId(requirementId)}`);
  const testCaseId =
    scopedProjectArtifactId(
      projectId,
      normalized.testCaseId ?? `tc-${slugifyId(requirementId)}-${slugifyId(normalized.scenarioTitle)}`,
    );
  const now = new Date().toISOString();

  db.prepare(
    `insert into test_scenarios
      (id, project_id, requirement_id, title, description, priority, coverage_status, bdd_feature, bdd_rule, bdd_tags_json, created_at, updated_at)
     values (?, ?, ?, ?, ?, 'Medium', 'covered', ?, ?, ?, ?, ?)
     on conflict(id) do update set
       title = excluded.title,
       bdd_feature = excluded.bdd_feature,
       bdd_rule = excluded.bdd_rule,
       bdd_tags_json = excluded.bdd_tags_json,
       updated_at = excluded.updated_at`,
  ).run(
    scenarioId,
    projectId,
    requirementId,
    caseTitle,
    "BDD-ready behaviour scenario generated from the selected requirement or QA prompt.",
    normalized.feature,
    normalized.rule,
    json(normalized.tags),
    now,
    now,
  );

  const existing = db.prepare("select id from test_cases where id = ?").get(testCaseId) as
    | { id: string }
    | undefined;
  if (existing) {
    updateQaTestCase(db, testCaseId, {
      bddGiven: normalized.given,
      bddStatus: "ready",
      bddTags: normalized.tags,
      bddThen: normalized.then,
      bddWhen: normalized.when,
      expectedResult: normalized.then,
      preconditions: normalized.given,
      status: "ready",
      title: caseTitle,
    });
  } else {
    createQaTestCase(db, projectId, {
      bddGiven: normalized.given,
      bddStatus: "ready",
      bddTags: normalized.tags,
      bddThen: normalized.then,
      bddWhen: normalized.when,
      expectedResult: normalized.then,
      id: testCaseId,
      preconditions: normalized.given,
      priority: "Medium",
      requirementId,
      scenarioId,
      status: "ready",
      steps: [
        {
          action: `Given ${normalized.given}`,
          expectedResult: "The behaviour context is established.",
          id: `${testCaseId}-bdd-step-1`,
          order: 1,
        },
        {
          action: `When ${normalized.when}`,
          expectedResult: `Then ${normalized.then}`,
          id: `${testCaseId}-bdd-step-2`,
          order: 2,
        },
      ],
      title: caseTitle,
    });
  }

  createAuditEvent(db, {
    action: "qa.bdd.applied",
    actorRole,
    details: { requirementId, scenarioId, testCaseId },
    projectId,
    targetId: testCaseId,
    targetType: "test_case",
  });
}

function upsertTraceabilityLink(
  db: WorkbenchDb,
  projectId: string,
  link: Omit<TraceabilityLink, "projectId">,
) {
  db.prepare(
    `insert into traceability_links (id, project_id, from_type, from_label, to_type, to_label, status)
     values (?, ?, ?, ?, ?, ?, ?)
     on conflict(id) do update set
       from_type = excluded.from_type,
       from_label = excluded.from_label,
       to_type = excluded.to_type,
       to_label = excluded.to_label,
       status = excluded.status`,
  ).run(`${projectId}:${link.id}`, projectId, link.fromType, link.fromLabel, link.toType, link.toLabel, link.status);
}

function mapQaScenarioRow(row: Record<string, unknown>): QaScenario {
  return {
    bddFeature: String(row.bdd_feature ?? ""),
    bddRule: String(row.bdd_rule ?? ""),
    bddTags: normalizeBddTags(parseJson<string[]>(row.bdd_tags_json, [])),
    coverageStatus: normalizeCoverageStatus(String(row.coverage_status)),
    description: String(row.description ?? ""),
    id: String(row.id),
    priority: normalizeQaPriority(String(row.priority)),
    requirementId: String(row.requirement_id ?? ""),
    title: String(row.title ?? ""),
  };
}

function mapQaStepRow(row: Record<string, unknown>): QaTestStep {
  return {
    action: String(row.action ?? ""),
    expectedResult: String(row.expected_result ?? ""),
    id: String(row.id),
    order: Number(row.step_order ?? 0),
  };
}

function mapQaDataSetRow(row: Record<string, unknown>): QaTestDataSet {
  return {
    classification: normalizeDataClassification(String(row.classification)),
    data: parseJson<Record<string, unknown>>(row.data_json, {}),
    id: String(row.id),
    name: String(row.name ?? ""),
    testCaseId: String(row.test_case_id ?? ""),
  };
}

function mapQaTestRunRow(row: Record<string, unknown>): QaTestRun {
  return {
    caseRevision: Number(row.case_revision ?? 1),
    actualResult: String(row.actual_result ?? ""),
    createdAt: String(row.created_at ?? ""),
    durationMs: typeof row.duration_ms === "number" ? row.duration_ms : undefined,
    environment: String(row.environment ?? ""),
    evidenceId: typeof row.evidence_id === "string" ? row.evidence_id : undefined,
    id: String(row.id),
    projectId: String(row.project_id ?? ""),
    status: normalizeTestRunStatus(String(row.status)),
    testCaseId: String(row.test_case_id ?? ""),
  };
}

function mapQaEvidenceRow(row: Record<string, unknown>): QaTestEvidence {
  return {
    adoAttachmentUrl: typeof row.ado_attachment_url === "string" ? row.ado_attachment_url : undefined,
    adoWebUrl: typeof row.ado_web_url === "string" ? row.ado_web_url : undefined,
    createdAt: String(row.created_at ?? ""),
    evidenceType: normalizeEvidenceType(String(row.evidence_type)),
    fileSize: typeof row.file_size === "number" ? row.file_size : undefined,
    fileName: String(row.file_name ?? ""),
    id: String(row.id),
    localPath: typeof row.local_path === "string" ? row.local_path : undefined,
    mimeType: typeof row.mime_type === "string" ? row.mime_type : undefined,
    notes: String(row.notes ?? ""),
    runId: typeof row.run_id === "string" ? row.run_id : undefined,
    thumbnailPath: typeof row.thumbnail_path === "string" ? row.thumbnail_path : undefined,
    testCaseId: String(row.test_case_id ?? ""),
  };
}

function mapQaDefectRow(row: Record<string, unknown>): QaDefect {
  return {
    owner: String(row.owner ?? ""),
    notes: String(row.notes ?? ""),
    resolution: String(row.resolution ?? ""),
    retestRunId: typeof row.retest_run_id === "string" ? row.retest_run_id : undefined,
    adoBugId: typeof row.ado_bug_id === "string" ? row.ado_bug_id : undefined,
    adoBugWebUrl: typeof row.ado_bug_web_url === "string" ? row.ado_bug_web_url : undefined,
    createdAt: String(row.created_at ?? ""),
    id: String(row.id),
    severity: normalizeDefectSeverity(String(row.severity)),
    status: normalizeDefectStatus(String(row.status)),
    testCaseId: String(row.test_case_id ?? ""),
    title: String(row.title ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function mapQaAutomationSpecRow(row: Record<string, unknown>): QaAutomationSpec {
  return {
    createdAt: String(row.created_at ?? ""),
    enabled: Number(row.enabled ?? 1) === 1,
    environment: String(row.environment ?? "local"),
    id: String(row.id),
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    projectId: String(row.project_id ?? ""),
    requirementId: typeof row.requirement_id === "string" ? row.requirement_id : undefined,
    specPath: typeof row.spec_path === "string" ? row.spec_path : undefined,
    target: normalizeAutomationTarget(row.target),
    testCaseId: typeof row.test_case_id === "string" ? row.test_case_id : undefined,
    title: String(row.title ?? ""),
    type: normalizeAutomationType(row.type),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function mapQaAutomationRunRow(row: Record<string, unknown>): QaAutomationRun {
  return {
    createdAt: String(row.created_at ?? ""),
    durationMs: typeof row.duration_ms === "number" ? row.duration_ms : undefined,
    error: typeof row.error === "string" ? row.error : undefined,
    failed: Number(row.failed ?? 0),
    finishedAt: typeof row.finished_at === "string" ? row.finished_at : undefined,
    id: String(row.id),
    jsonReportPath: typeof row.json_report_path === "string" ? row.json_report_path : undefined,
    passed: Number(row.passed ?? 0),
    projectId: String(row.project_id ?? ""),
    reportPath: typeof row.report_path === "string" ? row.report_path : undefined,
    skipped: Number(row.skipped ?? 0),
    specId: typeof row.spec_id === "string" ? row.spec_id : undefined,
    startedAt: String(row.started_at ?? ""),
    status: normalizeAutomationStatus(row.status),
    stderr: typeof row.stderr === "string" ? row.stderr : undefined,
    stdout: typeof row.stdout === "string" ? row.stdout : undefined,
    tracePath: typeof row.trace_path === "string" ? row.trace_path : undefined,
  };
}

function mapQaAutomationMetricRow(row: Record<string, unknown>): QaAutomationMetric {
  return {
    browser: typeof row.browser === "string" ? row.browser : undefined,
    createdAt: String(row.created_at ?? ""),
    id: String(row.id),
    journeyName: typeof row.journey_name === "string" ? row.journey_name : undefined,
    metricName: String(row.metric_name ?? ""),
    metricValue: Number(row.metric_value ?? 0),
    projectId: String(row.project_id ?? ""),
    runId: String(row.run_id ?? ""),
    specId: typeof row.spec_id === "string" ? row.spec_id : undefined,
    target: typeof row.target === "string" ? row.target : undefined,
    unit: String(row.unit ?? ""),
  };
}

function upsertQaAutomationSpec(
  db: WorkbenchDb,
  input: {
    environment: string;
    metadata: Record<string, unknown>;
    projectId: string;
    requirementId?: string;
    target: QaAutomationTarget;
    testCaseId?: string;
    title: string;
    type: QaAutomationType;
  },
): QaAutomationSpec {
  const now = new Date().toISOString();
  const seed = `${input.type}-${input.target}-${input.testCaseId ?? input.requirementId ?? input.title}`;
  const id = scopedProjectArtifactId(input.projectId, `pw-${slugifyId(seed)}`);
  db.prepare(
    `insert into qa_automation_specs
      (id, project_id, test_case_id, requirement_id, type, target, title, environment, enabled, metadata_json, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
     on conflict(id) do update set
       test_case_id = excluded.test_case_id,
       requirement_id = excluded.requirement_id,
       type = excluded.type,
       target = excluded.target,
       title = excluded.title,
       environment = excluded.environment,
       metadata_json = excluded.metadata_json,
       updated_at = excluded.updated_at`,
  ).run(
    id,
    input.projectId,
    input.testCaseId ?? null,
    input.requirementId ?? null,
    input.type,
    input.target,
    input.title,
    input.environment,
    json(input.metadata),
    now,
    now,
  );
  return getQaAutomationSpec(db, id);
}

export function setQaAutomationSpecPath(db: WorkbenchDb, specId: string, specPath: string) {
  db.prepare("update qa_automation_specs set spec_path = ?, updated_at = ? where id = ?").run(
    specPath,
    new Date().toISOString(),
    specId,
  );
  return getQaAutomationSpec(db, specId);
}

function buildFunctionalAutomationMetadata(testCase: QaTestCase) {
  return {
    bdd: {
      given: testCase.bddGiven || testCase.preconditions,
      then: testCase.bddThen || testCase.expectedResult,
      when: testCase.bddWhen || testCase.steps[0]?.action || "the behaviour is executed",
    },
    dataSets: testCase.dataSets.map((dataSet) => ({
      classification: dataSet.classification,
      data: dataSet.data,
      name: dataSet.name,
    })),
    expectedResult: testCase.expectedResult,
    steps: testCase.steps.map((step) => ({
      action: step.action,
      expectedResult: step.expectedResult,
      order: step.order,
    })),
    testCaseTitle: testCase.title,
  };
}

function normalizeAutomationType(value: unknown): QaAutomationType {
  if (value === "api" || value === "performance" || value === "load") {
    return value;
  }
  return "functional";
}

function normalizeAutomationTarget(value: unknown): QaAutomationTarget {
  if (value === "backend" || value === "api-contract") {
    return value;
  }
  return "frontend";
}

function normalizeAutomationStatus(value: unknown): QaAutomationStatus {
  if (value === "ready" || value === "running" || value === "passed" || value === "failed" || value === "blocked") {
    return value;
  }
  return "draft";
}

function truncateLog(value: unknown, limit = 8000) {
  if (typeof value !== "string" || !value) {
    return null;
  }
  return value.length > limit ? `${value.slice(0, limit)}...` : value;
}

function safeFileSize(localPath: string) {
  try {
    return fs.statSync(localPath).size;
  } catch {
    return undefined;
  }
}

function normalizeQaPriority(value: unknown): QaScenario["priority"] {
  if (value === "Low" || value === "High" || value === "Critical") {
    return value;
  }
  return "Medium";
}

function normalizeCoverageStatus(value: unknown): QaScenario["coverageStatus"] {
  if (value === "missing" || value === "blocked") {
    return value;
  }
  return "covered";
}

function normalizeTestCaseStatus(value: unknown): QaTestCase["status"] {
  if (value === "ready" || value === "passed" || value === "failed" || value === "blocked") {
    return value;
  }
  return "draft";
}

function normalizeBddStatus(value: unknown): QaTestCase["bddStatus"] {
  if (value === "ready" || value === "approved") {
    return value;
  }
  return "draft";
}

function normalizeBddTags(value: unknown): string[] {
  const tags = Array.isArray(value) ? value : [];
  const normalized = tags
    .map((tag) => String(tag ?? "").trim())
    .filter(Boolean)
    .map((tag) => tag.replace(/^@+/, ""));
  return Array.from(new Set(normalized.length ? normalized : ["BDD", "QA"]));
}

function normalizeBddDraft(draft: Partial<BddDraft>): BddDraft {
  const requirementId = draft.requirementId?.trim() || "FR-BDD";
  const scenarioTitle = draft.scenarioTitle?.trim() || `${requirementId} behaviour`;
  const feature = draft.feature?.trim() || "Quality Engineering behaviour coverage";
  const rule = draft.rule?.trim() || `${requirementId} acceptance criteria`;
  const given =
    cleanBddClause(draft.given, "given") ||
    `an approved requirement and valid test data are available for ${scenarioTitle.toLowerCase()}`;
  const when =
    cleanBddClause(draft.when, "when") ||
    "the user completes the behaviour through the approved channel and integration path";
  const then =
    cleanBddClause(draft.then, "then") ||
    "the expected business outcome is observed and evidence is linked to the requirement";
  return {
    feature,
    given,
    requirementId,
    rule,
    scenarioId: draft.scenarioId?.trim(),
    scenarioTitle,
    tags: normalizeBddTags([...(draft.tags ?? []), "BDD", "QA", requirementId]),
    testCaseId: draft.testCaseId?.trim(),
    then,
    when,
  };
}

function cleanBddClause(value: unknown, keyword: "given" | "when" | "then") {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .trim()
    .replace(new RegExp(`^${keyword}\\s+`, "i"), "")
    .replace(/\s+/g, " ")
    .replace(/\.$/, "")
    .trim();
}

function normalizeTestRunStatus(value: unknown): QaTestRun["status"] {
  if (value === "passed" || value === "failed" || value === "blocked") {
    return value;
  }
  return "not run";
}

function normalizeDataClassification(value: unknown): QaTestDataSet["classification"] {
  if (value === "Masked" || value === "Production-like") {
    return value;
  }
  return "Synthetic";
}

function normalizeEvidenceType(value: unknown): QaTestEvidence["evidenceType"] {
  if (value === "image" || value === "file" || value === "ado-link" || value === "note") {
    return value;
  }
  return "api-run";
}

function normalizeDefectSeverity(value: unknown): QaDefect["severity"] {
  if (value === "Low" || value === "Medium" || value === "Critical") {
    return value;
  }
  return "High";
}

function normalizeDefectStatus(value: unknown): QaDefect["status"] {
  if (
    value === "triaged" ||
    value === "fixed" ||
    value === "retested" ||
    value === "closed" ||
    value === "risk accepted"
  ) {
    return value;
  }
  return "open";
}

function slugifyId(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function resolveDatabasePath(databaseUrl: string) {
  if (databaseUrl.startsWith("file:")) {
    return path.resolve(process.cwd(), databaseUrl.slice("file:".length));
  }
  return path.resolve(process.cwd(), databaseUrl);
}

function ensureColumn(db: WorkbenchDb, tableName: string, columnName: string, columnType: string) {
  const columns = db.prepare(`pragma table_info(${tableName})`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === columnName)) {
    db.prepare(`alter table ${tableName} add column ${columnName} ${columnType}`).run();
  }
}

function json(value: JsonValue) {
  return JSON.stringify(value ?? null);
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") {
    return fallback;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function normalizeStandardsDocumentCategory(value: unknown): StandardsDocumentCategory {
  if (value === "patterns") {
    return "patterns";
  }
  return "templates";
}

function mapStandardsDocumentRow(row: Record<string, unknown>): StandardsDocument {
  return {
    category: normalizeStandardsDocumentCategory(row.category),
    createdAt: String(row.created_at),
    description: typeof row.description === "string" && row.description ? row.description : undefined,
    fileName: String(row.original_name ?? "document"),
    id: String(row.id),
    mimeType: String(row.mime_type ?? "application/octet-stream"),
    projectId: String(row.project_id),
    size: Number(row.size ?? 0),
    title: String(row.title ?? row.original_name ?? "Untitled document"),
    updatedAt: String(row.updated_at),
    uploadId: String(row.upload_id),
  };
}

function sanitizeChatMessageText(role: string, text: string) {
  if (role !== "assistant") {
    return text;
  }

  return text
    .replace(/\s*OpenAI generation was not available,[\s\S]*?(?:Detail:\s*[^\n]+)?\s*$/i, "")
    .replace(/\s*If you want,\s*I can also suggest the traceability links after you review the draft\.?/gi, "")
    .trim();
}

function mapReferenceMaterialRow(row: Record<string, unknown>): ReferenceMaterial {
  return {
    accessLevel: normalizeAccessLevel(String(row.access_level ?? "public")),
    documentType: typeof row.document_type === "string" ? row.document_type : undefined,
    id: String(row.id),
    lastVerifiedAt: typeof row.last_verified_at === "string" ? row.last_verified_at : undefined,
    owner: String(row.owner ?? "Architecture Governance"),
    sectionTags: parseJson<string[]>(row.section_tags_json, []),
    source: String(row.source ?? "Custom"),
    stage:
      row.stage === "standards" ||
      row.stage === "business" ||
      row.stage === "hla" ||
      row.stage === "quality" ||
      row.stage === "all"
        ? row.stage
        : "all",
    title: String(row.title ?? "Untitled reference"),
    type: String(row.type ?? "Reference"),
    url: String(row.url ?? ""),
  };
}

function mapSectionVersionRow(row: Record<string, unknown>): SectionVersion {
  return {
    actorRole: String(row.actor_role ?? "Functional Analyst"),
    body: parseJson<string[]>(row.body_json, []),
    createdAt: String(row.created_at),
    documentId: String(row.document_id),
    eventType:
      row.event_type === "edit" ||
      row.event_type === "ai_apply" ||
      row.event_type === "approval" ||
      row.event_type === "ado_post" ||
      row.event_type === "status"
        ? row.event_type
        : "edit",
    id: String(row.id),
    sectionId: String(row.section_id),
    status: row.status as SectionStatus,
    summary: String(row.summary ?? ""),
  };
}

function mapSectionVisualRow(row: Record<string, unknown>): SectionVisual {
  return {
    adoAttachmentPath: typeof row.ado_attachment_path === "string" ? row.ado_attachment_path : undefined,
    adoAttachmentUrl: typeof row.ado_attachment_url === "string" ? row.ado_attachment_url : undefined,
    adoSyncStatus: normalizeVisualAdoSyncStatus(String(row.ado_sync_status ?? "not posted")),
    altText: String(row.alt_text ?? ""),
    createdAt: typeof row.created_at === "string" ? row.created_at : undefined,
    documentId: String(row.document_id),
    id: String(row.id),
    kind: normalizeVisualKind(String(row.kind)),
    localPath: typeof row.local_path === "string" ? row.local_path : undefined,
    paragraphIndex: typeof row.paragraph_index === "number" ? row.paragraph_index : undefined,
    placement: normalizeVisualPlacement(String(row.placement)),
    projectId: String(row.project_id),
    renderMimeType: typeof row.render_mime_type === "string" ? row.render_mime_type : undefined,
    renderStatus: normalizeRenderStatus(String(row.render_status)),
    sectionId: String(row.section_id),
    sourceText: typeof row.source_text === "string" ? row.source_text : undefined,
    title: String(row.title ?? ""),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : undefined,
    uploadId: typeof row.upload_id === "string" ? row.upload_id : undefined,
  };
}

function getReferenceProjectId(db: WorkbenchDb, referenceId: string) {
  const row = db.prepare("select project_id from reference_materials where id = ?").get(referenceId) as
    | { project_id: string }
    | undefined;
  if (!row) {
    throw new HttpError(404, "Reference material was not found.");
  }
  return row.project_id;
}

function normalizeAccessLevel(accessLevel: ReferenceAccessLevel | string | undefined): ReferenceAccessLevel {
  if (accessLevel === "member" || accessLevel === "internal") {
    return accessLevel;
  }
  return "public";
}

function normalizeTags(tags: string[]) {
  return Array.from(
    new Set(
      tags
        .flatMap((tag) => String(tag).split(","))
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

function normalizeVisualKind(kind: SectionVisualKind | string | undefined): SectionVisualKind {
  if (kind === "mermaid" || kind === "plantuml") {
    return kind;
  }
  return "image";
}

function normalizeVisualAdoSyncStatus(status: SectionVisualAdoSyncStatus | string | undefined): SectionVisualAdoSyncStatus {
  if (status === "posted" || status === "post failed") {
    return status;
  }
  return "not posted";
}

function normalizeVisualPlacement(placement: SectionVisualPlacement | string | undefined): SectionVisualPlacement {
  if (placement === "before-section" || placement === "after-paragraph") {
    return placement;
  }
  return "after-section";
}

function normalizeRenderStatus(status: SectionVisualRenderStatus | string | undefined): SectionVisualRenderStatus {
  if (
    status === "render-required" ||
    status === "rendering" ||
    status === "rendered" ||
    status === "failed"
  ) {
    return status;
  }
  return "not-required";
}

function defaultVisualTitle(kind: SectionVisualKind) {
  if (kind === "mermaid") {
    return "Mermaid diagram";
  }
  if (kind === "plantuml") {
    return "PlantUML diagram";
  }
  return "Section image";
}

function countSectionVisuals(db: WorkbenchDb, documentId: string, sectionId: string) {
  const row = db
    .prepare("select count(*) as count from section_visuals where document_id = ? and section_id = ?")
    .get(documentId, sectionId) as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

function encodePlantUml(source: string) {
  const compressed = zlib.deflateRawSync(Buffer.from(source, "utf8"));
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
  let encoded = "";

  for (let index = 0; index < compressed.length; index += 3) {
    const byte1 = compressed[index] ?? 0;
    const byte2 = compressed[index + 1] ?? 0;
    const byte3 = compressed[index + 2] ?? 0;
    const chunk = (byte1 << 16) | (byte2 << 8) | byte3;
    encoded += alphabet[(chunk >> 18) & 0x3f];
    encoded += alphabet[(chunk >> 12) & 0x3f];
    encoded += index + 1 < compressed.length ? alphabet[(chunk >> 6) & 0x3f] : "";
    encoded += index + 2 < compressed.length ? alphabet[chunk & 0x3f] : "";
  }

  return encoded;
}

function tokenize(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2);
}

function scoreReference(reference: ReferenceMaterial, documentType: string | undefined, sectionWords: string[]) {
  const document = reference.documentType?.toLowerCase();
  let score = reference.stage === "all" ? 5 : 10;

  if (!documentType || !document || document === "all") {
    score += 8;
  } else if (document === documentType.toLowerCase()) {
    score += 20;
  } else {
    score += 4;
  }

  if (sectionWords.length) {
    const referenceWords = tokenize([reference.title, reference.type, ...reference.sectionTags].join(" "));
    score += sectionWords.filter((word) => referenceWords.includes(word)).length * 4;
  }

  return score;
}

function dedupeReferenceMaterial(reference: ReferenceMaterial, index: number, references: ReferenceMaterial[]) {
  const key = referenceMaterialKey(reference);
  return references.findIndex((candidate) => referenceMaterialKey(candidate) === key) === index;
}

function referenceMaterialKey(reference: ReferenceMaterial) {
  return [
    reference.source.toLowerCase(),
    reference.title.toLowerCase(),
    reference.url.toLowerCase(),
    (reference.documentType ?? "all").toLowerCase(),
  ].join("|");
}

function mapActionRow(row: Record<string, unknown>): ProposedAction {
  return {
    appliedAt: typeof row.applied_at === "string" ? row.applied_at : undefined,
    createdAt: String(row.created_at),
    id: String(row.id),
    payload: parseJson<ProposedActionPayload>(row.payload_json, {}),
    projectId: String(row.project_id),
    rationale: String(row.rationale),
    sessionId: String(row.session_id),
    status: row.status as ActionStatus,
    title: String(row.title),
    type: row.type as ProposedAction["type"],
  };
}

function mapStageInterviewAnswerRow(row: Record<string, unknown>): StageInterviewAnswer {
  return {
    actorRole: String(row.actor_role ?? "Functional Analyst"),
    answer: String(row.answer_text ?? ""),
    createdAt: String(row.created_at),
    documentId: String(row.document_id),
    fieldId: String(row.field_id),
    id: String(row.id),
    messageId: typeof row.message_id === "string" ? row.message_id : undefined,
    projectId: String(row.project_id),
    sectionId: String(row.section_id),
    sessionId: typeof row.session_id === "string" ? row.session_id : undefined,
    stageKey: row.stage_key as StageKey,
    updatedAt: String(row.updated_at),
  };
}

function mapWebhookEventRow(row: Record<string, unknown>): WebhookEvent {
  return {
    actionsCreated: Number(row.actions_created ?? 0),
    autoExecuted: Number(row.auto_executed ?? 0),
    createdAt: String(row.created_at),
    decision: typeof row.decision === "string" ? (row.decision as WebhookDecision) : undefined,
    dedupeKey: String(row.dedupe_key),
    eventId: String(row.source_event_id),
    eventType: String(row.event_type),
    id: String(row.id),
    normalized: parseJson<Record<string, unknown>>(row.normalized_json, {}),
    processedAt: typeof row.processed_at === "string" ? row.processed_at : undefined,
    projectId: String(row.project_id),
    reason: typeof row.reason === "string" && row.reason ? row.reason : undefined,
    source: row.source === "ado" ? "ado" : "ado",
    status: row.status as WebhookEventStatus,
    workItemId: typeof row.work_item_id === "string" ? row.work_item_id : undefined,
  };
}

function buildAdoRemoteRefId(projectId: string, ref: AdoRemoteRef) {
  return [
    projectId,
    ref.kind,
    ref.localType ?? "remote",
    ref.localId ?? ref.path ?? ref.adoId ?? ref.name ?? "unknown",
  ]
    .map((part) => String(part).replace(/[:\s]+/g, "-"))
    .join(":");
}

function groupAdoRemoteRefs(refs: AdoRemoteRef[]) {
  const findSingle = (kind: AdoRemoteRef["kind"]) => refs.find((ref) => ref.kind === kind);
  return {
    bugs: refs.filter((ref) => ref.kind === "bug"),
    project: findSingle("project"),
    testCases: refs.filter((ref) => ref.kind === "test_case"),
    testPlans: refs.filter((ref) => ref.kind === "test_plan"),
    testRuns: refs.filter((ref) => ref.kind === "test_run"),
    testSuites: refs.filter((ref) => ref.kind === "test_suite"),
    visualAttachments: refs.filter((ref) => ref.kind === "wiki_attachment" || ref.kind === "work_item_attachment"),
    wiki: findSingle("wiki"),
    wikiPages: refs.filter((ref) => ref.kind === "wiki_page"),
    workItems: refs.filter((ref) => ref.kind === "work_item"),
  };
}
