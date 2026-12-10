import OpenAI from "openai";
import { getTemplateContext } from "./template-library.js";
import { maybeAutoApplyAgentAction } from "./agent/autoapply.js";
import { runAgentLoop, type AgentToolEvent } from "./agent/loop.js";
import { runResponsesBetaAgent, type ResponsesBetaTrace } from "./agent/responses-beta-runtime.js";
import { buildOkfSkillContext } from "./okf-skills.js";
import {
  clampConfidence,
  isAdviceOnlyAnswer,
  isBlockingClarificationAnswer,
  parseAssistantAnswer,
  type AssistantAnswer,
} from "./agent/schema.js";
import { evaluateAgentActionPolicy, getAutonomyLevel } from "./agent/policy.js";
import { applyStageAgentRouting, selectStageAgentRouting, stageAgentSourceMetadata } from "./agent/supervisor.js";
import { evaluateSkillProposalType, formatStageSkillForPrompt } from "./agent/stage-skills.js";
import { DEFAULT_OPCO } from "./types.js";
import {
  buildChatContext,
  completeAgentRun,
  createAgentRun,
  findPendingClarificationAction,
  GLOBAL_STANDARDS_SCOPE_ID,
  getChatSession,
  getProject,
  getProposedAction,
  getStageInterviewProgress,
  getUpload,
  HttpError,
  insertChatMessage,
  insertProposedAction,
  listPendingActions,
  listStageInterviewProgress,
  listUploads,
  logicalArtifactId,
  listReferenceMaterials,
  markClarificationAnswered,
  recordAgentStep,
  rejectProposedAction,
  updateUploadTextExtraction,
  upsertStageInterviewAnswer,
  type WorkbenchDb,
} from "./db.js";
import fs from "node:fs/promises";
import {
  markPayloadDocumentReadiness,
  validateDocumentReadyText,
} from "./document-readiness.js";
import type { BddDraft, ChatContext, ProposedAction, ProposedActionPayload, SectionStatus, SectionVisualDraft } from "./types.js";
import { BMAD_PROMPT_MARKER, extractBmadSourceFromPrompt, stripBmadPromptMetadata } from "../src/bmadCatalog.js";
import { buildInterviewProposalPrompt } from "./stage-interview.js";
import { extractTextFromUploadFileSync } from "./document-text.js";

export type AssistantSource = "model" | "fallback";

export type AssistantStepEvent = {
  detail?: string;
  label: string;
  name: string;
  ordinal: number;
  status: "ok" | "error";
};

type StreamCallbacks = {
  onAction: (action: ProposedAction) => void;
  onDelta: (delta: string) => void;
  onDone: (payload: { messageId: string; source: AssistantSource; text: string }) => void;
  onStep: (step: AssistantStepEvent) => void;
};

export async function streamAssistantResponse(
  db: WorkbenchDb,
  {
    context,
    prompt,
    sessionId,
  }: {
    context: Partial<ChatContext>;
    prompt: string;
    sessionId: string;
  },
  callbacks: StreamCallbacks,
) {
  const session = getChatSession(db, sessionId);
  const projectId = String(session.project_id);
  const chatContext = buildChatContext(db, {
    ...context,
    activeStage: session.stage_key as ChatContext["activeStage"],
    projectId,
  });

  const userMessage = insertChatMessage(db, {
    attachments: context.attachedUploadIds ?? [],
    role: "user",
    sessionId,
    text: prompt,
  });

  let promptScopedContext = withAttachedDocumentEvidence(db, retargetChatContextForPrompt(db, prompt, chatContext), prompt);
  const templateSnapshot = promptScopedContext.currentDocumentId && promptScopedContext.selectedSectionId
    ? getTemplateContext(db, promptScopedContext.currentDocumentId, promptScopedContext.selectedSectionId) : undefined;
  const allowImplicitClarificationAnswer = !context.clarificationActionId && isLikelyClarificationAnswer(prompt);
  const pendingClarification = context.clarificationActionId
    ? findExplicitPendingClarificationAction(db, context.clarificationActionId, { projectId, sessionId })
    : allowImplicitClarificationAnswer
      ? findPendingClarificationAction(db, {
          documentId: promptScopedContext.currentDocumentId,
          projectId,
          sectionId: promptScopedContext.selectedSectionId,
          sessionId,
          stageKey: promptScopedContext.activeStage,
        })
      : undefined;
  if (pendingClarification) {
    promptScopedContext = withAttachedDocumentEvidence(
      db,
      buildChatContext(db, {
        ...chatContext,
        activeStage: pendingClarification.payload.agentSource?.stageKey ?? promptScopedContext.activeStage,
        currentDocumentId:
          pendingClarification.payload.documentId ??
          pendingClarification.payload.targetDocumentId ??
          promptScopedContext.currentDocumentId,
        projectId,
        selectedSectionId:
          pendingClarification.payload.sectionId ??
          pendingClarification.payload.targetSectionId ??
          promptScopedContext.selectedSectionId,
      }),
      prompt,
    );
  }
  let generationPrompt = pendingClarification
    ? buildClarificationAnswerPrompt(pendingClarification, prompt, promptScopedContext)
    : prompt;
  let interviewSource: ProposedActionPayload["interviewSource"] | undefined;

  if (!pendingClarification && promptScopedContext.interviewMode !== false) {
    // Whole-document intent with an attached/recent source: capture interview
    // evidence for every section of the current document in one pass, then
    // report which sections are ready to draft.
    if (isMultiSectionIntent(prompt)) {
      const multiCapture = captureInterviewAnswersAcrossSections(db, prompt, promptScopedContext, {
        actorRole: chatContext.currentRole ?? chatContext.role ?? "Functional Analyst",
        messageId: userMessage.id,
        projectId,
        sessionId,
      });
      if (multiCapture) {
        await streamText(multiCapture.message, callbacks.onDelta);
        const assistantMessage = insertChatMessage(db, {
          role: "assistant",
          sessionId,
          text: multiCapture.message,
        });
        callbacks.onStep({
          detail: JSON.stringify({
            capturedSectionIds: multiCapture.capturedSectionIds,
            readySectionIds: multiCapture.readySectionIds,
          }),
          label: "Captured evidence across document sections",
          name: "stage_interview.capture_document",
          ordinal: 1,
          status: "ok",
        });
        callbacks.onDone({ messageId: assistantMessage.id, source: "fallback", text: multiCapture.message });
        return;
      }
      // Everything is already captured: steer generation to draft every ready
      // section in one turn (one governed proposal per section) instead of
      // letting the single-section interview branch narrow the request.
      const multiPrompt = buildMultiSectionDraftPrompt(db, promptScopedContext, projectId);
      if (multiPrompt) {
        generationPrompt = multiPrompt;
      }
    }
    const multiSectionDrafting = generationPrompt !== prompt;
    const progress = getStageInterviewProgress(db, projectId, {
      documentId: promptScopedContext.currentDocumentId,
      sectionId: promptScopedContext.selectedSectionId,
    });
    if (multiSectionDrafting) {
      // Multi-section drafting continues below with the rewritten prompt.
    } else if ((progress?.effectiveReady ?? progress?.ready) && isDraftCommandPrompt(prompt)) {
      promptScopedContext = {
        ...promptScopedContext,
        interviewProgress: progress,
        summary: {
          ...(promptScopedContext.summary ?? {}),
          interviewProgress: progress,
        },
      };
      generationPrompt = buildInterviewProposalPrompt(
        progress,
        String(promptScopedContext.summary?.sectionTitle ?? "the selected section"),
      );
      interviewSource = buildInterviewSource(progress);
    } else if ((progress?.effectiveNextMissingField ?? progress?.nextMissingField) && isLikelyInterviewAnswer(prompt)) {
      const interviewCapture = buildInterviewCaptureAnswers(db, prompt, promptScopedContext, progress);
      for (const answer of interviewCapture.answers) {
        upsertStageInterviewAnswer(db, {
          actorRole: chatContext.currentRole ?? chatContext.role ?? "Functional Analyst",
          answer: answer.answer,
          documentId: progress.documentId,
          fieldId: "fieldId" in answer ? answer.fieldId : undefined,
          messageId: userMessage.id,
          projectId,
          sectionId: progress.sectionId,
          sessionId,
          stageKey: progress.stageKey,
        });
      }
      const updatedProgress = getStageInterviewProgress(db, projectId, {
        documentId: progress.documentId,
        sectionId: progress.sectionId,
      });
      const updatedNextField = updatedProgress?.effectiveNextMissingField ?? updatedProgress?.nextMissingField;
      if (updatedProgress && !(updatedProgress.effectiveReady ?? updatedProgress.ready) && updatedNextField) {
        const assistantText = buildInterviewQuestionMessage(updatedProgress, {
          capturedFromAttachments: interviewCapture.capturedFromAttachments,
        });
        await streamText(assistantText, callbacks.onDelta);
        const assistantMessage = insertChatMessage(db, {
          role: "assistant",
          sessionId,
          text: assistantText,
        });
        callbacks.onStep({
          detail: JSON.stringify({
            answeredRequiredCount:
              updatedProgress.effectiveAnsweredRequiredCount ?? updatedProgress.answeredRequiredCount,
            capturedFromAttachments: interviewCapture.capturedFromAttachments,
            documentId: updatedProgress.documentId,
            nextFieldId: updatedNextField.fieldId,
            reusedAnswerIds: updatedProgress.reusedAnswers?.map((answer) => answer.id) ?? [],
            sectionId: updatedProgress.sectionId,
          }),
          label: "Captured interview answer",
          name: "stage_interview.capture",
          ordinal: 1,
          status: "ok",
        });
        callbacks.onDone({ messageId: assistantMessage.id, source: "fallback", text: assistantText });
        return;
      }
      if (updatedProgress?.effectiveReady ?? updatedProgress?.ready) {
        promptScopedContext = {
          ...promptScopedContext,
          interviewProgress: updatedProgress,
          summary: {
            ...(promptScopedContext.summary ?? {}),
            interviewProgress: updatedProgress,
          },
        };
        generationPrompt = buildInterviewProposalPrompt(
          updatedProgress,
          String(promptScopedContext.summary?.sectionTitle ?? "the selected section"),
        );
        interviewSource = buildInterviewSource(updatedProgress);
      }
    }
  }

  const clarificationContext = pendingClarification?.payload.clarification
    ? {
        ...promptScopedContext,
        clarificationAnswer: {
          actionId: pendingClarification.id,
          answer: prompt,
          originalPrompt: pendingClarification.payload.clarification.originalPrompt,
          questions: pendingClarification.payload.clarification.questions,
          requiredEvidence: pendingClarification.payload.clarification.requiredEvidence,
        },
      }
    : promptScopedContext;
  const routing = selectStageAgentRouting(generationPrompt, clarificationContext);
  const specialistContext = applyStageAgentRouting(clarificationContext, routing);
  const supervisorRun = createAgentRun(db, {
    agentKind: "supervisor",
    agentRole: "supervisor",
    handoffReason: routing.handoffReason,
    projectId,
    prompt: generationPrompt,
    routingDecision: routing,
    sessionId,
    skillId: "supervisor-router",
    stageKey: routing.stageKey,
  });
  const routeStep = recordAgentStep(db, supervisorRun.id, {
    detail: JSON.stringify({
      agentRole: routing.agentRole,
      confidence: routing.confidence,
      matchedSignals: routing.matchedSignals,
      skillId: routing.skillId,
      stageKey: routing.stageKey,
    }),
    kind: "routing",
    label: `Routing to ${routing.agentRole}`,
    name: "supervisor.route",
    status: "ok",
  });
  callbacks.onStep({
    detail: routeStep.detail,
    label: routeStep.label,
    name: routeStep.name,
    ordinal: routeStep.ordinal,
    status: routeStep.status,
  });
  const run = createAgentRun(db, {
    agentKind: "stage_specialist",
    agentRole: routing.agentRole,
    handoffReason: routing.handoffReason,
    parentRunId: supervisorRun.id,
    projectId,
    prompt: generationPrompt,
    routingDecision: routing,
    sessionId,
    skillId: routing.skillId,
    stageKey: routing.stageKey,
  });
  const onStep = (event: AgentToolEvent) => {
    const recorded = recordAgentStep(db, run.id, {
      detail: event.detail,
      kind: event.kind ?? "tool",
      label: event.label,
      name: event.name,
      status: event.ok ? "ok" : "error",
    });
    callbacks.onStep({
      detail: recorded.detail,
      label: recorded.label,
      name: recorded.name,
      ordinal: recorded.ordinal,
      status: recorded.status,
    });
  };
  const { action: actionDraft, actions: multiActionDrafts, runtimeTrace, source, text } = await streamAssistantGeneration(
    db,
    generationPrompt,
    specialistContext,
    callbacks.onDelta,
    onStep,
  );
  const assistantMessage = insertChatMessage(db, {
    role: "assistant",
    sessionId,
    text,
  });
  completeAgentRun(db, run.id, {
    messageId: assistantMessage.id,
    model: runtimeTrace?.model,
    providerResponseId: runtimeTrace?.providerResponseId,
    runtime: runtimeTrace
      ? runtimeTrace.delegated
        ? "responses_beta_multi_agent"
        : "responses_beta"
      : source === "model"
        ? "legacy_responses"
        : "deterministic_fallback",
    source,
    status: source === "model" ? "completed" : "fallback",
    trace: runtimeTrace,
  });
  completeAgentRun(db, supervisorRun.id, {
    messageId: assistantMessage.id,
    source: "supervisor",
    status: "completed",
    runtime: runtimeTrace
      ? runtimeTrace.delegated
        ? "responses_beta_multi_agent"
        : "responses_beta"
      : source === "model"
        ? "legacy_responses"
        : "deterministic_fallback",
    trace: runtimeTrace,
  });
  // With the pilot enabled, chat remains advisory; artifact generation belongs
  // to durable tasks, so legacy streaming cannot create or auto-apply changes.
  const actionDraftsToCreate = process.env.HARNESS_ENABLED === "true" ? [] : multiActionDrafts?.length ? multiActionDrafts : actionDraft ? [actionDraft] : [];
  const createdActions: ProposedAction[] = [];
  for (const draftToCreate of actionDraftsToCreate) {
    const governedActionDraft = interviewSource
      ? {
          ...draftToCreate,
          payload: {
            ...draftToCreate.payload,
            interviewSource,
          },
        }
      : draftToCreate;
    const action = insertProposedAction(db, {
      messageId: assistantMessage.id,
      payload: templateSnapshot ? { ...governedActionDraft.payload,
        expectedRevision: templateSnapshot.targetRevision,
        templateSource: { templateVersionId: templateSnapshot.selection.templateVersionId, templateId: templateSnapshot.selection.templateId, version: templateSnapshot.selection.version, checksum: templateSnapshot.checksum },
      } : governedActionDraft.payload,
      projectId,
      rationale: governedActionDraft.rationale,
      sessionId,
      title: governedActionDraft.title,
      type: governedActionDraft.type,
    });
    const autoApplied = maybeAutoApplyAgentAction(
      db,
      action,
      chatContext.currentRole ?? chatContext.role,
    );
    const finalAction = autoApplied ? autoApplied.action : action;
    createdActions.push(finalAction);
    callbacks.onAction(finalAction);
  }
  const createdAction: ProposedAction | undefined = createdActions[0];
  if (!pendingClarification) {
    for (const created of createdActions) {
      if (created.type === "request_clarification") {
        continue;
      }
      const staleClarification = findPendingClarificationAction(db, {
        documentId: created.payload.documentId ?? created.payload.targetDocumentId ?? promptScopedContext.currentDocumentId,
        projectId,
        sectionId: created.payload.sectionId ?? created.payload.targetSectionId ?? promptScopedContext.selectedSectionId,
        sessionId,
        stageKey: promptScopedContext.activeStage,
      });
      if (staleClarification) {
        rejectProposedAction(
          db,
          staleClarification.id,
          chatContext.currentRole ?? chatContext.role ?? "Functional Analyst",
        );
      }
    }
  }
  // A fresh clarification supersedes older pending ones for the same section
  // (any session): only one open question set per section, never a pile-up.
  if (createdAction?.type === "request_clarification") {
    const targetDocumentId =
      createdAction.payload.documentId ?? createdAction.payload.targetDocumentId ?? promptScopedContext.currentDocumentId;
    const targetSectionId =
      createdAction.payload.sectionId ?? createdAction.payload.targetSectionId ?? promptScopedContext.selectedSectionId;
    for (const action of listPendingActions(db, projectId)) {
      if (action.id === createdAction.id || action.type !== "request_clarification") {
        continue;
      }
      const actionDocumentId = action.payload.documentId ?? action.payload.targetDocumentId;
      const actionSectionId = action.payload.sectionId ?? action.payload.targetSectionId;
      if (
        actionSectionId === targetSectionId &&
        (!actionDocumentId || !targetDocumentId || logicalArtifactId(actionDocumentId) === logicalArtifactId(targetDocumentId))
      ) {
        rejectProposedAction(db, action.id, chatContext.currentRole ?? chatContext.role ?? "Functional Analyst");
      }
    }
  }
  if (pendingClarification) {
    markClarificationAnswered(db, pendingClarification.id, {
      actorRole: chatContext.currentRole ?? chatContext.role ?? "Functional Analyst",
      answerMessageId: userMessage.id,
      answerText: prompt,
      resumedActionId: createdAction?.id,
    });
  }
  callbacks.onDone({ messageId: assistantMessage.id, source, text });
}

