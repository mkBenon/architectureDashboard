import OpenAI from "openai";
import { maybeAutoApplyAgentAction } from "./agent/autoapply.js";
import { runAgentLoop, type AgentToolEvent } from "./agent/loop.js";
import { clampConfidence, isAdviceOnlyAnswer, parseAssistantAnswer } from "./agent/schema.js";
import { evaluateAgentActionPolicy, getAutonomyLevel } from "./agent/policy.js";
import { DEFAULT_OPCO } from "./types.js";
import {
  buildChatContext,
  completeAgentRun,
  createAgentRun,
  GLOBAL_STANDARDS_SCOPE_ID,
  getChatSession,
  getProject,
  getUpload,
  insertChatMessage,
  insertProposedAction,
  listReferenceMaterials,
  recordAgentStep,
  type WorkbenchDb,
} from "./db.js";
import fs from "node:fs/promises";
import {
  markPayloadDocumentReadiness,
  validateDocumentReadyText,
} from "./document-readiness.js";
import type { BddDraft, ChatContext, ProposedAction, ProposedActionPayload, SectionStatus, SectionVisualDraft } from "./types.js";
import { extractBmadSourceFromPrompt, stripBmadPromptMetadata } from "../src/bmadCatalog.js";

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

  insertChatMessage(db, {
    attachments: context.attachedUploadIds ?? [],
    role: "user",
    sessionId,
    text: prompt,
  });

  const promptScopedContext = retargetChatContextForPrompt(db, prompt, chatContext);
  const run = createAgentRun(db, { projectId, prompt, sessionId });
  const onStep = (event: AgentToolEvent) => {
    const recorded = recordAgentStep(db, run.id, {
      detail: event.detail,
      kind: "tool",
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
  const { action: actionDraft, source, text } = await streamAssistantGeneration(
    db,
    prompt,
    promptScopedContext,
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
    source,
    status: source === "model" ? "completed" : "fallback",
  });
  if (actionDraft) {
    const action = insertProposedAction(db, {
      messageId: assistantMessage.id,
      payload: actionDraft.payload,
      projectId,
      rationale: actionDraft.rationale,
      sessionId,
      title: actionDraft.title,
      type: actionDraft.type,
    });
    const autoApplied = maybeAutoApplyAgentAction(
      db,
      action,
      chatContext.currentRole ?? chatContext.role,
    );
    callbacks.onAction(autoApplied ? autoApplied.action : action);
  }
  callbacks.onDone({ messageId: assistantMessage.id, source, text });
}

async function streamAssistantGeneration(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
  onDelta: (delta: string) => void,
  onStep?: (event: AgentToolEvent) => void,
): Promise<{
  action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  source: AssistantSource;
  text: string;
}> {
  const hasBmadSource = Boolean(extractBmadSourceFromPrompt(prompt));
  const fallback = withBmadSource(buildDeterministicAssistantResult(prompt, context, db), prompt, context);
  const sourceMetadata = buildSourceMetadata(db, context, { includeBmad: hasBmadSource });

  if (!process.env.OPENAI_API_KEY) {
    await streamText(fallback.text, onDelta);
    return { action: fallback.action, source: "fallback", text: fallback.text };
  }

  try {
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      maxRetries: 0,
      timeout: Number(process.env.OPENAI_CHAT_TIMEOUT_MS ?? 45000),
    });
    const model = process.env.OPENAI_MODEL || "gpt-5-mini";
    const imageInputs = await buildAttachedImageInputs(db, context);
    const { outputText } = await runAgentLoop(
      db,
      {
        client,
        context,
        imageInputs,
        model,
        prompt,
        systemPrompt: buildSystemPrompt(context),
        vectorStoreIds: collectVectorStoreIds(db, context.projectId),
      },
      {
        onDelta,
        onToolEvent: (event) => {
          console.log(`[agent.tool] ${event.name} ${event.ok ? "ok" : "error"}`);
          onStep?.(event);
        },
      },
    );

    const result = finalizeModelResult((outputText || fallback.text).trim(), fallback, sourceMetadata, context);
    return { action: result.action, source: "model", text: result.text };
  } catch (error) {
    console.error("Assistant agent loop failed; using deterministic fallback.", error);
    await streamText(fallback.text, onDelta);
    return { action: fallback.action, source: "fallback", text: fallback.text };
  }
}

