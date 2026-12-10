import type { BmadSourceMetadata } from "../src/bmadCatalog.js";

export type StageKey = "standards" | "business" | "hla" | "quality";
export const DEFAULT_OPCO = "Zambia";
export type SectionStatus = "Draft" | "AI-generated" | "Reviewed" | "Approved";
export type ActionStatus = "pending" | "applied" | "rejected";
export type AgentKind = "supervisor" | "stage_specialist";
export type StageAgentRole =
  | "supervisor"
  | "standards_specialist"
  | "business_specialist"
  | "architecture_specialist"
  | "qa_specialist";
export type UploadIndexingStatus = "stored" | "indexing" | "indexed" | "not-indexed" | "failed";
export type StandardsDocumentCategory = "templates" | "patterns";
export type SectionVisualKind = "image" | "mermaid" | "plantuml";
export type SectionVisualPlacement = "before-section" | "after-paragraph" | "after-section";
export type SectionVisualRenderStatus = "not-required" | "render-required" | "rendering" | "rendered" | "failed";
export type SectionVisualAdoSyncStatus = "not posted" | "posted" | "post failed";

export type ReferenceAccessLevel = "public" | "member" | "internal";

export type ReferenceMaterial = {
  accessLevel: ReferenceAccessLevel;
  documentType?: string;
  id: string;
  lastVerifiedAt?: string;
  owner: string;
  sectionTags: string[];
  source: string;
  stage: StageKey | "all";
  title: string;
  type: string;
  url: string;
};

export type StandardsDocument = {
  category: StandardsDocumentCategory;
  createdAt: string;
  description?: string;
  fileName: string;
  id: string;
  mimeType: string;
  projectId: string;
  size: number;
  title: string;
  updatedAt: string;
  uploadId: string;
};

export type SectionReference = {
  createdAt?: string;
  documentId: string;
  id: string;
  referenceId: string;
  sectionId: string;
};

export type { TraceLink as TraceabilityLink } from "../shared/traceability.js";

export type SectionVersion = {
  actorRole: string;
  body: string[];
  createdAt: string;
  documentId: string;
  eventType: "edit" | "ai_apply" | "approval" | "ado_post" | "status";
  id: string;
  sectionId: string;
  status: SectionStatus;
  summary: string;
};

export type SectionVisual = {
  adoAttachmentPath?: string;
  adoAttachmentUrl?: string;
  adoSyncStatus?: SectionVisualAdoSyncStatus;
  altText: string;
  createdAt?: string;
  documentId: string;
  id: string;
  kind: SectionVisualKind;
  localPath?: string;
  paragraphIndex?: number;
  placement: SectionVisualPlacement;
  projectId: string;
  renderMimeType?: string;
  renderStatus: SectionVisualRenderStatus;
  sectionId: string;
  sourceText?: string;
  title: string;
  updatedAt?: string;
  uploadId?: string;
};

export type SectionVisualDraft = {
  altText?: string;
  kind: SectionVisualKind;
  paragraphIndex?: number;
  placement?: SectionVisualPlacement;
  sourceText?: string;
  title?: string;
  uploadId?: string;
};

export type StageInterviewEvidenceType =
  | "standard"
  | "requirement"
  | "acceptance_criteria"
  | "architecture_decision"
  | "risk"
  | "api_contract"
  | "test_evidence"
  | "approval_evidence";

export type StageInterviewField = {
  documentId: string;
  evidenceType: StageInterviewEvidenceType;
  fieldId: string;
  label: string;
  question: string;
  required: boolean;
  sectionId: string;
  stageKey: StageKey;
};

export type StageInterviewAnswer = {
  actorRole: string;
  answer: string;
  createdAt: string;
  documentId: string;
  fieldId: string;
  id: string;
  messageId?: string;
  projectId: string;
  sectionId: string;
  sessionId?: string;
  stageKey: StageKey;
  updatedAt: string;
};

export type StageInterviewReusedAnswer = StageInterviewAnswer & {
  reuseReason: string;
  sourceFieldId: string;
  sourceSectionId: string;
  sourceSectionTitle?: string;
  targetFieldId: string;
};

export type StageInterviewFieldProgress = StageInterviewField & {
  answer?: StageInterviewAnswer;
  answered: boolean;
  effectiveAnswered?: boolean;
  reusedAnswer?: StageInterviewReusedAnswer;
};

export type StageInterviewProgress = {
  answeredCount: number;
  answeredRequiredCount: number;
  capturedAnswers: StageInterviewAnswer[];
  documentId: string;
  effectiveAnsweredRequiredCount?: number;
  effectiveCapturedAnswers?: Array<StageInterviewAnswer | StageInterviewReusedAnswer>;
  effectiveNextMissingField?: StageInterviewField;
  effectiveReady?: boolean;
  fields: StageInterviewFieldProgress[];
  nextMissingField?: StageInterviewField;
  optionalCount: number;
  ready: boolean;
  requiredCount: number;
  reusedAnswers?: StageInterviewReusedAnswer[];
  sectionId: string;
  stageKey: StageKey;
};

