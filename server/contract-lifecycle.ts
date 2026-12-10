import { createHash, randomUUID } from "node:crypto";
import { compareOpenApiDocuments } from "../contract-core.mjs";
import { createAuditEvent, getApiContractState, HttpError, upsertApiContractState, type WorkbenchDb } from "./db.js";

export function contractFingerprint(contract: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify([contract.preprodOpenApi, contract.prodOpenApi, contract.method, contract.path])).digest("hex");
}

export function contractExecutionFingerprint(contract: Record<string, unknown>) {
  const cases = Array.isArray(contract.testCases) ? contract.testCases.map((value: Record<string, unknown>) => [value.id, value.enabled, value.fixtureJson]) : [];
  return createHash("sha256").update(JSON.stringify([contractFingerprint(contract), contract.preprodBaseUrl, contract.prodBaseUrl, contract.preprodCurl, contract.prodCurl, cases])).digest("hex");
}

export function saveContractDraft(db: WorkbenchDb, projectId: string, input: Record<string, unknown>) {
  if (typeof input.id !== "string" || typeof input.name !== "string" || !input.name.trim()) throw new HttpError(400, "Contract ID and name are required.");
  const current = getApiContractState(db, projectId, input.id);
  const unchanged = current && contractFingerprint(current.data) === contractFingerprint(input);
  const parity = compareOpenApiDocuments(input.preprodOpenApi, input.prodOpenApi);
  const riskAccepted = Boolean(unchanged && current?.riskAccepted);
  const data = {
    ...input, fingerprint: contractFingerprint(input), executionFingerprint: contractExecutionFingerprint(input),
    revision: Number(current?.data.revision ?? 0) + (current && contractExecutionFingerprint(current.data) === contractExecutionFingerprint(input) ? 0 : 1),
    mismatches: parity.mismatches, riskEvidence: current?.data.riskEvidence,
    riskAcceptance: riskAccepted ? current?.data.riskAcceptance : undefined,
    parityStatus: riskAccepted ? "risk accepted" : parity.parityStatus,
  };
  upsertApiContractState(db, { data, id: input.id, parityStatus: data.parityStatus, projectId, riskAccepted });
  const stored = getApiContractState(db, projectId, input.id)!;
  return { ...stored.data, id: stored.id, name: stored.name, parityStatus: stored.parityStatus };
}

export function attachContractRiskEvidence(db: WorkbenchDb, projectId: string, contractId: string, evidence: Record<string, unknown>) {
  const current = getApiContractState(db, projectId, contractId);
  if (!current) throw new HttpError(404, "Save the contract before attaching evidence.");
  const record = { ...evidence, evidenceId: randomUUID(), uploadedAt: new Date().toISOString() };
  upsertApiContractState(db, { projectId, id: current.id, parityStatus: current.parityStatus, riskAccepted: current.riskAccepted, data: { ...current.data, riskEvidence: record } });
  createAuditEvent(db, { projectId, actorRole: "Functional Analyst", action: "contract.risk_evidence.uploaded", targetType: "api_contract", targetId: current.id, details: { evidenceId: record.evidenceId } });
  return record;
}

export function acceptContractRisk(db: WorkbenchDb, projectId: string, contractId: string, input: { actorRole: string; approver: string; rationale: string; fingerprint: string }) {
  if (!["Admin", "Business Lead"].includes(input.actorRole)) throw new HttpError(403, "A Business Lead must accept contract variance risk.");
  if (!input.approver?.trim() || !input.rationale?.trim()) throw new HttpError(400, "Approver name and acceptance rationale are required.");
  const current = getApiContractState(db, projectId, contractId);
  if (!current) throw new HttpError(404, "Contract not found.");
  const evidence = current.data.riskEvidence as Record<string, unknown> | undefined;
  if (!evidence?.localPath || !evidence.evidenceId) throw new HttpError(409, "Upload business risk evidence before accepting the risk.");
  if (input.fingerprint !== contractFingerprint(current.data)) throw new HttpError(409, "The contract changed. Review the current comparison before accepting risk.");
  if (current.parityStatus !== "mismatch") throw new HttpError(409, "Only a mismatched contract requires risk acceptance.");
  const riskAcceptance = { ...input, evidenceId: evidence.evidenceId, approvedAt: new Date().toISOString() };
  upsertApiContractState(db, { projectId, id: current.id, parityStatus: "risk accepted", riskAccepted: true, data: { ...current.data, riskAcceptance } });
  createAuditEvent(db, { projectId, actorRole: input.actorRole, action: "contract.risk.accepted", targetType: "api_contract", targetId: current.id, details: riskAcceptance });
  return { ...current.data, id: current.id, parityStatus: "risk accepted", riskAcceptance };
}

export function recordContractRun(db: WorkbenchDb, projectId: string, contractId: string, environment: string, testCaseId: string, result: unknown) {
  const contract = getApiContractState(db, projectId, contractId);
  if (!contract) throw new HttpError(404, "Save the contract before executing it.");
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare("insert into contract_runs (id, project_id, contract_id, environment, test_case_id, result_json, created_at) values (?, ?, ?, ?, ?, ?, ?)")
    .run(id, projectId, contract.id, environment, testCaseId, JSON.stringify({ result, fingerprint: contractExecutionFingerprint(contract.data) }), createdAt);
  createAuditEvent(db, { projectId, actorRole: "Functional Analyst", action: "contract.run.recorded", targetType: "contract_run", targetId: id, details: { environment, contractId: contract.id, testCaseId } });
  return { id, createdAt, result };
}

export function listContractRuns(db: WorkbenchDb, projectId: string) {
  return (db.prepare("select * from contract_runs where project_id = ? order by created_at desc limit 100").all(projectId) as Array<Record<string, unknown>>)
    .map((row) => ({ id: row.id, contractId: row.contract_id, environment: row.environment, testCaseId: row.test_case_id, createdAt: row.created_at, ...JSON.parse(String(row.result_json)) }));
}