function findExplicitPendingClarificationAction(
  db: WorkbenchDb,
  actionId: string,
  {
    projectId,
  }: {
    projectId: string;
    sessionId: string;
  },
) {
  const action = getProposedAction(db, actionId);
  if (action.type !== "request_clarification" || !action.payload.clarification) {
    throw new HttpError(400, "Action is not a clarification request.");
  }
  if (action.status !== "pending") {
    throw new HttpError(409, "Clarification request is no longer pending.");
  }
  if (String(action.projectId ?? "") !== projectId) {
    throw new HttpError(404, "Clarification request was not found for this project.");
  }
  return action;
}

async function streamAssistantGeneration(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
  onDelta: (delta: string) => void,
  onStep?: (event: AgentToolEvent) => void,
): Promise<{
  action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  actions?: Array<Pick<ProposedAction, "payload" | "rationale" | "title" | "type">>;
  runtimeTrace?: ResponsesBetaTrace;
  source: AssistantSource;
  text: string;
}> {
  const hasBmadSource = Boolean(extractBmadSourceFromPrompt(prompt));
  const fallback = withBmadSource(buildDeterministicAssistantResult(prompt, context, db), prompt, context);
  const sourceMetadata = buildSourceMetadata(db, context, { includeBmad: hasBmadSource });

  if (!process.env.OPENAI_API_KEY) {
    const guarded = applySkillProposalTypeGuard(fallback, context);
    await streamText(guarded.text, onDelta);
    return { action: guarded.action, source: "fallback", text: guarded.text };
  }

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    maxRetries: 0,
    timeout: Number(process.env.OPENAI_CHAT_TIMEOUT_MS ?? 45000),
  });
  const imageInputs = await buildAttachedImageInputs(db, context);
  const okfSkillContext = await buildOkfSkillContext({
    currentDocumentId: context.currentDocumentId,
    prompt,
    selectedSectionId: context.selectedSectionId,
    stage: context.activeStage,
    stageSkillId: context.agentSkill?.skillId,
  });
  const runtimeParams = {
    allowedToolNames: collectAllowedOkfTools(context.agentSkill?.allowedTools, okfSkillContext.skills),
    client,
    context,
    imageInputs,
    prompt,
    systemPrompt: [buildSystemPrompt(context), okfSkillContext.prompt].filter(Boolean).join("\n\n"),
    vectorStoreIds: collectVectorStoreIds(db, context.projectId),
  };

  try {
    let outputText = "";
    let runtimeTrace: ResponsesBetaTrace | undefined;
    if (process.env.OPENAI_AGENT_RUNTIME !== "legacy") {
      try {
        const betaResult = await runResponsesBetaAgent(db, runtimeParams, {
          onDelta,
          onEvent: (event) => {
            console.log(`[agent.beta] ${event.name} ${event.ok ? "ok" : "error"}`);
            onStep?.(event);
          },
        });
        outputText = betaResult.outputText;
        runtimeTrace = {
          ...betaResult.trace,
          okfSkillDigests: Object.fromEntries(okfSkillContext.skills.map((skill) => [skill.id, skill.contentDigest])),
          okfSkillIds: okfSkillContext.skills.map((skill) => skill.id),
        };
      } catch (betaError) {
        // Beta is the preferred runtime, but the established runtime keeps
        // governed work available when a beta capability/model is unavailable.
        console.warn("Responses beta run failed; falling back to legacy Responses runtime.", betaError);
        onStep?.({
          detail: betaError instanceof Error ? betaError.message : String(betaError),
          kind: "trace",
          label: "Responses beta unavailable; using compatibility runtime",
          name: "responses_beta.fallback",
          ok: false,
        });
      }
    }
    if (!outputText) {
      const legacyResult = await runAgentLoop(
        db,
        { ...runtimeParams, model: process.env.OPENAI_MODEL || "gpt-6.1-sol" },
        {
          onDelta,
          onToolEvent: (event) => {
            console.log(`[agent.tool] ${event.name} ${event.ok ? "ok" : "error"}`);
            onStep?.(event);
          },
        },
      );
      outputText = legacyResult.outputText;
    }

    const result = finalizeModelResult((outputText || fallback.text).trim(), fallback, sourceMetadata, context, prompt);
    if (result.actions?.length) {
      const allowedActions = context.agentSkill
        ? result.actions.filter((item) => evaluateSkillProposalType(context.agentSkill!, item.type).allowed)
        : result.actions;
      if (allowedActions.length) {
        return { actions: allowedActions, runtimeTrace, source: "model", text: result.text };
      }
    }
    const guarded = applySkillProposalTypeGuard(result, context);
    if (guarded.text !== result.text) {
      onDelta(guarded.text.slice(result.text.length));
    }
    return { action: guarded.action, runtimeTrace, source: "model", text: guarded.text };
  } catch (error) {
    console.error("Assistant agent loop failed; using deterministic fallback.", error);
    const guarded = applySkillProposalTypeGuard(fallback, context);
    await streamText(guarded.text, onDelta);
    return { action: guarded.action, source: "fallback", text: guarded.text };
  }
}

// Downgrades an out-of-charter proposal to an advice-only answer. The routed
// stage specialist may only create the proposal types its skill allows; every
// other draft stays visible as chat text but never becomes a pending action.
function applySkillProposalTypeGuard(
  result: { action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">; text: string },
  context: ChatContext,
): { action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">; text: string } {
  if (!result.action || !context.agentSkill) {
    return result;
  }
  const guard = evaluateSkillProposalType(context.agentSkill, result.action.type);
  if (guard.allowed) {
    return result;
  }
  return {
    text:
      `${result.text}\n\nGovernance note: ${guard.reason} ` +
      "This answer is shared as advice only — no pending action was created.",
  };
}

export async function generateAssistantText(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
): Promise<{
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
}> {
  const routing = context.agentRouting ?? selectStageAgentRouting(prompt, context);
  const routedContext = context.agentSkill ? context : applyStageAgentRouting(context, routing);
  const hasBmadSource = Boolean(extractBmadSourceFromPrompt(prompt));
  const fallback = withBmadSource(buildDeterministicAssistantResult(prompt, routedContext, db), prompt, routedContext);
  const sourceMetadata = buildSourceMetadata(db, routedContext, { includeBmad: hasBmadSource });

  if (!process.env.OPENAI_API_KEY) {
    return fallback;
  }

  const vectorStoreIds = collectVectorStoreIds(db, routedContext.projectId);
  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    maxRetries: 0,
    timeout: Number(process.env.OPENAI_CHAT_TIMEOUT_MS ?? 45000),
  });
  try {
    const okfSkillContext = await buildOkfSkillContext({
      currentDocumentId: routedContext.currentDocumentId,
      prompt,
      selectedSectionId: routedContext.selectedSectionId,
      stage: routedContext.activeStage,
      stageSkillId: routedContext.agentSkill?.skillId,
    });
    const runtimeParams = {
      allowedToolNames: collectAllowedOkfTools(routedContext.agentSkill?.allowedTools, okfSkillContext.skills),
      client,
      context: routedContext,
      imageInputs: await buildAttachedImageInputs(db, routedContext),
      prompt,
      systemPrompt: [buildSystemPrompt(routedContext), okfSkillContext.prompt]
        .filter(Boolean)
        .join("\n\n"),
      vectorStoreIds,
    };
    let outputText = "";
    if (process.env.OPENAI_AGENT_RUNTIME !== "legacy") {
      try {
        outputText = (await runResponsesBetaAgent(db, runtimeParams, { onDelta: () => undefined })).outputText;
      } catch (error) {
        console.warn("Responses beta non-streaming run failed; using compatibility runtime.", error);
      }
    }
    if (!outputText) {
      outputText = (
        await runAgentLoop(
          db,
          { ...runtimeParams, model: process.env.OPENAI_MODEL || "gpt-6.1-sol" },
          { onDelta: () => undefined },
        )
      ).outputText;
    }
    const result = finalizeModelResult(outputText, fallback, sourceMetadata, routedContext, prompt);
    // Callers of this non-streaming path (webhook comment triage) require a
    // drafted proposal; substitute the deterministic draft for advice-only answers.
    if (!result.action) {
      return { action: fallback.action, text: result.text };
    }
    return { action: result.action, text: result.text };
  } catch {
    return fallback;
  }
}

function collectAllowedOkfTools(
  stageTools: string[] | undefined,
  skills: Array<{ allowedTools: string[] }>,
) {
  return [...new Set([...(stageTools ?? []), ...skills.flatMap((skill) => skill.allowedTools)])];
}

// Agent file search spans the project's own indexed uploads plus the
// organization-wide standards library (global scope), so standards decks are
// citable from any project.
function collectVectorStoreIds(db: WorkbenchDb, projectId?: string) {
  const ids = new Set<string>();
  for (const scopeId of [projectId, GLOBAL_STANDARDS_SCOPE_ID]) {
    if (!scopeId) {
      continue;
    }
    try {
      const project = getProject(db, scopeId);
      if (typeof project.openai_vector_store_id === "string" && project.openai_vector_store_id) {
        ids.add(project.openai_vector_store_id);
      }
    } catch {
      // Unknown scope — skip.
    }
  }
  return [...ids];
}