export type BddDraft = {
  feature?: string;
  given: string;
  requirementId?: string;
  rule?: string;
  scenarioId?: string;
  scenarioTitle: string;
  tags?: string[];
  testCaseId?: string;
  then: string;
  when: string;
};

export type SectionSeed = {
  id: string;
  title: string;
  status: SectionStatus;
  body: string[];
  badges: string[];
  visuals?: SectionVisual[];
};

export type DocumentSeed = {
  id: string;
  stageKey: StageKey;
  title: string;
  type: string;
  owner: string;
  approver: string;
  gate: string;
  summary: string;
  sections: SectionSeed[];
  traceability: string[];
  approvals: string[];
  comments: string[];
  qualityChecks: Array<{ label: string; state: "pass" | "warn" | "open" }>;
};

export type AgentPolicyDecision = {
  contentClass: string;
  disposition: "auto_apply" | "propose" | "block";
  reason: string;
};

export type ProposedActionPayload = {
  harnessSource?: import("../shared/harness.js").HarnessProposalSource;
  artifactChangeSet?: import("../shared/harness.js").ArtifactChangeSet;
  expectedRevision?: number;
  templateSource?: { templateVersionId: string; templateId: string; version: string; checksum: string };
  assistantMessage?: string;
  autoApplied?: { at: string; initiatedByRole?: string };
  citations?: string[];
  confidence?: number;
  clarification?: {
    answerMessageId?: string;
    answeredAt?: string;
    answeredByRole?: string;
    answerText?: string;
    blocking: boolean;
    originalPrompt: string;
    questions: string[];
    requiredEvidence: string[];
    resumedActionId?: string;
    status: "waiting_for_answer" | "answered";
  };
  clarificationSource?: {
    actionId: string;
    answerText: string;
    originalPrompt: string;
    questions: string[];
    requiredEvidence: string[];
  };
  policy?: AgentPolicyDecision;
  revert?: { previousBody: string[]; previousStatus: SectionStatus };
  reverted?: { at: string; byRole?: string };
  commentInteraction?: {
    generatedActionId?: string;
    status: "waiting_for_human" | "triaged";
    triagedAt?: string;
    triagedByRole?: string;
  };
  documentDraft?: string[];
  documentId?: string;
  documentReady?: boolean;
  documentReadyBlockers?: string[];
  sectionId?: string;
  sectionTitle?: string;
  body?: string[];
  paragraph?: string;
  previewMode?: "replace" | "append" | "rewrite" | "create" | "update";
  sourceReferences?: ReferenceMaterial[];
  status?: SectionStatus;
  comment?: string;
  targetDocumentId?: string;
  targetSectionId?: string;
  targetScenarioId?: string;
  targetTestCaseId?: string;
  derivedWorkItemPlan?: DerivedWorkItemPlan;
  documentIntake?: DocumentIntakeEvent;
  eventContext?: EventContext;
  interviewSource?: {
    answerIds: string[];
    answeredFieldIds: string[];
    readyAt: string;
    reusedAnswerIds?: string[];
  };
  projectIntake?: ProjectIntakeEvent;
  webhookSource?: WebhookSourceMetadata;
  visualDrafts?: SectionVisualDraft[];
  bddDrafts?: BddDraft[];
  bmadSource?: BmadSourceMetadata;
  agentSource?: AgentSourceMetadata;
};

export type PendingProposalContext = {
  bddDrafts?: BddDraft[];
  previewMode?: "replace" | "append" | "rewrite" | "create" | "update";
  text?: string;
  title?: string;
  type?: string;
  visualDrafts?: SectionVisualDraft[];
};

export type ProposedAction = {
  appliedAt?: string;
  createdAt?: string;
  id: string;
  type:
    | "apply_artifact_change_set"
    | "replace_section_body"
    | "append_section_paragraph"
    | "add_section_visuals"
    | "upsert_bdd_test_cases"
    | "propose_ado_work_item_plan"
    | "triage_webhook_comment"
    | "request_clarification"
    | "set_section_status"
    | "add_comment";
  title: string;
  rationale: string;
  payload: ProposedActionPayload;
  projectId?: string;
  sessionId?: string;
  status: ActionStatus;
};

