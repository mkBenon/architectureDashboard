import { checkBrsCompleteness, checkBrsFrsCoverage } from "./business-alignment.js";
import {
  deleteMonitorFinding,
  getQaWorkbench,
  getTraceabilityMap,
  GLOBAL_STANDARDS_SCOPE_ID,
  insertMonitorFinding,
  listDocuments,
  listPendingActions,
  listProjectFindingRows,
  listProjects,
  logicalArtifactId,
  touchMonitorFinding,
  type MonitorFinding,
  type WorkbenchDb,
} from "./db.js";
import { publishWorkbenchEvent } from "./events.js";

// Deterministic, suggestion-only governance monitors. They never change content
// or create proposals — they surface advisories (stale drafts, untriaged
// comments, BRS/FRS coverage gaps, missing QA coverage, traceability blockers)
// so a human can act. Each finding deep-links to where the work is.

type DraftFinding = Omit<MonitorFinding, "key" | "projectId"> & { targetId: string };

const HOUR_MS = 60 * 60 * 1000;

function envHours(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return (Number.isFinite(value) && value >= 0 ? value : fallback) * HOUR_MS;
}

function truncate(value: string, length = 64) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

export function computeProjectFindings(
  db: WorkbenchDb,
  projectId: string,
  now: Date = new Date(),
): MonitorFinding[] {
  const drafts: DraftFinding[] = [];
  const documents = listDocuments(db, projectId);
  const docByLogical = new Map(documents.map((document) => [logicalArtifactId(document.id), document]));
  const staleActionMs = envHours("MONITOR_STALE_ACTION_HOURS", 48);
  const staleTriageMs = envHours("MONITOR_STALE_TRIAGE_HOURS", 24);

  try {
    for (const action of listPendingActions(db, projectId)) {
      const ageMs = now.getTime() - Date.parse(action.createdAt ?? now.toISOString());
      const isTriage = action.type === "triage_webhook_comment";
      if (ageMs < (isTriage ? staleTriageMs : staleActionMs)) {
        continue;
      }
      const days = Math.floor(ageMs / (24 * HOUR_MS));
      const ageLabel = days >= 1 ? `${days} day${days === 1 ? "" : "s"}` : `${Math.max(1, Math.floor(ageMs / HOUR_MS))}h`;
      const documentId = action.payload.documentId ?? action.payload.targetDocumentId;
      const doc = documents.find((item) => item.id === documentId);
      drafts.push({
        detail: truncate(action.rationale ?? "", 160),
        documentId,
        sectionId: action.payload.sectionId ?? action.payload.targetSectionId,
        severity: isTriage ? "warning" : "info",
        stageKey: doc?.stageKey,
        targetId: action.id,
        title: isTriage
          ? `ADO comment awaiting triage for ${ageLabel}`
          : `Pending draft "${truncate(action.title, 40)}" unreviewed for ${ageLabel}`,
        type: isTriage ? "untriaged_comment" : "stale_pending_action",
      });
    }
  } catch {
    // A failing check must not break the whole scan.
  }

  try {
    const coverage = checkBrsFrsCoverage(db, projectId);
    if (coverage.uncovered.length) {
      drafts.push({
        detail: `Uncovered: ${coverage.uncovered.join(", ")}. Cover each in the FRS, or descope with business.`,
        documentId: docByLogical.get("brs")?.id,
        sectionId: "requirements",
        severity: "warning",
        stageKey: "business",
        suggestedPrompt:
          "Check BRS→FRS coverage and append functional requirements that cover each uncovered BR-ID, or flag the ones that cannot be covered for business descoping.",
        targetId: "brs-frs-coverage",
        title: `${coverage.uncovered.length} business requirement${coverage.uncovered.length === 1 ? "" : "s"} not covered by the FRS`,
        type: "uncovered_br",
      });
    }
  } catch {
    // ignore
  }

  try {
    const critical = checkBrsCompleteness(db, projectId).gaps.filter((gap) => gap.severity === "critical");
    if (critical.length) {
      drafts.push({
        detail: critical.slice(0, 3).map((gap) => `${gap.sectionTitle}: ${gap.hint}`).join(" "),
        documentId: docByLogical.get("brs")?.id,
        sectionId: critical[0].sectionId,
        severity: "warning",
        stageKey: "business",
        suggestedPrompt:
          "Review BRS completeness and tell me, as the BRS owner, the specific clarifying questions I must answer before FRS work can start.",
        targetId: "brs-completeness",
        title: `BRS has ${critical.length} critical completeness gap${critical.length === 1 ? "" : "s"}`,
        type: "brs_gap",
      });
    }
  } catch {
    // ignore
  }

  try {
    const qa = getQaWorkbench(db, projectId) as unknown as {
      coverageRows?: Array<{ coverageStatus?: string; requirementId?: string }>;
    };
    const missing = (qa.coverageRows ?? []).filter((row) => row.coverageStatus === "missing");
    if (missing.length) {
      drafts.push({
        detail: `No test coverage for: ${missing.map((row) => row.requirementId).filter(Boolean).slice(0, 6).join(", ")}.`,
        documentId: docByLogical.get("qa-assurance")?.id,
        sectionId: "qa-strategy",
        severity: "warning",
        stageKey: "quality",
        suggestedPrompt: "Generate test scenarios and cases for the requirements that currently have no QA coverage.",
        targetId: "qa-coverage",
        title: `${missing.length} requirement${missing.length === 1 ? "" : "s"} missing QA coverage`,
        type: "qa_coverage_gap",
      });
    }
  } catch {
    // ignore
  }

  try {
    const blockers = (getTraceabilityMap(db, projectId) as { blockers?: string[] }).blockers ?? [];
    if (blockers.length) {
      drafts.push({
        detail: blockers.slice(0, 3).join(" "),
        severity: "info",
        targetId: "traceability",
        title: `${blockers.length} traceability blocker${blockers.length === 1 ? "" : "s"}`,
        type: "traceability_blocker",
      });
    }
  } catch {
    // ignore
  }

  return drafts.map(({ targetId, ...rest }) => ({
    ...rest,
    key: `${projectId}:${rest.type}:${targetId}`,
    projectId,
  }));
}

