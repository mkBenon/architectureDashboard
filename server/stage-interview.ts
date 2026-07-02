import { documentsSeed } from "./seed.js";
import type {
  StageInterviewAnswer,
  StageInterviewEvidenceType,
  StageInterviewField,
  StageInterviewProgress,
  StageInterviewReusedAnswer,
  StageKey,
} from "./types.js";

type SectionLike = {
  id: string;
  title: string;
};

type DocumentLike = {
  id: string;
  sections: SectionLike[];
  stageKey: StageKey;
  type: string;
};

function logicalArtifactId(id: string) {
  const marker = "::";
  const index = id.lastIndexOf(marker);
  return index >= 0 ? id.slice(index + marker.length) : id;
}

function fieldId(documentId: string, sectionId: string, suffix: string) {
  return `${documentId}.${sectionId}.${suffix}`;
}

function evidenceTypeFor(stageKey: StageKey, documentType: string, suffix: "source" | "outcome"): StageInterviewEvidenceType {
  if (stageKey === "standards") {
    return suffix === "source" ? "standard" : "approval_evidence";
  }
  if (stageKey === "hla") {
    return suffix === "source" ? "architecture_decision" : "risk";
  }
  if (stageKey === "quality") {
    return suffix === "source" ? "acceptance_criteria" : "test_evidence";
  }
  if (documentType === "API Contracts") {
    return suffix === "source" ? "api_contract" : "test_evidence";
  }
  return suffix === "source" ? "requirement" : "acceptance_criteria";
}

type SectionQuestionTemplate = {
  outcome?: (sectionTitle: string) => string;
  source?: (sectionTitle: string) => string;
};

