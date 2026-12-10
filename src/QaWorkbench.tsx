import { type ChangeEvent, type ClipboardEvent, type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import RecordDialog, { WorkbenchDialog } from "./RecordDialog";
import { navigateTabs } from "./tab-navigation";
import {
  AlertTriangle,
  BadgeCheck,
  Bug,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  GitBranch,
  Paperclip,
  Play,
  RefreshCcw,
  ShieldCheck,
  Upload,
  X,
  PenLine,
} from "lucide-react";

type QaPriority = "Low" | "Medium" | "High" | "Critical";
type QaRunStatus = "not run" | "passed" | "failed" | "blocked";
type QaCoverageStatus = "covered" | "missing" | "blocked";
type QaActiveTab = "Coverage" | "Cases" | "Runs & Evidence" | "Defects" | "Sign-off" | "ADO";

// Mirrors the server-side cleanScenarioTitle so rows written before the
// title cleanup (e.g. "BDD: FR-002: Bundle purchase — happy path") also
// display without redundant prefixes. The requirement id renders as a chip.
function displayCaseTitle(rawTitle: string, requirementId?: string) {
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
      title = title
        .replace(new RegExp(`^${requirementId.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\s*[:\\-–—.]?\\s*`, "i"), "")
        .trim();
    }
    changed = before !== title;
  }
  if (!title) {
    return rawTitle.trim();
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function isBddCase(testCase: { bddGiven?: string; bddStatus?: string }) {
  return Boolean(testCase.bddGiven?.trim()) || testCase.bddStatus === "ready" || testCase.bddStatus === "approved";
}

// One tone vocabulary for every QA status word so colors stay consistent
// across coverage, runs, and defects.
function statusPillTone(value: string) {
  const normalized = value.trim().toLowerCase();
  if (["covered", "clear", "passed", "pass", "closed", "fixed", "retested"].includes(normalized)) {
    return "pass";
  }
  if (["missing", "open", "failed", "fail", "critical", "high"].includes(normalized)) {
    return "fail";
  }
  if (["blocked", "risk accepted", "triaged", "medium"].includes(normalized)) {
    return "warn";
  }
  return "idle";
}

function formatRunTime(value: string) {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  } catch {
    return value;
  }
}

type AdoRemoteRef = {
  adoId?: string;
  kind:
    | "project"
    | "wiki"
    | "wiki_page"
    | "work_item"
    | "test_plan"
    | "test_suite"
    | "test_case"
    | "test_run"
    | "bug";
  localId?: string;
  localType?: string;
  name?: string;
  status?: string;
  webUrl?: string;
};

type AdoRemoteRefs = {
  bugs?: AdoRemoteRef[];
  testCases?: AdoRemoteRef[];
  testPlans?: AdoRemoteRef[];
  testRuns?: AdoRemoteRef[];
  testSuites?: AdoRemoteRef[];
  workItems?: AdoRemoteRef[];
};

type QaScenario = {
  bddFeature: string;
  bddRule: string;
  bddTags: string[];
  coverageStatus: QaCoverageStatus;
  description: string;
  id: string;
  priority: QaPriority;
  requirementId: string;
  title: string;
};

type QaTestStep = {
  action: string;
  expectedResult: string;
  id: string;
  order: number;
};

type QaTestDataSet = {
  classification: "Synthetic" | "Masked" | "Production-like";
  data: Record<string, unknown>;
  id: string;
  name: string;
  testCaseId: string;
};

type QaTestRun = {
  actualResult: string;
  createdAt: string;
  durationMs?: number;
  environment: string;
  evidenceId?: string;
  id: string;
  projectId?: string;
  status: QaRunStatus;
  testCaseId: string;
};