export async function generateAssistantText(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
): Promise<{
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
}> {
  const hasBmadSource = Boolean(extractBmadSourceFromPrompt(prompt));
  const fallback = withBmadSource(buildDeterministicAssistantResult(prompt, context, db), prompt, context);
  const sourceMetadata = buildSourceMetadata(db, context, { includeBmad: hasBmadSource });

  if (!process.env.OPENAI_API_KEY) {
    return fallback;
  }

  const vectorStoreIds = collectVectorStoreIds(db, context.projectId);
  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    maxRetries: 0,
    timeout: Number(process.env.OPENAI_CHAT_TIMEOUT_MS ?? 45000),
  });
  const model = process.env.OPENAI_MODEL || "gpt-5-mini";

  try {
    const response = await client.responses.create({
      input: [
        {
          content: [
            {
              text: buildSystemPrompt(context),
              type: "input_text",
            },
          ],
          role: "system",
        },
        {
          content: [
            {
              text: prompt,
              type: "input_text",
            },
            ...(await buildAttachedImageInputs(db, context)),
          ],
          role: "user",
        },
      ],
      model,
      tools: vectorStoreIds.length
        ? [
            {
              type: "file_search",
              vector_store_ids: vectorStoreIds,
            },
          ]
        : undefined,
    });

    const outputText =
      "output_text" in response && typeof response.output_text === "string"
        ? response.output_text
        : fallback.text;
    const result = finalizeModelResult(outputText, fallback, sourceMetadata, context);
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
): {
  action?: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
} {
  const structured = parseAssistantAnswer(outputText);

  // Advice/coaching turns (reviews, questions, assessments) carry their whole
  // answer in assistantMessage. No proposal is created — guidance is not
  // document content and must never be appliable.
  if (structured && isAdviceOnlyAnswer(structured)) {
    return { text: structured.assistantMessage.trim() || fallback.text };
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
    parsedOutput.assistantMessage ||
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
    payload.citations = uniqueStrings([...(payload.citations ?? []), "BMad Method"]);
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
          payload.bmadSource ? " BMAD guidance remains a governed proposal until a human applies it." : ""
        }`,
    },
    text: assistantMessage,
  };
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
    citations: uniqueStrings([...(result.action.payload.citations ?? []), "BMad Method"]),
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
      rationale: `${result.action.rationale} BMAD guidance remains a governed proposal until a human applies it.`,
    },
  };
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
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
  const sourceMetadata = db ? buildSourceMetadata(db, context) : emptySourceMetadata(context);
  const visualDrafts = buildVisualDrafts(cleanedPrompt, context);

  if (visualDrafts.length) {
    const assistantMessage =
      `I prepared a ${visualDrafts[0].kind === "plantuml" ? "PlantUML" : "diagram"} proposal for ${sectionTitle}. ` +
      "Review it in the visual preview and click Apply to add it to the section.";

    return {
      action: {
        payload: {
          assistantMessage,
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
    .slice(0, 4);
  return {
    citations: sourceReferences.map((reference) => reference.title),
    sourceReferences,
    targetDocumentId: context.currentDocumentId,
    targetSectionId: context.selectedSectionId,
  };
}

function emptySourceMetadata(context: ChatContext) {
  return {
    citations: [],
    sourceReferences: [],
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
  return [
    "You are the assistant inside an MTN requirements-to-architecture workbench.",
    `The only supported OpCo in this workbench is MTN ${DEFAULT_OPCO}.`,
    `Always treat the current OpCo as MTN ${opco}. If the user omits the OpCo, assume MTN ${opco}.`,
    `If the user asks for another OpCo, say this workbench is currently configured for MTN ${DEFAULT_OPCO} only, then continue only if the request can be handled for MTN ${DEFAULT_OPCO}.`,
    "You support Standards Setup, Business Requirements, High-Level Architecture, and Quality Engineering workflows, but only the active stage is in scope.",
    "When read-only tools are available (list_stage_outline, read_section, search_references, read_qa_summary, get_traceability, list_standards_documents, check_brs_completeness, check_brs_frs_coverage, validate_document_draft), call them to ground your answer in real workbench content before drafting. After any tool use, still return only the required JSON answer described below.",
    "Organization architecture standards (templates, patterns, uploaded standards decks) are available via list_standards_documents and through file search. When a standard applies to what you are drafting, follow it and cite its title in citations.",
    "When the user message contains BMAD-GOVERNED-SOURCE, use BMAD only as governed method guidance. Draft proposals may cite BMad Method when used, but must never approve, publish, close QA sign-off, or claim an action was applied.",
    "BRS coaching loop: when working on BRS content, call check_brs_completeness. If critical gaps exist (for example a missing definition of success or unmeasurable objectives), put specific clarifying questions for the BRS owner in assistantMessage — never invent missing business facts. Still provide the requested draft for what is known.",
    "FRS coverage loop: when drafting or updating FRS content, call check_brs_frs_coverage first. Every BR-ID must be covered by at least one functional requirement that cites it. If the user cannot or will not cover a BR item, state in assistantMessage that it remains uncovered and will be highlighted red in the workbench as a business descoping candidate.",
    "Before returning a non-empty documentDraft, call validate_document_draft with the draft paragraphs and revise until documentReady is true. Do not return a draft with unresolved blockers.",
    "Set citations to the titles of the reference materials and sections you actually consulted. Set confidence between 0 and 1: how well the draft is grounded in tool results (0.9+ only when every claim traces to a consulted source; 0.5 or lower when you had to guess).",
    "Return JSON only with this shape: {\"assistantMessage\":\"chat-only response\",\"documentDraft\":[\"document-ready paragraph\"],\"visualDrafts\":[{\"kind\":\"plantuml|mermaid\",\"title\":\"...\",\"altText\":\"...\",\"placement\":\"after-section\",\"sourceText\":\"...\"}],\"bddDrafts\":[{\"feature\":\"...\",\"rule\":\"...\",\"scenarioTitle\":\"...\",\"requirementId\":\"FR-001\",\"given\":\"...\",\"when\":\"...\",\"then\":\"...\",\"tags\":[\"BDD\",\"QA\"]}],\"citations\":[\"consulted source title\"],\"confidence\":0.8}. Every field is required; use \"\" or [] when empty. Do not wrap the JSON in markdown.",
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
    `Pending proposal: ${JSON.stringify(context.pendingProposal ?? {})}`,
    `Stage documents in scope: ${JSON.stringify(context.summary?.stageDocuments ?? [])}`,
  ].join("\n");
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
