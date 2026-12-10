import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import "dotenv/config";
import { exportDocument } from "./document-export.js";
import { registerTemplateRoutes } from "./template-routes.js";
import { approveRequirement, getRequirementWorkbench, updateCriterion, updateRequirement } from "./requirements-service.js";
import { approveStandardsPolicy, draftStandardsPolicy, listStandardsPolicies } from "./standards-policies.js";
import Fastify, { type FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import {
  AdoClientError,
  buildCreatePreview,
  createAdoProject,
  publishAllToAdo,
  pullWikiPages,
  pushAdoTestPlans,
  pushBoardWorkItems,
  pushWikiSection,
  pushWikiPages,
  resolveAdoProject,
} from "../ado-client.mjs";
import {
  applyFixtureToParsedCurl,
  assertAllowedBaseUrl,
  assertPublicHttpTarget,
  buildRunResult,
  compareOpenApiDocuments,
  isIpLiteral,
  isPrivateOrReservedIp,
  parseCurl,
} from "../contract-core.mjs";
import dns from "node:dns/promises";
import {
  buildChatContext,
  clearProjectStageContent,
  createDatabase,
  createProject,
  createQaDefect,
  createQaTestCase,
  createQaTestEvidence,
  createQaTestRun,
  createUploadRecord,
  createStandardsDocument,
  deleteProject,
  deleteStandardsDocument,
  dismissMonitorFinding,
  listAgentRuns,
  listMonitorFindings,
  generateBddFromRequirements,
  generateQaFromRequirements,
  previewQaGeneration,
  GLOBAL_STANDARDS_SCOPE_ID,
  getDocument,
  getDefaultProjectId,
  getApiContractState,
  getProject,
  getSection,
  getUpload,
  getProposedAction,
  getQaEvidence,
  getQaTestRun,
  getStandardsDocumentFile,
  getQaWorkbench,
  getWorkbench,
  HttpError,
  createAuditEvent,
  listAuditEvents,
  listApiContractStates,
  listChatMessages,
  listInboxActions,
  listStandardsDocuments,
  listDocuments,
  logicalArtifactId,
  listProjects,
  patchSection,
  rejectProposedAction,
  revertAppliedAction,
  setProjectAdoMetadata,
  setSectionSyncMetadata,
  setSectionStatus,
  upsertAdoRemoteRefs,
  upsertApiContractState,
  applyProposedAction,
  applyProposedActionAndRenderVisuals,
  attachSectionReference,
  createChatSession,
  createReferenceMaterial,
  createSectionVersion,
  createSectionVisual,
  type AdoRemoteRef,
  deleteSectionVisual,
  getSectionVisual,
  getTraceabilityMap,
  listReferenceMaterials,
  listSectionVersions,
  renderSectionVisual,
  setQaEvidenceAdoMetadata,
  setSectionVisualAdoMetadata,
  updateStandardsDocument,
  updateProject,
  updateDocumentQualityCheck,
  updateQaTestCase,
  updateQaDefect,
  recordQaSignOff,
  updateReferenceMaterial,
  updateSectionVisual,
} from "./db.js";
import { hasDocumentCapability, hasStageCapability, type WorkbenchCapability, type WorkbenchStageKey } from "../shared/role-capabilities.js";
import { attemptApproval, attemptSectionApproval, validateDocumentGate } from "./governance.js";
import { assertAdoWebhookSecret, handleAdoWebhook, handleAdoWebhookIntake } from "./ado-webhook.js";
import {
  attachRequestActor,
  isAuthRequired,
  isPublicRoute,
  registerAuthRoutes,
  resolveRequestUser,
} from "./auth.js";
import { checkBrsCompleteness, checkBrsFrsCoverage } from "./business-alignment.js";
import { runProjectMonitorScan, startMonitorScheduler } from "./monitor.js";
import { computeProjectReadiness } from "./readiness.js";
import { getProjectWorkQueue } from "./work-queue.js";
import { listArchitectureViews, saveArchitectureView } from "./architecture-views.js";
import { acceptContractRisk, attachContractRiskEvidence, listContractRuns, recordContractRun, saveContractDraft } from "./contract-lifecycle.js";
import { listOkfSkills, selectOkfSkillsForContext, validateOkfSkillBundle, writeOkfSkillRevision } from "./okf-skills.js";
import { subscribeWorkbenchEvents } from "./events.js";
import { createMockAdoFetch, isAdoMockMode } from "./ado-mock.js";
import { pullAdoProjectIntoWorkbench, searchAdoProjectsForWorkbench } from "./ado-projects.js";
import { createDerivedWorkItemPlanProposal, createDocumentIntakeProposals } from "./workflow-context.js";
import { getStageAgentSkill } from "./agent/stage-skills.js";
import {
  DocumentReadinessError,
  assertDocumentReadyText,
  validateDocumentReadyText,
} from "./document-readiness.js";
import { indexUploadWithOpenAI } from "./openai-files.js";
import { streamAssistantResponse } from "./openai-service.js";
import { registerHarnessRoutes, harnessEnabled, assertLocalHarness } from "./harness/routes.js";
import { ensureHarnessStorage, command as harnessCommand, getRun as getHarnessRun, expectVersion as expectHarnessVersion, writeRun as writeHarnessRun } from "./harness/store.js";
import { triageWebhookCommentAction } from "./comment-triage.js";
import { extractTextFromUploadFile } from "./document-text.js";
import type { ChatContext, ReferenceMaterial, SectionStatus, SectionVisualDraft, StageKey } from "./types.js";

assertLocalHarness(process.env.API_HOST ?? (harnessEnabled() ? "127.0.0.1" : "0.0.0.0"));
const db = createDatabase();
if (harnessEnabled()) ensureHarnessStorage(db);
const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? "info",
    redact: ["req.headers.authorization", "req.headers.cookie", "*.Authorization", "*.authorization"],
  },
});

const defaultDevOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];
const configuredCorsOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const corsOrigin = configuredCorsOrigins.includes("*")
  ? true
  : configuredCorsOrigins.length
    ? configuredCorsOrigins
    : defaultDevOrigins;

await app.register(cors, {
  credentials: true,
  origin: corsOrigin,
});
await app.register(cookie);
await app.register(multipart, {
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 8,
  },
});

registerAuthRoutes(app, db);

app.addHook("onRequest", async (request, reply) => {
  request.user = resolveRequestUser(db, request);
  if (request.user) {
    attachRequestActor(request);
    return;
  }
  if (!isAuthRequired() || isPublicRoute(request.url)) {
    return;
  }
  reply.status(401).send({ authRequired: true, error: "Authentication is required for this workbench API." });
});

app.addHook("preHandler", async request => {
  if (request.user && request.body && typeof request.body === "object" && !Array.isArray(request.body)) {
    (request.body as Record<string, unknown>).actorRole = request.user.role;
  }
});
registerHarnessRoutes(app, db);

function adoClientOptions() {
  return isAdoMockMode()
    ? { fetchImpl: createMockAdoFetch(), token: process.env.ADO_PAT ?? "mock-token" }
    : {};
}

