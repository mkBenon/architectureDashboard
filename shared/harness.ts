import { z } from "zod";

export const workflowIds = ["prepare_brs", "derive_frs", "prepare_hla", "prepare_qa", "guided_sdlc"] as const;
export type WorkflowId = typeof workflowIds[number];
export type HarnessStage = "brs" | "frs" | "hla-pack" | "qa-assurance";
export type RunStatus = "queued" | "running" | "waiting_input" | "waiting_review" | "waiting_approval" | "blocked" | "completed" | "failed" | "cancelled";
export const stageOrder: HarnessStage[] = ["brs", "frs", "hla-pack", "qa-assurance"];
export const workflowStages: Record<WorkflowId, HarnessStage[]> = {
  prepare_brs: ["brs"], derive_frs: ["frs"], prepare_hla: ["hla-pack"], prepare_qa: ["qa-assurance"], guided_sdlc: stageOrder,
};
export const stageLabels: Record<HarnessStage, string> = { brs: "Prepare BRS", frs: "Derive FRS", "hla-pack": "Prepare HLA", "qa-assurance": "Prepare QA design" };
export const stageAcceptanceCriteria: Record<HarnessStage, string[]> = {
  brs: ["Grounded BRS sections and structured business requirements; suggested mappings and explicit gaps.", "Human Apply followed by current Business Lead approval; requirements remain governed records."],
  frs: ["Structured functional requirements with approved business parents and Given/When/Then criteria; applicable contract documentation and gaps.", "Human Apply followed by current FA Lead approval and approved structured requirements."],
  "hla-pack": ["Architecture sections, decisions and risks, with the pinned policy's baseline, transition and target views and approved requirement links.", "Human Apply followed by current Architecture Lead approval."],
  "qa-assurance": ["QA strategy and BDD design coverage linked to the actual functional requirements and criteria.", "Human Apply and explicit QA Lead design acceptance; test execution, UAT and release decisions remain separate."],
};
export type RunLimits = { modelCalls: number; toolCalls: number; tokens: number; activeMs: number; repairs: number };
export const defaultLimits: RunLimits = { modelCalls: 8, toolCalls: 16, tokens: 64000, activeMs: 600000, repairs: 2 };
export type Usage = { modelCalls: number; toolCalls: number; tokens: number; activeMs: number; repairs: number; unknownUsage: boolean };
export type HarnessActor = { id: string; role: string; name: string };
export type EvidenceRef = { id: string; kind: string; key: string; hash: string; label: string; consulted: boolean; content: unknown };
export type EvidenceManifest = { stage: HarnessStage; documentId: string; capturedAt: string; sources: EvidenceRef[]; retrievals?: Array<{ sourceId: string; start: number; end: number; text: string }>; hash: string; skillId: string; skillDigest: string; skills: Array<{ id: string; digest: string }>; targetRevisions: Record<string, number> };
export type ValidationReport = { pass: boolean; errors: string[]; warnings: string[]; checkedAt: string; evidenceIds: string[] };
const text = z.string().trim().min(1).max(30000);
const grounded = { evidenceIds: z.array(z.string()).min(1).max(100), classification: z.enum(["grounded", "suggestion", "assumption"]) };
const section = z.object({ sectionId: text, body: z.array(text).min(1).max(80), ...grounded }).strict();
const requirement = z.object({ id: z.string().optional(), key: z.string().regex(/^(BR|FR|NFR)-[A-Z0-9-]+$/), kind: z.enum(["business", "functional", "nonfunctional"]), title: text, outcome: text, owner: text, priority: z.enum(["Low", "Medium", "High", "Critical"]), parentKey: z.string().optional(), etom: z.string(), sid: z.string(), expectedRevision: z.number().int().nonnegative(), ...grounded }).strict();
const criterion = z.object({ id: z.string().optional(), key: z.string().regex(/^AC-[A-Z0-9-]+$/), requirementKey: text, title: text, given: text, when: text, then: text, expectedRevision: z.number().int().nonnegative(), ...grounded }).strict();
const view = z.object({ view: z.enum(["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"]), state: z.enum(["baseline", "transition", "target"]), body: text, requirementIds: z.array(text), expectedRevision: z.number().int().nonnegative(), ...grounded }).strict();
const visual = z.object({ sectionId: text, kind: z.enum(["mermaid", "plantuml"]), title: text, altText: text, sourceText: text, placement: z.enum(["before-section", "after-section"]), ...grounded }).strict();
const qa = z.object({ requirementKey: text, criterionKey: text, title: text, given: text, when: text, then: text, ...grounded }).strict();
export const artifactChangeSetSchema = z.object({ version: z.literal(1), documentId: text, summary: text,
  sections: z.array(section).max(60), requirements: z.array(requirement).max(100), criteria: z.array(criterion).max(200),
  architectureViews: z.array(view).max(24), visuals: z.array(visual).max(30), qaDrafts: z.array(qa).max(200),
  gaps: z.array(text).max(100),
}).strict();
export type ArtifactChangeSet = z.infer<typeof artifactChangeSetSchema>;
export const providerOutputSchema = z.object({ questions: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]+$/), question: text })).max(12).describe("Blocking missing-fact questions only. Must be empty when changeSet is non-null. Put nonblocking follow-ups in changeSet.gaps."), changeSet: artifactChangeSetSchema.nullable().describe("A defensible draft, or null when blocking questions must be answered first.") }).strict().refine(value => new Set(value.questions.map(q => q.id)).size === value.questions.length, {message:"Clarification question IDs must be unique within a request."}).refine(value => value.changeSet === null ? value.questions.length > 0 : value.questions.length === 0, {message:"Return either blocking questions with no change set, or a change set with nonblocking gaps and no questions."});
export type ProviderOutput = z.infer<typeof providerOutputSchema>;
export const interviewQuestionSchema = z.object({ id: z.string().regex(/^[a-z0-9_-]+$/).max(100), question: text, blocking: z.boolean() }).strict();
export const interviewRecapSchema = z.object({ facts: z.array(text).max(100), unknowns: z.array(text).max(100), blockers: z.array(text).max(100) }).strict();
export const interviewOutputSchema = z.object({
  kind: z.enum(["question", "recap"]), question: interviewQuestionSchema.nullable(), recap: interviewRecapSchema.nullable(),
}).strict().refine(value => value.kind === "question" ? value.question !== null && value.recap === null : value.question === null && value.recap !== null, { message: "Return exactly one interview question or recap." });
export type InterviewOutput = z.infer<typeof interviewOutputSchema>;
export type InterviewRecap = z.infer<typeof interviewRecapSchema>;
export type InterviewAnswer = { question: string; questionId: string; answer: string; disposition: "answer" | "unknown"; blocking: boolean; stage: HarnessStage; answeredAt: string; supersedes?: string };
export const chatImageTypes = ["image/png", "image/jpeg", "image/webp"] as const;
export const maxChatImages = 4;
export const maxChatImageBytes = 5 * 1024 * 1024;
export type ChatImageAttachment = { uploadId: string; name: string; mimeType: string; size: number; sha256: string };
export type HarnessMessage = { id: number; runId: string; stage: HarnessStage; role: "assistant" | "user"; kind: "question" | "recap" | "answer" | "context" | "draft" | "proposal"; text: string; requestId: string; actor: HarnessActor; at: string; answerKey?: string; supersedes?: string; disposition?: "answer" | "unknown"; attachments?: ChatImageAttachment[] };
export const interviewRequestId = (run: Pick<HarnessRun, "stage" | "generation">) => `${run.stage}:${run.generation}`;
export function interviewAnswers(run: Pick<HarnessRun, "inputs">, stage?: HarnessStage): Array<InterviewAnswer & { key: string }> {
  const answers = Object.entries(run.inputs).filter(([key]) => key.startsWith("answer:")).flatMap(([key, value]) => {
    try { const answer = JSON.parse(value) as InterviewAnswer; return answer.disposition ? [{ ...answer, key }] : []; } catch { return []; }
  });
  const superseded = new Set(answers.map(answer => answer.supersedes).filter(Boolean));
  return answers.filter(answer => !superseded.has(answer.key) && (!stage || answer.stage === stage));
}
export type HarnessRun = {
  id: string; taskId: string; projectId: string; workflowId: WorkflowId; workflowVersion: number; objective: string; acceptanceCriteria: string[];
  status: RunStatus; version: number; stageIndex: number; stage: HarnessStage; actor: HarnessActor;
  provider: "openai" | "mock"; model: string; limits: RunLimits; usage: Record<string, Usage>;
  inputs: Record<string, string>; questions: Array<{ id: string; question: string; blocking?: boolean }>; reason: { code: string; message: string; nextAction: string } | null;
  manifest: EvidenceManifest | null; validation: ValidationReport | null; proposalId: string | null;
  outputHash: string | null; appliedHash: string | null; feedback: string; generation: number;
  interactionMode?: "blocking" | "guided_interview"; phase?: "interviewing" | "recap" | "drafting"; recap?: InterviewRecap | null;
  refreshEvidence?: boolean;
  createdAt: string; updatedAt: string; completedAt: string | null; successorOf: string | null;
  steps: Array<{ stage: HarnessStage; status: string; proposalId?: string; outputHash?: string }>;
};
export type HarnessTask = { id: string; projectId: string; objective: string; workflowId: WorkflowId; createdAt: string; run: HarnessRun };
export type HarnessEvent = { id: number; runId: string; projectId: string; type: string; data: Record<string, unknown>; at: string };
export type HarnessProposalSource = { runId: string; stage: HarnessStage; manifestHash: string; outputHash: string };