function finalizeModelResult(
  outputText: string,
  fallback: ReturnType<typeof buildDeterministicAssistantResult>,
  sourceMetadata: ReturnType<typeof buildSourceMetadata>,
  context: ChatContext,
  prompt: string,
): {
  action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  actions?: Array<Pick<ProposedAction, "payload" | "rationale" | "title" | "type">>;
  text: string;
} {
  const structured = parseAssistantAnswer(outputText);

  if (structured && isBlockingClarificationAnswer(structured)) {
    if (context.clarificationAnswer && !isInsufficientClarificationAnswer(context.clarificationAnswer.answer)) {
      return { action: fallback.action, text: fallback.text };
    }
    // Never open another question round while a draft for this section is
    // already pending human review — point the owner at the review instead.
    if (context.pendingSectionDraft) {
      return {
        text:
          `${structured.assistantMessage.trim() || "This section already has a draft waiting for review."}\n\n` +
          `A draft proposal ("${context.pendingSectionDraft.title}") is already pending for this section — ` +
          "apply or reject it in Actions, then tell me what should change and I will draft from there.",
      };
    }
    const clarifyingQuestions = normalizeClarificationQuestionsForContext(structured.clarifyingQuestions, context);
    if (!clarifyingQuestions.length && (context.interviewProgress?.effectiveReady ?? context.interviewProgress?.ready)) {
      return { action: fallback.action, text: fallback.text };
    }
    return buildClarificationResult({
      bmadSource: fallback.action.payload.bmadSource,
      blocking: true,
      context,
      originalPrompt: context.clarificationAnswer?.originalPrompt ?? fallback.action.payload.clarification?.originalPrompt ?? prompt,
      questions: clarifyingQuestions,
      sourceMetadata,
      text: structured.assistantMessage.trim(),
    });
  }

  // Advice/coaching turns (reviews, questions, assessments) carry their whole
  // answer in assistantMessage. No proposal is created — guidance is not
  // document content and must never be appliable.
  if (structured && isAdviceOnlyAnswer(structured)) {
    if (context.clarificationAnswer) {
      return { action: fallback.action, text: fallback.text };
    }
    return { text: structured.assistantMessage.trim() || fallback.text };
  }

  // Multi-section population: expand sectionDrafts into one governed proposal
  // per section. Source metadata is shared; each proposal still needs Apply.
  if (structured?.sectionDrafts.some((draft) => draft.paragraphs.some((paragraph) => paragraph.trim()))) {
    const actions = buildSectionDraftActions(structured, context).map((item) => ({
      ...item,
      payload: { ...sourceMetadata, ...item.payload } as ProposedActionPayload,
    }));
    if (actions.length) {
      return {
        actions,
        text: structured.assistantMessage.trim() || fallback.text,
      };
    }
  }

  const parsedOutput = structured
    ? {
        assistantMessage: structured.assistantMessage.trim(),
        bddDrafts: structured.bddDrafts as unknown[],
        documentDraft: structured.documentDraft.map((item) => item.trim()).filter(Boolean),
        visualDrafts: structured.visualDrafts as unknown[],
      }
    : parseModelDraftOutput(outputText.trim());
  const assistantMessage =
    context.clarificationAnswer && (parsedOutput.documentDraft.length || fallback.action.payload.documentDraft?.length)
      ? buildClarificationResumeAssistantMessage(context)
      : parsedOutput.assistantMessage ||
        outputText.trim() ||
        fallback.action.payload.assistantMessage ||
        fallback.text;
  const fallbackDraft = getFallbackDraftText(fallback);
  const visualDrafts = normalizeVisualDrafts(
    parsedOutput.visualDrafts.length ? parsedOutput.visualDrafts : fallback.action.payload.visualDrafts ?? [],
    context,
  );
  const bddDrafts = normalizeBddDrafts(
    parsedOutput.bddDrafts.length ? parsedOutput.bddDrafts : fallback.action.payload.bddDrafts ?? [],
    context,
  );
  const hasBddDrafts = bddDrafts.length > 0;
  // With a schema-valid answer, only its documentDraft is ever document text;
  // raw output is a draft source solely on the lenient (non-structured) path.
  const rawDraftText =
    hasBddDrafts
      ? ""
      : structured
      ? parsedOutput.documentDraft.join("\n\n")
      : parsedOutput.documentDraft.length || fallback.action.type !== "add_section_visuals"
      ? parsedOutput.documentDraft.length
        ? parsedOutput.documentDraft.join("\n\n")
        : outputText
      : "";
  const proposedText = rawDraftText
    ? normalizeProposedSectionText(selectDocumentDraftText(rawDraftText, fallbackDraft, context), context)
    : "";
  const documentDraft = proposedText ? splitProposedSectionText(proposedText) : [];
  const readiness = validateDocumentReadyText(documentDraft, {
    documentId: context.currentDocumentId,
    sectionId: context.selectedSectionId,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
  });
  const payload: ProposedActionPayload = {
    ...fallback.action.payload,
    assistantMessage,
    ...(context.clarificationAnswer ? { clarificationSource: buildClarificationSource(context) } : {}),
    documentDraft,
    documentReady: documentDraft.length ? readiness.documentReady : true,
    documentReadyBlockers: documentDraft.length ? readiness.documentReadyBlockers : [],
    ...sourceMetadata,
    ...(structured?.citations.length ? { citations: structured.citations } : {}),
    ...(structured ? { confidence: clampConfidence(structured.confidence) } : {}),
    status: "AI-generated" as const,
    bddDrafts,
    visualDrafts,
  };
  if (payload.bmadSource) {
    payload.citations = uniqueStrings([...(payload.citations ?? []), governedMethodName(payload.bmadSource)]);
  }
  const actionType = hasBddDrafts ? "upsert_bdd_test_cases" : fallback.action.type;
  if (actionType === "replace_section_body") {
    payload.body = documentDraft;
    payload.paragraph = undefined;
  } else if (actionType === "append_section_paragraph") {
    payload.paragraph = proposedText;
    payload.body = undefined;
  } else {
    payload.body = undefined;
    payload.paragraph = undefined;
  }
  payload.policy = evaluateAgentActionPolicy({
    actionType,
    autonomyLevel: getAutonomyLevel(),
    bmadSource: Boolean(payload.bmadSource),
    confidence: payload.confidence,
    sectionStatus: typeof context.summary?.sectionStatus === "string"
      ? (context.summary.sectionStatus as SectionStatus)
      : undefined,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
  });
  return {
    action: {
      ...fallback.action,
      title: hasBddDrafts ? `Create BDD scenarios for ${context.summary?.sectionTitle ?? "QA"}` : fallback.action.title,
      type: actionType,
      payload,
      rationale:
        `${hasBddDrafts
          ? "Review the Given / When / Then scenarios below. They are not added to QA until you click Apply."
          : fallback.action.type === "add_section_visuals"
          ? "Review the proposed visual block below. It is not added to the section until you click Apply."
          : "Review the generated section text below. It is not written into the document until you click Apply."}${
          payload.bmadSource ? ` ${governedMethodName(payload.bmadSource)} guidance remains a governed proposal until a human applies it.` : ""
        }`,
    },
    text: assistantMessage,
  };
}

// Expands a structured answer's sectionDrafts into one governed proposal per
// section of the current document. Unknown section ids and empty drafts are
// dropped; every proposal is normalized, readiness-checked, policy-evaluated,
// and still requires human Apply.
export function buildSectionDraftActions(
  structured: Pick<AssistantAnswer, "assistantMessage" | "citations" | "confidence" | "sectionDrafts">,
  context: ChatContext,
): Array<Pick<ProposedAction, "payload" | "rationale" | "title" | "type">> {
  const stageDocuments = (context.summary?.stageDocuments ?? []) as Array<{
    id: string;
    sections: Array<{ id: string; status: SectionStatus; title: string }>;
    title: string;
  }>;
  const currentDocument = stageDocuments.find((document) => document.id === context.currentDocumentId);
  if (!currentDocument) {
    return [];
  }

  const seenSections = new Set<string>();
  const actions: Array<Pick<ProposedAction, "payload" | "rationale" | "title" | "type">> = [];
  for (const draft of structured.sectionDrafts.slice(0, 16)) {
    const section = currentDocument.sections.find((item) => item.id === draft.sectionId);
    if (!section || seenSections.has(section.id)) {
      continue;
    }
    const sectionContext: ChatContext = {
      ...context,
      selectedSectionId: section.id,
      summary: { ...(context.summary ?? {}), sectionStatus: section.status, sectionTitle: section.title },
    };
    const proposedText = normalizeProposedSectionText(
      draft.paragraphs.map((paragraph) => paragraph.trim()).filter(Boolean).join("\n\n"),
      sectionContext,
    );
    const documentDraft = proposedText ? splitProposedSectionText(proposedText) : [];
    if (!documentDraft.length) {
      continue;
    }
    seenSections.add(section.id);
    const readiness = validateDocumentReadyText(documentDraft, {
      documentId: context.currentDocumentId,
      sectionId: section.id,
      sectionTitle: section.title,
    });
    const confidence = clampConfidence(structured.confidence);
    actions.push({
      payload: {
        assistantMessage: structured.assistantMessage,
        body: documentDraft,
        citations: uniqueStrings(structured.citations),
        confidence,
        documentDraft,
        documentId: context.currentDocumentId,
        documentReady: readiness.documentReady,
        documentReadyBlockers: readiness.documentReadyBlockers,
        policy: evaluateAgentActionPolicy({
          actionType: "replace_section_body",
          autonomyLevel: getAutonomyLevel(),
          confidence,
          sectionStatus: section.status,
          sectionTitle: section.title,
        }),
        previewMode: "replace",
        sectionId: section.id,
        sectionTitle: section.title,
        status: "AI-generated",
        targetDocumentId: context.currentDocumentId,
        targetSectionId: section.id,
      },
      rationale:
        "Review the generated section text below. It is not written into the document until you click Apply.",
      title: `Populate ${section.title} from source material`,
      type: "replace_section_body",
    });
  }
  return actions;
}

function buildClarificationResult({
  blocking,
  bmadSource,
  context,
  originalPrompt,
  questions,
  requiredEvidence,
  sourceMetadata,
  text,
}: {
  blocking: boolean;
  bmadSource?: ProposedActionPayload["bmadSource"];
  context: ChatContext;
  originalPrompt: string;
  questions: string[];
  requiredEvidence?: string[];
  sourceMetadata: ReturnType<typeof buildSourceMetadata>;
  text?: string;
}): {
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
} {
  const normalizedQuestions = normalizeClarificationQuestionsForContext(questions, context).slice(0, 5);
  const sectionTitle = String(context.summary?.sectionTitle ?? "the selected section");
  const evidence = uniqueStrings(requiredEvidence ?? context.agentSkill?.requiredEvidence ?? []).slice(0, 5);
  const assistantMessage =
    text?.trim() ||
    [
      `I need a few details before I can create a governed proposal for ${sectionTitle}.`,
      ...normalizedQuestions.map((question) => `- ${question}`),
    ].join("\n");

  const payload: ProposedActionPayload = {
    ...sourceMetadata,
    assistantMessage,
    bmadSource,
    clarification: {
      blocking,
      originalPrompt,
      questions: normalizedQuestions,
      requiredEvidence: evidence,
      status: "waiting_for_answer",
    },
    documentId: context.currentDocumentId,
    documentReady: true,
    documentReadyBlockers: [],
    sectionId: context.selectedSectionId,
    sectionTitle,
    targetDocumentId: context.currentDocumentId,
    targetSectionId: context.selectedSectionId,
  };
  if (payload.bmadSource) {
    payload.citations = uniqueStrings([...(payload.citations ?? []), governedMethodName(payload.bmadSource)]);
  }
  payload.policy = evaluateAgentActionPolicy({
    actionType: "request_clarification",
    autonomyLevel: getAutonomyLevel(),
    bmadSource: Boolean(payload.bmadSource),
    confidence: payload.confidence,
    sectionStatus: typeof context.summary?.sectionStatus === "string"
      ? (context.summary.sectionStatus as SectionStatus)
      : undefined,
    sectionTitle,
  });

  return {
    action: {
      payload,
      rationale: blocking
        ? "Answer these questions in chat so the stage specialist can resume the governed proposal."
        : "The agent needs confirmation before continuing.",
      title: `Clarify inputs for ${sectionTitle}`,
      type: "request_clarification",
    },
    text: assistantMessage,
  };
}

function normalizeClarificationQuestionsForContext(questions: string[], context: ChatContext) {
  const filtered = uniqueStrings(questions).filter((question) => !isCoveredByReusableInterviewContext(question, context));
  if (filtered.length) {
    return filtered;
  }
  const nextField = context.interviewProgress?.effectiveNextMissingField ?? context.interviewProgress?.nextMissingField;
  return nextField ? [nextField.question] : [];
}