// Section-specific interview questions. Each stage specialist asks for the
// evidence its charter actually needs instead of one generic stage question.
// Keys are `${logicalDocumentId}.${sectionId}`; unmapped sections fall back to
// the generic stage questions below. Every question must name the section
// title so the user always sees what is being asked.
const SECTION_QUESTIONS: Record<string, SectionQuestionTemplate> = {
  "api-contracts.api-contract-library": {
    outcome: (title) => `What success, error, and parity assertions must ${title} prove before contract approval?`,
    source: (title) => `Which functional requirement, endpoint, or contract file should ${title} govern?`,
  },
  "api-contracts.api-risk-gate": {
    outcome: (title) => `What unresolved contract mismatch, evidence, or risk acceptance should ${title} record before approval?`,
    source: (title) => `Which contract comparison result or environment parity check should ${title} be based on?`,
  },
  "api-contracts.api-test-data": {
    outcome: (title) => `What request fixtures, masked credentials, and expected responses should ${title} provide for contract runs?`,
    source: (title) => `Which endpoint, environment, or sample payload should ${title} draw its fixtures from?`,
  },
  "brs.business-rules": {
    outcome: (title) => `What rule conditions, exceptions, and owning policy should ${title} make enforceable?`,
    source: (title) => `Which policy, regulation, or business decision is the authority behind ${title}?`,
  },
  "brs.objectives": {
    outcome: (title) => `What KPI, baseline, target value, and timeframe should each objective in ${title} commit to?`,
    source: (title) => `Which business problem or opportunity statement should the objectives in ${title} trace back to?`,
  },
  "brs.problem": {
    outcome: (title) => `What measurable pain, cost, or missed opportunity should ${title} quantify, and for whom?`,
    source: (title) => `Which customer, process, or system evidence shows the problem ${title} must describe?`,
  },
  "brs.requirements": {
    outcome: (title) => `What BR-numbered requirements (BR-001, BR-002, …) with owner and success signal should ${title} list?`,
    source: (title) => `Which objectives, stakeholder needs, or source documents should the requirements in ${title} derive from?`,
  },
  "brs.risks": {
    outcome: (title) => `What impact, likelihood, mitigation, and owner should each risk in ${title} record?`,
    source: (title) => `Which delivery, compliance, or operational concerns should ${title} capture as business risks?`,
  },
  "brs.scope": {
    outcome: (title) => `What is explicitly in scope, out of scope, assumed, and dependent for ${title}?`,
    source: (title) => `Which business boundaries, channels, or organizational units define the scope in ${title}?`,
  },
  "brs.stakeholders": {
    outcome: (title) => `Which roles in ${title} own, approve, contribute, or are impacted — and who signs off?`,
    source: (title) => `Which business units, partners, or user groups should ${title} name as stakeholders?`,
  },
  "frs.acceptance": {
    outcome: (title) => `What Given / When / Then acceptance criteria should ${title} define so QA can derive scenarios after Apply?`,
    source: (title) => `Which functional requirement or business requirement should each acceptance criterion in ${title} verify?`,
  },
  "frs.actors": {
    outcome: (title) => `What responsibilities, permissions, and goals should each actor in ${title} have?`,
    source: (title) => `Which users, systems, or partners interact with the solution that ${title} should list as actors?`,
  },
  "frs.functional-reqs": {
    outcome: (title) => `What FR-numbered behaviors with actor, trigger, outcome, and exception should ${title} specify?`,
    source: (title) => `Which BR-numbered business requirement should each functional requirement in ${title} trace to?`,
  },
  "frs.matrix": {
    outcome: (title) => `Which BR-to-FR links, gaps, and descope candidates should ${title} make visible?`,
    source: (title) => `Which requirement identifiers and coverage evidence should ${title} trace across documents?`,
  },
  "frs.nfrs": {
    outcome: (title) => `What measurable performance, availability, security, or usability thresholds should ${title} commit to?`,
    source: (title) => `Which service-level expectations, standards, or compliance drivers should ${title} derive from?`,
  },
  "frs.use-cases": {
    outcome: (title) => `What main flow, alternate flows, preconditions, and postconditions should each use case in ${title} cover?`,
    source: (title) => `Which actor goals or journeys should the use cases in ${title} realize?`,
  },
  "hla-pack.adrs": {
    outcome: (title) => `What decision, alternatives considered, consequences, and risks should each candidate ADR in ${title} record?`,
    source: (title) => `Which requirement, constraint, or decision driver forces the architecture decisions in ${title}?`,
  },
  "hla-pack.application-view": {
    outcome: (title) => `Which systems, services, APIs, events, and responsibility boundaries should ${title} name?`,
    source: (title) => `Which existing system landscape and integration evidence should ${title} be grounded in?`,
  },
  "hla-pack.context": {
    outcome: (title) => `What architecture impact, affected views, and evidence needs should ${title} establish?`,
    source: (title) => `Which reviewed BRS/FRS requirements or decision drivers should shape ${title}?`,
  },
  "hla-pack.principles": {
    outcome: (title) => `Which principles with rationale and implication should ${title} adopt, and what exceptions need approval?`,
    source: (title) => `Which organization standards or reference architectures should the principles in ${title} come from?`,
  },
  "hla-pack.raids": {
    outcome: (title) => `What impact, owner (or owner gap), and readiness blocker should each risk, assumption, issue, and dependency in ${title} record?`,
    source: (title) => `Which architecture decisions, constraints, or unknowns should ${title} classify as RAID items?`,
  },
  "hla-pack.req-trace": {
    outcome: (title) => `Which requirements are covered, uncovered, or blocked, and what should ${title} flag as traceability blockers?`,
    source: (title) => `Which BRS/FRS requirement identifiers should ${title} trace into architecture elements?`,
  },
  "hla-pack.target": {
    outcome: (title) => `What target capabilities, ownership, APIs, data, and operating implications should ${title} describe?`,
    source: (title) => `Which requirements, drivers, and constraints should the target state in ${title} satisfy?`,
  },
  "hla-pack.transition": {
    outcome: (title) => `What interim states, migration steps, coexistence constraints, and dependencies should ${title} capture?`,
    source: (title) => `Which as-is limitations and target-state decisions should the transition plan in ${title} bridge?`,
  },
  "qa-assurance.coverage-matrix": {
    outcome: (title) => `Which requirements are covered, missing, or blocked, and what evidence should ${title} link per row?`,
    source: (title) => `Which FR/BR identifiers and test cases should ${title} map against each other?`,
  },
  "qa-assurance.defects-closure": {
    outcome: (title) => `What defect status, retest evidence, residual risk, and closure blockers should ${title} record?`,
    source: (title) => `Which test runs, defect reports, or triage decisions should ${title} reconcile?`,
  },
  "qa-assurance.qa-strategy": {
    outcome: (title) => `What test levels, environments, entry/exit criteria, and evidence model should ${title} commit to?`,
    source: (title) => `Which approved requirements, quality risks, and standards should drive the strategy in ${title}?`,
  },
  "qa-assurance.quality-risks": {
    outcome: (title) => `What impact, mitigation, owner or evidence gap, and residual risk should each entry in ${title} state?`,
    source: (title) => `Which requirement areas, integrations, or NFRs carry the quality risk that ${title} should assess?`,
  },
  "qa-assurance.test-cases": {
    outcome: (title) => `What preconditions, Given / When / Then steps, test data, and expected result should each case in ${title} define?`,
    source: (title) => `Which approved requirement or acceptance criterion should each test case in ${title} trace to?`,
  },
  "qa-assurance.test-data": {
    outcome: (title) => `What data sets, masking rules, environments, and refresh needs should ${title} provide for execution?`,
    source: (title) => `Which test cases and integration fixtures should the data in ${title} serve?`,
  },
  "qa-assurance.test-scenarios": {
    outcome: (title) => `What behavior groups by journey, risk, and API area should ${title} organize, with requirement mapping?`,
    source: (title) => `Which requirements, acceptance criteria, or user journeys should the scenarios in ${title} derive from?`,
  },
  "qa-assurance.uat-evidence": {
    outcome: (title) => `What business sign-off evidence, participant coverage, and unresolved blockers should ${title} record without approving UAT?`,
    source: (title) => `Which UAT sessions, business validators, and acceptance criteria should ${title} reference?`,
  },
  "standards-os.gates": {
    outcome: (title) => `What mandatory evidence, approver role, and failure condition should each gate in ${title} enforce?`,
    source: (title) => `Which governance method or policy defines the gates that ${title} should describe?`,
  },
  "standards-os.rules": {
    outcome: (title) => `What testable pass/fail quality rules should ${title} define for BRS, FRS, HLA, and QA review?`,
    source: (title) => `Which quality policy, method, or lesson learned should the rules in ${title} come from?`,
  },
  "standards-os.standards-library": {
    outcome: (title) => `What evidence expectations and downstream consumers (BRS, FRS, HLA, QA) should ${title} bind each standard to?`,
    source: (title) => `Which organization standards, frameworks, or reference documents should ${title} catalog?`,
  },
  "standards-os.templates": {
    outcome: (title) => `What required structure, owners, and traceability hooks should each template in ${title} enforce?`,
    source: (title) => `Which document types and method guidance should the templates in ${title} standardize?`,
  },
};