export type ProjectChatStep = "standards" | HarnessStage | "api-contracts";
export type ProjectChatAction = { kind: "artifact" | "review" | "task"; label: string; documentId?: string; runId?: string };
export type ProjectChatProgress = {
  key: ProjectChatStep; label: string; status: "not_started" | "in_progress" | "blocked" | "ready_for_review" | "approved";
  blockers: string[]; documentId?: string;
};
export type ProjectChatAssessment = {
  projectId: string; projectName: string; progress: ProjectChatProgress[]; nextStage: HarnessStage | null;
  summary: string; nextAction: string; blockers: string[]; candidates: Array<{ id: string; objective: string; status: RunStatus }>;
  actions: ProjectChatAction[]; execution: { pass: boolean; reasons: string[] };
};
export type ProjectChatState = {
  projectId: string; version: number; status: "idle" | "enabled" | "paused";
  actor: HarnessActor | null; activeRunId: string | null;
};
export type ProjectChatMessage = {
  id: number; projectId: string; role: "assistant" | "user"; kind: "discussion" | "progress" | "question" | "recap" | "answer" | "context" | "draft" | "proposal" | "error";
  text: string; at: string; actor?: HarnessActor; runId?: string; stage?: HarnessStage; attachments?: ChatImageAttachment[];
};
export type ProjectChatSnapshot = {
  state: ProjectChatState; assessment: ProjectChatAssessment; run: HarnessRun | null;
  messages: ProjectChatMessage[]; cursor: number; pendingQuestions: number;
};
