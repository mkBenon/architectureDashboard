import { type ChangeEvent, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  FileText,
  Play,
  Plus,
  RefreshCcw,
  ShieldAlert,
  Upload,
  XCircle,
} from "lucide-react";

type EnvironmentKey = "preprod" | "prod";
type ParityStatus = "matching" | "mismatch" | "risk accepted";

type AssertionResult = {
  label: string;
  pass: boolean;
};

type RunResult = {
  actualStatus: number;
  assertionResults: AssertionResult[];
  durationMs: number;
  failedAssertions: string[];
  maskedRequestHeaders: Record<string, string>;
  pass: boolean;
  responseSnippet: string;
  testedUrl: string;
};

type ContractTestCase = {
  bddGiven?: string;
  bddTags?: string[];
  bddThen?: string;
  bddWhen?: string;
  enabled: boolean;
  expectedStatus: number;
  fixtureJson: string;
  id: string;
  name: string;
  results: Partial<Record<EnvironmentKey, RunResult>>;
};

type RiskEvidence = {
  evidenceId: string;
  fileName: string;
  receivedBytes: number;
  uploadedAt: string;
};

type ApiContract = {
  acceptanceCriteria: string;
  id: string;
  linkedRequirement: string;
  method: string;
  mismatches: string[];
  name: string;
  parityStatus: ParityStatus;
  path: string;
  preprodBaseUrl: string;
  preprodCurl: string;
  preprodOpenApi: string;
  prodBaseUrl: string;
  prodCurl: string;
  prodOpenApi: string;
  riskApprover: string;
  riskEvidence?: RiskEvidence;
  riskRationale: string;
  testCases: ContractTestCase[];
};

const mockBaseUrl = `${window.location.origin}/api/mock`;

const preprodOpenApi = JSON.stringify(
  {
    openapi: "3.0.3",
    info: { title: "Customer Order API", version: "1.0.0" },
    servers: [{ url: "https://preprod.example.mtn/api" }],
    paths: {
      "/customerOrders": {
        post: {
          parameters: [{ in: "header", name: "X-Correlation-Id", required: true, schema: { type: "string" } }],
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  required: ["customerId", "productOfferingId"],
                  type: "object",
                  properties: {
                    customerId: { type: "string" },
                    productOfferingId: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { content: { "application/json": { schema: { type: "object" } } } },
            "201": {
              content: {
                "application/json": {
                  schema: {
                    required: ["orderId", "status"],
                    type: "object",
                    properties: { orderId: { type: "string" }, status: { type: "string" } },
                  },
                },
              },
            },
            "400": { content: { "application/json": { schema: { type: "object" } } } },
            "401": { content: { "application/json": { schema: { type: "object" } } } },
          },
        },
      },
    },
  },
  null,
  2,
);

const prodOpenApi = JSON.stringify(
  {
    openapi: "3.0.3",
    info: { title: "Customer Order API", version: "1.0.0" },
    servers: [{ url: "https://api.example.mtn/api" }],
    paths: {
      "/customerOrders": {
        post: {
          parameters: [{ in: "header", name: "X-Correlation-Id", required: true, schema: { type: "string" } }],
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  required: ["customerId", "productOfferingId"],
                  type: "object",
                  properties: {
                    customerId: { type: "string" },
                    productOfferingId: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { content: { "application/json": { schema: { type: "object" } } } },
            "201": {
              content: {
                "application/json": {
                  schema: {
                    required: ["status"],
                    type: "object",
                    properties: { status: { type: "string" } },
                  },
                },
              },
            },
            "400": { content: { "application/json": { schema: { type: "object" } } } },
            "401": { content: { "application/json": { schema: { type: "object" } } } },
          },
        },
      },
    },
  },
  null,
  2,
);

const seededCurl = `curl -X POST "${mockBaseUrl}/customer-orders" -H "Authorization: Bearer seeded-token" -H "Content-Type: application/json" -H "X-Correlation-Id: fa-seeded-001"`;

