import {
  type CSSProperties,
  type ChangeEvent,
  type ClipboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Boxes,
  BriefcaseBusiness,
  Bug,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  ChevronDown,
  Clock3,
  Columns3,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FlaskConical,
  GitBranch,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Layers3,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Library,
  Link2,
  LoaderCircle,
  MessageSquareText,
  Moon,
  Network,
  Paperclip,
  PenLine,
  Plus,
  PlugZap,
  Radar,
  RefreshCcw,
  Route,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import ApiContractWorkbench from "./ApiContractWorkbench";
import ChangeWorkspace, { type ChangeProposal } from "./ChangeWorkspace";

import AgentSkillDialog, { type AgentSkill, type AgentSkillDraft } from "./AgentSkillDialog";
import {
  buildBmadPrompt,
  extractBmadSourceFromPrompt,
  listBmadContributions,
  type BmadContribution,
  type BmadSourceMetadata,
} from "./bmadCatalog";
import QaWorkbench from "./QaWorkbench";
import ArchitectureViews from "./ArchitectureViews";
import SectionVisualToolbar from "./SectionVisualToolbar";
import { navigateTabs } from "./tab-navigation";
import RequirementsWorkbench from "./RequirementsWorkbench";
import TraceabilityWorkbench from "./TraceabilityWorkbench";
import HarnessConversation from "./HarnessConversation";
import ProjectChat from "./ProjectChat";
import HarnessWorkbench, { workflowForDocument, type HarnessLaunch } from "./HarnessWorkbench";
import type { TraceMap as TraceabilityMap, TraceTarget } from "../shared/traceability";
import RecordDialog from "./RecordDialog";
import StandardsPolicyEditor from "./StandardsPolicyEditor";
import SectionContentEditor, { type SaveState } from "./SectionContentEditor";
import { TemplateLibrary, TemplateControl } from "./TemplateWorkbench";
import {
  defaultStageForRole,
  hasStageCapability,
  hasDocumentCapability,
  roleTaskLabel,
  WORKBENCH_ROLES,
} from "../shared/role-capabilities";

const changeWorkspaceEnabled = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env.VITE_CHANGE_WORKSPACE === "true";

type StageKey = "standards" | "business" | "hla" | "quality";
type WorkspaceMode = "pilot" | "project-chat" | "assistant" | "document" | "ado" | "actions" | "home" | "references" | "monitors" | "settings" | "skills" | "traceability";
type SectionStatus = "Draft" | "AI-generated" | "Reviewed" | "Approved";
type QualityState = "pass" | "warn" | "open";
type ThemeMode = "light" | "dark";
type SectionVisualKind = "image" | "mermaid" | "plantuml";
type SectionVisualPlacement = "before-section" | "after-paragraph" | "after-section";
type SectionVisualRenderStatus = "not-required" | "render-required" | "rendering" | "rendered" | "failed";
type SectionVisualAdoSyncStatus = "not posted" | "posted" | "post failed";

type AssistantSource = "model" | "fallback";

type AgentSkillValidation = {
  findings: Array<{ file: string; level: "error" | "warning"; message: string }>;
  valid: boolean;
};

function parseCommaSeparated(value: string) {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function groupAgentSkills(skills: AgentSkill[]) {
  const groups = new Map<string, AgentSkill[]>();
  for (const skill of skills) {
    const list = groups.get(skill.domain) ?? [];
    list.push(skill);
    groups.set(skill.domain, list);
  }
  const preferredOrder = ["standards", "business", "backlog", "hla", "testing", "qa", "quality", "shared"];
  return [...groups.entries()].sort(([left], [right]) => {
    const leftIndex = preferredOrder.indexOf(left);
    const rightIndex = preferredOrder.indexOf(right);
    if (leftIndex >= 0 || rightIndex >= 0) {
      return (leftIndex < 0 ? preferredOrder.length : leftIndex) - (rightIndex < 0 ? preferredOrder.length : rightIndex);
    }
    return left.localeCompare(right);
  });
}

function formatSkillDomain(domain: string) {
  const labels: Record<string, string> = {
    backlog: "Backlog and Delivery Planning",
    business: "Business Analysis",
    hla: "Architecture",
    qa: "Independent Quality Assurance",
    quality: "Quality Methods and Governance",
    shared: "Shared Governance",
    standards: "Standards",
    testing: "Cross-cutting Testing",
  };
  return labels[domain] ?? domain.replace(/-/g, " ").replace(/\b\w/g, (value) => value.toUpperCase());
}

type AgentRun = {
  agentRole?: string;
  createdAt: string;
  id: string;
  model?: string;
  runtime?: string;
  skillId?: string;
  status: string;
  trace?: { delegated?: boolean; okfSkillDigests?: Record<string, string>; okfSkillIds?: string[]; subagentPaths?: string[]; toolCalls?: number };
};

type ProcessKind =
  | "chat_streaming"
  | "uploading"
  | "indexing_document"
  | "extracting_document"
  | "creating_proposal"
  | "rendering_diagram"
  | "applying_action"
  | "syncing_ado"
  | "waiting_for_human"
  | "error";
type ProcessStatus = "running" | "waiting" | "success" | "error";
type ProcessStep = {
  label: string;
  status: "done" | "active" | "pending" | "error";
};
type ProcessResult = {
  at: string;
  detail: string;
  id: string;
  kind: ProcessKind;
  label: string;
  status: "success" | "error";
};
type ActiveProcess = {
  detail: string;
  id: string;
  kind: ProcessKind;
  label: string;
  next?: string;
  progress?: number;
  status: ProcessStatus;
  steps: ProcessStep[];
};
type StageJourneyStatus = "Not started" | "In progress" | "Ready for review" | "Blocked" | "Approved";
const READINESS_STATUS_LABELS: Record<
  "not_started" | "in_progress" | "blocked" | "ready_for_review" | "approved",
  StageJourneyStatus
> = {
  approved: "Approved",
  blocked: "Blocked",
  in_progress: "In progress",
  not_started: "Not started",
  ready_for_review: "Ready for review",
};
type ReplyContext =
  | {
      actionId?: string;
      documentId: string;
      fieldId?: string;
      kind: "clarification" | "interview_field";
      label: string;
      question?: string;
      sectionId: string;
      stageKey: StageKey;
      suggestions?: string[];
    }
  | { kind: "normal"; label?: string };

type AgentStepView = {
  detail?: string;
  label: string;
  name: string;
  ordinal: number;
  status: "ok" | "error";
};

const GLOBAL_STANDARDS_PROJECT_ID = "global-standards";

type InboxActionItem = ProposedAction & { projectName?: string };

type BrsCompleteness = {
  complete: boolean;
  criticalGaps: number;
  gaps: Array<{ hint: string; sectionId: string; sectionTitle: string; severity: "critical" | "recommended" }>;
};

type BrsFrsCoverage = {
  coverage: Array<{ brId: string; coveredBy: string[]; excerpt: string; status: "covered" | "uncovered" }>;
  note?: string;
  totalBrs: number;
  uncovered: string[];
};

type MonitorFinding = {
  detail?: string;
  documentId?: string;
  key: string;
  projectId: string;
  sectionId?: string;
  severity: "info" | "warning" | "critical";
  stageKey?: string;
  suggestedPrompt?: string;
  title: string;
  type: string;
};

type StageReadinessBlocker = {
  documentId?: string;
  kind: string;
  message: string;
  sectionId?: string;
  severity: "info" | "warning" | "critical";
};

type StageReadiness = {
  approvedSectionCount: number;
  blockers: StageReadinessBlocker[];
  clarificationPending: boolean;
  pendingActionCount: number;
  sectionCount: number;
  sectionsWithContentCount: number;
  stageKey: StageKey;
  status: "not_started" | "in_progress" | "blocked" | "ready_for_review" | "approved";
};

type ProjectReadiness = {
  generatedAt: string;
  projectId: string;
  stages: Record<StageKey, StageReadiness>;
};

type WorkQueueTask = {
  detail: string;
  documentId?: string;
  id: string;
  kind: "start" | "clarification" | "proposal" | "readiness" | "monitor" | "review";
  sectionId?: string;
  severity: "critical" | "warning" | "info";
  stageKey: StageKey;
  title: string;
};

type ProjectWorkQueue = {
  generatedAt: string;
  projectId: string;
  role: string;
  summary: { blocked: number; pending: number; review: number };
  tasks: WorkQueueTask[];
};

type WorkbenchLiveEvent = {
  at?: string;
  data?: { action?: ProposedAction; finding?: MonitorFinding };
  projectId?: string;
  type?:
    | "action.created"
    | "action.updated"
    | "webhook.received"
    | "audit.created"
    | "monitor.finding"
    | string;
};

type ChatMessage = {
  id: number | string;
  role: "assistant" | "user";
  text: string;
  attachments?: string[];
  source?: AssistantSource;
  steps?: AgentStepView[];
};

type UploadedDocument = {
  id: string;
  indexingStatus?: string;
  name: string;
  size: string;
  type: string;
  uploadId?: string;
};

type StageInterviewEvidenceType =
  | "standard"
  | "requirement"
  | "acceptance_criteria"
  | "architecture_decision"
  | "risk"
  | "api_contract"
  | "test_evidence"
  | "approval_evidence";

type StageInterviewField = {
  documentId: string;
  evidenceType: StageInterviewEvidenceType;
  fieldId: string;
  label: string;
  question: string;
  required: boolean;
  sectionId: string;
  stageKey: StageKey;
};

type StageInterviewAnswer = {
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

type StageInterviewReusedAnswer = StageInterviewAnswer & {
  reuseReason: string;
  sourceFieldId: string;
  sourceSectionId: string;
  sourceSectionTitle?: string;
  targetFieldId: string;
};

type StageInterviewFieldProgress = StageInterviewField & {
  answer?: StageInterviewAnswer;
  answered: boolean;
  effectiveAnswered?: boolean;
  reusedAnswer?: StageInterviewReusedAnswer;
};

type StageInterviewProgress = {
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

type StandardsDocumentCategory = "templates" | "patterns";

type StandardsDocument = {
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

type ProposedAction = {
  appliedAt?: string;
  createdAt?: string;
  id: string;
  payload: {
    harnessSource?: import("../shared/harness").HarnessProposalSource;
    artifactChangeSet?: import("../shared/harness").ArtifactChangeSet;
    templateSource?: { templateVersionId: string; templateId: string; version: string; checksum: string };
    assistantMessage?: string;
    body?: string[];
    autoApplied?: { at: string; initiatedByRole?: string };
    citations?: string[];
    comment?: string;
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
    policy?: {
      contentClass: string;
      disposition: "auto_apply" | "propose" | "block";
      reason: string;
    };
    revert?: { previousBody: string[]; previousStatus: SectionStatus };
    reverted?: { at: string; byRole?: string };
    commentInteraction?: {
      generatedActionId?: string;
      status: "waiting_for_human" | "triaged";
      triagedAt?: string;
      triagedByRole?: string;
    };
    documentDraft?: string[];
    expectedRevision?: number;
    documentId?: string;
    documentReady?: boolean;
    documentReadyBlockers?: string[];
    derivedWorkItemPlan?: {
      createdAt: string;
      hierarchy: string;
      publishStatus: "proposed" | "approved" | "published";
      skippedExisting: Array<{ title: string; type: string }>;
      source: "workbench";
      workItems: Array<{ title: string; type: string }>;
    };
    documentIntake?: {
      documentType: string;
      extractionStatus: string;
      sourceName: string;
      uploadId?: string;
    };
    eventContext?:
      | "project_intake"
      | "document_intake"
      | "backlog_derivation"
      | "architecture_governance"
      | "qa_governance"
      | "external_item_update";
    interviewSource?: {
      answerIds: string[];
      answeredFieldIds: string[];
      readyAt: string;
      reusedAnswerIds?: string[];
    };
    paragraph?: string;
    bddDrafts?: BddDraft[];
    previewMode?: "replace" | "append" | "rewrite" | "create" | "update";
    sectionId?: string;
    sectionTitle?: string;
    sourceReferences?: ReferenceMaterial[];
    status?: SectionStatus;
    targetDocumentId?: string;
    targetSectionId?: string;
    targetScenarioId?: string;
    targetTestCaseId?: string;
    webhookSource?: {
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
    visualDrafts?: SectionVisualDraft[];
    bmadSource?: BmadSourceMetadata;
    agentSource?: {
      agentRole: string;
      handoffReason?: string;
      skillId: string;
      stageKey: StageKey;
    };
  };
  projectId?: string;
  rationale: string;
  sessionId?: string;
  status: "pending" | "applied" | "rejected";
  title: string;
  type: string;
};

type BddDraft = {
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

type SectionVisualDraft = {
  altText?: string;
  kind: SectionVisualKind;
  paragraphIndex?: number;
  placement?: SectionVisualPlacement;
  sourceText?: string;
  title?: string;
  uploadId?: string;
};

type SectionVisual = {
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

type ReferenceMaterial = {
  accessLevel: "public" | "member" | "internal";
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

type SectionReference = {
  created_at?: string;
  document_id?: string;
  id: string;
  reference_id?: string;
  section_id?: string;
  source?: string;
  title?: string;
  type?: string;
  url?: string;
};

type SectionVersion = {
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

type RailTab = "Gate" | "Traceability" | "References" | "ADO" | "Actions" | "Activity";
type CommandAction = {
  capability?: "author" | "approve" | "publish" | "review";
  description: string;
  id: string;
  label: string;
  run: () => void;
};

const railTabs: RailTab[] = ["Gate", "Traceability", "References", "ADO", "Actions", "Activity"];

const uiPreferenceKeys = {
  activeProjectId: "workbench.activeProjectId",
  adoPanelCollapsed: "workbench.adoPanelCollapsed",
  focusMode: "workbench.focusMode",
  leftPanelCollapsed: "workbench.leftPanelCollapsed",
  railActiveTab: "workbench.railActiveTab",
  readinessCollapsed: "workbench.readinessCollapsed",
  rightRailCollapsed: "workbench.rightRailCollapsed",
} as const;

type SectionSyncMetadata = {
  approvedRevision?: number;
  adoPageId?: string;
  adoPageRestUrl?: string;
  adoPageWebUrl?: string;
  adoWikiPagePath?: string;
  approvedAt?: string;
  approvedBy?: string;
  etag?: string;
  lastPushedAt?: string;
  remoteUrl?: string;
  syncStatus: "not posted" | "posted" | "post failed" | "remote updated" | "local changes";
};

type AdoRemoteRef = {
  adoId?: string;
  etag?: string;
  kind:
    | "project"
    | "wiki"
    | "wiki_page"
    | "work_item"
    | "test_plan"
    | "test_suite"
    | "test_case"
    | "test_run"
    | "bug"
    | "wiki_attachment"
    | "work_item_attachment";
  lastSyncedAt?: string;
  localId?: string;
  localType?: string;
  name?: string;
  path?: string;
  restUrl?: string;
  status?: string;
  webUrl?: string;
};

type AdoRemoteRefs = {
  bugs?: AdoRemoteRef[];
  project?: AdoRemoteRef;
  sectionPublish?: AdoRemoteRef;
  testCases?: AdoRemoteRef[];
  testPlans?: AdoRemoteRef[];
  testRuns?: AdoRemoteRef[];
  testSuites?: AdoRemoteRef[];
  visualAttachments?: AdoRemoteRef[];
  wiki?: AdoRemoteRef;
  wikiPages?: AdoRemoteRef[];
  workItems?: AdoRemoteRef[];
};

type AdoProjectSearchResult = {
  description?: string;
  id?: string;
  name: string;
  restUrl?: string;
  state?: string;
  visibility?: string;
  webUrl?: string;
};

type AdoSyncStatus =
  | "unlinked"
  | "linked existing"
  | "create-ready"
  | "creating"
  | "sync conflict"
  | "synced"
  | "error";

type AdoImportedSection = {
  body: string[];
  title: string;
};

type AdoImportedDraft = {
  content?: string;
  documentId: string;
  pagePath: string;
  remoteUrl?: string;
  sections: AdoImportedSection[];
};

type AdoPreview = {
  boardMapping?: {
    epic: string;
    features: string[];
    userStories: string[];
  };
  processName: string;
  projectName: string;
  wikiName: string;
  wikiPages: Array<{ path: string; title: string }>;
};

type AdoPublishResult = {
  board?: {
    created?: Array<{ id?: number; title: string; type: string; webUrl?: string }>;
    mapping?: { workItems?: Array<{ title: string; type: string }> };
  };
  remoteRefs?: AdoRemoteRefs;
  status?: string;
  syncedAt?: string;
  testPlans?: {
    createdCases?: Array<{ id?: number; title: string; webUrl?: string }>;
    plan?: { id?: number | string; name?: string; webUrl?: string };
    suites?: Array<{ id?: number | string; name?: string; webUrl?: string }>;
  };
  wiki?: {
    pushedPages?: Array<{ pagePath: string; remoteUrl?: string; status: string; title: string }>;
  };
};

type LocalProject = {
  ado_org_url?: string;
  ado_project_id?: string;
  ado_project_name?: string;
  ado_project_reference?: string;
  ado_project_rest_url?: string;
  ado_project_web_url?: string;
  created_at?: string;
  current_role?: string;
  id: string;
  last_ado_sync_at?: string;
  name: string;
  sync_status?: string;
  wiki_name?: string;
  updated_at?: string;
  wiki_web_url?: string;
};

type WorkbenchSnapshot = {
  documents?: DocumentConfig[];
  governedActions?: ProposedAction[];
  interviewProgress?: StageInterviewProgress[];
  pendingActions?: ProposedAction[];
  project?: LocalProject;
  referenceMaterials?: ReferenceMaterial[];
  remoteRefs?: AdoRemoteRefs;
  sectionReferences?: SectionReference[];
  sectionVersions?: SectionVersion[];
  standardsDocuments?: StandardsDocument[];
  traceabilityMap?: TraceabilityMap;
};

type Section = {
  id: string;
  revision?: number;
  title: string;
  status: SectionStatus;
  body: string[];
  badges: string[];
  sync?: SectionSyncMetadata;
  visuals?: SectionVisual[];
};

type QualityCheck = {
  label: string;
  state: QualityState;
};

type DocumentConfig = {
  id: string;
  title: string;
  type: string;
  stageKey?: StageKey;
  owner: string;
  approver: string;
  gate: string;
  summary: string;
  icon: LucideIcon;
  sections: Section[];
  traceability: string[];
  approvals: string[];
  comments: string[];
  qualityChecks: QualityCheck[];
};

type StageConfig = {
  key: StageKey;
  eyebrow: string;
  title: string;
  owner: string;
  assistantRole: string;
  gate: string;
  icon: LucideIcon;
  questions: string[];
  focus: string[];
};

const stages: StageConfig[] = [
  {
    key: "standards",
    eyebrow: "Stage 1",
    title: "Standards Setup",
    owner: "Admin",
    assistantRole:
      "Defines reusable patterns, templates, quality rules, gates, approval flows, and reference frameworks.",
    gate: "Standards baseline",
    icon: Settings2,
    questions: [
      "Which reference frameworks are mandatory for MTN Zambia?",
      "What quality checks must block BRS, FRS, and HLA approval?",
      "Which approval sequence should govern business, FA, and architecture sign-off?",
    ],
    focus: [
      "Templates",
      "Patterns",
      "Governance gates",
      "Quality rules",
      "Reference frameworks",
      "Architecture views",
    ],
  },
  {
    key: "business",
    eyebrow: "Stage 2",
    title: "Business Requirements",
    owner: "Business Owner / FA",
    assistantRole:
      "Elicits BRS and FRS content, maps requirements to eTOM, references SID concepts, and prepares approval-ready requirements.",
    gate: "BRS / FRS approval",
    icon: BriefcaseBusiness,
    questions: [
      "Which eTOM process area does this requirement belong to?",
      "Is this a new capability, enhancement, regulatory change, or operational improvement?",
      "Which business rule, acceptance criterion, and risk should trace to this requirement?",
    ],
    focus: [
      "BRS",
      "FRS",
      "Use cases",
      "Acceptance criteria",
      "API contracts",
      "eTOM mapping",
      "SID references",
    ],
  },
  {
    key: "hla",
    eyebrow: "Stage 3",
    title: "High-Level Architecture",
    owner: "Architect",
    assistantRole:
      "Generates TOGAF-style as-is, transition, and target views across business, information, application, and integration architecture.",
    gate: "Architecture approval",
    icon: Layers3,
    questions: [
      "Should this requirement affect business, information, application, or technology architecture?",
      "What is the current as-is constraint and the intended target state?",
      "Which ADR, risk, dependency, or integration contract should this decision trace to?",
    ],
    focus: [
      "Architecture context",
      "As-is views",
      "Transition views",
      "Target views",
      "ADRs",
      "Risks and dependencies",
    ],
  },
  {
    key: "quality",
    eyebrow: "Stage 4",
    title: "Quality Engineering",
    owner: "QA Lead",
    assistantRole:
      "Owns test strategy, requirement-to-test traceability, generated test cases, regression coverage, evidence, defects, and QA sign-off.",
    gate: "QA strategy review",
    icon: FlaskConical,
    questions: [
      "Which requirements still lack test coverage or evidence?",
      "Which scenarios should be automated, regression-tested, or UAT-owned?",
      "Which defects, missed scenarios, or escaped issues should feed back into requirements?",
    ],
    focus: [
      "Quality strategy",
      "Test cases",
      "Coverage matrix",
      "Regression suite",
      "Test data",
      "Defects and retest",
      "ADO Test Plans",
    ],
  },
];

const documentsByStage: Record<StageKey, DocumentConfig[]> = {
  standards: [
    {
      id: "standards-os",
      title: "Architecture Operating System",
      type: "Standards",
      owner: "Admin",
      approver: "Architecture Governance",
      gate: "Standards baseline",
      summary:
        "Reusable standards, templates, gates, patterns, and reference frameworks that downstream stages must consume.",
      icon: Library,
      sections: [
        {
          id: "standards-library",
          title: "Standards Library",
          status: "Reviewed",
          badges: ["TOGAF", "eTOM", "SID", "Open APIs"],
          body: [
            "TOGAF is the governing architecture method for viewpoints, decisions, and approval packs.",
            "eTOM is the required process alignment catalogue for business and functional requirements.",
            "SID is the information model reference for business entities, ownership, and canonical data contracts.",
          ],
        },
        {
          id: "templates",
          title: "Document Templates",
          status: "AI-generated",
          badges: ["BRS", "FRS", "HLA"],
          body: [
            "The BRS, FRS, and HLA templates are versioned and published as controlled document structures.",
            "Each template section stores owner, approval role, traceability expectations, and mandatory quality checks.",
          ],
        },
        {
          id: "patterns",
          title: "Reusable Patterns",
          status: "Draft",
          badges: ["Login", "Payment", "Catalogue", "Notification"],
          body: [
            "Solution patterns define reusable guidance for common journeys and architecture decisions.",
            "Pattern usage can be linked to requirements, architecture views, and ADRs for audit reuse.",
          ],
        },
        {
          id: "gates",
          title: "Governance Gates",
          status: "Reviewed",
          badges: ["BRS gate", "FRS gate", "HLA gate"],
          body: [
            "Approval gates enforce minimum content quality before a human approver can sign off.",
            "The default sequence is Business Lead, FA Lead, then Architecture Lead.",
          ],
        },
        {
          id: "rules",
          title: "Quality Rules",
          status: "AI-generated",
          badges: ["Mandatory mapping", "Acceptance criteria", "Risks"],
          body: [
            "BRS approval requires objectives, scope, business requirements, eTOM mapping, and business risks.",
            "FRS approval requires functional requirements, use cases, acceptance criteria, and traceability.",
            "HLA approval requires as-is, transition, target, architecture views, ADRs, risks, and dependencies.",
          ],
        },
        {
          id: "views",
          title: "Architecture Views",
          status: "Reviewed",
          badges: ["Business", "Information", "Application", "Integration"],
          body: [
            "Release one prioritizes Business Architecture, Information Architecture, Application Architecture, and Integration Architecture.",
            "Security, Technology, Deployment, and Operations views are configured for later increment expansion.",
          ],
        },
      ],
      traceability: [
        "Quality Rule -> Approval Gate",
        "Template -> Document Section",
        "Pattern -> ADR",
        "Reference Framework -> Mapping Rule",
      ],
      approvals: [
        "Admin: draft owner",
        "Architecture Governance: baseline approval",
        "Delivery Leads: consumer acknowledgement",
      ],
      comments: [
        "Confirm whether Security Architecture should be mandatory in MVP or optional.",
        "Add Zambia-specific API governance criteria before publishing.",
      ],
      qualityChecks: [
        { label: "BRS, FRS, and HLA templates configured", state: "pass" },
        { label: "Mandatory eTOM and SID rules attached", state: "pass" },
        { label: "Pattern catalogue has owner and review cadence", state: "warn" },
        { label: "Export targets mapped to downstream tools", state: "open" },
      ],
    },
  ],
  business: [
    {
      id: "brs",
      title: "Business Requirements Specification",
      type: "BRS",
      owner: "Business Owner or FA",
      approver: "Business Lead",
      gate: "BRS approval",
      summary:
        "Business-owned requirements document with objectives, process alignment, business rules, risks, and success measures.",
      icon: FileText,
      sections: [
        {
          id: "exec-summary",
          title: "Executive Summary",
          status: "AI-generated",
          badges: ["Business case", "Outcome"],
          body: [
            "The initiative improves digital customer self-service by aligning business journeys, information concepts, and approval controls before architecture elaboration.",
          ],
        },
        {
          id: "problem",
          title: "Business Problem / Opportunity",
          status: "Draft",
          badges: ["Opportunity", "Operational improvement"],
          body: [
            "Customers currently rely on fragmented support and product information journeys, increasing handling time and reducing consistency across channels.",
          ],
        },
        {
          id: "objectives",
          title: "Business Objectives",
          status: "Reviewed",
          badges: ["KPI", "Success measure"],
          body: [
            "Reduce assisted-channel dependency, improve fulfilment accuracy, and create auditable requirement-to-architecture traceability.",
          ],
        },
        {
          id: "scope",
          title: "Scope and Out of Scope",
          status: "AI-generated",
          badges: ["Scope", "Boundary"],
          body: [
            "In scope: customer balance enquiry, bundle purchase, support-ticket initiation, and business process mapping.",
            "Out of scope: full deployment automation and detailed low-level implementation design.",
          ],
        },
        {
          id: "stakeholders",
          title: "Stakeholders",
          status: "Draft",
          badges: ["Business Lead", "FA Lead", "Architect"],
          body: [
            "Primary stakeholders include business owner, functional analyst, business lead, architecture lead, operations representative, and security reviewer.",
          ],
        },
        {
          id: "asis-process",
          title: "Current Business Process / As-Is",
          status: "Draft",
          badges: ["Baseline", "eTOM"],
          body: [
            "Customer requests are fulfilled through a mix of digital channels, call centre activities, and Zambia-specific fulfilment processes.",
          ],
        },
        {
          id: "target-process",
          title: "Target Business Process",
          status: "AI-generated",
          badges: ["Target", "Capability"],
          body: [
            "Target journeys provide assisted and unassisted channels with consistent product, order, balance, and trouble-ticket information.",
          ],
        },
        {
          id: "requirements",
          title: "Business Requirements",
          status: "Reviewed",
          badges: ["REQ-001", "REQ-002", "REQ-003"],
          body: [
            "REQ-001: Customers must be able to check balance information through approved digital channels.",
            "REQ-002: Customers must be able to buy an eligible bundle with clear order confirmation.",
            "REQ-003: Customers must be able to log a support ticket and receive a reference number.",
          ],
        },
        {
          id: "etom",
          title: "eTOM Process Mapping",
          status: "AI-generated",
          badges: ["Customer Interface", "Selling", "Problem Handling"],
          body: [
            "Balance enquiry maps to Customer Interface Management and Customer Information Management.",
            "Bundle purchase maps to Selling and Order Handling.",
            "Support ticket creation maps to Problem Handling and Customer QoS/SLA Management.",
          ],
        },
        {
          id: "business-rules",
          title: "Business Rules",
          status: "Draft",
          badges: ["Eligibility", "Consent", "SLA"],
          body: [
            "Eligibility, consent, fraud, fulfilment, and SLA rules must be explicit and linked to functional requirements.",
          ],
        },
        {
          id: "risks",
          title: "Risks and Dependencies",
          status: "AI-generated",
          badges: ["Dependency", "Risk"],
          body: [
            "Key risks include incomplete product eligibility rules, inconsistent customer identifiers, and unclear ownership of cross-channel failures.",
          ],
        },
        {
          id: "approval",
          title: "Approval Section",
          status: "Draft",
          badges: ["Business Lead"],
          body: [
            "Business Lead approval is blocked until objectives, scope, requirements, eTOM mapping, and risks are reviewed.",
          ],
        },
      ],
      traceability: [
        "REQ-001 -> eTOM Customer Information Management",
        "REQ-002 -> eTOM Selling / Order Handling",
        "REQ-003 -> eTOM Problem Handling",
        "BRS scope -> HLA business view",
      ],
      approvals: [
        "Business Owner / FA: author",
        "Business Lead: approver",
        "FA Lead: downstream reviewer",
      ],
      comments: [
        "Confirm whether bundle purchase includes prepaid, postpaid, or both.",
        "Business rules need explicit eligibility source system.",
      ],
      qualityChecks: [
        { label: "Objectives and scope populated", state: "pass" },
        { label: "Business requirements have unique identifiers", state: "pass" },
        { label: "All requirements mapped to eTOM", state: "warn" },
        { label: "Risks and dependencies reviewed", state: "open" },
      ],
    },
    {
      id: "frs",
      title: "Functional Requirements Specification",
      type: "FRS",
      owner: "Functional Analyst",
      approver: "FA Lead",
      gate: "FRS approval",
      summary:
        "Functional analyst-owned elaboration of journeys, use cases, acceptance criteria, SID references, integrations, and traceability.",
      icon: ClipboardList,
      sections: [
        {
          id: "overview",
          title: "Functional Overview",
          status: "AI-generated",
          badges: ["Functional scope", "Journey"],
          body: [
            "The solution supports customer balance enquiry, bundle purchase, and support-ticket initiation across approved channels.",
          ],
        },
        {
          id: "actors",
          title: "Actors and Personas",
          status: "Draft",
          badges: ["Customer", "Agent", "Operations"],
          body: [
            "Primary actors include customer, assisted-channel agent, fulfilment service, support analyst, and operations reviewer.",
          ],
        },
        {
          id: "journeys",
          title: "User Journeys",
          status: "AI-generated",
          badges: ["Balance", "Bundle", "Ticket"],
          body: [
            "Journey maps capture trigger, preconditions, main flow, alternate flows, exceptions, and measurable outcomes.",
          ],
        },
        {
          id: "use-cases",
          title: "Use Cases",
          status: "Reviewed",
          badges: ["UC-001", "UC-002", "UC-003"],
          body: [
            "UC-001: View balance.",
            "UC-002: Buy bundle.",
            "UC-003: Log support ticket.",
          ],
        },
        {
          id: "functional-reqs",
          title: "Functional Requirements",
          status: "AI-generated",
          badges: ["FR-001", "FR-002", "FR-003"],
          body: [
            "FR-001: The channel must retrieve and display customer balance details.",
            "FR-002: The channel must submit a bundle order and return fulfilment status.",
            "FR-003: The channel must create a trouble ticket and show the customer reference.",
          ],
        },
        {
          id: "nfrs",
          title: "Non-Functional Requirement References",
          status: "Draft",
          badges: ["Availability", "Security", "Latency"],
          body: [
            "Non-functional references cover availability, response time, identity, data protection, auditability, and operational support.",
          ],
        },
        {
          id: "sid",
          title: "Data / Information Requirements Using SID",
          status: "AI-generated",
          badges: ["Customer", "Product Offering", "Customer Order"],
          body: [
            "Customer aligns to SID Customer / Party.",
            "Bundle aligns to Product Offering.",
            "Purchase aligns to Customer Order.",
            "Support ticket aligns to Trouble Ticket / Customer Problem.",
          ],
        },
        {
          id: "integration",
          title: "Integration Requirements",
          status: "Draft",
          badges: ["TMF APIs", "MADAPI", "Apigee"],
          body: [
            "Integration requirements identify API providers, request contracts, event needs, error handling, and SLA expectations.",
          ],
        },
        {
          id: "acceptance",
          title: "Acceptance Criteria",
          status: "Reviewed",
          badges: ["Given / When / Then"],
          body: [
            "Each functional requirement must have acceptance criteria that can generate backlog items and test cases.",
          ],
        },
        {
          id: "matrix",
          title: "Traceability Matrix",
          status: "AI-generated",
          badges: ["BRS", "FRS", "HLA", "Tests"],
          body: [
            "The traceability matrix links BRS requirements, functional requirements, SID concepts, architecture views, backlog items, and test cases.",
          ],
        },
        {
          id: "frs-approval",
          title: "Approval Section",
          status: "Draft",
          badges: ["FA Lead"],
          body: [
            "FA Lead approval is blocked until use cases, acceptance criteria, SID references, and traceability are reviewed.",
          ],
        },
      ],
      traceability: [
        "FR-001 -> SID Customer / Account information",
        "FR-002 -> SID Product Offering / Customer Order",
        "FR-003 -> SID Trouble Ticket / Customer Problem",
        "Acceptance criteria -> Test cases",
      ],
      approvals: [
        "Functional Analyst: author",
        "FA Lead: approver",
        "Architecture Lead: downstream reviewer",
      ],
      comments: [
        "Clarify whether balance includes airtime, data, credit, and loyalty balances.",
        "Add error response expectations for failed bundle fulfilment.",
      ],
      qualityChecks: [
        { label: "Use cases and functional requirements linked", state: "pass" },
        { label: "Acceptance criteria captured", state: "pass" },
        { label: "SID references approved by human reviewer", state: "warn" },
        { label: "Integration contracts complete", state: "open" },
      ],
    },
    {
      id: "api-contracts",
      title: "API Contract Testing Workbench",
      type: "API Contracts",
      owner: "Functional Analyst",
      approver: "FA Lead / Business Lead",
      gate: "FRS contract approval",
      summary:
        "FA-owned contract testing workspace for OpenAPI parity, preprod/prod curl execution, JSON fixtures, and risk evidence.",
      icon: Network,
      sections: [
        {
          id: "api-contract-library",
          title: "API Contract Library",
          status: "AI-generated",
          badges: ["OpenAPI", "Curl", "Preprod", "Prod"],
          body: [
            "Each API contract stores preprod and prod OpenAPI definitions, environment curls, linked requirements, and acceptance criteria.",
          ],
        },
        {
          id: "api-test-data",
          title: "JSON Test Data",
          status: "AI-generated",
          badges: ["200", "201", "400", "401"],
          body: [
            "Default JSON fixtures cover 200 success, 201 created, 400 validation/business error, and 401 unauthorized outcomes.",
          ],
        },
        {
          id: "api-risk-gate",
          title: "Contract Risk Gate",
          status: "Draft",
          badges: ["Blocked", "Evidence", "Business risk"],
          body: [
            "Preprod/prod contract mismatches block FRS approval until business risk evidence is uploaded and accepted.",
          ],
        },
      ],
      traceability: [
        "API contract -> Functional requirement",
        "JSON fixture -> Acceptance criteria",
        "Curl run -> Test case evidence",
        "Contract mismatch -> Business risk acceptance",
      ],
      approvals: [
        "Functional Analyst: contract and test data owner",
        "FA Lead: test evidence approver",
        "Business Lead: mismatch risk acceptance",
      ],
      comments: [
        "Actual endpoint details are provided by the FA while writing the FRS.",
        "Contract shape must match across preprod and prod; hostnames may differ.",
      ],
      qualityChecks: [
        { label: "OpenAPI contracts captured for preprod and prod", state: "pass" },
        { label: "Default 200, 201, 400, and 401 fixtures available", state: "pass" },
        { label: "Curl runner executed for enabled test cases", state: "warn" },
        { label: "Mismatch evidence uploaded where contracts differ", state: "open" },
      ],
    },
  ],
  quality: [
    {
      id: "qa-assurance",
      title: "QA / Test Assurance Workbench",
      type: "QA",
      owner: "QA Lead / Functional Analyst",
      approver: "QA Lead",
      gate: "QA sign-off",
      summary:
        "Shift-left QA workspace for requirement coverage, test scenarios, test cases, data, execution evidence, defects, and UAT sign-off.",
      icon: FlaskConical,
      sections: [
        {
          id: "qa-strategy",
          title: "Test Strategy and Scope",
          status: "AI-generated",
          badges: ["Shift-left", "Scope", "Risk based"],
          body: [
            "QA starts during FRS elaboration and validates every approved requirement through scenarios, test cases, test data, API evidence, and UAT evidence.",
          ],
        },
        {
          id: "quality-risks",
          title: "Quality Risks",
          status: "Draft",
          badges: ["Risk", "Defect", "Mitigation"],
          body: [
            "Primary QA risks include incomplete acceptance criteria, missing API evidence, insufficient test data, unresolved high defects, and delayed UAT sign-off.",
          ],
        },
        {
          id: "coverage-matrix",
          title: "Requirement Coverage Matrix",
          status: "AI-generated",
          badges: ["Requirement", "Acceptance criteria", "Test case"],
          body: [
            "Coverage links FRS requirements to acceptance criteria, QA scenarios, test cases, test data, API contract runs, defects, and ADO Test Plan artifacts.",
          ],
        },
        {
          id: "test-scenarios",
          title: "Test Scenarios",
          status: "AI-generated",
          badges: ["Scenario", "Journey", "Risk"],
          body: [
            "Scenarios group test cases by customer journey, business capability, API area, and quality risk.",
          ],
        },
        {
          id: "test-cases",
          title: "Test Cases",
          status: "Draft",
          badges: ["Given / When / Then", "Steps", "Expected result"],
          body: [
            "Each test case captures preconditions, steps, expected result, linked requirement, linked data, execution status, and ADO Test Case reference.",
          ],
        },
        {
          id: "test-data",
          title: "Test Data",
          status: "AI-generated",
          badges: ["Synthetic", "Masked", "Approved"],
          body: [
            "Test data is managed as JSON fixtures with classification, ownership, masking needs, and requirement/test-case traceability.",
          ],
        },
        {
          id: "api-evidence",
          title: "API Contract Test Evidence",
          status: "AI-generated",
          badges: ["200", "201", "400", "401", "Parity"],
          body: [
            "API-linked tests must use the API Contract Testing Workbench evidence for default success, created, validation error, and unauthorized outcomes.",
          ],
        },
        {
          id: "uat-evidence",
          title: "UAT Evidence and Sign-off",
          status: "Draft",
          badges: ["UAT", "Business Lead", "Evidence"],
          body: [
            "UAT evidence must be attached and approved before QA sign-off can close the Quality Engineering gate.",
          ],
        },
        {
          id: "defects-closure",
          title: "Defects, Retest, and Closure",
          status: "Draft",
          badges: ["Defect", "Retest", "Closure"],
          body: [
            "High and critical defects require closure, retest evidence, or explicit risk acceptance before QA sign-off.",
          ],
        },
      ],
      traceability: [
        "FRS requirement -> Acceptance criteria -> QA scenario -> Test case",
        "Test case -> Test data -> Test run evidence",
        "API-linked test -> API contract curl result",
        "Failed test -> Defect -> Retest evidence -> ADO Bug",
      ],
      approvals: [
        "Functional Analyst: requirement and acceptance criteria source",
        "QA Lead: test coverage and evidence approver",
        "Business Lead: UAT sign-off",
      ],
      comments: [
        "Confirm whether QA coverage should block full FRS approval for MTN Zambia.",
        "Attach UAT evidence before closing the QA sign-off gate.",
      ],
      qualityChecks: [
        { label: "Approved requirements have test coverage", state: "pass" },
        { label: "API-linked requirements have contract evidence", state: "warn" },
        { label: "High and critical defects are closed or risk accepted", state: "open" },
        { label: "UAT evidence attached for sign-off", state: "open" },
      ],
    },
  ],
  hla: [
    {
      id: "hla-pack",
      title: "High-Level Architecture Pack",
      type: "HLA",
      owner: "Architect",
      approver: "Architecture Lead",
      gate: "Architecture approval",
      summary:
        "Architecture approval pack with requirements traceability, as-is, transition, target views, ADRs, risks, and dependencies.",
      icon: Columns3,
      sections: [
        {
          id: "context",
          title: "Architecture Context",
          status: "AI-generated",
          badges: ["TOGAF", "Context"],
          body: [
            "The HLA translates approved business and functional requirements into architecture views, state transitions, and decision records.",
          ],
        },
        {
          id: "drivers",
          title: "Business Drivers",
          status: "Reviewed",
          badges: ["Customer experience", "Reuse", "Governance"],
          body: [
            "Primary drivers are consistent customer journeys, reusable integration patterns, architecture governance, and traceable delivery scope.",
          ],
        },
        {
          id: "architecture-scope",
          title: "Scope",
          status: "AI-generated",
          badges: ["Business", "Information", "Application", "Integration"],
          body: [
            "Release one architecture scope covers business, information, application, and integration views.",
          ],
        },
        {
          id: "principles",
          title: "Architecture Principles",
          status: "Draft",
          badges: ["Reuse", "API first", "Governance"],
          body: [
            "Prefer governed patterns, API-first integration, human-approved framework mapping, and reusable architecture decisions.",
          ],
        },
        {
          id: "req-trace",
          title: "Requirements Traceability",
          status: "Reviewed",
          badges: ["BRS", "FRS", "Architecture"],
          body: [
            "Each architecture impact traces to an approved business or functional requirement and carries eTOM or SID context where applicable.",
          ],
        },
        {
          id: "asis",
          title: "As-Is Architecture",
          status: "Draft",
          badges: ["Baseline", "Constraints"],
          body: [
            "Current customer, product, order, and support information is distributed across MTN Zambia systems and exposed through inconsistent channels.",
          ],
        },
        {
          id: "transition",
          title: "Transition Architecture",
          status: "AI-generated",
          badges: ["Migration", "Intermediate"],
          body: [
            "Transition state normalizes journey-specific data through an integration layer while preserving existing fulfilment systems.",
          ],
        },
        {
          id: "target",
          title: "Target Architecture",
          status: "AI-generated",
          badges: ["Canonical model", "API contracts"],
          body: [
            "Target state uses SID-referenced canonical concepts, clear ownership, governed APIs, and traceable architecture decisions.",
          ],
        },
        {
          id: "business-view",
          title: "Business Architecture",
          status: "Reviewed",
          badges: ["Capabilities", "Processes", "eTOM"],
          body: [
            "Business Architecture captures capabilities, processes, actors, business services, and eTOM alignment.",
          ],
        },
        {
          id: "information-view",
          title: "Information Architecture",
          status: "AI-generated",
          badges: ["Entities", "SID", "Ownership"],
          body: [
            "Information Architecture captures business entities, information flows, SID alignment, ownership, and lifecycle rules.",
          ],
        },
        {
          id: "application-view",
          title: "Application and Integration Architecture",
          status: "Draft",
          badges: ["Apps", "APIs", "Events"],
          body: [
            "Application and Integration Architecture captures systems, services, APIs, events, middleware, and gateway responsibilities.",
          ],
        },
        {
          id: "technology-view",
          title: "Technology and Deployment Architecture",
          status: "Draft",
          badges: ["Azure", "AKS", "Networking", "Observability"],
          body: [
            "Technology and Deployment Architecture captures environments, Azure platform services, AKS or runtime topology, networking, resilience, observability, and release controls.",
          ],
        },
        {
          id: "security-technology",
          title: "Security and Technology Notes",
          status: "Draft",
          badges: ["Identity", "Azure", "Observability"],
          body: [
            "Security and Technology Architecture are captured as scoped notes in MVP and can become full views in the next increment.",
          ],
        },
        {
          id: "raids",
          title: "Risks, Assumptions, Issues, Dependencies",
          status: "AI-generated",
          badges: ["RAID", "Governance"],
          body: [
            "Architecture risks, assumptions, issues, and dependencies must be visible before approval and linked to impacted views.",
          ],
        },
        {
          id: "adrs",
          title: "Architecture Decisions / ADRs",
          status: "Reviewed",
          badges: ["ADR-001", "ADR-002"],
          body: [
            "ADRs capture significant choices such as canonical data strategy, gateway usage, eventing boundaries, and migration sequencing.",
          ],
        },
        {
          id: "hla-approval",
          title: "Approval Section",
          status: "Draft",
          badges: ["Architecture Lead"],
          body: [
            "Architecture Lead approval is blocked until as-is, transition, target, views, ADRs, risks, and dependencies are reviewed.",
          ],
        },
      ],
      traceability: [
        "REQ-001 -> Information Architecture balance concept",
        "FR-002 -> Application / Integration bundle order flow",
        "ADR-001 -> SID canonical model",
        "Architecture view -> Approval pack",
      ],
      approvals: [
        "Architect: author",
        "Architecture Lead: approver",
        "Security / Technology leads: specialist reviewers",
      ],
      comments: [
        "Confirm if deployment view is needed for initial approval.",
        "Target APIs need named ownership before final sign-off.",
      ],
      qualityChecks: [
        { label: "As-is, transition, and target captured", state: "pass" },
        { label: "Business and Information views complete", state: "pass" },
        { label: "ADRs linked to requirements", state: "warn" },
        { label: "Security and Technology views expanded", state: "open" },
      ],
    },
  ],
};

const etomSidRows = [
  {
    requirement: "Customer checks balance",
    etom: "Customer Interface Management / Customer Information Management",
    sid: "Customer / Account-related information",
    owner: "FA approves",
  },
  {
    requirement: "Customer buys bundle",
    etom: "Selling / Order Handling",
    sid: "Product Offering / Customer Order",
    owner: "FA approves",
  },
  {
    requirement: "Customer logs support ticket",
    etom: "Problem Handling / Customer QoS/SLA Management",
    sid: "Trouble Ticket / Customer Problem",
    owner: "FA approves",
  },
];

const architectureStates = [
  {
    view: "Business",
    icon: Route,
    asIs: "Fragmented customer journeys across digital and assisted channels.",
    transition: "Priority journeys harmonized with eTOM process ownership.",
    target: "Capabilities, processes, actors, and services governed as reusable assets.",
  },
  {
    view: "Information",
    icon: Database,
    asIs: "Customer, product, order, and ticket data spread across MTN Zambia systems.",
    transition: "Journey data normalized through integration mapping and review.",
    target: "SID-referenced canonical model with clear ownership and contracts.",
  },
  {
    view: "Application",
    icon: Boxes,
    asIs: "Channel systems call local services with inconsistent responsibility boundaries.",
    transition: "Reusable services introduced for priority journeys and fulfilment paths.",
    target: "Application services expose governed capabilities with traceable ownership.",
  },
  {
    view: "Integration",
    icon: Network,
    asIs: "Point-to-point integrations and varied gateway standards.",
    transition: "MADAPI, Apigee, and APIM contracts aligned for selected journeys.",
    target: "TMF-aligned APIs, events, and error contracts governed by standards.",
  },
  {
    view: "Technology",
    icon: Database,
    asIs: "Environment-specific hosting, networking, and observability are documented as implementation notes.",
    transition: "Shared Azure landing-zone, AKS, identity, network, and telemetry patterns are applied to priority services.",
    target: "A governed deployment platform defines environments, resilience, data services, security controls, and operational telemetry.",
  },
];

const exportTargets = ["Word (.doc)", "Print / PDF", "Markdown", "OpenSpec", "Azure DevOps"];

const functionalNeeds = [
  {
    title: "Identity and roles",
    detail: "Admin, Business Owner, FA, Architect, Business Lead, FA Lead, and Architecture Lead permissions.",
  },
  {
    title: "Structured data store",
    detail: "Versioned requirements, sections, mappings, comments, approvals, gates, and audit history.",
  },
  {
    title: "AI orchestration",
    detail: "Stage-aware prompts, framework retrieval, mapping suggestions, and human approval checkpoints.",
  },
  {
    title: "Reference catalogues",
    detail: "Curated eTOM, SID, TOGAF, Open API, pattern, and template libraries.",
  },
  {
    title: "Workflow engine",
    detail: "Gate validation, approval routing, review comments, notifications, and exception handling.",
  },
  {
    title: "Exports and integrations",
    detail: "Word, PDF, Markdown, OpenSpec, Azure DevOps, backlog, and test-management connectors.",
  },
];

const initialStatuses = Object.values(documentsByStage)
  .flat()
  .reduce<Record<string, Record<string, SectionStatus>>>((documents, document) => {
    documents[document.id] = document.sections.reduce<Record<string, SectionStatus>>(
      (sections, section) => {
        sections[section.id] = section.status;
        return sections;
      },
      {},
    );
    return documents;
  }, {});

const initialSectionBodies = Object.values(documentsByStage)
  .flat()
  .reduce<Record<string, Record<string, string[]>>>((documents, document) => {
    documents[document.id] = document.sections.reduce<Record<string, string[]>>(
      (sections, section) => {
        sections[section.id] = section.body;
        return sections;
      },
      {},
    );
    return documents;
  }, {});

const initialSectionVisuals = Object.values(documentsByStage)
  .flat()
  .reduce<Record<string, Record<string, SectionVisual[]>>>((documents, document) => {
    documents[document.id] = document.sections.reduce<Record<string, SectionVisual[]>>(
      (sections, section) => {
        sections[section.id] = section.visuals ?? [];
        return sections;
      },
      {},
    );
    return documents;
  }, {});

function logicalArtifactId(id: string) {
  const marker = "::";
  const index = id.lastIndexOf(marker);
  return index >= 0 ? id.slice(index + marker.length) : id;
}

function documentIconFor(stageKey: StageKey, documentType: string, documentId: string): LucideIcon {
  const logicalId = logicalArtifactId(documentId);
  if (logicalId === "standards-os") {
    return Library;
  }
  if (logicalId === "api-contracts") {
    return Network;
  }
  if (logicalId === "qa-assurance" || stageKey === "quality") {
    return FlaskConical;
  }
  if (logicalId === "hla-pack" || stageKey === "hla") {
    return Layers3;
  }
  if (/frs/i.test(documentType)) {
    return ClipboardList;
  }
  return FileText;
}

function buildSectionStatusesForDocuments(source: Record<StageKey, DocumentConfig[]>) {
  return Object.values(source)
    .flat()
    .reduce<Record<string, Record<string, SectionStatus>>>((documents, document) => {
      documents[document.id] = document.sections.reduce<Record<string, SectionStatus>>((sections, section) => {
        sections[section.id] = section.status;
        return sections;
      }, {});
      return documents;
    }, {});
}

function buildSectionBodiesForDocuments(source: Record<StageKey, DocumentConfig[]>) {
  return Object.values(source)
    .flat()
    .reduce<Record<string, Record<string, string[]>>>((documents, document) => {
      documents[document.id] = document.sections.reduce<Record<string, string[]>>((sections, section) => {
        sections[section.id] = section.body;
        return sections;
      }, {});
      return documents;
    }, {});
}

function buildSectionVisualsForDocuments(source: Record<StageKey, DocumentConfig[]>) {
  return Object.values(source)
    .flat()
    .reduce<Record<string, Record<string, SectionVisual[]>>>((documents, document) => {
      documents[document.id] = document.sections.reduce<Record<string, SectionVisual[]>>((sections, section) => {
        sections[section.id] = section.visuals ?? [];
        return sections;
      }, {});
      return documents;
    }, {});
}

function buildDocumentsByStageFromSnapshot(documents: DocumentConfig[]) {
  const next: Record<StageKey, DocumentConfig[]> = {
    business: [],
    hla: [],
    quality: [],
    standards: [],
  };

  for (const document of documents) {
    const stageKey = document.stageKey && ["standards", "business", "hla", "quality"].includes(document.stageKey)
      ? document.stageKey
      : "business";
    next[stageKey as StageKey].push({
      ...document,
      approvals: document.approvals ?? [],
      comments: document.comments ?? [],
      icon: documentIconFor(stageKey as StageKey, document.type, document.id),
      qualityChecks: document.qualityChecks ?? [],
      sections: document.sections ?? [],
      traceability: document.traceability ?? [],
    });
  }

  for (const stage of stages) {
    if (!next[stage.key].length) {
      next[stage.key] = documentsByStage[stage.key];
    }
  }

  return next;
}

function readStoredBoolean(key: string, fallback: boolean) {
  if (typeof window === "undefined") {
    return fallback;
  }
  const value = window.localStorage.getItem(key);
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return fallback;
}

function readStoredString(key: string, fallback: string) {
  if (typeof window === "undefined") {
    return fallback;
  }
  const value = window.localStorage.getItem(key);
  return value && value.trim() ? value : fallback;
}

function readStoredRailTab(fallback: RailTab) {
  if (typeof window === "undefined") {
    return fallback;
  }
  const value = window.localStorage.getItem(uiPreferenceKeys.railActiveTab);
  return railTabs.includes(value as RailTab) ? (value as RailTab) : fallback;
}

function writeStoredPreference(key: string, value: string | boolean) {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(key, String(value));
}

function readInitialUrlState(): {
  doc?: string;
  project?: string;
  section?: string;
  stage?: StageKey;
  view?: WorkspaceMode;
  qaCase?: string;
  qaTab?: string;
  qaDocuments?: boolean;
  apiDocuments?: boolean;
  architectureView?: string;
  harnessRunId?: string;
  projectReviewRunId?: string;
  changeId?: string;
  changeDiff?: boolean;
  requirementId?: string;
} {
  if (typeof window === "undefined") {
    return {};
  }
  const params = new URLSearchParams(window.location.search);
  const stageParam = params.get("stage");
  const validStages: StageKey[] = ["standards", "business", "hla", "quality"];
  return {
    harnessRunId: params.get("harnessRun") ?? undefined,
    projectReviewRunId: params.get("projectReview") ?? undefined,
    doc: params.get("doc") ?? undefined,
    project: params.get("project") ?? undefined,
    section: params.get("section") ?? undefined,
    stage: validStages.includes(stageParam as StageKey) ? (stageParam as StageKey) : undefined,
    view: params.get("view") === "pilot" && changeWorkspaceEnabled ? "pilot" : ["project-chat", "assistant", "document", "ado", "actions", "home", "references", "monitors", "settings", "skills", "traceability"].includes(params.get("view") ?? "") ? params.get("view") as WorkspaceMode : undefined,
    changeId: params.get("change") ?? undefined,
    changeDiff: params.get("review") === "diff",
    qaCase: params.get("case") ?? undefined,
    qaTab: params.get("qaTab") ?? undefined,
    qaDocuments: params.get("qaView") === "documents",
    apiDocuments: params.get("contractView") === "documents",
    architectureView: ["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"].includes(params.get("architectureView") ?? "") ? params.get("architectureView")! : undefined,
    requirementId: params.get("record") ?? undefined,
  };
}

function App() {
  const initialUrlState = useMemo(() => readInitialUrlState(), []);
  const [activeStage, setActiveStage] = useState<StageKey>(initialUrlState.stage ?? "standards");
  const [activeDocumentId, setActiveDocumentId] = useState(initialUrlState.doc ?? "standards-os");
  const [selectedSectionId, setSelectedSectionId] = useState(initialUrlState.section ?? "standards-library");
  const [selectedRequirementId, setSelectedRequirementId] = useState(initialUrlState.requirementId ?? "");
  const [selectedArchitectureView, setSelectedArchitectureView] = useState(initialUrlState.architectureView ?? "Business");
  const [activeProjectId, setActiveProjectId] = useState(
    () => initialUrlState.project ?? readStoredString(uiPreferenceKeys.activeProjectId, "default"),
  );
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(initialUrlState.view ?? "document");
  const [changeRoute, setChangeRoute] = useState({ id: initialUrlState.changeId ?? "", diff: Boolean(initialUrlState.changeDiff) });
  const [qaContext, setQaContext] = useState({ caseId: initialUrlState.qaCase ?? "", tab: initialUrlState.qaTab ?? "Coverage", title: "" });
  const [qaDocumentMode, setQaDocumentMode] = useState(initialUrlState.qaDocuments ?? false);
  const [apiDocumentMode, setApiDocumentMode] = useState(initialUrlState.apiDocuments ?? false);
  const [harnessEnabled, setHarnessEnabled] = useState(false);
  const [harnessRunId, setHarnessRunId] = useState(initialUrlState.harnessRunId ?? "");
  const [harnessLaunch, setHarnessLaunch] = useState<HarnessLaunch>();
  useEffect(() => { let alive = true; void fetch("/api/harness/config").then(r => r.json()).then(config => { if (alive) { setHarnessEnabled(Boolean(config.enabled)); if (!config.enabled) setWorkspaceMode(mode => mode === "project-chat" ? "document" : mode); } }).catch(() => undefined); return () => { alive = false; }; }, []);
  const [backendProjectId, setBackendProjectId] = useState(activeProjectId);
  const [projectReview, setProjectReview] = useState({ projectId: initialUrlState.project ?? activeProjectId, runId: initialUrlState.projectReviewRunId ?? "" });
  const projectReviewRunId = projectReview.projectId === backendProjectId ? projectReview.runId : "";
  const setProjectReviewRunId = (runId: string) => setProjectReview({ projectId: backendProjectId, runId });
  const [backendReady, setBackendReady] = useState(false);
  const [workbenchLoadError, setWorkbenchLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const routeHydrated = useRef(false);
  const [chatSessionId, setChatSessionId] = useState("");
  const [currentRole, setCurrentRole] = useState("Functional Analyst");
  const [governanceMessage, setGovernanceMessage] = useState("");
  const [changeRequest, setChangeRequest] = useState<{ documentId: string; sectionId: string; revision?: number; title: string }>();
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [activeLocalProcess, setActiveLocalProcess] = useState<ActiveProcess | undefined>();
  const [processHistory, setProcessHistory] = useState<ProcessResult[]>([]);
  const [activeReplyContext, setActiveReplyContext] = useState<ReplyContext>({ kind: "normal" });
  const [busyActionIds, setBusyActionIds] = useState<Set<string>>(new Set());
  const [renderingVisualIds, setRenderingVisualIds] = useState<Set<string>>(new Set());
  const [collapsedDraftIds, setCollapsedDraftIds] = useState<Set<string>>(new Set());
  const [governedActions, setGovernedActions] = useState<ProposedAction[]>([]);
  const [interviewProgress, setInterviewProgress] = useState<StageInterviewProgress[]>([]);
  const [pendingActions, setPendingActions] = useState<ProposedAction[]>([]);
  const [inboxActions, setInboxActions] = useState<InboxActionItem[]>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [monitorFindings, setMonitorFindings] = useState<MonitorFinding[]>([]);
  const [projectReadiness, setProjectReadiness] = useState<ProjectReadiness | undefined>(undefined);
  const [projectWorkQueue, setProjectWorkQueue] = useState<ProjectWorkQueue | undefined>(undefined);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [monitorScanning, setMonitorScanning] = useState(false);
  const [brsCompleteness, setBrsCompleteness] = useState<BrsCompleteness | undefined>();
  const [brsFrsCoverage, setBrsFrsCoverage] = useState<BrsFrsCoverage | undefined>();
  const [triagingActionIds, setTriagingActionIds] = useState<Set<string>>(new Set());
  const [documentsByStageState, setDocumentsByStageState] = useState(documentsByStage);
  const [sectionStatuses, setSectionStatuses] = useState(initialStatuses);
  const [sectionBodies, setSectionBodies] = useState(initialSectionBodies);
  const [sectionVisuals, setSectionVisuals] = useState(initialSectionVisuals);
  const [sectionSyncStatuses, setSectionSyncStatuses] = useState<
    Record<string, Record<string, SectionSyncMetadata>>
  >({});
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [sectionSaveState, setSectionSaveState] = useState<SaveState>("saved");
  const [draftMessage, setDraftMessage] = useState("");
  const [uploadedDocuments, setUploadedDocuments] = useState<UploadedDocument[]>([]);
  const [adoOrganizationUrl, setAdoOrganizationUrl] = useState("");
  const [adoProjectReference, setAdoProjectReference] = useState("MTN Digital Journey Enablement");
  const [adoStatus, setAdoStatus] = useState<AdoSyncStatus>("unlinked");
  const [adoMessage, setAdoMessage] = useState(
    "Enter an Azure DevOps organization URL and project reference to link this workspace.",
  );
  const [adoBusyAction, setAdoBusyAction] = useState("");
  const [adoRemoteRefs, setAdoRemoteRefs] = useState<AdoRemoteRefs>({ wikiPages: [], workItems: [] });
  const [adoPreview, setAdoPreview] = useState<AdoPreview | undefined>();
  const [adoImportedDrafts, setAdoImportedDrafts] = useState<AdoImportedDraft[]>([]);
  const [adoPublishResult, setAdoPublishResult] = useState<AdoPublishResult | undefined>();
  const [adoProjectSearchQuery, setAdoProjectSearchQuery] = useState("");
  const [adoProjectSearchResults, setAdoProjectSearchResults] = useState<AdoProjectSearchResult[]>([]);
  const [adoProjectSearchMessage, setAdoProjectSearchMessage] = useState("");
  const [pendingPulledAdoImport, setPendingPulledAdoImport] = useState<
    { importedDrafts: AdoImportedDraft[]; message: string; projectId: string } | undefined
  >();
  const [localProjects, setLocalProjects] = useState<LocalProject[]>([]);
  const [currentProject, setCurrentProject] = useState<LocalProject | undefined>();
  const [projectBusyAction, setProjectBusyAction] = useState("");
  const [projectMessage, setProjectMessage] = useState("");
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [activeRailTab, setActiveRailTab] = useState<RailTab>(() => readStoredRailTab("Gate"));
  const [adoPanelOpen, setAdoPanelOpen] = useState(
    () => !readStoredBoolean(uiPreferenceKeys.adoPanelCollapsed, true),
  );
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [focusMode, setFocusMode] = useState(() => readStoredBoolean(uiPreferenceKeys.focusMode, false));
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(() =>
    readStoredBoolean(uiPreferenceKeys.leftPanelCollapsed, false),
  );
  const [leftPanelWidth, setLeftPanelWidth] = useState(390);
  const [readinessOpen, setReadinessOpen] = useState(
    () => !readStoredBoolean(uiPreferenceKeys.readinessCollapsed, true),
  );
  const [referenceMaterials, setReferenceMaterials] = useState<ReferenceMaterial[]>([]);
  const [rightRailCollapsed, setRightRailCollapsed] = useState(() =>
    readStoredBoolean(uiPreferenceKeys.rightRailCollapsed, true),
  );
  const [rightPanelWidth, setRightPanelWidth] = useState(230);
  useEffect(() => { if (workspaceMode === "assistant") setRightRailCollapsed(true); }, [workspaceMode]);
  const [sectionReferences, setSectionReferences] = useState<SectionReference[]>([]);
  const [sectionVersions, setSectionVersions] = useState<SectionVersion[]>([]);
  const [standardsDocuments, setStandardsDocuments] = useState<StandardsDocument[]>([]);
  const [standardsDocumentMessage, setStandardsDocumentMessage] = useState("");
  const [traceabilityMap, setTraceabilityMap] = useState<TraceabilityMap>({
    blockers: [],
    links: [],
    nodes: [],
  });
  const [agentSkills, setAgentSkills] = useState<AgentSkill[]>([]);
  const [contextualAgentSkills, setContextualAgentSkills] = useState<AgentSkill[]>([]);
  const [agentSkillValidation, setAgentSkillValidation] = useState<AgentSkillValidation>();
  const [agentSkillMessage, setAgentSkillMessage] = useState("");
  const [agentRuns, setAgentRuns] = useState<AgentRun[]>([]);
  const [agentSkillDialogOpen, setAgentSkillDialogOpen] = useState(false);
  const [creatingAgentSkill, setCreatingAgentSkill] = useState(false);
  const [selectedAgentSkillId, setSelectedAgentSkillId] = useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectCreateInputRef = useRef<HTMLInputElement>(null);
  const assistantTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingRoleChangeRef = useRef<string>();
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const documentWorkspaceRef = useRef<HTMLElement | null>(null);
  const previousDocumentLocationRef = useRef("");
  // Stick-to-bottom: keep the newest chat content visible while messages
  // arrive, unless the user has deliberately scrolled up to read history.
  const chatAutoScrollPinnedRef = useRef(true);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      role: "assistant",
      text: "I am ready to shape the controlled standards baseline. Start with templates, gates, quality rules, or reference frameworks.",
    },
  ]);

  const activeStageConfig = useMemo(
    () => stages.find((stage) => stage.key === activeStage) ?? stages[0],
    [activeStage],
  );
  const activeBmadContributions = useMemo(() => listBmadContributions(activeStage), [activeStage]);
  const activeMethodLabels = useMemo(
    () =>
      [...new Set(contextualAgentSkills.map((skill) => skill.method))]
        .filter((method): method is "bmad" | "openspec" => method === "bmad" || method === "openspec")
        .map((method) => (method === "bmad" ? "BMAD" : "OpenSpec")),
    [contextualAgentSkills],
  );
  const selectedAgentSkill = useMemo(
    () => agentSkills.find((skill) => skill.id === selectedAgentSkillId),
    [agentSkills, selectedAgentSkillId],
  );
  const stageDocuments = documentsByStageState[activeStage];
  const activeStageDocumentIds = useMemo(
    () => new Set(stageDocuments.map((document) => document.id)),
    [stageDocuments],
  );
  const currentDocument =
    stageDocuments.find((document) => document.id === activeDocumentId) ?? stageDocuments[0];
  const selectedSection =
    currentDocument.sections.find((section) => section.id === selectedSectionId) ??
    currentDocument.sections[0];
  const currentStatus =
    sectionStatuses[currentDocument.id]?.[selectedSection.id] ?? selectedSection.status;
  const selectedSectionBody =
    sectionBodies[currentDocument.id]?.[selectedSection.id] ?? selectedSection.body;
  const isRequirementsSection = activeStage === "business" && ["BRS", "FRS"].includes(currentDocument.type) && /^(Business Requirements|Functional Requirements|Acceptance Criteria|Non-Functional Requirement References)$/i.test(selectedSection.title);
  const SectionTextContainer = isRequirementsSection ? "details" : "div";
  const selectedSectionVisuals =
    sectionVisuals[currentDocument.id]?.[selectedSection.id] ?? selectedSection.visuals ?? [];
  const selectedSectionSync =
    sectionSyncStatuses[currentDocument.id]?.[selectedSection.id] ??
    selectedSection.sync ??
    ({ syncStatus: "not posted" } satisfies SectionSyncMetadata);
  const selectedSectionAdoUrl = selectedSectionSync.adoPageWebUrl ?? selectedSectionSync.remoteUrl;
  const canAuthorCurrentStage = hasDocumentCapability(currentRole, activeStage, currentDocument.id, "author");
  const canReviewCurrentStage = hasDocumentCapability(currentRole, activeStage, currentDocument.id, "review");
  const canApproveCurrentStage = hasDocumentCapability(currentRole, activeStage, currentDocument.id, "approve");
  const canPublishCurrentStage = hasDocumentCapability(currentRole, activeStage, currentDocument.id, "publish");
  const reviewedCount = currentDocument.sections.filter((section) =>
    ["Reviewed", "Approved"].includes(sectionStatuses[currentDocument.id]?.[section.id] ?? section.status),
  ).length;
  const completion = Math.round((reviewedCount / currentDocument.sections.length) * 100);
  const visiblePendingActions = pendingActions.filter((action) => {
    const actionDocumentId = getActionDocumentId(action);
    const actionSectionId = getActionSectionId(action);

    if (actionDocumentId && !activeStageDocumentIds.has(actionDocumentId)) {
      return false;
    }

    if (actionDocumentId === currentDocument.id) {
      return true;
    }

    return !actionDocumentId || !actionSectionId;
  });
  const selectedSectionPendingActions = visiblePendingActions.filter(
    (action) => getActionDocumentId(action) === currentDocument.id && getActionSectionId(action) === selectedSection.id,
  );
  const actionHistory = governedActions.length ? governedActions : pendingActions;
  const stageActionHistory = actionHistory.filter((action) => {
    const documentId = getActionDocumentId(action);
    return Boolean(documentId && activeStageDocumentIds.has(documentId));
  });
  const documentActionHistory = stageActionHistory.filter(
    (action) => getActionDocumentId(action) === currentDocument.id,
  );
  const logicalDocumentId = logicalArtifactId(currentDocument.id);
  const uncoveredBrIds =
    activeStage === "business" && (logicalDocumentId === "brs" || logicalDocumentId === "frs")
      ? brsFrsCoverage?.uncovered ?? []
      : [];
  const criticalBrsGaps =
    activeStage === "business" && logicalDocumentId === "brs"
      ? (brsCompleteness?.gaps ?? []).filter((gap) => gap.severity === "critical")
      : [];
  const paragraphIsUncoveredBr = (paragraph: string) =>
    logicalDocumentId === "brs" &&
    selectedSection.id === "requirements" &&
    uncoveredBrIds.some((brId) =>
      new RegExp(`\\bBR[- ]?0*${Number(brId.replace(/\D/g, "") || "0")}\\b`, "i").test(paragraph),
    );
  const actionPlans = stageActionHistory.filter((action) => Boolean(action.payload.derivedWorkItemPlan));
  const recentGovernedActions = documentActionHistory.slice(0, 12);
  const contextualReferences = useMemo(
    () =>
      filterReferenceMaterials(referenceMaterials, {
        documentType: currentDocument.type,
        sectionTitle: selectedSection.title,
        stage: activeStage,
      }),
    [activeStage, currentDocument.type, referenceMaterials, selectedSection.title],
  );
  const selectedSectionReferences = sectionReferences.filter(
    (reference) => reference.document_id === currentDocument.id && reference.section_id === selectedSection.id,
  );
  const selectedSectionVersions = sectionVersions.filter(
    (version) => version.documentId === currentDocument.id && version.sectionId === selectedSection.id,
  );
  const selectedSectionRemoteRefs = [
    ...(adoRemoteRefs.wikiPages ?? []),
    ...(adoRemoteRefs.workItems ?? []),
    ...(adoRemoteRefs.testPlans ?? []),
    ...(adoRemoteRefs.testSuites ?? []),
    ...(adoRemoteRefs.testCases ?? []),
    ...(adoRemoteRefs.testRuns ?? []),
    ...(adoRemoteRefs.bugs ?? []),
  ].filter((ref) => ref.localId === `${currentDocument.id}:${selectedSection.id}` || ref.localId === currentDocument.id);
  const selectedInterviewProgress = interviewProgress.find(
    (progress) =>
      (progress.documentId === currentDocument.id ||
        logicalArtifactId(progress.documentId) === logicalArtifactId(currentDocument.id)) &&
      progress.sectionId === selectedSection.id,
  );
  const pendingClarificationActions = visiblePendingActions.filter(
    (action) =>
      action.status === "pending" &&
      isClarificationAction(action) &&
      action.payload.clarification?.status !== "answered",
  );
  const visibleClarificationActions = pendingClarificationActions.filter(
    (action) => !clarificationCoveredByEffectiveContext(action, interviewProgress),
  );
  const blockingClarificationActions = pendingClarificationActions.filter((action) =>
    clarificationStillNeedsAnswer(action, visiblePendingActions, interviewProgress),
  );
  const activeContextClarification =
    activeReplyContext.kind === "clarification" && activeReplyContext.actionId
      ? visibleClarificationActions.find((action) => action.id === activeReplyContext.actionId)
      : undefined;
  const selectedSectionOpenClarification = visibleClarificationActions.find(
    (action) => getActionDocumentId(action) === currentDocument.id && getActionSectionId(action) === selectedSection.id,
  );
  const activeStageOpenClarification = visibleClarificationActions.find((action) =>
    actionTargetsStage(action, activeStage, documentsByStageState),
  );
  const visibleAssistantQuestion =
    activeContextClarification ?? selectedSectionOpenClarification ?? activeStageOpenClarification;
  const selectedSectionClarification = blockingClarificationActions.find(
    (action) => getActionDocumentId(action) === currentDocument.id && getActionSectionId(action) === selectedSection.id,
  );
  const activeContextBlockingClarification =
    activeContextClarification &&
    clarificationStillNeedsAnswer(activeContextClarification, visiblePendingActions, interviewProgress)
      ? activeContextClarification
      : undefined;
  const activeClarification =
    activeContextBlockingClarification ?? selectedSectionClarification ?? blockingClarificationActions[0];
  const activeClarificationQuestions = activeClarification?.payload.clarification?.questions ?? [];
  const effectiveAnsweredRequiredCount =
    selectedInterviewProgress?.effectiveAnsweredRequiredCount ?? selectedInterviewProgress?.answeredRequiredCount ?? 0;
  const effectiveNextMissingField =
    selectedInterviewProgress?.effectiveNextMissingField ?? selectedInterviewProgress?.nextMissingField;
  const effectiveReady = selectedInterviewProgress?.effectiveReady ?? selectedInterviewProgress?.ready;
  const interviewCompletion = selectedInterviewProgress?.requiredCount
    ? Math.round((effectiveAnsweredRequiredCount / selectedInterviewProgress.requiredCount) * 100)
    : completion;
  const activeInterviewQuestion =
    activeClarificationQuestions[0] ??
    effectiveNextMissingField?.question ??
    (effectiveReady
      ? `I have enough captured inputs for ${selectedSection.title}. I can draft a governed proposal for review.`
      : stageIntro(activeStage));
  const composerReplyContext: ReplyContext =
    activeReplyContext.kind !== "normal"
      ? activeReplyContext
      : workspaceMode === "assistant" && effectiveNextMissingField
        ? {
            documentId: currentDocument.id,
            fieldId: effectiveNextMissingField.fieldId,
            kind: "interview_field",
            label: `Answering question: ${selectedSection.title}`,
            question: effectiveNextMissingField.question,
            sectionId: selectedSection.id,
            stageKey: activeStage,
            suggestions: buildInterviewAnswerSuggestions(effectiveNextMissingField, selectedSection.title),
          }
        : { kind: "normal" };
  const composerQuestionSuggestions =
    composerReplyContext.kind === "normal" ? [] : (composerReplyContext.suggestions ?? []);
  const applyComposerSuggestion = (suggestion: string) => {
    setDraftMessage(suggestion);
    window.setTimeout(() => assistantTextareaRef.current?.focus(), 0);
  };
  const waitingClarification = activeClarification;
  const stageJourneyStatuses = useMemo(() => {
    const clientDerived = buildStageJourneyStatuses({
      documentsByStageState,
      interviewProgress,
      monitorFindings,
      pendingActions,
      sectionStatuses,
    });
    // The server readiness endpoint is the governed source of truth: it folds
    // in BRS completeness, coverage, QA gaps, and pending clarifications. The
    // client derivation stays as the fallback until readiness has loaded.
    if (projectReadiness?.projectId !== backendProjectId) {
      return clientDerived;
    }
    return stages.reduce(
      (accumulator, stage) => {
        const serverStatus = projectReadiness.stages[stage.key]?.status;
        accumulator[stage.key] = serverStatus
          ? READINESS_STATUS_LABELS[serverStatus]
          : clientDerived[stage.key];
        return accumulator;
      },
      {} as Record<StageKey, StageJourneyStatus>,
    );
  }, [
    backendProjectId,
    documentsByStageState,
    interviewProgress,
    monitorFindings,
    pendingActions,
    projectReadiness,
    sectionStatuses,
  ]);
  const stageBlockerSummaries = useMemo(() => {
    const summaries = {} as Record<StageKey, string>;
    for (const stage of stages) {
      const readiness = projectReadiness?.projectId === backendProjectId
        ? projectReadiness.stages[stage.key]
        : undefined;
      if (!readiness || readiness.blockers.length === 0) {
        summaries[stage.key] = "";
        continue;
      }
      summaries[stage.key] = readiness.blockers
        .slice(0, 4)
        .map((blocker) => `• ${blocker.message}`)
        .join("\n");
    }
    return summaries;
  }, [backendProjectId, projectReadiness]);
  const activeStageReadinessBlockers = useMemo(() => {
    const readiness =
      projectReadiness?.projectId === backendProjectId ? projectReadiness.stages[activeStage] : undefined;
    if (!readiness) {
      return [];
    }
    // BRS gaps and FRS coverage already render as dedicated alignment banners;
    // repeat only what has no surface of its own (clarifications, QA gaps, …).
    const alreadySurfaced = new Set(["brs_gap", "uncovered_br"]);
    return readiness.blockers.filter((blocker) => !alreadySurfaced.has(blocker.kind));
  }, [activeStage, backendProjectId, projectReadiness]);
  const artifactReadinessBlockers = activeStageReadinessBlockers.filter(blocker => !blocker.documentId || blocker.documentId === currentDocument.id);
  const activeProcess = useMemo(
    () =>
      activeLocalProcess ??
      deriveActiveProcess({
        activeStage,
        activeStageConfig,
        adoBusyAction,
        governanceMessage,
        isStreaming,
        monitorScanning,
        projectBusyAction,
        selectedSection,
        triagingActionIds,
        uploadedDocuments,
        waitingClarification,
      }),
    [
      activeLocalProcess,
      activeStage,
      activeStageConfig,
      adoBusyAction,
      governanceMessage,
      isStreaming,
      monitorScanning,
      projectBusyAction,
      selectedSection,
      triagingActionIds,
      uploadedDocuments,
      waitingClarification,
    ],
  );

  const pushProcessResult = (
    kind: ProcessKind,
    label: string,
    status: "success" | "error",
    detail: string,
  ) => {
    setProcessHistory((current) => [
      {
        at: new Date().toISOString(),
        detail,
        id: `${kind}-${Date.now()}`,
        kind,
        label,
        status,
      },
      ...current,
    ].slice(0, 3));
  };

  const loadLocalProjects = async () => {
    try {
      const response = await fetch("/api/projects");
      const result = await readJsonResponse(response);
      if (response.ok) {
        setLocalProjects((result.projects ?? []) as LocalProject[]);
      }
    } catch {
      setProjectMessage("Could not refresh local project list.");
    }
  };

  const loadAgentSkills = async () => {
    try {
      const [skillsResponse, validationResponse] = await Promise.all([
        fetch("/api/agent-skills"),
        fetch("/api/agent-skills/validate"),
      ]);
      const [skillsResult, validationResult] = await Promise.all([
        readJsonResponse(skillsResponse),
        readJsonResponse(validationResponse),
      ]);
      if (skillsResponse.ok) {
        setAgentSkills((skillsResult.skills ?? []) as AgentSkill[]);
      }
      if (validationResponse.ok) {
        setAgentSkillValidation(validationResult as AgentSkillValidation);
      }
    } catch {
      setAgentSkillMessage("Could not load the global OKF skill bundle.");
    }
  };

  const loadAgentRuns = async (projectId: string) => {
    try {
      const response = await fetch(`/api/projects/${projectId}/agent-runs`);
      const result = await readJsonResponse(response);
      if (response.ok) {
        setAgentRuns((result.agentRuns ?? []) as AgentRun[]);
      }
    } catch {
      // Run history is supplementary; the current proposal remains usable.
    }
  };

  const loadContextualAgentSkills = async () => {
    try {
      const params = new URLSearchParams({
        documentId: logicalArtifactId(currentDocument.id),
        sectionId: logicalArtifactId(selectedSection.id),
        stage: activeStage,
      });
      const response = await fetch(`/api/agent-skills/selection?${params.toString()}`);
      const result = await readJsonResponse(response);
      if (response.ok) {
        setContextualAgentSkills((result.skills ?? []) as AgentSkill[]);
      }
    } catch {
      setContextualAgentSkills([]);
    }
  };

  const saveAgentSkillDraft = async (draft: AgentSkillDraft, status: AgentSkill["status"]) => {
    setAgentSkillMessage("");
    try {
      const response = await fetch("/api/agent-skills/revisions", {
        body: JSON.stringify({
          ...draft,
          allowedAgents: parseCommaSeparated(draft.allowedAgents),
          allowedTools: parseCommaSeparated(draft.allowedTools),
          artifactKinds: parseCommaSeparated(draft.artifactKinds),
          dependsOn: parseCommaSeparated(draft.dependsOn),
          eligibleStages: parseCommaSeparated(draft.eligibleStages),
          failureRoutes: parseCommaSeparated(draft.failureRoutes),
          promptSignals: parseCommaSeparated(draft.promptSignals),
          requiredEvidence: parseCommaSeparated(draft.requiredEvidence),
          sourceUrls: parseCommaSeparated(draft.sourceUrls),
          status,
          subagentRoles: parseCommaSeparated(draft.subagentRoles),
          successCriteria: parseCommaSeparated(draft.successCriteria),
          taskTypes: parseCommaSeparated(draft.taskTypes),
          targetDocuments: parseCommaSeparated(draft.targetDocuments),
          targetSections: parseCommaSeparated(draft.targetSections),
          workflowIds: parseCommaSeparated(draft.workflowIds),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not save the skill revision.");
      }
      setAgentSkillMessage(`${status === "active" ? "Activated" : "Saved"} ${draft.title || draft.id}.`);
      setAgentSkillValidation(result.validation as AgentSkillValidation);
      setSelectedAgentSkillId(result.skill?.id ?? draft.id);
      setCreatingAgentSkill(false);
      await loadAgentSkills();
      return true;
    } catch (error) {
      setAgentSkillMessage(error instanceof Error ? error.message : "Could not save the skill revision.");
      return false;
    }
  };

  const loadInbox = async () => {
    try {
      const response = await fetch("/api/inbox");
      const result = await readJsonResponse(response);
      if (response.ok) {
        setInboxActions((result.actions ?? []) as InboxActionItem[]);
      }
    } catch {
      // Inbox refresh failures are non-fatal; the next live event retries.
    }
  };

  const loadMonitorFindings = async (projectId: string) => {
    try {
      const response = await fetch(`/api/projects/${projectId}/monitor-findings`);
      const result = await readJsonResponse(response);
      if (response.ok) {
        setMonitorFindings((result.findings ?? []) as MonitorFinding[]);
      }
    } catch {
      // Monitor findings are advisory; ignore transient failures.
    }
  };

  const loadProjectReadiness = async (projectId: string) => {
    try {
      const response = await fetch(`/api/projects/${projectId}/readiness`);
      const result = await readJsonResponse(response);
      if (response.ok) {
        setProjectReadiness(result.readiness as ProjectReadiness);
      }
    } catch {
      // Readiness is advisory; the client-side derivation remains the fallback.
    }
  };

  const loadProjectWorkQueue = async (projectId: string) => {
    try {
      const params = new URLSearchParams({ role: currentRole });
      const response = await fetch(`/api/projects/${projectId}/work-queue?${params.toString()}`);
      const result = await readJsonResponse(response);
      if (response.ok) {
        setProjectWorkQueue(result.queue as ProjectWorkQueue);
      }
    } catch {
      // The work queue is a convenience layer; existing stage readiness remains available.
    }
  };

  const scanMonitorsNow = async () => {
    setMonitorScanning(true);
    try {
      const response = await fetch(`/api/projects/${backendProjectId}/monitor/scan`, { method: "POST" });
      const result = await readJsonResponse(response);
      if (response.ok) {
        setMonitorFindings((result.findings ?? []) as MonitorFinding[]);
      }
    } catch {
      // ignore
    } finally {
      setMonitorScanning(false);
    }
  };

  const dismissMonitorFinding = async (finding: MonitorFinding) => {
    setMonitorFindings((current) => current.filter((item) => item.key !== finding.key));
    try {
      await fetch(`/api/monitor-findings/${encodeURIComponent(finding.key)}/dismiss`, { method: "POST" });
    } catch {
      // optimistic; a later scan reconciles
    }
  };

  const openMonitorFinding = (finding: MonitorFinding, prefillPrompt = false) => {
    setMonitorOpen(false);
    const stageWithDocument = finding.documentId
      ? (Object.keys(documentsByStageState) as StageKey[]).find((stage) =>
          documentsByStageState[stage].some((document) => document.id === finding.documentId),
        )
      : undefined;
    const stage = (finding.stageKey as StageKey | undefined) ?? stageWithDocument;
    if (stage) {
      setActiveStage(stage);
    }
    if (finding.documentId) {
      setActiveDocumentId(finding.documentId);
      if (finding.sectionId) {
        setSelectedSectionId(finding.sectionId);
      }
    }
    if (prefillPrompt && finding.suggestedPrompt) {
      setDraftMessage(finding.suggestedPrompt);
    }
    setWorkspaceMode("document");
  };

  const openWorkQueueTask = (task: WorkQueueTask) => {
    setActiveStage(task.stageKey);
    if (task.documentId) {
      setActiveDocumentId(task.documentId);
    }
    if (task.sectionId) {
      setSelectedSectionId(task.sectionId);
    }
    setWorkspaceMode("document");
    if (task.kind === "proposal" || task.kind === "clarification") {
      setActiveRailTab("Actions");
      setRightRailCollapsed(false);
    } else if (task.kind === "monitor" || task.kind === "readiness") {
      setActiveRailTab("Gate");
      setRightRailCollapsed(false);
    }
  };

  const openTraceTarget = (target: TraceTarget) => {
    setActiveStage(target.stage);
    setActiveDocumentId(target.documentId);
    setSelectedSectionId(target.sectionId);
    setSelectedRequirementId(target.requirementId ?? "");
    if (target.stage === "quality") {
      setQaDocumentMode(false);
      setQaContext({ caseId: target.testCaseId ?? "", tab: target.qaTab ?? "Coverage", title: "" });
    }
    setWorkspaceMode("document");
  };

  const resetProjectScopedState = () => {
    setHarnessLaunch(undefined);
    setChatSessionId("");
    setMessages([
      {
        id: Date.now(),
        role: "assistant",
        text: stageIntro(activeStage),
      },
    ]);
    setInterviewProgress([]);
    setPendingActions([]);
    setProjectReadiness(undefined);
    setProjectWorkQueue(undefined);
    setUploadedDocuments([]);
    setAdoRemoteRefs({ wikiPages: [], workItems: [] });
    setAdoPreview(undefined);
    setAdoImportedDrafts([]);
    setAdoPublishResult(undefined);
    setReferenceMaterials([]);
    setSectionReferences([]);
    setSectionVersions([]);
    setStandardsDocuments([]);
    setTraceabilityMap({ blockers: [], links: [], nodes: [] });
    setAgentRuns([]);
    setContextualAgentSkills([]);
  };

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.railActiveTab, activeRailTab);
  }, [activeRailTab]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.activeProjectId, activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.adoPanelCollapsed, !adoPanelOpen);
  }, [adoPanelOpen]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.focusMode, focusMode);
  }, [focusMode]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.leftPanelCollapsed, leftPanelCollapsed);
  }, [leftPanelCollapsed]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.readinessCollapsed, !readinessOpen);
  }, [readinessOpen]);

  useEffect(() => {
    writeStoredPreference(uiPreferenceKeys.rightRailCollapsed, rightRailCollapsed);
  }, [rightRailCollapsed]);

  useLayoutEffect(() => {
    const routeDocument = documentsByStageState[activeStage].find(document => document.id === activeDocumentId);
    if (typeof window === "undefined" || !backendReady || currentProject?.id !== backendProjectId || (activeProjectId !== "default" && activeProjectId !== backendProjectId) || !routeDocument?.sections.some(section => section.id === selectedSectionId)) {
      return;
    }
    const params = new URLSearchParams();
    if (backendProjectId && backendProjectId !== "default") {
      params.set("project", backendProjectId);
    }
    params.set("stage", activeStage);
    params.set("doc", activeDocumentId);
    params.set("section", selectedSectionId);
    if (activeStage === "business" && selectedRequirementId) params.set("record", selectedRequirementId);
    if (activeStage === "business" && logicalArtifactId(activeDocumentId) === "api-contracts" && apiDocumentMode) params.set("contractView", "documents");
    if (workspaceMode !== "document") params.set("view", workspaceMode);
    if (workspaceMode === "pilot" && changeRoute.id) {
      params.set("change", changeRoute.id);
      if (changeRoute.diff) params.set("review", "diff");
    }
    if (harnessRunId) params.set("harnessRun", harnessRunId);
    if (workspaceMode === "project-chat" && projectReviewRunId) params.set("projectReview", projectReviewRunId);
    if (activeStage === "quality") {
      params.set("qaTab", qaContext.tab);
      if (qaContext.caseId) params.set("case", qaContext.caseId);
      if (qaDocumentMode) params.set("qaView", "documents");
    }
    if (activeStage === "hla") params.set("architectureView", selectedArchitectureView);
    const query = params.toString();
    const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      if (routeHydrated.current) window.history.pushState(null, "", nextUrl);
      else window.history.replaceState(null, "", nextUrl);
    }
    routeHydrated.current = true;
  }, [activeDocumentId, activeStage, activeProjectId, backendProjectId, currentProject?.id, documentsByStageState, selectedSectionId, selectedRequirementId, workspaceMode, qaContext.caseId, qaContext.tab, qaDocumentMode, apiDocumentMode, selectedArchitectureView, backendReady, harnessRunId, projectReviewRunId, changeRoute]);

  useEffect(() => {
    const handlePopState = () => {
      const next = readInitialUrlState();
      if (next.project) {
        setActiveProjectId(next.project);
      }
      if (next.stage) {
        setActiveStage(next.stage);
      }
      if (next.doc) {
        setActiveDocumentId(next.doc);
      }
      if (next.section) {
        setSelectedSectionId(next.section);
      }
      setHarnessRunId(next.harnessRunId ?? "");
      setProjectReview({ projectId: next.project ?? backendProjectId, runId: next.projectReviewRunId ?? "" });
      setWorkspaceMode(next.view ?? "document");
      setChangeRoute({ id: next.changeId ?? "", diff: Boolean(next.changeDiff) });
      setSelectedRequirementId(next.requirementId ?? "");
      setQaDocumentMode(next.qaDocuments ?? false);
      setApiDocumentMode(next.apiDocuments ?? false);
      setSelectedArchitectureView(next.architectureView ?? "Business");
      if (next.stage === "quality") setQaContext({ caseId: next.qaCase ?? "", tab: next.qaTab ?? "Coverage", title: "" });
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const handleCommandShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen((current) => !current);
      }
      if (event.key === "Escape") {
        setCommandPaletteOpen(false);
        setInboxOpen(false);
        setMonitorOpen(false);
      }
    };

    window.addEventListener("keydown", handleCommandShortcut);
    return () => window.removeEventListener("keydown", handleCommandShortcut);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadWorkbench = async () => {
      try {
        setBackendReady(false);
        setWorkbenchLoadError("");
        resetProjectScopedState();
        const response = await fetch(`/api/projects/${activeProjectId}/workbench`);
        const result = await readJsonResponse(response);

        if (!response.ok) {
          throw new Error(result.error ?? "Workbench load failed.");
        }

        if (cancelled) {
          return;
        }

        applyWorkbenchSnapshot(result as WorkbenchSnapshot);
        if (pendingPulledAdoImport?.projectId === String(result.project?.id ?? "")) {
          setAdoImportedDrafts(pendingPulledAdoImport.importedDrafts);
          setAdoMessage(pendingPulledAdoImport.message);
          setAdoStatus("synced");
          setProjectMessage(pendingPulledAdoImport.message);
          setAdoPanelOpen(true);
          setPendingPulledAdoImport(undefined);
        }
        setBackendReady(true);
        void loadLocalProjects();
      } catch (error) {
        if (cancelled) return;
        setBackendReady(false);
        setWorkbenchLoadError(error instanceof Error ? error.message : "Could not load this project.");
        setGovernanceMessage(error instanceof Error ? error.message : "Could not load backend workbench.");
        void loadLocalProjects();
      }
    };

    void loadWorkbench();

    return () => {
      cancelled = true;
    };
  }, [activeProjectId, loadAttempt]);

  useEffect(() => {
    if (!backendReady) {
      return;
    }

    void loadInbox();
    void loadAgentSkills();
    void loadAgentRuns(backendProjectId);
    void loadMonitorFindings(backendProjectId);
    void loadProjectReadiness(backendProjectId);
    void loadProjectWorkQueue(backendProjectId);
    let inboxRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleInboxRefresh = () => {
      clearTimeout(inboxRefreshTimer);
      inboxRefreshTimer = setTimeout(() => void loadInbox(), 250);
    };
    let monitorRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleMonitorRefresh = () => {
      clearTimeout(monitorRefreshTimer);
      monitorRefreshTimer = setTimeout(() => void loadMonitorFindings(backendProjectId), 250);
    };
    let readinessRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleReadinessRefresh = () => {
      clearTimeout(readinessRefreshTimer);
      readinessRefreshTimer = setTimeout(() => {
        void loadProjectReadiness(backendProjectId);
        void loadProjectWorkQueue(backendProjectId);
      }, 400);
    };

    const source = new EventSource("/api/events");
    const handleWorkbenchEvent = (raw: MessageEvent) => {
      let event: WorkbenchLiveEvent;
      try {
        event = JSON.parse(String(raw.data)) as WorkbenchLiveEvent;
      } catch {
        return;
      }

      if (event.type === "monitor.finding") {
        if (event.projectId === backendProjectId) {
          scheduleMonitorRefresh();
          scheduleReadinessRefresh();
          const finding = event.data?.finding;
          if (finding && finding.severity !== "info") {
            setGovernanceMessage(`Monitor: ${finding.title}`);
          }
        }
        return;
      }

      const action = event.data?.action;
      if ((event.type !== "action.created" && event.type !== "action.updated") || !action?.id) {
        return;
      }

      scheduleInboxRefresh();
      if (event.projectId === backendProjectId) {
        scheduleReadinessRefresh();
      }
      const isCurrentScope =
        event.projectId === backendProjectId || event.projectId === GLOBAL_STANDARDS_PROJECT_ID;
      if (!isCurrentScope) {
        return;
      }

      if (action.status === "pending") {
        setPendingActions((current) => [action, ...current.filter((item) => item.id !== action.id)]);
        if (event.type === "action.created" && action.payload?.webhookSource) {
          setGovernanceMessage(`New pending action from ADO webhook: ${action.title}`);
        } else if (event.type === "action.created" && isClarificationAction(action)) {
          setRightRailCollapsed(false);
          setActiveRailTab("Actions");
          setGovernanceMessage("The agent needs clarification before drafting. Answer in chat to resume.");
        }
      } else {
        setPendingActions((current) => current.filter((item) => item.id !== action.id));
        if (event.type === "action.updated" && action.payload?.autoApplied && !action.payload?.reverted) {
          setGovernanceMessage(`Agent auto-applied within policy: ${action.title}. Revert is available in the Actions rail.`);
        }
      }
      setGovernedActions((current) => upsertGovernedAction(current, action));
    };

    source.addEventListener("workbench", handleWorkbenchEvent);
    return () => {
      clearTimeout(inboxRefreshTimer);
      clearTimeout(monitorRefreshTimer);
      clearTimeout(readinessRefreshTimer);
      source.removeEventListener("workbench", handleWorkbenchEvent);
      source.close();
    };
  }, [backendProjectId, backendReady, currentRole]);

  useEffect(() => {
    if (!backendReady) {
      return;
    }
    void loadContextualAgentSkills();
  }, [activeStage, backendReady, currentDocument.id, selectedSection.id]);

  // Auto-scroll the conversation so the newest message (and streaming text)
  // stays visible; runs on every message update while the view is pinned.
  useEffect(() => {
    const element = chatScrollRef.current;
    if (!element || !chatAutoScrollPinnedRef.current) {
      return;
    }
    element.scrollTop = element.scrollHeight;
  }, [messages, isStreaming, workspaceMode]);

  useEffect(() => {
    if (!backendReady) return;
    const location = `${currentDocument.id}:${selectedSection.id}`;
    const previous = previousDocumentLocationRef.current;
    previousDocumentLocationRef.current = location;
    const workspace = documentWorkspaceRef.current;
    if (!workspace || !previous || previous === location) return;
    workspace.scrollTop = 0;
    if (window.matchMedia("(max-width: 900px)").matches) {
      const navigationHeight = document.querySelector(".mobile-nav-strip")?.getBoundingClientRect().height ?? 0;
      const top = workspace.getBoundingClientRect().top;
      if (top < navigationHeight || top > window.innerHeight) {
        window.scrollTo({ top: window.scrollY + top - navigationHeight - 12, behavior: "instant" });
      }
    }
  }, [backendReady, currentDocument.id, selectedSection.id]);

  useEffect(() => {
    if (!backendReady || activeStage !== "business") {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const [completenessRes, coverageRes] = await Promise.all([
          fetch(`/api/projects/${backendProjectId}/brs-completeness`),
          fetch(`/api/projects/${backendProjectId}/brs-frs-coverage`),
        ]);
        if (cancelled) {
          return;
        }
        if (completenessRes.ok) {
          setBrsCompleteness(((await completenessRes.json()).completeness ?? undefined) as BrsCompleteness);
        }
        if (coverageRes.ok) {
          setBrsFrsCoverage(((await coverageRes.json()).coverage ?? undefined) as BrsFrsCoverage);
        }
      } catch {
        // Alignment panels are advisory; ignore fetch failures.
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeStage, backendProjectId, backendReady, sectionBodies]);

  useEffect(() => {
    const firstDocument = documentsByStageState[activeStage][0];
    const currentStageDocument = documentsByStageState[activeStage].find(
      (document) => document.id === activeDocumentId,
    );
    if (!currentStageDocument) {
      // Scoped and unscoped ids ("project::brs" vs "brs") refer to the same
      // logical document; remap instead of discarding the deep-linked target.
      const logicalMatch = documentsByStageState[activeStage].find(
        (document) => logicalArtifactId(document.id) === logicalArtifactId(activeDocumentId),
      );
      setActiveDocumentId((logicalMatch ?? firstDocument).id);
      if (!logicalMatch) {
        setSelectedSectionId(firstDocument.sections[0].id);
      }
    }
    setChatSessionId("");
    setMessages([
      {
        id: Date.now(),
        role: "assistant",
        text: stageIntro(activeStage),
      },
    ]);
  }, [activeStage, documentsByStageState]);

  useEffect(() => {
    const document = documentsByStageState[activeStage].find((item) => item.id === activeDocumentId);
    if (document && !document.sections.some((section) => section.id === selectedSectionId)) {
      setSelectedSectionId(document.sections[0].id);
    }
  }, [activeDocumentId, activeStage, documentsByStageState, selectedSectionId]);

  useEffect(() => {
    if (!backendReady || (harnessEnabled && harnessRunId)) {
      return;
    }

    let cancelled = false;

    const ensureSession = async () => {
      try {
        const response = await fetch(`/api/projects/${backendProjectId}/chat/sessions`, {
          body: JSON.stringify({
            documentId: currentDocument.id,
            sectionId: selectedSection.id,
            stageKey: activeStage,
            title: `${activeStageConfig.title} / ${currentDocument.type} / ${selectedSection.title}`,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const result = await readJsonResponse(response);

        if (!response.ok) {
          throw new Error(result.error ?? "Could not create chat session.");
        }

        if (cancelled) {
          return;
        }

        setChatSessionId(String(result.session.id));
        const persistedMessages = (result.messages ?? []) as Array<{
          attachments?: string[];
          id: string;
          role: "assistant" | "user";
          text: string;
        }>;

        if (persistedMessages.length > 0) {
          setMessages(
            persistedMessages
              .filter((message) => message.role === "assistant" || message.role === "user")
              .map((message) => ({
                attachments: message.attachments,
                id: message.id,
                role: message.role,
                text: message.text,
              })),
          );
        } else {
          setMessages([
            {
              id: Date.now(),
              role: "assistant",
              text: activeInterviewQuestion,
            },
          ]);
        }
      } catch (error) {
        setGovernanceMessage(error instanceof Error ? error.message : "Chat session setup failed.");
      }
    };

    void ensureSession();

    return () => {
      cancelled = true;
    };
  }, [
    activeStage,
    activeStageConfig.title,
    activeInterviewQuestion,
    backendProjectId,
    backendReady,
    currentDocument.id,
    currentDocument.type,
    selectedSection.id,
    selectedSection.title,
    harnessEnabled,
    harnessRunId,
  ]);

  const applyWorkbenchDocuments = (
    documents: Array<{
      id: string;
      sections: Array<{
        body: string[];
        id: string;
        status: SectionStatus;
        sync?: SectionSyncMetadata;
        visuals?: SectionVisual[];
      }>;
    }>,
  ) => {
    if (!documents.length) {
      return;
    }

    setSectionBodies((current) => {
      const next = { ...current };
      for (const document of documents) {
        next[document.id] = {
          ...next[document.id],
          ...Object.fromEntries(document.sections.map((section) => [section.id, section.body])),
        };
      }
      return next;
    });

    setSectionStatuses((current) => {
      const next = { ...current };
      for (const document of documents) {
        next[document.id] = {
          ...next[document.id],
          ...Object.fromEntries(document.sections.map((section) => [section.id, section.status])),
        };
      }
      return next;
    });

    setSectionSyncStatuses((current) => {
      const next = { ...current };
      for (const document of documents) {
        next[document.id] = {
          ...next[document.id],
          ...Object.fromEntries(
            document.sections.map((section) => [
              section.id,
              section.sync ?? ({ syncStatus: "not posted" } satisfies SectionSyncMetadata),
            ]),
          ),
        };
      }
      return next;
    });

    setSectionVisuals((current) => {
      const next = { ...current };
      for (const document of documents) {
        next[document.id] = {
          ...next[document.id],
          ...Object.fromEntries(document.sections.map((section) => [section.id, section.visuals ?? []])),
        };
      }
      return next;
    });
  };

  const applyWorkbenchSnapshot = (snapshot: WorkbenchSnapshot) => {
    if (snapshot.project?.id) {
      setBackendProjectId(String(snapshot.project.id));
      writeStoredPreference(uiPreferenceKeys.activeProjectId, String(snapshot.project.id));
    }
    if (snapshot.project) {
      const project = snapshot.project;
      setCurrentProject(project);
      setLocalProjects((current) => {
        const remaining = current.filter((item) => item.id !== project.id);
        return [project, ...remaining].sort((left, right) =>
          String(right.updated_at ?? right.created_at ?? "").localeCompare(String(left.updated_at ?? left.created_at ?? "")),
        );
      });
    }
    if (snapshot.project?.current_role && !pendingRoleChangeRef.current) {
      setCurrentRole(String(snapshot.project.current_role));
    }
    setAdoOrganizationUrl(String(snapshot.project?.ado_org_url ?? ""));
    setAdoProjectReference(String(snapshot.project?.ado_project_reference ?? snapshot.project?.name ?? ""));
    if (snapshot.project?.sync_status && snapshot.project.sync_status !== "local") {
      setAdoStatus(String(snapshot.project.sync_status) as AdoSyncStatus);
    } else {
      setAdoStatus("unlinked");
    }
    setAdoRemoteRefs(normalizeRemoteRefs(snapshot.remoteRefs, snapshot.project as Record<string, unknown> | undefined));

    const loadedDocuments = buildDocumentsByStageFromSnapshot((snapshot.documents ?? []) as DocumentConfig[]);
    setDocumentsByStageState(loadedDocuments);
    setSectionStatuses(buildSectionStatusesForDocuments(loadedDocuments));
    setSectionBodies(buildSectionBodiesForDocuments(loadedDocuments));
    setSectionVisuals(buildSectionVisualsForDocuments(loadedDocuments));
    setSectionSyncStatuses({});
    applyWorkbenchDocuments(snapshot.documents ?? []);
    setGovernedActions((snapshot.governedActions ?? snapshot.pendingActions ?? []) as ProposedAction[]);
    setInterviewProgress((snapshot.interviewProgress ?? []) as StageInterviewProgress[]);
    setPendingActions((snapshot.pendingActions ?? []) as ProposedAction[]);
    setReferenceMaterials((snapshot.referenceMaterials ?? []) as ReferenceMaterial[]);
    setSectionReferences((snapshot.sectionReferences ?? []) as SectionReference[]);
    setSectionVersions((snapshot.sectionVersions ?? []) as SectionVersion[]);
    setStandardsDocuments((snapshot.standardsDocuments ?? []) as StandardsDocument[]);
    setTraceabilityMap(
      (snapshot.traceabilityMap as TraceabilityMap | undefined) ?? {
        blockers: [],
        links: [],
        nodes: [],
      },
    );
  };

  const reloadWorkbenchSnapshot = async () => {
    const response = await fetch(`/api/projects/${backendProjectId}/workbench`);
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Workbench refresh failed.");
    }
    applyWorkbenchSnapshot(result as WorkbenchSnapshot);
  };

  const refreshWorkbenchMetadata = async () => {
    const [versionsResponse, traceabilityResponse, referencesResponse] = await Promise.all([
      fetch(`/api/projects/${backendProjectId}/section-versions`),
      fetch(`/api/projects/${backendProjectId}/traceability-map`),
      fetch(`/api/projects/${backendProjectId}/reference-materials`),
    ]);

    if (versionsResponse.ok) {
      const result = await readJsonResponse(versionsResponse);
      setSectionVersions((result.sectionVersions ?? []) as SectionVersion[]);
    }

    if (traceabilityResponse.ok) {
      const result = await readJsonResponse(traceabilityResponse);
      setTraceabilityMap(
        (result.traceabilityMap as TraceabilityMap | undefined) ?? {
          blockers: [],
          links: [],
          nodes: [],
        },
      );
    }

    if (referencesResponse.ok) {
      const result = await readJsonResponse(referencesResponse);
      setReferenceMaterials((result.referenceMaterials ?? []) as ReferenceMaterial[]);
    }
  };

  const switchLocalProject = (projectId: string) => {
    if (!projectId || projectId === backendProjectId) {
      setProjectSwitcherOpen(false);
      return;
    }
    setProjectSwitcherOpen(false);
    setProjectMessage("");
    setHarnessRunId("");
    setProjectReviewRunId("");
    setActiveProjectId(projectId);
    setBackendProjectId(projectId);
    setSelectedRequirementId("");
  };

  const createLocalProject = async () => {
    const name = newProjectName.trim();
    if (!name) {
      setProjectMessage("Enter a project name before creating a local workbench project.");
      return;
    }
    setProjectBusyAction("create");
    setProjectMessage("");
    try {
      const response = await fetch("/api/projects", {
        body: JSON.stringify({ name }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not create local project.");
      }
      const project = result.project as LocalProject;
      setNewProjectName("");
      setLocalProjects((current) => [project, ...current.filter((item) => item.id !== project.id)]);
      setProjectMessage(`Created local project: ${project.name}.`);
      switchLocalProject(project.id);
    } catch (error) {
      setProjectMessage(error instanceof Error ? error.message : "Could not create local project.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const deleteLocalProject = async (project: LocalProject) => {
    const confirmed = window.confirm(
      `Delete project "${project.name}" permanently?\n\nThis removes its documents, sections, QA artifacts, governed actions, uploads, and audit history. This cannot be undone.`,
    );
    if (!confirmed) {
      return;
    }
    setProjectBusyAction("delete");
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not delete project.");
      }
      setLocalProjects((current) => current.filter((item) => item.id !== project.id));
      setProjectMessage(`Deleted project: ${project.name}.`);
      if (project.id === backendProjectId || project.id === activeProjectId) {
        setActiveProjectId("default-project");
        setBackendProjectId("default-project");
      }
      void loadLocalProjects();
    } catch (error) {
      setProjectMessage(error instanceof Error ? error.message : "Could not delete project.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const renameCurrentProject = async () => {
    const currentName = currentProject?.name ?? "Workbench Project";
    const name = window.prompt("Rename local workbench project", currentName)?.trim();
    if (!name || name === currentName) {
      return;
    }
    setProjectBusyAction("rename");
    try {
      const response = await fetch(`/api/projects/${backendProjectId}`, {
        body: JSON.stringify({ name }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not rename local project.");
      }
      const project = result.project as LocalProject;
      setCurrentProject(project);
      setLocalProjects((current) => current.map((item) => (item.id === project.id ? project : item)));
      setProjectMessage(`Renamed project to ${project.name}.`);
    } catch (error) {
      setProjectMessage(error instanceof Error ? error.message : "Could not rename local project.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const clearDownstreamStageContent = async () => {
    const projectName = currentProject?.name ?? "this project";
    const confirmed = window.confirm(
      `Clear Stages 2, 3, and 4 for "${projectName}"?\n\nThis clears BRS/FRS/API, HLA, QA document content, diagrams, approvals, publish status, QA artifacts, API contract state, traceability links, downstream chat/proposal history, work-item webhook state, monitor findings, imported drafts, and non-standards uploads. Stage 1 standards, project metadata, audit history, and ADO project linkage are kept.`,
    );
    if (!confirmed) {
      return;
    }

    setProjectBusyAction("clear-stages");
    setProjectMessage("");
    try {
      const response = await fetch(`/api/projects/${backendProjectId}/stage-content/clear`, {
        body: JSON.stringify({ actorRole: currentRole }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(result.error ?? "Could not clear downstream stage content.");
      }
      applyWorkbenchSnapshot(result.workbench as WorkbenchSnapshot);
      setActiveStage("business");
      setWorkspaceMode("assistant");
      setProjectSwitcherOpen(false);
      setChatSessionId("");
      setMessages([
        {
          id: Date.now(),
          role: "assistant",
          text: stageIntro("business"),
        },
      ]);
      setDraftMessage("");
      setUploadedDocuments([]);
      setAdoImportedDrafts([]);
      setAdoPreview(undefined);
      setAdoPublishResult(undefined);
      setMonitorFindings([]);
      setBrsCompleteness(undefined);
      setBrsFrsCoverage(undefined);
      setProjectMessage(
        `Cleared Stages 2-4: ${result.sectionsCleared ?? 0} sections, ${result.qaArtifactsCleared ?? 0} QA artifacts, ${result.governedActionsCleared ?? result.pendingActionsCleared ?? 0} governed actions, ${result.uploadsCleared ?? 0} upload(s).`,
      );
      setGovernanceMessage("Stages 2, 3, and 4 were reset. Stage 1 standards, project metadata, audit history, and ADO project linkage were kept.");
      window.dispatchEvent(new CustomEvent("qa-workbench-refresh"));
    } catch (error) {
      setProjectMessage(error instanceof Error ? error.message : "Could not clear downstream stage content.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const updateCurrentRole = (role: string) => {
    pendingRoleChangeRef.current = role;
    setCurrentRole(role);
    const defaultStage = defaultStageForRole(role) as StageKey;
    setGovernanceMessage(`Acting as ${role}. Your current work stays open.`);
    void fetch(`/api/projects/${backendProjectId}`, {
      body: JSON.stringify({ currentRole: role }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    })
      .then((response) => readJsonResponse(response).then((result) => ({ response, result })))
      .then(({ response, result }) => {
        if (!response.ok) {
          throw new Error(result.error ?? "Could not update project role.");
        }
        const project = result.project as LocalProject;
        setCurrentProject(project);
        setLocalProjects((current) => current.map((item) => (item.id === project.id ? project : item)));
        pendingRoleChangeRef.current = undefined;
      })
      .catch(() => {
        pendingRoleChangeRef.current = undefined;
        setProjectMessage("Role changed locally, but project metadata was not updated.");
      });
  };

  const addPrompt = (
    prompt: string,
    attachments: UploadedDocument[] = [],
    options: { clarificationActionId?: string; interviewMode?: boolean; templateDraftRequested?: boolean; replyContextKind?: ReplyContext["kind"] } = {},
    target?: { documentId: string; sectionId: string; stageKey: StageKey },
  ) => {
    setWorkspaceMode("assistant");
    void sendPromptToBackend(prompt, attachments, target, options);
  };

  const attachReferenceToSection = async (reference: ReferenceMaterial) => {
    const response = await fetch(`/api/documents/${currentDocument.id}/sections/${selectedSection.id}/references`, {
      body: JSON.stringify({ referenceId: reference.id }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      setGovernanceMessage(result.error ?? "Could not link reference to section.");
      return;
    }

    const linked = result.sectionReference as {
      createdAt?: string;
      documentId: string;
      id: string;
      referenceId: string;
      sectionId: string;
    };
    setSectionReferences((current) => [
      {
        created_at: linked.createdAt,
        document_id: linked.documentId,
        id: linked.id,
        reference_id: linked.referenceId,
        section_id: linked.sectionId,
        source: reference.source,
        title: reference.title,
        type: reference.type,
        url: reference.url,
      },
      ...current.filter((item) => item.id !== linked.id),
    ]);
    setGovernanceMessage(`Linked reference to section: ${reference.title}`);
  };

  const openInboxAction = (action: InboxActionItem) => {
    setInboxOpen(false);
    setWorkspaceMode("actions");
    const documentId = getActionDocumentId(action);
    const sectionId = getActionSectionId(action);
    const targetProjectId =
      action.projectId && action.projectId !== GLOBAL_STANDARDS_PROJECT_ID ? action.projectId : undefined;

    if (targetProjectId && targetProjectId !== backendProjectId) {
      setActiveProjectId(targetProjectId);
    }
    if (documentId) {
      const stageWithDocument = (Object.keys(documentsByStageState) as StageKey[]).find((stage) =>
        documentsByStageState[stage].some((document) => document.id === documentId),
      );
      if (stageWithDocument) {
        setActiveStage(stageWithDocument);
      }
      setActiveDocumentId(documentId);
      if (sectionId) {
        setSelectedSectionId(sectionId);
      }
    }
  };

  const sendDraftMessage = () => {
    const trimmedMessage = draftMessage.trim();
    if (!trimmedMessage && uploadedDocuments.length === 0) {
      return;
    }
    const replyContext = composerReplyContext;
    const target =
      replyContext.kind === "normal"
        ? undefined
        : {
            documentId: replyContext.documentId,
            sectionId: replyContext.sectionId,
            stageKey: replyContext.stageKey,
          };

    addPrompt(
      trimmedMessage || "Use the attached documents as source material for this stage.",
      uploadedDocuments,
      {
        clarificationActionId: replyContext.kind === "clarification" ? replyContext.actionId : undefined,
        interviewMode: replyContext.kind === "clarification" ? false : undefined,
        replyContextKind: replyContext.kind,
      },
      target,
    );
    setDraftMessage("");
    setUploadedDocuments([]);
  };

  const runBmadContribution = (contribution: BmadContribution) => {
    const targetDocument =
      (documentsByStageState[contribution.stageKey] ?? []).find(
        (document) =>
          document.id === contribution.targetDocumentId ||
          logicalArtifactId(document.id) === contribution.targetDocumentId,
      ) ?? currentDocument;
    const targetSection =
      targetDocument.sections.find((section) => section.id === contribution.targetSectionId) ??
      targetDocument.sections[0];
    const runtimeContribution: BmadContribution = {
      ...contribution,
      targetDocumentId: targetDocument.id,
      targetSectionId: targetSection.id,
      targetSectionTitle: targetSection.title,
    };

    setActiveStage(contribution.stageKey);
    setActiveDocumentId(targetDocument.id);
    setSelectedSectionId(targetSection.id);
    setWorkspaceMode("assistant");
    setGovernanceMessage(`BMAD ${contribution.workflowName} is drafting a governed proposal.`);
    void sendPromptToBackend(
      buildBmadPrompt(runtimeContribution),
      [],
      {
        documentId: targetDocument.id,
        sectionId: targetSection.id,
        stageKey: contribution.stageKey,
      },
      { interviewMode: false },
    );
  };

  const markClarificationAnsweredLocally = (
    actionId: string,
    answerText: string,
    resumedActionId?: string,
  ) => {
    const answeredAt = new Date().toISOString();
    const markAnswered = (action: ProposedAction): ProposedAction => ({
      ...action,
      appliedAt: action.appliedAt ?? answeredAt,
      payload: {
        ...action.payload,
        clarification: action.payload.clarification
          ? {
              ...action.payload.clarification,
              answeredAt: action.payload.clarification.answeredAt ?? answeredAt,
              answeredByRole: action.payload.clarification.answeredByRole ?? currentRole,
              answerText,
              resumedActionId: resumedActionId ?? action.payload.clarification.resumedActionId,
              status: "answered",
            }
          : action.payload.clarification,
      },
      status: "applied",
    });

    setPendingActions((current) => current.filter((item) => item.id !== actionId));
    setGovernedActions((current) => {
      const seed = current.length ? current : pendingActions;
      const existing = seed.find((item) => item.id === actionId) ?? pendingActions.find((item) => item.id === actionId);
      return existing ? upsertGovernedAction(seed, markAnswered(existing)) : current;
    });
  };

  const createChatSessionForPrompt = async (
    stageKey: StageKey,
    documentId: string,
    sectionId: string,
  ) => {
    const targetDocument =
      documentsByStageState[stageKey].find((document) => document.id === documentId) ?? currentDocument;
    const targetSection =
      targetDocument.sections.find((section) => section.id === sectionId) ?? selectedSection;
    const response = await fetch(`/api/projects/${backendProjectId}/chat/sessions`, {
      body: JSON.stringify({
        documentId,
        sectionId,
        stageKey,
        title: `${stages.find((stage) => stage.key === stageKey)?.title ?? stageKey} / ${targetDocument.type} / ${targetSection.title}`,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not create chat session.");
    }
    const sessionId = String(result.session?.id ?? "");
    if (!sessionId) {
      throw new Error("Could not create chat session.");
    }
    setChatSessionId(sessionId);
    return sessionId;
  };

  const sendPromptToBackend = async (
    prompt: string,
    attachments: UploadedDocument[] = [],
    target?: { documentId: string; sectionId: string; stageKey: StageKey },
    options: { clarificationActionId?: string; interviewMode?: boolean; templateDraftRequested?: boolean; replyContextKind?: ReplyContext["kind"] } = {},
  ) => {
    if (harnessEnabled && (options.templateDraftRequested || /^(draft|write|generate|prepare|derive|populate|fill|create|revise)\b/i.test(prompt.trim()))) {
      setHarnessLaunch({ workflowId: workflowForDocument(target?.documentId ?? currentDocument.id), objective: prompt || `Prepare ${currentDocument.title}` });
      setWorkspaceMode("home");
      return;
    }
    const userMessageId = `user-${Date.now()}`;
    const assistantMessageId = `assistant-${Date.now()}`;
    const promptText = prompt || "Use the attached documents as source material for this stage.";
    const promptStage = target?.stageKey ?? activeStage;
    const promptDocumentId = target?.documentId ?? currentDocument.id;
    const promptSectionId = target?.sectionId ?? selectedSection.id;
    const promptStageDocumentIds = new Set((documentsByStageState[promptStage] ?? []).map((document) => document.id));
    const pendingProposal = target ? undefined : selectedSectionPendingActions[0];

    setWorkspaceMode("assistant");
    setFocusMode(false);
    setLeftPanelCollapsed(false);
    chatAutoScrollPinnedRef.current = true;
    setMessages((current) => [
      ...current,
      {
        attachments: attachments.map((document) => document.name),
        id: userMessageId,
        role: "user",
        text: formatPromptForDisplay(promptText),
      },
      {
        id: assistantMessageId,
        role: "assistant",
        text: "",
      },
    ]);

    setIsStreaming(true);
    setStreamingMessageId(assistantMessageId);
    setGovernanceMessage("");
    let streamError: string | undefined;
    let createdStreamAction: ProposedAction | undefined;

    if (options.clarificationActionId) {
      setGovernanceMessage("Answer received. The specialist is drafting a governed proposal.");
    }

    try {
      const effectiveSessionId = chatSessionId || (await createChatSessionForPrompt(promptStage, promptDocumentId, promptSectionId));
      const response = await fetch(`/api/chat/sessions/${effectiveSessionId}/stream`, {
        body: JSON.stringify({
          context: {
            activeStage: promptStage,
            adoProjectReference,
            attachedUploadIds: attachments.map((document) => document.uploadId ?? document.id),
            clarificationActionId: options.clarificationActionId,
            currentDocumentId: promptDocumentId,
            currentRole,
            currentTestCaseId: promptStage === "quality" && !qaDocumentMode ? qaContext.caseId : undefined,
            currentQaTab: promptStage === "quality" && !qaDocumentMode ? qaContext.tab : undefined,
            currentArchitectureView: promptStage === "hla" ? selectedArchitectureView : undefined,
            interviewMode: options.interviewMode ?? true,
            templateDraftRequested: options.templateDraftRequested,
            pendingProposal: pendingProposal
              ? {
                  previewMode: pendingProposal.payload.previewMode,
                  text: formatProposedActionPreview(pendingProposal),
                  title: pendingProposal.title,
                  type: pendingProposal.type,
                  bddDrafts: pendingProposal.payload.bddDrafts ?? [],
                  visualDrafts: pendingProposal.payload.visualDrafts ?? [],
                }
              : undefined,
            projectId: backendProjectId,
            selectedSectionId: promptSectionId,
          },
          prompt: promptText,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      if (!response.ok || !response.body) {
        const result = await readJsonResponse(response);
        throw new Error(result.error ?? "Chat stream failed.");
      }

      await readSseStream(response.body, {
        onAction: (action) => {
          const targetedAction = {
            ...action,
            payload: {
              ...action.payload,
              documentId: action.payload.documentId ?? action.payload.targetDocumentId ?? promptDocumentId,
              sectionId: action.payload.sectionId ?? action.payload.targetSectionId ?? promptSectionId,
            },
          };
          if (
            targetedAction.payload.documentId &&
            targetedAction.payload.sectionId &&
            promptStageDocumentIds.has(targetedAction.payload.documentId)
          ) {
            setActiveStage(promptStage);
            setActiveDocumentId(targetedAction.payload.documentId);
            setSelectedSectionId(targetedAction.payload.sectionId);
          }
          setPendingActions((current) => [
            targetedAction,
            ...current.filter((item) => item.id !== targetedAction.id),
          ]);
          if (isClarificationAction(targetedAction)) {
            setRightRailCollapsed(false);
            setActiveRailTab("Actions");
            setGovernanceMessage("The agent needs clarification before drafting. Answer in chat to resume.");
          } else if (options.replyContextKind === "clarification" || options.replyContextKind === "interview_field") {
            createdStreamAction = targetedAction;
            setRightRailCollapsed(false);
            setActiveRailTab("Actions");
            setGovernanceMessage("Proposal created. Review it in Actions.");
            pushProcessResult("creating_proposal", "Proposal created - Review in Actions", "success", targetedAction.title);
          }
        },
        onDelta: (delta) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    text: `${message.text}${delta}`,
                  }
                : message,
            ),
          );
        },
        onStep: (step) => {
          if (step.name === "stage_interview.capture") {
            pushProcessResult("creating_proposal", "Input captured - next question ready", "success", selectedSection.title);
          }
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    steps: [
                      ...(message.steps ?? []).filter((item) => item.ordinal !== step.ordinal),
                      step,
                    ].sort((left, right) => left.ordinal - right.ordinal),
                  }
                : message,
            ),
          );
        },
        onDone: (payload) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    source: payload.source,
                    text: payload.text ?? message.text,
                  }
                : message,
            ),
          );
        },
        onError: (error) => {
          streamError = error;
          setGovernanceMessage(error);
        },
      });
      if (streamError) {
        throw new Error(streamError);
      }
      if (options.clarificationActionId) {
        pushProcessResult("creating_proposal", "Clarification answered - drafting proposal", "success", promptText);
        markClarificationAnsweredLocally(options.clarificationActionId, promptText, createdStreamAction?.id);
      }
      if (options.replyContextKind === "clarification" && options.clarificationActionId) {
        setActiveReplyContext((current) =>
          current.kind === "clarification" && current.actionId === options.clarificationActionId
            ? { kind: "normal" }
            : current,
        );
      } else if (options.replyContextKind === "interview_field") {
        setActiveReplyContext((current) => (current.kind === "interview_field" ? { kind: "normal" } : current));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chat stream failed.";
      const staleClarification =
        Boolean(options.clarificationActionId) &&
        /\b(?:no longer pending|already answered|already dismissed)\b/i.test(message);
      if (staleClarification) {
        setActiveReplyContext((current) =>
          current.kind === "clarification" && current.actionId === options.clarificationActionId
            ? { kind: "normal" }
            : current,
        );
        setPendingActions((current) => current.filter((item) => item.id !== options.clarificationActionId));
        setGovernanceMessage("That clarification was already answered or dismissed. I refreshed the workbench state.");
      } else {
        setGovernanceMessage(message);
      }
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMessageId
            ? {
                ...item,
                text: staleClarification
                  ? "That clarification was already answered or dismissed. I refreshed the workbench state."
                  : message,
              }
            : item,
        ),
      );
    } finally {
      setIsStreaming(false);
      setStreamingMessageId(null);
      void reloadWorkbenchSnapshot().catch(() => undefined);
      void loadAgentRuns(backendProjectId);
    }
  };

  const handleDocumentUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    await uploadFiles(files);
    event.target.value = "";
  };

  const handleComposerPaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboardFiles = extractClipboardFiles(event);

    if (!clipboardFiles.length) {
      return;
    }

    event.preventDefault();
    await uploadFiles(clipboardFiles);
  };

  const uploadFiles = async (files: File[]) => {
    if (!files.length) {
      return;
    }
    if (activeStage === "standards" && currentRole !== "Admin") { setGovernanceMessage("Only Admin can add sources to the global standards baseline."); return; }

    for (const file of files) {
      const localId = `${file.name}-${file.size}-${file.lastModified}`;
      const pendingDocument: UploadedDocument = {
        id: localId,
        indexingStatus: "uploading",
        name: file.name,
        size: formatFileSize(file.size),
        type: file.name.split(".").pop()?.toUpperCase() || "DOC",
      };

      setUploadedDocuments((current) => {
        const existingIds = new Set(current.map((document) => document.id));
        return existingIds.has(localId) ? current : [...current, pendingDocument];
      });

      try {
        const formData = new FormData();
        formData.append("file", file);
        const uploadResponse = await fetch(`/api/projects/${activeStage === "standards" ? GLOBAL_STANDARDS_PROJECT_ID : backendProjectId}/uploads`, {
          body: formData,
          headers: { "X-Workbench-Role": currentRole },
          method: "POST",
        });
        const uploadResult = await readJsonResponse(uploadResponse);

        if (!uploadResponse.ok) {
          throw new Error(uploadResult.error ?? "Upload failed.");
        }

        const uploaded = uploadResult.upload;
        setUploadedDocuments((current) =>
          current.map((document) =>
            document.id === localId
              ? {
                  ...document,
                  id: String(uploaded.id),
                  indexingStatus: String(uploaded.indexing_status ?? "stored"),
                  uploadId: String(uploaded.id),
                }
              : document,
          ),
        );

        void indexUploadedDocument(String(uploaded.id), file.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : "upload failed";
        setUploadedDocuments((current) =>
          current.map((document) =>
            document.id === localId
              ? {
                  ...document,
                  indexingStatus: message,
                }
              : document,
          ),
        );
        pushProcessResult("uploading", "Document upload failed", "error", `${file.name}: ${message}`);
      }
    }
  };

  const refreshStandardsDocuments = async () => {
    const response = await fetch("/api/standards-documents");
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not load standards documents.");
    }
    setStandardsDocuments((result.standardsDocuments ?? []) as StandardsDocument[]);
  };

  const createStandardsDocument = async (
    category: StandardsDocumentCategory,
    file: File,
    metadata?: { description?: string; title?: string },
  ) => {
    const formData = new FormData();
    formData.append("category", category);
    formData.append("title", metadata?.title?.trim() || file.name);
    formData.append("description", metadata?.description?.trim() || "");
    formData.append("file", file, file.name);

    const response = await fetch("/api/standards-documents", {
      body: formData,
      headers: { "X-Workbench-Role": currentRole },
      method: "POST",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not upload standards document.");
    }
    setStandardsDocuments((current) => [
      result.standardsDocument as StandardsDocument,
      ...current.filter((document) => document.id !== result.standardsDocument.id),
    ]);
    setStandardsDocumentMessage(`Uploaded ${file.name}.`);
  };

  const updateStandardsDocument = async (
    standardsDocumentId: string,
    patch: { category?: StandardsDocumentCategory; description?: string; title?: string },
  ) => {
    const response = await fetch(`/api/standards-documents/${standardsDocumentId}`, {
      body: JSON.stringify(patch),
      headers: { "Content-Type": "application/json", "X-Workbench-Role": currentRole },
      method: "PATCH",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not update standards document.");
    }
    setStandardsDocuments((current) =>
      current.map((document) =>
        document.id === standardsDocumentId ? (result.standardsDocument as StandardsDocument) : document,
      ),
    );
    setStandardsDocumentMessage("Standards document updated.");
  };

  const replaceStandardsDocumentFile = async (standardsDocumentId: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file, file.name);
    const response = await fetch(`/api/standards-documents/${standardsDocumentId}/file`, {
      body: formData,
      headers: { "X-Workbench-Role": currentRole },
      method: "PUT",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not replace standards document file.");
    }
    setStandardsDocuments((current) =>
      current.map((document) =>
        document.id === standardsDocumentId ? (result.standardsDocument as StandardsDocument) : document,
      ),
    );
    setStandardsDocumentMessage(`Replaced file with ${file.name}.`);
  };

  const deleteStandardsDocument = async (standardsDocumentId: string) => {
    const target = standardsDocuments.find((document) => document.id === standardsDocumentId);
    if (target && !window.confirm(`Delete "${target.title}" from standards documents?`)) {
      return;
    }
    const response = await fetch(`/api/standards-documents/${standardsDocumentId}`, {
      headers: { "X-Workbench-Role": currentRole },
      method: "DELETE",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(result.error ?? "Could not delete standards document.");
    }
    setStandardsDocuments((current) => current.filter((document) => document.id !== standardsDocumentId));
    setStandardsDocumentMessage("Standards document deleted.");
  };

  const removeUploadedDocument = (documentId: string) => {
    setUploadedDocuments((current) => current.filter((document) => document.id !== documentId));
  };

  const indexUploadedDocument = async (uploadId: string, documentName?: string) => {
    setUploadedDocuments((current) =>
      current.map((document) =>
        document.uploadId === uploadId || document.id === uploadId
          ? { ...document, indexingStatus: "indexing" }
          : document,
      ),
    );

    const response = await fetch(`/api/uploads/${uploadId}/index`, { method: "POST" });
    const result = await readJsonResponse(response);
    const nextStatus = response.ok
      ? String(result.upload?.indexing_status ?? "indexed")
      : result.error ?? "indexing failed";
    setUploadedDocuments((current) =>
      current.map((document) =>
        document.uploadId === uploadId || document.id === uploadId
          ? {
              ...document,
              indexingStatus: nextStatus,
            }
          : document,
      ),
    );
    const indexedDocument = uploadedDocuments.find(
      (document) => document.uploadId === uploadId || document.id === uploadId,
    );
    pushProcessResult(
      "indexing_document",
      response.ok ? "Document read" : "Document indexing failed",
      response.ok ? "success" : "error",
      `${documentName ?? indexedDocument?.name ?? "Upload"}: ${nextStatus}`,
    );
  };

  const updateSelectedStatus = async (status: SectionStatus) => {
    if (sectionSaveState !== "saved") { setGovernanceMessage("Save the section before requesting a review or approval."); return; }
    try {
    if (status === "Approved") {
      const approvalResponse = await fetch(
        `/api/documents/${currentDocument.id}/sections/${selectedSection.id}/approvals`,
        {
        body: JSON.stringify({ actorRole: currentRole, decision: "approved", expectedRevision: selectedSection.revision }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        },
      );
      const approvalResult = await readJsonResponse(approvalResponse);

      if (!approvalResponse.ok || !approvalResult.validation?.pass) {
        setGovernanceMessage(
          `Section approval blocked: ${(approvalResult.validation?.reasons ?? [approvalResult.error ?? "Gate failed."]).join(" ")}`,
        );
        return;
      }

      const approvedSection = approvalResult.section as
        | { id: string; status: SectionStatus; sync?: SectionSyncMetadata }
        | undefined;
      if (approvedSection?.sync) {
        setSectionSyncStatuses((current) => ({
          ...current,
          [currentDocument.id]: {
            ...current[currentDocument.id],
            [selectedSection.id]: approvedSection.sync ?? { syncStatus: "not posted" },
          },
        }));
      }
      void refreshWorkbenchMetadata().catch(() => undefined);
    }

    if (status !== "Approved") {
      const response = await fetch(`/api/documents/${currentDocument.id}/sections/${selectedSection.id}/status`, {
        body: JSON.stringify({ actorRole: currentRole, status }),
        headers: { "Content-Type": "application/json" }, method: "POST",
      });
      const result = await readJsonResponse(response);
      if (!response.ok) throw new Error(result.error ?? "Could not update the section status.");
    }
    setSectionStatuses((current) => ({
      ...current,
      [currentDocument.id]: {
        ...current[currentDocument.id],
        [selectedSection.id]: status,
      },
    }));
    setGovernanceMessage(status === "Approved" ? "Approval recorded for this revision." : status === "Reviewed" ? "Section saved and queued for review." : "Section reopened as a draft.");
    void refreshWorkbenchMetadata();
    } catch (error) { setGovernanceMessage(error instanceof Error ? error.message : "Could not update the section status."); }
  };

  const updateQualityCheck = async (label: string, state: QualityState) => {
    const response = await fetch(`/api/documents/${currentDocument.id}/quality-checks`, {
      body: JSON.stringify({ actorRole: currentRole, label, state }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    const result = await readJsonResponse(response);
    if (!response.ok) {
      setGovernanceMessage(result.error ?? "Could not update the quality check.");
      return;
    }
    setGovernanceMessage(state === "pass" ? "Quality check marked reviewed." : "Quality check status updated.");
    await reloadWorkbenchSnapshot();
  };

  const buildAdoSnapshot = () => {
    const documents = Object.entries(documentsByStageState).flatMap(([stageKey, documentsForStage]) =>
      documentsForStage.map((document) => ({
        approver: document.approver,
        comments: document.comments,
        gate: document.gate,
        id: document.id,
        owner: document.owner,
        qualityChecks: document.qualityChecks,
        sections: document.sections.map((section) => ({
          badges: section.badges,
          body: sectionBodies[document.id]?.[section.id] ?? section.body,
          id: section.id,
          status: sectionStatuses[document.id]?.[section.id] ?? section.status,
          title: section.title,
          visuals: sectionVisuals[document.id]?.[section.id] ?? section.visuals ?? [],
        })),
        stageKey,
        summary: document.summary,
        title: document.title,
        traceability: document.traceability,
        type: document.type,
      })),
    );

    return {
      apiContracts: [],
      generatedAt: new Date().toISOString(),
      organizationUrl: adoOrganizationUrl,
      projectId: backendProjectId,
      projectReference: adoProjectReference,
      publishMode: "draft-and-approved",
      stages: stages.map((stage) => ({
        gate: stage.gate,
        key: stage.key,
        owner: stage.owner,
        title: stage.title,
      })),
      documents,
    };
  };

  const postAdo = async (endpoint: string, payload: Record<string, unknown>) => {
    const response = await fetch(endpoint, {
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      const blockers = Array.isArray(result.blockers) ? ` ${result.blockers.join(" ")}` : "";
      throw new Error(`${result.error ?? "Azure DevOps request failed."}${blockers}`);
    }

    return result;
  };

  const runAdoAction = async (
    action: string,
    task: () => Promise<void>,
  ) => {
    setAdoBusyAction(action);
    setAdoMessage("Working with Azure DevOps...");

    try {
      await task();
      pushProcessResult("syncing_ado", adoBusyProcess(action).label, "success", "ADO workspace state refreshed.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Azure DevOps action failed.";
      setAdoStatus("error");
      setAdoMessage(message);
      pushProcessResult("syncing_ado", adoBusyProcess(action).label, "error", message);
    } finally {
      setAdoBusyAction("");
    }
  };

  const searchAdoProjectsFromSwitcher = async () => {
    if (!adoOrganizationUrl.trim()) {
      setAdoProjectSearchMessage("Enter an Azure DevOps organization URL before searching.");
      return;
    }

    setProjectBusyAction("ado-search");
    setAdoProjectSearchMessage("");

    try {
      const result = await postAdo("/api/ado/projects/search", {
        limit: 25,
        organizationUrl: adoOrganizationUrl,
        query: adoProjectSearchQuery,
      });
      const projects = (result.projects ?? []) as AdoProjectSearchResult[];
      const mockNote = result.mockMode
        ? " ADO mock mode is active (ADO_MOCK_MODE=true) — results come from the local mock catalog, not your real organization."
        : "";
      setAdoProjectSearchResults(projects);
      setAdoProjectSearchMessage(
        projects.length
          ? `Found ${projects.length} ADO project${projects.length === 1 ? "" : "s"}.${mockNote}`
          : `No ADO projects matched that search.${mockNote}`,
      );
    } catch (error) {
      setAdoProjectSearchResults([]);
      setAdoProjectSearchMessage(error instanceof Error ? error.message : "ADO project search failed.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const pullAdoProjectFromSwitcher = async (project: AdoProjectSearchResult) => {
    const projectReference = project.name || project.id;

    if (!projectReference) {
      setAdoProjectSearchMessage("Selected ADO project does not include a usable name or id.");
      return;
    }

    setProjectBusyAction(`ado-pull:${project.id ?? project.name}`);
    setProjectMessage("");

    try {
      const result = await postAdo("/api/ado/projects/pull", {
        organizationUrl: adoOrganizationUrl,
        projectId: project.id,
        projectReference,
      });
      const projectId = String(result.projectId ?? result.project?.id ?? "");
      const importedDrafts = (result.importedDrafts ?? []) as AdoImportedDraft[];
      const message = importedDrafts.length
        ? `Pulled ${projectReference}; ${importedDrafts.length} wiki draft${importedDrafts.length === 1 ? "" : "s"} ready for review.`
        : `Pulled ${projectReference}; no configured wiki pages were found.`;
      const pulledProject = (result.project ?? result.workbench?.project) as LocalProject | undefined;

      if (pulledProject) {
        setCurrentProject(pulledProject);
        setLocalProjects((current) => {
          const remaining = current.filter((item) => item.id !== pulledProject.id);
          return [pulledProject, ...remaining].sort((left, right) =>
            String(right.updated_at ?? right.created_at ?? "").localeCompare(String(left.updated_at ?? left.created_at ?? "")),
          );
        });
        setAdoOrganizationUrl(String(pulledProject.ado_org_url ?? adoOrganizationUrl));
        setAdoProjectReference(String(pulledProject.ado_project_reference ?? pulledProject.ado_project_name ?? projectReference));
      } else {
        setAdoProjectReference(projectReference);
      }

      setAdoImportedDrafts(importedDrafts);
      setAdoRemoteRefs(normalizeRemoteRefs(result.remoteRefs as AdoRemoteRefs | undefined, result.project));
      setAdoStatus("synced");
      setAdoMessage(message);
      setProjectMessage(message);
      setAdoProjectSearchMessage(message);
      setAdoPanelOpen(true);
      setProjectSwitcherOpen(false);

      if (projectId && projectId !== backendProjectId) {
        setPendingPulledAdoImport({ importedDrafts, message, projectId });
        setActiveProjectId(projectId);
        setBackendProjectId(projectId);
        writeStoredPreference(uiPreferenceKeys.activeProjectId, projectId);
      } else {
        setPendingPulledAdoImport(undefined);
      }

      void loadLocalProjects();
    } catch (error) {
      setProjectMessage(error instanceof Error ? error.message : "Could not pull ADO project.");
    } finally {
      setProjectBusyAction("");
    }
  };

  const mergeAdoRemoteRefs = (incoming?: AdoRemoteRefs) => {
    if (!incoming) {
      return;
    }

    setAdoRemoteRefs((current) => ({
      bugs: mergeRemoteRefLists(current.bugs, incoming.bugs),
      project: incoming.project ?? current.project,
      sectionPublish: incoming.sectionPublish ?? current.sectionPublish,
      testCases: mergeRemoteRefLists(current.testCases, incoming.testCases),
      testPlans: mergeRemoteRefLists(current.testPlans, incoming.testPlans),
      testRuns: mergeRemoteRefLists(current.testRuns, incoming.testRuns),
      testSuites: mergeRemoteRefLists(current.testSuites, incoming.testSuites),
      visualAttachments: mergeRemoteRefLists(current.visualAttachments, incoming.visualAttachments),
      wiki: incoming.wiki ?? current.wiki,
      wikiPages: mergeRemoteRefLists(current.wikiPages, incoming.wikiPages),
      workItems: mergeRemoteRefLists(current.workItems, incoming.workItems),
    }));
  };

  const resolveAdoProject = () =>
    runAdoAction("resolve", async () => {
      const result = await postAdo("/api/ado/projects/resolve", {
        organizationUrl: adoOrganizationUrl,
        projectId: backendProjectId,
        projectReference: adoProjectReference,
      });

      if (result.status === "missing") {
        setAdoStatus("unlinked");
        setAdoMessage("Project was not found in ADO. Preview creation before creating it.");
        return;
      }

      mergeAdoRemoteRefs(result.remoteRefs as AdoRemoteRefs | undefined);
      setAdoStatus("linked existing");
      setAdoMessage(`Linked to existing ADO project: ${result.project?.name ?? adoProjectReference}.`);
    });

  const previewAdoProjectCreate = () =>
    runAdoAction("preview", async () => {
      const result = await postAdo("/api/ado/projects/create-preview", {
        organizationUrl: adoOrganizationUrl,
        processName: "Agile",
        projectId: backendProjectId,
        projectReference: adoProjectReference,
      });

      setAdoPreview(result as AdoPreview);
      setAdoStatus("create-ready");
      setAdoMessage("Create preview is ready. Creation still requires confirmation and server ADO_PAT.");
    });

  const createAdoProjectFromPreview = () =>
    runAdoAction("create", async () => {
      if (!window.confirm(`Create Azure DevOps project "${adoProjectReference}" using the Agile process?`)) {
        setAdoMessage("Project creation cancelled.");
        return;
      }

      setAdoStatus("creating");
      const result = await postAdo("/api/ado/projects/create", {
        organizationUrl: adoOrganizationUrl,
        processName: "Agile",
        projectId: backendProjectId,
        projectReference: adoProjectReference,
      });

      setAdoStatus("linked existing");
      mergeAdoRemoteRefs(result.remoteRefs as AdoRemoteRefs | undefined);
      setAdoMessage(`Created and linked ADO project: ${result.project?.name ?? adoProjectReference}.`);
    });

  const importFromAdo = () =>
    runAdoAction("import", async () => {
      const result = await postAdo("/api/ado/wiki/pull", {
        organizationUrl: adoOrganizationUrl,
        projectId: backendProjectId,
        projectReference: adoProjectReference,
      });
      const importedDrafts = (result.importedDrafts ?? []) as AdoImportedDraft[];

      setAdoImportedDrafts(importedDrafts);
      mergeAdoRemoteRefs(result.remoteRefs as AdoRemoteRefs | undefined);
      setAdoStatus("synced");
      setAdoMessage(
        importedDrafts.length
          ? `Imported ${importedDrafts.length} wiki page draft${importedDrafts.length === 1 ? "" : "s"} from ADO.`
          : "No configured wiki pages were found in ADO.",
      );
    });

  const publishToAdo = () =>
    runAdoAction("publish", async () => {
      const result = await postAdo("/api/ado/sync/publish-all", {
        organizationUrl: adoOrganizationUrl,
        projectId: backendProjectId,
        projectReference: adoProjectReference,
        publishMode: "draft-and-approved",
        snapshot: buildAdoSnapshot(),
      });

      setAdoPublishResult(result as AdoPublishResult);
      mergeAdoRemoteRefs((result as AdoPublishResult).remoteRefs);
      setAdoStatus("synced");
      setAdoMessage("Published wiki pages and Agile board work items to ADO.");
    });

  const postSelectedSectionToAdo = async () => {
    setGovernanceMessage("");
    setActiveLocalProcess({
      detail: selectedSection.title,
      id: `ado-section-${currentDocument.id}-${selectedSection.id}`,
      kind: "syncing_ado",
      label: "Posting section to ADO",
      next: "The section link and sync status will update when publish completes.",
      status: "running",
      steps: [
        { label: "Checking section readiness", status: "done" },
        { label: "Publishing wiki page", status: "active" },
        { label: "Updating ADO link", status: "pending" },
      ],
    });
    setSectionSyncStatuses((current) => ({
      ...current,
      [currentDocument.id]: {
        ...current[currentDocument.id],
        [selectedSection.id]: {
          ...(current[currentDocument.id]?.[selectedSection.id] ?? { syncStatus: "not posted" }),
          syncStatus: "not posted",
        },
      },
    }));

    try {
      const response = await fetch("/api/ado/wiki/push-section", {
        body: JSON.stringify({
          documentId: currentDocument.id,
          organizationUrl: adoOrganizationUrl,
          projectId: backendProjectId,
          projectReference: adoProjectReference,
          actorRole: currentRole,
          sectionId: selectedSection.id,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse(response);

      if (!response.ok) {
        const blockers = Array.isArray(result.blockers) ? ` ${result.blockers.join(" ")}` : "";
        throw new Error(`${result.error ?? "Section publish failed."}${blockers}`);
      }

      const sync = result.sync as SectionSyncMetadata;
      mergeAdoRemoteRefs(result.remoteRefs as AdoRemoteRefs | undefined);
      setSectionSyncStatuses((current) => ({
        ...current,
        [currentDocument.id]: {
          ...current[currentDocument.id],
          [selectedSection.id]: sync,
        },
      }));
      if (result.section && typeof result.section === "object" && Array.isArray((result.section as Section).visuals)) {
        setSectionVisuals((current) => ({
          ...current,
          [currentDocument.id]: {
            ...current[currentDocument.id],
            [selectedSection.id]: ((result.section as Section).visuals ?? []).map((visual: SectionVisual) => ({
              ...visual,
              adoSyncStatus: visual.adoAttachmentPath || visual.adoAttachmentUrl ? "posted" : visual.adoSyncStatus ?? "not posted",
            })),
          },
        }));
      }
      setAdoStatus("synced");
      setAdoMessage(`Posted ${selectedSection.title} to ${result.pagePath}.`);
      setGovernanceMessage(`Section posted to ADO: ${selectedSection.title}.`);
      pushProcessResult("syncing_ado", "Section posted to ADO", "success", selectedSection.title);
      void refreshWorkbenchMetadata().catch(() => undefined);
    } catch (error) {
      setSectionSyncStatuses((current) => ({
        ...current,
        [currentDocument.id]: {
          ...current[currentDocument.id],
          [selectedSection.id]: {
            ...(current[currentDocument.id]?.[selectedSection.id] ?? { syncStatus: "not posted" }),
            syncStatus: "post failed",
          },
        },
      }));
      const message = error instanceof Error ? error.message : "Section publish failed.";
      setGovernanceMessage(message);
      pushProcessResult("syncing_ado", "Section publish failed", "error", message);
    } finally {
      setActiveLocalProcess(undefined);
    }
  };

  const applyImportedDraft = (draft: AdoImportedDraft) => {
    const document = Object.values(documentsByStageState)
      .flat()
      .find((item) => item.id === draft.documentId || logicalArtifactId(item.id) === draft.documentId);

    if (!document) {
      setAdoStatus("sync conflict");
      setAdoMessage(`Imported page ${draft.pagePath} does not map to a local document.`);
      return;
    }

    setSectionBodies((current) => {
      const nextDocumentBodies = { ...current[document.id] };

      for (const importedSection of draft.sections) {
        const matchingSection = document.sections.find(
          (section) => section.title.toLowerCase() === importedSection.title.toLowerCase(),
        );

        if (matchingSection) {
          nextDocumentBodies[matchingSection.id] = importedSection.body;
        }
      }

      if (!draft.sections.length) {
        nextDocumentBodies[document.sections[0].id] = [draft.content ?? "Imported page was empty."];
      }

      return {
        ...current,
        [document.id]: nextDocumentBodies,
      };
    });

    setSectionStatuses((current) => {
      const nextDocumentStatuses = { ...current[document.id] };

      for (const importedSection of draft.sections) {
        const matchingSection = document.sections.find(
          (section) => section.title.toLowerCase() === importedSection.title.toLowerCase(),
        );

        if (matchingSection) {
          nextDocumentStatuses[matchingSection.id] = "Draft";
        }
      }

      return {
        ...current,
        [document.id]: nextDocumentStatuses,
      };
    });

    setAdoStatus("synced");
    setAdoMessage(`Applied imported ADO draft from ${draft.pagePath}.`);
  };

  const applyProposedAction = async (action: ProposedAction, expectedReviewRevision?: number) => {
    if (busyActionIds.has(action.id)) {
      return;
    }
    setBusyActionIds((current) => new Set(current).add(action.id));
    setActiveLocalProcess({
      detail: action.title,
      id: `apply-${action.id}`,
      kind: "applying_action",
      label: "Applying governed proposal",
      next: "The document will update only if governance validation passes.",
      status: "running",
      steps: proposalSteps("applying"),
    });

    try {
    const harnessVersion = action.payload.harnessSource ? (await (await fetch(`/api/projects/${backendProjectId}/harness/runs/${action.payload.harnessSource.runId}`, { headers: { "x-workbench-role": currentRole } })).json()).run?.version : undefined;
    const response = await fetch(`/api/chat/actions/${action.id}/apply`, {
      body: JSON.stringify({
        actorRole: currentRole,
        documentId: action.payload.documentId ?? currentDocument.id,
        sectionId: action.payload.sectionId ?? selectedSection.id,
        expectedRunVersion: harnessVersion,
        expectedReviewRevision,
      }),
      headers: { "Content-Type": "application/json", ...(action.payload.harnessSource ? { "Idempotency-Key": crypto.randomUUID() } : {}) },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      const blockers = Array.isArray(result.blockers) ? ` ${result.blockers.join(" ")}` : "";
      setGovernanceMessage(`${result.error ?? "Could not apply proposed action."}${blockers}`);
      pushProcessResult("applying_action", "Apply blocked", "error", result.error ?? "Governance validation blocked the action.");
      if (response.status === 409 && action.payload.templateSource) await reloadWorkbenchSnapshot();
      return;
    }

    if (result.updatedSection) {
      const updated = result.updatedSection as {
        body: string[];
        documentId: string;
        id: string;
        status: SectionStatus;
      };
      setSectionBodies((current) => ({
        ...current,
        [updated.documentId]: {
          ...current[updated.documentId],
          [updated.id]: updated.body,
        },
      }));
      setSectionStatuses((current) => ({
        ...current,
        [updated.documentId]: {
          ...current[updated.documentId],
          [updated.id]: updated.status,
        },
      }));
    }

    const updatedVisuals = (result.updatedVisuals ?? []) as SectionVisual[];
    if (updatedVisuals.length) {
      setSectionVisuals((current) => {
        const next = { ...current };
        for (const visual of updatedVisuals) {
          const documentVisuals = next[visual.documentId] ?? {};
          const sectionVisualsForSection = documentVisuals[visual.sectionId] ?? [];
          next[visual.documentId] = {
            ...documentVisuals,
            [visual.sectionId]: [
              ...sectionVisualsForSection.filter((item) => item.id !== visual.id),
              visual,
            ],
          };
        }
        return next;
      });
    }

    if (result.updatedQa) {
      window.dispatchEvent(new CustomEvent("qa-workbench-refresh", { detail: result.updatedQa }));
    }

    const appliedAction = (result.action ?? { ...action, status: "applied" }) as ProposedAction;
    setGovernedActions((current) => upsertGovernedAction(current.length ? current : pendingActions, appliedAction));
    setPendingActions((current) => current.filter((item) => item.id !== action.id));
    const plantUmlVisuals = updatedVisuals.filter((visual) => visual.kind === "plantuml");
    const renderedCount = plantUmlVisuals.filter((visual) => visual.renderStatus === "rendered").length;
    setGovernanceMessage(
      plantUmlVisuals.length
        ? renderedCount === plantUmlVisuals.length
          ? `Applied proposal and rendered ${renderedCount} diagram${renderedCount === 1 ? "" : "s"}: ${action.title}`
          : `Applied proposal. ${plantUmlVisuals.length - renderedCount} PlantUML diagram${plantUmlVisuals.length - renderedCount === 1 ? "" : "s"} still need a renderer configuration.`
        : `Applied proposal: ${action.title}`,
    );
    pushProcessResult("applying_action", "Applied proposal", "success", action.title);
    void refreshWorkbenchMetadata().catch(() => undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not apply proposed action.";
      setGovernanceMessage(message);
      pushProcessResult("applying_action", "Apply failed", "error", message);
    } finally {
      setBusyActionIds((current) => {
        const next = new Set(current);
        next.delete(action.id);
        return next;
      });
      setActiveLocalProcess(undefined);
    }
  };

  const revertProposedAction = async (action: ProposedAction) => {
    const response = await fetch(`/api/chat/actions/${action.id}/revert`, {
      body: JSON.stringify({ actorRole: currentRole }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      setGovernanceMessage(result.error ?? "Could not revert applied action.");
      return;
    }

    if (result.updatedSection) {
      const updated = result.updatedSection as {
        body: string[];
        documentId: string;
        id: string;
        status: SectionStatus;
      };
      setSectionBodies((current) => ({
        ...current,
        [updated.documentId]: {
          ...current[updated.documentId],
          [updated.id]: updated.body,
        },
      }));
      setSectionStatuses((current) => ({
        ...current,
        [updated.documentId]: {
          ...current[updated.documentId],
          [updated.id]: updated.status,
        },
      }));
    }

    const revertedAction = (result.action ?? action) as ProposedAction;
    setGovernedActions((current) => upsertGovernedAction(current.length ? current : pendingActions, revertedAction));
    setGovernanceMessage(`Reverted: ${action.title}`);
  };

  const triageWebhookCommentAction = async (action: ProposedAction) => {
    if (triagingActionIds.has(action.id)) {
      return;
    }
    setTriagingActionIds((current) => new Set(current).add(action.id));
    setActiveLocalProcess({
      detail: action.title,
      id: `triage-${action.id}`,
      kind: "creating_proposal",
      label: "Triaging comment with agent",
      next: "A generated proposal will appear in Actions for review.",
      status: "running",
      steps: proposalSteps("drafting"),
    });

    try {
      const response = await fetch(`/api/chat/actions/${action.id}/triage-comment`, {
        body: JSON.stringify({ actorRole: currentRole }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await readJsonResponse<{ action?: ProposedAction; error?: string; generatedAction?: ProposedAction }>(response);

      if (!response.ok || !result.generatedAction) {
        const message = result.error ?? "Could not triage webhook comment.";
        setGovernanceMessage(message);
        pushProcessResult("creating_proposal", "Triage failed", "error", message);
        return;
      }

      setPendingActions((current) => [
        result.generatedAction as ProposedAction,
        ...current.filter((item) => item.id !== action.id && item.id !== result.generatedAction?.id),
      ]);
      if (result.action) {
        setGovernedActions((current) =>
          upsertGovernedAction(
            upsertGovernedAction(current.length ? current : pendingActions, result.generatedAction as ProposedAction),
            result.action as ProposedAction,
          ),
        );
      } else {
        setGovernedActions((current) =>
          upsertGovernedAction(current.length ? current : pendingActions, result.generatedAction as ProposedAction),
        );
      }
      openActionTarget(result.generatedAction as ProposedAction, { focusRail: true });
      setGovernanceMessage(`Agent drafted proposal from comment: ${result.generatedAction.title}`);
      pushProcessResult("creating_proposal", "Proposal created", "success", result.generatedAction.title);
      void refreshWorkbenchMetadata().catch(() => undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not triage webhook comment.";
      setGovernanceMessage(message);
      pushProcessResult("creating_proposal", "Triage failed", "error", message);
    } finally {
      setTriagingActionIds((current) => {
        const next = new Set(current);
        next.delete(action.id);
        return next;
      });
      setActiveLocalProcess(undefined);
    }
  };

  const answerClarificationAction = (action: ProposedAction) => {
    const documentId = getActionDocumentId(action) ?? currentDocument.id;
    const sectionId = getActionSectionId(action) ?? selectedSection.id;
    const targetStage =
      action.payload.agentSource?.stageKey ??
      stages.find((stage) =>
        documentsByStageState[stage.key].some(
          (document) => document.id === documentId || logicalArtifactId(document.id) === logicalArtifactId(documentId),
        ),
      )?.key ??
      activeStage;

    openActionTarget(action);
    setWorkspaceMode("assistant");
    setDraftMessage("");
    setActiveReplyContext({
      actionId: action.id,
      documentId,
      kind: "clarification",
      label: `Answering clarification: ${action.payload.sectionTitle ?? selectedSection.title}`,
      question: (action.payload.clarification?.questions ?? []).join(" "),
      sectionId,
      stageKey: targetStage,
      suggestions: buildClarificationAnswerSuggestions(action.payload.clarification?.questions ?? []),
    });
    setGovernanceMessage("Answer the clarification in chat. The agent will resume the same stage skill.");
    window.setTimeout(() => assistantTextareaRef.current?.focus(), 0);
  };

  const renderSectionVisualBlock = async (visual: SectionVisual) => {
    if (renderingVisualIds.has(visual.id)) {
      return;
    }
    setRenderingVisualIds((current) => new Set(current).add(visual.id));
    setActiveLocalProcess({
      detail: visual.title,
      id: `render-${visual.id}`,
      kind: "rendering_diagram",
      label: "Rendering diagram",
      next: "The visual will appear in the section once rendering completes.",
      status: "running",
      steps: [
        { label: "Preparing diagram source", status: "done" },
        { label: "Rendering visual", status: "active" },
        { label: "Updating section visual", status: "pending" },
      ],
    });
    try {
    const response = await fetch(`/api/section-visuals/${visual.id}/render`, {
      body: JSON.stringify({ actorRole: currentRole }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = await readJsonResponse(response);

    if (!response.ok) {
      setGovernanceMessage(result.error ?? "Could not render visual.");
      pushProcessResult("rendering_diagram", "Diagram render failed", "error", result.error ?? "Could not render visual.");
      return;
    }

    const updated = result.visual as SectionVisual;
    setSectionVisuals((current) => ({
      ...current,
      [updated.documentId]: {
        ...current[updated.documentId],
        [updated.sectionId]: [
          ...(current[updated.documentId]?.[updated.sectionId] ?? []).filter((item) => item.id !== updated.id),
          updated,
        ],
      },
    }));
    setGovernanceMessage(
      updated.renderStatus === "rendered"
        ? `Rendered visual: ${updated.title}.`
        : "PlantUML render is still required. Configure PLANTUML_SERVER_URL to render this visual.",
    );
    pushProcessResult(
      "rendering_diagram",
      updated.renderStatus === "rendered" ? "Diagram rendered" : "Diagram render pending",
      updated.renderStatus === "rendered" ? "success" : "error",
      updated.title,
    );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not render visual.";
      setGovernanceMessage(message);
      pushProcessResult("rendering_diagram", "Diagram render failed", "error", message);
    } finally {
      setRenderingVisualIds((current) => {
        const next = new Set(current);
        next.delete(visual.id);
        return next;
      });
      setActiveLocalProcess(undefined);
    }
  };

  const rejectProposedAction = async (action: ProposedAction) => {
    if (busyActionIds.has(action.id)) {
      return;
    }
    setBusyActionIds((current) => new Set(current).add(action.id));
    setActiveLocalProcess({
      detail: action.title,
      id: `reject-${action.id}`,
      kind: "applying_action",
      label: isClarificationAction(action) ? "Dismissing clarification" : "Rejecting proposal",
      next: "The action will move out of the pending queue.",
      status: "running",
      steps: [
        { label: "Recording decision", status: "active" },
        { label: "Refreshing actions", status: "pending" },
      ],
    });
    try {
    let expectedRunVersion: number | undefined;
    if (action.payload.harnessSource) {
      const state = await fetch(`/api/projects/${activeProjectId}/harness/runs/${action.payload.harnessSource.runId}`, { headers: { "x-workbench-role": currentRole } });
      if (!state.ok) throw new Error("Could not load the current harness review state.");
      expectedRunVersion = (await state.json()).run.version;
    }
    const response = await fetch(`/api/chat/actions/${action.id}/reject`, {
      body: JSON.stringify({ actorRole: currentRole, expectedRunVersion }),
      headers: { "Content-Type": "application/json", ...(action.payload.harnessSource ? { "Idempotency-Key": crypto.randomUUID() } : {}) },
      method: "POST",
    });

    const result = await readJsonResponse<{ action?: ProposedAction; error?: string }>(response);
    if (!response.ok) {
      setGovernanceMessage(result.error ?? "Could not reject proposed action.");
      pushProcessResult("applying_action", "Reject failed", "error", result.error ?? "Could not reject proposed action.");
      return;
    }

    setGovernedActions((current) =>
      upsertGovernedAction(current.length ? current : pendingActions, result.action ?? { ...action, status: "rejected" }),
    );
    setPendingActions((current) => current.filter((item) => item.id !== action.id));
    setGovernanceMessage(`${isClarificationAction(action) ? "Dismissed clarification" : "Rejected proposal"}: ${action.title}`);
    pushProcessResult("applying_action", isClarificationAction(action) ? "Clarification dismissed" : "Proposal rejected", "success", action.title);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not reject proposed action.";
      setGovernanceMessage(message);
      pushProcessResult("applying_action", "Reject failed", "error", message);
    } finally {
      setBusyActionIds((current) => {
        const next = new Set(current);
        next.delete(action.id);
        return next;
      });
      setActiveLocalProcess(undefined);
    }
  };

  const runCommand = (command: CommandAction) => {
    command.run();
    setCommandPaletteOpen(false);
    setCommandQuery("");
  };

  const navigateToDocument = (stage: StageKey, documentId: string) => {
    const document = documentsByStageState[stage].find((item) => logicalArtifactId(item.id) === documentId || item.id === documentId);
    if (!document) {
      return;
    }
    setActiveStage(stage);
    setActiveDocumentId(document.id);
    setSelectedSectionId(document.sections[0]?.id ?? selectedSection.id);
    setWorkspaceMode("document");
  };

  const openActionTarget = (action: ProposedAction, options: { focusRail?: boolean } = {}) => {
    const documentId = getActionDocumentId(action);
    const sectionId = getActionSectionId(action);
    if (!documentId) {
      if (options.focusRail) {
        setRightRailCollapsed(false);
        setActiveRailTab("Actions");
        setWorkspaceMode("actions");
      }
      return;
    }

    for (const stage of stages) {
      const document = documentsByStageState[stage.key].find(
        (item) => item.id === documentId || logicalArtifactId(item.id) === documentId,
      );
      if (document) {
        setActiveStage(stage.key);
        setActiveDocumentId(document.id);
        if (sectionId) {
          const section = document.sections.find(
            (item) => item.id === sectionId || logicalArtifactId(item.id) === sectionId,
          );
          setSelectedSectionId(section?.id ?? document.sections[0]?.id ?? selectedSection.id);
        } else {
          setSelectedSectionId(document.sections[0]?.id ?? selectedSection.id);
        }
        break;
      }
    }

    if (options.focusRail) {
      setRightRailCollapsed(false);
      setActiveRailTab("Actions");
      setWorkspaceMode("actions");
    }
  };

  const canApplyAction = (action: ProposedAction) => {
    const documentId = getActionDocumentId(action);
    if (!documentId) {
      return false;
    }
    const stage = stages.find((candidate) =>
      documentsByStageState[candidate.key].some((document) => document.id === documentId),
    )?.key;
    return stage ? hasStageCapability(currentRole, stage, "author") : false;
  };

  const commandActions: CommandAction[] = [
    {
      description: "Open the current document and its section outline.",
      id: "open-document",
      label: "Open current document",
      run: () => setWorkspaceMode("document"),
    },
    {
      description: "Browse standards and reference material for the current stage.",
      id: "open-references",
      label: "Open references",
      run: () => setWorkspaceMode("references"),
    },
    {
      description: "Resolve, import, or publish the linked Azure DevOps project.",
      id: "open-ado",
      label: "Open Azure DevOps",
      run: () => { setAdoPanelOpen(true); setWorkspaceMode("ado"); },
    },
    ...(activeStage === "standards" ? [{
      description: "View global specialist skills and prepare a controlled revision.",
      id: "open-skills",
      label: "Open agent skills",
      run: () => setWorkspaceMode("skills"),
    }] : []),
    {
      capability: "author",
      description: `Create or refine text for ${selectedSection.title}.`,
      id: "draft-section",
      label: `Draft selected section`,
      run: () => addPrompt(`Draft the ${selectedSection.title} section using the current stage context.`, [], { interviewMode: false }),
    },
    {
      capability: "author",
      description: "Ask for the current pending proposal to be revised before Apply.",
      id: "edit-proposal",
      label: "Edit pending proposal",
      run: () => setDraftMessage(`Update the pending draft for ${selectedSection.title}: `),
    },
    {
      capability: "author",
      description: "Add more material to the current pending proposal before Apply.",
      id: "append-proposal",
      label: "Append to pending proposal",
      run: () => setDraftMessage(`Append to the pending draft for ${selectedSection.title}: `),
    },
    {
      capability: "author",
      description: "Suggest eTOM process and SID information model mappings.",
      id: "map-etom-sid",
      label: "Map eTOM and SID",
      run: () => addPrompt("Suggest eTOM process and SID information mappings for the selected section.", [], { interviewMode: false }),
    },
    {
      capability: "author",
      description: "Open the API Contract workbench for parity and curl test evidence.",
      id: "open-api-contracts",
      label: "Open API contracts",
      run: () => navigateToDocument("business", "api-contracts"),
    },
    {
      capability: "author",
      description: "Open QA coverage, BDD, runs, evidence, and defects.",
      id: "open-qa",
      label: "Open QA workbench",
      run: () => navigateToDocument("quality", "qa-assurance"),
    },
    {
      capability: "approve",
      description: "Approve the current section if section-level checks pass.",
      id: "approve-section",
      label: "Approve selected section",
      run: () => void updateSelectedStatus("Approved"),
    },
    {
      capability: "publish",
      description: "Publish only the approved selected section to the ADO wiki page.",
      id: "post-section-ado",
      label: "Post section to ADO",
      run: () => void postSelectedSectionToAdo(),
    },
    {
      description: "Hide secondary panels for document or QA focused work.",
      id: "toggle-focus",
      label: focusMode ? "Exit focus mode" : "Enter focus mode",
      run: () => setFocusMode((current) => !current),
    },
  ];
  const filteredCommandActions = commandActions.filter((command) => {
    if (command.capability && !hasStageCapability(currentRole, activeStage, command.capability)) {
      return false;
    }
    const query = commandQuery.trim().toLowerCase();
    if (!query) {
      return true;
    }
    return `${command.label} ${command.description}`.toLowerCase().includes(query);
  });
  const nextActionPrompts = buildNextActions(activeStage, currentDocument.type, selectedSection.title).slice(0, 3);
  const railCounts: Record<RailTab, number> = {
    ADO: selectedSectionRemoteRefs.length,
    Actions: actionHistory.length,
    Activity: currentDocument.comments.length + selectedSectionVersions.length,
    Gate: currentDocument.qualityChecks.length,
    References: contextualReferences.length,
    Traceability: traceabilityMap.links.length + traceabilityMap.blockers.length,
  };
  const queueTasks = projectWorkQueue?.tasks ?? [];

  const StageIcon = activeStageConfig.icon;
  const DocumentIcon = currentDocument.icon;
  const ThemeIcon = theme === "dark" ? Sun : Moon;

  if (changeWorkspaceEnabled && workspaceMode === "pilot" && backendReady && currentProject?.id === backendProjectId) {
    const tasks = projectWorkQueue?.projectId === backendProjectId ? queueTasks : [];
    const actionId = changeRoute.id.startsWith("action:") ? changeRoute.id.slice(7) : "";
    const action = actionId ? [...pendingActions, ...actionHistory].find(candidate =>
      candidate.id === actionId && candidate.projectId === backendProjectId &&
      (candidate.status !== "pending" || tasks.some(task => task.id === changeRoute.id && task.kind === "proposal"))) : undefined;
    const item = tasks.find(task => task.id === changeRoute.id) ?? (action ? {
      id: changeRoute.id, title: action.title, detail: action.rationale, kind: "proposal", severity: "info",
    } : undefined);
    let proposal: ChangeProposal | undefined;
    if (action) {
      const doc = Object.values(documentsByStageState).flat().find(document => document.id === action.payload.documentId);
      const section = doc?.sections.find(candidate => candidate.id === action.payload.sectionId);
      const isText = !action.payload.visualDrafts?.length && !action.payload.harnessSource &&
        (action.type === "replace_section_body" || action.type === "append_section_paragraph");
      const revision = section?.revision;
      const isStale = action.status === "pending" && action.payload.expectedRevision !== undefined &&
        action.payload.expectedRevision !== revision;
      const before = action.status === "applied" ? action.payload.revert?.previousBody :
        action.status === "pending" ? section?.body : undefined;
      const after = !isText || !before ? undefined : action.type === "replace_section_body"
        ? action.payload.body : [...before, action.payload.paragraph ?? ""].filter(Boolean);
      const pendingText = Boolean(isText && before && after && revision !== undefined && action.status === "pending");
      proposal = {
        status: formatActionStatus(action), artifact: doc && section ? doc.type + " / " + section.title : undefined,
        revision: action.status === "pending" ? revision : undefined,
        before: after ? before : undefined, after, preview: formatProposedActionPreview(action),
        sources: Array.from(new Set([...(action.payload.citations ?? []), ...(action.payload.sourceReferences ?? []).map(reference => reference.title)])),
        busy: busyActionIds.has(action.id),
        canApply: pendingText && !isStale && action.payload.documentReady !== false && !isPolicyBlocked(action) &&
          Boolean(doc && hasDocumentCapability(currentRole, item && "stageKey" in item ? item.stageKey : doc.stageKey ?? activeStage, doc.id, "author")),
        canReject: pendingText && canApplyAction(action),
        limitation: isStale ? "The saved section changed after this proposal was prepared. Request an updated proposal before applying." : undefined,
        apply: () => void applyProposedAction(action, revision),
        reject: () => void rejectProposedAction(action),
      };
    }
    return <div data-theme={theme}><ChangeWorkspace
      key={backendProjectId} project={currentProject.name} role={currentRole} tasks={tasks} item={item}
      missing={Boolean(changeRoute.id && !item && projectWorkQueue?.projectId === backendProjectId)}
      diff={changeRoute.diff} proposal={proposal} message={governanceMessage}
      onSelect={task => { setGovernanceMessage(""); setChangeRoute({ id: task.id, diff: false }); }}
      onBack={() => { setGovernanceMessage(""); setChangeRoute({ id: "", diff: false }); }}
      onDiff={diff => setChangeRoute(current => ({ ...current, diff }))}
      onArtifact={() => {
        const task = tasks.find(candidate => candidate.id === changeRoute.id);
        if (task) openWorkQueueTask(task);
        else if (action) openActionTarget(action, { focusRail: true });
        else setWorkspaceMode("home");
      }}
      onExit={() => setWorkspaceMode("home")}
    /></div>;
  }

  return (
    <main className={`app-shell ${focusMode ? "focus-mode" : ""}`} data-theme={theme}>
      <aside className="app-sidebar" aria-label="Workbench navigation">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <span>MTN</span>
          </div>
          <div>
            <strong>KENTE Studio</strong>
            <span>Architecture Workbench</span>
          </div>
        </div>

        <button
          className="studio-create-button"
          type="button"
          onClick={() => {
            setProjectSwitcherOpen(true);
            window.requestAnimationFrame(() => projectCreateInputRef.current?.focus());
          }}
        >
          <Plus size={22} aria-hidden="true" />
          Create project
        </button>
        <button
          className={`studio-home-button ${workspaceMode === "home" ? "active" : ""}`}
          type="button"
          aria-current={workspaceMode === "home" ? "page" : undefined}
          onClick={() => {
            if (changeWorkspaceEnabled) {
              setGovernanceMessage("");
              setChangeRoute({ id: "", diff: false });
              setWorkspaceMode("pilot");
            } else {
              setActiveStage(defaultStageForRole(currentRole)); setWorkspaceMode("home");
            }
          }}
        >
          <LayoutDashboard size={20} aria-hidden="true" />
          My work
          {projectWorkQueue?.summary.pending ? <span>{projectWorkQueue.summary.pending}</span> : null}
        </button>

        <nav className="sidebar-nav" aria-label="Workflow stages">
          <span className="sidebar-label">Stages</span>
          {stages.map((stage) => {
            const Icon = stage.icon;
            const isActive = activeStage === stage.key;
            return (
              <button
                key={stage.key}
                className={`sidebar-nav-item ${isActive ? "active" : ""}`}
                aria-label={`${stage.title} ${stage.gate}`}
                aria-current={isActive && workspaceMode === "document" ? "page" : undefined}
                onClick={() => {
                  setActiveStage(stage.key);
                  setWorkspaceMode("document");
                }}
                title={stageBlockerSummaries[stage.key] || undefined}
                type="button"
              >
                <Icon size={18} aria-hidden="true" />
                <span>
                  <strong>{stage.title}</strong>
                  <em>{stage.gate}</em>
                  <StageStatusBadge status={stageJourneyStatuses[stage.key]} />
                </span>
              </button>
            );
          })}
        </nav>

        <details className="sidebar-work-queue" aria-label="My work queue">
          <summary className="sidebar-work-heading">
            <span className="sidebar-label">My work</span>
            <span>{currentRole}</span>
          </summary>
          {queueTasks.length ? (
            <div className="sidebar-task-list">
              {queueTasks.slice(0, 3).map((task) => (
                <button key={task.id} type="button" onClick={() => openWorkQueueTask(task)}>
                  <span className={`task-severity ${task.severity}`} aria-hidden="true" />
                  <span>
                    <strong>{task.title}</strong>
                    <em>{task.detail}</em>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="sidebar-empty-state">No urgent actions. Continue the selected section.</p>
          )}
          <button
            className="sidebar-queue-link"
            type="button"
            onClick={() => {
              setWorkspaceMode("home");
            }}
          >
            Open my work
            {projectWorkQueue?.summary.pending ? <b>{projectWorkQueue.summary.pending}</b> : null}
          </button>
        </details>

        <nav className="sidebar-utility-nav" aria-label="Workspace utilities">
          {harnessEnabled && <button type="button" title="Project chat" aria-current={workspaceMode === "project-chat" ? "page" : undefined} onClick={() => setWorkspaceMode("project-chat")}><MessageSquareText size={17} aria-hidden="true"/><span>Project chat</span></button>}
          <button type="button" title="Conversation" aria-current={workspaceMode === "assistant" ? "page" : undefined} onClick={() => setWorkspaceMode("assistant")}>
            <MessageSquareText size={17} aria-hidden="true" />
            <span>Conversation</span>
          </button>
          <button type="button" title="Review proposed changes" aria-current={workspaceMode === "actions" ? "page" : undefined} onClick={() => setWorkspaceMode("actions")}>
            <ClipboardList size={17} aria-hidden="true" />
            <span>Reviews</span>
            {visiblePendingActions.length > 0 && <b>{visiblePendingActions.length}</b>}
          </button>
          <button
            type="button"
            title="Azure DevOps sync"
            aria-current={workspaceMode === "ado" ? "page" : undefined}
            onClick={() => {
              setAdoPanelOpen(true);
              setWorkspaceMode("ado");
            }}
          >
            <Network size={17} aria-hidden="true" />
            <span>ADO</span>
          </button>
          <button
            type="button"
            title="Open contextual references"
            aria-current={workspaceMode === "references" ? "page" : undefined}
            onClick={() => {
              setActiveRailTab("References");
              setRightRailCollapsed(false);
              setWorkspaceMode("references");
            }}
          >
            <Library size={17} aria-hidden="true" />
            <span>References</span>
          </button>
          {activeStage === "standards" && (
            <button type="button" title="Manage global agent skills" aria-current={workspaceMode === "skills" ? "page" : undefined} onClick={() => setWorkspaceMode("skills")}>
              <Boxes size={17} aria-hidden="true" />
              <span>Agent skills</span>
              {agentSkills.length > 0 && <b>{agentSkills.length}</b>}
            </button>
          )}
          <button type="button" title="Monitoring" aria-current={workspaceMode === "monitors" ? "page" : undefined} onClick={() => setWorkspaceMode("monitors")}>
            <Radar size={17} aria-hidden="true" />
            <span>Monitoring</span>
            {monitorFindings.length > 0 && <b>{monitorFindings.length}</b>}
          </button>
        </nav>

        <div className="sidebar-footer">
          <button type="button" onClick={() => setCommandPaletteOpen(true)}>
            <Settings2 size={17} aria-hidden="true" />
            Search actions
          </button>
          <button type="button" onClick={() => setWorkspaceMode("settings")}>
            <Columns3 size={17} aria-hidden="true" />
            Settings
          </button>
        </div>
      </aside>

      <section className="mobile-nav-strip" aria-label="Compact workbench navigation">
        <div className="mobile-nav-brand">
          <span>MTN</span>
          <strong>KENTE Studio</strong>
        </div>
        <label>
          <span className="mini-label">Stage</span>
          <select
            value={activeStage}
            onChange={(event) => {
              setActiveStage(event.target.value as StageKey);
              setWorkspaceMode("document");
            }}
          >
            {stages.map((stage) => (
              <option key={stage.key} value={stage.key}>
                {stage.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mini-label">Workspace</span>
          <select
            value={workspaceMode}
            onChange={(event) => {
              const nextMode = event.target.value as WorkspaceMode;
              if (nextMode === "actions") {
                setActiveRailTab("Actions");
              }
              if (nextMode === "ado") {
                setAdoPanelOpen(true);
              }
              setWorkspaceMode(nextMode);
            }}
          >
            {harnessEnabled && <option value="project-chat">Project chat</option>}
            {changeWorkspaceEnabled && <option value="pilot">My Work (pilot)</option>}
            <option value="assistant">Assistant</option>
            <option value="document">Document</option>
            <option value="actions">Actions</option>
            <option value="ado">ADO</option>
            <option value="references">References</option>
            <option value="traceability">Traceability</option>
            {activeStage === "standards" ? <option value="skills">Agent skills</option> : null}
            <option value="monitors">Monitors</option>
            <option value="settings">Settings</option>
          </select>
        </label>
        <details className="mobile-nav-menu">
          <summary>
            <Columns3 size={16} aria-hidden="true" />
            Menu
          </summary>
          <div>
            <button type="button" onClick={() => setCommandPaletteOpen(true)}>
              Command
            </button>
            <button type="button" onClick={() => setProjectSwitcherOpen((current) => !current)}>
              Projects
            </button>
            <button type="button" onClick={() => setWorkspaceMode("settings")}>
              Settings
            </button>
          </div>
        </details>
      </section>

      <header className="page-header">
        <button
          className="studio-search"
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Search workbench actions"
          aria-haspopup="dialog"
        >
          <Search size={20} aria-hidden="true" />
          <span>Search actions, references and tools</span>
          <kbd>Ctrl / ⌘ K</kbd>
        </button>

        <div className="page-header-actions">
          <ProjectContextControl
            activeProjectId={backendProjectId}
            adoOrganizationUrl={adoOrganizationUrl}
            adoProjectSearchMessage={adoProjectSearchMessage}
            adoProjectSearchQuery={adoProjectSearchQuery}
            adoProjectSearchResults={adoProjectSearchResults}
            busyAction={projectBusyAction}
            currentProject={currentProject}
            isOpen={projectSwitcherOpen}
            message={projectMessage}
            newProjectName={newProjectName}
            newProjectInputRef={projectCreateInputRef}
            onCreateProject={createLocalProject}
            onAdoOrganizationUrlChange={setAdoOrganizationUrl}
            onAdoProjectSearchQueryChange={setAdoProjectSearchQuery}
            onClearDownstreamStages={clearDownstreamStageContent}
            onDeleteProject={deleteLocalProject}
            onNewProjectNameChange={setNewProjectName}
            onPullAdoProject={pullAdoProjectFromSwitcher}
            onRenameProject={renameCurrentProject}
            onSearchAdoProjects={searchAdoProjectsFromSwitcher}
            onSwitchProject={switchLocalProject}
            onToggleOpen={() => setProjectSwitcherOpen((current) => !current)}
            projects={localProjects}
          />
          <label className="role-select">
            <span className="mini-label">Role</span>
            <select
              aria-label="Current role"
              value={currentRole}
              disabled={!backendReady}
              onChange={(event) => updateCurrentRole(event.target.value)}
            >
              {WORKBENCH_ROLES.map((role) => <option key={role}>{role}</option>)}
            </select>
          </label>
          <button
            className="studio-focus-button"
            type="button"
            onClick={() => setFocusMode((current) => !current)}
            aria-pressed={focusMode}
            aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
            title={focusMode ? "Exit focus mode" : "Enter focus mode"}
          >
            {focusMode ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button
            className="theme-toggle"
            type="button"
            onClick={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            <ThemeIcon size={18} aria-hidden="true" />
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        </div>
      </header>

      <section className="work-context-bar" aria-label="Current work context">
        <div className="work-context-primary">
          <span className="mini-label">{activeStageConfig.eyebrow} · {activeStage === "standards" ? "Global Standards · applies to all projects" : currentProject?.name ?? "Workbench project"}</span>
          <h1><StageIcon size={26} aria-hidden="true" />{activeStageConfig.title}</h1>
          <span>{currentDocument.type} <span aria-hidden="true"> / </span> {activeStage === "quality" && !qaDocumentMode ? `${qaContext.tab}${qaContext.title ? ` / ${qaContext.title}` : ""}` : selectedSection.title}</span>
        </div>
        <div className="work-context-actions">
          <ProcessPill process={activeProcess} />
          <StageStatusBadge status={stageJourneyStatuses[activeStage]} />
          {projectWorkQueue?.summary.blocked ? (
            <button
              className="context-alert"
              type="button"
              onClick={() => {
                setActiveRailTab("Gate");
                setRightRailCollapsed(false);
                setWorkspaceMode("document");
              }}
            >
              {projectWorkQueue.summary.blocked} needs attention
            </button>
          ) : (
            <span className="context-quiet">{projectWorkQueue?.summary.pending ?? 0} drafts awaiting review</span>
          )}
          {!focusMode && (
            <button
              className="context-inspector-button"
              type="button"
              onClick={() => setRightRailCollapsed((current) => !current)}
              aria-expanded={!rightRailCollapsed}
            >
              {rightRailCollapsed ? "Show inspector" : "Hide inspector"}
            </button>
          )}
          {focusMode && (
            <button className="context-inspector-button" type="button" onClick={() => setFocusMode(false)}>
              Exit focus
            </button>
          )}
        </div>
      </section>

      {false && !focusMode && (
        <section className={`readiness-strip ${readinessOpen ? "" : "collapsed"}`} aria-label="Functional readiness needs">
          <button
            className="collapse-toggle"
            type="button"
            onClick={() => setReadinessOpen((current) => !current)}
            aria-expanded={readinessOpen}
          >
            <PlugZap size={18} aria-hidden="true" />
            <span>
              <span className="mini-label">Readiness</span>
              <strong>
                {readinessOpen
                  ? "Core product inputs and platform services"
                  : `${functionalNeeds.length} platform dependency groups`}
              </strong>
            </span>
            <span>{readinessOpen ? "Hide" : "Show"}</span>
          </button>
          {readinessOpen && (
            <div className="readiness-items">
              {functionalNeeds.map((need) => (
                <details key={need.title}>
                  <summary>{need.title}</summary>
                  <p>{need.detail}</p>
                </details>
              ))}
            </div>
          )}
        </section>
      )}

      {false && !focusMode && (
        <AdoProjectPanel
          busyAction={adoBusyAction}
          importedDrafts={adoImportedDrafts}
          isOpen={adoPanelOpen}
          message={adoMessage}
          onApplyImportedDraft={applyImportedDraft}
          onCreateProject={createAdoProjectFromPreview}
          onImport={importFromAdo}
          onOrganizationUrlChange={setAdoOrganizationUrl}
          onPreviewCreate={previewAdoProjectCreate}
          onProjectReferenceChange={setAdoProjectReference}
          onPublish={publishToAdo}
          onResolve={resolveAdoProject}
          onToggleOpen={() => setAdoPanelOpen((current) => !current)}
          organizationUrl={adoOrganizationUrl}
          preview={adoPreview}
          projectReference={adoProjectReference}
          publishResult={adoPublishResult}
          remoteRefs={adoRemoteRefs}
          status={adoStatus}
        />
      )}

      {false && (
      <section className="current-task-bar" aria-label="Current task">
        <div className="task-summary">
          <span className="mini-label">Current task</span>
          <strong>
            {activeStage === "standards"
              ? `Global Standards · applies to all projects / ${currentDocument.type} / ${selectedSection.title}`
              : `Project: ${currentProject?.name ?? "Workbench Project"} · ${activeStageConfig.title} / ${currentDocument.type} / ${selectedSection.title}`}
          </strong>
          <span>
            Gate: {activeStageConfig.gate} · Status: {currentStatus} · {completion}% reviewed
          </span>
        </div>
        <div className="task-role">
          <label>
            <span className="mini-label">Role</span>
            <select
              aria-label="Current role"
              value={currentRole}
              onChange={(event) => updateCurrentRole(event.target.value)}
            >
              {WORKBENCH_ROLES.map((role) => <option key={role}>{role}</option>)}
            </select>
          </label>
        </div>
        <div className="quality-meter task-meter">
          <span className="mini-label">Ready</span>
          <strong>{completion}%</strong>
          <div className="meter-track" aria-hidden="true">
            <div className="meter-fill" style={{ width: `${completion}%` }} />
          </div>
        </div>
        <div className="task-controls" aria-label="Workspace view controls">
          <button
            type="button"
            onClick={() => setLeftPanelCollapsed((current) => !current)}
            aria-expanded={!leftPanelCollapsed}
          >
            {leftPanelCollapsed ? "Show agent" : "Hide agent"}
          </button>
          <button
            type="button"
            onClick={() => setRightRailCollapsed((current) => !current)}
            aria-expanded={!rightRailCollapsed}
          >
            {rightRailCollapsed ? "Show rail" : "Hide rail"}
          </button>
          <details className="layout-menu">
            <summary>Layout</summary>
            <label>
              Agent width
              <input
                type="range"
                min="300"
                max="520"
                value={leftPanelWidth}
                onChange={(event) => setLeftPanelWidth(Number(event.target.value))}
              />
            </label>
            <label>
              Right rail width
              <input
                type="range"
                min="210"
                max="360"
                value={rightPanelWidth}
                onChange={(event) => setRightPanelWidth(Number(event.target.value))}
              />
            </label>
          </details>
        </div>
      </section>
      )}

      {!backendReady && <section className="workbench-load-status" role="status"><strong>{workbenchLoadError ? "Project could not load" : "Loading project..."}</strong>{workbenchLoadError && <><p>{workbenchLoadError}</p><button type="button" onClick={() => setLoadAttempt(value => value + 1)}>Retry connection</button></>}</section>}
      <div
        className={`workbench-grid ${workspaceMode === "assistant" || workspaceMode === "project-chat" ? "assistant-layout" : "with-persistent-chat"} ${workspaceMode === "project-chat" ? "project-chat-layout" : ""}`}
        hidden={!backendReady}
        aria-busy={!backendReady}
        style={
          {
            "--agent-panel-width": `${leftPanelWidth}px`,
            "--governance-rail-width": `${rightPanelWidth}px`,
          } as CSSProperties
        }
      >
        {workspaceMode === "home" && (
          <section className="workspace-surface role-home-workspace" aria-label="My work">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">My work</span>
                <h2>{roleTaskLabel(currentRole)}</h2>
              </div>
              <span>{queueTasks.length} priority item{queueTasks.length === 1 ? "" : "s"}</span>
            </div>
            {harnessEnabled && <HarnessWorkbench key={backendProjectId} projectId={backendProjectId} role={currentRole} launch={harnessLaunch} selectedRunId={harnessRunId} onOpenConversation={runId => {setHarnessRunId(runId);setWorkspaceMode("assistant");}} onChanged={() => { void refreshWorkbenchMetadata(); }} onOpenArtifact={documentId => {
              const stage = documentId.endsWith("hla-pack") ? "hla" : documentId.endsWith("qa-assurance") ? "quality" : "business";
              navigateToDocument(stage, documentId); if (stage === "quality") setQaDocumentMode(true);
            }} />}
            <p className="role-home-intro">
              {activeStage === "standards"
                ? "Global standards apply to every project. Keep the baseline controlled before downstream work begins."
                : `Project: ${currentProject?.name ?? "Workbench project"}. Start with the highest-impact item for your role.`}
            </p>
            <div className="role-home-grid">
              <section className="role-home-card primary">
                <span className="mini-label">Next best action</span>
                {queueTasks[0] ? (
                  <>
                    <h3>{queueTasks[0].title}</h3>
                    <p>{queueTasks[0].detail}</p>
                    <button type="button" className="primary" onClick={() => openWorkQueueTask(queueTasks[0])}>
                      Open task
                    </button>
                  </>
                ) : (
                  <>
                    <h3>Continue {activeStageConfig.title}</h3>
                    <p>There are no role-specific blockers. Continue the current document or start the next guided draft.</p>
                    <button type="button" className="primary" onClick={() => setWorkspaceMode("document")}>
                      Open current work
                    </button>
                  </>
                )}
              </section>
              <section className="role-home-card">
                <span className="mini-label">Your authority</span>
                <h3>{currentRole}</h3>
                <p>
                  {[
                    canAuthorCurrentStage ? "author" : "",
                    canReviewCurrentStage ? "review" : "",
                    canApproveCurrentStage ? "approve" : "",
                    canPublishCurrentStage ? "publish" : "",
                  ].filter(Boolean).join(" · ") || "read-only"} {activeStageConfig.title.toLowerCase()} work.
                </p>
                <button type="button" onClick={() => setWorkspaceMode("document")}>Open {currentDocument.type}</button>
              </section>
              <section className="role-home-card">
                <span className="mini-label">Workflow</span>
                <h3>{activeStageConfig.gate}</h3>
                <p>{projectReadiness?.stages[activeStage]?.blockers[0]?.message ?? "No current gate blocker for this role."}</p>
                <button type="button" onClick={() => { setActiveRailTab("Gate"); setRightRailCollapsed(false); setWorkspaceMode("document"); }}>
                  Review gate
                </button>
              </section>
            </div>
            {queueTasks.length > 1 && (
              <section className="role-home-list" aria-label="Other role work">
                <span className="mini-label">Then</span>
                {queueTasks.slice(1).map((task) => (
                  <button key={task.id} type="button" onClick={() => openWorkQueueTask(task)}>
                    <span className={`task-severity ${task.severity}`} aria-hidden="true" />
                    <strong>{task.title}</strong>
                    <em>{task.detail}</em>
                  </button>
                ))}
              </section>
            )}
          </section>
        )}

        {workspaceMode === "project-chat" && harnessEnabled && <ProjectChat key={`${backendProjectId}:${currentRole}`} projectId={backendProjectId} role={currentRole} onReview={setProjectReviewRunId} onOpenArtifact={documentId => {
          const stage = documentId === "standards" ? "standards" : documentId.endsWith("hla-pack") ? "hla" : documentId.endsWith("qa-assurance") ? "quality" : "business";
          const doc = (documentsByStageState[stage] ?? []).find(item => documentId === "standards" || item.id === documentId);
          if (doc) { setActiveStage(stage); setActiveDocumentId(doc.id); setSelectedSectionId(doc.sections[0]?.id ?? ""); }
          setProjectReviewRunId(""); setActiveRailTab("Gate"); setRightRailCollapsed(false);
          if (stage === "quality") setQaDocumentMode(false);
        }} />}
        {workspaceMode === "project-chat" && harnessEnabled && projectReviewRunId && <section className="document-workspace project-chat-review" aria-label="Project task review"><div className="harness-actions"><button type="button" onClick={() => setProjectReviewRunId("")}>Return to artifact and approvals</button></div><HarnessWorkbench key={`${backendProjectId}:${projectReviewRunId}`} projectId={backendProjectId} role={currentRole} selectedRunId={projectReviewRunId} reviewOnly onOpenConversation={setProjectReviewRunId} onChanged={() => {void reloadWorkbenchSnapshot();}} onOpenArtifact={documentId => {
          const stage = documentId.endsWith("hla-pack") ? "hla" : documentId.endsWith("qa-assurance") ? "quality" : "business";
          const doc = (documentsByStageState[stage] ?? []).find(item => item.id === documentId);
          if (doc) {setActiveStage(stage);setActiveDocumentId(doc.id);setSelectedSectionId(doc.sections[0]?.id ?? "");}
          setProjectReviewRunId("");setActiveRailTab("Gate");setRightRailCollapsed(false);if(stage === "quality")setQaDocumentMode(true);
        }}/></section>}
        {workspaceMode === "assistant" && harnessEnabled && harnessRunId && <HarnessConversation key={`${backendProjectId}:${harnessRunId}`} projectId={backendProjectId} role={currentRole} runId={harnessRunId} onSelect={setHarnessRunId} onReview={() => setWorkspaceMode("home")} onClose={() => setHarnessRunId("")} />}

        {workspaceMode === "assistant" && !(harnessEnabled && harnessRunId) && (
        <aside
          className={`agent-panel stage-assistant-card ${activeClarification ? "has-clarification" : ""}`}
          aria-label="Stage assistant workspace"
        >
          <div className="panel-heading">
            <div>
              <p className="eyebrow">{activeStageConfig.eyebrow}</p>
              <h2>
                <StageIcon size={20} aria-hidden="true" />
                Stage Assistant
              </h2>
            </div>
            <div className="assistant-heading-meta">
              {harnessEnabled && <button type="button" onClick={() => setHarnessRunId("select")}>Task conversations</button>}
              {activeMethodLabels.length ? (
                <span className="assistant-method-summary" title={contextualAgentSkills.map((skill) => skill.title).join(" · ")}>
                  {activeMethodLabels.join(" + ")}
                </span>
              ) : null}
              <span className="role-badge">{activeStageConfig.owner}</span>
              <button type="button" title="Close chat" aria-label="Close chat" onClick={() => setWorkspaceMode("document")}><X size={16} /></button>
            </div>
          </div>

          <div
            className="assistant-scroll-body"
            ref={chatScrollRef}
            onScroll={() => {
              const element = chatScrollRef.current;
              if (element) {
                chatAutoScrollPinnedRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 48;
              }
            }}
          >
            {activeClarification ? (
              <ClarificationTaskCard
                action={activeClarification}
                onAnswer={() => answerClarificationAction(activeClarification)}
                onReview={() => openActionTarget(activeClarification, { focusRail: true })}
              />
            ) : (
              <>
                {visibleAssistantQuestion && (
                  <AssistantQuestionCard
                    action={visibleAssistantQuestion}
                    busy={
                      busyActionIds.has(visibleAssistantQuestion.id) ||
                      (isStreaming &&
                        activeReplyContext.kind === "clarification" &&
                        activeReplyContext.actionId === visibleAssistantQuestion.id)
                    }
                    onAnswer={() => answerClarificationAction(visibleAssistantQuestion)}
                    onDismiss={() => void rejectProposedAction(visibleAssistantQuestion)}
                    onReview={() => openActionTarget(visibleAssistantQuestion, { focusRail: true })}
                  />
                )}
                <section className="interview-focus-card" aria-label="Current interview question">
                  <div>
                    <span className="mini-label">
                      {activeStageConfig.owner} · {currentDocument.type} / {selectedSection.title}
                    </span>
                    <h3>{effectiveReady ? "Ready to draft" : "Current question"}</h3>
                  </div>
                  <p>{activeInterviewQuestion}</p>
                  {selectedInterviewProgress?.reusedAnswers?.length ? (
                    <div className="interview-reuse-line">
                      <span>Using context from another section</span>
                      <em>
                        {selectedInterviewProgress.reusedAnswers[0].sourceSectionTitle ??
                          selectedInterviewProgress.reusedAnswers[0].sourceSectionId}
                        : {previewText(selectedInterviewProgress.reusedAnswers[0].answer, 140)}
                      </em>
                    </div>
                  ) : null}
                  {selectedInterviewProgress && (
                    <div className="interview-progress-line" aria-label="Interview progress">
                      <span>
                        {effectiveAnsweredRequiredCount}/{selectedInterviewProgress.requiredCount} required captured
                      </span>
                      <div aria-hidden="true">
                        <i style={{ width: `${interviewCompletion}%` }} />
                      </div>
                    </div>
                  )}
                </section>
                <ProcessStrip process={activeProcess} />
              </>
            )}

          <div className="chat-stream" aria-label="Conversation">
            {messages.map((message) => {
              const isActiveStream = message.id === streamingMessageId && isStreaming;
              const isThinking = isActiveStream && !message.text.trim();
              return (
              <div key={message.id} className={`message ${message.role}`}>
                <span className="message-role">
                  {message.role === "assistant" ? "Assistant" : "You"}
                  {message.role === "assistant" && message.source ? (
                    <span
                      className={`assistant-source-badge ${message.source}`}
                      title={
                        message.source === "model"
                          ? "Generated by the AI model"
                          : "Generated by the deterministic template fallback (AI was unavailable or not configured)"
                      }
                    >
                      {message.source === "model" ? "AI" : "Template"}
                    </span>
                  ) : null}
                </span>
                {message.role === "assistant" && message.steps?.length ? (
                  <AgentStepsTrace steps={message.steps} live={isActiveStream} />
                ) : null}
                {isThinking ? (
                  <div className="assistant-thinking" role="status" aria-live="polite">
                    <span className="thinking-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span className="thinking-label">
                      {message.steps?.length ? "Working through the workbench…" : "Reviewing the workbench and drafting…"}
                    </span>
                  </div>
                ) : (
                  <p>
                    {message.text}
                    {message.id === streamingMessageId && isStreaming && message.text ? (
                      <span className="streaming-caret" aria-hidden="true" />
                    ) : null}
                  </p>
                )}
                {message.attachments?.length ? (
                  <div className="message-attachments" aria-label="Message attachments">
                    {message.attachments.map((attachment) => (
                      <span key={attachment}>
                        <FileText size={13} aria-hidden="true" />
                        {attachment}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              );
            })}
          </div>

          <details className="agent-tools-drawer">
            <summary>
              <Sparkles size={16} aria-hidden="true" />
              Agent tools
            </summary>
            <div className="agent-tools-grid">
              <section>
                <div className="section-title">
                  <Route size={16} aria-hidden="true" />
                  Next Actions
                </div>
                <div className="next-action-list">
                  {nextActionPrompts.map((action) => (
                    <button key={action} type="button" onClick={() => addPrompt(action, [], { interviewMode: false })}>
                      {action}
                    </button>
                  ))}
                </div>
              </section>

              <section aria-label="Governed method workflows">
                <div className="section-title">
                  <ShieldCheck size={16} aria-hidden="true" />
                  Active method stack
                </div>
                <div className="active-method-stack">
                  {contextualAgentSkills.map((skill) => (
                    <div key={skill.id}>
                      <span className={`method-badge ${skill.method}`}>{skill.method}</span>
                      <strong>{skill.title}</strong>
                      <small>{skill.methodRole ?? skill.stage}</small>
                    </div>
                  ))}
                </div>
                <div className="section-title method-workflow-title">
                  <Route size={16} aria-hidden="true" />
                  Guided workflows
                </div>
                <div className="bmad-card-list compact">
                  {activeBmadContributions.map((contribution) => (
                    <article className="bmad-card" key={contribution.id}>
                      <div className="bmad-card-heading">
                        <div>
                          <span>{contribution.method === "openspec" ? "OpenSpec" : "BMAD"} · {contribution.phase}</span>
                          <strong>{contribution.title}</strong>
                        </div>
                        <button
                          className="bmad-run-button"
                          type="button"
                          disabled={isStreaming}
                          onClick={() => runBmadContribution(contribution)}
                        >
                          <Sparkles size={14} aria-hidden="true" />
                          Run
                        </button>
                      </div>
                      <p>{contribution.description}</p>
                    </article>
                  ))}
                </div>
              </section>

              <section>
                <div className="section-title">
                  <MessageSquareText size={16} aria-hidden="true" />
                  Guided questions
                </div>
                <div className="prompt-bank">
                  {activeStageConfig.questions.map((question) => (
                    <button key={question} type="button" onClick={() => addPrompt(question, [], { interviewMode: false })}>
                      {question}
                    </button>
                  ))}
                </div>
              </section>

              {activeStage === "business" && (
                <section>
                  <div className="section-title">
                    <Link2 size={16} aria-hidden="true" />
                    eTOM / SID Recommendations
                  </div>
                  <div className="mapping-panel">
                    {etomSidRows.map((row) => (
                      <div className="mapping-row" key={row.requirement}>
                        <strong>{row.requirement}</strong>
                        <span>{row.etom}</span>
                        <em>{row.sid}</em>
                        <small>{row.owner}</small>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </details>
          </div>

          <div className="assistant-composer" aria-label="Stage assistant composer">
            {governanceMessage && (
              <div className="governance-message">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>{formatGovernanceMessage(governanceMessage, visibleAssistantQuestion)}</span>
              </div>
            )}

            {uploadedDocuments.length > 0 && (
              <div className="attached-documents" aria-label="Attached documents">
                {uploadedDocuments.map((document) => (
                  <span key={document.id}>
                    <FileText size={14} aria-hidden="true" />
                    <strong>{document.name}</strong>
                    <em>{document.size}</em>
                    {document.indexingStatus && <em>{document.indexingStatus}</em>}
                    <button
                      type="button"
                      aria-label={`Remove ${document.name}`}
                      title={`Remove ${document.name}`}
                      onClick={() => removeUploadedDocument(document.id)}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="composer-prompt-chips" aria-label="Suggested prompts">
              {nextActionPrompts.map((prompt) => (
                <button key={prompt} type="button" onClick={() => setDraftMessage(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>

            <ReplyContextPill
              context={composerReplyContext}
              onClear={() => setActiveReplyContext({ kind: "normal" })}
            />
            <QuestionSuggestionChips
              suggestions={composerQuestionSuggestions}
              onSelect={applyComposerSuggestion}
            />

            <div className="chat-input-shell">
              <input
                ref={fileInputRef}
                className="file-input"
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.md,.txt,.csv,.xlsx,.xls,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/gif,image/webp"
                onChange={handleDocumentUpload}
                aria-label="Upload documents"
              />
              <button
                className="upload-button"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload documents"
                aria-label="Upload documents"
              >
                <Paperclip size={20} aria-hidden="true" />
              </button>
              <textarea
                ref={assistantTextareaRef}
                placeholder={composerPlaceholder(activeStage, composerReplyContext)}
                aria-label="Message"
                value={draftMessage}
                onChange={(event) => setDraftMessage(event.target.value)}
                onPaste={(event) => void handleComposerPaste(event)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    sendDraftMessage();
                  }
                }}
              />
              <button
                className="send-button"
                type="button"
                title="Send message"
                aria-label="Send message"
                onClick={sendDraftMessage}
                disabled={isStreaming}
              >
                <Send size={20} aria-hidden="true" />
              </button>
            </div>
          </div>

        </aside>
        )}

        {(workspaceMode === "document" || workspaceMode === "assistant" || (workspaceMode === "project-chat" && harnessEnabled && !projectReviewRunId)) && (
        <section ref={documentWorkspaceRef} className="document-workspace" aria-label="Document review workspace" tabIndex={0}>
          <div className="document-topline">
            <div className="document-title">
              <DocumentIcon size={22} aria-hidden="true" />
              <div>
                <p className="eyebrow">Live Document Generator</p>
                <h2>{currentDocument.title}</h2>
              </div>
            </div>

            <div className="document-actions" aria-label="Document actions">
              {harnessEnabled && activeStage !== "standards" && <button type="button" onClick={() => { setHarnessLaunch({ workflowId: workflowForDocument(currentDocument.id), objective: `Prepare ${currentDocument.title} using approved evidence` }); setWorkspaceMode("home"); }}>Start harness task</button>}
              <TemplateControl key={`template:${currentDocument.id}:${selectedSection.id}`} documentId={currentDocument.id} sectionId={selectedSection.id} role={currentRole} canAuthor={canAuthorCurrentStage && !isStreaming} onOpenLibrary={() => {
                navigateToDocument("standards", "standards-os");
                setSelectedSectionId("templates");
              }} onDraft={async sectionIds => {
                if (harnessEnabled) { setHarnessLaunch({ workflowId: workflowForDocument(currentDocument.id), objective: `Prepare ${currentDocument.title} using its approved template and source evidence` }); setWorkspaceMode("home"); return; }
                if (activeStage === "quality") setQaDocumentMode(true);
                if (logicalArtifactId(currentDocument.id) === "api-contracts") setApiDocumentMode(true);
                for (const sectionId of sectionIds) {
                  await sendPromptToBackend("Draft the selected section using the pinned template, supplied inputs and verified source evidence. Ask for missing facts rather than inventing them.", [], { documentId: currentDocument.id, sectionId, stageKey: activeStage }, { interviewMode: false, templateDraftRequested: true });
                }
              }} />
              {activeStage === "quality" && <button type="button" onClick={() => setQaDocumentMode((current) => !current)}>{qaDocumentMode ? "Test workbench" : "Strategy & documents"}</button>}
              {logicalArtifactId(currentDocument.id) === "api-contracts" && <button type="button" onClick={() => setApiDocumentMode(current => !current)}>{apiDocumentMode ? "Contract tests" : "Contract specification"}</button>}
              {activeStage === "business" && ["BRS", "FRS"].includes(currentDocument.type) && <button type="button" onClick={() => {
                const section = currentDocument.sections.find(item => item.title === (currentDocument.type === "BRS" ? "Business Requirements" : "Functional Requirements"));
                if (section) setSelectedSectionId(section.id);
              }}>Requirements & criteria</button>}
              {stageDocuments.map((document) => {
                const Icon = document.icon;
                return (
                  <button
                    key={document.id}
                    className={document.id === currentDocument.id ? "active" : ""}
                    onClick={() => setActiveDocumentId(document.id)}
                    type="button"
                    title={`Open ${document.title}`}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {document.type}
                  </button>
                );
              })}
            </div>
          </div>

          <details className="document-meta">
            <summary>Document details{artifactReadinessBlockers.length > 0 ? ` · ${artifactReadinessBlockers.length} review checks` : ""}</summary>
            <p>{currentDocument.summary}</p>
            <div>
              <span>Owner: {currentDocument.owner}</span>
              <span>Approver: {currentDocument.approver}</span>
              <span>Gate: {currentDocument.gate}</span>
            </div>
            {artifactReadinessBlockers.length > 0 && <section className="document-review-checks" aria-label="Document readiness checks"><strong>Review checks</strong><ul>{artifactReadinessBlockers.map(blocker => <li key={`${blocker.kind}-${blocker.message}`}>{blocker.message}{blocker.sectionId && currentDocument.sections.some(section => section.id === blocker.sectionId) && <button type="button" onClick={() => setSelectedSectionId(blocker.sectionId!)}>Open section</button>}</li>)}</ul></section>}
            {currentDocument.type === "BRS" && criticalBrsGaps.length > 0 && <section className="document-review-checks" aria-label="BRS completeness"><strong>Business inputs to complete</strong><ul>{criticalBrsGaps.map(gap => <li key={`${gap.sectionId}-${gap.hint}`}>{gap.sectionTitle}: {gap.hint}<button type="button" onClick={() => setSelectedSectionId(gap.sectionId)}>Open section</button></li>)}</ul></section>}
            {uncoveredBrIds.length > 0 && <p>Business requirements without FRS coverage: {uncoveredBrIds.join(", ")}. Link functional requirements or agree a scope change with the business owner.</p>}
          </details>

          {logicalArtifactId(currentDocument.id) === "api-contracts" && !apiDocumentMode ? (
            <ApiContractWorkbench projectId={backendProjectId} canManage={canAuthorCurrentStage} roleLabel={currentRole} />
          ) : logicalArtifactId(currentDocument.id) === "qa-assurance" && !qaDocumentMode ? (
            <QaWorkbench
              canManage={canAuthorCurrentStage}
              onMessage={setGovernanceMessage}
              onRemoteRefs={mergeAdoRemoteRefs}
              organizationUrl={adoOrganizationUrl}
              projectId={backendProjectId}
              projectReference={adoProjectReference}
              roleLabel={currentRole}
              selectedCaseId={qaContext.caseId}
              activeTab={qaContext.tab}
              onSelectionChange={(selection) => setQaContext(selection)}
            />
          ) : (
            <div className={`document-grid ${rightRailCollapsed || focusMode ? "rail-collapsed" : ""}`}>
              <nav className="outline-panel" aria-label="Document outline">
                <label className="compact-section-select"><span>Section</span><select aria-label="Selected document section" disabled={!backendReady} value={selectedSection.id} onChange={event => setSelectedSectionId(event.target.value)}>{currentDocument.sections.map(section => <option key={section.id} value={section.id}>{section.title} · {sectionStatuses[currentDocument.id]?.[section.id] ?? section.status}</option>)}</select></label>
                <div className="section-title">
                  <BookOpen size={16} aria-hidden="true" />
                  Document Outline
                </div>
                {currentDocument.sections.map((section) => {
                  const status = sectionStatuses[currentDocument.id]?.[section.id] ?? section.status;
                  return (
                    <button
                      key={section.id}
                      className={selectedSection.id === section.id ? "selected" : ""}
                      disabled={!backendReady}
                      onClick={() => setSelectedSectionId(section.id)}
                      type="button"
                    >
                      <span>{section.title}</span>
                      <StatusPill status={status} />
                    </button>
                  );
                })}
              </nav>

              <article className="document-canvas">
                <div className="section-toolbar">
                  <div>
                    <span className="mini-label">Selected section</span>
                    <h3>{selectedSection.title}</h3>
                  </div>
                  <div className="section-state-stack">
                    <StatusPill status={currentStatus} />
                    <SectionSyncPill sync={selectedSectionSync} />
                    {(rightRailCollapsed || focusMode) && (
                      <button
                        className="rail-open-button"
                        type="button"
                        onClick={() => setRightRailCollapsed(false)}
                      >
                        Show rail
                      </button>
                    )}
                  </div>
                </div>

                {selectedSectionPendingActions.length > 0 && (
                  <div className="section-ai-preview" aria-label="Pending AI draft for selected section">
                    {selectedSectionPendingActions.slice(0, 1).map((action) => {
                      const draftCollapsed = collapsedDraftIds.has(action.id);
                      return (
                      <div key={action.id} className={draftCollapsed ? "draft-collapsed" : undefined}>
                        <div className="section-ai-preview-header">
                          <div>
                            <span className="mini-label">
                              {isClarificationAction(action)
                                ? "Clarification needed"
                                : isWebhookCommentTriageAction(action)
                                  ? "Webhook comment triage"
                                  : "Pending AI draft"}
                            </span>
                            <strong>
                              {action.title}
                              {typeof action.payload.confidence === "number" && (
                                <span
                                  className={`confidence-chip ${confidenceTone(action.payload.confidence)}`}
                                  title="Model-reported confidence, not independent verification of the draft"
                                >
                                  {Math.round(action.payload.confidence * 100)}% model confidence
                                </span>
                              )}
                            </strong>
                            <WebhookSourceLine source={action.payload.webhookSource} />
                            <AgentSourceLine source={action.payload.agentSource} />
                            <BmadSourceLine source={action.payload.bmadSource} />
                          </div>
                          <div>
                            <button
                              className="draft-collapse-toggle"
                              type="button"
                              aria-expanded={!draftCollapsed}
                              title={draftCollapsed ? "Expand the draft" : "Collapse the draft to see the section content"}
                              onClick={() =>
                                setCollapsedDraftIds((current) => {
                                  const next = new Set(current);
                                  if (next.has(action.id)) {
                                    next.delete(action.id);
                                  } else {
                                    next.add(action.id);
                                  }
                                  return next;
                                })
                              }
                            >
                              <ChevronDown
                                size={15}
                                aria-hidden="true"
                                style={{ transform: draftCollapsed ? "rotate(-90deg)" : "none" }}
                              />
                              {draftCollapsed ? "Expand" : "Collapse"}
                            </button>
                            {isWebhookCommentTriageAction(action) ? (
                              <button
                                className="apply-proposal-button"
                                type="button"
                                disabled={triagingActionIds.has(action.id)}
                                onClick={() => void triageWebhookCommentAction(action)}
                              >
                                {triagingActionIds.has(action.id) ? "Triaging..." : "Triage with agent"}
                              </button>
                            ) : isClarificationAction(action) ? (
                              <button
                                className="apply-proposal-button"
                                type="button"
                                onClick={() => answerClarificationAction(action)}
                              >
                                Answer in chat
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftMessage(`Update the pending draft for ${selectedSection.title}: `)
                                  }
                                >
                                  Edit draft
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftMessage(`Append to the pending draft for ${selectedSection.title}: `)
                                  }
                                >
                                  Append
                                </button>
                                <button
                                  className="apply-proposal-button"
                                  type="button"
                                  disabled={
                                    busyActionIds.has(action.id) ||
                                    action.payload.documentReady === false ||
                                    isPolicyBlocked(action) ||
                                    !canApplyAction(action)
                                  }
                                  onClick={() => void applyProposedAction(action)}
                                >
                                  {busyActionIds.has(action.id) ? "Applying..." : "Apply"}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={busyActionIds.has(action.id)}
                              onClick={() => void rejectProposedAction(action)}
                            >
                              {busyActionIds.has(action.id)
                                ? isClarificationAction(action)
                                  ? "Dismissing..."
                                  : "Rejecting..."
                                : isClarificationAction(action)
                                  ? "Dismiss"
                                  : "Reject"}
                            </button>
                          </div>
                        </div>
                        <PolicyHold action={action} />
                        {action.payload.documentReady === false && (
                          <div className="document-ready-warning">
                            <AlertTriangle size={14} aria-hidden="true" />
                            <div>
                              <strong>Document draft is not ready to apply.</strong>
                              {(action.payload.documentReadyBlockers ?? []).map((blocker) => (
                                <span key={blocker}>{blocker}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        <WebhookCommentBlock action={action} />
                        <ClarificationBlock action={action} />
                        {draftCollapsed ? (
                          <button
                            className="draft-collapsed-hint"
                            type="button"
                            onClick={() =>
                              setCollapsedDraftIds((current) => {
                                const next = new Set(current);
                                next.delete(action.id);
                                return next;
                              })
                            }
                          >
                            Draft hidden so you can read the section below — Apply to write it, or expand to review.
                          </button>
                        ) : (
                          <>
                        <pre>{formatProposedActionPreview(action)}</pre>
                        {action.payload.visualDrafts?.length ? (
                          <div className="visual-preview-list" aria-label="Visual proposal preview">
                            {action.payload.visualDrafts.map((visual, index) => (
                              <VisualDraftCard key={`${action.id}-visual-${index}`} visual={visual} />
                            ))}
                          </div>
                        ) : null}
                        {!isWebhookCommentTriageAction(action) && !isClarificationAction(action) && (
                          <div className="proposal-compare-grid">
                            <div>
                              <span className="mini-label">Before</span>
                              <p>{selectedSectionBody.join(" ").slice(0, 420) || "No section text yet."}</p>
                            </div>
                            <div>
                              <span className="mini-label">
                                {action.payload.bddDrafts?.length
                                  ? "BDD draft"
                                  : action.type === "replace_section_body" || action.type === "append_section_paragraph"
                                    ? "Proposed changes"
                                    : "Document-ready draft"}
                              </span>
                              {action.type === "replace_section_body" || action.type === "append_section_paragraph" ? (
                                <WordDiff
                                  after={formatProposedActionPreview(action)}
                                  before={selectedSectionBody.join(" ")}
                                  mode={action.type === "append_section_paragraph" ? "append" : "replace"}
                                />
                              ) : (
                                <p>{formatProposedActionPreview(action)}</p>
                              )}
                            </div>
                            <div>
                              <span className="mini-label">Source Evidence</span>
                              {action.payload.templateSource && <span className="template-source-badge">{action.payload.templateSource.templateId} · v{action.payload.templateSource.version}</span>}
                              <div className="source-badge-list">
                                {(action.payload.sourceReferences?.length
                                  ? action.payload.sourceReferences
                                  : contextualReferences.slice(0, 3)
                                ).map((reference) => (
                                  <a key={reference.id} href={reference.url} target="_blank" rel="noreferrer">
                                    <ExternalLink size={12} aria-hidden="true" />
                                    {reference.title}
                                  </a>
                                ))}
                                {action.payload.citations?.map((citation) => (
                                  <span key={citation}>{citation}</span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                          </>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}

                {logicalArtifactId(currentDocument.id) === "standards-os" &&
                  (selectedSection.id === "templates" || selectedSection.id === "patterns") && (
                    <TemplateLibrary key={selectedSection.id} role={currentRole} category={selectedSection.id as StandardsDocumentCategory} />
                  )}

                <div className="editable-section">
                  {activeStage === "standards" && /quality rules/i.test(selectedSection.title) && <StandardsPolicyEditor canEdit={canAuthorCurrentStage} actorRole={currentRole} onSaved={reloadWorkbenchSnapshot} />}
                  {isRequirementsSection && <RequirementsWorkbench key={`requirements:${backendProjectId}:${currentDocument.type}`} projectId={backendProjectId} business={currentDocument.type === "BRS"} actorRole={currentRole} canAuthor={canAuthorCurrentStage} canApprove={canApproveCurrentStage} onSaved={reloadWorkbenchSnapshot} selectedRecordId={selectedRequirementId} onSelectRecord={setSelectedRequirementId} />}
                  {canAuthorCurrentStage && <SectionVisualToolbar
                    key={`visuals:${currentDocument.id}:${selectedSection.id}`}
                    projectId={activeStage === "standards" ? "global-standards" : backendProjectId}
                    documentId={currentDocument.id} sectionId={selectedSection.id} actorRole={currentRole}
                    paragraphCount={selectedSectionBody.length} visuals={selectedSectionVisuals}
                    onSaved={reloadWorkbenchSnapshot}
                  />}
                  <SectionVisualList
                    visuals={selectedSectionVisuals}
                    placement="before-section"
                    renderingVisualIds={renderingVisualIds}
                    onRender={(visual) => void renderSectionVisualBlock(visual)}
                  />
                  <SectionTextContainer className={isRequirementsSection ? "requirements-projection" : "section-editor-wrapper"}>
                  {isRequirementsSection && <summary>Document text</summary>}
                  <SectionContentEditor
                    key={`${currentDocument.id}:${selectedSection.id}`}
                    documentId={currentDocument.id} sectionId={selectedSection.id} title={selectedSection.title}
                    body={selectedSectionBody} revision={selectedSection.revision} actorRole={currentRole} canEdit={canAuthorCurrentStage}
                    onSaveState={setSectionSaveState}
                    onSaved={(section) => {
                      setSectionBodies((current) => ({ ...current, [currentDocument.id]: { ...current[currentDocument.id], [section.id]: section.body } }));
                      setSectionStatuses((current) => ({ ...current, [currentDocument.id]: { ...current[currentDocument.id], [section.id]: section.status as SectionStatus } }));
                      if (section.sync) setSectionSyncStatuses((current) => ({ ...current, [currentDocument.id]: { ...current[currentDocument.id], [section.id]: section.sync as SectionSyncMetadata } }));
                      setDocumentsByStageState((current) => ({ ...current, [activeStage]: current[activeStage].map((document) => document.id === currentDocument.id ? { ...document, sections: document.sections.map((item) => item.id === section.id ? { ...item, ...section, status: section.status as SectionStatus, sync: section.sync as SectionSyncMetadata } : item) } : document) }));
                      void refreshWorkbenchMetadata();
                    }}
                    renderParagraph={(paragraph, index) => (
                    <div
                      key={`${selectedSection.id}-${index}`}
                      className={paragraphIsUncoveredBr(paragraph) ? "br-uncovered" : undefined}
                    >
                      {paragraphIsUncoveredBr(paragraph) && (
                        <span className="br-uncovered-chip">Not covered by FRS — descope candidate</span>
                      )}
                      <p>
                        {paragraph}
                      </p>
                      <SectionVisualList
                        visuals={selectedSectionVisuals}
                        placement="after-paragraph"
                        paragraphIndex={index}
                        renderingVisualIds={renderingVisualIds}
                        onRender={(visual) => void renderSectionVisualBlock(visual)}
                      />
                    </div>
                  )} />
                  </SectionTextContainer>
                  <SectionVisualList
                    visuals={selectedSectionVisuals}
                    placement="after-section"
                    renderingVisualIds={renderingVisualIds}
                    onRender={(visual) => void renderSectionVisualBlock(visual)}
                  />
                </div>

                {logicalArtifactId(currentDocument.id) === "standards-os" &&
                  (selectedSection.id === "templates" || selectedSection.id === "patterns") && (
                    <StandardsDocumentManager
                      canManage={canAuthorCurrentStage}
                      category={selectedSection.id as StandardsDocumentCategory}
                      documents={standardsDocuments.filter((document) => document.category === selectedSection.id)}
                      message={standardsDocumentMessage}
                      onDelete={(documentId) =>
                        void deleteStandardsDocument(documentId).catch((error) =>
                          setStandardsDocumentMessage(
                            error instanceof Error ? error.message : "Could not delete standards document.",
                          ),
                        )
                      }
                      onReplace={(documentId, file) =>
                        void replaceStandardsDocumentFile(documentId, file).catch((error) =>
                          setStandardsDocumentMessage(
                            error instanceof Error ? error.message : "Could not replace standards document file.",
                          ),
                        )
                      }
                      onUpdate={(documentId, patch) =>
                        void updateStandardsDocument(documentId, patch).catch((error) =>
                          setStandardsDocumentMessage(
                            error instanceof Error ? error.message : "Could not update standards document.",
                          ),
                        )
                      }
                      onUpload={(category, file, metadata) =>
                        void createStandardsDocument(category, file, metadata).catch((error) =>
                          setStandardsDocumentMessage(
                            error instanceof Error ? error.message : "Could not upload standards document.",
                          ),
                        )
                      }
                    />
                  )}
                {logicalArtifactId(currentDocument.id) === "standards-os" &&
                  !canAuthorCurrentStage &&
                  (selectedSection.id === "templates" || selectedSection.id === "patterns") && (
                    <p className="role-permission-hint">Only an Admin can manage global standards files.</p>
                  )}

                <div className="trace-badges" aria-label="Traceability badges">
                  {selectedSection.badges.map((badge) => (
                    <span key={badge}>
                      <Link2 size={13} aria-hidden="true" />
                      {badge}
                    </span>
                  ))}
                  {selectedSectionReferences.map((reference) => (
                    <a key={reference.id} href={reference.url} target="_blank" rel="noreferrer">
                      <ExternalLink size={13} aria-hidden="true" />
                      {reference.title}
                    </a>
                  ))}
                </div>

                <div className="review-controls" aria-label="Section review controls">
                  {canAuthorCurrentStage && <button type="button" onClick={() => updateSelectedStatus("Draft")}>
                    <PenLine size={16} aria-hidden="true" />
                    Draft
                  </button>}
                  {canReviewCurrentStage && <button type="button" disabled={sectionSaveState !== "saved"} onClick={() => void updateSelectedStatus("Reviewed")}>
                    <ClipboardCheck size={16} aria-hidden="true" />
                    Request review
                  </button>}
                  {canApproveCurrentStage && <button type="button" disabled={sectionSaveState !== "saved"} onClick={() => void updateSelectedStatus("Approved")}>
                    <BadgeCheck size={16} aria-hidden="true" />
                    Approve revision
                  </button>}
                  {canApproveCurrentStage && <button type="button" disabled={sectionSaveState !== "saved"} onClick={() => setChangeRequest({ documentId: currentDocument.id, sectionId: selectedSection.id, revision: selectedSection.revision, title: selectedSection.title })}><MessageSquareText size={16} />Request changes</button>}
                  {currentStatus === "Approved" && canPublishCurrentStage && (
                    <button type="button" disabled={sectionSaveState !== "saved"} onClick={() => void postSelectedSectionToAdo()}>
                      <GitBranch size={16} aria-hidden="true" />
                      Post section to ADO
                    </button>
                  )}
                  {selectedSectionAdoUrl && (
                    <a className="ado-section-link" href={selectedSectionAdoUrl} target="_blank" rel="noreferrer">
                      <ExternalLink size={16} aria-hidden="true" />
                      Open in ADO
                    </a>
                  )}
                  {!canAuthorCurrentStage && !canReviewCurrentStage && !canApproveCurrentStage && (
                    <span className="role-permission-hint">Read-only for {currentRole}</span>
                  )}
                </div>

                {changeRequest && <RecordDialog title={`Request changes: ${changeRequest.title}`} submitLabel="Request changes" initial={{ comment: "" }} fields={[{ name: "comment", label: "Required changes and rationale", kind: "textarea", required: true }]} onClose={() => setChangeRequest(undefined)} onSave={async values => {
                  const response = await fetch(`/api/documents/${changeRequest.documentId}/sections/${changeRequest.sectionId}/approvals`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorRole: currentRole, decision: "changes requested", comment: values.comment, expectedRevision: changeRequest.revision }) });
                  const result = await readJsonResponse(response);
                  if (!response.ok) throw new Error(result.error ?? result.validation?.reasons?.join(" ") ?? "The review could not be recorded.");
                  await reloadWorkbenchSnapshot(); setGovernanceMessage("Changes requested. The section is now a draft; previous approval remains in its history.");
                }} />}
                {selectedSectionVersions.length > 0 && (
                  <details className="section-history">
                    <summary>Section history</summary>
                    <div>
                      {selectedSectionVersions.slice(0, 5).map((version) => (
                        <p key={version.id}>
                          <strong>{version.eventType.replace("_", " ")}</strong>
                          <span>{version.summary}</span>
                          <em>
                            {version.actorRole} · {formatTimestamp(version.createdAt)}
                          </em>
                        </p>
                      ))}
                    </div>
                  </details>
                )}

                {activeStage === "hla" && (
                  <ArchitectureViews
                    projectId={backendProjectId}
                    canEdit={canAuthorCurrentStage}
                    actorRole={currentRole}
                    selectedView={selectedArchitectureView}
                    onSelectView={(view) => {
                      setSelectedArchitectureView(view);
                      const title = view === "Application" || view === "Integration" ? "Application and Integration Architecture"
                        : view === "Technology" || view === "Deployment" ? "Technology and Deployment Architecture"
                        : view === "Security" ? "Security and Technology Notes" : `${view} Architecture`;
                      const section = currentDocument.sections.find(item => item.title === title);
                      if (section) setSelectedSectionId(section.id);
                    }}
                    onSaved={reloadWorkbenchSnapshot}
                  />
                )}
              </article>

              {!rightRailCollapsed && !focusMode && (
              <aside className="governance-rail" aria-label="Governance and traceability">
                <div className="rail-tabs" role="tablist" aria-label="Governance rail tabs" onKeyDown={navigateTabs}>
                  {railTabs.map((tab) => (
                    <button
                      key={tab}
                      className={activeRailTab === tab ? "active" : ""}
                      type="button"
                      onClick={() => setActiveRailTab(tab)}
                      role="tab"
                      aria-selected={activeRailTab === tab}
                      tabIndex={activeRailTab === tab ? 0 : -1}
                    >
                      <span>{tab}</span>
                      {railCounts[tab] > 0 && <em>{railCounts[tab]}</em>}
                    </button>
                  ))}
                </div>

                {activeRailTab === "Gate" && (
                  <>
                    <div className="rail-block">
                      <div className="section-title">
                        <ShieldCheck size={16} aria-hidden="true" />
                        Quality Gate
                      </div>
                      <div className="quality-list">
                        {currentDocument.qualityChecks.map((check) => (
                          <div className="quality-row" key={check.label}>
                            <QualityIcon state={check.state} />
                            <span>{check.label}</span>
                            <button
                              type="button"
                              onClick={() => void updateQualityCheck(check.label, "pass")}
                              disabled={check.state === "pass"}
                            >
                              {check.state === "pass" ? "Reviewed" : "Mark reviewed"}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rail-block">
                      <div className="section-title">
                        <FileCheck2 size={16} aria-hidden="true" />
                        Approvals
                      </div>
                      <div className="approval-list">
                        {currentDocument.approvals.map((approval, index) => (
                          <div key={approval}>
                            <span>{index + 1}</span>
                            <p>{approval}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {activeRailTab === "Traceability" && (
                  <TraceabilityWorkbench compact map={traceabilityMap} onOpen={openTraceTarget} onExpand={() => setWorkspaceMode("traceability")} />
                )}

                {activeRailTab === "References" && (
                  <div className="rail-block">
                    <div className="section-title">
                      <Library size={16} aria-hidden="true" />
                      Context References
                    </div>
                    <div className="reference-list">
                      {contextualReferences.map((reference) => (
                        <div key={reference.id} className="reference-card">
                          <span>{reference.source}</span>
                          <strong>{reference.title}</strong>
                          <em>{reference.type} · {reference.accessLevel}</em>
                          <div>
                            {/^(https?:\/\/|\/api\/)/.test(reference.url) ? <a href={reference.url} target="_blank" rel="noreferrer">
                              <ExternalLink size={13} aria-hidden="true" />
                              Open
                            </a> : <span>Not configured</span>}
                            <button type="button" disabled={!/^(https?:\/\/|\/api\/)/.test(reference.url)} onClick={() => void attachReferenceToSection(reference)}>
                              Link to section
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeRailTab === "ADO" && (
                  <div className="rail-block">
                    <div className="section-title">
                      <Network size={16} aria-hidden="true" />
                      ADO Remote Links
                    </div>
                    <div className="remote-ref-list compact">
                      {selectedSectionRemoteRefs.length > 0 ? (
                        selectedSectionRemoteRefs.map((ref) => (
                          <a key={remoteRefKey(ref)} href={ref.webUrl} target="_blank" rel="noreferrer">
                            <ExternalLink size={13} aria-hidden="true" />
                            <span>{ref.name ?? ref.path ?? ref.adoId}</span>
                            {ref.status && <em>{ref.status}</em>}
                          </a>
                        ))
                      ) : (
                        <p>No remote ADO references for this section yet.</p>
                      )}
                    </div>
                  </div>
                )}

                {activeRailTab === "Actions" && (
                  <div className="rail-block">
                    <div className="section-title">
                      <ClipboardList size={16} aria-hidden="true" />
                      Governed Actions
                    </div>
                    {actionPlans.length > 0 && (
                      <div className="action-plan-summary">
                        <strong>Derived ADO Plans</strong>
                        {actionPlans.slice(0, 3).map((action) => {
                          const plan = action.payload.derivedWorkItemPlan;
                          return (
                            <div key={`plan-${action.id}`}>
                              {plan ? <PublishStatusPill status={plan.publishStatus} /> : <span>{action.status}</span>}
                              <p>
                                {plan?.workItems.length ?? 0} new item(s), {plan?.skippedExisting.length ?? 0} skipped
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="action-history-list">
                      {recentGovernedActions.length > 0 ? (
                        recentGovernedActions.map((action) => (
                          <div className={`action-history-card ${action.status}`} key={action.id}>
                            <div className="action-history-heading">
                              <span>{formatActionStatus(action)}</span>
                              <strong>{action.title}</strong>
                              <em>{formatActionTimestamp(action)}</em>
                            </div>
                            {action.payload.derivedWorkItemPlan ? (
                              <div className="action-plan-detail">
                                <PublishStatusPill status={action.payload.derivedWorkItemPlan.publishStatus} />
                                <p>{formatDerivedPlanSummary(action)}</p>
                              </div>
                            ) : (
                              <p>{action.rationale}</p>
                            )}
                            <ClarificationBlock action={action} />
                            <AgentSourceLine source={action.payload.agentSource} />
                            <BmadSourceLine source={action.payload.bmadSource} />
                            <pre>{formatProposedActionPreview(action)}</pre>
                            <div className="action-history-controls">
                              {getActionDocumentId(action) && (
                                <button type="button" onClick={() => openActionTarget(action)}>
                                  Open target
                                </button>
                              )}
                              {action.status === "pending" &&
                                (isClarificationAction(action) ? (
                                  <button type="button" onClick={() => answerClarificationAction(action)}>
                                    Answer in chat
                                  </button>
                                ) : isWebhookCommentTriageAction(action) ? (
                                  <button
                                    type="button"
                                    disabled={triagingActionIds.has(action.id)}
                                    onClick={() => void triageWebhookCommentAction(action)}
                                  >
                                    {triagingActionIds.has(action.id) ? "Triaging..." : "Triage"}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={
                                      busyActionIds.has(action.id) ||
                                      action.payload.documentReady === false ||
                                      isPolicyBlocked(action) ||
                                      !canApplyAction(action)
                                    }
                                    onClick={() => void applyProposedAction(action)}
                                  >
                                    {busyActionIds.has(action.id) ? "Applying..." : "Apply"}
                                  </button>
                                ))}
                              {action.status === "pending" && (
                                <button
                                  type="button"
                                  disabled={busyActionIds.has(action.id)}
                                  onClick={() => void rejectProposedAction(action)}
                                >
                                  {busyActionIds.has(action.id)
                                    ? isClarificationAction(action)
                                      ? "Dismissing..."
                                      : "Rejecting..."
                                    : isClarificationAction(action)
                                      ? "Dismiss"
                                      : "Reject"}
                                </button>
                              )}
                              {action.status === "applied" &&
                                action.payload.revert &&
                                !action.payload.reverted && (
                                  <button
                                    type="button"
                                    title="Restore the section to its pre-apply text and status"
                                    onClick={() => void revertProposedAction(action)}
                                  >
                                    Revert
                                  </button>
                                )}
                            </div>
                          </div>
                        ))
                      ) : (
                        <p>No governed actions have been created yet.</p>
                      )}
                    </div>
                  </div>
                )}

                {activeRailTab === "Activity" && (
                  <>
                    <div className="rail-block">
                      <div className="section-title">
                        <Sparkles size={16} aria-hidden="true" />
                        Agent runs
                      </div>
                      <div className="agent-run-list">
                        {agentRuns.slice(0, 5).map((run) => (
                          <div className="agent-run-row" key={run.id}>
                            <strong>{run.skillId ?? run.agentRole ?? "Workbench agent"}</strong>
                            <span>{run.runtime?.startsWith("harness:") ? run.runtime : `Legacy history · ${run.runtime === "responses_beta_multi_agent" ? "Responses beta" : run.runtime ?? "Compatibility"}`}</span>
                            <small>
                              {run.trace?.delegated ? `${run.trace.subagentPaths?.length ?? 0} delegates · ` : ""}
                              {run.trace?.okfSkillIds?.length ? `${run.trace.okfSkillIds.length} OKF skills · ` : ""}
                              {run.trace?.toolCalls ?? 0} tools · {run.status}
                            </small>
                          </div>
                        ))}
                        {!agentRuns.length ? <p>No agent runs recorded for this project.</p> : null}
                      </div>
                    </div>
                    <div className="rail-block">
                      <div className="section-title">
                        <MessageSquareText size={16} aria-hidden="true" />
                        Comments
                      </div>
                      <div className="comment-list">
                        {currentDocument.comments.map((comment) => (
                          <p key={comment}>{comment}</p>
                        ))}
                      </div>
                    </div>
                    <div className="rail-block">
                      <div className="section-title">
                        <Download size={16} aria-hidden="true" />
                        Export
                      </div>
                      <div className="export-grid">
                        {exportTargets.map((target) => (
                          <button key={target} type="button" disabled={sectionSaveState !== "saved" || target === "OpenSpec"} title={target === "OpenSpec" ? "OpenSpec package export is not available. Use the guided OpenSpec workflows to prepare a specification." : undefined} onClick={() => {
                            if (target === "Azure DevOps") { setWorkspaceMode("ado"); setAdoPanelOpen(true); return; }
                            const format = target === "Markdown" ? "markdown" : target === "Word (.doc)" ? "word" : "print";
                            window.open(`/api/documents/${encodeURIComponent(currentDocument.id)}/export?format=${format}`, "_blank", "noopener,noreferrer");
                          }}>
                            {target}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </aside>
              )}
            </div>
          )}
        </section>
        )}

        {workspaceMode === "ado" && (
          <section className="workspace-surface ado-workspace" aria-label="Azure DevOps workspace">
            <AdoProjectPanel
              busyAction={adoBusyAction}
              importedDrafts={adoImportedDrafts}
              isOpen={adoPanelOpen}
              message={adoMessage}
              onApplyImportedDraft={applyImportedDraft}
              onCreateProject={createAdoProjectFromPreview}
              onImport={importFromAdo}
              onOrganizationUrlChange={setAdoOrganizationUrl}
              onPreviewCreate={previewAdoProjectCreate}
              onProjectReferenceChange={setAdoProjectReference}
              onPublish={publishToAdo}
              onResolve={resolveAdoProject}
              onToggleOpen={() => setAdoPanelOpen((current) => !current)}
              organizationUrl={adoOrganizationUrl}
              preview={adoPreview}
              projectReference={adoProjectReference}
              publishResult={adoPublishResult}
              remoteRefs={adoRemoteRefs}
              status={adoStatus}
            />
          </section>
        )}

        {workspaceMode === "actions" && (
          <section className="workspace-surface action-workspace" aria-label="Governed actions">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">Governance queue</span>
                <h2>Actions</h2>
              </div>
              <span>{pendingActions.length} pending</span>
            </div>
            {actionPlans.length > 0 && (
              <div className="action-plan-summary">
                <strong>Derived ADO Plans</strong>
                {actionPlans.slice(0, 4).map((action) => {
                  const plan = action.payload.derivedWorkItemPlan;
                  return (
                    <div key={`workspace-plan-${action.id}`}>
                      {plan ? <PublishStatusPill status={plan.publishStatus} /> : <span>{action.status}</span>}
                      <p>
                        {plan?.workItems.length ?? 0} new item(s), {plan?.skippedExisting.length ?? 0} skipped
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="action-history-list wide">
              {recentGovernedActions.length > 0 ? (
                recentGovernedActions.map((action) => (
                  <div className={`action-history-card ${action.status}`} key={action.id}>
                    <div className="action-history-heading">
                      <span>{formatActionStatus(action)}</span>
                      <strong>{action.title}</strong>
                      <em>{formatActionTimestamp(action)}</em>
                    </div>
                    {action.payload.derivedWorkItemPlan ? (
                      <div className="action-plan-detail">
                        <PublishStatusPill status={action.payload.derivedWorkItemPlan.publishStatus} />
                        <p>{formatDerivedPlanSummary(action)}</p>
                      </div>
                    ) : (
                      <p>{action.rationale}</p>
                    )}
                    <WebhookSourceLine source={action.payload.webhookSource} />
                    <ClarificationBlock action={action} />
                    <AgentSourceLine source={action.payload.agentSource} />
                    <BmadSourceLine source={action.payload.bmadSource} />
                    <pre>{formatProposedActionPreview(action)}</pre>
                    <div className="action-history-controls">
                      {getActionDocumentId(action) && (
                        <button type="button" onClick={() => openActionTarget(action)}>
                          Open target
                        </button>
                      )}
                      {action.status === "pending" &&
                        (isClarificationAction(action) ? (
                          <button type="button" onClick={() => answerClarificationAction(action)}>
                            Answer in chat
                          </button>
                        ) : isWebhookCommentTriageAction(action) ? (
                          <button
                            type="button"
                            disabled={triagingActionIds.has(action.id)}
                            onClick={() => void triageWebhookCommentAction(action)}
                          >
                            {triagingActionIds.has(action.id) ? "Triaging..." : "Triage"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              busyActionIds.has(action.id) ||
                              action.payload.documentReady === false ||
                              isPolicyBlocked(action) ||
                              !canApplyAction(action)
                            }
                            onClick={() => void applyProposedAction(action)}
                          >
                            {busyActionIds.has(action.id) ? "Applying..." : "Apply"}
                          </button>
                        ))}
                      {action.status === "pending" && (
                        <button
                          type="button"
                          disabled={busyActionIds.has(action.id)}
                          onClick={() => void rejectProposedAction(action)}
                        >
                          {busyActionIds.has(action.id)
                            ? isClarificationAction(action)
                              ? "Dismissing..."
                              : "Rejecting..."
                            : isClarificationAction(action)
                              ? "Dismiss"
                              : "Reject"}
                        </button>
                      )}
                      {action.status === "applied" && action.payload.revert && !action.payload.reverted && (
                        <button
                          type="button"
                          title="Restore the section to its pre-apply text and status"
                          onClick={() => void revertProposedAction(action)}
                        >
                          Revert
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p>No governed actions have been created yet.</p>
              )}
            </div>
          </section>
        )}

        {workspaceMode === "traceability" && (
          <section className="workspace-surface" aria-label="Project traceability matrix">
            <div className="workspace-surface-heading"><div><span className="mini-label">{currentProject?.name}</span><h2>Traceability</h2></div><button type="button" onClick={() => setWorkspaceMode("document")}>Back to document</button></div>
            <TraceabilityWorkbench map={traceabilityMap} onOpen={openTraceTarget} />
          </section>
        )}

        {workspaceMode === "references" && (
          <section className="workspace-surface references-workspace" aria-label="Reference materials">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">Context sources</span>
                <h2>References</h2>
              </div>
              <span>{contextualReferences.length} relevant</span>
            </div>
            <div className="reference-list expanded">
              {contextualReferences.length > 0 ? (
                contextualReferences.map((reference) => (
                  <div key={reference.id} className="reference-card">
                    <span>{reference.source}</span>
                    <strong>{reference.title}</strong>
                    <em>{reference.type} · {reference.accessLevel}</em>
                    <div>
                      {/^(https?:\/\/|\/api\/)/.test(reference.url) ? <a href={reference.url} target="_blank" rel="noreferrer">
                        <ExternalLink size={13} aria-hidden="true" />
                        Open
                      </a> : <span>Not configured</span>}
                      <button type="button" disabled={!/^(https?:\/\/|\/api\/)/.test(reference.url)} onClick={() => void attachReferenceToSection(reference)}>
                        Link to section
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p>No reference material matches the selected section yet.</p>
              )}
            </div>
          </section>
        )}

        {workspaceMode === "skills" && (
          <section className="workspace-surface skills-workspace" aria-label="Global agent skills">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">Global standards</span>
                <h2>Agent Skills</h2>
              </div>
              <div className="skills-heading-actions">
                <span className={`skill-validation ${agentSkillValidation?.valid ? "valid" : "invalid"}`}>
                  {agentSkillValidation?.valid ? "OKF valid" : "Validation required"}
                </span>
                <button type="button" onClick={() => void loadAgentSkills()}>Validate bundle</button>
                <button
                  type="button"
                  onClick={() => {
                    setAgentSkillMessage("");
                    setSelectedAgentSkillId(undefined);
                    setCreatingAgentSkill(true);
                    setAgentSkillDialogOpen(true);
                  }}
                >
                  New skill
                </button>
              </div>
            </div>
            <p className="skills-intro">
              Active skills are global standards. They guide specialist agents and remain versioned, reviewable, and traceable across projects.
            </p>
            {agentSkillMessage ? <p className="skills-message">{agentSkillMessage}</p> : null}
            {agentSkillValidation?.findings.length ? (
              <div className="skills-findings">
                {agentSkillValidation.findings.map((finding, index) => (
                  <p key={`${finding.file}-${index}`} className={finding.level}>{finding.file}: {finding.message}</p>
                ))}
              </div>
            ) : null}
            <div className="skill-domain-list">
              {groupAgentSkills(agentSkills).map(([domain, skills]) => (
                <section className="skill-domain-group" key={domain} aria-label={`${formatSkillDomain(domain)} skills`}>
                  <header><h3>{formatSkillDomain(domain)}</h3><span>{skills.length} skills</span></header>
                  <div className="skills-grid">
                    {skills.map((skill) => (
                      <button
                        aria-label={`View ${skill.title}`}
                        className="skill-card"
                        key={skill.id}
                        type="button"
                        onClick={() => {
                          setAgentSkillMessage("");
                          setSelectedAgentSkillId(skill.id);
                          setCreatingAgentSkill(false);
                          setAgentSkillDialogOpen(true);
                        }}
                      >
                        <div><span>{skill.domain} · {skill.executionAuthority.replace(/_/g, " ")}</span><b className={skill.status}>{skill.status}</b></div>
                        <h3>{skill.title}</h3>
                        <p>{skill.description}</p>
                        {skill.methodRole ? <small>Role: {skill.methodRole}</small> : null}
                        {skill.eligibleStages.length ? <small>Stages: {skill.eligibleStages.join(", ")}</small> : null}
                        {skill.artifactKinds.length ? <small>Artifacts: {skill.artifactKinds.join(", ")}</small> : null}
                        <small>v{skill.version} · {skill.agentMode === "multi_agent_review" ? "Multi-agent review" : "Root-only"}</small>
                        <span className="skill-card-open">View full skill</span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </section>
        )}

        {workspaceMode === "monitors" && (
          <section className="workspace-surface monitors-workspace" aria-label="Governance monitors">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">Governance monitors</span>
                <h2>Open Findings</h2>
              </div>
              <button className="monitor-scan-button" type="button" onClick={() => void scanMonitorsNow()} disabled={monitorScanning}>
                {monitorScanning ? "Scanning..." : "Scan now"}
              </button>
            </div>
            {monitorFindings.length === 0 ? (
              <p className="inbox-empty">
                No open findings. Stale drafts, untriaged comments, coverage gaps, and traceability blockers will appear here.
              </p>
            ) : (
              <div className="monitor-list">
                {monitorFindings.slice(0, 30).map((finding) => (
                  <div key={finding.key} className={`monitor-item ${finding.severity}`}>
                    <button className="monitor-item-main" type="button" onClick={() => openMonitorFinding(finding)}>
                      <span className="monitor-item-title">{finding.title}</span>
                      {finding.detail ? <span className="monitor-item-detail">{finding.detail}</span> : null}
                    </button>
                    <div className="monitor-item-actions">
                      {finding.suggestedPrompt ? (
                        <button type="button" onClick={() => openMonitorFinding(finding, true)}>
                          Draft fix
                        </button>
                      ) : null}
                      <button type="button" onClick={() => void dismissMonitorFinding(finding)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {workspaceMode === "settings" && (
          <section className="workspace-surface settings-workspace" aria-label="Workbench settings">
            <div className="workspace-surface-heading">
              <div>
                <span className="mini-label">Workspace preferences</span>
                <h2>Settings</h2>
              </div>
              <button type="button" onClick={() => setCommandPaletteOpen(true)}>
                Open command launcher
              </button>
            </div>
            <div className="settings-grid">
              <label>
                Current role
                <select
                  aria-label="Current role"
                  value={currentRole}
                  onChange={(event) => updateCurrentRole(event.target.value)}
                >
                  {WORKBENCH_ROLES.map((role) => <option key={role}>{role}</option>)}
                </select>
              </label>
              <label>
                Assistant width
                <input
                  type="range"
                  min="300"
                  max="620"
                  value={leftPanelWidth}
                  onChange={(event) => setLeftPanelWidth(Number(event.target.value))}
                />
              </label>
              <label>
                Summary width
                <input
                  type="range"
                  min="260"
                  max="420"
                  value={rightPanelWidth}
                  onChange={(event) => setRightPanelWidth(Number(event.target.value))}
                />
              </label>
              <button type="button" onClick={() => setFocusMode((current) => !current)} aria-pressed={focusMode}>
                {focusMode ? "Exit focus mode" : "Enter focus mode"}
              </button>
            </div>
          </section>
        )}

        {workspaceMode !== "assistant" && workspaceMode !== "project-chat" && harnessEnabled && harnessRunId && <section className="persistent-chat-bar" aria-label="Pending task conversation"><strong>Task conversation</strong><button type="button" onClick={() => setWorkspaceMode("assistant")}>Open task conversation</button></section>}

        {workspaceMode !== "assistant" && workspaceMode !== "project-chat" && !(harnessEnabled && harnessRunId) && (
          <section className="persistent-chat-bar" aria-label="Persistent stage assistant">
            <div className="persistent-chat-context">
              <MessageSquareText size={18} aria-hidden="true" />
              <span>
                <strong>Stage Assistant</strong>
                <em>
                  {activeStageConfig.title} / {currentDocument.type}
                </em>
              </span>
            </div>

            {uploadedDocuments.length > 0 && (
              <div className="attached-documents compact" aria-label="Attached documents">
                {uploadedDocuments.map((document) => (
                  <span key={document.id}>
                    <FileText size={14} aria-hidden="true" />
                    <strong>{document.name}</strong>
                    <em>{document.size}</em>
                    <button
                      type="button"
                      aria-label={`Remove ${document.name}`}
                      title={`Remove ${document.name}`}
                      onClick={() => removeUploadedDocument(document.id)}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <ReplyContextPill
              context={composerReplyContext}
              onClear={() => setActiveReplyContext({ kind: "normal" })}
            />
            <QuestionSuggestionChips
              suggestions={composerQuestionSuggestions}
              onSelect={applyComposerSuggestion}
            />

            <div className="persistent-chat-input">
              <input
                ref={fileInputRef}
                className="file-input"
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.md,.txt,.csv,.xlsx,.xls,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/gif,image/webp"
                onChange={handleDocumentUpload}
                aria-label="Upload documents"
              />
              <button
                className="upload-button"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload documents"
                aria-label="Upload documents"
              >
                <Paperclip size={18} aria-hidden="true" />
              </button>
              <textarea
                ref={assistantTextareaRef}
                placeholder={composerPlaceholder(activeStage, composerReplyContext)}
                aria-label="Message"
                value={draftMessage}
                onChange={(event) => setDraftMessage(event.target.value)}
                onPaste={(event) => void handleComposerPaste(event)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    sendDraftMessage();
                  }
                }}
              />
              <button
                className="send-button"
                type="button"
                title="Send message"
                aria-label="Send message"
                onClick={sendDraftMessage}
                disabled={isStreaming}
              >
                <Send size={18} aria-hidden="true" />
              </button>
              <button className="open-assistant-button" type="button" aria-label="Open chat" title="Open chat" onClick={() => setWorkspaceMode("assistant")}>
                <MessageSquareText size={18} aria-hidden="true" />
                <span>Open chat</span>
              </button>
            </div>
          </section>
        )}

        {workspaceMode === "assistant" && !focusMode && (
        <details className="captured-rail" aria-label="Captured so far">
          <summary>Captured inputs and progress</summary>
          <div className="captured-header">
            <div>
              <span className="mini-label">Captured so far</span>
              <h2>{activeClarification ? "Blocked" : `${interviewCompletion}%`}</h2>
            </div>
            <span>
	              {activeClarification
	                ? "Inputs captured; answer still needed"
	                : `${selectedInterviewProgress ? effectiveAnsweredRequiredCount : reviewedCount}/${
	                    selectedInterviewProgress?.requiredCount ?? currentDocument.sections.length
	                  } required`}
            </span>
          </div>
          <div className="captured-progress" aria-hidden="true">
            <span style={{ width: `${interviewCompletion}%` }} />
          </div>
          {activeClarification && (
            <div className="captured-blocker-callout" role="status">
              <strong>Answer still needed</strong>
              <span>{activeClarificationQuestions[0] ?? "The agent needs clarification before it can continue."}</span>
            </div>
          )}

          <section className="captured-block">
            <h3>Current target</h3>
            <dl>
              <div>
                <dt>Document</dt>
                <dd>{currentDocument.type}</dd>
              </div>
              <div>
                <dt>Section</dt>
                <dd>{selectedSection.title}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{currentStatus}</dd>
              </div>
            </dl>
          </section>

          <CurrentProcessCard history={processHistory} process={activeProcess} />

          <section className="captured-block">
            <h3>Required inputs</h3>
            {selectedInterviewProgress?.fields.length ? (
              <div className="captured-field-checklist">
                {selectedInterviewProgress.fields.map((field) => {
                  const answerText = field.answer?.answer ?? field.reusedAnswer?.answer ?? "";
                  const fieldAnswered = field.effectiveAnswered ?? field.answered;
                  const shouldCollapseAnswer = fieldAnswered && answerText.length > 180;
                  return (
                    <div className={fieldAnswered ? "answered" : ""} key={field.fieldId}>
                      <QualityIcon state={fieldAnswered ? "pass" : "open"} />
                      <span>
                        <strong>{field.label}</strong>
                        {field.reusedAnswer ? (
                          <small>
                            Reused from {field.reusedAnswer.sourceSectionTitle ?? field.reusedAnswer.sourceSectionId}
                          </small>
                        ) : null}
                        {shouldCollapseAnswer ? (
                          <details className="captured-evidence-details">
                            <summary>View captured answer</summary>
                            <em>{answerText}</em>
                          </details>
                        ) : (
                          <em>{fieldAnswered ? answerText : field.question}</em>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p>No interview inputs are configured for this section.</p>
            )}
          </section>

          <section className="captured-block">
            <h3>Next missing input</h3>
            <p>{effectiveNextMissingField?.question ?? "All required inputs are captured for this section."}</p>
          </section>

          <section className="captured-block">
            <h3>Pending decisions</h3>
            {visiblePendingActions.length > 0 ? (
              <div className="captured-action-list">
                {visiblePendingActions.slice(0, 4).map((action) => (
                  <button key={action.id} type="button" onClick={() => openActionTarget(action, { focusRail: true })}>
                    <strong>{action.title}</strong>
                    {isClarificationAction(action) && firstClarificationQuestion(action) ? (
                      <em>{firstClarificationQuestion(action)}</em>
                    ) : null}
                    <span>{formatActionStatus(action)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p>No pending governed decisions.</p>
            )}
          </section>

          <section className="captured-block">
            <h3>Quick actions</h3>
            <div className="captured-action-list">
              <button type="button" onClick={() => setWorkspaceMode("document")}>Open document</button>
              <button type="button" onClick={() => setWorkspaceMode("actions")}>Review actions</button>
              <button type="button" onClick={() => setWorkspaceMode("ado")}>Open ADO</button>
            </div>
          </section>
        </details>
        )}
      </div>

      <AgentSkillDialog
        creating={creatingAgentSkill}
        message={agentSkillMessage}
        onClose={() => setAgentSkillDialogOpen(false)}
        onSave={saveAgentSkillDraft}
        open={agentSkillDialogOpen}
        skill={selectedAgentSkill}
      />

      {commandPaletteOpen && (
        <div className="command-palette-backdrop" role="presentation" onMouseDown={() => setCommandPaletteOpen(false)}>
          <section
            className="command-palette"
            role="dialog"
            aria-modal="true"
            aria-label="Command launcher"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="command-palette-heading">
              <div>
                <span className="mini-label">Action launcher</span>
                <strong>Run a workbench action</strong>
              </div>
              <button type="button" onClick={() => setCommandPaletteOpen(false)} aria-label="Close command launcher">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <input
              autoFocus
              className="command-search"
              aria-label="Search workbench actions"
              value={commandQuery}
              onChange={(event) => setCommandQuery(event.target.value)}
              placeholder="Search actions: approve, ADO, BDD, API, evidence..."
            />
            <div className="command-list">
              {filteredCommandActions.map((command) => (
                <button key={command.id} type="button" onClick={() => runCommand(command)}>
                  <strong>{command.label}</strong>
                  <span>{command.description}</span>
                </button>
              ))}
              {filteredCommandActions.length === 0 && <p>No matching actions.</p>}
            </div>
            <p className="command-shortcut">Shortcut: Cmd/Ctrl + K</p>
          </section>
        </div>
      )}

      {false && (
      <section className="chat-dock" aria-label="Persistent chat composer">
        <div className="chat-dock-context">
          <div>
            <span className="mini-label">Agent prompt</span>
            <strong>{activeStageConfig.title}</strong>
          </div>
          <span>{isStreaming ? "Streaming" : currentDocument.type}</span>
        </div>

        {governanceMessage && (
          <div className="governance-message">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{governanceMessage}</span>
          </div>
        )}

        {visiblePendingActions.length > 0 && (
          <div className="proposed-actions" aria-label="Assistant proposed actions">
            {visiblePendingActions.slice(0, 3).map((action) => (
              <div className="proposed-action" key={action.id}>
                <div>
                  <strong>{action.title}</strong>
                  <span>{action.rationale}</span>
                  {getActionSectionId(action) && getActionSectionId(action) !== selectedSection.id && (
                    <span className="action-target-line">
                      Target: {currentDocument.sections.find((section) => section.id === getActionSectionId(action))?.title ?? getActionSectionId(action)}
                    </span>
                  )}
                  <WebhookSourceLine source={action.payload.webhookSource} />
                  <AgentSourceLine source={action.payload.agentSource} />
                  <BmadSourceLine source={action.payload.bmadSource} />
                  <WebhookCommentBlock action={action} />
                  <ClarificationBlock action={action} />
                  <PolicyHold action={action} />
                  {action.payload.documentReady === false && (
                    <span className="document-ready-inline-warning">
                      {(action.payload.documentReadyBlockers ?? []).join(" ")}
                    </span>
                  )}
                  <pre>{formatProposedActionPreview(action)}</pre>
                  {action.payload.visualDrafts?.length ? (
                    <div className="visual-preview-list compact" aria-label="Visual proposal preview">
                      {action.payload.visualDrafts.map((visual, index) => (
                        <VisualDraftCard key={`${action.id}-dock-visual-${index}`} visual={visual} />
                      ))}
                    </div>
                  ) : null}
                </div>
                {isClarificationAction(action) ? (
                  <button type="button" onClick={() => answerClarificationAction(action)}>
                    Answer in chat
                  </button>
                ) : isWebhookCommentTriageAction(action) ? (
                  <button
                    type="button"
                    disabled={triagingActionIds.has(action.id)}
                    onClick={() => void triageWebhookCommentAction(action)}
                  >
                    {triagingActionIds.has(action.id) ? "Triaging..." : "Triage with agent"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      busyActionIds.has(action.id) ||
                      action.payload.documentReady === false ||
                      isPolicyBlocked(action) ||
                      !canApplyAction(action)
                    }
                    onClick={() => void applyProposedAction(action)}
                  >
                    {busyActionIds.has(action.id) ? "Applying..." : "Apply"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyActionIds.has(action.id)}
                  onClick={() => void rejectProposedAction(action)}
                >
                  {busyActionIds.has(action.id)
                    ? isClarificationAction(action)
                      ? "Dismissing..."
                      : "Rejecting..."
                    : isClarificationAction(action)
                      ? "Dismiss"
                      : "Reject"}
                </button>
              </div>
            ))}
          </div>
        )}

        {uploadedDocuments.length > 0 && (
          <div className="attached-documents" aria-label="Attached documents">
            {uploadedDocuments.map((document) => (
              <span key={document.id}>
                <FileText size={14} aria-hidden="true" />
                <strong>{document.name}</strong>
                <em>{document.size}</em>
                {document.indexingStatus && <em>{document.indexingStatus}</em>}
                <button
                  type="button"
                  aria-label={`Remove ${document.name}`}
                  title={`Remove ${document.name}`}
                  onClick={() => removeUploadedDocument(document.id)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="composer-prompt-chips" aria-label="Suggested prompts">
          {nextActionPrompts.map((prompt) => (
            <button key={prompt} type="button" onClick={() => setDraftMessage(prompt)}>
              {prompt}
            </button>
          ))}
        </div>

        <div className="chat-input-shell">
          <input
            ref={fileInputRef}
            className="file-input"
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.md,.txt,.csv,.xlsx,.xls,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/gif,image/webp"
            onChange={handleDocumentUpload}
            aria-label="Upload documents"
          />
          <button
            className="upload-button"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload documents"
            aria-label="Upload documents"
          >
            <Paperclip size={20} aria-hidden="true" />
          </button>
          <textarea
            ref={assistantTextareaRef}
            placeholder={composerPlaceholder(activeStage, composerReplyContext)}
            aria-label="Message"
            value={draftMessage}
            onChange={(event) => setDraftMessage(event.target.value)}
            onPaste={(event) => void handleComposerPaste(event)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendDraftMessage();
              }
            }}
          />
          <button
            className="send-button"
            type="button"
            title="Send message"
            aria-label="Send message"
            onClick={sendDraftMessage}
            disabled={isStreaming}
          >
            <Send size={20} aria-hidden="true" />
          </button>
        </div>
      </section>
      )}
    </main>
  );
}

function ProjectContextControl({
  activeProjectId,
  adoOrganizationUrl,
  adoProjectSearchMessage,
  adoProjectSearchQuery,
  adoProjectSearchResults,
  busyAction,
  currentProject,
  isOpen,
  message,
  newProjectName,
  newProjectInputRef,
  onAdoOrganizationUrlChange,
  onAdoProjectSearchQueryChange,
  onClearDownstreamStages,
  onCreateProject,
  onDeleteProject,
  onNewProjectNameChange,
  onPullAdoProject,
  onRenameProject,
  onSearchAdoProjects,
  onSwitchProject,
  onToggleOpen,
  projects,
}: {
  activeProjectId: string;
  adoOrganizationUrl: string;
  adoProjectSearchMessage: string;
  adoProjectSearchQuery: string;
  adoProjectSearchResults: AdoProjectSearchResult[];
  busyAction: string;
  currentProject?: LocalProject;
  isOpen: boolean;
  message: string;
  newProjectName: string;
  newProjectInputRef: RefObject<HTMLInputElement>;
  onAdoOrganizationUrlChange: (value: string) => void;
  onAdoProjectSearchQueryChange: (value: string) => void;
  onClearDownstreamStages: () => void;
  onCreateProject: () => void;
  onDeleteProject: (project: LocalProject) => void;
  onNewProjectNameChange: (value: string) => void;
  onPullAdoProject: (project: AdoProjectSearchResult) => void;
  onRenameProject: () => void;
  onSearchAdoProjects: () => void;
  onSwitchProject: (projectId: string) => void;
  onToggleOpen: () => void;
  projects: LocalProject[];
}) {
  const projectName = currentProject?.name ?? "Workbench Project";
  const [projectQuery, setProjectQuery] = useState("");
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const matchingProjects = projects.filter(project => `${project.name} ${project.ado_project_name ?? project.ado_project_reference ?? ""}`.toLowerCase().includes(projectQuery.toLowerCase()));
  const adoName = currentProject?.ado_project_name ?? currentProject?.ado_project_reference;
  const adoStatus = currentProject?.sync_status && currentProject.sync_status !== "local"
    ? currentProject.sync_status
    : adoName
      ? "linked"
      : "unlinked";
  const adoUrl = currentProject?.ado_project_web_url;

  return (
    <div className="project-context">
      <button
        className="project-context-button"
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={`Project: ${projectName}${adoName ? ` · ADO: ${adoName}` : ""}`}
      >
        <BriefcaseBusiness size={17} aria-hidden="true" />
        <span>
          <strong>Project: {projectName}</strong>
          <em>ADO: {adoName ? `${adoName} (${adoStatus})` : "not linked"}</em>
        </span>
      </button>

      {isOpen && (
        <div className="project-switcher" role="dialog" aria-label="Project switcher">
          <div className="project-switcher-header">
            <div>
              <span className="mini-label">Local workbench project</span>
              <strong>{projectName}</strong>
            </div>
            <button type="button" aria-label="Close project switcher" title="Close project switcher" onClick={onToggleOpen}><X size={15} /></button>
          </div>

          {adoUrl && (
            <a className="project-ado-link" href={adoUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={14} aria-hidden="true" />
              Open ADO project
            </a>
          )}

          <label className="project-local-search"><span>Switch project</span><input type="search" aria-label="Search local projects" placeholder="Find a local or linked project" value={projectQuery} onChange={event => setProjectQuery(event.target.value)} /></label>
          <div className="project-list" role="listbox" aria-label="Local projects">
            {matchingProjects.map((project) => {
              const isActive = project.id === activeProjectId || project.id === currentProject?.id;
              return (
                <div key={project.id} className="project-row-wrap">
                  <button
                    className={`project-row ${isActive ? "active" : ""}`}
                    type="button"
                    onClick={() => onSwitchProject(project.id)}
                    disabled={isActive}
                  >
                    <span>
                      <strong>{project.name}</strong>
                      <em>
                        {project.ado_project_name || project.ado_project_reference
                          ? `ADO linked · ${project.ado_project_name ?? project.ado_project_reference}`
                          : "Local draft only"}
                      </em>
                    </span>
                    <small>{project.updated_at ? formatTimestamp(project.updated_at) : "New"}</small>
                  </button>
                  {maintenanceOpen && project.id !== "default-project" && (
                    <button
                      className="project-delete-button"
                      type="button"
                      title={`Delete ${project.name} permanently (documents, QA, actions, uploads)`}
                      aria-label={`Delete project ${project.name}`}
                      onClick={() => onDeleteProject(project)}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
            {!matchingProjects.length && <p className="empty-copy">No matching projects.</p>}
          </div>

          <details className="project-import-options"><summary>Import an ADO project</summary>
          <section className="ado-project-search" aria-label="ADO project search">
            <div className="ado-project-search-heading">
              <span className="mini-label">ADO project search</span>
              <strong>Find and pull a project</strong>
            </div>
            <label>
              Organization URL
              <input
                type="url"
                value={adoOrganizationUrl}
                onChange={(event) => onAdoOrganizationUrlChange(event.target.value)}
                placeholder="https://dev.azure.com/your-org"
                aria-label="Azure DevOps organization URL"
              />
            </label>
            <div className="ado-project-search-row">
              <label>
                Search
                <input
                  type="search"
                  value={adoProjectSearchQuery}
                  onChange={(event) => onAdoProjectSearchQueryChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      onSearchAdoProjects();
                    }
                  }}
                  placeholder="Project name, id, or keyword"
                  aria-label="Search Azure DevOps projects"
                />
              </label>
              <button type="button" onClick={onSearchAdoProjects} disabled={Boolean(busyAction)}>
                {busyAction === "ado-search" ? "Searching" : "Search ADO"}
              </button>
            </div>
            {adoProjectSearchMessage && <p className="project-message">{adoProjectSearchMessage}</p>}
            {adoProjectSearchResults.length > 0 && (
              <div className="ado-project-results">
                {adoProjectSearchResults.map((project) => {
                  const pullAction = `ado-pull:${project.id ?? project.name}`;
                  return (
                    <article className="ado-project-result" key={project.id ?? project.name}>
                      <div>
                        <strong>{project.name}</strong>
                        <em>
                          {[project.id, project.state, project.visibility].filter(Boolean).join(" · ") || "ADO project"}
                        </em>
                        {project.description && <p>{project.description}</p>}
                      </div>
                      <button type="button" onClick={() => onPullAdoProject(project)} disabled={Boolean(busyAction)}>
                        {busyAction === pullAction ? "Pulling" : "Pull"}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          </details>

          <div className="project-create-row">
            <input
              ref={newProjectInputRef}
              type="text"
              value={newProjectName}
              onChange={(event) => onNewProjectNameChange(event.target.value)}
              placeholder="New local project name"
              aria-label="New local project name"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onCreateProject();
                }
              }}
            />
            <button type="button" onClick={onCreateProject} disabled={busyAction === "create"}>
              New project
            </button>
          </div>

          <details className="project-maintenance-options" open={maintenanceOpen} onToggle={event => setMaintenanceOpen(event.currentTarget.open)}><summary>Project maintenance</summary>
          <button type="button" onClick={onRenameProject} disabled={busyAction === "rename"}>Rename current project</button>
          <section className="project-maintenance" aria-label="Project maintenance">
            <div>
              <span className="mini-label">Reset delivery content</span>
              <strong>Clear Stages 2-4</strong>
              <p>Keep Stage 1 standards and project metadata; clear downstream drafts, diagrams, QA, traceability, and pending proposals.</p>
            </div>
            <button type="button" onClick={onClearDownstreamStages} disabled={Boolean(busyAction)}>
              <RefreshCcw size={14} aria-hidden="true" />
              {busyAction === "clear-stages" ? "Clearing" : "Clear"}
            </button>
          </section>
          </details>

          {message && <p className="project-message">{message}</p>}
        </div>
      )}
    </div>
  );
}

function StandardsDocumentManager({
  canManage = true,
  category,
  documents,
  message,
  onDelete,
  onReplace,
  onUpdate,
  onUpload,
}: {
  canManage?: boolean;
  category: StandardsDocumentCategory;
  documents: StandardsDocument[];
  message: string;
  onDelete: (documentId: string) => void;
  onReplace: (documentId: string, file: File) => void;
  onUpdate: (
    documentId: string,
    patch: { category?: StandardsDocumentCategory; description?: string; title?: string },
  ) => void;
  onUpload: (
    category: StandardsDocumentCategory,
    file: File,
    metadata?: { description?: string; title?: string },
  ) => void;
}) {
  const [description, setDescription] = useState("");
  const [title, setTitle] = useState("");
  const inputId = `${category}-standards-document-upload`;
  const label = category === "templates" ? "Template Documents" : "Pattern Documents";

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) {
      return;
    }
    onUpload(category, file, { description, title });
    setDescription("");
    setTitle("");
  };

  const handleUpdate = (document: StandardsDocument) => {
    const nextTitle = window.prompt("Document title", document.title);
    if (nextTitle === null) {
      return;
    }
    const nextDescription = window.prompt("Description", document.description ?? "");
    if (nextDescription === null) {
      return;
    }
    onUpdate(document.id, {
      description: nextDescription,
      title: nextTitle,
    });
  };

  return (
    <section className="standards-document-manager" aria-label={label}>
      <div className="standards-document-heading">
        <div>
          <span className="mini-label">Controlled standards files</span>
          <strong>{label}</strong>
        </div>
        <label className="standards-upload-button" htmlFor={inputId} hidden={!canManage}>
          <Paperclip size={15} aria-hidden="true" />
          Upload PDF, Word, or PowerPoint
        </label>
        <input
          accept=".pdf,.doc,.docx,.ppt,.pptx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          className="file-input"
          id={inputId}
          disabled={!canManage}
          onChange={handleUpload}
          type="file"
        />
      </div>

      <div className="standards-upload-fields" hidden={!canManage}>
        <label>
          Title for next upload
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Use file name by default" />
        </label>
        <label>
          Description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={category === "templates" ? "BRS, FRS, HLA, or approval template" : "Login, payment, catalogue, or notification pattern"}
          />
        </label>
      </div>

      {message && (
        <div className="standards-document-message">
          <AlertTriangle size={14} aria-hidden="true" />
          {message}
        </div>
      )}

      <div className="standards-document-list">
        {documents.length ? (
          documents.map((document) => (
            <div className="standards-document-row" key={document.id}>
              <div>
                <strong>{document.title}</strong>
                <span>{document.fileName}</span>
                {document.description && <p>{document.description}</p>}
                <em>
                  {document.mimeType} · {formatFileSize(document.size)} · updated {formatTimestamp(document.updatedAt)}
                </em>
              </div>
              <div className="standards-document-actions">
                <a href={`/api/standards-documents/${document.id}/file`} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} aria-hidden="true" />
                  View
                </a>
                <button type="button" hidden={!canManage} onClick={() => handleUpdate(document)}>
                  <PenLine size={14} aria-hidden="true" />
                  Update
                </button>
                <label hidden={!canManage}>
                  <RefreshCcw size={14} aria-hidden="true" />
                  Replace
                  <input
                    accept=".pdf,.doc,.docx,.ppt,.pptx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    className="file-input"
                    type="file"
                    disabled={!canManage}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) {
                        onReplace(document.id, file);
                      }
                    }}
                  />
                </label>
                <button type="button" hidden={!canManage} onClick={() => onDelete(document.id)}>
                  <X size={14} aria-hidden="true" />
                  Delete
                </button>
              </div>
            </div>
          ))
        ) : (
          <p className="standards-document-empty">
            No {category === "templates" ? "template" : "pattern"} documents have been uploaded yet.
          </p>
        )}
      </div>
    </section>
  );
}

function AdoProjectPanel({
  busyAction,
  importedDrafts,
  isOpen,
  message,
  onApplyImportedDraft,
  onCreateProject,
  onImport,
  onOrganizationUrlChange,
  onPreviewCreate,
  onProjectReferenceChange,
  onPublish,
  onResolve,
  onToggleOpen,
  organizationUrl,
  preview,
  projectReference,
  publishResult,
  remoteRefs,
  status,
}: {
  busyAction: string;
  importedDrafts: AdoImportedDraft[];
  isOpen: boolean;
  message: string;
  onApplyImportedDraft: (draft: AdoImportedDraft) => void;
  onCreateProject: () => void;
  onImport: () => void;
  onOrganizationUrlChange: (value: string) => void;
  onPreviewCreate: () => void;
  onProjectReferenceChange: (value: string) => void;
  onPublish: () => void;
  onResolve: () => void;
  onToggleOpen: () => void;
  organizationUrl: string;
  preview?: AdoPreview;
  projectReference: string;
  publishResult?: AdoPublishResult;
  remoteRefs: AdoRemoteRefs;
  status: AdoSyncStatus;
}) {
  const isBusy = Boolean(busyAction);
  const wikiPageRefs = publishResult?.remoteRefs?.wikiPages ?? remoteRefs.wikiPages ?? [];
  const workItemRefs = publishResult?.remoteRefs?.workItems ?? remoteRefs.workItems ?? [];
  const testRefs = [
    ...(publishResult?.remoteRefs?.testPlans ?? remoteRefs.testPlans ?? []),
    ...(publishResult?.remoteRefs?.testSuites ?? remoteRefs.testSuites ?? []),
    ...(publishResult?.remoteRefs?.testCases ?? remoteRefs.testCases ?? []),
    ...(publishResult?.remoteRefs?.testRuns ?? remoteRefs.testRuns ?? []),
    ...(publishResult?.remoteRefs?.bugs ?? remoteRefs.bugs ?? []),
  ];
  const projectLastSynced = remoteRefs.project?.lastSyncedAt ?? remoteRefs.wiki?.lastSyncedAt;

  return (
    <section className={`ado-project-panel ${isOpen ? "" : "collapsed"}`} aria-label="Azure DevOps project reference">
      <div className="ado-heading">
        <div>
          <p className="eyebrow">Azure DevOps system of record</p>
          <h2>
            <Network size={20} aria-hidden="true" />
            ADO Project
          </h2>
        </div>
        <div className="panel-heading-actions">
          <span className={`ado-status ${status.replace(/\s+/g, "-")}`}>{status}</span>
          <button type="button" onClick={onToggleOpen} aria-expanded={isOpen}>
            {isOpen ? "Collapse" : "Expand"}
          </button>
        </div>
      </div>

      {!isOpen && (
        <div className="ado-compact-summary">
          <div>
            <span>Project</span>
            <strong>{remoteRefs.project?.name ?? projectReference}</strong>
            {remoteRefs.project?.adoId && <em>ID: {remoteRefs.project.adoId}</em>}
          </div>
          <div>
            <span>Last sync</span>
            <strong>{projectLastSynced ? formatTimestamp(projectLastSynced) : "Not synced"}</strong>
            <em>{message}</em>
          </div>
          <div className="ado-remote-links compact-actions">
            {remoteRefs.project?.webUrl && (
              <a href={remoteRefs.project.webUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} aria-hidden="true" />
                Project
              </a>
            )}
            {remoteRefs.wiki?.webUrl && (
              <a href={remoteRefs.wiki.webUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} aria-hidden="true" />
                Wiki
              </a>
            )}
            <details className="ado-sync-menu">
              <summary>Sync</summary>
              <button type="button" onClick={onResolve} disabled={isBusy}>Resolve</button>
              <button type="button" onClick={onImport} disabled={isBusy}>Import</button>
              <button type="button" onClick={onPublish} disabled={isBusy}>Publish</button>
            </details>
          </div>
        </div>
      )}

      {isOpen && (
        <>
          <div className="ado-control-grid">
            <label>
              Organization URL
              <input
                value={organizationUrl}
                onChange={(event) => onOrganizationUrlChange(event.target.value)}
                placeholder="https://dev.azure.com/your-organization"
              />
            </label>
            <label>
              Project reference / name
              <input
                value={projectReference}
                onChange={(event) => onProjectReferenceChange(event.target.value)}
                placeholder="MTN Digital Journey Enablement"
              />
            </label>
            <div className="ado-action-grid">
              <button type="button" onClick={onResolve} disabled={isBusy}>
                <Link2 size={15} aria-hidden="true" />
                Resolve project
              </button>
              <button type="button" onClick={onPreviewCreate} disabled={isBusy}>
                <FileCheck2 size={15} aria-hidden="true" />
                Preview create
              </button>
              <button type="button" onClick={onCreateProject} disabled={isBusy || !preview}>
                <BadgeCheck size={15} aria-hidden="true" />
                Create project
              </button>
              <button type="button" onClick={onImport} disabled={isBusy}>
                <Download size={15} aria-hidden="true" />
                Import from ADO
              </button>
              <button type="button" onClick={onPublish} disabled={isBusy}>
                <GitBranch size={15} aria-hidden="true" />
                Publish to ADO
              </button>
            </div>
          </div>

          <div className={`ado-message ${status === "error" ? "error" : ""}`}>
            {status === "error" ? (
              <AlertTriangle size={16} aria-hidden="true" />
            ) : (
              <RefreshCcw size={16} aria-hidden="true" />
            )}
            <span>{busyAction ? `${message} (${busyAction})` : message}</span>
          </div>

          {(remoteRefs.project || remoteRefs.wiki) && (
            <div className="ado-remote-summary" aria-label="Azure DevOps remote references">
              {remoteRefs.project && (
                <div>
                  <span>Project ID</span>
                  <strong>{remoteRefs.project.adoId ?? "Pending"}</strong>
                </div>
              )}
              {projectLastSynced && (
                <div>
                  <span>Last sync</span>
                  <strong>{formatTimestamp(projectLastSynced)}</strong>
                </div>
              )}
              <div className="ado-remote-links">
                {remoteRefs.project?.webUrl && (
                  <a href={remoteRefs.project.webUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    Open Project
                  </a>
                )}
                {remoteRefs.wiki?.webUrl && (
                  <a href={remoteRefs.wiki.webUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    Open Wiki
                  </a>
                )}
              </div>
            </div>
          )}

          {(preview || publishResult || importedDrafts.length > 0 || wikiPageRefs.length > 0 || workItemRefs.length > 0 || testRefs.length > 0) && (
            <div className="ado-sync-grid">
          {preview && (
            <div className="ado-sync-card">
              <strong>Create preview</strong>
              <span>Project: {preview.projectName}</span>
              <span>Process: {preview.processName}</span>
              <span>Wiki: {preview.wikiName}</span>
              <div className="ado-chip-list">
                {preview.wikiPages.map((page) => (
                  <span key={page.path}>{page.path}</span>
                ))}
              </div>
            </div>
          )}

          {publishResult && (
            <div className="ado-sync-card">
              <strong>Last publish result</strong>
              <span>Status: {publishResult.status ?? "synced"}</span>
              <span>Wiki pages: {publishResult.wiki?.pushedPages?.length ?? 0}</span>
              <span>
                Board items:{" "}
                {publishResult.board?.created?.length ??
                  publishResult.board?.mapping?.workItems?.length ??
                  0}
              </span>
              <span>
                Test cases: {publishResult.testPlans?.createdCases?.length ?? publishResult.remoteRefs?.testCases?.length ?? 0}
              </span>
              {publishResult.syncedAt && <span>Synced: {formatTimestamp(publishResult.syncedAt)}</span>}
            </div>
          )}

          {wikiPageRefs.length > 0 && (
            <div className="ado-sync-card">
              <strong>Wiki page links</strong>
              <div className="remote-ref-list">
                {wikiPageRefs.slice(0, 6).map((ref) => (
                  <a key={`${ref.localType}-${ref.localId}-${ref.path}`} href={ref.webUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{ref.name ?? ref.path}</span>
                    {ref.status && <em>{ref.status}</em>}
                  </a>
                ))}
              </div>
            </div>
          )}

          {workItemRefs.length > 0 && (
            <div className="ado-sync-card">
              <strong>Board item links</strong>
              <div className="remote-ref-list">
                {workItemRefs.slice(0, 6).map((ref) => (
                  <a key={`${ref.localId}-${ref.adoId}`} href={ref.webUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{ref.adoId ? `#${ref.adoId} ${ref.name}` : ref.name}</span>
                    {ref.status && <em>{ref.status}</em>}
                  </a>
                ))}
              </div>
            </div>
          )}

          {testRefs.length > 0 && (
            <div className="ado-sync-card">
              <strong>Test Plan links</strong>
              <div className="remote-ref-list">
                {testRefs.slice(0, 8).map((ref) => (
                  <a key={`${ref.kind}-${ref.localId}-${ref.adoId}`} href={ref.webUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{ref.adoId ? `#${ref.adoId} ${ref.name}` : ref.name}</span>
                    {ref.status && <em>{ref.status}</em>}
                  </a>
                ))}
              </div>
            </div>
          )}

          {importedDrafts.length > 0 && (
            <div className="ado-sync-card imported">
              <strong>Imported editable drafts</strong>
              {importedDrafts.map((draft) => (
                <div className="imported-draft-row" key={draft.pagePath}>
                  <span>{draft.pagePath}</span>
                  <em>{draft.sections.length} matched section{draft.sections.length === 1 ? "" : "s"}</em>
                  <button type="button" onClick={() => onApplyImportedDraft(draft)}>
                    Apply imported draft
                  </button>
                </div>
              ))}
            </div>
          )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PublishStatusPill({ status }: { status?: "proposed" | "approved" | "published" }) {
  if (!status) {
    return null;
  }
  const label =
    status === "published"
      ? "Published to ADO"
      : status === "approved"
        ? "Approved for publish — not in ADO yet"
        : "Proposed";
  return <span className={`publish-status-pill ${status}`}>{label}</span>;
}

function StatusPill({ status }: { status: SectionStatus }) {
  return <span className={`status-pill ${status.toLowerCase().replace(/\s+/g, "-")}`}>{status}</span>;
}

function ReplyContextPill({
  context,
  onClear,
}: {
  context: ReplyContext;
  onClear: () => void;
}) {
  if (context.kind === "normal") {
    return null;
  }

  return (
    <div className={`reply-context-pill ${context.kind}`} role="status">
      <MessageSquareText size={14} aria-hidden="true" />
      <span>
        <strong>{context.label}</strong>
        {context.question ? (
          <em>{context.question}</em>
        ) : context.kind === "clarification" ? (
          <em>Your next message will answer this question and resume the agent.</em>
        ) : null}
        {context.kind === "interview_field" && <small>Your next message will be captured for this section.</small>}
        {context.kind === "clarification" && <small>The specialist resumes after you send your answer.</small>}
      </span>
      {context.kind === "clarification" && (
        <button type="button" onClick={onClear} aria-label="Cancel clarification answer context">
          <X size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function QuestionSuggestionChips({
  suggestions,
  onSelect,
}: {
  onSelect: (suggestion: string) => void;
  suggestions: string[];
}) {
  if (!suggestions.length) {
    return null;
  }

  return (
    <details className="question-suggestion-block" aria-label="Prompt suggestions for this answer">
      <summary>Suggested answers</summary>
      <div>
        {suggestions.map((suggestion) => (
          <button key={suggestion} type="button" onClick={() => onSelect(suggestion)}>
            {suggestion}
          </button>
        ))}
      </div>
    </details>
  );
}

function ClarificationTaskCard({
  action,
  onAnswer,
  onReview,
}: {
  action: ProposedAction;
  onAnswer: () => void;
  onReview: () => void;
}) {
  const clarification = action.payload.clarification;
  if (!clarification) {
    return null;
  }
  const documentId = getActionDocumentId(action);
  const sectionId = getActionSectionId(action);

  return (
    <section className="clarification-task-card central-clarification-panel" aria-label="Pending clarification question">
      <div className="central-clarification-heading">
        <div>
          <span className="mini-label">Clarification needed before drafting</span>
          <h3>
            Answer {clarification.questions.length} question{clarification.questions.length === 1 ? "" : "s"} for{" "}
            {action.payload.sectionTitle ?? sectionId ?? "this section"}
          </h3>
        </div>
        <span>{action.payload.agentSource?.agentRole?.replace(/_/g, " ") ?? "Stage specialist"}</span>
      </div>
      <dl className="clarification-target-list">
        <div>
          <dt>Target</dt>
          <dd>
            {documentId ?? "Current document"} / {action.payload.sectionTitle ?? sectionId ?? "Current section"}
          </dd>
        </div>
      </dl>
      <div className="clarification-question-block">
        <strong>Questions to answer</strong>
        <ol className="clarification-numbered-questions">
          {clarification.questions.map((question, index) => (
            <li key={question}>
              <span>Question {index + 1}</span>
              <p>{question}</p>
            </li>
          ))}
        </ol>
      </div>
      {clarification.requiredEvidence.length > 0 && (
        <div className="clarification-evidence-block">
          <strong>Evidence needed</strong>
          <p>{clarification.requiredEvidence.join("; ")}</p>
        </div>
      )}
      <p className="clarification-answer-hint">
        Answer these in one chat message. Numbered answers are fine; the agent will resume from your response.
      </p>
      {action.rationale ? (
        <details className="clarification-rationale">
          <summary>Why this is needed</summary>
          <p>{action.rationale}</p>
        </details>
      ) : null}
      <div className="central-clarification-actions">
        <button className="primary-action" type="button" onClick={onAnswer}>
          Answer these questions in chat
        </button>
        <button type="button" onClick={onReview}>
          Review in Actions
        </button>
      </div>
    </section>
  );
}

function AssistantQuestionCard({
  action,
  busy,
  onAnswer,
  onDismiss,
  onReview,
}: {
  action: ProposedAction;
  busy: boolean;
  onAnswer: () => void;
  onDismiss: () => void;
  onReview: () => void;
}) {
  const clarification = action.payload.clarification;
  if (!clarification) {
    return null;
  }
  const documentId = getActionDocumentId(action);
  const sectionId = getActionSectionId(action);

  return (
    <section className="assistant-question-card" aria-label="Open assistant question">
      <div className="assistant-question-heading">
        <div>
          <span className="mini-label">Assistant question still open</span>
          <h3>{action.payload.sectionTitle ?? sectionId ?? "Question from the assistant"}</h3>
        </div>
        <span>{busy ? "Answer received" : formatActionStatus(action)}</span>
      </div>
      <p className="assistant-question-target">
        Target: {documentId ?? "Current document"} / {action.payload.sectionTitle ?? sectionId ?? "Current section"}
      </p>
      <ol className="assistant-question-list">
        {clarification.questions.map((question, index) => (
          <li key={question}>
            <span>Question {index + 1}</span>
            <p>{question}</p>
          </li>
        ))}
      </ol>
      {clarification.requiredEvidence.length > 0 && (
        <p className="assistant-question-evidence">
          Evidence needed: {clarification.requiredEvidence.join("; ")}
        </p>
      )}
      <div className="assistant-question-actions">
        <button className="primary-action" type="button" onClick={onAnswer}>
          Answer in chat
        </button>
        <button type="button" onClick={onReview}>
          Review in Actions
        </button>
        <button type="button" onClick={onDismiss} disabled={busy}>
          {busy ? "Dismissing..." : "Dismiss question"}
        </button>
      </div>
    </section>
  );
}

function SectionSyncPill({ sync }: { sync: SectionSyncMetadata }) {
  return (
    <span className={`sync-pill ${sync.syncStatus.replace(/\s+/g, "-")}`}>
      {sync.syncStatus}
      {sync.lastPushedAt ? ` · ${formatTimestamp(sync.lastPushedAt)}` : ""}
    </span>
  );
}

function WebhookSourceLine({ source }: { source?: ProposedAction["payload"]["webhookSource"] }) {
  if (!source) {
    return null;
  }

  const label = [
    source.source.toUpperCase(),
    source.eventType,
    source.workItemId ? `#${source.workItemId}` : undefined,
    source.workItemState,
  ]
    .filter(Boolean)
    .join(" · ");
  const title = source.workItemTitle ? `: ${source.workItemTitle}` : "";

  return (
    <span className="webhook-source-line">
      <ExternalLink size={12} aria-hidden="true" />
      {source.workItemUrl ? (
        <a href={source.workItemUrl} target="_blank" rel="noreferrer">
          {label}
          {title}
        </a>
      ) : (
        <>
          {label}
          {title}
        </>
      )}
    </span>
  );
}

function BmadSourceLine({ source }: { source?: ProposedAction["payload"]["bmadSource"] }) {
  if (!source) {
    return null;
  }

  return (
    <span className="bmad-source-line">
      <Sparkles size={12} aria-hidden="true" />
      BMAD {source.phase} · {source.agent} · {source.workflowId}
    </span>
  );
}

function AgentSourceLine({ source }: { source?: ProposedAction["payload"]["agentSource"] }) {
  if (!source) {
    return null;
  }

  return (
    <span className="agent-source-line" title={source.handoffReason}>
      <Sparkles size={12} aria-hidden="true" />
      Agent {source.agentRole.replace(/_/g, " ")} · {source.skillId} · {source.stageKey}
    </span>
  );
}

function WebhookCommentBlock({ action }: { action: ProposedAction }) {
  const comment = action.payload.comment ?? action.payload.webhookSource?.comment;
  if (!comment) {
    return null;
  }

  return (
    <div className="webhook-comment-card">
      <span className="mini-label">Source comment</span>
      <p>{comment}</p>
    </div>
  );
}

function ClarificationBlock({ action }: { action: ProposedAction }) {
  const clarification = action.payload.clarification;
  if (!clarification) {
    return null;
  }

  return (
    <div className="clarification-card">
      <span className="mini-label">
        {clarification.status === "answered" ? "Clarification answered" : "Clarification requested"}
      </span>
      <ul>
        {clarification.questions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
      {clarification.requiredEvidence.length > 0 && (
        <p>
          <strong>Evidence needed:</strong> {clarification.requiredEvidence.join("; ")}
        </p>
      )}
      {clarification.answerText && (
        <p>
          <strong>Answer:</strong> {clarification.answerText}
        </p>
      )}
      {clarification.resumedActionId && (
        <p>
          <strong>Resumed action:</strong> {clarification.resumedActionId}
        </p>
      )}
    </div>
  );
}

function AgentStepsTrace({ live, steps }: { live: boolean; steps: AgentStepView[] }) {
  const list = (
    <ul className="agent-steps">
      {steps.map((step) => (
        <li key={step.ordinal} className={`agent-step ${step.status}`}>
          {step.status === "ok" ? (
            <CheckCircle2 size={13} aria-hidden="true" />
          ) : (
            <AlertTriangle size={13} aria-hidden="true" />
          )}
          <span>
            {step.label}
            {step.detail ? <em> · {step.detail}</em> : null}
          </span>
        </li>
      ))}
    </ul>
  );

  if (live) {
    return (
      <div className="agent-steps-live" aria-label="Agent activity">
        {list}
      </div>
    );
  }

  return (
    <details className="agent-steps-trace">
      <summary>
        Agent activity · {steps.length} step{steps.length === 1 ? "" : "s"}
      </summary>
      {list}
    </details>
  );
}

function StageStatusBadge({ status }: { status: StageJourneyStatus }) {
  return <small className={`stage-status ${status.toLowerCase().replace(/\s+/g, "-")}`}>{status}</small>;
}

function ProcessPill({ process }: { process?: ActiveProcess }) {
  if (!process) {
    return (
      <div className="process-pill idle" aria-live="polite">
        <CheckCircle2 size={15} aria-hidden="true" />
        <span>Assistant ready</span>
      </div>
    );
  }
  const Icon = process.status === "error" ? AlertTriangle : process.status === "waiting" ? Clock3 : LoaderCircle;
  return (
    <div className={`process-pill ${process.status}`} aria-live="polite">
      <Icon size={15} aria-hidden="true" />
      <span>{process.label}</span>
    </div>
  );
}

function ProcessStrip({ process }: { process?: ActiveProcess }) {
  if (!process) {
    return null;
  }
  return (
    <section className={`process-strip ${process.status}`} aria-label="Current process" aria-live="polite">
      <div>
        <span className="mini-label">Current process</span>
        <strong>{process.label}</strong>
        <p>{process.detail}</p>
      </div>
      {typeof process.progress === "number" && (
        <div
          className="process-progress"
          role="progressbar"
          aria-label={process.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={process.progress}
        >
          <span style={{ width: `${process.progress}%` }} />
        </div>
      )}
    </section>
  );
}

function CurrentProcessCard({
  history,
  process,
}: {
  history: ProcessResult[];
  process?: ActiveProcess;
}) {
  return (
    <section className="captured-block process-card" aria-label="Current process status">
      <h3>Current process</h3>
      {process ? (
        <div className={`process-card-body ${process.status}`}>
          <div className="process-card-heading">
            <ProcessPill process={process} />
            {process.next && <p>{process.next}</p>}
          </div>
          <ol className="process-step-list">
            {process.steps.map((step) => (
              <li className={step.status} key={step.label}>
                <span aria-hidden="true" />
                {step.label}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="process-card-body idle">
          <ProcessPill />
          <p>No process is running. The stage specialist is ready for the next answer or command.</p>
        </div>
      )}
      {history.length > 0 && (
        <div className="process-history" aria-label="Recent process history">
          <strong>Recent</strong>
          {history.map((item) => (
            <span className={item.status} key={item.id}>
              {item.label} · {item.detail}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function PolicyHold({ action }: { action: ProposedAction }) {
  const policy = action.payload.policy;
  if (!policy || policy.disposition !== "block") {
    return null;
  }
  return (
    <div className="policy-hold" role="status">
      <ShieldAlert size={14} aria-hidden="true" />
      <div>
        <strong>Governance hold — apply blocked</strong>
        <span>{policy.reason}</span>
      </div>
    </div>
  );
}

let mermaidLoader: Promise<typeof import("mermaid")["default"]> | undefined;
let mermaidRenderSequence = 0;

function loadMermaid() {
  mermaidLoader ??= import("mermaid").then((module) => {
    module.default.initialize({ securityLevel: "strict", startOnLoad: false, theme: "neutral" });
    return module.default;
  });
  return mermaidLoader;
}

function MermaidVisual({ sourceText }: { sourceText: string }) {
  const [svg, setSvg] = useState("");
  const [renderError, setRenderError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setSvg("");
    setRenderError("");
    mermaidRenderSequence += 1;
    const renderId = `mermaid-visual-${mermaidRenderSequence}`;
    loadMermaid()
      .then((mermaid) => mermaid.render(renderId, sourceText))
      .then((result) => {
        if (!cancelled) {
          setSvg(result.svg);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setRenderError(error instanceof Error ? error.message : "Mermaid render failed.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sourceText]);

  if (renderError) {
    return (
      <>
        <pre>{sourceText}</pre>
        <figcaption>Mermaid render failed: {renderError}</figcaption>
      </>
    );
  }
  if (!svg) {
    return <pre>{sourceText}</pre>;
  }
  return <div className="mermaid-render" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function VisualDraftCard({ visual }: { visual: SectionVisualDraft }) {
  return (
    <div className={`section-visual-card draft ${visual.kind}`}>
      <div className="visual-card-header">
        <span>
          <ImageIcon size={14} aria-hidden="true" />
          {visual.title ?? visual.kind}
        </span>
        <em>{visual.kind}</em>
      </div>
      {visual.sourceText ? (
        visual.kind === "mermaid" ? (
          <MermaidVisual sourceText={visual.sourceText} />
        ) : (
          <pre>{visual.sourceText}</pre>
        )
      ) : (
        <p>No visual source is available.</p>
      )}
    </div>
  );
}

function SectionVisualList({
  onRender,
  paragraphIndex,
  placement,
  renderingVisualIds,
  visuals,
}: {
  onRender?: (visual: SectionVisual) => void;
  paragraphIndex?: number;
  placement: SectionVisualPlacement;
  renderingVisualIds?: Set<string>;
  visuals: SectionVisual[];
}) {
  const filtered = visuals.filter(
    (visual) =>
      visual.placement === placement &&
      (placement !== "after-paragraph" || Number(visual.paragraphIndex ?? 0) === Number(paragraphIndex ?? 0)),
  );

  if (!filtered.length) {
    return null;
  }

  return (
    <div className="section-visual-list">
      {filtered.map((visual) => (
        <SectionVisualCard
          key={visual.id}
          visual={visual}
          onRender={onRender}
          rendering={renderingVisualIds?.has(visual.id) ?? false}
        />
      ))}
    </div>
  );
}

function SectionVisualCard({
  onRender,
  rendering,
  visual,
}: {
  onRender?: (visual: SectionVisual) => void;
  rendering?: boolean;
  visual: SectionVisual;
}) {
  const canLoadFile = visual.kind === "image" || visual.renderStatus === "rendered";

  return (
    <figure className={`section-visual-card ${visual.kind}`}>
      <div className="visual-card-header">
        <span>
          <ImageIcon size={14} aria-hidden="true" />
          {visual.title}
        </span>
        <div>
          <em>{visual.kind === "plantuml" ? `PlantUML · ${visual.renderStatus}` : visual.kind}</em>
          {(visual.adoSyncStatus || visual.adoAttachmentPath || visual.adoAttachmentUrl) && (
            <em>{`ADO · ${visual.adoSyncStatus ?? "posted"}`}</em>
          )}
          {visual.adoAttachmentUrl && (
            <a href={visual.adoAttachmentUrl} target="_blank" rel="noreferrer">
              Open in ADO
            </a>
          )}
          {visual.kind === "plantuml" && visual.renderStatus !== "rendered" && onRender && (
            <button type="button" disabled={rendering} onClick={() => onRender(visual)}>
              {rendering ? "Rendering..." : "Render"}
            </button>
          )}
        </div>
      </div>
      {canLoadFile ? (
        <img src={`/api/section-visuals/${visual.id}/file`} alt={visual.altText} />
      ) : visual.kind === "mermaid" && visual.sourceText ? (
        <MermaidVisual sourceText={visual.sourceText} />
      ) : (
        <>
          <pre>{visual.sourceText || "Visual source is empty."}</pre>
          {visual.kind === "plantuml" && (
            <figcaption>
              Configure <code>PLANTUML_SERVER_URL</code> and render this visual before publishing it as an image.
            </figcaption>
          )}
        </>
      )}
    </figure>
  );
}

function QualityIcon({ state }: { state: QualityState }) {
  if (state === "pass") {
    return <CheckCircle2 className="quality-icon pass" size={16} aria-hidden="true" />;
  }

  if (state === "warn") {
    return <AlertTriangle className="quality-icon warn" size={16} aria-hidden="true" />;
  }

  return <RefreshCcw className="quality-icon open" size={16} aria-hidden="true" />;
}

function ArchitectureStateMatrix({
  selectedView,
  onSelectView,
}: {
  selectedView: string;
  onSelectView: (view: string) => void;
}) {
  const currentView =
    architectureStates.find((state) => state.view === selectedView) ?? architectureStates[0];
  const Icon = currentView.icon;

  return (
    <section className="architecture-matrix" aria-label="Architecture state model">
      <div className="matrix-header">
        <div>
          <span className="mini-label">As-Is / Transition / Target</span>
          <h3>
            <Icon size={18} aria-hidden="true" />
            {currentView.view} Architecture
          </h3>
        </div>
        <div className="view-switcher">
          {architectureStates.map((state) => {
            const StateIcon = state.icon;
            return (
              <button
                key={state.view}
                className={state.view === currentView.view ? "active" : ""}
                onClick={() => onSelectView(state.view)}
                type="button"
                title={`${state.view} Architecture`}
              >
                <StateIcon size={15} aria-hidden="true" />
                {state.view}
              </button>
            );
          })}
        </div>
      </div>

      <div className="state-grid">
        <div>
          <span>As-Is / Baseline</span>
          <p>{currentView.asIs}</p>
        </div>
        <div>
          <span>Transition</span>
          <p>{currentView.transition}</p>
        </div>
        <div>
          <span>Target</span>
          <p>{currentView.target}</p>
        </div>
      </div>
    </section>
  );
}

function stageIntro(stage: StageKey) {
  if (stage === "business") {
    return "I can help generate BRS, FRS, API contract evidence, and requirement traceability for human approval.";
  }

  if (stage === "hla") {
    return "I can turn approved requirements into as-is, transition, and target architecture views with ADR and RAID traceability.";
  }

  if (stage === "quality") {
    return "I can help shape QA strategy, generate test cases, identify missing coverage, manage evidence, and prepare ADO Test Plan sync.";
  }

  return "I can help configure standards, templates, governance gates, reusable patterns, and framework rules for downstream use.";
}

function buildNextActions(stage: StageKey, documentType: string, sectionTitle: string) {
  if (stage === "standards") {
    return [
      `Draft the standard rules for ${sectionTitle}`,
      "Identify the mandatory quality gate evidence",
      "Link this standard to downstream BRS, FRS, and HLA checks",
    ];
  }

  if (stage === "hla") {
    return [
      `Draft the ${sectionTitle} architecture content`,
      "Identify impacted as-is, transition, and target views",
      "Create ADR and RAID entries linked to approved requirements",
    ];
  }

  if (stage === "quality") {
    return [
      "Generate test scenarios from selected FRS section",
      "Create Given/When/Then test cases",
      "Map tests to API contract evidence",
      "Identify missing coverage",
      "Create UAT pack",
    ];
  }

  if (documentType === "API Contracts") {
    return [
      "Create default 200, 201, 400, and 401 contract test evidence",
      "Check preprod and prod contract parity",
      "Draft the risk acceptance wording if parity differs",
    ];
  }
  return [
    `Draft the ${sectionTitle} section using uploaded and reference material`,
    "Suggest eTOM process and SID information mappings",
    "Create acceptance criteria and traceability links for this section",
  ];
}

function filterReferenceMaterials(
  references: ReferenceMaterial[],
  {
    documentType,
    sectionTitle,
    stage,
  }: {
    documentType: string;
    sectionTitle: string;
    stage: StageKey;
  },
) {
  const sectionWords = tokenize(`${sectionTitle} ${documentType}`);
  return references
    .filter((reference) => reference.stage === "all" || reference.stage === stage)
    .sort(
      (left, right) =>
        scoreReference(right, documentType, sectionWords) - scoreReference(left, documentType, sectionWords),
    )
    .slice(0, 8);
}

function tokenize(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2);
}

function scoreReference(reference: ReferenceMaterial, documentType: string, sectionWords: string[]) {
  const referenceDocument = reference.documentType?.toLowerCase();
  let score = reference.stage === "all" ? 5 : 10;

  if (!referenceDocument || referenceDocument === "all") {
    score += 8;
  } else if (referenceDocument === documentType.toLowerCase()) {
    score += 20;
  } else {
    score += 4;
  }

  if (sectionWords.length) {
    const referenceWords = tokenize([reference.title, reference.type, ...reference.sectionTags].join(" "));
    score += sectionWords.filter((word) => referenceWords.includes(word)).length * 4;
  }

  return score;
}

function assistantResponse(stage: StageKey, prompt: string, attachments: UploadedDocument[] = []) {
  const prefix = prompt.replace(/\?$/, "");
  const attachmentContext = attachments.length
    ? ` I would use ${attachments.length} attached document${attachments.length === 1 ? "" : "s"} as source material and keep the extracted facts traceable.`
    : "";

  if (stage === "standards") {
    return `${prefix}: I would capture the rule in the standards library, attach it to the relevant approval gate, and make the required evidence visible in the document outline.${attachmentContext}`;
  }

  if (stage === "business") {
    return `${prefix}: I would suggest candidate eTOM and SID mappings, acceptance evidence, and traceability links into the BRS or FRS matrix.${attachmentContext}`;
  }

  if (stage === "quality") {
    return `${prefix}: I would map the requirement to scenarios, test cases, test data, API evidence, defects, and ADO Test Plan traceability.${attachmentContext}`;
  }

  return `${prefix}: I would identify the impacted architecture view, capture as-is, transition, and target state, then link the decision to a requirement and ADR.${attachmentContext}`;
}

function normalizeRemoteRefs(remoteRefs: AdoRemoteRefs | undefined, project?: Record<string, unknown>): AdoRemoteRefs {
  return {
    project:
      remoteRefs?.project ??
      (project?.ado_project_id || project?.ado_project_web_url
        ? {
            adoId: stringFromUnknown(project.ado_project_id),
            kind: "project",
            lastSyncedAt: stringFromUnknown(project.last_ado_sync_at),
            localId: stringFromUnknown(project.ado_project_reference),
            localType: "project",
            name: stringFromUnknown(project.ado_project_name ?? project.ado_project_reference),
            restUrl: stringFromUnknown(project.ado_project_rest_url),
            status: stringFromUnknown(project.sync_status),
            webUrl:
              stringFromUnknown(project.ado_project_web_url) ??
              buildClientProjectWebUrl(project.ado_org_url, project.ado_project_reference),
          }
        : undefined),
    bugs: remoteRefs?.bugs ?? [],
    testCases: remoteRefs?.testCases ?? [],
    testPlans: remoteRefs?.testPlans ?? [],
    testRuns: remoteRefs?.testRuns ?? [],
    testSuites: remoteRefs?.testSuites ?? [],
    visualAttachments: remoteRefs?.visualAttachments ?? [],
    wiki:
      remoteRefs?.wiki ??
      (project?.wiki_id || project?.wiki_web_url
        ? {
            adoId: stringFromUnknown(project.wiki_id),
            kind: "wiki",
            lastSyncedAt: stringFromUnknown(project.last_ado_sync_at),
            localId: "project-wiki",
            localType: "wiki",
            name: stringFromUnknown(project.wiki_name),
            restUrl: stringFromUnknown(project.wiki_rest_url),
            status: stringFromUnknown(project.sync_status),
            webUrl: stringFromUnknown(project.wiki_web_url),
          }
        : undefined),
    wikiPages: remoteRefs?.wikiPages ?? [],
    workItems: remoteRefs?.workItems ?? [],
  };
}

function mergeRemoteRefLists(current: AdoRemoteRef[] = [], incoming: AdoRemoteRef[] = []) {
  const merged = new Map<string, AdoRemoteRef>();

  for (const ref of [...current, ...incoming]) {
    merged.set(remoteRefKey(ref), ref);
  }

  return Array.from(merged.values());
}

function remoteRefKey(ref: AdoRemoteRef) {
  return [ref.kind, ref.localType ?? "", ref.localId ?? ref.path ?? ref.adoId ?? ref.name ?? ""].join(":");
}

function stringFromUnknown(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function buildClientProjectWebUrl(organizationUrl: unknown, projectReference: unknown) {
  const org = stringFromUnknown(organizationUrl)?.replace(/\/+$/, "");
  const project = stringFromUnknown(projectReference);

  if (!org || !project) {
    return undefined;
  }

  try {
    const url = new URL(org);
    return `${url.origin}${url.pathname}/${encodeURIComponent(project)}`;
  } catch {
    return undefined;
  }
}

function extractClipboardFiles(event: ClipboardEvent<HTMLTextAreaElement>) {
  const files = Array.from(event.clipboardData.files ?? []);

  if (files.length) {
    return files.map((file, index) => normalizeClipboardFile(file, index));
  }

  const itemFiles = Array.from(event.clipboardData.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));

  return itemFiles.map((file, index) => normalizeClipboardFile(file, index));
}

function normalizeClipboardFile(file: File, index: number) {
  if (file.name && file.name !== "image.png") {
    return file;
  }

  const extension = mimeTypeToExtension(file.type);
  return new File([file], `clipboard-${Date.now()}-${index}.${extension}`, {
    lastModified: Date.now(),
    type: file.type || "application/octet-stream",
  });
}

function mimeTypeToExtension(mimeType: string) {
  if (mimeType === "image/jpeg") {
    return "jpg";
  }

  if (mimeType === "image/webp") {
    return "webp";
  }

  if (mimeType === "image/gif") {
    return "gif";
  }

  if (mimeType === "application/pdf") {
    return "pdf";
  }

  if (mimeType === "text/plain") {
    return "txt";
  }

  return "png";
}

type DiffToken = { type: "same" | "added" | "removed"; value: string };

function tokenizeForDiff(value: string) {
  return value.split(/\s+/).filter(Boolean);
}

function pushDiffToken(tokens: DiffToken[], type: DiffToken["type"], value: string) {
  const last = tokens[tokens.length - 1];
  if (last && last.type === type) {
    last.value += ` ${value}`;
  } else {
    tokens.push({ type, value });
  }
}

function diffWords(before: string, after: string): DiffToken[] {
  const beforeTokens = tokenizeForDiff(before);
  const afterTokens = tokenizeForDiff(after);
  const n = beforeTokens.length;
  const m = afterTokens.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] =
        beforeTokens[i] === afterTokens[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (beforeTokens[i] === afterTokens[j]) {
      pushDiffToken(tokens, "same", beforeTokens[i]);
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      pushDiffToken(tokens, "removed", beforeTokens[i]);
      i += 1;
    } else {
      pushDiffToken(tokens, "added", afterTokens[j]);
      j += 1;
    }
  }
  while (i < n) {
    pushDiffToken(tokens, "removed", beforeTokens[i]);
    i += 1;
  }
  while (j < m) {
    pushDiffToken(tokens, "added", afterTokens[j]);
    j += 1;
  }
  return tokens;
}

function WordDiff({ after, before, mode }: { after: string; before: string; mode: "append" | "replace" }) {
  const target = mode === "append" && before.trim() ? `${before}\n\n${after}` : after;
  const tokens = useMemo(() => diffWords(before, target), [before, target]);
  const hasChanges = tokens.some((token) => token.type !== "same");

  return (
    <div className="word-diff">
      {!before.trim() ? (
        <span className="word-diff-note">New content — no existing section text to compare.</span>
      ) : !hasChanges ? (
        <span className="word-diff-note">No wording changes from the current section text.</span>
      ) : null}
      <p>
        {tokens.map((token, index) => (
          <span key={`${token.type}-${index}`} className={`word-diff-${token.type}`}>
            {token.value}{" "}
          </span>
        ))}
      </p>
    </div>
  );
}

function isPolicyBlocked(action: ProposedAction) {
  return action.payload.policy?.disposition === "block";
}

function confidenceTone(confidence: number) {
  if (confidence >= 0.75) {
    return "high";
  }
  if (confidence >= 0.5) {
    return "medium";
  }
  return "low";
}

function formatProposedActionPreview(action: ProposedAction) {
  if (isClarificationAction(action)) {
    const clarification = action.payload.clarification;
    if (!clarification) {
      return "The agent needs additional information before it can continue.";
    }
    return [
      clarification.status === "answered" ? "Clarification answered." : "Answer these questions in chat to resume the agent:",
      ...clarification.questions.map((question) => `- ${question}`),
      clarification.requiredEvidence.length
        ? `Required evidence: ${clarification.requiredEvidence.join("; ")}`
        : undefined,
      clarification.answerText ? `Answer: ${clarification.answerText}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (isWebhookCommentTriageAction(action)) {
    return "No document change has been drafted yet. Triage this comment with the agent to create a governed proposal.";
  }

  if (action.payload.documentDraft?.length) {
    return action.payload.documentDraft.join("\n\n");
  }

  if (action.payload.body?.length) {
    return action.payload.body.join("\n\n");
  }

  if (action.payload.paragraph) {
    return action.payload.paragraph;
  }

  if (action.payload.bddDrafts?.length) {
    return action.payload.bddDrafts
      .map((draft) =>
        [
          draft.feature ? `Feature: ${draft.feature}` : undefined,
          draft.rule ? `Rule: ${draft.rule}` : undefined,
          `Scenario: ${draft.scenarioTitle}`,
          `  Given ${draft.given}`,
          `  When ${draft.when}`,
          `  Then ${draft.then}`,
          draft.tags?.length ? `  Tags: ${draft.tags.map((tag) => `@${tag.replace(/^@+/, "")}`).join(" ")}` : undefined,
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n");
  }

  if (action.payload.derivedWorkItemPlan) {
    const plan = action.payload.derivedWorkItemPlan;
    return [
      `${plan.hierarchy} creation plan contains ${plan.workItems.length} new item(s).`,
      ...plan.workItems.slice(0, 12).map((item) => `${item.type}: ${item.title}`),
      plan.skippedExisting.length ? `${plan.skippedExisting.length} existing item(s) will be skipped.` : undefined,
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (action.payload.status) {
    return `Set section status to ${action.payload.status}.`;
  }

  if (action.payload.visualDrafts?.length) {
    return action.payload.visualDrafts
      .map((visual) => `Add ${visual.kind} visual: ${visual.title ?? "Untitled visual"}`)
      .join("\n");
  }

  return "No text preview is available for this proposal.";
}

function formatDerivedPlanSummary(action: ProposedAction) {
  const plan = action.payload.derivedWorkItemPlan;
  if (!plan) {
    return "";
  }
  return `${plan.hierarchy}: ${plan.workItems.length} new item(s), ${plan.skippedExisting.length} existing item(s) skipped.`;
}

function formatActionStatus(action: ProposedAction) {
  if (isClarificationAction(action)) {
    if (action.status === "rejected") {
      return "dismissed";
    }
    return action.payload.clarification?.status === "answered" ? "answered" : "waiting";
  }
  if (action.payload.derivedWorkItemPlan) {
    const publishStatus = action.payload.derivedWorkItemPlan.publishStatus;
    return publishStatus === "approved"
      ? "approved for publish"
      : publishStatus === "published"
        ? "published to ADO"
        : publishStatus;
  }
  if (action.type === "triage_webhook_comment" && action.payload.commentInteraction?.status === "triaged") {
    return "triaged";
  }
  if (action.payload.reverted) {
    return "reverted";
  }
  if (action.status === "applied" && action.payload.autoApplied) {
    return "auto-applied";
  }
  return action.status;
}

function formatActionTimestamp(action: ProposedAction) {
  if (isClarificationAction(action) && action.status === "applied" && action.appliedAt) {
    return `Answered ${formatTimestamp(action.appliedAt)}`;
  }
  if (isClarificationAction(action) && action.status === "rejected" && action.appliedAt) {
    return `Dismissed ${formatTimestamp(action.appliedAt)}`;
  }
  if (action.appliedAt) {
    return `Applied ${formatTimestamp(action.appliedAt)}`;
  }
  if (action.createdAt) {
    return `Created ${formatTimestamp(action.createdAt)}`;
  }
  return "";
}

function formatPromptForDisplay(prompt: string) {
  const bmadSource = extractBmadSourceFromPrompt(prompt);
  if (!bmadSource) {
    return prompt;
  }
  return `Run BMAD ${bmadSource.workflowId} with ${bmadSource.agent} for ${bmadSource.targetSectionId}.`;
}

function getActionDocumentId(action: ProposedAction) {
  return action.payload.documentId ?? action.payload.targetDocumentId;
}

function getActionSectionId(action: ProposedAction) {
  return action.payload.sectionId ?? action.payload.targetSectionId;
}

function isWebhookCommentTriageAction(action: ProposedAction) {
  return action.type === "triage_webhook_comment";
}

function isClarificationAction(action: ProposedAction) {
  return action.type === "request_clarification";
}

function firstClarificationQuestion(action?: ProposedAction) {
  return action?.payload.clarification?.questions.find((question) => question.trim())?.trim();
}

function actionTargetsStage(
  action: ProposedAction,
  stageKey: StageKey,
  documentsByStageState: Record<StageKey, DocumentConfig[]>,
) {
  if (action.payload.agentSource?.stageKey === stageKey || action.payload.bmadSource?.stageKey === stageKey) {
    return true;
  }
  const documentId = getActionDocumentId(action);
  if (!documentId) {
    return false;
  }
  return (documentsByStageState[stageKey] ?? []).some(
    (document) => document.id === documentId || logicalArtifactId(document.id) === logicalArtifactId(documentId),
  );
}

function formatGovernanceMessage(message: string, visibleAssistantQuestion?: ProposedAction) {
  const question = firstClarificationQuestion(visibleAssistantQuestion);
  if (
    question &&
    /\b(?:needs clarification|Answer (?:the )?clarification|clarification before drafting)\b/i.test(message)
  ) {
    return `Assistant question still open: ${question}`;
  }
  return message;
}

function isGovernedContentProposal(action: ProposedAction) {
  if (isClarificationAction(action) || isWebhookCommentTriageAction(action)) {
    return false;
  }
  return Boolean(
    action.payload.body?.length ||
      action.payload.paragraph?.trim() ||
      action.payload.documentDraft?.length ||
      action.payload.visualDrafts?.length ||
      action.payload.bddDrafts?.length ||
      action.payload.derivedWorkItemPlan,
  );
}

function sameActionTarget(left: ProposedAction, right: ProposedAction) {
  const leftDocumentId = getActionDocumentId(left);
  const leftSectionId = getActionSectionId(left);
  const rightDocumentId = getActionDocumentId(right);
  const rightSectionId = getActionSectionId(right);
  return Boolean(leftDocumentId && leftSectionId && leftDocumentId === rightDocumentId && leftSectionId === rightSectionId);
}

function clarificationStillNeedsAnswer(
  action: ProposedAction,
  pendingActions: ProposedAction[],
  interviewProgress: StageInterviewProgress[],
) {
  if (!isClarificationAction(action) || action.payload.clarification?.status === "answered") {
    return false;
  }

  const documentId = getActionDocumentId(action);
  const sectionId = getActionSectionId(action);
  if (clarificationCoveredByEffectiveContext(action, interviewProgress)) {
    return false;
  }
  const sectionReady = Boolean(
    documentId &&
      sectionId &&
      interviewProgress.some(
        (progress) =>
	          (progress.documentId === documentId ||
	            logicalArtifactId(progress.documentId) === logicalArtifactId(documentId)) &&
	          progress.sectionId === sectionId &&
	          (progress.effectiveReady ?? progress.ready),
	      ),
  );
  const hasReplacementProposal = pendingActions.some(
    (candidate) =>
      candidate.id !== action.id &&
      candidate.status === "pending" &&
      sameActionTarget(action, candidate) &&
      isGovernedContentProposal(candidate),
  );

  return !sectionReady && !hasReplacementProposal;
}

function clarificationCoveredByEffectiveContext(action: ProposedAction, interviewProgress: StageInterviewProgress[]) {
  if (!isClarificationAction(action)) {
    return false;
  }
  const documentId = getActionDocumentId(action);
  const sectionId = getActionSectionId(action);
  const progress = interviewProgress.find(
    (item) =>
      documentId &&
      sectionId &&
      (item.documentId === documentId || logicalArtifactId(item.documentId) === logicalArtifactId(documentId)) &&
      item.sectionId === sectionId,
  );
  if (!progress?.reusedAnswers?.length) {
    return false;
  }
  const questions = action.payload.clarification?.questions ?? [];
  if (!questions.length) {
    return false;
  }
  return questions.every((question) => questionCoveredByReusableContext(question, progress));
}

function questionCoveredByReusableContext(question: string, progress: StageInterviewProgress) {
  if (!progress.reusedAnswers?.length) {
    return false;
  }
  const normalized = question.toLowerCase();
  const asksForSharedSource =
    /\bbusiness problem\b/.test(normalized) ||
    /\bopportunity\b/.test(normalized) ||
    /\bsource document\b/.test(normalized) ||
    /\bsource sections?\b/.test(normalized) ||
    /\bground(?:ed|ing)?\b/.test(normalized) ||
    /\bstakeholder\b/.test(normalized);
  const asksForSectionOutcome =
    /\bmeasurable\b/.test(normalized) ||
    /\bsuccess measure\b/.test(normalized) ||
    /\bacceptance criter/i.test(question) ||
    /\bscope boundary\b/.test(normalized) ||
    /\bbr-id\b/.test(normalized);
  return asksForSharedSource && !asksForSectionOutcome;
}

function buildStageJourneyStatuses({
  documentsByStageState,
  interviewProgress,
  monitorFindings,
  pendingActions,
  sectionStatuses,
}: {
  documentsByStageState: Record<StageKey, DocumentConfig[]>;
  interviewProgress: StageInterviewProgress[];
  monitorFindings: MonitorFinding[];
  pendingActions: ProposedAction[];
  sectionStatuses: Record<string, Record<string, SectionStatus>>;
}): Record<StageKey, StageJourneyStatus> {
  return stages.reduce(
    (accumulator, stage) => {
      const documents = documentsByStageState[stage.key] ?? [];
      const documentIds = new Set(documents.map((document) => document.id));
      const sectionKeys = new Set(
        documents.flatMap((document) => document.sections.map((section) => `${document.id}:${section.id}`)),
      );
      const statuses = documents.flatMap((document) =>
        document.sections.map((section) => sectionStatuses[document.id]?.[section.id] ?? section.status),
      );
      const stagePendingActions = pendingActions.filter((action) => {
        const documentId = getActionDocumentId(action);
        const sectionId = getActionSectionId(action);
        return (
          (documentId && documentIds.has(documentId)) ||
          (documentId && sectionId && sectionKeys.has(`${documentId}:${sectionId}`)) ||
          action.payload.agentSource?.stageKey === stage.key ||
          action.payload.bmadSource?.stageKey === stage.key
        );
      });
      const blocked =
        monitorFindings.some((finding) => finding.stageKey === stage.key && finding.severity === "critical") ||
        stagePendingActions.some((action) =>
          clarificationStillNeedsAnswer(action, pendingActions, interviewProgress),
        );
	      const stageInterview = interviewProgress.filter((progress) => progress.stageKey === stage.key);
	      const hasCapturedInput = stageInterview.some(
	        (progress) => (progress.effectiveAnsweredRequiredCount ?? progress.answeredRequiredCount) > 0,
	      );
	      const hasReadyInterview = stageInterview.some((progress) => progress.effectiveReady ?? progress.ready);

      accumulator[stage.key] = blocked
        ? "Blocked"
        : statuses.length > 0 && statuses.every((status) => status === "Approved")
          ? "Approved"
          : stagePendingActions.length > 0 || hasReadyInterview
            ? "Ready for review"
            : statuses.some((status) => status === "Reviewed" || status === "Approved" || status === "AI-generated") ||
                hasCapturedInput
              ? "In progress"
              : "Not started";
      return accumulator;
    },
    {} as Record<StageKey, StageJourneyStatus>,
  );
}

function deriveActiveProcess({
  activeStage,
  activeStageConfig,
  adoBusyAction,
  governanceMessage,
  isStreaming,
  monitorScanning,
  projectBusyAction,
  selectedSection,
  triagingActionIds,
  uploadedDocuments,
  waitingClarification,
}: {
  activeStage: StageKey;
  activeStageConfig: StageConfig;
  adoBusyAction: string;
  governanceMessage: string;
  isStreaming: boolean;
  monitorScanning: boolean;
  projectBusyAction: string;
  selectedSection: Section;
  triagingActionIds: Set<string>;
  uploadedDocuments: UploadedDocument[];
  waitingClarification?: ProposedAction;
}): ActiveProcess | undefined {
  const upload = uploadedDocuments.find((document) => document.indexingStatus === "uploading");
  if (upload) {
    return {
      detail: upload.name,
      id: `uploading-${upload.id}`,
      kind: "uploading",
      label: "Uploading source document",
      next: "The workbench will extract text and prepare the document for indexing.",
      progress: 25,
      status: "running",
      steps: documentIntakeSteps("uploading"),
    };
  }

  const indexing = uploadedDocuments.find((document) => document.indexingStatus === "indexing");
  if (indexing) {
    return {
      detail: indexing.name,
      id: `indexing-${indexing.id}`,
      kind: "indexing_document",
      label: stageDocumentProcessLabel(activeStage, "indexing"),
      next: "Captured evidence will be available to the stage specialist.",
      progress: 62,
      status: "running",
      steps: documentIntakeSteps("indexing"),
    };
  }

  const uploadError = uploadedDocuments.find((document) =>
    /failed|error|could not|upload failed|indexing failed/i.test(document.indexingStatus ?? ""),
  );
  if (uploadError) {
    return {
      detail: `${uploadError.name}: ${uploadError.indexingStatus}`,
      id: `upload-error-${uploadError.id}`,
      kind: "error",
      label: "Document intake needs attention",
      next: "The upload is still visible. Retry indexing or continue with extracted text if available.",
      status: "error",
      steps: documentIntakeSteps("error"),
    };
  }

  if (isStreaming) {
    return {
      detail: `${activeStageConfig.owner} is working on ${selectedSection.title}.`,
      id: `chat-${activeStage}`,
      kind: "chat_streaming",
      label: stageDocumentProcessLabel(activeStage, "streaming"),
      next: "The output will appear as a governed proposal or a focused follow-up question.",
      status: "running",
      steps: stageProcessSteps(activeStage),
    };
  }

  if (triagingActionIds.size > 0) {
    return {
      detail: "The agent is interpreting a webhook comment into a governed proposal.",
      id: "triage-comment",
      kind: "creating_proposal",
      label: "Triaging comment with agent",
      next: "A generated proposal will appear in Actions for review.",
      status: "running",
      steps: proposalSteps("drafting"),
    };
  }

  if (projectBusyAction) {
    return projectBusyProcess(projectBusyAction);
  }

  if (adoBusyAction) {
    return adoBusyProcess(adoBusyAction);
  }

  if (monitorScanning) {
    return {
      detail: "Checking open readiness, alignment, and governance findings.",
      id: "monitor-scan",
      kind: "syncing_ado",
      label: "Scanning monitors",
      next: "Open findings will refresh when the scan completes.",
      status: "running",
      steps: [
        { label: "Collecting workbench state", status: "done" },
        { label: "Checking findings", status: "active" },
        { label: "Refreshing monitor list", status: "pending" },
      ],
    };
  }

  if (waitingClarification) {
    return {
      detail: waitingClarification.title,
      id: `waiting-${waitingClarification.id}`,
      kind: "waiting_for_human",
      label: "Question waiting for your answer",
      next: "Answer in chat to resume the same stage specialist.",
      status: "waiting",
      steps: [
        { label: "Question asked", status: "done" },
        { label: "Human answer needed", status: "active" },
        { label: "Resume proposal drafting", status: "pending" },
      ],
    };
  }

  if (/failed|could not|blocked|error/i.test(governanceMessage)) {
    return {
      detail: governanceMessage,
      id: "governance-error",
      kind: "error",
      label: "Action needs attention",
      next: "Review the message, then retry or adjust the input.",
      status: "error",
      steps: [{ label: "Action failed", status: "error" }],
    };
  }

  return undefined;
}

function stageDocumentProcessLabel(stage: StageKey, mode: "indexing" | "streaming") {
  if (mode === "indexing") {
    if (stage === "standards") return "Reading standard";
    if (stage === "business") return "Reading BRS/FRS source";
    if (stage === "hla") return "Checking architecture evidence";
    return "Reading QA evidence";
  }
  if (stage === "standards") return "Standards specialist is preparing guidance";
  if (stage === "business") return "Business specialist is drafting a proposal";
  if (stage === "hla") return "Architecture specialist is drafting a proposal";
  return "QA specialist is drafting a proposal";
}

function documentIntakeSteps(active: "uploading" | "indexing" | "error"): ProcessStep[] {
  return [
    { label: "Uploading", status: active === "uploading" ? "active" : active === "error" ? "error" : "done" },
    { label: "Extracting text", status: active === "uploading" ? "pending" : active === "error" ? "error" : "done" },
    { label: "Indexing", status: active === "indexing" ? "active" : active === "error" ? "error" : "pending" },
    { label: "Capturing evidence", status: active === "indexing" ? "pending" : active === "error" ? "pending" : "pending" },
  ];
}

function proposalSteps(active: "drafting" | "applying" | "done" | "error"): ProcessStep[] {
  return [
    { label: "Reviewing evidence", status: active === "drafting" ? "active" : "done" },
    { label: "Creating proposal", status: active === "drafting" ? "active" : active === "error" ? "error" : "done" },
    { label: "Waiting for Apply", status: active === "done" ? "done" : active === "applying" ? "active" : "pending" },
  ];
}

function stageProcessSteps(stage: StageKey): ProcessStep[] {
  if (stage === "standards") {
    return [
      { label: "Reading standard", status: "done" },
      { label: "Checking gate coverage", status: "active" },
      { label: "Preparing standards proposal", status: "pending" },
    ];
  }
  if (stage === "business") {
    return [
      { label: "Reading BRS/FRS", status: "done" },
      { label: "Capturing requirement evidence", status: "active" },
      { label: "Checking acceptance criteria", status: "pending" },
      { label: "Proposal ready", status: "pending" },
    ];
  }
  if (stage === "hla") {
    return [
      { label: "Checking requirement readiness", status: "done" },
      { label: "Drafting architecture decision", status: "active" },
      { label: "Rendering diagram if needed", status: "pending" },
    ];
  }
  return [
    { label: "Checking requirement coverage", status: "done" },
    { label: "Drafting BDD scenarios", status: "active" },
    { label: "Waiting for evidence", status: "pending" },
  ];
}

function projectBusyProcess(action: string): ActiveProcess {
  const isPull = action.startsWith("ado-pull:");
  const label =
    action === "clear-stages"
      ? "Clearing downstream stages"
      : action === "ado-search"
        ? "Searching ADO projects"
        : isPull
          ? "Pulling ADO project"
          : action === "create"
            ? "Creating project"
            : action === "delete"
              ? "Deleting project"
              : "Updating project";
  return {
    detail: isPull ? action.replace("ado-pull:", "") : "Project workspace operation is running.",
    id: `project-${action}`,
    kind: action === "ado-search" || isPull ? "syncing_ado" : "applying_action",
    label,
    next: action === "clear-stages" ? "Stage 1 standards and project metadata will be preserved." : "The project context will refresh when complete.",
    status: "running",
    steps: [
      { label: "Validating request", status: "done" },
      { label, status: "active" },
      { label: "Refreshing workbench", status: "pending" },
    ],
  };
}

function adoBusyProcess(action: string): ActiveProcess {
  const label =
    action === "publish"
      ? "Publishing to ADO"
      : action === "import"
        ? "Importing from ADO"
        : action === "resolve"
          ? "Resolving ADO project"
          : action === "create"
            ? "Creating ADO project"
            : "Syncing ADO";
  return {
    detail: "Azure DevOps operation is in progress.",
    id: `ado-${action}`,
    kind: "syncing_ado",
    label,
    next: action === "publish" ? "Wiki/work item links will appear after sync." : "ADO metadata will update when complete.",
    status: "running",
    steps: [
      { label: "Preparing payload", status: "done" },
      { label, status: "active" },
      { label: "Updating workbench refs", status: "pending" },
    ],
  };
}

function upsertGovernedAction(actions: ProposedAction[], action: ProposedAction) {
  const next = [action, ...actions.filter((item) => item.id !== action.id)];
  return next.sort((left, right) => {
    const leftTime = Date.parse(left.createdAt ?? left.appliedAt ?? "");
    const rightTime = Date.parse(right.createdAt ?? right.appliedAt ?? "");
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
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

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  handlers: {
    onAction: (action: ProposedAction) => void;
    onDelta: (delta: string) => void;
    onDone?: (payload: { messageId?: string; source?: AssistantSource; text?: string }) => void;
    onError: (error: string) => void;
    onStep?: (step: AgentStepView) => void;
  },
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";

    for (const rawEvent of events) {
      const eventName = rawEvent
        .split("\n")
        .find((line) => line.startsWith("event:"))
        ?.slice("event:".length)
        .trim();
      const dataLine = rawEvent
        .split("\n")
        .find((line) => line.startsWith("data:"))
        ?.slice("data:".length)
        .trim();

      if (!eventName || !dataLine) {
        continue;
      }

      let data: any;
      try {
        data = JSON.parse(dataLine);
      } catch {
        handlers.onError("Chat stream returned an invalid event payload.");
        continue;
      }
      if (eventName === "message.delta") {
        handlers.onDelta(String(data.delta ?? ""));
      } else if (eventName === "action.proposed") {
        handlers.onAction(data as ProposedAction);
      } else if (eventName === "message.done") {
        handlers.onDone?.(data as { messageId?: string; source?: AssistantSource; text?: string });
      } else if (eventName === "agent.step") {
        handlers.onStep?.(data as AgentStepView);
      } else if (eventName === "error") {
        handlers.onError(String(data.error ?? "Chat stream failed."));
      }
    }
  }
}

function formatFileSize(size: number) {
  if (size < 1024) {
    return `${size} B`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function previewText(value: string, limit = 120) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= limit) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, limit - 1)).trim()}...`;
}

function buildInterviewAnswerSuggestions(field: StageInterviewField, sectionTitle: string) {
  const normalizedQuestion = field.question.toLowerCase();
  const normalizedLabel = field.label.toLowerCase();
  const sectionHint = sectionTitle.replace(/\s+/g, " ").trim();

  if (
    normalizedQuestion.includes("business problem") ||
    normalizedQuestion.includes("opportunity") ||
    normalizedLabel.includes("source") ||
    normalizedLabel.includes("problem")
  ) {
    return [
      `Problem/opportunity: [describe the pain or opportunity]. Impact: [who is affected]. Evidence: [source document or stakeholder].`,
      `The ${sectionHint} should address [problem], because [business impact]. The authoritative source is [document/owner].`,
      `Context: [current state]. Gap: [what is missing or inefficient]. Desired change: [what the project should enable].`,
    ];
  }

  if (
    normalizedQuestion.includes("measurable") ||
    normalizedQuestion.includes("objective") ||
    normalizedQuestion.includes("success measure") ||
    normalizedQuestion.includes("acceptance")
  ) {
    return [
      `Objective: [specific outcome]. Measure: [KPI/target]. Traceability: [BR/source/reference].`,
      `Success means [observable result] by [timeframe], measured by [metric/evidence], owned by [role/team].`,
      `Acceptance: [condition that must be true]. Scope boundary: includes [in scope]; excludes [out of scope].`,
    ];
  }

  if (
    normalizedQuestion.includes("scope") ||
    normalizedQuestion.includes("stakeholder") ||
    normalizedQuestion.includes("authoritative") ||
    normalizedQuestion.includes("boundary")
  ) {
    return [
      `Scope: includes [capabilities/processes]; excludes [out-of-scope areas]. Stakeholders: [owners/users/approvers].`,
      `Authoritative source: [document or owner]. Boundary: [what this section covers]. Acceptance evidence: [how it will be verified].`,
      `For ${sectionHint}, treat [source/owner] as authoritative; assumptions are [assumptions], and open risks are [risks].`,
    ];
  }

  return [
    `Answer: [direct response]. Evidence: [source/owner]. Traceability: [requirement, BR ID, or section].`,
    `For ${sectionHint}: [fact or decision]. Rationale: [why]. Open issue: [anything still unknown].`,
    `Use [source] as evidence. The expected outcome is [outcome], with [constraint or acceptance criterion].`,
  ];
}

function buildClarificationAnswerSuggestions(questions: string[]) {
  if (!questions.length) {
    return [];
  }

  const numberedAnswer = questions.map((question, index) => `${index + 1}. ${question} [your answer]`).join("\n");
  return [
    numberedAnswer,
    questions.map((question, index) => `Q${index + 1}: ${question}\nA${index + 1}: [your answer]`).join("\n"),
    `Use this answer as governed evidence: [summarize the decision, source, scope, and any remaining assumptions].`,
  ];
}

function composerPlaceholder(stage: StageKey, context: ReplyContext = { kind: "normal" }) {
  if (context.kind === "clarification") {
    return context.question ? `Answer: ${previewText(context.question, 90)}` : "Answer the numbered clarification questions...";
  }
  if (context.kind === "interview_field") {
    return context.question ? `Answer: ${previewText(context.question, 90)}` : "Answer the current stage question...";
  }
  if (stage === "standards") {
    return "Ask about templates, gates, patterns, or quality rules";
  }

  if (stage === "business") {
    return "Ask for BRS/FRS content, eTOM mapping, or SID reference";
  }

  if (stage === "quality") {
    return "Ask for QA strategy, test cases, coverage, evidence, or defects";
  }

  return "Ask for an architecture view, ADR, risk, or target-state impact";
}

export default App;