function sectionQuestionOverride(
  documentId: string,
  sectionId: string,
  sectionTitle: string,
  suffix: "source" | "outcome",
) {
  return SECTION_QUESTIONS[`${documentId}.${sectionId}`]?.[suffix]?.(sectionTitle);
}

function sourceQuestion(stageKey: StageKey, documentType: string, sectionTitle: string) {
  if (stageKey === "standards") {
    return `What source standard, owner, or governance rule should control ${sectionTitle}?`;
  }
  if (stageKey === "hla") {
    return `Which reviewed BRS/FRS requirement, decision driver, or constraint should drive ${sectionTitle}?`;
  }
  if (stageKey === "quality") {
    return `Which approved requirement, acceptance criterion, or risk should QA trace ${sectionTitle} to?`;
  }
  if (documentType === "API Contracts") {
    return `Which functional requirement, API contract, endpoint, or fixture should ${sectionTitle} use as its source?`;
  }
  return `What business problem, requirement, stakeholder, or source document should ${sectionTitle} be grounded in?`;
}

function outcomeQuestion(stageKey: StageKey, documentType: string, sectionTitle: string) {
  if (stageKey === "standards") {
    return `What evidence should downstream teams provide to satisfy ${sectionTitle}?`;
  }
  if (stageKey === "hla") {
    return `What target-state implication, risk, dependency, ADR, or architecture evidence must ${sectionTitle} capture?`;
  }
  if (stageKey === "quality") {
    return `What test data, environment, evidence, defect status, or UAT outcome is needed for ${sectionTitle}?`;
  }
  if (documentType === "API Contracts") {
    return `What success, error, parity, or evidence outcome should ${sectionTitle} prove before approval?`;
  }
  return `What measurable outcome, scope boundary, acceptance criterion, or traceability link should ${sectionTitle} include?`;
}