type QaEvidence = {
  adoAttachmentUrl?: string;
  adoWebUrl?: string;
  createdAt: string;
  evidenceType: string;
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

type QaDefect = {
  owner?: string;
  notes?: string;
  resolution?: string;
  retestRunId?: string;
  adoBugWebUrl?: string;
  id: string;
  severity: QaPriority;
  status: "open" | "triaged" | "fixed" | "retested" | "closed" | "risk accepted";
  testCaseId: string;
  title: string;
  updatedAt: string;
};

type QaTestCase = {
  revision: number;
  acceptanceCriterionId?: string;
  sourceVersion?: string;
  adoTestCaseWebUrl?: string;
  bddGiven: string;
  bddStatus: "draft" | "ready" | "approved";
  bddTags: string[];
  bddThen: string;
  bddWhen: string;
  dataSets: QaTestDataSet[];
  defects: QaDefect[];
  evidence: QaEvidence[];
  expectedResult: string;
  id: string;
  preconditions: string;
  priority: QaPriority;
  requirementId: string;
  runs: QaTestRun[];
  scenarioId: string;
  status: "draft" | "ready" | "passed" | "failed" | "blocked";
  steps: QaTestStep[];
  title: string;
};

type QaCoverageRow = {
  acceptanceCriterionId?: string;
  acceptanceCriterionKey?: string;
  sourceStale?: boolean;
  sourceApproved?: boolean;
  acceptanceCriteria: string;
  apiEvidenceStatus: "covered" | "missing" | "risk accepted" | "not linked";
  coverageStatus: QaCoverageStatus;
  defectStatus: "clear" | "open" | "risk accepted";
  requirementId: string;
  requirementTitle: string;
  scenarioCount: number;
  testCaseCount: number;
};

type QaWorkbenchData = {
  criteria?: Array<{ id: string; key: string; title: string; given: string; when: string; then: string; revision: number }>;
  coverageRows: QaCoverageRow[];
  defects: QaDefect[];
  evidence: QaEvidence[];
  gate: { pass: boolean; reasons: string[] };
  scenarios: QaScenario[];
  testCases: QaTestCase[];
  testRuns: QaTestRun[];
};

const QA_EVIDENCE_ACCEPT = [
  ".har",
  ".jpeg",
  ".jpg",
  ".json",
  ".md",
  ".pdf",
  ".png",
  ".txt",
  ".webp",
  "application/har+json",
  "application/json",
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/markdown",
  "text/plain",
].join(",");

const qaTabs: QaActiveTab[] = ["Coverage", "Cases", "Runs & Evidence", "Defects", "Sign-off", "ADO"];
const qaActiveTabPreferenceKey = "workbench.qaActiveTab";

function readStoredQaTab() {
  if (typeof window === "undefined") {
    return "Coverage" satisfies QaActiveTab;
  }
  const value = window.localStorage.getItem(qaActiveTabPreferenceKey);
  return qaTabs.includes(value as QaActiveTab) ? (value as QaActiveTab) : "Coverage";
}

function QaWorkbench({
  canManage = true,
  onMessage,
  onRemoteRefs,
  organizationUrl,
  projectId,
  projectReference,
  roleLabel = "QA participant",
  selectedCaseId: contextCaseId,
  activeTab: contextTab,
  onSelectionChange,
}: {
  canManage?: boolean;
  onMessage?: (message: string) => void;
  onRemoteRefs?: (refs?: AdoRemoteRefs) => void;
  organizationUrl: string;
  projectId: string;
  projectReference: string;
  roleLabel?: string;
  selectedCaseId?: string;
  activeTab?: string;
  onSelectionChange?: (selection: { caseId: string; title: string; tab: string }) => void;
}) {
  const [qa, setQa] = useState<QaWorkbenchData | undefined>();
  const [busyAction, setBusyAction] = useState("");
  const [message, setMessage] = useState("");
  const [activeTab, setActiveTab] = useState<QaActiveTab>(() => qaTabs.includes(contextTab as QaActiveTab) ? contextTab as QaActiveTab : readStoredQaTab());
  const [selectedCaseId, setSelectedCaseId] = useState(contextCaseId ?? "");
  const [dialog, setDialog] = useState<Omit<ComponentProps<typeof RecordDialog>, "onClose">>();
  const [generationPreview, setGenerationPreview] = useState<{ sourceFingerprint: string; drafts: Array<{ scenarioTitle: string; given: string; when: string; then: string }> }>();
  const selectionCallback = useRef(onSelectionChange);
  selectionCallback.current = onSelectionChange;
  const evidenceInputRef = useRef<HTMLInputElement>(null);
  const [evidenceTargetRunId, setEvidenceTargetRunId] = useState("");
  const [evidencePreview, setEvidencePreview] = useState<
    | {
        file: File;
        objectUrl?: string;
        runId: string;
        source: "clipboard" | "upload";
      }
    | undefined
  >();
  const selectedCase = qa?.testCases.find((testCase) => testCase.id === selectedCaseId) ?? qa?.testCases[0];
  const selectedScenario = selectedCase
    ? qa?.scenarios.find((scenario) => scenario.id === selectedCase.scenarioId)
    : undefined;
  useEffect(() => { selectionCallback.current?.({ caseId: selectedCase?.id ?? "", title: selectedCase?.title ?? "", tab: activeTab }); }, [selectedCase?.id, selectedCase?.title, activeTab]);
  useEffect(() => { if (qaTabs.includes(contextTab as QaActiveTab)) setActiveTab(contextTab as QaActiveTab); }, [contextTab]);
  useEffect(() => { setSelectedCaseId(contextCaseId ?? ""); }, [contextCaseId]);
  const blockedRows = useMemo(
    () => qa?.coverageRows.filter((row) => row.coverageStatus !== "covered") ?? [],
    [qa?.coverageRows],
  );
  const groupedTestCases = useMemo(() => {
    const groups = new Map<string, QaTestCase[]>();
    for (const testCase of qa?.testCases ?? []) {
      const key = testCase.requirementId || "Unmapped";
      const list = groups.get(key) ?? [];
      list.push(testCase);
      groups.set(key, list);
    }
    return [...groups.entries()].sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true }),
    );
  }, [qa?.testCases]);

  useEffect(() => {
    let cancelled = false;
    setQa(undefined); setSelectedCaseId(contextCaseId ?? ""); setEvidencePreview(undefined); setEvidenceTargetRunId(""); setMessage("");
    void fetch(`/api/projects/${projectId}/qa`).then(async response => { const result = await readJsonResponse(response); if (!response.ok) throw new Error(result.error ?? "QA could not be loaded."); return result; }).then((result) => { if (!cancelled) setQa(result.qa); }).catch((error) => { if (!cancelled) showMessage(error.message); });
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (!selectedCaseId && qa?.testCases[0]) {
      setSelectedCaseId(qa.testCases[0].id);
    }
  }, [qa?.testCases, selectedCaseId]);

  useEffect(() => {
    return () => {
      if (evidencePreview?.objectUrl) {
        URL.revokeObjectURL(evidencePreview.objectUrl);
      }
    };
  }, [evidencePreview?.objectUrl]);

  useEffect(() => {
    window.localStorage.setItem(qaActiveTabPreferenceKey, activeTab);
  }, [activeTab]);

  useEffect(() => {
    const handleRefresh = (event: Event) => {
      const detail = (event as CustomEvent<QaWorkbenchData>).detail;
      if (detail?.coverageRows && detail?.testCases) {
        setQa(detail);
        if (detail.testCases[0]) {
          setSelectedCaseId((current) => current || detail.testCases[0].id);
        }
        return;
      }
      void loadQa().catch((error) => {
        showMessage(error instanceof Error ? error.message : "QA workbench refresh failed.");
      });
    };
    window.addEventListener("qa-workbench-refresh", handleRefresh);
    return () => window.removeEventListener("qa-workbench-refresh", handleRefresh);
  }, [projectId]);

  const showMessage = (value: string) => {
    setMessage(value);
    onMessage?.(value);
  };

  const runTask = async (action: string, task: () => Promise<void>) => {
    setBusyAction(action);
    showMessage("");
    try {
      await task();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : `${action} failed.`);
    } finally {
      setBusyAction("");
    }
  };

  const loadQa = async () => {
    const response = await fetch(`/api/projects/${projectId}/qa`);
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "QA workbench load failed.");
    }
    setQa(result.qa as QaWorkbenchData);
  };

  const generateFromRequirements = () =>
    runTask("generate", async () => {
      const response = await fetch(`/api/projects/${projectId}/qa/generate-from-requirements`, {
        body: JSON.stringify({ actorRole: roleLabel, preview: true }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not generate QA coverage.");
      }
      if (!result.drafts?.length) throw new Error("Add functional requirements and their acceptance criteria to the FRS before generating coverage.");
      setGenerationPreview(result);
    });

  async function mutateQa(url: string, values: Record<string, unknown>, method = "POST") {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, projectId, actorRole: roleLabel }) });
    const result = await readJsonResponse(response);
    if (!response.ok) throw new Error(result.error ?? "QA update failed.");
    if (result.qa) setQa(result.qa);
    window.dispatchEvent(new CustomEvent("workbench-project-refresh"));
    return result;
  }

  function editCase(testCase?: QaTestCase) {
    setDialog({ title: testCase ? "Edit test case" : "Create test case", initial: {
      title: testCase?.title ?? "", requirementId: testCase?.requirementId ?? qa?.coverageRows[0]?.requirementId ?? "",
      acceptanceCriterionId: testCase ? testCase.acceptanceCriterionId ?? "" : qa?.coverageRows[0]?.acceptanceCriterionId ?? "",
      priority: testCase?.priority ?? "Medium", bddGiven: testCase?.bddGiven ?? "", bddWhen: testCase?.bddWhen ?? "", bddThen: testCase?.bddThen ?? "",
      steps: JSON.stringify(testCase?.steps.map(({ action, expectedResult }) => ({ action, expectedResult })) ?? [], null, 2),
      dataSets: JSON.stringify(testCase?.dataSets ?? [], null, 2),
    }, fields: [
      { name: "title", label: "Test case title", required: true }, { name: "requirementId", label: "Requirement ID", required: true },
      ...(qa?.criteria?.length ? [{ name: "acceptanceCriterionId", label: "Acceptance criterion", kind: "select" as const, options: [{ value: "", label: "No structured criterion" }, ...qa.coverageRows.filter(row => row.acceptanceCriterionId).map(row => ({ value: row.acceptanceCriterionId!, label: `${row.requirementId} / ${row.acceptanceCriterionKey}: ${row.requirementTitle}` }))] }] : []),
      { name: "priority", label: "Priority", kind: "select", options: ["Low", "Medium", "High", "Critical"].map(value => ({ value, label: value })) },
      { name: "bddGiven", label: "Given", kind: "textarea", required: true }, { name: "bddWhen", label: "When", kind: "textarea", required: true }, { name: "bddThen", label: "Then", kind: "textarea", required: true },
      { name: "steps", label: "Steps (JSON)", kind: "textarea" }, { name: "dataSets", label: "Test data sets (JSON)", kind: "textarea" },
    ], onSave: async (values) => {
      const steps = JSON.parse(values.steps || "[]"), dataSets = JSON.parse(values.dataSets || "[]");
      if (!Array.isArray(steps) || !Array.isArray(dataSets)) throw new Error("Steps and data sets must be JSON arrays.");
      const linked = qa?.coverageRows.find(row => row.acceptanceCriterionId === values.acceptanceCriterionId);
      const result = await mutateQa(testCase ? `/api/test-cases/${encodeURIComponent(testCase.id)}` : "/api/test-cases", { ...values, requirementId: linked?.requirementId ?? values.requirementId, acceptanceCriterionId: values.acceptanceCriterionId, steps, dataSets, expectedRevision: testCase?.revision, expectedResult: values.bddThen, preconditions: values.bddGiven }, testCase ? "PATCH" : "POST");
      setSelectedCaseId(result.testCase.id); setActiveTab("Cases");
    } });
  }

  function openRunDialog(testCase: QaTestCase, status: "passed" | "failed") {
    setDialog({ title: "Record manual run", submitLabel: "Record result", initial: { status, environment: "preprod", actualResult: "" },
      fields: [{ name: "status", label: "Result", kind: "select", options: ["passed", "failed", "blocked"].map(value => ({ value, label: value })) }, { name: "environment", label: "Environment", required: true }, { name: "actualResult", label: "Actual result and observations", kind: "textarea", required: true }],
      onSave: async (values) => { await mutateQa("/api/test-runs", { ...values, testCaseId: testCase.id }); setActiveTab("Runs & Evidence"); },
    });
  }

  function openDefectDialog(testCase: QaTestCase, defect?: QaDefect) {
    const runs = testCase.runs.filter(run => run.status === "passed");
    setDialog({ title: defect ? "Triage and retest defect" : "Log defect", initial: { title: defect?.title ?? "", severity: defect?.severity ?? "High", owner: defect?.owner ?? "", notes: defect?.notes ?? "", status: defect?.status ?? "open", resolution: defect?.resolution ?? "", retestRunId: defect?.retestRunId ?? "" },
      fields: [{ name: "title", label: "Defect title", required: true }, { name: "severity", label: "Severity", kind: "select", options: ["Low", "Medium", "High", "Critical"].map(value => ({ value, label: value })) }, { name: "owner", label: "Assigned owner" }, { name: "notes", label: "Reproduction steps and observations", kind: "textarea", required: true },
        ...(defect ? [{ name: "status", label: "Status", kind: "select" as const, options: ["open", "triaged", "fixed", "retested", "closed", "risk accepted"].map(value => ({ value, label: value })) }, { name: "resolution", label: "Resolution or risk acceptance rationale", kind: "textarea" as const }, { name: "retestRunId", label: "Passing retest", kind: "select" as const, options: [{ value: "", label: "Select a retest" }, ...runs.map(run => ({ value: run.id, label: `${run.environment} · ${new Date(run.createdAt).toLocaleString()}` }))] }] : []),
      ], onSave: async (values) => { await mutateQa(defect ? `/api/projects/${projectId}/defects/${defect.id}` : "/api/defects", { ...values, testCaseId: testCase.id }, defect ? "PATCH" : "POST"); setActiveTab("Defects"); },
    });
  }

  const attachEvidence = (testCase: QaTestCase) => setDialog({
    title: "General UAT evidence note", submitLabel: "Save note",
    initial: { fileName: "", notes: "" },
    fields: [{ name: "fileName", label: "Evidence title", required: true }, { name: "notes", label: "Observations and context", kind: "textarea", required: true }],
    onSave: async values => { await mutateQa("/api/test-evidence", { ...values, evidenceType: "note", testCaseId: testCase.id }); },
  });

  const openEvidencePicker = (runId: string) => {
    setEvidenceTargetRunId(runId);
    evidenceInputRef.current?.click();
  };

  const handleEvidenceFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) {
      return;
    }
    if (!evidenceTargetRunId) {
      showMessage("Create or select a QA run before attaching evidence.");
      return;
    }
    createEvidencePreview(file, evidenceTargetRunId, "upload");
  };

  const handlePasteEvidence = (event: ClipboardEvent<HTMLElement>) => {
    if (!selectedCase?.runs.length) {
      return;
    }
    const file = Array.from(event.clipboardData.files).find((item) => item.type.startsWith("image/"));
    if (!file) {
      return;
    }
    const runId = evidenceTargetRunId || selectedCase.runs[0].id;
    event.preventDefault();
    createEvidencePreview(file, runId, "clipboard");
  };

  const createEvidencePreview = (file: File, runId: string, source: "clipboard" | "upload") => {
    if (file.size > 25 * 1024 * 1024) {
      showMessage("QA evidence files are limited to 25 MB each.");
      return;
    }
    clearEvidencePreview();
    setEvidenceTargetRunId(runId);
    setEvidencePreview({
      file,
      objectUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      runId,
      source,
    });
    showMessage(`${source === "clipboard" ? "Pasted" : "Selected"} ${file.name || "image evidence"}. Review it, then upload to attach it to the run.`);
  };

  const clearEvidencePreview = () => {
    if (evidencePreview?.objectUrl) {
      URL.revokeObjectURL(evidencePreview.objectUrl);
    }
    setEvidencePreview(undefined);
  };

  const uploadEvidencePreview = () => {
    if (!evidencePreview || !selectedCase) {
      showMessage("No evidence file is ready to upload.");
      return;
    }
    runTask("attach run evidence", async () => {
      const formData = new FormData();
      formData.append("file", evidencePreview.file, evidencePreview.file.name || "qa-evidence.png");
      formData.append("projectId", projectId);
      formData.append(
        "notes",
        `Run evidence for ${selectedCase.title} captured from ${evidencePreview.source}.`,
      );
      const response = await fetch(`/api/test-runs/${evidencePreview.runId}/evidence`, {
        body: formData,
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not attach run evidence.");
      }
      setQa(result.qa as QaWorkbenchData);
      clearEvidencePreview();
      showMessage(`Attached evidence to ${selectedCase.title}.`);
    });
  };

  const pushTestPlansToAdo = () =>
    runTask("ado test plans", async () => {
      const response = await fetch("/api/ado/test-plans/push", {
        body: JSON.stringify({
          organizationUrl,
          projectId,
          projectReference,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not push QA artifacts to ADO Test Plans.");
      }
      onRemoteRefs?.(result.remoteRefs as AdoRemoteRefs | undefined);
      showMessage(
        `Pushed QA Test Plan with ${result.testPlans?.createdCases?.length ?? result.remoteRefs?.testCases?.length ?? 0} test case links.`,
      );
    });

  if (!qa) {
    return (
      <section className="qa-workbench loading" aria-label="QA test assurance workbench">
        <RefreshCcw size={18} aria-hidden="true" />
        Loading QA workbench...
      </section>
    );
  }

  const coveragePanel = (
    <section className="qa-panel coverage">
      <div className="qa-panel-heading">
        <strong>Requirement Coverage Matrix</strong>
        <span>{blockedRows.length} blockers</span>
      </div>
      <div className="qa-coverage-table">
        <div className="qa-coverage-head">
          <span>Requirement</span>
          <span>Coverage</span>
          <span>API evidence</span>
          <span>Defects</span>
        </div>
        {qa.coverageRows.map((row) => (
          <button
            key={`${row.requirementId}:${row.acceptanceCriterionId ?? ""}`}
            className={`qa-coverage-row ${row.coverageStatus}`}
            type="button"
            title={`${row.requirementId}: ${row.requirementTitle}`}
            onClick={() => {
              const matching = qa.testCases.find((testCase) => testCase.requirementId === row.requirementId && (!row.acceptanceCriterionId || testCase.acceptanceCriterionId === row.acceptanceCriterionId));
              if (matching) {
                setSelectedCaseId(matching.id);
              }
            }}
          >
            <span className="qa-coverage-req">
              <span className="qa-req-chip">{row.requirementId}{row.acceptanceCriterionKey ? ` / ${row.acceptanceCriterionKey}` : ""}</span>
              <span className="qa-coverage-title">{row.requirementTitle}</span>
            </span>
            <span className="qa-coverage-cell">
              <span className={`qa-status-pill ${statusPillTone(row.coverageStatus)}`}>{row.coverageStatus}</span>
              <em>
                {row.testCaseCount} case{row.testCaseCount === 1 ? "" : "s"}
              </em>
            </span>
            <span className="qa-coverage-cell">
              <span className={`qa-status-pill ${statusPillTone(row.apiEvidenceStatus)}`}>{row.apiEvidenceStatus}</span>
            </span>
            <span className="qa-coverage-cell">
              <span className={`qa-status-pill ${statusPillTone(row.defectStatus)}`}>{row.defectStatus}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );

  const testCaseListPanel = (
    <section className="qa-panel scenarios">
      <div className="qa-panel-heading">
        <strong>Scenarios and Test Cases</strong>
        <span>{qa.scenarios.length} scenarios</span>
      </div>
      <details className="qa-collapsible" open={activeTab === "Cases"}>
        <summary>Scenarios</summary>
        <div className="qa-scenario-list">
          {qa.scenarios.map((scenario) => (
            <div className="qa-scenario-card" key={scenario.id}>
              <span>{scenario.requirementId}</span>
              <strong>{scenario.title}</strong>
              <p>{scenario.description}</p>
              <em>{scenario.priority} · {scenario.coverageStatus}</em>
            </div>
          ))}
        </div>
      </details>
      <div className="qa-testcase-list">
        {groupedTestCases.map(([requirementId, cases]) => (
          <div className="qa-case-group" key={requirementId}>
            <div className="qa-case-group-header">
              <span className="qa-req-chip">{requirementId}</span>
              <em>
                {cases.length} case{cases.length === 1 ? "" : "s"}
                {cases.some(isBddCase) ? ` · ${cases.filter(isBddCase).length} BDD` : ""}
              </em>
            </div>
            {cases.map((testCase) => (
              <button
                className={testCase.id === selectedCase?.id ? "selected" : ""}
                key={testCase.id}
                type="button"
                onClick={() => setSelectedCaseId(testCase.id)}
              >
                <strong>
                  {displayCaseTitle(testCase.title, testCase.requirementId)}
                  {isBddCase(testCase) && <span className="qa-bdd-flag">BDD</span>}
                </strong>
                <span
                  className={`qa-status-pill ${
                    testCase.status === "passed"
                      ? "pass"
                      : testCase.status === "failed"
                        ? "fail"
                        : testCase.status === "blocked"
                          ? "warn"
                          : "idle"
                  }`}
                >
                  {testCase.status}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );

  const selectedCasePanel = (
    <section className="qa-panel detail">
      {selectedCase ? (
        <>
          <div className="qa-panel-heading">
            <strong>
              <span className="qa-req-chip">{selectedCase.requirementId}</span>{" "}
              {displayCaseTitle(selectedCase.title, selectedCase.requirementId)}
            </strong>
            <span>{selectedCase.priority} · {selectedCase.status}</span>
            <button type="button" disabled={!canManage} onClick={() => editCase(selectedCase)}><PenLine size={14} /> Edit test case</button>
          </div>
          <div className="qa-detail-block">
            <span className="mini-label">Preconditions</span>
            <p>{selectedCase.preconditions}</p>
          </div>
          <div className="qa-detail-block">
            <span className="mini-label">Expected Result</span>
            <p>{selectedCase.expectedResult}</p>
          </div>
          <div className="qa-bdd-panel">
            <div className="qa-panel-heading">
              <strong>BDD Behaviour</strong>
              <span>{selectedCase.bddStatus}</span>
            </div>
            <div className="qa-bdd-context">
              <div>
                <span className="mini-label">Feature</span>
                <p>{selectedScenario?.bddFeature || "Quality Engineering behaviour coverage"}</p>
              </div>
              <div>
                <span className="mini-label">Rule</span>
                <p>{selectedScenario?.bddRule || selectedCase.requirementId}</p>
              </div>
            </div>
            <div className="qa-bdd-grid">
              <div className="qa-bdd-step given">
                <span>Given</span>
                <p>{selectedCase.bddGiven || selectedCase.preconditions}</p>
              </div>
              <div className="qa-bdd-step when">
                <span>When</span>
                <p>{selectedCase.bddWhen || selectedCase.steps[0]?.action || "the behaviour is executed"}</p>
              </div>
              <div className="qa-bdd-step then">
                <span>Then</span>
                <p>{selectedCase.bddThen || selectedCase.expectedResult}</p>
              </div>
            </div>
            <div className="bdd-tag-list">
              {(selectedCase.bddTags.length ? selectedCase.bddTags : ["BDD", "QA", selectedCase.requirementId]).map((tag) => (
                <span key={tag}>@{tag.replace(/^@+/, "")}</span>
              ))}
            </div>
          </div>
          <details className="qa-collapsible">
            <summary>Steps and test data</summary>
            <div className="qa-steps">
              {selectedCase.steps.map((step) => (
                <div key={step.id}>
                  <span>{step.order}</span>
                  <p>{step.action}</p>
                  <em>{step.expectedResult}</em>
                </div>
              ))}
            </div>
            <div className="qa-data-list">
              {selectedCase.dataSets.map((dataSet) => (
                <div className="qa-data-card" key={dataSet.id}>
                  <span>{dataSet.classification}</span>
                  <strong>{dataSet.name}</strong>
                  <pre>{JSON.stringify(dataSet.data, null, 2)}</pre>
                </div>
              ))}
            </div>
          </details>
          <div className="qa-run-actions">
            <button type="button" onClick={() => openRunDialog(selectedCase, "passed")} disabled={Boolean(busyAction) || !canManage}>
              <Play size={14} aria-hidden="true" />
              Record run
            </button>
            <button type="button" onClick={() => attachEvidence(selectedCase)} disabled={Boolean(busyAction) || !canManage}>
              <BadgeCheck size={14} aria-hidden="true" />
              Attach UAT note
            </button>
            <button type="button" onClick={() => openDefectDialog(selectedCase)} disabled={Boolean(busyAction) || !canManage}>
              <Bug size={14} aria-hidden="true" />
              Log defect
            </button>
          </div>
          {selectedCase.adoTestCaseWebUrl && (
            <a className="qa-ado-link" href={selectedCase.adoTestCaseWebUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={14} aria-hidden="true" />
              Open ADO Test Case
            </a>
          )}
        </>
      ) : (
        <div className="qa-empty-state">
          <strong>No QA test case is selected.</strong>
          <p>Generate coverage from approved FRS requirements, then select a case to record runs, attach evidence, and manage defects.</p>
          {canManage ? (
            <button type="button" onClick={generateFromRequirements} disabled={Boolean(busyAction) || !canManage}>
              <RefreshCcw size={14} aria-hidden="true" />
              Generate coverage from FRS
            </button>
          ) : (
            <span>{roleLabel} can review QA evidence but cannot create test cases.</span>
          )}
        </div>
      )}
    </section>
  );

  const runEvidencePanel = (
    <section className="qa-panel">
      <div className="qa-panel-heading">
        <strong>Run Evidence</strong>
        <span>
          {selectedCase?.runs.length ?? 0} run{(selectedCase?.runs.length ?? 0) === 1 ? "" : "s"}
        </span>
      </div>
      {selectedCase && (
        <p className="qa-runs-context">
          <span className="qa-req-chip">{selectedCase.requirementId}</span>
          {displayCaseTitle(selectedCase.title, selectedCase.requirementId)}
        </p>
      )}
      {evidencePreview && (
        <div className="qa-evidence-preview">
          {evidencePreview.objectUrl ? (
            <img src={evidencePreview.objectUrl} alt="Evidence preview" />
          ) : (
            <FileCheck2 size={24} aria-hidden="true" />
          )}
          <div>
            <strong>{evidencePreview.file.name || "Clipboard image"}</strong>
            <span>
              {formatFileSize(evidencePreview.file.size)} · run {evidencePreview.runId}
            </span>
          </div>
          <div className="qa-evidence-preview-actions">
            <button type="button" onClick={uploadEvidencePreview} disabled={Boolean(busyAction) || !canManage}>
              <Upload size={14} aria-hidden="true" />
              Upload
            </button>
            <button type="button" onClick={clearEvidencePreview} disabled={Boolean(busyAction)}>
              <X size={14} aria-hidden="true" />
              Cancel
            </button>
          </div>
        </div>
      )}
      {selectedCase?.runs.map((run) => {
        const runEvidence = selectedCase.evidence.filter((item) => item.runId === run.id || item.id === run.evidenceId);
        return (
          <div className={`qa-run-card ${run.status}`} key={run.id}>
            <div className="qa-run-line">
              <span className={`qa-status-pill ${statusPillTone(run.status)}`}>{run.status}</span>
              <span className="qa-env-chip">{run.environment}</span>
              <em className="qa-run-time">{formatRunTime(run.createdAt)}</em>
              <button
                className="qa-attach-button"
                type="button"
                onClick={() => openEvidencePicker(run.id)}
                disabled={Boolean(busyAction) || !canManage}
              >
                <Paperclip size={14} aria-hidden="true" />
                Attach evidence
              </button>
            </div>
            <p className="qa-run-result" title={run.actualResult}>
              {run.actualResult}
            </p>
            {runEvidence.length ? (
              <div className="qa-run-evidence-list">
                {runEvidence.map((item) => (
                  <EvidenceCard evidence={item} key={item.id} />
                ))}
              </div>
            ) : (
              <span className="qa-empty-evidence">No run evidence attached yet. Upload or paste an image while this run is selected.</span>
            )}
          </div>
        );
      })}
      {selectedCase && selectedCase.evidence.some((item) => !item.runId && !selectedCase.runs.some((run) => run.evidenceId === item.id)) && (
        <details className="qa-collapsible">
          <summary>General UAT evidence</summary>
          <div className="qa-general-evidence">
            {selectedCase.evidence
              .filter((item) => !item.runId && !selectedCase.runs.some((run) => run.evidenceId === item.id))
              .map((item) => (
                <EvidenceCard evidence={item} key={item.id} />
              ))}
          </div>
        </details>
      )}
    </section>
  );

  const defectsPanel = (
    <section className="qa-panel">
      <div className="qa-panel-heading">
        <strong>Defects and Retest</strong>
        <span>{qa.defects.length} defects</span>
      </div>
      {qa.defects.length === 0 && <p className="qa-empty-evidence">No defects recorded for this project.</p>}
      {qa.defects.map((defect) => (
        <div className={`qa-defect-row ${defect.severity.toLowerCase()}`} key={defect.id}>
          <Bug size={14} aria-hidden="true" />
          <span className={`qa-status-pill ${statusPillTone(defect.severity)}`}>{defect.severity}</span>
          <strong className="qa-defect-title" title={defect.title}>
            {defect.title}
          </strong>
          <span className={`qa-status-pill ${statusPillTone(defect.status)}`}>{defect.status}</span>
          <span>{defect.owner || "Unassigned"}</span>
          <button type="button" disabled={!canManage} onClick={() => { const testCase = qa?.testCases.find((item) => item.id === defect.testCaseId); if (testCase) openDefectDialog(testCase, defect); }}>Triage / retest</button>
          {defect.adoBugWebUrl && (
            <a href={defect.adoBugWebUrl} target="_blank" rel="noreferrer">
              ADO
            </a>
          )}
        </div>
      ))}
    </section>
  );

  return (
    <section className="qa-workbench" aria-label="QA test assurance workbench" onPaste={handlePasteEvidence}>
      <input
        ref={evidenceInputRef}
        accept={QA_EVIDENCE_ACCEPT}
        className="qa-hidden-file-input"
        onChange={handleEvidenceFileChange}
        type="file"
      />
      <div className="qa-toolbar">
        <div>
          <span className="mini-label">QA Coverage</span>
          <h3>
            <FlaskConical size={18} aria-hidden="true" />
            Requirement-to-Test Assurance
          </h3>
        </div>
        <div>
          <button type="button" onClick={generateFromRequirements} disabled={Boolean(busyAction) || !canManage}>
            <RefreshCcw size={15} aria-hidden="true" />
            Generate from FRS
          </button>
          <button type="button" onClick={() => editCase()} disabled={Boolean(busyAction) || !canManage}>
            <FileCheck2 size={15} aria-hidden="true" />
            Add test case
          </button>
        </div>
      </div>

      {(message || busyAction) && (
        <div className="qa-message">
          <AlertTriangle size={15} aria-hidden="true" />
          {busyAction ? `Working on ${busyAction}...` : message}
        </div>
      )}

      {!canManage && (
        <div className="qa-message role-read-only">
          <AlertTriangle size={15} aria-hidden="true" />
          {roleLabel} has read-only QA access in this stage.
        </div>
      )}

      <div className="qa-summary-grid">
        <MetricCard label="Coverage" value={`${qa.coverageRows.filter((row) => row.coverageStatus === "covered").length}/${qa.coverageRows.length}`} />
        <MetricCard label="Test cases" value={String(qa.testCases.length)} />
        <MetricCard label="Evidence" value={String(qa.evidence.length)} />
        <MetricCard label="Open defects" value={String(qa.defects.filter((defect) => !["closed", "risk accepted"].includes(defect.status)).length)} />
      </div>

      <details className={`qa-gate-banner ${qa.gate.pass ? "pass" : "blocked"}`}>
        <summary>{qa.gate.pass ? "QA gate ready" : `${qa.gate.reasons.length} checks before execution sign-off`}</summary>
        {qa.gate.pass ? (
          <CheckCircle2 size={18} aria-hidden="true" />
        ) : (
          <AlertTriangle size={18} aria-hidden="true" />
        )}
        <div>
          <strong>{qa.gate.pass ? "QA gate ready" : "QA gate blocked"}</strong>
          <span>{qa.gate.pass ? "Coverage, evidence, and defect checks are complete." : qa.gate.reasons.join(" ")}</span>
        </div>
      </details>

      <div className="qa-tab-list" role="tablist" aria-label="QA workbench tabs" onKeyDown={navigateTabs}>
        {qaTabs.map((tab) => (
          <button
            key={tab}
            className={activeTab === tab ? "active" : ""}
            type="button"
            onClick={() => setActiveTab(tab)}
            role="tab"
            aria-selected={activeTab === tab}
            tabIndex={activeTab === tab ? 0 : -1}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab === "Coverage" && (
        <div className="qa-tab-grid coverage-view">
          {coveragePanel}
          {selectedCasePanel}
        </div>
      )}

      {activeTab === "Cases" && (
        <div className="qa-tab-grid cases-view">
          {testCaseListPanel}
          {selectedCasePanel}
        </div>
      )}

      {activeTab === "Runs & Evidence" && (
        <div className="qa-tab-grid runs-view">
          {selectedCasePanel}
          {runEvidencePanel}
        </div>
      )}

      {activeTab === "Defects" && defectsPanel}

      {activeTab === "Sign-off" && <section className="qa-signoff-panel">
        <h3>Execution and UAT sign-off</h3>
        <ul>{qa.gate.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        <button type="button" disabled={!["Admin", "QA Lead", "Business Lead"].includes(roleLabel)} onClick={() => setDialog({
          title: "Record UAT sign-off", submitLabel: "Sign off current test revisions",
          initial: { environment: "preprod", evidenceId: "", rationale: "" },
          fields: [{ name: "environment", label: "Accepted environment", required: true }, { name: "evidenceId", label: "UAT evidence", kind: "select", required: true, options: [{ value: "", label: "Select uploaded evidence" }, ...qa.evidence.filter(item => item.localPath || item.adoWebUrl).map(item => ({ value: item.id, label: item.fileName }))] }, { name: "rationale", label: "Acceptance decision and scope", kind: "textarea", required: true }],
          onSave: async (values) => { await mutateQa(`/api/projects/${projectId}/qa/sign-off`, values); },
        })}><BadgeCheck size={16} /> Record UAT sign-off</button>
      </section>}

      {activeTab === "ADO" && (
        <section className="qa-panel qa-ado-panel">
          <div className="qa-panel-heading">
            <strong>ADO Test Plans and QA Wiki</strong>
            <span>{projectReference}</span>
          </div>
          <p>
            Push QA scenarios, BDD test cases, defects, and evidence references to Azure DevOps when the local
            workbench is ready.
          </p>
          <div className="qa-run-actions">
            <button type="button" onClick={generateFromRequirements} disabled={Boolean(busyAction) || !canManage}>
              <GitBranch size={15} aria-hidden="true" />
              Create BDD scenarios
            </button>
            <button type="button" onClick={pushTestPlansToAdo} disabled={Boolean(busyAction) || !canManage}>
              <GitBranch size={15} aria-hidden="true" />
              Push ADO Tests
            </button>
          </div>
        </section>
      )}
      {dialog && <RecordDialog {...dialog} onClose={() => setDialog(undefined)} />}
      {generationPreview && <WorkbenchDialog title="Review generated QA scenarios" onClose={() => setGenerationPreview(undefined)}>
        <div className="qa-proposal-list">{generationPreview.drafts.map((draft, index) => <article key={index}><h3>{draft.scenarioTitle}</h3><p><strong>Given</strong> {draft.given}</p><p><strong>When</strong> {draft.when}</p><p><strong>Then</strong> {draft.then}</p></article>)}</div>
        <footer><button type="button" onClick={() => setGenerationPreview(undefined)}>Reject</button><button type="button" className="primary" disabled={Boolean(busyAction)} onClick={() => void runTask("apply QA scenarios", async () => {
          await mutateQa(`/api/projects/${projectId}/qa/generate-from-requirements`, { sourceFingerprint: generationPreview.sourceFingerprint });
          setGenerationPreview(undefined); setActiveTab("Cases"); showMessage("QA scenarios applied. Existing test designs were preserved.");
        })}>Apply scenarios</button></footer>
      </WorkbenchDialog>}
    </section>
  );
}

function EvidenceCard({ evidence }: { evidence: QaEvidence }) {
  const isImage = evidence.evidenceType === "image" || evidence.mimeType?.startsWith("image/");
  const remoteUrl = evidence.adoWebUrl || evidence.adoAttachmentUrl;

  return (
    <div className={`qa-evidence-card ${isImage ? "image" : "file"}`}>
      {isImage && (evidence.localPath || remoteUrl) ? (
        <img
          className="qa-evidence-thumb"
          src={evidence.localPath ? `/api/test-evidence/${evidence.id}/file` : remoteUrl}
          alt={evidence.fileName}
          loading="lazy"
        />
      ) : evidence.evidenceType === "api-run" ? (
        <ShieldCheck size={18} aria-hidden="true" />
      ) : (
        <FileCheck2 size={18} aria-hidden="true" />
      )}
      <div>
        <strong>{evidence.fileName}</strong>
        <span>
          {evidence.evidenceType}
          {evidence.fileSize ? ` · ${formatFileSize(evidence.fileSize)}` : ""}
          {evidence.runId ? ` · run ${evidence.runId}` : ""}
        </span>
        <p>{evidence.notes}</p>
        {remoteUrl && (
          <a href={remoteUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={13} aria-hidden="true" />
            Open ADO evidence
          </a>
        )}
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="qa-metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatFileSize(size: number) {
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${Math.round(size / 1024)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

async function readJsonResponse<T = any>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return { error: text.slice(0, 500) || `Request failed with status ${response.status}.` } as T;
  }
}

export default QaWorkbench;