const defaultFixtures = [
  {
    expectedStatus: 200,
    name: "200 success",
    query: { scenario: "200" },
    body: { customerId: "CUST-001", productOfferingId: "BUNDLE-1GB" },
    assertions: { status: 200, responseContains: ["eligible"] },
  },
  {
    expectedStatus: 201,
    name: "201 created",
    query: { scenario: "201" },
    body: { customerId: "CUST-001", productOfferingId: "BUNDLE-1GB" },
    assertions: { status: 201, responseContains: ["orderId", "created"] },
  },
  {
    expectedStatus: 400,
    name: "400 validation/business error",
    query: { scenario: "400" },
    body: { customerId: "CUST-001" },
    assertions: { status: 400, responseContains: ["VALIDATION_ERROR"] },
  },
  {
    expectedStatus: 401,
    name: "401 unauthorized",
    query: { scenario: "401" },
    headers: { Authorization: "" },
    body: { customerId: "CUST-001", productOfferingId: "BUNDLE-1GB" },
    assertions: { status: 401, responseContains: ["UNAUTHORIZED"] },
  },
];

function buildContractBdd(fixture: (typeof defaultFixtures)[number]) {
  const authState = fixture.expectedStatus === 401 ? "no valid authorization token is supplied" : "a valid authorization token is supplied";
  const fixtureState =
    fixture.expectedStatus === 400
      ? "the request fixture is missing mandatory business data"
      : "the request fixture contains approved customer and product data";
  return {
    bddGiven: `${fixtureState} and ${authState} for the selected environment`,
    bddTags: ["BDD", "QA", "API Contract", String(fixture.expectedStatus)],
    bddThen: `the response status is ${fixture.expectedStatus} and the documented assertions match the API contract evidence`,
    bddWhen: `${fixture.name} is executed using the configured curl request`,
  };
}

function createDefaultContract(index = 1): ApiContract {
  return {
    acceptanceCriteria: "Given valid and invalid customer order requests, the API must return documented outcomes for 200, 201, 400, and 401.",
    id: index === 1 ? "customer-order-api" : `contract-${Date.now()}-${index}`,
    linkedRequirement: "FR-002 / UC-002 Buy bundle",
    method: "POST",
    mismatches: [],
    name: index === 1 ? "Customer Order API" : `New API Contract ${index}`,
    parityStatus: "matching",
    path: "/customerOrders",
    preprodBaseUrl: mockBaseUrl,
    preprodCurl: seededCurl,
    preprodOpenApi,
    prodBaseUrl: mockBaseUrl,
    prodCurl: seededCurl,
    prodOpenApi,
    riskApprover: "Business Lead",
    riskRationale: "Preprod and prod contract variance requires documented business acceptance before FRS approval.",
	    testCases: defaultFixtures.map((fixture) => ({
	      ...buildContractBdd(fixture),
	      enabled: true,
      expectedStatus: fixture.expectedStatus,
      fixtureJson: JSON.stringify(fixture, null, 2),
      id: `tc-${fixture.expectedStatus}`,
      name: fixture.name,
      results: {},
    })),
  };
}