export function reconcileProjectFindings(
  db: WorkbenchDb,
  projectId: string,
  current: MonitorFinding[],
  now: Date = new Date(),
): MonitorFinding[] {
  const existingKeys = new Set(listProjectFindingRows(db, projectId).map((row) => row.key));
  const currentKeys = new Set(current.map((finding) => finding.key));
  const nowIso = now.toISOString();
  const created: MonitorFinding[] = [];

  for (const finding of current) {
    if (existingKeys.has(finding.key)) {
      touchMonitorFinding(db, finding, nowIso);
    } else {
      insertMonitorFinding(db, finding, nowIso);
      created.push(finding);
    }
  }
  for (const key of existingKeys) {
    if (!currentKeys.has(key)) {
      deleteMonitorFinding(db, key);
    }
  }
  return created;
}

export function runProjectMonitorScan(db: WorkbenchDb, projectId: string, now: Date = new Date()) {
  const created = reconcileProjectFindings(db, projectId, computeProjectFindings(db, projectId, now), now);
  for (const finding of created) {
    publishWorkbenchEvent({ data: { finding }, projectId, type: "monitor.finding" });
  }
  return created;
}

export function runMonitorScan(db: WorkbenchDb, now: Date = new Date()): MonitorFinding[] {
  const projects = listProjects(db).filter((project) => String(project.id) !== GLOBAL_STANDARDS_SCOPE_ID);
  const created: MonitorFinding[] = [];
  for (const project of projects) {
    created.push(...runProjectMonitorScan(db, String(project.id), now));
  }
  return created;
}

export function startMonitorScheduler(db: WorkbenchDb) {
  if (process.env.MONITOR_ENABLED === "false") {
    return () => undefined;
  }
  const intervalMs = Math.max(60_000, Number(process.env.MONITOR_SCAN_INTERVAL_MS ?? 15 * 60 * 1000));
  const safeScan = () => {
    try {
      runMonitorScan(db);
    } catch (error) {
      console.error("Monitor scan failed.", error);
    }
  };
  const initial = setTimeout(safeScan, 4000);
  const timer = setInterval(safeScan, intervalMs);
  return () => {
    clearTimeout(initial);
    clearInterval(timer);
  };
}