function isCoveredByReusableInterviewContext(question: string, context: ChatContext) {
  const sourceEffectivelyAnswered = context.interviewProgress?.fields?.some(
    (field) => field.fieldId.endsWith(".source") && (field.effectiveAnswered ?? field.answered),
  );
  if (!context.interviewProgress?.reusedAnswers?.length && !sourceEffectivelyAnswered) {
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
    /\bBR-ID\b/i.test(question);
  return asksForSharedSource && !asksForSectionOutcome;
}

function buildDeterministicClarificationRequest(
  prompt: string,
  context: ChatContext,
  sourceMetadata: ReturnType<typeof buildSourceMetadata>,
) {
  if (context.clarificationAnswer) {
    return undefined;
  }
  // All required interview inputs are effectively captured (answered or
  // reused): draft instead of asking again.
  if (context.interviewProgress?.effectiveReady ?? context.interviewProgress?.ready) {
    return undefined;
  }
  // A draft for this section is already awaiting human review — the right
  // next step is Apply/Reject, not another round of the same questions.
  if (context.pendingSectionDraft) {
    return undefined;
  }

  const asksForVisual = /\b(plantuml|puml|mermaid|diagram|flow\s*chart|visuali[sz]e|draw)\b/i.test(prompt);
  if (asksForVisual) {
    return undefined;
  }

  const promptInvitesClarification =
    /\b(ask\s+(?:me|questions?)|clarif(?:y|ication)|what\s+(?:do\s+you\s+need|is\s+missing|information\s+is\s+missing)|missing\s+(?:info|information|detail|evidence)|not\s+enough\s+(?:info|information|context))\b/i.test(prompt);
  const promptRequestsDraft =
    /\b(draft|create|generate|write|prepare|build|derive|populate|fill|complete)\b/i.test(prompt);
  const body = Array.isArray(context.summary?.sectionBody)
    ? context.summary.sectionBody.map((item) => String(item)).join(" ").trim()
    : "";
  const selectedSectionIsPlaceholder =
    !body ||
    /\b(waiting for source-document intake|upload or link|source documents? (?:arrive|available)|intake placeholder|no section text yet)\b/i.test(body);

  if (!promptInvitesClarification && !(promptRequestsDraft && selectedSectionIsPlaceholder)) {
    return undefined;
  }

  const questions = normalizeClarificationQuestionsForContext(stageClarifyingQuestions(context.activeStage, context), context);
  if (!questions.length && (context.interviewProgress?.effectiveReady ?? context.interviewProgress?.ready)) {
    return undefined;
  }

  return buildClarificationResult({
    blocking: true,
    context,
    originalPrompt: prompt,
    questions,
    sourceMetadata,
  });
}

function stageClarifyingQuestions(stage: ChatContext["activeStage"], context: ChatContext) {
  const sectionTitle = String(context.summary?.sectionTitle ?? "this section");
  switch (stage) {
    case "standards":
      return [
        `What method scope or governance standard should ${sectionTitle} enforce?`,
        "Who owns the gate or standard and who approves exceptions?",
        "What evidence must downstream stages provide to prove compliance?",
      ];
    case "hla":
      return [
        "Which reviewed BRS/FRS requirements or source sections should drive this architecture proposal?",
        "What decision drivers, constraints, risks, dependencies, or target-state assumptions are already agreed?",
        "What architecture evidence or existing ADO/wiki reference should the proposal cite?",
      ];
    case "quality":
      return [
        "Which approved requirement, acceptance criterion, or FRS section should QA trace to?",
        "What test data, environment, evidence source, or defect detail is available?",
        "Is this for QA strategy, executable BDD/test cases, UAT evidence, defect triage, or release readiness?",
      ];
    case "business":
    default:
      return [
        "What business problem or opportunity should this section address?",
        "What measurable objective, success measure, or BR-ID should the draft trace to?",
        "What scope boundary, stakeholder, acceptance criterion, or source document should be treated as authoritative?",
      ];
  }
}

function withBmadSource(
  result: ReturnType<typeof buildDeterministicAssistantResult>,
  prompt: string,
  context: ChatContext,
): ReturnType<typeof buildDeterministicAssistantResult> {
  const bmadSource = extractBmadSourceFromPrompt(prompt);
  if (!bmadSource) {
    return result;
  }
  const payload: ProposedActionPayload = {
    ...result.action.payload,
    bmadSource,
    citations: uniqueStrings([...(result.action.payload.citations ?? []), governedMethodName(bmadSource)]),
    documentId: bmadSource.targetDocumentId,
    sectionId: bmadSource.targetSectionId,
    targetDocumentId: bmadSource.targetDocumentId,
    targetSectionId: bmadSource.targetSectionId,
  };
  payload.policy = evaluateAgentActionPolicy({
    actionType: result.action.type,
    autonomyLevel: getAutonomyLevel(),
    bmadSource: true,
    confidence: payload.confidence,
    sectionStatus: typeof context.summary?.sectionStatus === "string"
      ? (context.summary.sectionStatus as SectionStatus)
      : undefined,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
  });
  return {
    ...result,
    action: {
      ...result.action,
      payload,
      rationale: `${result.action.rationale} ${governedMethodName(bmadSource)} guidance remains a governed proposal until a human applies it.`,
    },
  };
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function governedMethodName(source: ProposedActionPayload["bmadSource"]) {
  return source?.method === "openspec" ? "OpenSpec" : "BMad Method";
}

function withAttachedDocumentEvidence(db: WorkbenchDb, context: ChatContext, prompt = ""): ChatContext {
  const sources = getAttachedDocumentTextSources(db, context, {
    allowRecentUploads: shouldUseRecentUploadEvidence(prompt),
  });
  if (!sources.length) {
    return context;
  }
  return {
    ...context,
    summary: {
      ...(context.summary ?? {}),
      attachedDocumentEvidence: sources.map((source) => ({
        id: source.id,
        name: source.name,
        preview: source.text.slice(0, 2000),
      })),
    },
  };
}

function getAttachedDocumentTextSources(
  db: WorkbenchDb,
  context: Pick<ChatContext, "activeStage" | "attachedUploadIds" | "currentDocumentId" | "projectId">,
  options: { allowRecentUploads?: boolean } = {},
) {
  const uploadIds = resolveUploadIdsForEvidence(db, context, options);
  return uploadIds.flatMap((uploadId) => {
    try {
      let upload = getUpload(db, uploadId);
      let text = String(upload.extracted_text ?? "").trim();
      if (!isSubstantiveExtractedText(text) && typeof upload.local_path === "string") {
        const extracted = extractTextFromUploadFileSync({
          filename: String(upload.original_name ?? upload.local_path),
          localPath: upload.local_path,
          mimeType: String(upload.mime_type ?? ""),
        });
        upload = updateUploadTextExtraction(db, uploadId, {
          error: extracted.error,
          status: extracted.status,
          text: extracted.text,
        });
        text = String(upload.extracted_text ?? "").trim();
      }
      if (!isSubstantiveExtractedText(text)) {
        return [];
      }
      return [
        {
          id: String(upload.id),
          name: String(upload.original_name ?? "uploaded source document"),
          text,
        },
      ];
    } catch {
      return [];
    }
  });
}

function resolveUploadIdsForEvidence(
  db: WorkbenchDb,
  context: Pick<ChatContext, "activeStage" | "attachedUploadIds" | "currentDocumentId" | "projectId">,
  options: { allowRecentUploads?: boolean },
) {
  const attachedUploadIds = uniqueStrings(context.attachedUploadIds ?? []);
  if (attachedUploadIds.length || !options.allowRecentUploads || !context.projectId) {
    return attachedUploadIds;
  }
  return listUploads(db, context.projectId)
    .filter((upload) => isLikelySourceUploadForContext(upload, context))
    .slice(0, 3)
    .map((upload) => String(upload.id));
}

function shouldUseRecentUploadEvidence(prompt: string) {
  return /\b(?:attached|uploaded|upload|document|source|brs|frs|business requirements?|functional requirements?|specification)\b/i.test(
    prompt,
  );
}

function isLikelySourceUploadForContext(
  upload: Record<string, unknown>,
  context: Pick<ChatContext, "activeStage" | "currentDocumentId">,
) {
  const mimeType = String(upload.mime_type ?? "").toLowerCase();
  if (mimeType.startsWith("image/")) {
    return false;
  }
  const documentId = logicalArtifactId(String(context.currentDocumentId ?? ""));
  const sourceName = `${String(upload.original_name ?? "")} ${String(upload.local_path ?? "")} ${mimeType}`.toLowerCase();
  if (documentId === "brs") {
    return /\bbrs\b|business requirement|business-requirement|specification/.test(sourceName);
  }
  if (documentId === "frs") {
    return /\bfrs\b|functional requirement|functional-requirement|specification/.test(sourceName);
  }
  if (documentId === "api-contracts") {
    return /api|openapi|contract|curl|json|yaml|yml/.test(sourceName);
  }
  if (documentId === "hla-pack") {
    return /\bhla\b|high[- ]level architecture|architecture/.test(sourceName);
  }
  if (documentId === "qa-assurance") {
    return /\bqa\b|test|uat|evidence|defect/.test(sourceName);
  }
  if (context.activeStage === "business") {
    return /\bbrs\b|\bfrs\b|requirement|specification|api|contract/.test(sourceName);
  }
  if (context.activeStage === "hla") {
    return /architecture|\bhla\b|requirement|specification/.test(sourceName);
  }
  if (context.activeStage === "quality") {
    return /\bqa\b|test|uat|evidence|defect|requirement|specification/.test(sourceName);
  }
  return false;
}

function isSubstantiveExtractedText(text: string) {
  const words = text.match(/[A-Za-z0-9][A-Za-z0-9'-]*/g) ?? [];
  return text.length >= 80 && words.length >= 16;
}

function isMultiSectionIntent(prompt: string) {
  return (
    /\b(?:populate|fill(?:\s+in)?|complete|draft|prepare|update)\b[^.?!]*\b(?:all|every|each|entire|whole|multiple)\b[^.?!]*\bsections?\b/i.test(prompt) ||
    /\bpopulate\b[^.?!]*\b(?:document|brs|frs|hla|qa)\b/i.test(prompt) ||
    /\ball sections\b/i.test(prompt)
  );
}

// Captures interview evidence for every section of the current document from
// attached/recent source documents. Captures answers only — content proposals
// still go through the normal governed drafting flow per section.
function captureInterviewAnswersAcrossSections(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
  meta: { actorRole: string; messageId: string | number; projectId: string; sessionId: string },
): { capturedSectionIds: string[]; message: string; readySectionIds: string[] } | undefined {
  if (!context.currentDocumentId) {
    return undefined;
  }
  const sources = getAttachedDocumentTextSources(db, context, {
    allowRecentUploads: shouldUseRecentUploadEvidence(prompt),
  });
  if (!sources.length) {
    return undefined;
  }
  const logicalDocumentId = logicalArtifactId(context.currentDocumentId);
  const documentProgress = listStageInterviewProgress(db, meta.projectId).filter(
    (progress) => logicalArtifactId(progress.documentId) === logicalDocumentId,
  );
  if (!documentProgress.length) {
    return undefined;
  }

  const capturedSectionIds: string[] = [];
  for (const progress of documentProgress) {
    const missingFields = progress.fields.filter((field) => field.required && !field.answered);
    if (!missingFields.length) {
      continue;
    }
    for (const field of missingFields) {
      upsertStageInterviewAnswer(db, {
        actorRole: meta.actorRole,
        answer: buildFieldAnswerFromAttachedSources(field.label, prompt, sources),
        documentId: progress.documentId,
        fieldId: field.fieldId,
        messageId: String(meta.messageId),
        projectId: meta.projectId,
        sectionId: progress.sectionId,
        sessionId: meta.sessionId,
        stageKey: progress.stageKey,
      });
    }
    capturedSectionIds.push(progress.sectionId);
  }

  // Nothing new to capture: let the turn flow to generation so the model can
  // draft the (already-grounded) sections as governed proposals.
  if (!capturedSectionIds.length) {
    return undefined;
  }

  const refreshed = listStageInterviewProgress(db, meta.projectId).filter(
    (progress) => logicalArtifactId(progress.documentId) === logicalDocumentId,
  );
  const sectionTitle = (sectionId: string) =>
    String(
      (context.summary?.stageDocuments as Array<{ id: string; sections: Array<{ id: string; title: string }> }> | undefined)
        ?.find((document) => document.id === context.currentDocumentId)
        ?.sections.find((section) => section.id === sectionId)?.title ?? sectionId,
    );
  const readySections = refreshed.filter((progress) => progress.effectiveReady ?? progress.ready);
  const sourceNames = sources.map((source) => source.name).join(", ");
  const readyList = readySections.map((progress) => sectionTitle(progress.sectionId)).slice(0, 12);
  const message = [
    `I read ${sourceNames} and captured source/context evidence for ${capturedSectionIds.length} section${
      capturedSectionIds.length === 1 ? "" : "s"
    } of this document.`,
    readyList.length
      ? `Sections ready to draft: ${readyList.join(", ")}.`
      : "No section has enough captured evidence yet — answer the current question to continue.",
    'Ask me to draft any of them (for example "draft the ' +
      (readyList[0] ?? "selected") +
      ' section"), or ask me to populate the ready sections and I will create one governed proposal per section for your review.',
  ].join("\n\n");

  return {
    capturedSectionIds,
    message,
    readySectionIds: readySections.map((progress) => progress.sectionId),
  };
}

// Rewrites a whole-document request into a grounded multi-section drafting
// prompt: one sectionDrafts entry per interview-ready section, sourced only
// from captured/reused answers. Returns undefined when fewer than two
// sections are ready (the single-section flow handles those).
function buildMultiSectionDraftPrompt(db: WorkbenchDb, context: ChatContext, projectId: string): string | undefined {
  if (!context.currentDocumentId) {
    return undefined;
  }
  const logicalDocumentId = logicalArtifactId(context.currentDocumentId);
  const readyProgress = listStageInterviewProgress(db, projectId).filter(
    (progress) =>
      logicalArtifactId(progress.documentId) === logicalDocumentId && (progress.effectiveReady ?? progress.ready),
  );
  if (readyProgress.length < 2) {
    return undefined;
  }
  const sections =
    (context.summary?.stageDocuments as Array<{ id: string; sections: Array<{ id: string; title: string }> }> | undefined)
      ?.find((document) => document.id === context.currentDocumentId)
      ?.sections ?? [];
  const titleOf = (sectionId: string) => sections.find((section) => section.id === sectionId)?.title ?? sectionId;
  const lines = [
    "Create governed draft proposals for every listed section of the current document, grounded only in the captured and reused stage interview answers below.",
    "Return sectionDrafts with one entry per section using the exact sectionId values, and leave documentDraft empty. If a section's evidence is insufficient, skip it and say why in assistantMessage — do not invent facts.",
  ];
  for (const progress of readyProgress.slice(0, 12)) {
    lines.push(`Section ${progress.sectionId} (${titleOf(progress.sectionId)}):`);
    for (const field of progress.fields) {
      const answer = (field.answer?.answer ?? field.reusedAnswer?.answer ?? "").replace(/\s+/g, " ").trim();
      if (answer) {
        lines.push(`- ${field.label}: ${answer.slice(0, 700)}`);
      }
    }
  }
  return lines.join("\n");
}

function buildInterviewCaptureAnswers(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
  progress: NonNullable<ChatContext["interviewProgress"]>,
) {
  const sources = getAttachedDocumentTextSources(db, context, {
    allowRecentUploads: shouldUseRecentUploadEvidence(prompt),
  });
  const missingRequiredFields = progress.fields.filter((field) => field.required && !field.answered);
  const effectiveNextField = progress.effectiveNextMissingField ?? progress.nextMissingField;
  if (!sources.length || !missingRequiredFields.length) {
    return {
      answers: [{ answer: prompt, ...(effectiveNextField ? { fieldId: effectiveNextField.fieldId } : {}) }],
      capturedFromAttachments: false,
    };
  }

  return {
    answers: progress.fields
      .filter((field) => field.required)
      .map((field) => ({
        answer: buildFieldAnswerFromAttachedSources(field.label, prompt, sources),
        fieldId: field.fieldId,
      })),
    capturedFromAttachments: true,
  };
}

function buildInterviewSource(progress: NonNullable<ChatContext["interviewProgress"]>) {
  return {
    answerIds: progress.capturedAnswers.map((answer) => answer.id),
    answeredFieldIds: progress.fields
      .filter((field) => field.answered || field.reusedAnswer)
      .map((field) => field.fieldId),
    readyAt: new Date().toISOString(),
    reusedAnswerIds: progress.reusedAnswers?.map((answer) => answer.id) ?? [],
  };
}

function buildFieldAnswerFromAttachedSources(
  fieldLabel: string,
  prompt: string,
  sources: Array<{ id: string; name: string; text: string }>,
) {
  const userNote = prompt.trim()
    ? [`User note supplied with upload: ${prompt.trim()}`]
    : [];
  const evidenceBlocks = sources.map((source) => {
    const excerpt = source.text.slice(0, 5000).trim();
    return [`Document: ${source.name}`, `Upload id: ${source.id}`, "Extracted evidence:", excerpt].join("\n");
  });

  return [
    `${fieldLabel} captured from attached source document evidence.`,
    ...userNote,
    ...evidenceBlocks,
    "Governance note: this extraction should be reviewed before applying any generated proposal.",
  ].join("\n\n");
}

function buildClarificationAnswerPrompt(action: ProposedAction, answer: string, context: ChatContext) {
  const clarification = action.payload.clarification;
  if (!clarification) {
    return answer;
  }
  const sectionTitle = String(action.payload.sectionTitle ?? context.summary?.sectionTitle ?? "the selected section");
  const documentTitle = String(context.summary?.documentTitle ?? action.payload.documentId ?? "the selected document");

  return [
    "Resume the original governed workbench request now that the user has answered the clarification.",
    "Use the clarification answer as evidence for the target section and draft a governed proposal. Do not echo the answer back as generic advice.",
    "Synthesize the answer with the original request, target section, current section body, attached source evidence, and stage skill. Keep missing assumptions in assistantMessage, not documentDraft.",
    "Do not ask the same questions again unless the answer is empty, says the user does not know, or introduces a new critical blocker.",
    `Target document: ${documentTitle}`,
    `Target section: ${sectionTitle}`,
    `Original request: ${clarification.originalPrompt}`,
    `Clarifying questions answered: ${clarification.questions.join(" | ")}`,
    `Required evidence expected: ${clarification.requiredEvidence.join(" | ") || "none specified"}`,
    `User answer: ${answer}`,
    "Return a concise assistantMessage that says a governed proposal was drafted from the answer, and put the document-ready section text in documentDraft.",
  ].join("\n");
}

function buildClarificationAnswerResult(
  context: ChatContext,
  sourceMetadata: ReturnType<typeof buildSourceMetadata>,
): {
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
} {
  const sectionTitle = String(context.summary?.sectionTitle ?? "the selected section");
  const clarification = context.clarificationAnswer;
  if (!clarification) {
    return buildDeterministicAssistantResult("Draft the selected section", { ...context, clarificationAnswer: undefined });
  }

  const shouldAppend = shouldAppendSelectedSection(clarification.originalPrompt);
  const shouldReplace = !shouldAppend;
  const paragraph = buildClarificationDocumentDraftParagraph(context);
  const documentDraft = [normalizeProposedSectionText(paragraph, context)];
  const readiness = validateDocumentReadyText(documentDraft, {
    documentId: context.currentDocumentId,
    sectionId: context.selectedSectionId,
    sectionTitle,
  });
  const assistantMessage = buildClarificationResumeAssistantMessage(context);

  return {
    action: {
      payload: markPayloadDocumentReadiness({
        assistantMessage,
        agentSource: sourceMetadata.agentSource,
        body: shouldReplace ? documentDraft : undefined,
        citations: sourceMetadata.citations,
        clarificationSource: buildClarificationSource(context),
        documentDraft,
        documentId: context.currentDocumentId,
        documentReady: readiness.documentReady,
        documentReadyBlockers: readiness.documentReadyBlockers,
        paragraph: shouldReplace ? undefined : documentDraft.join("\n\n"),
        previewMode: shouldReplace ? ("replace" as const) : ("append" as const),
        sectionId: context.selectedSectionId,
        sectionTitle,
        sourceReferences: sourceMetadata.sourceReferences,
        status: "AI-generated" as const,
        targetDocumentId: context.currentDocumentId,
        targetSectionId: context.selectedSectionId,
      }),
      rationale:
        "Review the generated section text below. It is not written into the document until you click Apply.",
      title: `${shouldReplace ? "Replace" : "Append"} AI draft for ${sectionTitle}`,
      type: shouldReplace ? ("replace_section_body" as const) : ("append_section_paragraph" as const),
    },
    text: assistantMessage,
  };
}

function buildClarificationResumeAssistantMessage(context: ChatContext) {
  const sectionTitle = String(context.summary?.sectionTitle ?? "the selected section");
  return `I used your clarification answer to draft a governed proposal for ${sectionTitle}. Review it in Actions before applying it to the document.`;
}

function buildClarificationSource(context: ChatContext): ProposedActionPayload["clarificationSource"] {
  const clarification = context.clarificationAnswer;
  if (!clarification) {
    return undefined;
  }
  return {
    actionId: clarification.actionId,
    answerText: clarification.answer,
    originalPrompt: clarification.originalPrompt,
    questions: clarification.questions,
    requiredEvidence: clarification.requiredEvidence,
  };
}

function buildClarificationDocumentDraftParagraph(context: ChatContext) {
  const clarification = context.clarificationAnswer;
  const answer = sanitizeClarificationAnswer(clarification?.answer ?? "");
  const sectionTitle = String(context.summary?.sectionTitle ?? "the selected section");
  const sectionLabel = sectionTitle.toLowerCase();
  const questionFocus = summarizeClarificationQuestions(clarification?.questions ?? []);

  if (context.activeStage === "business") {
    const focus = inferBusinessAnswerFocus(answer);
    if (/\b(?:not\s+visible|visibility|invisible|cannot\s+see|lack(?:s|ing)?\s+visibility)\b/i.test(answer)) {
      return `The ${sectionLabel} captures a visibility gap around ${focus}: business stakeholders do not have sufficient visibility of resource allocation, project ownership, delivery status, and related management evidence. The requirement should make this gap traceable to measurable objectives, acceptance criteria, source evidence, and downstream FRS or API validation so improved ${focus} visibility can be reviewed before approval.`;
    }

    return `The ${sectionLabel} is grounded in the business owner clarification that ${answer}. The governed requirement should translate this input into measurable business outcomes, scope boundaries, stakeholder ownership, acceptance criteria, and traceability links so BRS, FRS, API, architecture, and QA work can validate the intended result without inventing unsupported facts.`;
  }

  if (context.activeStage === "hla") {
    return `The ${sectionLabel} uses the clarification answer as architecture evidence: ${answer}. The proposal should connect this evidence to the relevant decision driver, constraint, risk, dependency, transition consideration, and target-state implication so architecture governance can review the decision without treating the clarification as an approval.`;
  }

  if (context.activeStage === "quality") {
    return `The ${sectionLabel} uses the clarification answer as QA evidence: ${answer}. The proposal should connect this evidence to requirement coverage, acceptance criteria, test data, environment readiness, execution evidence, defect handling, and UAT or release-readiness checks before QA sign-off.`;
  }

  return `The ${sectionLabel} uses the clarification answer as governed evidence for ${questionFocus || "the requested work"}: ${answer}. The proposal should define the relevant standard, owner, required evidence, quality rule, and downstream usage without applying or approving the section automatically.`;
}

function sanitizeClarificationAnswer(answer: string) {
  const trimmed = answer.replace(/\s+/g, " ").trim();
  return trimmed.replace(/[.。]+$/g, "") || "the supplied clarification answer";
}

function summarizeClarificationQuestions(questions: string[]) {
  return questions
    .map((question) => question.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 2)
    .join("; ");
}

function inferBusinessAnswerFocus(answer: string) {
  const normalized = answer.replace(/[.。]+$/g, "").trim();
  const notVisibleMatch = normalized.match(/^(.+?)\s+(?:is|are|was|were)\s+not\s+visible\b/i);
  if (notVisibleMatch?.[1]) {
    return notVisibleMatch[1].trim().toLowerCase();
  }
  const visibilityMatch = normalized.match(/\bvisibility\s+(?:of|into|for)\s+(.+?)(?:\s+(?:is|are|must|should)\b|$)/i);
  if (visibilityMatch?.[1]) {
    return visibilityMatch[1].trim().toLowerCase();
  }
  return normalized.split(/\s+/).slice(0, 8).join(" ").toLowerCase() || "the clarified business capability";
}

function isInsufficientClarificationAnswer(answer: string) {
  return /^\s*(?:n\/?a|none|unknown|unsure|not\s+sure|i\s+don'?t\s+know|no\s+idea|tbd)\s*\.?\s*$/i.test(answer);
}

function buildInterviewQuestionMessage(
  progress: NonNullable<ChatContext["interviewProgress"]>,
  options: { capturedFromAttachments?: boolean } = {},
) {
  const nextField = progress.nextMissingField;
  const effectiveNextField = progress.effectiveNextMissingField ?? nextField;
  const answered = progress.effectiveAnsweredRequiredCount ?? progress.answeredRequiredCount;
  const total = progress.requiredCount;
  if (!effectiveNextField) {
    return "I have enough captured information for this section. I can now draft a governed proposal for review.";
  }
  const reusedSource = progress.reusedAnswers?.[0]?.sourceSectionTitle ?? progress.reusedAnswers?.[0]?.sourceSectionId;
  const reused = progress.reusedAnswers?.length
    ? `I reused ${progress.reusedAnswers.length} source/context answer${
        progress.reusedAnswers.length === 1 ? "" : "s"
      } you already gave${reusedSource ? ` (from ${reusedSource})` : ""}, so I won't ask that again.`
    : undefined;
  return [
    options.capturedFromAttachments
      ? "I read the attached source document and captured the evidence I could use for this section."
      : undefined,
    reused,
    `Captured ${answered}/${total} required input${total === 1 ? "" : "s"} for this section.`,
    effectiveNextField.question,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const COMMAND_VERBS =
  "ask|clarify|draft|create|generate|write|prepare|build|derive|populate|fill|complete|update|edit|revise|review|assess|triage|render|publish|post|apply|approve|" +
  "draw|diagram|visuali[sz]e|sketch|map|show|list|summari[sz]e|explain|compare|add|append|replace|rewrite|remove|delete|propose|suggest|validate|check";

function isCommandLikePrompt(prompt: string) {
  return new RegExp(
    `^\\s*(?:(?:please|kindly)\\s+)?(?:(?:can|could|would)\\s+you\\s+|(?:do\\s+|go ahead(?:\\s+and)?\\s+|let'?s\\s+))?(?:${COMMAND_VERBS})\\b`,
    "i",
  ).test(prompt.trim());
}

function isDraftCommandPrompt(prompt: string) {
  return /^\s*(?:(?:please|kindly)\s+)?(?:(?:can|could|would)\s+you\s+|(?:do\s+|go ahead(?:\s+and)?\s+|let'?s\s+))?(?:draft|create|generate|write|prepare|build|derive|populate|fill|complete)\b/i.test(
    prompt.trim(),
  );
}

function isLikelyClarificationAnswer(prompt: string) {
  return isLikelyInterviewAnswer(prompt);
}

function isLikelyInterviewAnswer(prompt: string) {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.includes(BMAD_PROMPT_MARKER)) {
    return false;
  }
  if (/[?]$/.test(trimmed)) {
    return false;
  }
  if (/^\s*(?:what|which|how|why|when|where)\b/i.test(trimmed)) {
    return false;
  }
  return !isCommandLikePrompt(trimmed);
}

export function retargetChatContextForPrompt(db: WorkbenchDb, prompt: string, context: ChatContext): ChatContext {
  const target = findPromptSectionTarget(prompt, context);
  if (!target) {
    return context;
  }

  if (target.documentId === context.currentDocumentId && target.sectionId === context.selectedSectionId) {
    return context;
  }

  return buildChatContext(db, {
    ...context,
    currentDocumentId: target.documentId,
    selectedSectionId: target.sectionId,
  });
}

export function buildDeterministicAssistantResult(
  prompt: string,
  context: ChatContext,
  db?: WorkbenchDb,
): {
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
} {
  const stage = context.activeStage ?? "business";
  const documentTitle = String(context.summary?.documentTitle ?? "the selected document");
  const sectionTitle = String(context.summary?.sectionTitle ?? "the selected section");
  const cleanedPrompt = stripBmadPromptMetadata(prompt).trim() || "Use the available project material";
  const templateContext = context.summary?.templateContext as ReturnType<typeof getTemplateContext>;
  if (context.templateDraftRequested || context.clarificationAnswer && templateContext) {
    if (!templateContext) throw new HttpError(409, "Select an approved compatible template before drafting.");
    const facts = context.clarificationAnswer?.answer.trim() ? [context.clarificationAnswer.answer.trim()] : Object.entries(templateContext.selection.inputs).filter(([key, value]) => key !== "sources" && value.trim()).map(([, value]) => value.trim());
    const citations = [`${templateContext.selection.templateId} v${templateContext.selection.version}`, templateContext.selection.inputs.sources].filter(Boolean);
    if (!facts.length) {
      const questions = templateContext.definition.requiredInputs.slice(0, 3).map(input => `What verified information is available for: ${input}?`);
      const text = `The selected template needs section-specific facts before a defensible draft can be prepared. ${questions.join(" ")}`;
      return { text, action: { type: "request_clarification", title: `Inputs for ${sectionTitle}`, rationale: "No business facts or execution results have been invented.", payload: { documentId: context.currentDocumentId, sectionId: context.selectedSectionId, clarification: { blocking: true, originalPrompt: prompt, questions, requiredEvidence: templateContext.definition.requiredInputs, status: "waiting_for_answer" } } } };
    }
    const text = "A draft based on your supplied facts is ready for review. Model-free drafting preserves those facts verbatim; it does not claim completion or approval.";
    return { text, action: { type: "replace_section_body", title: `Draft ${sectionTitle} using ${templateContext.selection.templateId}`, rationale: "Review the supplied section facts against the selected template before Apply.", payload: { documentId: context.currentDocumentId, sectionId: context.selectedSectionId, body: facts, documentDraft: facts, citations, status: "AI-generated", previewMode: "replace" } } };
  }
  const sourceMetadata = db ? buildSourceMetadata(db, context) : emptySourceMetadata(context);
  const visualDrafts = buildVisualDrafts(cleanedPrompt, context);
  const clarification = buildDeterministicClarificationRequest(cleanedPrompt, context, sourceMetadata);

  if (clarification) {
    return clarification;
  }

  if (context.clarificationAnswer) {
    return buildClarificationAnswerResult(context, sourceMetadata);
  }

  if (visualDrafts.length) {
    const assistantMessage =
      `I prepared a ${visualDrafts[0].kind === "plantuml" ? "PlantUML" : "diagram"} proposal for ${sectionTitle}. ` +
      "Review it in the visual preview and click Apply to add it to the section.";

    return {
      action: {
        payload: {
          assistantMessage,
          agentSource: sourceMetadata.agentSource,
          citations: sourceMetadata.citations,
          documentDraft: [],
          documentId: context.currentDocumentId,
          documentReady: true,
          documentReadyBlockers: [],
          sectionId: context.selectedSectionId,
          sectionTitle,
          sourceReferences: sourceMetadata.sourceReferences,
          status: "AI-generated" as const,
          targetDocumentId: context.currentDocumentId,
          targetSectionId: context.selectedSectionId,
          visualDrafts,
        },
        rationale: "Review the proposed visual block below. It is not added to the section until you click Apply.",
        title: `Add ${visualDrafts[0].kind === "plantuml" ? "PlantUML" : "diagram"} for ${sectionTitle}`,
        type: "add_section_visuals" as const,
      },
      text: assistantMessage,
    };
  }

  const bddDrafts = buildBddDrafts(cleanedPrompt, context);
  if (bddDrafts.length) {
    const assistantMessage =
      `I prepared ${bddDrafts.length} BDD scenario${bddDrafts.length === 1 ? "" : "s"} for Quality Engineering. ` +
      "Review the Given / When / Then preview, then apply or reject it.";

    return {
      action: {
        payload: {
          assistantMessage,
          agentSource: sourceMetadata.agentSource,
          bddDrafts,
          citations: sourceMetadata.citations,
          documentDraft: [],
          documentId: context.currentDocumentId,
          documentReady: true,
          documentReadyBlockers: [],
          previewMode: "create" as const,
          sectionId: context.selectedSectionId,
          sectionTitle,
          sourceReferences: sourceMetadata.sourceReferences,
          status: "AI-generated" as const,
          targetDocumentId: context.currentDocumentId,
          targetSectionId: context.selectedSectionId,
          targetScenarioId: bddDrafts[0].scenarioId,
          targetTestCaseId: bddDrafts[0].testCaseId,
        },
        rationale: "Review the Given / When / Then scenarios below. They are not added to QA until you click Apply.",
        title: `Create BDD scenarios for ${sectionTitle}`,
        type: "upsert_bdd_test_cases" as const,
      },
      text: assistantMessage,
    };
  }

  const shouldAppend = shouldAppendSelectedSection(cleanedPrompt);
  const shouldReplace = !shouldAppend && shouldReplaceSelectedSection(cleanedPrompt);
  const paragraph = buildDocumentDraftParagraph(buildDraftPrompt(cleanedPrompt, context), stage, sectionTitle);
  const documentDraft = [normalizeProposedSectionText(paragraph, context)];
  const readiness = validateDocumentReadyText(documentDraft, {
    documentId: context.currentDocumentId,
    sectionId: context.selectedSectionId,
    sectionTitle,
  });
  const assistantMessage =
    `I prepared a document-ready draft for ${sectionTitle}. Review it below, then apply or reject it.`;

  return {
    action: {
      payload: markPayloadDocumentReadiness({
        assistantMessage,
        agentSource: sourceMetadata.agentSource,
        body: shouldReplace ? documentDraft : undefined,
        citations: sourceMetadata.citations,
        documentDraft,
        documentId: context.currentDocumentId,
        documentReady: readiness.documentReady,
        documentReadyBlockers: readiness.documentReadyBlockers,
        paragraph: shouldReplace ? undefined : documentDraft.join("\n\n"),
        previewMode: shouldReplace ? ("replace" as const) : ("append" as const),
        sectionId: context.selectedSectionId,
        sectionTitle,
        sourceReferences: sourceMetadata.sourceReferences,
        status: "AI-generated" as const,
        targetDocumentId: context.currentDocumentId,
        targetSectionId: context.selectedSectionId,
      }),
      rationale:
        "Review the generated section text below. It is not written into the document until you click Apply.",
      title: `${shouldReplace ? "Replace" : "Append"} AI draft for ${sectionTitle}`,
      type: shouldReplace ? ("replace_section_body" as const) : ("append_section_paragraph" as const),
    },
    text:
      assistantMessage,
  };
}

function buildSourceMetadata(db: WorkbenchDb, context: ChatContext, options: { includeBmad?: boolean } = {}) {
  const sourceReferences = listReferenceMaterials(db, context.projectId ?? "", {
    documentType: typeof context.summary?.documentType === "string" ? context.summary.documentType : undefined,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
    stage: context.activeStage,
  })
    .filter((reference) => options.includeBmad || reference.source !== "BMad Method")
    .filter((reference) => /^https?:\/\//i.test(reference.url))
    .slice(0, 4);
  return {
    citations: sourceReferences.map((reference) => reference.title),
    sourceReferences,
    ...(context.agentRouting ? { agentSource: stageAgentSourceMetadata(context.agentRouting) } : {}),
    targetDocumentId: context.currentDocumentId,
    targetSectionId: context.selectedSectionId,
  };
}

function emptySourceMetadata(context: ChatContext) {
  return {
    citations: [],
    sourceReferences: [],
    ...(context.agentRouting ? { agentSource: stageAgentSourceMetadata(context.agentRouting) } : {}),
    targetDocumentId: context.currentDocumentId,
    targetSectionId: context.selectedSectionId,
  };
}

function findPromptSectionTarget(prompt: string, context: ChatContext) {
  const normalizedPrompt = normalizeForSectionMatch(prompt);
  if (!normalizedPrompt) {
    return undefined;
  }

  const stageDocuments = Array.isArray(context.summary?.stageDocuments)
    ? (context.summary.stageDocuments as Array<{
        id?: unknown;
        sections?: Array<{ id?: unknown; title?: unknown }>;
      }>)
    : [];
  const candidates = stageDocuments.flatMap((document) =>
    (document.sections ?? []).map((section) => ({
      documentId: typeof document.id === "string" ? document.id : "",
      sectionId: typeof section.id === "string" ? section.id : "",
      title: typeof section.title === "string" ? section.title : "",
    })),
  );

  return candidates
    .filter((candidate) => candidate.documentId && candidate.sectionId && candidate.title)
    .sort((left, right) => right.title.length - left.title.length)
    .find((candidate) => {
      const title = normalizeForSectionMatch(candidate.title);
      if (title.length <= 3 || !normalizedPrompt.includes(title)) {
        return false;
      }
      // Only retarget on a deliberate reference: an authoring verb shortly before
      // the title, or "<title> section". A section title mentioned incidentally
      // ("check the business requirements are covered") must not steal the target.
      const escaped = escapeRegExp(title);
      const deliberateReference = new RegExp(
        `(?:\\b(?:write|draft|rewrite|rephrase|update|edit|revise|fill|complete|populate|work on|switch to|go to|open|focus on)\\b[a-z0-9 ]{0,30}\\b${escaped}\\b)|(?:\\b${escaped} section\\b)`,
      );
      return deliberateReference.test(normalizedPrompt);
    });
}

function normalizeForSectionMatch(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function buildAttachedImageInputs(db: WorkbenchDb, context: ChatContext) {
  const inputs: Array<{ detail: "auto"; image_url: string; type: "input_image" }> = [];

  for (const uploadId of context.attachedUploadIds ?? []) {
    try {
      const upload = getUpload(db, uploadId);
      const mimeType = String(upload.mime_type ?? "");
      if (!mimeType.startsWith("image/")) {
        continue;
      }
      const bytes = await fs.readFile(String(upload.local_path));
      inputs.push({
        detail: "auto",
        image_url: `data:${mimeType};base64,${bytes.toString("base64")}`,
        type: "input_image",
      });
    } catch {
      // Ignore missing attachment records; file search still has indexed documents.
    }
  }

  return inputs;
}

export function normalizeProposedSectionText(text: string, context?: ChatContext) {
  let normalized = text
    .replace(/^#+\s*/gm, "")
    .replace(/```(?:json|markdown|md)?/gi, "")
    .replace(/```/g, "")
    .trim();

  normalized = stripAssistantFollowUpBlocks(normalized);

  const sectionTitle =
    typeof context?.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined;
  const removablePrefixes = [
    "executive summary",
    "draft",
    "proposed text",
    "recommended concise version",
    "recommended version",
    "problem statement",
  ];

  if (sectionTitle) {
    removablePrefixes.unshift(sectionTitle);
    normalized = normalized
      .replace(new RegExp(`^${escapeRegExp(sectionTitle)}\\s*(?:\\r?\\n)+`, "i"), "")
      .trim();
  }

  let changed = true;
  while (changed) {
    const before = normalized;
    for (const prefix of removablePrefixes) {
      normalized = normalized.replace(
        new RegExp(`^${escapeRegExp(prefix)}(?:\\s*\\([^)]*\\))?\\s*[:\\-]\\s*`, "i"),
        "",
      );
    }
    normalized = normalized
      .replace(/^ai\s+propos(?:al|ed)\s+for\s+[^:]+:\s*/i, "")
      .replace(/^proposed\s+[^:()]+(?:\s*\([^)]*\))?\s*[:\-]?\s*/i, "")
      .replace(/^here\s+(?:are|is)\s+[^:\n]+:\s*/i, "")
      .replace(/^as\s+requested[:,]?\s*/i, "")
      .trim();
    changed = before !== normalized;
  }

  return normalized.trim();
}

function splitProposedSectionText(text: string) {
  return text
    .split(/\n{2,}|\n(?=(?:[-*]|\d+[.)])\s+)/)
    .map((paragraph) => paragraph.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}

function shouldReplaceSelectedSection(prompt: string) {
  return /\b(rephrase|rewrite|replace|update|make this|turn this|use this as|create|draft|generate)\b/i.test(prompt);
}

function shouldAppendSelectedSection(prompt: string) {
  return /\b(append|add\s+to|extend|include\s+also|also\s+add|add\s+another|add\s+the\s+following)\b/i.test(prompt);
}

function buildDraftPrompt(prompt: string, context: ChatContext) {
  const pendingText = context.pendingProposal?.text?.trim();
  const sectionBody = Array.isArray(context.summary?.sectionBody)
    ? context.summary.sectionBody.map((item) => String(item)).join(" ").trim()
    : "";

  if (/\b(already\s+added|pending\s+(?:draft|suggestion|proposal)|current\s+(?:draft|suggestion|section)|this\s+(?:draft|suggestion|proposal|section))\b/i.test(prompt)) {
    const source = pendingText || sectionBody;
    if (source) {
      return `${source}\n\nInstruction: ${prompt}`;
    }
  }

  return prompt;
}

function buildVisualDrafts(prompt: string, context: ChatContext) {
  // Only treat the prompt as a visual request when it explicitly asks for one.
  // Domain words like "use case", "flow", "actor", or "sequence" appear routinely
  // in prose-drafting prompts and must not force a diagram proposal.
  if (!/\b(plantuml|puml|mermaid|diagram|flow\s*chart|visuali[sz]e|draw)\b/i.test(prompt)) {
    return [];
  }

  const kind = /\b(plantuml|puml|uml)\b/i.test(prompt) ? ("plantuml" as const) : ("mermaid" as const);
  const sectionTitle = String(context.summary?.sectionTitle ?? "Selected Section");
  const sourceText =
    kind === "plantuml"
      ? buildPlantUmlSource(sectionTitle, prompt)
      : buildMermaidSource(sectionTitle, prompt);

  return normalizeVisualDrafts(
    [
      {
        altText: `${sectionTitle} diagram`,
        kind,
        placement: "after-section" as const,
        sourceText,
        title: `${sectionTitle} ${kind === "plantuml" ? "PlantUML" : "Mermaid"} diagram`,
      },
    ],
    context,
  );
}

function buildBddDrafts(prompt: string, context: ChatContext): BddDraft[] {
  const qaIntent =
    context.activeStage === "quality" ||
    /\b(bdd|given\s*\/\s*when\s*\/\s*then|given when then|gherkin|uat|test\s+scenario|test\s+case)\b/i.test(prompt);
  if (!qaIntent || !/\b(bdd|given|when|then|gherkin|uat|scenario|test\s+case|acceptance)\b/i.test(prompt)) {
    return [];
  }

  const sectionTitle = String(context.summary?.sectionTitle ?? "QA Behaviour");
  const body = Array.isArray(context.summary?.sectionBody)
    ? context.summary.sectionBody.map((item) => String(item)).join(" ").trim()
    : "";
  const source = `${prompt} ${body}`;
  const requirementMatch = source.match(/\b(FR-\d+|REQ-\d+)\b/i);
  const requirementId = requirementMatch?.[1]?.toUpperCase() ?? "FR-BDD";
  const isApi = /\b(api|contract|curl|200|201|400|401|unauthori[sz]ed|validation)\b/i.test(source);
  const isBundle = /\b(bundle|order|purchase|buy|product offering)\b/i.test(source);
  const scenarioTitle = isBundle ? "Bundle purchase behaviour" : `${sectionTitle} behaviour`;

  return normalizeBddDrafts(
    [
      {
        feature: "Quality Engineering behaviour coverage",
        given: isApi
          ? "an approved API contract, environment fixture, authentication state, and linked acceptance criterion are available"
          : "an approved FRS requirement, acceptance criterion, and representative test data are available",
        requirementId,
        rule: `${requirementId} must have executable acceptance behaviour`,
        scenarioTitle,
        tags: ["BDD", "QA", requirementId, isApi ? "API Contract" : "UAT"].filter(Boolean),
        then: isApi
          ? "the actual status, response assertions, evidence, and traceability links match the expected outcome"
          : "the expected customer or operational outcome is observed and evidence is available for QA sign-off",
        when: isApi
          ? "the request is executed against the approved preprod or prod-like endpoint using the selected fixture"
          : "the user or system completes the behaviour through the approved journey",
      },
    ],
    context,
  );
}

function buildPlantUmlSource(sectionTitle: string, prompt: string) {
  if (/\bsequence\b/i.test(prompt)) {
    return [
      "@startuml",
      `title ${sectionTitle} sequence`,
      'participant "Customer" as Customer',
      'participant "Mobile App" as MobileApp',
      'participant "API Gateway" as Gateway',
      'participant "Product Catalog" as Catalog',
      'participant "Order Service" as OrderService',
      'participant "Billing" as Billing',
      'participant "Notification Service" as Notification',
      'participant "ADO Wiki" as Wiki',
      "",
      "Customer -> MobileApp: Select bundle purchase",
      "MobileApp -> Gateway: POST /customerOrders",
      "Gateway -> Catalog: Validate bundle eligibility",
      "Catalog --> Gateway: Eligibility confirmed",
      "Gateway -> OrderService: Create order",
      "OrderService -> Billing: Reserve and charge account",
      "alt payment and fulfilment succeed",
      "  Billing --> OrderService: Charge accepted",
      "  OrderService -> Notification: Send confirmation",
      "  Notification --> Customer: Order confirmation",
      "  OrderService -> Wiki: Record traceability reference",
      "  Gateway --> MobileApp: 201 Created with order reference",
      "else eligibility, payment, or fulfilment fails",
      "  Billing --> OrderService: Failure reason",
      "  OrderService -> Notification: Send failure notification",
      "  Gateway --> MobileApp: 4xx/5xx error with retry guidance",
      "end",
      "MobileApp --> Customer: Display final outcome",
      "@enduml",
    ].join("\n");
  }

  if (/actor|persona|personas/i.test(`${sectionTitle} ${prompt}`)) {
    return [
      "@startuml",
      `title ${sectionTitle}`,
      "left to right direction",
      'actor "Customer" as Customer',
      'actor "Digital Assistant" as Assistant',
      'actor "Functional Analyst" as FA',
      'actor "Operations Lead" as Ops',
      'rectangle "MTN Digital Experience" {',
      '  usecase "Discover relevant offer" as UC1',
      '  usecase "Validate eligibility and consent" as UC2',
      '  usecase "Complete bundle purchase" as UC3',
      '  usecase "Raise or resolve support need" as UC4',
      "}",
      "Customer --> UC1",
      "Customer --> UC2",
      "Customer --> UC3",
      "Customer --> UC4",
      "Assistant --> UC1 : recommends",
      "Assistant --> UC2 : checks context",
      "FA --> UC2 : defines rules",
      "Ops --> UC4 : monitors outcome",
      "@enduml",
    ].join("\n");
  }

  return [
    "@startuml",
    `title ${sectionTitle}`,
    "start",
    ":Capture business input;",
    ":Map to eTOM process;",
    ":Identify SID information concepts;",
    ":Link acceptance criteria and API evidence;",
    ":Prepare for approval gate;",
    "stop",
    "@enduml",
  ].join("\n");
}

function buildMermaidSource(sectionTitle: string, prompt: string) {
  if (/actor|persona|personas/i.test(`${sectionTitle} ${prompt}`)) {
    return [
      "flowchart LR",
      '  Customer["Customer"] --> Discover["Discover relevant offer"]',
      '  Customer --> Eligibility["Validate eligibility and consent"]',
      '  Customer --> Purchase["Complete bundle purchase"]',
      '  Assistant["Digital Assistant"] --> Discover',
      '  Assistant --> Eligibility',
      '  FA["Functional Analyst"] --> Eligibility',
      '  Ops["Operations Lead"] --> Support["Raise or resolve support need"]',
    ].join("\n");
  }

  return [
    "flowchart TD",
    '  Input["Business input"] --> ETOM["eTOM process mapping"]',
    '  ETOM --> SID["SID information concepts"]',
    '  SID --> API["API evidence"]',
    '  API --> Gate["Approval gate"]',
  ].join("\n");
}

export function buildSystemPrompt(context: ChatContext) {
  const opco = context.opco ?? DEFAULT_OPCO;
  const lines = [
    "You are the assistant inside an MTN requirements-to-architecture workbench.",
    `The only supported OpCo in this workbench is MTN ${DEFAULT_OPCO}.`,
    `Always treat the current OpCo as MTN ${opco}. If the user omits the OpCo, assume MTN ${opco}.`,
    `If the user asks for another OpCo, say this workbench is currently configured for MTN ${DEFAULT_OPCO} only, then continue only if the request can be handled for MTN ${DEFAULT_OPCO}.`,
    "You support Standards Setup, Business Requirements, High-Level Architecture, and Quality Engineering workflows, but only the active stage is in scope.",
    "When read-only tools are available (list_stage_outline, read_section, search_references, read_qa_summary, get_traceability, list_standards_documents, check_brs_completeness, check_brs_frs_coverage, validate_document_draft), call them to ground your answer in real workbench content before drafting. After any tool use, still return only the required JSON answer described below.",
    "Organization architecture standards (templates, patterns, uploaded standards decks) are available via list_standards_documents and through file search. When a standard applies to what you are drafting, follow it and cite its title in citations.",
    "When a pinned managed template is supplied below, use that exact local definition and version as authoring guidance, not as business evidence. contentSections, authoringGuidance and completionChecks must NEVER be pasted into documentDraft. Resolve facts from the supplied inputs and verified project evidence; ask focused clarifications for missing facts. Do not insert {{placeholders}}, authoring instructions or invented business facts, test execution results, signatures, risk acceptance or sign-off. QA templates guide test design only; use existing BDD proposal actions for test cases. Only draft the selected section. Applying is separate from approving or publishing.",
    `Pinned managed template and supplied inputs: ${JSON.stringify(context.summary?.templateContext ?? null)}`,
    "When the user message contains METHOD-GOVERNED-SOURCE, use the named BMAD or OpenSpec workflow only as governed method guidance. Draft proposals must cite the selected method, but must never approve, publish, close QA sign-off, apply architecture decisions, or claim an action was applied.",
    "BRS coaching loop: when working on BRS content, call check_brs_completeness. If critical gaps exist (for example a missing definition of success or unmeasurable objectives), put specific clarifying questions for the BRS owner in assistantMessage — never invent missing business facts. Still provide the requested draft for what is known.",
    "FRS coverage loop: when drafting or updating FRS content, call check_brs_frs_coverage first. Every BR-ID must be covered by at least one functional requirement that cites it. If the user cannot or will not cover a BR item, state in assistantMessage that it remains uncovered and will be highlighted red in the workbench as a business descoping candidate.",
    "Clarification loop: when critical required inputs or evidence are missing and a defensible proposal cannot be drafted, set requiresAnswerBeforeProposal to true, put direct questions in clarifyingQuestions, and leave documentDraft, visualDrafts, and bddDrafts empty. When gaps are non-critical, set requiresAnswerBeforeProposal to false, include questions in assistantMessage, and draft only what is defensible.",
    "Cross-document memory: Stage interview progress may include reusedAnswers and effective* fields drawn from sibling sections and from earlier documents in this project (BRS grounds FRS, HLA, and QA). Treat reused source/context answers as grounding evidence and never re-ask a source/context question the owner already answered anywhere in the project; still ask for genuinely section-specific outcomes when missing.",
    "Before returning a non-empty documentDraft, call validate_document_draft with the draft paragraphs and revise until documentReady is true. Do not return a draft with unresolved blockers.",
    "Set citations to the titles of the reference materials and sections you actually consulted. Set confidence between 0 and 1: how well the draft is grounded in tool results (0.9+ only when every claim traces to a consulted source; 0.5 or lower when you had to guess).",
    "Return JSON only with this shape: {\"assistantMessage\":\"chat-only response\",\"documentDraft\":[\"document-ready paragraph\"],\"sectionDrafts\":[{\"sectionId\":\"outline section id\",\"paragraphs\":[\"document-ready paragraph\"]}],\"visualDrafts\":[{\"kind\":\"plantuml|mermaid\",\"title\":\"...\",\"altText\":\"...\",\"placement\":\"after-section\",\"sourceText\":\"...\"}],\"bddDrafts\":[{\"feature\":\"...\",\"rule\":\"...\",\"scenarioTitle\":\"...\",\"requirementId\":\"FR-001\",\"given\":\"...\",\"when\":\"...\",\"then\":\"...\",\"tags\":[\"BDD\",\"QA\"]}],\"clarifyingQuestions\":[\"question\"],\"requiresAnswerBeforeProposal\":false,\"citations\":[\"consulted source title\"],\"confidence\":0.8}. Every field is required; use \"\" or [] when empty. Do not wrap the JSON in markdown.",
    "Use sectionDrafts (and leave documentDraft empty) when the user asks to populate multiple sections or the whole document, or when a source document clearly grounds several sections at once. Each sectionDrafts entry must use a section id from the stage documents listed below and contain document-ready paragraphs for that section only. Each entry becomes its own governed proposal behind human Apply. For a single-section draft, keep using documentDraft.",
    "assistantMessage may be conversational and may suggest next steps. documentDraft must be publication-ready section text only.",
    "If the user asks a question or requests a review, assessment, or status check rather than document content, put the complete answer in assistantMessage and return documentDraft, visualDrafts, and bddDrafts all empty — no proposal card will be created for advice-only answers. Never put guidance, checklists of missing information, or instructions to the document owner into documentDraft.",
    "documentDraft must not include offers, questions, 'If you want', 'I can', headings, duplicate section titles, alternatives, or AI/meta commentary.",
    "If the user asks for alternatives, put alternatives in assistantMessage and put one recommended final version in documentDraft.",
    "If the user asks for a PlantUML, Mermaid, sequence, flow, actor, or persona diagram, include it in visualDrafts and do not put diagram source into documentDraft unless the user explicitly asks for source text as prose.",
    "If the active stage is Quality Engineering and the user asks for BDD, UAT, behaviour, scenarios, test cases, API cases, or Given/When/Then, include bddDrafts. Keep BDD structured in bddDrafts, not documentDraft.",
    "bddDrafts scenarioTitle must be a short behaviour name only (e.g. \"Balance enquiry — happy path\"). Never prefix it with \"BDD\", \"TC\", or the requirement id — requirementId is a separate field and is shown as a chip in the UI.",
    "If the user asks to update, edit, rewrite, or append an already-added suggestion, use the pending proposal and current section body as the source material.",
    "Do not claim that a document was updated; proposed actions require human Apply.",
    "Stage context boundary: answer only from the active stage documents listed below. Uploaded sources may contain other stage material; ignore anything outside the active stage unless the user explicitly asks to compare stages.",
    "When the active stage is Business Requirements, keep the working context to BRS, FRS, and API Contract evidence. Do not use Standards Setup, High-Level Architecture, or Quality Engineering content as the basis for the answer.",
    "When the active stage is Quality Engineering, keep the working context to QA strategy, requirement coverage, test cases, test data, execution evidence, defects, UAT, and ADO Test Plans.",
    `Current role: ${context.currentRole ?? context.role ?? "Functional Analyst"}.`,
    `Current OpCo: MTN ${opco}.`,
    `Current stage: ${context.activeStage}.`,
    `Stage workspace: ${String(context.summary?.stageTitle ?? context.activeStage)}.`,
    `Stage document types in scope: ${JSON.stringify(context.summary?.stageDocumentTypes ?? [])}.`,
    `Current document: ${String(context.summary?.documentTitle ?? context.currentDocumentId ?? "unknown")}.`,
    `Selected section: ${String(context.summary?.sectionTitle ?? context.selectedSectionId ?? "unknown")}.`,
    `ADO project reference: ${context.adoProjectReference ?? "not linked"}.`,
    `Section status: ${String(context.summary?.sectionStatus ?? "unknown")}.`,
    `Section body: ${JSON.stringify(context.summary?.sectionBody ?? [])}`,
    `Stage interview progress: ${JSON.stringify(context.interviewProgress ?? context.summary?.interviewProgress ?? {})}`,
    `Attached source document evidence: ${JSON.stringify(context.summary?.attachedDocumentEvidence ?? [])}`,
    `Pending proposal: ${JSON.stringify(context.pendingProposal ?? {})}`,
    `Pending section draft awaiting human review: ${JSON.stringify(context.pendingSectionDraft ?? null)}`,
    "If a pending section draft exists for the selected section, do not ask clarifying questions again — tell the owner to apply or reject that draft (or say what you would change in it). Never restart the question round for work that is only waiting on review.",
    `Answered clarification: ${JSON.stringify(context.clarificationAnswer ?? {})}`,
    `Stage documents in scope: ${JSON.stringify(context.summary?.stageDocuments ?? [])}`,
  ];
  if (context.agentRouting && context.agentSkill) {
    lines.push(
      `Supervisor routing: ${JSON.stringify(context.agentRouting)}.`,
      "Stage skill profile:",
      formatStageSkillForPrompt(context.agentSkill),
    );
  }
  return lines.join("\n");
}

function buildDocumentDraftParagraph(prompt: string, stage: string, sectionTitle: string) {
  const sourceIntent = prompt
    .replace(/\?/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^please\s+/i, "")
    .replace(/^(?:draft|create|generate|rewrite|rephrase|update|make|turn)\s+(?:this\s+as\s+|this\s+into\s+|the\s+)?/i, "");
  if (stage === "standards") {
    return `The ${sectionTitle.toLowerCase()} content defines the reusable rule or pattern for ${sourceIntent}. It identifies the governance gate, mandatory evidence, ownership, and downstream usage so later BRS, FRS, and HLA work can apply the standard consistently.`;
  }

  if (stage === "hla") {
    return `The ${sectionTitle.toLowerCase()} content describes the architecture impact of ${sourceIntent}. It identifies the affected architecture view, the baseline or target state, the transition consideration, and the decision evidence required for architecture approval.`;
  }

  if (stage === "quality") {
    return `The ${sectionTitle.toLowerCase()} content defines the quality assurance response for ${sourceIntent}. It links requirements and acceptance criteria to test scenarios, test cases, test data, API evidence, defect handling, UAT evidence, and the QA sign-off gate.`;
  }

  if (/problem|opportunity/i.test(sectionTitle)) {
    const problemStatement =
      sourceIntent.length > 30 && !/problem\s*\/\s*opportunity/i.test(sourceIntent)
        ? `${sourceIntent.charAt(0).toUpperCase()}${sourceIntent.slice(1)}`
        : "Customers currently experience fragmented digital journeys and inconsistent support outcomes across channels";
    return `${problemStatement}. The current state creates avoidable journey friction, inconsistent customer handling, and weak traceability between business intent, information concepts, API evidence, and FRS acceptance criteria.`;
  }

  if (/executive summary/i.test(sectionTitle)) {
    return `The initiative strengthens digital customer self-service by aligning business journeys, SID-referenced information concepts, API contract evidence, and approval controls before architecture elaboration. It reduces manual handling and improves readiness for FRS sign-off by making business outcomes, process alignment, risks, and success measures traceable from the BRS through architecture governance.`;
  }

    return `The ${sectionTitle.toLowerCase()} content captures ${sourceIntent}. It links the requirement to the relevant eTOM process area, SID information concepts, acceptance criteria, API contract evidence, and approval gate needed before FRS sign-off.`;
}

function parseModelDraftOutput(text: string): {
  assistantMessage: string;
  bddDrafts: unknown[];
  documentDraft: string[];
  visualDrafts: unknown[];
} {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    const parsed = JSON.parse(trimmed) as {
      assistantMessage?: unknown;
      bddDrafts?: unknown;
      documentDraft?: unknown;
      visualDrafts?: unknown;
    };
    const documentDraft = Array.isArray(parsed.documentDraft)
      ? parsed.documentDraft.map((item) => String(item ?? "").trim()).filter(Boolean)
      : typeof parsed.documentDraft === "string"
        ? [parsed.documentDraft.trim()].filter(Boolean)
        : [];
    return {
      assistantMessage:
        typeof parsed.assistantMessage === "string" ? parsed.assistantMessage.trim() : "",
      bddDrafts: Array.isArray(parsed.bddDrafts) ? parsed.bddDrafts : [],
      documentDraft,
      visualDrafts: Array.isArray(parsed.visualDrafts) ? parsed.visualDrafts : [],
    };
  } catch {
    return { assistantMessage: "", bddDrafts: [], documentDraft: [], visualDrafts: [] };
  }
}

function normalizeVisualDrafts(rawDrafts: unknown[], context: ChatContext): SectionVisualDraft[] {
  return rawDrafts
    .map((raw) => {
      if (!raw || typeof raw !== "object") {
        return undefined;
      }
      const draft = raw as Record<string, unknown>;
      const kind = draft.kind === "plantuml" || draft.kind === "mermaid" || draft.kind === "image" ? draft.kind : undefined;
      if (!kind) {
        return undefined;
      }
      const sourceText = typeof draft.sourceText === "string" ? draft.sourceText.trim() : "";
      const normalizedSource =
        kind === "plantuml" && sourceText && !/@startuml/i.test(sourceText)
          ? `@startuml\n${sourceText}\n@enduml`
          : sourceText;
      if (kind !== "image" && !normalizedSource) {
        return undefined;
      }
      const sectionTitle = String(context.summary?.sectionTitle ?? "Section");
      return {
        altText: typeof draft.altText === "string" ? draft.altText : `${sectionTitle} diagram`,
        kind,
        paragraphIndex: Number.isFinite(draft.paragraphIndex) ? Number(draft.paragraphIndex) : undefined,
        placement:
          draft.placement === "before-section" || draft.placement === "after-paragraph"
            ? draft.placement
            : "after-section",
        sourceText: normalizedSource,
        title:
          typeof draft.title === "string" && draft.title.trim()
            ? draft.title.trim()
            : `${sectionTitle} ${kind === "plantuml" ? "PlantUML" : kind === "mermaid" ? "Mermaid" : "image"}`,
        uploadId: typeof draft.uploadId === "string" ? draft.uploadId : undefined,
      };
    })
    .filter(Boolean) as SectionVisualDraft[];
}

function normalizeBddDrafts(rawDrafts: unknown[], context: ChatContext): BddDraft[] {
  return rawDrafts
    .map((raw) => {
      if (!raw || typeof raw !== "object") {
        return undefined;
      }
      const draft = raw as Record<string, unknown>;
      const sectionTitle = String(context.summary?.sectionTitle ?? "QA Behaviour");
      const requirementId =
        typeof draft.requirementId === "string" && draft.requirementId.trim()
          ? draft.requirementId.trim().toUpperCase()
          : "FR-BDD";
      const scenarioTitle =
        typeof draft.scenarioTitle === "string" && draft.scenarioTitle.trim()
          ? draft.scenarioTitle.trim()
          : `${sectionTitle} behaviour`;
      const given = cleanBddClause(draft.given, "given");
      const when = cleanBddClause(draft.when, "when");
      const then = cleanBddClause(draft.then, "then");
      if (!given || !when || !then) {
        return undefined;
      }
      const tags = Array.isArray(draft.tags)
        ? draft.tags.map((tag) => String(tag ?? "").trim().replace(/^@+/, "")).filter(Boolean)
        : [];
      return {
        feature:
          typeof draft.feature === "string" && draft.feature.trim()
            ? draft.feature.trim()
            : "Quality Engineering behaviour coverage",
        given,
        requirementId,
        rule:
          typeof draft.rule === "string" && draft.rule.trim()
            ? draft.rule.trim()
            : `${requirementId} acceptance criteria`,
        scenarioId: typeof draft.scenarioId === "string" ? draft.scenarioId.trim() : undefined,
        scenarioTitle,
        tags: Array.from(new Set([...tags, "BDD", "QA", requirementId])),
        testCaseId: typeof draft.testCaseId === "string" ? draft.testCaseId.trim() : undefined,
        then,
        when,
      };
    })
    .filter(Boolean) as BddDraft[];
}

function cleanBddClause(value: unknown, keyword: "given" | "when" | "then") {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .trim()
    .replace(new RegExp(`^${keyword}\\s+`, "i"), "")
    .replace(/\s+/g, " ")
    .replace(/\.$/, "")
    .trim();
}

function selectDocumentDraftText(rawText: string, fallbackDraft: string, context: ChatContext) {
  const cleaned = stripAssistantFollowUpBlocks(rawText.trim());
  const recommended = cleaned.match(
    /(?:recommended\s+(?:concise\s+)?version(?:\s+for\s+[^:]+)?|recommended\s+final\s+version)\s*:\s*([\s\S]+)$/i,
  );

  if (recommended?.[1]?.trim()) {
    return recommended[1].trim();
  }

  const numberedLines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\d+[.)]\s+/.test(line));

  if (numberedLines.length > 1 && !isListFriendlySection(context)) {
    return numberedLines[0].replace(/^\d+[.)]\s+/, "");
  }

  return cleaned || fallbackDraft;
}

function stripAssistantFollowUpBlocks(text: string) {
  const lines = text.split(/\r?\n/);
  const retained: string[] = [];

  for (const line of lines) {
    if (/^\s*(if\s+you\s+want|i\s+can|would\s+you\s+like|which\s+do\s+you\s+prefer|let\s+me\s+know)\b/i.test(line)) {
      break;
    }
    retained.push(line);
  }

  return retained.join("\n").trim();
}

function isListFriendlySection(context: ChatContext) {
  const sectionTitle = String(context.summary?.sectionTitle ?? "").toLowerCase();
  return /\b(requirements?|mapping|rules?|risks?|dependencies|criteria|use cases?|stakeholders|adrs?)\b/.test(sectionTitle);
}

function getFallbackDraftText(fallback: Awaited<ReturnType<typeof buildDeterministicAssistantResult>>) {
  return (
    fallback.action.payload.documentDraft?.join("\n\n") ||
    fallback.action.payload.body?.join("\n\n") ||
    fallback.action.payload.paragraph ||
    fallback.text
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function streamText(text: string, onDelta: (delta: string) => void) {
  const chunks = text.match(/.{1,96}(\s|$)/g) ?? [text];
  let sent = "";

  for (const chunk of chunks) {
    sent += chunk;
    onDelta(chunk);
    await new Promise((resolve) => setTimeout(resolve, 8));
  }

  return sent;
}