function buildFieldsForSection(document: DocumentLike, section: SectionLike): StageInterviewField[] {
  const logicalDocumentId = logicalArtifactId(document.id);
  return [
    {
      documentId: logicalDocumentId,
      evidenceType: evidenceTypeFor(document.stageKey, document.type, "source"),
      fieldId: fieldId(logicalDocumentId, section.id, "source"),
      label: "Source evidence",
      question:
        sectionQuestionOverride(logicalDocumentId, section.id, section.title, "source") ??
        sourceQuestion(document.stageKey, document.type, section.title),
      required: true,
      sectionId: section.id,
      stageKey: document.stageKey,
    },
    {
      documentId: logicalDocumentId,
      evidenceType: evidenceTypeFor(document.stageKey, document.type, "outcome"),
      fieldId: fieldId(logicalDocumentId, section.id, "outcome"),
      label: "Required outcome",
      question:
        sectionQuestionOverride(logicalDocumentId, section.id, section.title, "outcome") ??
        outcomeQuestion(document.stageKey, document.type, section.title),
      required: true,
      sectionId: section.id,
      stageKey: document.stageKey,
    },
  ];
}

export const STAGE_INTERVIEW_FIELDS: StageInterviewField[] = documentsSeed.flatMap((document) =>
  document.sections.flatMap((section) => buildFieldsForSection(document, section)),
);

export function listStageInterviewFields(stageKey?: StageKey) {
  return stageKey ? STAGE_INTERVIEW_FIELDS.filter((field) => field.stageKey === stageKey) : STAGE_INTERVIEW_FIELDS;
}

export function getInterviewFieldsForTarget(documentId?: string, sectionId?: string, stageKey?: StageKey) {
  if (!documentId || !sectionId) {
    return [];
  }
  const logicalDocumentId = logicalArtifactId(documentId);
  return STAGE_INTERVIEW_FIELDS.filter(
    (field) =>
      field.documentId === logicalDocumentId &&
      field.sectionId === sectionId &&
      (!stageKey || field.stageKey === stageKey),
  );
}

export function buildStageInterviewProgress(
  document: DocumentLike,
  section: SectionLike,
  answers: StageInterviewAnswer[],
  allAnswers: StageInterviewAnswer[] = answers,
): StageInterviewProgress {
  const fields = getInterviewFieldsForTarget(document.id, section.id, document.stageKey).map((field) => ({
    ...field,
    documentId: document.id,
  }));
  const sectionTitleById = new Map(document.sections.map((item) => [item.id, item.title]));
  const answerByField = new Map(answers.map((answer) => [answer.fieldId, answer]));
  const fieldProgress = fields.map((field) => {
    const answer = answerByField.get(field.fieldId);
    const reusedAnswer = answer ? undefined : findReusableAnswerForField(document, section, field, allAnswers, sectionTitleById);
    return {
      ...field,
      answer,
      answered: Boolean(answer?.answer.trim()),
      effectiveAnswered: Boolean(answer?.answer.trim() || reusedAnswer?.answer.trim()),
      reusedAnswer,
    };
  });
  const required = fieldProgress.filter((field) => field.required);
  const answeredRequired = required.filter((field) => field.answered);
  const effectiveAnsweredRequired = required.filter((field) => field.effectiveAnswered);
  const capturedAnswers = fieldProgress.flatMap((field) => (field.answer ? [field.answer] : []));
  const reusedAnswers = fieldProgress.flatMap((field) => (field.reusedAnswer ? [field.reusedAnswer] : []));
  return {
    answeredCount: fieldProgress.filter((field) => field.answered).length,
    answeredRequiredCount: answeredRequired.length,
    capturedAnswers,
    documentId: document.id,
    effectiveAnsweredRequiredCount: effectiveAnsweredRequired.length,
    effectiveCapturedAnswers: [...capturedAnswers, ...reusedAnswers],
    effectiveNextMissingField: required.find((field) => !field.effectiveAnswered),
    effectiveReady: required.length > 0 && effectiveAnsweredRequired.length === required.length,
    fields: fieldProgress,
    nextMissingField: required.find((field) => !field.answered),
    optionalCount: fieldProgress.filter((field) => !field.required).length,
    ready: required.length > 0 && answeredRequired.length === required.length,
    requiredCount: required.length,
    reusedAnswers,
    sectionId: section.id,
    stageKey: document.stageKey,
  };
}