export type StageAgentSkill = {
  agentRole: Exclude<StageAgentRole, "supervisor">;
  allowedProposalTypes: ProposedAction["type"][];
  allowedTools: string[];
  artifactInstructions: StageAgentArtifactInstruction[];
  description: string;
  doneCriteria: string[];
  guardrails: string[];
  handoffTriggers: string[];
  mission: string;
  outputArtifacts: string[];
  requiredEvidence: string[];
  requiredInputs: string[];
  reviewChecklist: string[];
  sectionRules: StageAgentSectionRule[];
  skillId: string;
  stageKey: StageKey;
  targetDocuments: string[];
  targetSections: string[];
  toolUsePolicy: string[];
  whenToUse: string[];
};

export type StageAgentArtifactInstruction = {
  artifact: string;
  workflowIds?: string[];
  expectedShape: string[];
  proposalType: ProposedAction["type"];
  targetSections: string[];
};

export type StageAgentSectionRule = {
  rules: string[];
  sectionId: string;
};

export type AgentRoutingDecision = {
  agentRole: StageAgentRole;
  confidence: number;
  handoffReason: string;
  matchedSignals: string[];
  skillId: string;
  stageKey: StageKey;
};

export type AgentSourceMetadata = {
  agentRole: StageAgentRole;
  handoffReason?: string;
  skillId: string;
  stageKey: StageKey;
};

export type WebhookDecision =
  | "ignored"
  | "proposal_created"
  | "auto_executed"
  | "auto_executed_and_proposal_created";

export type WebhookEventStatus = "received" | "ignored" | "processed" | "duplicate" | "failed";

export type WebhookSourceMetadata = {
  autoExecuted?: string[];
  comment?: string;
  eventId: string;
  eventType: string;
  reason?: string;
  source: "ado";
  workItemId?: string;
  workItemState?: string;
  workItemTitle?: string;
  workItemType?: string;
  workItemUrl?: string;
};

export type EventContext =
  | "project_intake"
  | "document_intake"
  | "backlog_derivation"
  | "architecture_governance"
  | "qa_governance"
  | "external_item_update";

export type ProjectIntakeEvent = {
  adoOrgUrl?: string;
  adoProjectId?: string;
  adoProjectName: string;
  adoProjectRestUrl?: string;
  adoProjectWebUrl?: string;
  createdAt: string;
  createdBy?: string;
  eventId: string;
};

export type DocumentIntakeEvent = {
  documentType: "BRS" | "FRS" | "HLA" | "QA" | "API Contracts" | "Evidence" | "Unknown";
  extractionStatus: "pending" | "not-required";
  sourceLocation?: string;
  sourceName: string;
  uploadId?: string;
};

export type DerivedWorkItemPlanItem = {
  description?: string;
  existingAdoId?: string;
  parentTemporaryId?: string;
  publishStatus: "new" | "existing";
  tags: string[];
  temporaryId: string;
  title: string;
  type: "Epic" | "Feature" | "User Story" | "Test Case" | "Bug" | string;
};

export type DerivedWorkItemPlan = {
  createdAt: string;
  hierarchy: string;
  publishStatus: "proposed" | "approved" | "published";
  source: "workbench";
  skippedExisting: DerivedWorkItemPlanItem[];
  workItems: DerivedWorkItemPlanItem[];
};

export type WebhookEvent = {
  actionsCreated: number;
  autoExecuted: number;
  createdAt: string;
  decision?: WebhookDecision;
  dedupeKey: string;
  eventId: string;
  eventType: string;
  id: string;
  normalized: Record<string, unknown>;
  processedAt?: string;
  projectId: string;
  reason?: string;
  source: "ado";
  status: WebhookEventStatus;
  workItemId?: string;
};

export type WorkflowExecution = {
  action: string;
  details?: Record<string, unknown>;
  status: "executed" | "skipped" | "proposed";
  targetId?: string;
  targetType?: string;
};

export type ChatContext = {
  templateDraftRequested?: boolean;
  templateSectionIds?: string[];
  activeStage: StageKey;
  agentRouting?: AgentRoutingDecision;
  agentSkill?: StageAgentSkill;
  attachedUploadIds?: string[];
  clarificationActionId?: string;
  clarificationAnswer?: {
    actionId: string;
    answer: string;
    originalPrompt: string;
    questions: string[];
    requiredEvidence: string[];
  };
  currentDocumentId?: string;
  currentRole?: string;
  currentTestCaseId?: string;
  currentQaTab?: string;
  currentArchitectureView?: string;
  interviewMode?: boolean;
  interviewProgress?: StageInterviewProgress;
  opco: typeof DEFAULT_OPCO;
  pendingProposal?: PendingProposalContext;
  // A draft proposal already awaiting human Apply/Reject for the selected
  // section. Guards the assistant against re-asking clarifying questions for
  // work that is simply waiting on review.
  pendingSectionDraft?: { actionId: string; title: string; type: ProposedAction["type"] };
  selectedSectionId?: string;
  projectId?: string;
  role?: string;
  adoProjectReference?: string;
  summary?: Record<string, unknown>;
};