const QA_EVIDENCE_MAX_BYTES = 25 * 1024 * 1024;
const QA_EVIDENCE_ALLOWED_MIME_TYPES = new Set([
  "application/har+json",
  "application/json",
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/markdown",
  "text/plain",
]);
const QA_EVIDENCE_ALLOWED_EXTENSIONS = new Set([
  ".har",
  ".jpeg",
  ".jpg",
  ".json",
  ".md",
  ".pdf",
  ".png",
  ".txt",
  ".webp",
]);
const STANDARDS_DOCUMENT_ALLOWED_MIME_TYPES = new Set([
  "application/msword",
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const STANDARDS_DOCUMENT_ALLOWED_EXTENSIONS = new Set([".doc", ".docx", ".pdf", ".ppt", ".pptx"]);

function getMultipartTextField(fields: Record<string, unknown> | undefined, name: string) {
  const field = fields?.[name] as { value?: unknown } | undefined;
  return typeof field?.value === "string" ? field.value : undefined;
}

function normalizeStandardsDocumentCategory(value: unknown): "templates" | "patterns" {
  return value === "patterns" ? "patterns" : "templates";
}

function validateStandardsDocumentFile(filename: string, mimetype: string) {
  const extension = path.extname(filename).toLowerCase();
  const hasAllowedExtension = STANDARDS_DOCUMENT_ALLOWED_EXTENSIONS.has(extension);
  const hasAllowedMime = STANDARDS_DOCUMENT_ALLOWED_MIME_TYPES.has(mimetype);
  if (!hasAllowedExtension && !hasAllowedMime) {
    throw new HttpError(400, "Standards documents must be PDF, Word, or PowerPoint files.");
  }
}

async function storeProjectUpload({
  file,
  filename,
  mimetype,
  projectId,
}: {
  file: NodeJS.ReadableStream;
  filename: string;
  mimetype: string;
  projectId: string;
}) {
  const uploadDir = path.resolve(process.cwd(), "data", "uploads", projectId);
  await fsp.mkdir(uploadDir, { recursive: true });
  const safeName = path.basename(filename).replace(/[^\w.\- ()]/g, "_");
  const localPath = path.join(uploadDir, `${Date.now()}-${safeName}`);
  await pipeline(file, fs.createWriteStream(localPath));
  const stat = await fsp.stat(localPath);
  const extracted = await extractTextFromUploadFile({
    filename,
    localPath,
    mimeType: mimetype,
  });
  return createUploadRecord(db, {
    extractedText: extracted.text,
    localPath,
    mimeType: mimetype,
    originalName: filename,
    projectId,
    size: stat.size,
    textExtractionError: extracted.error,
    textExtractionStatus: extracted.status,
  });
}

app.setErrorHandler((error, _request, reply) => {
  const statusFromError =
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
      ? error.statusCode
      : undefined;
  const statusCode =
    error instanceof HttpError
      ? error.statusCode ?? 500
      : statusFromError
        ? statusFromError
        : 500;
  const payload: Record<string, unknown> = {
    error: error instanceof Error ? error.message : "Request failed.",
  };
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    payload.code = error.code;
  }
  if (error instanceof DocumentReadinessError) {
    payload.blockers = error.blockers;
    payload.documentId = error.documentId;
    payload.sectionId = error.sectionId;
  }
  reply.status(statusCode).send(payload);
});

app.get("/api/health", async () => ({
  databasePath: db.path,
  ok: true,
  openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
  timestamp: new Date().toISOString(),
}));

app.get("/api/events", async (request, reply) => {
  reply.raw.writeHead(200, {
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  reply.hijack();
  reply.raw.write(`event: connected\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);

  const unsubscribe = subscribeWorkbenchEvents((event) => {
    reply.raw.write(`event: workbench\ndata: ${JSON.stringify(event)}\n\n`);
  });
  const heartbeat = setInterval(() => {
    reply.raw.write(`: heartbeat ${Date.now()}\n\n`);
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe();
  };
  request.raw.on("close", cleanup);
  request.raw.on("error", cleanup);
});

app.get("/api/inbox", async () => {
  const actions = listInboxActions(db);
  return {
    actions,
    pendingCount: actions.length,
  };
});

app.get("/api/projects", async () => ({
  projects: listProjects(db),
}));

app.get("/api/projects/:projectId/architecture-views", async (request) => {
  const { projectId } = request.params as { projectId: string };
  return { views: listArchitectureViews(db, projectId) };
});

app.get("/api/projects/:projectId/requirements", async request => {
  const { projectId } = request.params as { projectId: string };
  return getRequirementWorkbench(db, projectId);
});
app.post("/api/projects/:projectId/requirements", async request => {
  const { projectId } = request.params as { projectId: string };
  const body = (request.body ?? {}) as Parameters<typeof updateRequirement>[2] & { actorRole?: string };
  return updateRequirement(db, projectId, body, request.user?.role ?? body.actorRole ?? String(getProject(db, projectId).current_role));
});
app.post("/api/projects/:projectId/acceptance-criteria", async request => {
  const { projectId } = request.params as { projectId: string };
  const body = (request.body ?? {}) as Parameters<typeof updateCriterion>[2] & { actorRole?: string };
  return updateCriterion(db, projectId, body, request.user?.role ?? body.actorRole ?? String(getProject(db, projectId).current_role));
});
app.post("/api/projects/:projectId/requirements/:requirementId/approve", async request => {
  const { projectId, requirementId } = request.params as { projectId: string; requirementId: string };
  const body = (request.body ?? {}) as { revision: number; actorRole?: string };
  return approveRequirement(db, projectId, requirementId, body.revision, request.user?.role ?? body.actorRole ?? String(getProject(db, projectId).current_role));
});
app.put("/api/projects/:projectId/architecture-views", async (request) => {
  const { projectId } = request.params as { projectId: string };
  const role = requireProjectCapability(request, projectId, "hla", "author");
  return { views: saveArchitectureView(db, projectId, request.body as never, role) };
});

app.post("/api/projects", async (request) => {
  const body = request.body as { name?: string } | undefined;
  const project = createProject(db, body?.name ?? "New Architecture Workbench Project");
  return { project };
});

app.patch("/api/projects/:projectId", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const body = (request.body ?? {}) as { currentRole?: string; name?: string };
  const project = updateProject(db, projectId, {
    currentRole: body.currentRole,
    name: body.name,
  });
  return { project };
});

app.delete("/api/projects/:projectId", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return deleteProject(db, projectId);
});

app.post("/api/projects/:projectId/webhooks/ado", async (request, reply) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  assertAdoWebhookSecret(request.headers);
  const result = handleAdoWebhook(db, projectId, request.body);
  reply.status(result.statusCode);
  return result.body;
});

app.post("/api/webhooks/ado", async (request, reply) => {
  assertAdoWebhookSecret(request.headers);
  const result = handleAdoWebhookIntake(db, request.body);
  reply.status(result.statusCode);
  return result.body;
});

app.get("/api/projects/:projectId/workbench", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return getWorkbench(db, projectId);
});

app.post("/api/projects/:projectId/stage-content/clear", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const body = (request.body ?? {}) as { actorRole?: string };
  const result = clearProjectStageContent(db, projectId, {
    actorRole: body.actorRole ?? "Functional Analyst",
    stages: ["business", "hla", "quality"],
  });
  return {
    ...result,
    workbench: getWorkbench(db, projectId),
  };
});

app.get("/api/projects/:projectId/reference-materials", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const query = (request.query ?? {}) as {
    documentType?: string;
    sectionTitle?: string;
    stage?: StageKey | "all";
  };
  return {
    referenceMaterials: listReferenceMaterials(db, projectId, {
      documentType: query.documentType,
      sectionTitle: query.sectionTitle,
      stage: query.stage,
    }),
  };
});

app.post("/api/projects/:projectId/reference-materials", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { reference: createReferenceMaterial(db, projectId, (request.body ?? {}) as Partial<ReferenceMaterial>) };
});

app.patch("/api/reference-materials/:referenceId", async (request) => {
  const { referenceId } = request.params as { referenceId: string };
  return { reference: updateReferenceMaterial(db, referenceId, (request.body ?? {}) as Partial<ReferenceMaterial>) };
});

app.post("/api/documents/:documentId/sections/:sectionId/references", async (request) => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  const body = (request.body ?? {}) as { referenceId?: string };
  if (!body.referenceId) {
    throw new HttpError(400, "referenceId is required.");
  }
  return { sectionReference: attachSectionReference(db, documentId, sectionId, body.referenceId) };
});

app.post("/api/documents/:documentId/sections/:sectionId/visuals", async (request) => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  const body = (request.body ?? {}) as SectionVisualDraft & { actorRole?: string };
  requireDocumentCapability(documentId, request.user?.role ?? body.actorRole ?? "Functional Analyst", "author");
  return {
    visual: createSectionVisual(db, {
      ...((request.body ?? {}) as SectionVisualDraft),
      documentId,
      sectionId,
    }),
  };
});

app.patch("/api/section-visuals/:visualId", async (request) => {
  const { visualId } = request.params as { visualId: string };
  const current = getSectionVisual(db, visualId);
  const body = (request.body ?? {}) as Partial<SectionVisualDraft> & { actorRole?: string };
  requireDocumentCapability(current.documentId, request.user?.role ?? body.actorRole ?? "Functional Analyst", "author");
  const { title, altText, placement, paragraphIndex, sourceText } = body;
  return { visual: updateSectionVisual(db, visualId, Object.fromEntries(Object.entries({ title, altText, placement, paragraphIndex, sourceText }).filter(([, value]) => value !== undefined))) };
});

app.delete("/api/section-visuals/:visualId", async (request) => {
  const { visualId } = request.params as { visualId: string };
  const current = getSectionVisual(db, visualId);
  requireDocumentCapability(current.documentId, request.user?.role ?? (request.body as { actorRole?: string })?.actorRole ?? "Functional Analyst", "author");
  return deleteSectionVisual(db, visualId);
});

app.post("/api/section-visuals/:visualId/render", async (request) => {
  const { visualId } = request.params as { visualId: string };
  const current = getSectionVisual(db, visualId);
  requireDocumentCapability(current.documentId, request.user?.role ?? (request.body as { actorRole?: string })?.actorRole ?? "Functional Analyst", "author");
  return { visual: await renderSectionVisual(db, visualId) };
});

app.get("/api/section-visuals/:visualId/file", async (request, reply) => {
  const { visualId } = request.params as { visualId: string };
  const visual = getSectionVisual(db, visualId);
  if (!visual.localPath) {
    throw new HttpError(404, "Visual file is not available.");
  }
  const resolvedVisualPath = path.resolve(visual.localPath);
  const visualsRoot = visual.kind === "image" ? path.resolve(process.cwd(), "data", "uploads", visual.projectId) : path.resolve(process.cwd(), "data", "visuals");
  if (visual.kind === "image") {
    const upload = visual.uploadId ? getUpload(db, visual.uploadId) : undefined;
    if (!upload || String(upload.project_id) !== visual.projectId || path.resolve(String(upload.local_path)) !== resolvedVisualPath) throw new HttpError(404, "The source image is not available in this project.");
  }
  if (!isPathInside(resolvedVisualPath, visualsRoot) || !fs.existsSync(resolvedVisualPath)) {
    throw new HttpError(404, "Visual file was not found on disk.");
  }
  reply.header("Content-Type", visual.renderMimeType || "application/octet-stream");
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  return reply.send(fs.createReadStream(resolvedVisualPath));
});

app.get("/api/projects/:projectId/brs-completeness", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { completeness: checkBrsCompleteness(db, projectId) };
});

app.get("/api/projects/:projectId/brs-frs-coverage", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { coverage: checkBrsFrsCoverage(db, projectId) };
});

app.get("/api/projects/:projectId/readiness", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { readiness: computeProjectReadiness(db, projectId) };
});

app.get("/api/projects/:projectId/work-queue", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const query = (request.query ?? {}) as { role?: string };
  return { queue: getProjectWorkQueue(db, projectId, query.role ?? "Functional Analyst") };
});

app.get("/api/projects/:projectId/traceability-map", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { traceabilityMap: getTraceabilityMap(db, projectId) };
});

app.get("/api/projects/:projectId/qa", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { qa: getQaWorkbench(db, projectId) };
});

app.get("/api/projects/:projectId/contracts", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { contracts: listApiContractStates(db, projectId) };
});

function requireProjectCapability(request: FastifyRequest, projectId: string, stage: WorkbenchStageKey, capability: WorkbenchCapability) {
  const project = getProject(db, projectId);
  const body = (request.body ?? {}) as { actorRole?: string };
  const role = request.user?.role ?? body.actorRole ?? String(project.current_role);
  if (!hasStageCapability(role, stage, capability)) throw new HttpError(403, `${role} cannot ${capability} ${stage} work.`);
  return role;
}

app.post("/api/projects/:projectId/qa/generate-from-requirements", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const body = (request.body ?? {}) as { actorRole?: string; preview?: boolean; sourceFingerprint?: string };
  const role = requireProjectCapability(request, projectId, "quality", "author");
  const preview = previewQaGeneration(db, projectId);
  if (body.preview) return preview;
  if (body.sourceFingerprint && body.sourceFingerprint !== preview.sourceFingerprint) throw new HttpError(409, "FRS requirements changed. Review the updated test proposals first.");
  return { qa: generateQaFromRequirements(db, projectId, role) };
});

app.post("/api/projects/:projectId/qa/generate-bdd-from-requirements", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  const body = (request.body ?? {}) as { actorRole?: string };
  const role = requireProjectCapability(request, projectId, "quality", "author");
  return { qa: generateBddFromRequirements(db, projectId, role) };
});

app.post("/api/test-cases", async (request) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const projectId = typeof body.projectId === "string" ? body.projectId : getDefaultProjectId(db);
  requireProjectCapability(request, projectId, "quality", "author");
  const testCase = createQaTestCase(db, projectId, body as never);
  return { qa: getQaWorkbench(db, projectId), testCase };
});

app.patch("/api/test-cases/:testCaseId", async (request) => {
  const { testCaseId } = request.params as { testCaseId: string };
  const body = (request.body ?? {}) as { projectId?: string };
  const projectId = body.projectId ?? getDefaultProjectId(db);
  requireProjectCapability(request, projectId, "quality", "author");
  if (!getQaWorkbench(db, projectId).testCases.some((item) => item.id === testCaseId)) throw new HttpError(404, "Test case not found in this project.");
  const testCase = updateQaTestCase(db, testCaseId, body as never);
  return { qa: getQaWorkbench(db, projectId), testCase };
});

app.post("/api/test-runs", async (request) => {
  const body = (request.body ?? {}) as { projectId?: string; testCaseId?: string; status?: string; environment?: string; actualResult?: string };
  if (!body.testCaseId) {
    throw new HttpError(400, "testCaseId is required.");
  }
  const projectId = body.projectId ?? getDefaultProjectId(db);
  requireProjectCapability(request, projectId, "quality", "author");
  if (!["passed", "failed", "blocked", "skipped"].includes(body.status ?? "") || typeof body.environment !== "string" || !body.environment.trim() || typeof body.actualResult !== "string" || !body.actualResult.trim()) throw new HttpError(400, "Record the run result, environment and actual observations.");
  const run = createQaTestRun(db, request.body as never);
  return { qa: getQaWorkbench(db, projectId), run };
});

app.post("/api/test-runs/:runId/evidence", async (request) => {
  const { runId } = request.params as { runId: string };
  const run = getQaTestRun(db, runId);
  requireProjectCapability(request, run.projectId, "quality", "author");
  const fields: Record<string, string> = {};
  let storedFile:
    | {
        fileName: string;
        fileSize: number;
        localPath: string;
        mimeType: string;
        thumbnailPath?: string;
      }
    | undefined;

  const uploadDir = path.resolve(process.cwd(), "data", "qa-evidence", run.projectId, run.id);
  await fsp.mkdir(uploadDir, { recursive: true });

  for await (const part of request.parts()) {
    if (part.type !== "file") {
      fields[part.fieldname] = String(part.value ?? "");
      continue;
    }

    if (storedFile) {
      part.file.resume();
      throw new HttpError(400, "Only one QA evidence file can be uploaded at a time.");
    }

    assertAllowedQaEvidenceFile(part.filename, part.mimetype);
    const safeName = sanitizeEvidenceFileName(part.filename || "qa-evidence");
    const localPath = path.join(uploadDir, `${Date.now()}-${randomUUID()}-${safeName}`);
    await pipeline(part.file, fs.createWriteStream(localPath));
    const stat = await fsp.stat(localPath);

    if (stat.size > QA_EVIDENCE_MAX_BYTES) {
      await fsp.unlink(localPath).catch(() => undefined);
      throw new HttpError(413, "QA evidence files are limited to 25 MB each.");
    }

    storedFile = {
      fileName: part.filename || safeName,
      fileSize: stat.size,
      localPath,
      mimeType: part.mimetype,
      thumbnailPath: part.mimetype.startsWith("image/") ? localPath : undefined,
    };
  }

  if (!storedFile) {
    throw new HttpError(400, "QA evidence file is required.");
  }

  const evidence = createQaTestEvidence(db, {
    evidenceType: storedFile.mimeType.startsWith("image/") ? "image" : "file",
    fileName: storedFile.fileName,
    fileSize: storedFile.fileSize,
    localPath: storedFile.localPath,
    mimeType: storedFile.mimeType,
    notes: fields.notes || `Run-level evidence captured for ${run.environment} ${run.status}.`,
    projectId: fields.projectId || run.projectId,
    runId: run.id,
    testCaseId: run.testCaseId,
    thumbnailPath: storedFile.thumbnailPath,
  });

  return { evidence, qa: getQaWorkbench(db, fields.projectId || run.projectId) };
});

app.post("/api/test-evidence", async (request) => {
  const body = (request.body ?? {}) as { projectId?: string; testCaseId?: string };
  if (!body.testCaseId) {
    throw new HttpError(400, "testCaseId is required.");
  }
  const projectId = body.projectId ?? getDefaultProjectId(db);
  requireProjectCapability(request, projectId, "quality", "author");
  const evidence = createQaTestEvidence(db, request.body as never);
  return { evidence, qa: getQaWorkbench(db, projectId) };
});

app.get("/api/test-evidence/:evidenceId/file", async (request, reply) => {
  const { evidenceId } = request.params as { evidenceId: string };
  const evidence = getQaEvidence(db, evidenceId);
  if (!evidence.localPath) {
    throw new HttpError(404, "QA evidence file is not available.");
  }

  const localPath = path.resolve(evidence.localPath);
  const evidenceRoot = path.resolve(process.cwd(), "data", "qa-evidence");
  if (!isPathInside(localPath, evidenceRoot) || !fs.existsSync(localPath)) {
    throw new HttpError(404, "QA evidence file was not found on disk.");
  }

  const stat = await fsp.stat(localPath);
  reply.header("Content-Length", String(stat.size));
  reply.header("Content-Type", evidence.mimeType || "application/octet-stream");
  reply.header("Content-Disposition", `inline; filename="${sanitizeHeaderFileName(evidence.fileName)}"`);
  return reply.send(fs.createReadStream(localPath));
});

app.post("/api/defects", async (request) => {
  const body = (request.body ?? {}) as { projectId?: string; testCaseId?: string };
  if (!body.testCaseId) {
    throw new HttpError(400, "testCaseId is required.");
  }
  const projectId = body.projectId ?? getDefaultProjectId(db);
  requireProjectCapability(request, projectId, "quality", "author");
  const defect = createQaDefect(db, request.body as never);
  return { defect, qa: getQaWorkbench(db, projectId) };
});

app.patch("/api/projects/:projectId/defects/:defectId", async (request) => {
  const { projectId, defectId } = request.params as { projectId: string; defectId: string };
  const role = requireProjectCapability(request, projectId, "quality", "author");
  const defect = updateQaDefect(db, projectId, defectId, request.body as never, role);
  return { defect, qa: getQaWorkbench(db, projectId) };
});

app.post("/api/projects/:projectId/qa/sign-off", async (request) => {
  const { projectId } = request.params as { projectId: string };
  const role = requireProjectCapability(request, projectId, "quality", "approve");
  const body = request.body as { evidenceId: string; rationale: string; environment: string };
  return { signoff: recordQaSignOff(db, projectId, { ...body, actorRole: role }), qa: getQaWorkbench(db, projectId) };
});

app.get("/api/projects/:projectId/section-versions", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { sectionVersions: listSectionVersions(db, projectId) };
});

app.post("/api/projects/:projectId/chat/sessions", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  getProject(db, projectId);
  const body = (request.body ?? {}) as {
    documentId?: string;
    sectionId?: string;
    stageKey?: StageKey;
    title?: string;
  };
  const stageKey = body.stageKey ?? "business";
  const sessionProjectId = stageKey === "standards" ? GLOBAL_STANDARDS_SCOPE_ID : projectId;
  const session = createChatSession(db, {
    documentId: body.documentId,
    projectId: sessionProjectId,
    sectionId: body.sectionId,
    stageKey,
    title: body.title,
  });
  return {
    messages: listChatMessages(db, String(session.id)),
    session,
  };
});

app.get("/api/chat/sessions/:sessionId/messages", async (request) => {
  const { sessionId } = request.params as { sessionId: string };
  return { messages: listChatMessages(db, sessionId) };
});

app.get("/api/projects/:projectId/agent-runs", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { agentRuns: listAgentRuns(db, projectId) };
});

app.get("/api/agent-skills", async () => {
  return { skills: await listOkfSkills() };
});

app.get("/api/agent-skills/validate", async () => {
  return await validateOkfSkillBundle();
});

app.get("/api/agent-skills/selection", async (request) => {
  const query = (request.query ?? {}) as {
    documentId?: string;
    prompt?: string;
    sectionId?: string;
    stage?: StageKey;
    stageSkillId?: string;
  };
  if (!query.stage || !["standards", "business", "hla", "quality"].includes(query.stage)) {
    throw new HttpError(400, "A valid stage is required to select contextual agent skills.");
  }
  return {
    skills: await selectOkfSkillsForContext({
      currentDocumentId: query.documentId,
      prompt: query.prompt,
      selectedSectionId: query.sectionId,
      stage: query.stage,
      stageSkillId: query.stageSkillId ?? getStageAgentSkill(query.stage).skillId,
    }),
  };
});

app.post("/api/agent-skills/revisions", async (request) => {
  const body = (request.body ?? {}) as {
    agentMode?: "single_agent" | "multi_agent_review";
    allowedAgents?: string[];
    allowedTools?: string[];
    approvalMode?: "none" | "before_execution" | "before_merge" | "before_release";
    artifactKinds?: string[];
    body?: string;
    dependsOn?: string[];
    description?: string;
    domain?: string;
    eligibleStages?: StageKey[];
    executionAuthority?: "propose" | "execute" | "independently_verify" | "attest";
    failureRoutes?: string[];
    id?: string;
    kenteDomain?: "paragon" | "microfrontend" | "microservice" | "testing" | "qa";
    method?: "workbench" | "bmad" | "openspec" | "hybrid";
    methodRole?: string;
    owner?: string;
    priority?: number;
    promptSignals?: string[];
    requiresPromptSignal?: boolean;
    requiredEvidence?: string[];
    riskLevel?: "low" | "medium" | "high" | "critical";
    sourceUrls?: string[];
    stage?: StageKey | "shared";
    status?: "draft" | "active" | "deprecated";
    subagentRoles?: string[];
    successCriteria?: string[];
    taskTypes?: string[];
    targetDocuments?: string[];
    targetSections?: string[];
    title?: string;
    version?: string;
    workflowIds?: string[];
  };
  if (!body.id || !body.title || !body.description || !body.stage || !body.version) {
    throw new HttpError(400, "id, title, description, stage, and version are required for an OKF skill revision.");
  }
  const skill = await writeOkfSkillRevision({
    agentMode: body.agentMode ?? "single_agent",
    allowedAgents: body.allowedAgents,
    allowedTools: body.allowedTools ?? [],
    approvalMode: body.approvalMode,
    artifactKinds: body.artifactKinds,
    body: body.body ?? "# Purpose\n\nDraft skill content.",
    dependsOn: body.dependsOn,
    description: body.description,
    domain: body.domain,
    eligibleStages: body.eligibleStages,
    executionAuthority: body.executionAuthority,
    failureRoutes: body.failureRoutes,
    id: body.id,
    kenteDomain: body.kenteDomain,
    method: body.method,
    methodRole: body.methodRole,
    owner: body.owner,
    priority: body.priority,
    promptSignals: body.promptSignals,
    requiresPromptSignal: body.requiresPromptSignal,
    requiredEvidence: body.requiredEvidence,
    riskLevel: body.riskLevel,
    sourceUrls: body.sourceUrls,
    stage: body.stage,
    status: body.status ?? "draft",
    subagentRoles: body.subagentRoles ?? [],
    successCriteria: body.successCriteria,
    taskTypes: body.taskTypes,
    targetDocuments: body.targetDocuments,
    targetSections: body.targetSections,
    title: body.title,
    version: body.version,
    workflowIds: body.workflowIds,
  });
  createAuditEvent(db, {
    action: "okf.skill.revision.saved",
    actorRole: "Admin",
    details: { status: body.status ?? "draft", version: body.version },
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    targetId: body.id,
    targetType: "agent_skill",
  });
  return { skill, validation: await validateOkfSkillBundle() };
});

app.get("/api/projects/:projectId/monitor-findings", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { findings: listMonitorFindings(db, projectId) };
});

app.post("/api/projects/:projectId/monitor/scan", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  getProject(db, projectId);
  const created = runProjectMonitorScan(db, projectId);
  return { created: created.length, findings: listMonitorFindings(db, projectId) };
});

app.post("/api/monitor-findings/:key/dismiss", async (request) => {
  const { key } = request.params as { key: string };
  return { finding: dismissMonitorFinding(db, key) };
});

app.post("/api/chat/sessions/:sessionId/stream", async (request, reply) => {
  const { sessionId } = request.params as { sessionId: string };
  const body = (request.body ?? {}) as {
    context?: Partial<ChatContext>;
    prompt?: string;
  };

  reply.raw.writeHead(200, {
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  reply.hijack();

  const writeEvent = (event: string, data: unknown) => {
    reply.raw.write(`event: ${event}\n`);
    reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await streamAssistantResponse(
      db,
      {
        context: body.context ?? {},
        prompt: body.prompt ?? "",
        sessionId,
      },
      {
        onAction: (action) => writeEvent("action.proposed", action),
        onDelta: (delta) => writeEvent("message.delta", { delta }),
        onDone: (payload) => writeEvent("message.done", payload),
        onStep: (step) => writeEvent("agent.step", step),
      },
    );
  } catch (error) {
    writeEvent("error", {
      error: error instanceof Error ? error.message : "Chat stream failed.",
    });
  } finally {
    reply.raw.end();
  }
});

app.post("/api/chat/actions/:actionId/apply", async (request) => {
  const { actionId } = request.params as { actionId: string };
  const body = (request.body ?? {}) as { actorRole?: string; documentId?: string; sectionId?: string; expectedRunVersion?: number; expectedReviewRevision?: number };
  const actorRole = body.actorRole ?? "Functional Analyst";
  const action = getProposedAction(db, actionId);
  const documentId = body.documentId ?? action.payload.documentId ?? action.payload.targetDocumentId;
  if (documentId) {
    requireDocumentCapability(documentId, actorRole, "author");
  }
  if (action.payload.harnessSource) {
    if (!harnessEnabled()) throw new HttpError(409, "Enable the local harness before applying its proposals.");
    const projectId = String(action.projectId);
    return harnessCommand(db, projectId, String(request.headers["idempotency-key"] ?? ""), { actionId, actorRole, version: body.expectedRunVersion }, () => {
      expectHarnessVersion(getHarnessRun(db, projectId, action.payload.harnessSource!.runId), Number(body.expectedRunVersion));
      return applyProposedAction(db, actionId, actorRole);
    });
  }
  return applyProposedActionAndRenderVisuals(db, actionId, actorRole, {
    documentId: body.documentId,
    sectionId: body.sectionId,
    expectedReviewRevision: body.expectedReviewRevision,
  });
});

app.post("/api/chat/actions/:actionId/triage-comment", async (request) => {
  const { actionId } = request.params as { actionId: string };
  const body = (request.body ?? {}) as { actorRole?: string };
  return triageWebhookCommentAction(db, actionId, body.actorRole ?? "Functional Analyst");
});

app.post("/api/chat/actions/:actionId/reject", async (request) => {
  const { actionId } = request.params as { actionId: string };
  const body = (request.body ?? {}) as { actorRole?: string; expectedRunVersion?: number };
  const action = getProposedAction(db, actionId), actorRole = request.user?.role ?? body.actorRole ?? "Functional Analyst";
  if (action.payload.harnessSource && action.payload.documentId) {
    if (!harnessEnabled()) throw new HttpError(409, "Enable the local harness before reviewing its proposals.");
    requireDocumentCapability(action.payload.documentId, actorRole, "review");
    return harnessCommand(db, String(action.projectId), String(request.headers["idempotency-key"] ?? ""), { kind: "reject", actionId, actorRole, version: body.expectedRunVersion }, () => {
      const run = getHarnessRun(db, String(action.projectId), action.payload.harnessSource!.runId);
      expectHarnessVersion(run, Number(body.expectedRunVersion));
      const rejected = rejectProposedAction(db, actionId, actorRole);
      run.status = "waiting_review"; run.reason = { code: "revision_requested", message: "The proposal was rejected; it is not complete.", nextAction: "Provide revision feedback and resume, or cancel." };
      writeHarnessRun(db, run, { type: "proposal.rejected", data: { actionId, actorRole } });
      return rejected;
    });
  }
  return rejectProposedAction(db, actionId, actorRole);
});

app.post("/api/chat/actions/:actionId/revert", async (request) => {
  const { actionId } = request.params as { actionId: string };
  const body = (request.body ?? {}) as { actorRole?: string };
  return revertAppliedAction(db, actionId, body.actorRole ?? "Functional Analyst");
});

function requireDocumentCapability(documentId: string, actorRole: string, capability: WorkbenchCapability) {
  const document = getDocument(db, documentId);
  const stage = String(document.stage_key) as WorkbenchStageKey;
  if (!hasDocumentCapability(actorRole, stage, documentId, capability)) {
    throw new HttpError(403, `${actorRole} cannot ${capability} ${stage} work. Switch to an authorized role.`);
  }
  return document;
}

app.get("/api/documents/:documentId/sections/:sectionId", async request => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  return { section: getSection(db, documentId, sectionId) };
});

app.patch("/api/documents/:documentId/sections/:sectionId", async (request) => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  const body = (request.body ?? {}) as { actorRole?: string; body?: string[]; expectedRevision?: number };
  body.actorRole = request.user?.role ?? body.actorRole;
  if (!Array.isArray(body.body) || !body.body.every(paragraph => typeof paragraph === "string")) {
    throw new HttpError(400, "body must be an array of section paragraphs.");
  }
  requireDocumentCapability(documentId, body.actorRole ?? "Functional Analyst", "author");
  return {
    section: patchSection(db, documentId, sectionId, body.body, body.actorRole ?? "Functional Analyst", "edit", "Section text updated.", body.expectedRevision),
  };
});

app.patch("/api/documents/:documentId/quality-checks", async (request) => {
  const { documentId } = request.params as { documentId: string };
  const body = (request.body ?? {}) as {
    actorRole?: string;
    label?: string;
    state?: "pass" | "warn" | "open";
  };
  if (!body.label || !body.state) {
    throw new HttpError(400, "label and state are required.");
  }
  requireDocumentCapability(documentId, body.actorRole ?? "Functional Analyst", "review");
  return {
    qualityCheck: updateDocumentQualityCheck(
      db,
      documentId,
      body.label,
      body.state,
      body.actorRole ?? "Functional Analyst",
    ),
  };
});

app.post("/api/documents/:documentId/sections/:sectionId/status", async (request) => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  const body = (request.body ?? {}) as { actorRole?: string; status?: SectionStatus };
  if (!body.status) {
    throw new HttpError(400, "status is required.");
  }
  if (!["Draft", "AI-generated", "Reviewed", "Approved"].includes(body.status)) throw new HttpError(400, "Choose Draft, AI-generated or Reviewed.");
  if (body.status === "Approved") throw new HttpError(400, "Use the section approval action to approve a revision.");
  body.actorRole = request.user?.role ?? body.actorRole;
  requireDocumentCapability(
    documentId,
    body.actorRole ?? "Functional Analyst",
    body.status === "Reviewed" ? "review" : "author",
  );
  return {
    section: setSectionStatus(db, documentId, sectionId, body.status, body.actorRole ?? "Functional Analyst"),
  };
});

app.post("/api/documents/:documentId/sections/:sectionId/approvals", async (request, reply) => {
  const { documentId, sectionId } = request.params as { documentId: string; sectionId: string };
  const body = (request.body ?? {}) as {
    actorRole?: string;
    comment?: string;
    decision?: string;
    expectedRevision?: number;
  };
  if (body.decision && !["approved", "changes requested", "rejected"].includes(body.decision)) throw new HttpError(400, "Choose approved or changes requested.");
  if (body.decision && body.decision !== "approved" && !body.comment?.trim()) throw new HttpError(400, "Add a reason for the requested changes.");
  requireDocumentCapability(documentId, body.actorRole ?? "Functional Analyst", "approve");
  const result = attemptSectionApproval(db, {
    actorRole: body.actorRole ?? "Functional Analyst",
    comment: body.comment ?? "",
    decision: body.decision ?? "approved",
    documentId,
    sectionId,
    expectedRevision: body.expectedRevision,
  });
  if (!result.validation.pass) {
    reply.status(409);
  }
  const documentReadyBlockers = result.validation.reasons.filter((reason) =>
    reason.toLowerCase().includes("document-ready"),
  );
  return documentReadyBlockers.length
    ? {
        ...result,
        blockers: documentReadyBlockers,
        code: "document_draft_not_ready",
        documentId,
        sectionId,
      }
    : result;
});

app.post("/api/documents/:documentId/approvals", async (request, reply) => {
  const { documentId } = request.params as { documentId: string };
  const body = (request.body ?? {}) as { actorRole?: string; decision?: string };
  requireDocumentCapability(documentId, body.actorRole ?? "Functional Analyst", "approve");
  const result = attemptApproval(db, {
    actorRole: body.actorRole ?? "Functional Analyst",
    decision: body.decision ?? "approved",
    documentId,
  });
  if (!result.validation.pass) {
    reply.status(409);
  }
  return result;
});

app.get("/api/projects/:projectId/audit-events", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { auditEvents: listAuditEvents(db, projectId) };
});

app.get("/api/documents/:documentId/export", async (request, reply) => {
  const { documentId } = request.params as { documentId: string };
  const { format = "markdown" } = request.query as { format?: string };
  const result = exportDocument(db, documentId, format);
  if (!result) throw new HttpError(400, "Choose Markdown, Word-compatible document, or Print/PDF.");
  reply.type(result.contentType);
  reply.header("Content-Disposition", `${format === "print" ? "inline" : "attachment"}; filename="${result.filename}"`);
  return reply.send(result.body);
});

app.post("/api/projects/:projectId/uploads", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  getProject(db, projectId);
  if (projectId === GLOBAL_STANDARDS_SCOPE_ID) requireStandardsAdmin(request);
  const upload = await request.file();

  if (!upload) {
    throw new HttpError(400, "Upload file is required.");
  }

  const record = await storeProjectUpload({
    file: upload.file,
    filename: upload.filename,
    mimetype: upload.mimetype,
    projectId,
  });
  const proposedActions = createDocumentIntakeProposals(db, projectId, record);

  return { proposedActions, upload: record };
});

app.get("/api/projects/:projectId/uploads", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return { uploads: getWorkbench(db, projectId).uploads };
});

app.post("/api/uploads/:uploadId/index", async (request) => {
  const { uploadId } = request.params as { uploadId: string };
  return { upload: await indexUploadWithOpenAI(db, uploadId) };
});

app.get("/api/projects/:projectId/standards-documents", async (request) => {
  const query = (request.query ?? {}) as { category?: "templates" | "patterns" };
  return {
    standardsDocuments: listStandardsDocuments(
      db,
      GLOBAL_STANDARDS_SCOPE_ID,
      query.category ? normalizeStandardsDocumentCategory(query.category) : undefined,
    ),
  };
});

app.get("/api/standards-documents", async (request) => {
  const query = (request.query ?? {}) as { category?: "templates" | "patterns" };
  return {
    standardsDocuments: listStandardsDocuments(
      db,
      GLOBAL_STANDARDS_SCOPE_ID,
      query.category ? normalizeStandardsDocumentCategory(query.category) : undefined,
    ),
  };
});

app.get("/api/standards/policies", async () => ({ versions: listStandardsPolicies(db) }));
registerTemplateRoutes(app, db, requireStandardsAdmin);
app.post("/api/standards/policies", async request => {
  requireStandardsAdmin(request);
  const body = (request.body ?? {}) as { config?: unknown; baseVersion: number };
  const versions = draftStandardsPolicy(db, body.config, body.baseVersion);
  createAuditEvent(db, { actorRole: "Admin", projectId: GLOBAL_STANDARDS_SCOPE_ID, action: "standards.policy.drafted", targetType: "standards_policy", targetId: String(versions[0].version), details: { baseVersion: body.baseVersion } });
  return { versions };
});
app.post("/api/standards/policies/:version/approve", async request => {
  requireStandardsAdmin(request);
  const version = Number((request.params as { version: string }).version);
  return db.transaction(() => {
    const versions = approveStandardsPolicy(db, version);
    const active = versions.find(item => item.version === version)!;
    const document = listDocuments(db, GLOBAL_STANDARDS_SCOPE_ID).find(item => logicalArtifactId(item.id) === "standards-os")!;
    const section = document.sections.find(item => /quality rules/i.test(item.title))!;
    patchSection(db, document.id, section.id, [...section.body.filter(paragraph => !paragraph.startsWith("Policy baseline version ")), `Policy baseline version ${version}.\nQA design coverage before FRS approval: ${active.config.requireQaDesignForFrs ? "required" : "optional"}.\nHuman-reviewed eTOM mappings: ${active.config.requireApprovedMappings ? "required" : "optional"}.\nRequired architecture views, each with baseline, transition and target: ${active.config.requiredArchitectureViews.join(", ") || "project-defined"}.`], "Admin");
    attemptSectionApproval(db, { documentId: document.id, sectionId: section.id, actorRole: "Admin" });
    createAuditEvent(db, { actorRole: "Admin", projectId: GLOBAL_STANDARDS_SCOPE_ID, action: "standards.policy.approved", targetType: "standards_policy", targetId: String(version), details: active.config });
    return { versions };
  })();
});

function requireStandardsAdmin(request: FastifyRequest) {
  const role = request.user?.role ?? request.headers["x-workbench-role"] ?? getProject(db, getDefaultProjectId(db)).current_role;
  if (role !== "Admin") throw new HttpError(403, "Only Admin can change global standards files. Specialists can view and download them.");
}

async function createGlobalStandardsDocumentFromUpload(request: FastifyRequest) {
  requireStandardsAdmin(request);
  getProject(db, GLOBAL_STANDARDS_SCOPE_ID);
  const upload = await request.file();

  if (!upload) {
    throw new HttpError(400, "Standards document file is required.");
  }

  validateStandardsDocumentFile(upload.filename, upload.mimetype);
  const uploadRecord = await storeProjectUpload({
    file: upload.file,
    filename: upload.filename,
    mimetype: upload.mimetype,
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
  });
  const fields = upload.fields as Record<string, unknown> | undefined;
  const category = normalizeStandardsDocumentCategory(getMultipartTextField(fields, "category"));
  const title = getMultipartTextField(fields, "title") ?? upload.filename;
  const description = getMultipartTextField(fields, "description") ?? "";
  const standardsDocument = createStandardsDocument(db, {
    category,
    description,
    projectId: GLOBAL_STANDARDS_SCOPE_ID,
    title,
    uploadId: String(uploadRecord.id),
  });

  // Standards apply to every project, so index them into the global vector
  // store for agent file search. Indexing failures are recorded on the upload
  // and must not fail the document upload itself.
  void indexUploadWithOpenAI(db, String(uploadRecord.id)).catch(() => undefined);

  return { standardsDocument };
}

app.post("/api/projects/:projectId/standards-documents", async (request) => {
  return createGlobalStandardsDocumentFromUpload(request);
});

app.post("/api/standards-documents", async (request) => {
  return createGlobalStandardsDocumentFromUpload(request);
});

app.patch("/api/standards-documents/:standardsDocumentId", async (request) => {
  requireStandardsAdmin(request);
  const { standardsDocumentId } = request.params as { standardsDocumentId: string };
  const body = (request.body ?? {}) as {
    category?: "templates" | "patterns";
    description?: string;
    title?: string;
  };
  return {
    standardsDocument: updateStandardsDocument(db, standardsDocumentId, {
      category: body.category ? normalizeStandardsDocumentCategory(body.category) : undefined,
      description: body.description,
      title: body.title,
    }),
  };
});

app.put("/api/standards-documents/:standardsDocumentId/file", async (request) => {
  requireStandardsAdmin(request);
  const { standardsDocumentId } = request.params as { standardsDocumentId: string };
  const current = getStandardsDocumentFile(db, standardsDocumentId).document;
  const upload = await request.file();

  if (!upload) {
    throw new HttpError(400, "Replacement standards document file is required.");
  }

  validateStandardsDocumentFile(upload.filename, upload.mimetype);
  const uploadRecord = await storeProjectUpload({
    file: upload.file,
    filename: upload.filename,
    mimetype: upload.mimetype,
    projectId: current.projectId,
  });
  const fields = upload.fields as Record<string, unknown> | undefined;
  const title = getMultipartTextField(fields, "title");
  const description = getMultipartTextField(fields, "description");

  void indexUploadWithOpenAI(db, String(uploadRecord.id)).catch(() => undefined);

  return {
    standardsDocument: updateStandardsDocument(db, standardsDocumentId, {
      description,
      title,
      uploadId: String(uploadRecord.id),
    }),
  };
});

app.delete("/api/standards-documents/:standardsDocumentId", async (request) => {
  requireStandardsAdmin(request);
  const { standardsDocumentId } = request.params as { standardsDocumentId: string };
  return deleteStandardsDocument(db, standardsDocumentId);
});

app.get("/api/standards-documents/:standardsDocumentId/file", async (request, reply) => {
  const { standardsDocumentId } = request.params as { standardsDocumentId: string };
  const { document, localPath } = getStandardsDocumentFile(db, standardsDocumentId);
  const resolvedStandardsPath = path.resolve(localPath);
  const uploadsRoot = path.resolve(process.cwd(), "data", "uploads");
  if (!isPathInside(resolvedStandardsPath, uploadsRoot) || !fs.existsSync(resolvedStandardsPath)) {
    throw new HttpError(404, "Standards document file was not found on disk.");
  }
  reply.header("Content-Type", document.mimeType || "application/octet-stream");
  reply.header("Content-Disposition", `inline; filename="${document.fileName.replace(/"/g, "")}"`);
  return reply.send(fs.createReadStream(resolvedStandardsPath));
});

app.post("/api/contracts/compare", async (request) => {
  const body = (request.body ?? {}) as {
    contract?: Record<string, unknown>;
    contractId?: string;
    preprodOpenApi?: unknown;
    prodOpenApi?: unknown;
    projectId?: string;
  };
  const result = compareOpenApiDocuments(body.preprodOpenApi, body.prodOpenApi);
  if (body.projectId && body.contractId) {
    requireContractAuthor(request, body.projectId);
    const contract = saveContractDraft(db, body.projectId, { ...body.contract, id: body.contractId, preprodOpenApi: body.preprodOpenApi, prodOpenApi: body.prodOpenApi });
    return { ...result, contract, parityStatus: contract.parityStatus };
  }
  return result;
});

app.post("/api/projects/:projectId/contracts", async (request) => {
  const { projectId } = request.params as { projectId: string };
  const body = (request.body ?? {}) as { contract: Record<string, unknown>; actorRole?: string };
  requireContractAuthor(request, projectId);
  return { contract: saveContractDraft(db, projectId, body.contract) };
});

app.get("/api/projects/:projectId/contracts/runs", async (request) => {
  const { projectId } = request.params as { projectId: string };
  getProject(db, projectId);
  return { runs: listContractRuns(db, projectId) };
});

app.post("/api/projects/:projectId/contracts/:contractId/risk-acceptance", async (request) => {
  const { projectId, contractId } = request.params as { projectId: string; contractId: string };
  const body = request.body as { actorRole: string; approver: string; rationale: string; fingerprint: string };
  return { contract: acceptContractRisk(db, projectId, contractId, { ...body, actorRole: request.user?.role ?? body.actorRole }) };
});

function requireContractAuthor(request: FastifyRequest, projectId: string) {
  const project = getProject(db, projectId);
  const body = (request.body ?? {}) as { actorRole?: string };
  const role = request.user?.role ?? body.actorRole ?? String(project.current_role);
  if (!hasDocumentCapability(role, "business", "api-contracts", "author")) throw new HttpError(403, "Use the functional analyst role to edit or execute API contracts.");
}

app.post("/api/contracts/run", async (request) => {
  const body = (request.body ?? {}) as {
    baseUrl?: string;
    contractId?: string;
    curl?: string;
    environment?: string;
    fixture?: Record<string, unknown>;
    projectId?: string;
    testCaseId?: string;
    confirmProduction?: boolean;
  };
  if (!body.baseUrl || !body.baseUrl.trim()) {
    throw new HttpError(400, "An environment baseUrl is required to run a contract test.");
  }
  if (!body.projectId || !body.contractId || !body.testCaseId) throw new HttpError(400, "projectId, contractId and testCaseId are required.");
  requireContractAuthor(request, body.projectId);
  const contract = getApiContractState(db, body.projectId, body.contractId);
  if (!contract) throw new HttpError(404, "Save this contract before running tests.");
  if (!["preprod", "prod"].includes(body.environment ?? "")) throw new HttpError(400, "Select preprod or prod.");
  const configuredBase = contract.data[body.environment === "prod" ? "prodBaseUrl" : "preprodBaseUrl"];
  if (body.baseUrl !== configuredBase) throw new HttpError(409, "The execution target differs from the saved environment. Save and review the contract first.");
  if (body.environment === "prod" && body.confirmProduction !== true) throw new HttpError(409, "Production execution requires explicit confirmation.");
  const testCase = (Array.isArray(contract.data.testCases) ? contract.data.testCases as Array<Record<string, unknown>> : []).find(item => item.id === body.testCaseId && item.enabled !== false);
  if (!testCase || typeof testCase.fixtureJson !== "string") throw new HttpError(400, "Choose an enabled test case saved in this contract.");
  const savedCurl = contract.data[body.environment === "prod" ? "prodCurl" : "preprodCurl"];
  if (typeof savedCurl !== "string" || savedCurl !== body.curl) throw new HttpError(409, "Save and review the request before executing it.");
  let fixture: Record<string, unknown>;
  try { fixture = JSON.parse(testCase.fixtureJson); } catch { throw new HttpError(400, "The saved test fixture is not valid JSON."); }
  const allowPrivateHosts = process.env.CONTRACT_RUNNER_ALLOW_PRIVATE_HOSTS === "true";
  const parsedCurl = parseCurl(savedCurl);
  const requestWithFixture = applyFixtureToParsedCurl(parsedCurl, fixture);
  assertAllowedBaseUrl(requestWithFixture.url, body.baseUrl);
  await assertContractTargetAllowed(requestWithFixture.url, allowPrivateHosts);
  const start = performance.now();
  const response = await fetch(requestWithFixture.url, {
    signal: AbortSignal.timeout(30_000),
    body: requestWithFixture.body,
    headers: requestWithFixture.headers,
    method: requestWithFixture.method,
    redirect: "manual",
  });
  const responseText = await response.text();
  const result = buildRunResult({
    actualStatus: response.status,
    durationMs: Math.round(performance.now() - start),
    fixture,
    request: requestWithFixture,
    responseText,
  });
  const run = recordContractRun(db, body.projectId, body.contractId, body.environment!, body.testCaseId, result);
  return { ...result, runId: run.id, createdAt: run.createdAt };
});

app.post("/api/risk-evidence", async (request) => {
  const parts = request.parts();
  let evidence:
    | {
        fileName: string;
        localPath: string;
        mimeType: string;
        receivedBytes: number;
      }
    | undefined;
  const fields: Record<string, string> = {};

  const uploadDir = path.resolve(process.cwd(), "data", "risk-evidence");
  await fsp.mkdir(uploadDir, { recursive: true });

  for await (const part of parts) {
    if (part.type === "file") {
      const safeName = path.basename(part.filename).replace(/[^\w.\- ()]/g, "_");
      const localPath = path.join(uploadDir, `${Date.now()}-${safeName}`);
      await pipeline(part.file, fs.createWriteStream(localPath));
      const stat = await fsp.stat(localPath);
      evidence = {
        fileName: part.filename,
        localPath,
        mimeType: part.mimetype,
        receivedBytes: stat.size,
      };
    } else {
      fields[part.fieldname] = String(part.value ?? "");
    }
  }

  if (!evidence) {
    throw new HttpError(400, "Business risk evidence file is required.");
  }

  const projectId = fields.projectId || getDefaultProjectId(db);
  const contractId = fields.contractId || `risk-${Date.now()}`;
  const record = attachContractRiskEvidence(db, projectId, contractId, evidence);
  return {
    businessRiskAccepted: false,
    evidenceId: record.evidenceId,
    fileName: evidence.fileName,
    receivedBytes: evidence.receivedBytes,
    stored: true,
    uploadedAt: new Date().toISOString(),
  };
});

app.post("/api/ado/projects/resolve", async (request) => {
  const result = (await resolveAdoProject(request.body)) as Record<string, unknown>;
  persistAdoResult(request.body, result, result.status === "linked existing" ? "linked existing" : "unlinked");
  return result;
});

app.post("/api/ado/projects/search", async (request) => {
  const result = await searchAdoProjectsForWorkbench(
    request.body as { limit?: number; organizationUrl?: string; query?: string },
    adoClientOptions(),
  );
  return { ...result, mockMode: isAdoMockMode() };
});

app.post("/api/ado/projects/pull", async (request) =>
  pullAdoProjectIntoWorkbench(
    db,
    request.body as { organizationUrl?: string; projectId?: string; projectReference?: string },
    adoClientOptions(),
  ),
);

app.post("/api/ado/projects/create-preview", async (request) =>
  buildCreatePreview(request.body as { processName?: string; projectReference?: string; organizationUrl?: string }),
);

app.post("/api/ado/projects/create", async (request) => {
  const result = (await createAdoProject(request.body)) as Record<string, unknown>;
  persistAdoResult(request.body, result, "linked existing");
  return result;
});

app.post("/api/ado/wiki/pull", async (request) => {
  const result = (await pullWikiPages(request.body)) as Record<string, unknown>;
  persistAdoResult(request.body, result, "synced");
  return result;
});

app.post("/api/ado/wiki/push", async (request) => {
  enforcePublishGate(request.body);
  const projectId = resolveProjectIdFromInput(request.body);
  const payload = await prepareAdoPayloadWithRenderedVisuals(withQaSnapshot(request.body, projectId), projectId);
  try {
    const result = (await pushWikiPages(payload)) as Record<string, unknown>;
    persistAdoResult(request.body, result, "synced");
    return result;
  } catch (error) {
    markVisualAttachmentsFromError(error);
    throw error;
  }
});

app.post("/api/ado/wiki/push-section", async (request) => {
  const body = (request.body ?? {}) as {
    documentId?: string;
    organizationUrl?: string;
    projectId?: string;
    projectReference?: string;
    actorRole?: string;
    sectionId?: string;
  };
  const projectId = resolveProjectIdFromInput(body);
  const documents = listDocuments(db, projectId);
  const document = documents.find((item) => item.id === body.documentId);
  const section = document?.sections.find((item) => item.id === body.sectionId);

  if (!document || !section || !body.documentId || !body.sectionId) {
    throw new HttpError(404, "Document section was not found.");
  }

  requireDocumentCapability(body.documentId, body.actorRole ?? "Functional Analyst", "publish");

  if (section.status !== "Approved") {
    throw new HttpError(409, "Only approved sections can be posted to ADO.");
  }
  assertDocumentReadyText(section.body, {
    documentId: body.documentId,
    sectionId: body.sectionId,
    sectionTitle: section.title,
  });

  try {
    const prepared = await prepareAdoPayloadWithRenderedVisuals(
      {
        documentId: body.documentId,
        organizationUrl: body.organizationUrl,
        projectId,
        projectReference: body.projectReference,
        sectionId: body.sectionId,
        snapshot: {
          documents: [
            {
              ...document,
              sections: [section],
            },
          ],
        },
      },
      projectId,
      { documentId: body.documentId, sectionId: body.sectionId },
    );
    const preparedDocuments = (
      prepared.snapshot && typeof prepared.snapshot === "object" && Array.isArray((prepared.snapshot as Record<string, unknown>).documents)
        ? ((prepared.snapshot as Record<string, unknown>).documents as typeof documents)
        : []
    );
    const preparedDocument = preparedDocuments.find((item) => item.id === body.documentId) ?? document;
    const preparedSection = preparedDocument.sections.find((item) => item.id === body.sectionId) ?? section;
    const mockMode = isAdoMockMode();
    const publishInput = {
      document: preparedDocument,
      generatedAt: new Date().toISOString(),
      organizationUrl: body.organizationUrl || (mockMode ? "https://dev.azure.com/mock-workbench" : undefined),
      projectReference: body.projectReference || (mockMode ? "Architecture Workbench Demo" : undefined),
      publishMode: "section-approved",
      section: preparedSection,
    };
    const result = (await pushWikiSection(
      publishInput,
      mockMode ? { fetchImpl: createMockAdoFetch(), token: process.env.ADO_PAT ?? "mock-token" } : {},
    )) as Record<string, unknown>;
    const pushedAt = new Date().toISOString();
    const remoteRefs =
      result.remoteRefs && typeof result.remoteRefs === "object"
        ? (result.remoteRefs as Record<string, unknown>)
        : {};
    const sectionRef =
      remoteRefs.sectionPublish && typeof remoteRefs.sectionPublish === "object"
        ? (remoteRefs.sectionPublish as Record<string, unknown>)
        : undefined;
    const sync = setSectionSyncMetadata(db, body.documentId, body.sectionId, {
      adoPageId: typeof sectionRef?.adoId === "string" ? sectionRef.adoId : String(result.adoId ?? ""),
      adoPageRestUrl: typeof sectionRef?.restUrl === "string" ? sectionRef.restUrl : String(result.restUrl ?? ""),
      adoPageWebUrl: typeof sectionRef?.webUrl === "string" ? sectionRef.webUrl : String(result.remoteUrl ?? ""),
      adoWikiPagePath: String(result.pagePath ?? ""),
      etag: typeof sectionRef?.etag === "string" ? sectionRef.etag : String(result.etag ?? ""),
      lastPushedAt: pushedAt,
      remoteUrl: String(result.remoteUrl ?? ""),
      syncStatus: result.status === "remote updated" ? "remote updated" : "posted",
    });
    createSectionVersion(db, {
      actorRole: "Functional Analyst",
      body: section.body,
      documentId: body.documentId,
      eventType: "ado_post",
      sectionId: body.sectionId,
      status: section.status,
      summary: `Posted section to ADO wiki page ${String(result.pagePath ?? "")}.`,
    });
    createAuditEvent(db, {
      action: "section.ado.published",
      actorRole: "Functional Analyst",
      details: {
        pagePath: result.pagePath,
        remoteUrl: result.remoteUrl,
        sectionTitle: section.title,
      },
      projectId,
      targetId: `${body.documentId}:${body.sectionId}`,
      targetType: "document_section",
    });
    persistAdoResult(body, result, "synced");
    return {
      ...result,
      section: {
        ...(result.section && typeof result.section === "object" ? (result.section as Record<string, unknown>) : preparedSection),
        sync,
      },
      sync,
    };
  } catch (error) {
    setSectionSyncMetadata(db, body.documentId, body.sectionId, {
      syncStatus: "post failed",
    });
    markVisualAttachmentsFromError(error);
    throw error;
  }
});

app.post("/api/ado/boards/push", async (request) => {
  enforcePublishGate(request.body);
  const projectId = resolveProjectIdFromInput(request.body);
  const payload = await prepareAdoPayloadWithRenderedVisuals(withQaSnapshot(request.body, projectId), projectId);
  try {
    const result = (await pushBoardWorkItems(payload)) as Record<string, unknown>;
    persistAdoResult(request.body, result, "synced");
    return result;
  } catch (error) {
    markVisualAttachmentsFromError(error);
    throw error;
  }
});

app.post("/api/projects/:projectId/ado/work-item-plan", async (request) => {
  const { projectId: rawProjectId } = request.params as { projectId: string };
  const projectId = rawProjectId === "default" ? getDefaultProjectId(db) : rawProjectId;
  return createDerivedWorkItemPlanProposal(db, projectId);
});

app.post("/api/ado/test-plans/push", async (request) => {
  const body = (request.body ?? {}) as { projectId?: string };
  const projectId = resolveProjectIdFromInput(body);
  const payload = await prepareAdoPayloadWithRenderedVisuals({
    ...body,
    qa: getQaWorkbench(db, projectId),
  }, projectId);
  try {
    const result = (await pushAdoTestPlans(payload)) as Record<string, unknown>;
    persistAdoResult(body, result, "synced");
    return result;
  } catch (error) {
    markVisualAttachmentsFromError(error);
    throw error;
  }
});

app.post("/api/ado/sync/publish-all", async (request) => {
  enforcePublishGate(request.body);
  const projectId = resolveProjectIdFromInput(request.body);
  const payload = await prepareAdoPayloadWithRenderedVisuals(withQaSnapshot(request.body, projectId), projectId);
  try {
    const result = (await publishAllToAdo(payload)) as Record<string, unknown>;
    persistAdoResult(request.body, result, "synced");
    return result;
  } catch (error) {
    markVisualAttachmentsFromError(error);
    throw error;
  }
});

app.all("/api/mock/customer-orders", async (request, reply) => {
  const scenario = String((request.query as { scenario?: string }).scenario ?? "200");
  if (scenario === "401") {
    reply.status(401);
    return { code: "UNAUTHORIZED", message: "Token is missing or invalid." };
  }
  if (scenario === "400") {
    reply.status(400);
    return { code: "VALIDATION_ERROR", message: "productOfferingId is required." };
  }
  if (scenario === "201") {
    reply.status(201);
    return { orderId: "ORD-TEST-201", status: "created" };
  }
  return { eligible: true, status: "ok" };
});

function enforcePublishGate(input: unknown) {
  const projectId = resolveProjectIdFromInput(input);
  const documents = getWorkbench(db, projectId).documents;
  const readinessBlockers: string[] = [];
  let firstBlocked:
    | {
        documentId: string;
        sectionId: string;
        sectionTitle: string;
      }
    | undefined;

  for (const document of documents) {
    for (const section of document.sections) {
      if (!section.body.some((paragraph) => paragraph.trim().length > 0)) {
        continue;
      }
      const readiness = validateDocumentReadyText(section.body, {
        documentId: document.id,
        sectionId: section.id,
        sectionTitle: section.title,
      });
      for (const blocker of readiness.documentReadyBlockers) {
        readinessBlockers.push(`${document.title} / ${section.title}: ${blocker}`);
      }
      if (!firstBlocked && readiness.documentReadyBlockers.length) {
        firstBlocked = {
          documentId: document.id,
          sectionId: section.id,
          sectionTitle: section.title,
        };
      }
    }
  }

  if (readinessBlockers.length) {
    throw new DocumentReadinessError(
      {
        documentId: firstBlocked?.documentId,
        sectionId: firstBlocked?.sectionId,
        sectionTitle: firstBlocked?.sectionTitle,
      },
      readinessBlockers,
    );
  }

  const blocked = documents
    .map((document) => ({
      documentId: document.id,
      title: document.title,
      validation: validateDocumentGate(db, document.id),
    }))
    .filter((item) => !item.validation.pass);

  if (blocked.length) {
    throw new HttpError(
      409,
      `Publish blocked by governance gates: ${blocked
        .map((item) => `${item.title} (${item.validation.reasons.join("; ")})`)
        .join(" | ")}`,
    );
  }
}

function withQaSnapshot(input: unknown, projectId: string) {
  const body = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const saved = getWorkbench(db, projectId);
  const requirements = getRequirementWorkbench(db, projectId);
  const snapshot = {
    ...(body.snapshot && typeof body.snapshot === "object" ? body.snapshot : {}),
    projectId, projectName: String(saved.project.name),
    documents: saved.documents, apiContracts: listApiContractStates(db, projectId), qa: saved.qa,
    requirementRecords: requirements.requirements, acceptanceCriteria: requirements.criteria, remoteRefs: saved.remoteRefs,
  };
  return { ...body, snapshot, qa: saved.qa };
}

async function prepareAdoPayloadWithRenderedVisuals(
  input: unknown,
  projectId: string,
  filter?: { documentId?: string; sectionId?: string },
) {
  const body = input && typeof input === "object" ? { ...(input as Record<string, unknown>) } : {};
  const snapshot =
    body.snapshot && typeof body.snapshot === "object"
      ? { ...(body.snapshot as Record<string, unknown>) }
      : {};
  const sourceDocuments = Array.isArray(snapshot.documents)
    ? (snapshot.documents as Array<Record<string, unknown>>)
    : (getWorkbench(db, projectId).documents as unknown as Array<Record<string, unknown>>);
  const targetVisuals = collectSnapshotVisuals(sourceDocuments, filter);

  for (const visual of targetVisuals) {
    if (visual.kind === "plantuml" && !visual.adoAttachmentPath) {
      const rendered = await renderSectionVisual(db, String(visual.id));
      if (rendered.renderStatus !== "rendered" || !rendered.localPath) {
        throw new HttpError(
          409,
          `PlantUML visual "${rendered.title || visual.title || visual.id}" must be rendered before ADO publishing. Configure PLANTUML_SERVER_URL and render the visual before posting.`,
        );
      }
    }
    if (visual.kind === "image" && !visual.adoAttachmentPath && !visual.localPath) {
      throw new HttpError(
        409,
        `Image visual "${visual.title || visual.id}" has no uploaded file to publish to ADO.`,
      );
    }
  }

  const refreshedVisualById = new Map(
    (listDocuments(db, projectId) as unknown as Array<Record<string, unknown>>).flatMap((document) =>
      (Array.isArray(document.sections) ? document.sections : []).flatMap((section) =>
        (Array.isArray((section as Record<string, unknown>).visuals)
          ? ((section as Record<string, unknown>).visuals as Array<Record<string, unknown>>)
          : []
        ).map((visual) => [String(visual.id), visual] as const),
      ),
    ),
  );
  const documents = sourceDocuments.map((document) => ({
    ...document,
    sections: (Array.isArray(document.sections) ? document.sections : []).map((section) => ({
      ...(section as Record<string, unknown>),
      visuals: (Array.isArray((section as Record<string, unknown>).visuals)
        ? ((section as Record<string, unknown>).visuals as Array<Record<string, unknown>>)
        : []
      ).map((visual) => refreshedVisualById.get(String(visual.id)) ?? visual),
    })),
  }));

  return {
    ...body,
    snapshot: {
      ...snapshot,
      documents,
    },
  };
}

function collectSnapshotVisuals(
  documents: Array<Record<string, unknown>>,
  filter?: { documentId?: string; sectionId?: string },
) {
  return documents.flatMap((document) => {
    if (filter?.documentId && document.id !== filter.documentId) {
      return [];
    }
    return (Array.isArray(document.sections) ? document.sections : []).flatMap((section) => {
      const sectionRecord = section as Record<string, unknown>;
      if (filter?.sectionId && sectionRecord.id !== filter.sectionId) {
        return [];
      }
      return (Array.isArray(sectionRecord.visuals) ? sectionRecord.visuals : [])
        .filter((visual): visual is Record<string, unknown> => Boolean(visual && typeof visual === "object"))
        .filter((visual) => visual.kind === "plantuml" || visual.kind === "image");
    });
  });
}

function assertAllowedQaEvidenceFile(fileName: string | undefined, mimeType: string | undefined) {
  const extension = path.extname(fileName ?? "").toLowerCase();
  const normalizedMime = String(mimeType ?? "").toLowerCase();
  const mimeAllowed = QA_EVIDENCE_ALLOWED_MIME_TYPES.has(normalizedMime);
  const extensionAllowed = QA_EVIDENCE_ALLOWED_EXTENSIONS.has(extension);
  const harAllowed = extension === ".har" && (normalizedMime === "application/octet-stream" || normalizedMime === "application/json");

  if (!mimeAllowed && !extensionAllowed && !harAllowed) {
    throw new HttpError(
      415,
      "Unsupported QA evidence file. Allowed: PNG, JPG/JPEG, WebP, PDF, TXT/MD, JSON, and HAR.",
    );
  }
}

function sanitizeEvidenceFileName(fileName: string) {
  const safeName = path.basename(fileName).replace(/[^\w.\- ()]/g, "_").trim();
  return safeName || "qa-evidence";
}

function sanitizeHeaderFileName(fileName: string) {
  return sanitizeEvidenceFileName(fileName).replace(/"/g, "_");
}

function isPathInside(candidatePath: string, parentPath: string) {
  const relativePath = path.relative(parentPath, candidatePath);
  return Boolean(relativePath) && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
}

async function assertContractTargetAllowed(targetUrl: string, allowPrivateHosts: boolean) {
  let hostname: string;
  try {
    ({ hostname } = assertPublicHttpTarget(targetUrl, { allowPrivateHosts }));
  } catch (error) {
    throw new HttpError(403, error instanceof Error ? error.message : "Contract target host is not allowed.");
  }

  if (allowPrivateHosts || isIpLiteral(hostname)) {
    return;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new HttpError(400, "Could not resolve the contract target host.");
  }

  if (resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new HttpError(403, "Contract target resolves to a private or reserved address.");
  }
}

function collectEvidenceAttachments(result: Record<string, unknown>) {
  const direct = Array.isArray(result.evidenceAttachments) ? result.evidenceAttachments : [];
  const wiki =
    result.wiki && typeof result.wiki === "object" && Array.isArray((result.wiki as Record<string, unknown>).evidenceAttachments)
      ? ((result.wiki as Record<string, unknown>).evidenceAttachments as unknown[])
      : [];
  return [...direct, ...wiki]
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      adoAttachmentUrl: typeof item.adoAttachmentUrl === "string" ? item.adoAttachmentUrl : undefined,
      adoWebUrl: typeof item.adoWebUrl === "string" ? item.adoWebUrl : undefined,
      evidenceId: typeof item.evidenceId === "string" ? item.evidenceId : undefined,
      status: typeof item.status === "string" ? item.status : undefined,
    }));
}

