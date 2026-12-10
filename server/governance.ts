import {
  createApproval,
  createSectionApproval,
  getDocument,
  getSection,
  getQaWorkbench,
  listApiContracts,
  listDocuments,
  logicalArtifactId,
  setSectionStatus,
  validateQaGate,
  type WorkbenchDb,
} from "./db.js";
import { validateDocumentReadyText } from "./document-readiness.js";
import { getActiveStandardsPolicy } from "./standards-policies.js";
import { architectureSectionMatches, listArchitectureViews } from "./architecture-views.js";
import { listRequirementRecords } from "./requirements-store.js";
import { getRequirementWorkbench } from "./requirements-service.js";

export type GateValidation = {
  pass: boolean;
  reasons: string[];
};

export function validateDocumentGate(db: WorkbenchDb, documentId: string): GateValidation {
  const documentRow = getDocument(db, documentId);
  const projectId = String(documentRow.project_id);
  const documents = listDocuments(db, projectId);
  const document = documents.find((item) => item.id === documentId);
  const logicalDocumentId = logicalArtifactId(documentId);
  const reasons: string[] = [];

  if (!document) {
    return { pass: false, reasons: ["Document was not found in the workbench snapshot."] };
  }

  const openChecks = document.qualityChecks.filter((check) => check.state === "open");
  for (const check of openChecks) {
    reasons.push(`Open quality check: ${check.label}`);
  }

  const draftApprovalSections = document.sections.filter(
    (section) => /approval/i.test(section.title) && section.status === "Draft",
  );
  for (const section of draftApprovalSections) {
    reasons.push(`Approval section is still draft: ${section.title}`);
  }

  for (const section of document.sections) {
    if (!section.body.some((paragraph) => paragraph.trim().length > 0)) {
      continue;
    }
    const readiness = validateDocumentReadyText(section.body, {
      documentId,
      sectionId: section.id,
      sectionTitle: section.title,
    });
    for (const blocker of readiness.documentReadyBlockers) {
      reasons.push(`Document-ready check failed in ${section.title}: ${blocker}`);
    }
  }

  if (logicalDocumentId === "frs" || logicalDocumentId === "api-contracts") {
    const mismatchedContracts = listApiContracts(db, projectId).filter(
      (contract) => contract.parity_status === "mismatch" && Number(contract.risk_accepted) !== 1,
    );

    for (const contract of mismatchedContracts) {
      reasons.push(
        `API contract parity mismatch requires accepted business risk evidence: ${contract.name}`,
      );
    }
  }

  if (logicalDocumentId === "qa-assurance") {
    const qaGate = validateQaGate(db, projectId);
    for (const reason of qaGate.reasons) {
      reasons.push(`QA gate blocked: ${reason}`);
    }
  }

  if (logicalDocumentId === "frs" && (getActiveStandardsPolicy(db)?.config.requireQaDesignForFrs ?? isFrsQaCoverageRequired(documents))) {
    const qaGate = validateQaGate(db, projectId, undefined, undefined, undefined, { designOnly: true });
    for (const reason of qaGate.reasons) {
      reasons.push(`QA coverage required before FRS approval: ${reason}`);
    }
  }

  if (logicalDocumentId === "hla-pack") {
    const policy = getActiveStandardsPolicy(db);
    const views = db.prepare("select name from sqlite_master where type = 'table' and name = 'architecture_views'").get()
      ? db.prepare("select view_key, state_key, body from architecture_views where project_id = ?").all(projectId) as Array<{ view_key: string; state_key: string; body: string }> : [];
    for (const view of policy?.config.requiredArchitectureViews ?? []) {
      for (const state of ["baseline", "transition", "target"]) {
        if (!views.some(item => item.view_key === view && item.state_key === state && item.body.trim())) reasons.push(`Global standards require ${view} / ${state} architecture.`);
      }
    }
    reasons.push(...architectureSourceBlockers(db, projectId));
  }

  if (["brs", "frs"].includes(logicalDocumentId)) reasons.push(...requirementReviewBlockers(db, projectId, logicalDocumentId));

  return { pass: reasons.length === 0, reasons };
}

export function attemptApproval(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    decision = "approved",
    documentId,
  }: {
    actorRole?: string;
    decision?: string;
    documentId: string;
  },
) {
  const validation = validateDocumentGate(db, documentId);
  return {
    approval: createApproval(db, {
      actorRole,
      decision,
      documentId,
      reasons: validation.reasons,
    }),
    validation,
  };
}

