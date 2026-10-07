import { type ChangeEvent, type ClipboardEvent, useEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";

type QaPriority = "Low" | "Medium" | "High" | "Critical";
type QaRunStatus = "not run" | "passed" | "failed" | "blocked";
type QaCoverageStatus = "covered" | "missing" | "blocked";
type QaActiveTab = "Coverage" | "Cases" | "Runs & Evidence" | "Defects" | "ADO";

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
  adoBugWebUrl?: string;
  id: string;
  severity: QaPriority;
  status: "open" | "triaged" | "fixed" | "retested" | "closed" | "risk accepted";
  testCaseId: string;
  title: string;
  updatedAt: string;
};

type QaTestCase = {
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
  acceptanceCriteria: string;
  apiEvidenceStatus: "covered" | "missing" | "risk accepted";
  coverageStatus: QaCoverageStatus;
  defectStatus: "clear" | "open" | "risk accepted";
  requirementId: string;
  requirementTitle: string;
  scenarioCount: number;
  testCaseCount: number;
};

type QaWorkbenchData = {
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

const qaTabs: QaActiveTab[] = ["Coverage", "Cases", "Runs & Evidence", "Defects", "ADO"];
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
}: {
  canManage?: boolean;
  onMessage?: (message: string) => void;
  onRemoteRefs?: (refs?: AdoRemoteRefs) => void;
  organizationUrl: string;
  projectId: string;
  projectReference: string;
  roleLabel?: string;
}) {
  const [qa, setQa] = useState<QaWorkbenchData | undefined>();
  const [busyAction, setBusyAction] = useState("");
  const [message, setMessage] = useState("");
  const [activeTab, setActiveTab] = useState<QaActiveTab>(() => readStoredQaTab());
  const [selectedCaseId, setSelectedCaseId] = useState("");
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
    void loadQa().catch((error) => {
      showMessage(error instanceof Error ? error.message : "QA workbench load failed.");
    });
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
  }, []);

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
        body: JSON.stringify({ actorRole: "Functional Analyst" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not generate QA coverage.");
      }
      setQa(result.qa as QaWorkbenchData);
      showMessage("Generated QA scenarios, test cases, and test data from FRS requirements.");
    });

  const generateBddFromRequirements = () =>
    runTask("generate bdd", async () => {
      const response = await fetch(`/api/projects/${projectId}/qa/generate-bdd-from-requirements`, {
        body: JSON.stringify({ actorRole: "Quality Engineer" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not generate BDD scenarios.");
      }
      setQa(result.qa as QaWorkbenchData);
      showMessage("Generated BDD Given / When / Then coverage from FRS requirements.");
    });

  const createMissingCoverageCase = () =>
    runTask("create test case", async () => {
      const target = blockedRows[0] ?? qa?.coverageRows[0];
      if (!target) {
        showMessage("No requirement row is available for test case creation.");
        return;
      }
      const response = await fetch("/api/test-cases", {
        body: JSON.stringify({
          expectedResult: "The requirement outcome is verified and evidence is captured.",
          bddGiven: `approved acceptance criteria and representative test data exist for ${target.requirementId}`,
          bddStatus: "ready",
          bddTags: ["BDD", "QA", target.requirementId],
          bddThen: "the expected outcome is observed and evidence is captured against the requirement",
          bddWhen: `the ${target.requirementTitle.toLowerCase()} behaviour is executed through the approved journey`,
          priority: target.coverageStatus === "blocked" ? "High" : "Medium",
          projectId,
          requirementId: target.requirementId,
          steps: [
            {
              action: `Execute the ${target.requirementTitle.toLowerCase()} journey using approved test data.`,
              expectedResult: "The observed result matches the acceptance criteria.",
            },
          ],
          title: `TC-${target.requirementId}: ${target.requirementTitle}`,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not create QA test case.");
      }
      setQa(result.qa as QaWorkbenchData);
      setSelectedCaseId(String(result.testCase?.id ?? ""));
      showMessage(`Created QA test case for ${target.requirementId}.`);
    });

  const recordRun = (testCase: QaTestCase, status: Exclude<QaRunStatus, "not run">) =>
    runTask(status === "passed" ? "record pass" : "record issue", async () => {
      const response = await fetch("/api/test-runs", {
        body: JSON.stringify({
          actualResult:
            status === "passed"
              ? "Observed result matched the expected result."
              : "Observed result did not satisfy the expected result.",
          environment: "preprod",
          projectId,
          status,
          testCaseId: testCase.id,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not record QA run.");
      }
      setQa(result.qa as QaWorkbenchData);
      showMessage(`${testCase.title} marked ${status}.`);
    });

  const attachEvidence = (testCase: QaTestCase) =>
    runTask("attach evidence", async () => {
      const response = await fetch("/api/test-evidence", {
        body: JSON.stringify({
          evidenceType: "note",
          fileName: `${testCase.id}-uat-signoff.md`,
          notes: `UAT sign-off evidence note for ${testCase.title}.`,
          projectId,
          testCaseId: testCase.id,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not attach QA evidence.");
      }
      setQa(result.qa as QaWorkbenchData);
      showMessage(`Evidence attached for ${testCase.title}.`);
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

  const logDefect = (testCase: QaTestCase) =>
    runTask("log defect", async () => {
      const response = await fetch("/api/defects", {
        body: JSON.stringify({
          projectId,
          severity: "High",
          status: "triaged",
          testCaseId: testCase.id,
          title: `${testCase.title} failed QA validation`,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not log QA defect.");
      }
      setQa(result.qa as QaWorkbenchData);
      showMessage(`Logged defect for ${testCase.title}.`);
    });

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
            key={row.requirementId}
            className={`qa-coverage-row ${row.coverageStatus}`}
            type="button"
            title={`${row.requirementId}: ${row.requirementTitle}`}
            onClick={() => {
              const matching = qa.testCases.find((testCase) => testCase.requirementId === row.requirementId);
              if (matching) {
                setSelectedCaseId(matching.id);
              }
            }}
          >
            <span className="qa-coverage-req">
              <span className="qa-req-chip">{row.requirementId}</span>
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
            <button type="button" onClick={() => recordRun(selectedCase, "passed")} disabled={Boolean(busyAction) || !canManage}>
              <Play size={14} aria-hidden="true" />
              Mark pass
            </button>
            <button type="button" onClick={() => recordRun(selectedCase, "failed")} disabled={Boolean(busyAction) || !canManage}>
              <AlertTriangle size={14} aria-hidden="true" />
              Mark fail
            </button>
            <button type="button" onClick={() => attachEvidence(selectedCase)} disabled={Boolean(busyAction) || !canManage}>
              <BadgeCheck size={14} aria-hidden="true" />
              Attach UAT note
            </button>
            <button type="button" onClick={() => logDefect(selectedCase)} disabled={Boolean(busyAction) || !canManage}>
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
          <button type="button" onClick={createMissingCoverageCase} disabled={Boolean(busyAction) || !canManage}>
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

      <div className={`qa-gate-banner ${qa.gate.pass ? "pass" : "blocked"}`}>
        {qa.gate.pass ? (
          <CheckCircle2 size={18} aria-hidden="true" />
        ) : (
          <AlertTriangle size={18} aria-hidden="true" />
        )}
        <div>
          <strong>{qa.gate.pass ? "QA gate ready" : "QA gate blocked"}</strong>
          <span>{qa.gate.pass ? "Coverage, evidence, and defect checks are complete." : qa.gate.reasons.join(" ")}</span>
        </div>
      </div>

      <div className="qa-tab-list" role="tablist" aria-label="QA workbench tabs">
        {qaTabs.map((tab) => (
          <button
            key={tab}
            className={activeTab === tab ? "active" : ""}
            type="button"
            onClick={() => setActiveTab(tab)}
            role="tab"
            aria-selected={activeTab === tab}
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
            <button type="button" onClick={generateBddFromRequirements} disabled={Boolean(busyAction) || !canManage}>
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
