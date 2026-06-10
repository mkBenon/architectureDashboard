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

  if (logicalDocumentId === "frs" && isFrsQaCoverageRequired(documents)) {
    const qaGate = getQaWorkbench(db, projectId).gate;
    for (const reason of qaGate.reasons) {
      reasons.push(`QA coverage required before FRS approval: ${reason}`);
    }
  }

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

  return { pass: reasons.length === 0, reasons };
}

export function attemptSectionApproval(
  db: WorkbenchDb,
  {
    actorRole = "Functional Analyst",
    comment = "",
    decision = "approved",
    documentId,
    sectionId,
  }: {
    actorRole?: string;
    comment?: string;
    decision?: string;
    documentId: string;
    sectionId: string;
  },
) {
  const validation = validateSectionGate(db, documentId, sectionId);
  const approval = createSectionApproval(db, {
    actorRole,
    comment,
    decision,
    documentId,
    reasons: validation.reasons,
    sectionId,
  });
  const section = validation.pass
    ? setSectionStatus(db, documentId, sectionId, "Approved", actorRole)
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