function collectVisualAttachments(result: Record<string, unknown>) {
  const direct = Array.isArray(result.visualAttachments) ? result.visualAttachments : [];
  const wiki =
    result.wiki && typeof result.wiki === "object" && Array.isArray((result.wiki as Record<string, unknown>).visualAttachments)
      ? ((result.wiki as Record<string, unknown>).visualAttachments as unknown[])
      : [];
  const board =
    result.board && typeof result.board === "object" && Array.isArray((result.board as Record<string, unknown>).visualAttachments)
      ? ((result.board as Record<string, unknown>).visualAttachments as unknown[])
      : [];
  const remote =
    result.remoteRefs && typeof result.remoteRefs === "object" && Array.isArray((result.remoteRefs as Record<string, unknown>).visualAttachments)
      ? ((result.remoteRefs as Record<string, unknown>).visualAttachments as unknown[])
      : [];
  return [...direct, ...wiki, ...board, ...remote]
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      adoAttachmentPath:
        typeof item.adoAttachmentPath === "string"
          ? item.adoAttachmentPath
          : typeof item.path === "string"
            ? item.path
            : undefined,
      adoAttachmentUrl:
        typeof item.adoAttachmentUrl === "string"
          ? item.adoAttachmentUrl
          : typeof item.restUrl === "string"
            ? item.restUrl
            : undefined,
      adoWebUrl: typeof item.webUrl === "string" ? item.webUrl : undefined,
      status: typeof item.status === "string" ? item.status : undefined,
      visualId:
        typeof item.visualId === "string"
          ? item.visualId
          : typeof item.localId === "string"
            ? item.localId
            : undefined,
    }));
}