export function validateSectionGate(
  db: WorkbenchDb,
  documentId: string,
  sectionId: string,
): GateValidation {
  const documentRow = getDocument(db, documentId);
  const projectId = String(documentRow.project_id);
  const section = getSection(db, documentId, sectionId);
  const logicalDocumentId = logicalArtifactId(documentId);
  const reasons: string[] = [];

  if (!section.body.some((paragraph) => paragraph.trim().length > 0)) {
    reasons.push("Section content is empty.");
  } else {
    const readiness = validateDocumentReadyText(section.body, {
      documentId,
      sectionId,
      sectionTitle: section.title,
    });
    for (const blocker of readiness.documentReadyBlockers) {
      reasons.push(`Document-ready check failed: ${blocker}`);
    }
  }

  if (logicalDocumentId === "api-contracts") {
    const mismatchedContracts = listApiContracts(db, projectId).filter(
      (contract) => contract.parity_status === "mismatch" && Number(contract.risk_accepted) !== 1,
    );

    for (const contract of mismatchedContracts) {
      reasons.push(
        `API contract parity mismatch requires accepted business risk evidence: ${contract.name}`,
      );
    }
  }

  if (logicalDocumentId === "qa-assurance" && /uat|sign-off|closure|approval/i.test(section.title)) {
    const qaGate = validateQaGate(db, projectId);
    for (const reason of qaGate.reasons) {
      reasons.push(`QA gate blocked: ${reason}`);
    }
  }

  if (logicalDocumentId === "hla-pack") reasons.push(...architectureSourceBlockers(db, projectId, section.title));
  if (["brs", "frs"].includes(logicalDocumentId)) reasons.push(...requirementReviewBlockers(db, projectId, logicalDocumentId, section.title));

  return { pass: reasons.length === 0, reasons };
}

function architectureSourceBlockers(db: WorkbenchDb, projectId: string, sectionTitle?: string) {
  return listArchitectureViews(db, projectId).filter(view => !sectionTitle || architectureSectionMatches(view.view, sectionTitle)).flatMap(view => [
    ...(view.sourceStale ? [`Review changed requirements for ${view.view} / ${view.state} architecture.`] : []),
    ...(view.unresolvedRequirementIds.length ? [`Resolve requirement links for ${view.view} / ${view.state}: ${view.unresolvedRequirementIds.join(", ")}.`] : []),
  ]);
}

function requirementReviewBlockers(db: WorkbenchDb, projectId: string, documentKey: string, sectionTitle?: string) {
  const kind = documentKey === "brs" ? "business" : sectionTitle && /non-functional/i.test(sectionTitle) ? "nonfunctional" : "functional";
  if (sectionTitle && !/^(Business Requirements|Functional Requirements|Acceptance Criteria|Non-Functional Requirement References)$/i.test(sectionTitle)) return [];
  const records = listRequirementRecords(db, projectId).filter(record => documentKey === "brs" ? record.kind === "business" : sectionTitle && !/Acceptance Criteria/i.test(sectionTitle) ? record.kind === kind : record.kind !== "business");
  const warnings = getRequirementWorkbench(db, projectId).warnings;
  return records.flatMap(record => [
    ...(record.status !== "approved" ? [`Approve structured requirement ${record.key} before approving its document content.`] : []),
    ...warnings.filter(warning => warning.startsWith(`${record.key}:`)),
  ]);
}

export function attemptSectionApproval(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    comment = "",
    decision = "approved",
    documentId,
    sectionId,
    expectedRevision,
  }: {
    actorRole?: string;
    comment?: string;
    decision?: string;
    documentId: string;
    sectionId: string;
    expectedRevision?: number;
  },
) {
  const validation = decision === "approved" ? validateSectionGate(db, documentId, sectionId) : { pass: true, reasons: [] as string[] };
  if (expectedRevision !== undefined && expectedRevision !== getSection(db, documentId, sectionId).revision) {
    validation.reasons.push("The section changed after you opened it. Review the current revision before deciding.");
    validation.pass = false;
  }
  const approval = createSectionApproval(db, {
    actorRole,
    comment,
    decision,
    documentId,
    reasons: validation.reasons,
    sectionId,
  });
  const section = validation.pass
    ? setSectionStatus(db, documentId, sectionId, decision === "approved" ? "Approved" : "Draft", actorRole)
    : getSection(db, documentId, sectionId);

  return {
    approval,
    section,
    validation,
  };
}

function isFrsQaCoverageRequired(documents: Array<{ id: string; sections: Array<{ body: string[]; title: string }> }>) {
  const standards = documents.find((document) => logicalArtifactId(document.id) === "standards-os");
  return Boolean(
    standards?.sections.some(
      (section) =>
        /quality rules/i.test(section.title) &&
        section.body.some((paragraph) => /\[qa coverage required\]|mandatory qa coverage/i.test(paragraph)),
    ),
  );
}