export function buildInterviewProposalPrompt(progress: StageInterviewProgress, sectionTitle = "the selected section") {
  const answeredFields = progress.fields
    .map((field) => {
      if (field.answer?.answer.trim()) {
        return `${field.label}: ${field.answer.answer.trim()}`;
      }
      if (field.reusedAnswer?.answer.trim()) {
        const source = field.reusedAnswer.sourceSectionTitle ?? field.reusedAnswer.sourceSectionId;
        return `${field.label} (reused from ${source}): ${field.reusedAnswer.answer.trim()}`;
      }
      return undefined;
    })
    .filter(Boolean);
  return [
    `Create a document-ready governed proposal for ${sectionTitle} using the captured and reused stage interview answers below.`,
    "Do not invent missing facts. Keep it concise, traceable, and suitable for human Apply/Reject governance.",
    "Use reused answers only as grounding context; do not treat them as section-specific outcomes unless the field explicitly says so.",
    ...answeredFields,
  ].join("\n");
}

// Delivery order of the governed stages. Source evidence may flow forward
// (BRS grounds FRS, HLA, QA) but never backward — a QA answer must not
// pre-answer a business question.
const STAGE_ORDER: Record<StageKey, number> = { standards: 0, business: 1, hla: 2, quality: 3 };

// Cross-document reuse names its source so reviewers can trace it.
const SEED_SECTION_LABELS = new Map<string, string>(
  documentsSeed.flatMap((document) =>
    document.sections.map((section) => [`${document.id}.${section.id}`, `${document.title} · ${section.title}`] as const),
  ),
);

function findReusableAnswerForField(
  document: DocumentLike,
  section: SectionLike,
  field: StageInterviewField,
  allAnswers: StageInterviewAnswer[],
  sectionTitleById: Map<string, string>,
): StageInterviewReusedAnswer | undefined {
  if (!isReusableField(field)) {
    return undefined;
  }

  const logicalDocumentId = logicalArtifactId(document.id);
  const candidates = allAnswers.filter(
    (answer) =>
      answer.projectId &&
      isReusableSourceFieldId(answer.fieldId) &&
      isReusableAnswerText(answer.answer) &&
      (STAGE_ORDER[answer.stageKey] ?? Number.POSITIVE_INFINITY) <= STAGE_ORDER[document.stageKey] &&
      !(logicalArtifactId(answer.documentId) === logicalDocumentId && answer.sectionId === section.id),
  );
  // Prefer the closest evidence: same document, then same stage, then the
  // nearest upstream stage. Within a tier, allAnswers arrives newest-first.
  const tier = (answer: StageInterviewAnswer) =>
    logicalArtifactId(answer.documentId) === logicalDocumentId
      ? 0
      : answer.stageKey === document.stageKey
        ? 1
        : 1 + STAGE_ORDER[document.stageKey] - STAGE_ORDER[answer.stageKey];
  const candidate = [...candidates].sort((a, b) => tier(a) - tier(b))[0];

  if (!candidate) {
    return undefined;
  }

  const isSameDocument = logicalArtifactId(candidate.documentId) === logicalDocumentId;
  const candidateLogicalDocumentId = logicalArtifactId(candidate.documentId);
  return {
    ...candidate,
    reuseReason: isSameDocument
      ? "Same-document source/context evidence is reusable across sections."
      : `Source evidence captured earlier in this project is reused as grounding context; section-specific outcomes are still asked explicitly.`,
    sourceFieldId: candidate.fieldId,
    sourceSectionId: candidate.sectionId,
    sourceSectionTitle: isSameDocument
      ? sectionTitleById.get(candidate.sectionId)
      : SEED_SECTION_LABELS.get(`${candidateLogicalDocumentId}.${candidate.sectionId}`) ??
        `${candidateLogicalDocumentId} · ${candidate.sectionId}`,
    targetFieldId: field.fieldId,
  };
}

function isReusableField(field: StageInterviewField) {
  return field.required && isReusableSourceFieldId(field.fieldId) && /source|context|ground/i.test(field.label);
}

function isReusableSourceFieldId(fieldId: string) {
  return /\.source$/i.test(fieldId);
}

function isReusableAnswerText(answer: string) {
  const trimmed = answer.replace(/\s+/g, " ").trim();
  if (trimmed.length < 24) {
    return false;
  }
  return !/^(?:n\/?a|none|unknown|unsure|not sure|i don't know|i do not know|tbd|hi|hello)$/i.test(trimmed);
}