function markVisualAttachmentsFromError(error: unknown) {
  const details = error instanceof AdoClientError && Array.isArray(error.details) ? error.details : [];
  for (const detail of details) {
    if (!detail || typeof detail !== "object") {
      continue;
    }
    const visualId =
      "visualId" in detail && typeof detail.visualId === "string"
        ? detail.visualId
        : "localId" in detail && typeof detail.localId === "string"
          ? detail.localId
          : undefined;
    if (visualId) {
      setSectionVisualAdoMetadata(db, visualId, { adoSyncStatus: "post failed" });
    }
  }
}

function resolveProjectIdFromInput(input: unknown) {
  if (input && typeof input === "object" && "projectId" in input && typeof input.projectId === "string") {
    return input.projectId;
  }
  return getDefaultProjectId(db);
}

function persistAdoResult(input: unknown, result: Record<string, unknown>, syncStatus: string) {
  const projectId = resolveProjectIdFromInput(input);
  const organizationUrl =
    typeof result.organizationUrl === "string"
      ? result.organizationUrl
      : input && typeof input === "object" && "organizationUrl" in input
        ? String(input.organizationUrl ?? "")
        : undefined;
  const projectReference =
    typeof result.projectReference === "string"
      ? result.projectReference
      : input && typeof input === "object" && "projectReference" in input
        ? String(input.projectReference ?? "")
        : undefined;
  const project =
    result.project && typeof result.project === "object"
      ? (result.project as Record<string, unknown>)
      : undefined;
  const wiki = result.wiki && typeof result.wiki === "object" ? (result.wiki as Record<string, unknown>) : undefined;
  const remoteRefs =
    result.remoteRefs && typeof result.remoteRefs === "object"
      ? (result.remoteRefs as {
          bugs?: AdoRemoteRef[];
          project?: AdoRemoteRef;
          wiki?: AdoRemoteRef;
          wikiPages?: AdoRemoteRef[];
          workItems?: AdoRemoteRef[];
          testPlans?: AdoRemoteRef[];
          testSuites?: AdoRemoteRef[];
          testCases?: AdoRemoteRef[];
          testRuns?: AdoRemoteRef[];
          visualAttachments?: AdoRemoteRef[];
          sectionPublish?: AdoRemoteRef;
        })
      : undefined;
  if (remoteRefs) {
    upsertAdoRemoteRefs(db, projectId, remoteRefs);
  }
  for (const evidenceAttachment of collectEvidenceAttachments(result)) {
    if (
      evidenceAttachment.evidenceId &&
      evidenceAttachment.status !== "post failed" &&
      (evidenceAttachment.adoAttachmentUrl || evidenceAttachment.adoWebUrl)
    ) {
      setQaEvidenceAdoMetadata(db, evidenceAttachment.evidenceId, {
        adoAttachmentUrl: evidenceAttachment.adoAttachmentUrl,
        adoWebUrl: evidenceAttachment.adoWebUrl,
      });
    }
  }
  for (const visualAttachment of collectVisualAttachments(result)) {
    if (!visualAttachment.visualId) {
      continue;
    }
    setSectionVisualAdoMetadata(db, visualAttachment.visualId, {
      adoAttachmentPath: visualAttachment.adoAttachmentPath,
      adoAttachmentUrl: visualAttachment.adoAttachmentUrl ?? visualAttachment.adoWebUrl,
      adoSyncStatus: visualAttachment.status === "post failed" ? "post failed" : "posted",
    });
  }
  const projectRef = remoteRefs?.project;
  const wikiRef = remoteRefs?.wiki;
  setProjectAdoMetadata(db, projectId, {
    adoOrgUrl: organizationUrl,
    adoProjectId:
      typeof projectRef?.adoId === "string"
        ? projectRef.adoId
        : typeof project?.id === "string"
          ? project.id
          : undefined,
    adoProjectName:
      typeof projectRef?.name === "string"
        ? projectRef.name
        : typeof project?.name === "string"
          ? project.name
          : undefined,
    adoProjectReference: projectReference,
    adoProjectRestUrl:
      typeof projectRef?.restUrl === "string"
        ? projectRef.restUrl
        : typeof project?.url === "string"
          ? project.url
          : undefined,
    adoProjectWebUrl: typeof projectRef?.webUrl === "string" ? projectRef.webUrl : undefined,
    lastAdoSyncAt:
      typeof projectRef?.lastSyncedAt === "string"
        ? projectRef.lastSyncedAt
        : typeof wikiRef?.lastSyncedAt === "string"
          ? wikiRef.lastSyncedAt
          : new Date().toISOString(),
    syncStatus,
    wikiId:
      typeof wikiRef?.adoId === "string"
        ? wikiRef.adoId
        : typeof wiki?.id === "string"
          ? wiki.id
          : undefined,
    wikiName:
      typeof wikiRef?.name === "string"
        ? wikiRef.name
        : typeof wiki?.name === "string"
          ? wiki.name
          : undefined,
    wikiRestUrl:
      typeof wikiRef?.restUrl === "string"
        ? wikiRef.restUrl
        : typeof wiki?.url === "string"
          ? wiki.url
          : undefined,
    wikiWebUrl: typeof wikiRef?.webUrl === "string" ? wikiRef.webUrl : undefined,
  });
}

const port = Number(process.env.API_PORT ?? 5174);
const host = process.env.API_HOST ?? (harnessEnabled() ? "127.0.0.1" : "0.0.0.0");
assertLocalHarness(host);

try {
  await app.listen({ host, port });
  startMonitorScheduler(db);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