function ApiContractWorkbench({ projectId }: { projectId: string }) {
  const [contracts, setContracts] = useState<ApiContract[]>([createDefaultContract()]);
  const [selectedContractId, setSelectedContractId] = useState(contracts[0].id);
  const [contractsLoaded, setContractsLoaded] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runnerError, setRunnerError] = useState("");
  const autoRunRef = useRef(false);
  const evidenceInputRef = useRef<HTMLInputElement>(null);
  const selectedContract = contracts.find((contract) => contract.id === selectedContractId) ?? contracts[0];
  const gateState = getGateState(selectedContract);

  useEffect(() => {
    let cancelled = false;
    autoRunRef.current = false;
    setContractsLoaded(false);

    const loadContracts = async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/contracts`);
        const result = await readJsonResponse(response);
        if (!response.ok) {
          throw new Error(result.error ?? "Could not load API contracts.");
        }
        if (cancelled) {
          return;
        }
        const loaded = Array.isArray(result.contracts) ? (result.contracts as ApiContract[]) : [];
        const nextContracts = loaded.length ? loaded : [createDefaultContract()];
        setContracts(nextContracts);
        setSelectedContractId(nextContracts[0].id);
      } catch (error) {
        if (!cancelled) {
          setRunnerError(error instanceof Error ? error.message : "Could not load API contracts.");
          const fallback = createDefaultContract();
          setContracts([fallback]);
          setSelectedContractId(fallback.id);
        }
      } finally {
        if (!cancelled) {
          setContractsLoaded(true);
        }
      }
    };

    void loadContracts();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (!contractsLoaded || autoRunRef.current || !selectedContract) {
      return;
    }

    autoRunRef.current = true;
    void runAllTests(selectedContract);
  }, [contractsLoaded, selectedContract?.id]);

  const updateSelectedContract = (patch: Partial<ApiContract>) => {
    setContracts((current) =>
      current.map((contract) =>
        contract.id === selectedContract.id ? { ...contract, ...patch } : contract,
      ),
    );
  };

  const addContract = () => {
    const contract = createDefaultContract(contracts.length + 1);
    setContracts((current) => [...current, contract]);
    setSelectedContractId(contract.id);
  };

  const compareContract = async (contract: ApiContract) => {
    const response = await fetch("/api/contracts/compare", {
      body: JSON.stringify({
        contract,
        contractId: contract.id,
        preprodOpenApi: contract.preprodOpenApi,
        prodOpenApi: contract.prodOpenApi,
        projectId,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      throw new Error(result.error ?? "OpenAPI comparison failed.");
    }

    return {
      mismatches: result.mismatches ?? [],
      parityStatus: result.parityStatus as ParityStatus,
    };
  };

  const runAllTests = async (contract = selectedContract) => {
    if (!contract) {
      return;
    }
    setIsRunning(true);
    setRunnerError("");

    try {
      const compareResult = await compareContract(contract);
      const testCases: ContractTestCase[] = [];

      for (const testCase of contract.testCases) {
        if (!testCase.enabled) {
          testCases.push(testCase);
          continue;
        }

        const fixture = JSON.parse(testCase.fixtureJson);
        const [preprodResult, prodResult] = await Promise.all([
          runOneEnvironment(contract, testCase, fixture, "preprod"),
          runOneEnvironment(contract, testCase, fixture, "prod"),
        ]);

        testCases.push({
          ...testCase,
          results: {
            preprod: preprodResult,
            prod: prodResult,
          },
        });
      }

      setContracts((current) =>
        current.map((item) =>
          item.id === contract.id
            ? {
                ...item,
                mismatches: compareResult.mismatches,
                parityStatus: item.parityStatus === "risk accepted" ? "risk accepted" : compareResult.parityStatus,
                testCases,
              }
            : item,
        ),
      );
    } catch (error) {
      setRunnerError(error instanceof Error ? error.message : "Contract test run failed.");
    } finally {
      setIsRunning(false);
    }
  };

  const updateTestCase = (testCaseId: string, patch: Partial<ContractTestCase>) => {
    updateSelectedContract({
      testCases: selectedContract.testCases.map((testCase) =>
        testCase.id === testCaseId ? { ...testCase, ...patch } : testCase,
      ),
    });
  };

  const handleEvidenceUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const formData = new FormData();
    formData.append("evidence", file);
    formData.append("contractId", selectedContract.id);
    formData.append("projectId", projectId);
    formData.append("riskApprover", selectedContract.riskApprover);
    formData.append("riskRationale", selectedContract.riskRationale);

    const response = await fetch("/api/risk-evidence", {
      body: formData,
      method: "POST",
    });
    const result = await readJsonResponse(response);

    updateSelectedContract({
      riskEvidence: {
        evidenceId: result.evidenceId ?? `risk-${Date.now()}`,
        fileName: file.name,
        receivedBytes: result.receivedBytes ?? file.size,
        uploadedAt: new Date().toISOString(),
      },
      parityStatus: result.businessRiskAccepted ? "risk accepted" : selectedContract.parityStatus,
    });
    event.target.value = "";
  };

  const acceptBusinessRisk = () => {
    if (!selectedContract.riskEvidence || !selectedContract.riskApprover.trim() || !selectedContract.riskRationale.trim()) {
      setRunnerError("Risk acceptance requires evidence, approver, and rationale.");
      return;
    }

    updateSelectedContract({ parityStatus: "risk accepted" });
    setRunnerError("");
  };

  return (
    <section className="api-contract-workbench" aria-label="API contract testing workbench">
      <div className="api-contract-hero">
        <div>
          <span className="mini-label">FA API Contract Testing</span>
          <h3>Contract parity, curl execution, and acceptance evidence</h3>
          <p>
            Contracts are compared across preprod and prod. Default JSON fixtures auto-test 200, 201,
            400, and 401 outcomes against the configured curls.
          </p>
        </div>
        <div className={`contract-gate ${gateState.tone}`}>
          {gateState.icon}
          <strong>{gateState.label}</strong>
          <span>{gateState.detail}</span>
        </div>
      </div>

      <div className="api-contract-layout">
        <aside className="contract-list-panel">
          <div className="section-title">
            <FileText size={16} aria-hidden="true" />
            API Contracts
          </div>
          {contracts.map((contract) => (
            <button
              key={contract.id}
              className={contract.id === selectedContract.id ? "selected" : ""}
              type="button"
              onClick={() => setSelectedContractId(contract.id)}
            >
              <strong>{contract.name}</strong>
              <span>
                {contract.method} {contract.path}
              </span>
              <em>{contract.parityStatus}</em>
            </button>
          ))}
          <button className="add-contract-button" type="button" onClick={addContract}>
            <Plus size={16} aria-hidden="true" />
            Add contract
          </button>
        </aside>

        <div className="contract-main-panel">
          <section className="contract-panel contract-definition-grid">
            <div>
              <span className="mini-label">Contract</span>
              <input
                aria-label="Contract name"
                value={selectedContract.name}
                onChange={(event) => updateSelectedContract({ name: event.target.value })}
              />
            </div>
            <div>
              <span className="mini-label">Method</span>
              <input
                aria-label="HTTP method"
                value={selectedContract.method}
                onChange={(event) => updateSelectedContract({ method: event.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <span className="mini-label">Path</span>
              <input
                aria-label="API path"
                value={selectedContract.path}
                onChange={(event) => updateSelectedContract({ path: event.target.value })}
              />
            </div>
            <div>
              <span className="mini-label">Requirement / Use Case</span>
              <input
                aria-label="Linked requirement"
                value={selectedContract.linkedRequirement}
                onChange={(event) => updateSelectedContract({ linkedRequirement: event.target.value })}
              />
            </div>
            <div className="wide-field">
              <span className="mini-label">Acceptance Criteria</span>
              <input
                aria-label="Acceptance criteria"
                value={selectedContract.acceptanceCriteria}
                onChange={(event) => updateSelectedContract({ acceptanceCriteria: event.target.value })}
              />
            </div>
          </section>

          <section className="contract-panel environment-grid">
            <EnvironmentEditor
              baseUrl={selectedContract.preprodBaseUrl}
              curl={selectedContract.preprodCurl}
              label="Preprod"
              openApi={selectedContract.preprodOpenApi}
              onBaseUrlChange={(value) => updateSelectedContract({ preprodBaseUrl: value })}
              onCurlChange={(value) => updateSelectedContract({ preprodCurl: value })}
              onOpenApiChange={(value) => updateSelectedContract({ preprodOpenApi: value, parityStatus: "matching" })}
            />
            <EnvironmentEditor
              baseUrl={selectedContract.prodBaseUrl}
              curl={selectedContract.prodCurl}
              label="Prod"
              openApi={selectedContract.prodOpenApi}
              onBaseUrlChange={(value) => updateSelectedContract({ prodBaseUrl: value })}
              onCurlChange={(value) => updateSelectedContract({ prodCurl: value })}
              onOpenApiChange={(value) => updateSelectedContract({ prodOpenApi: value, parityStatus: "matching" })}
            />
          </section>

          <section className="contract-panel test-run-toolbar">
            <div>
              <span className="mini-label">Auto Test Cases</span>
              <h3>200, 201, 400, and 401 curl validation</h3>
            </div>
            <button type="button" onClick={() => runAllTests()} disabled={isRunning}>
              {isRunning ? <RefreshCcw size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              {isRunning ? "Running" : "Run all"}
            </button>
          </section>

          {runnerError && (
            <div className="contract-error">
              <AlertTriangle size={16} aria-hidden="true" />
              {runnerError}
            </div>
          )}

          <div className="test-case-grid">
            {selectedContract.testCases.map((testCase) => (
              <section className="contract-panel test-case-card" key={testCase.id}>
                <div className="test-case-heading">
                  <label>
                    <input
                      checked={testCase.enabled}
                      type="checkbox"
                      onChange={(event) => updateTestCase(testCase.id, { enabled: event.target.checked })}
                    />
                    <strong>{testCase.name}</strong>
                  </label>
                  <span>Expected {testCase.expectedStatus}</span>
                </div>
                <textarea
                  aria-label={`${testCase.name} JSON fixture`}
                  value={testCase.fixtureJson}
                  onChange={(event) => updateTestCase(testCase.id, { fixtureJson: event.target.value })}
                />
                <div className="contract-bdd-block">
                  <span className="mini-label">BDD evidence view</span>
                  <p><strong>Given</strong> {testCase.bddGiven}</p>
                  <p><strong>When</strong> {testCase.bddWhen}</p>
                  <p><strong>Then</strong> {testCase.bddThen}</p>
                  <div>
                    {(testCase.bddTags ?? []).map((tag) => (
                      <span key={tag}>@{tag.replace(/^@+/, "")}</span>
                    ))}
                  </div>
                </div>
                <div className="result-pair">
                  <RunResultCard environment="Preprod" result={testCase.results.preprod} />
                  <RunResultCard environment="Prod" result={testCase.results.prod} />
                </div>
              </section>
            ))}
          </div>
        </div>

        <aside className="contract-risk-panel">
          <div className="section-title">
            <ShieldAlert size={16} aria-hidden="true" />
            Contract Governance
          </div>
          <div className={`risk-state ${gateState.tone}`}>
            {gateState.icon}
            <strong>{gateState.label}</strong>
            <p>{gateState.detail}</p>
          </div>

          <div className="mismatch-list">
            <strong>Preprod / prod parity</strong>
            {selectedContract.mismatches.length ? (
              selectedContract.mismatches.map((mismatch) => <span key={mismatch}>{mismatch}</span>)
            ) : (
              <span>No contract shape mismatches detected.</span>
            )}
          </div>

          <div className="risk-evidence-box">
            <strong>Business risk acceptance evidence</strong>
            <input
              ref={evidenceInputRef}
              accept=".pdf,.doc,.docx,.eml,.msg,.png,.jpg,.jpeg,.txt,.md,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="file-input"
              onChange={handleEvidenceUpload}
              type="file"
            />
            <button type="button" onClick={() => evidenceInputRef.current?.click()}>
              <Upload size={16} aria-hidden="true" />
              Upload evidence
            </button>
            {selectedContract.riskEvidence && (
              <span className="evidence-chip">
                <FileText size={14} aria-hidden="true" />
                {selectedContract.riskEvidence.fileName}
              </span>
            )}
            <label>
              Approver
              <input
                value={selectedContract.riskApprover}
                onChange={(event) => updateSelectedContract({ riskApprover: event.target.value })}
              />
            </label>
            <label>
              Rationale
              <textarea
                value={selectedContract.riskRationale}
                onChange={(event) => updateSelectedContract({ riskRationale: event.target.value })}
              />
            </label>
            <button type="button" onClick={acceptBusinessRisk} disabled={!selectedContract.riskEvidence}>
              <BadgeCheck size={16} aria-hidden="true" />
              Accept business risk
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}

function EnvironmentEditor({
  baseUrl,
  curl,
  label,
  onBaseUrlChange,
  onCurlChange,
  onOpenApiChange,
  openApi,
}: {
  baseUrl: string;
  curl: string;
  label: string;
  onBaseUrlChange: (value: string) => void;
  onCurlChange: (value: string) => void;
  onOpenApiChange: (value: string) => void;
  openApi: string;
}) {
  return (
    <div className="environment-editor">
      <div className="environment-heading">
        <strong>{label}</strong>
        <span>Contract + curl</span>
      </div>
      <label>
        Base URL
        <input value={baseUrl} onChange={(event) => onBaseUrlChange(event.target.value)} />
      </label>
      <label>
        Curl
        <textarea value={curl} onChange={(event) => onCurlChange(event.target.value)} />
      </label>
      <label>
        OpenAPI JSON / YAML
        <textarea value={openApi} onChange={(event) => onOpenApiChange(event.target.value)} />
      </label>
    </div>
  );
}

function RunResultCard({ environment, result }: { environment: string; result?: RunResult }) {
  if (!result) {
    return (
      <div className="run-result pending">
        <RefreshCcw size={15} aria-hidden="true" />
        <strong>{environment}</strong>
        <span>Not run</span>
      </div>
    );
  }

  return (
    <div className={`run-result ${result.pass ? "pass" : "fail"}`}>
      {result.pass ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
      <strong>{environment}</strong>
      <span>
        HTTP {result.actualStatus} · {result.durationMs}ms
      </span>
      {result.failedAssertions.length > 0 && <em>{result.failedAssertions.join(", ")}</em>}
      <code>{result.responseSnippet}</code>
    </div>
  );
}

async function runOneEnvironment(
  contract: ApiContract,
  testCase: ContractTestCase,
  fixture: unknown,
  environment: EnvironmentKey,
) {
  const response = await fetch("/api/contracts/run", {
    body: JSON.stringify({
      baseUrl: environment === "preprod" ? contract.preprodBaseUrl : contract.prodBaseUrl,
      contractId: contract.id,
      curl: environment === "preprod" ? contract.preprodCurl : contract.prodCurl,
      environment,
      fixture,
      testCaseId: testCase.id,
    }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const result = await readJsonResponse(response);

  if (!response.ok) {
    throw new Error(result.error ?? `${environment} test failed.`);
  }

  return result as RunResult;
}

function getGateState(contract: ApiContract) {
  if (contract.parityStatus === "risk accepted") {
    return {
      detail: "Business risk evidence uploaded and acceptance documented.",
      icon: <BadgeCheck size={18} aria-hidden="true" />,
      label: "Risk accepted",
      tone: "accepted",
    };
  }

  if (contract.parityStatus === "mismatch") {
    return {
      detail: "FRS approval is blocked until business risk evidence is uploaded and accepted.",
      icon: <ShieldAlert size={18} aria-hidden="true" />,
      label: "Blocked",
      tone: "blocked",
    };
  }

  return {
    detail: "Preprod and prod contract shape is aligned.",
    icon: <CheckCircle2 size={18} aria-hidden="true" />,
    label: "Ready",
    tone: "ready",
  };
}

async function readJsonResponse<T = any>(response: Response): Promise<T> {
  const text = await response.text();

  if (!text.trim()) {
    return {} as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    return {
      error: text.slice(0, 500) || `Request failed with status ${response.status}.`,
    } as T;
  }
}

export default ApiContractWorkbench;
