import OpenAI from "openai";
import { DEFAULT_OPCO } from "./types.js";
import {
  buildChatContext,
  getChatSession,
  getProject,
  getUpload,
  insertChatMessage,
  insertProposedAction,
  listReferenceMaterials,
  type WorkbenchDb,
} from "./db.js";
import fs from "node:fs/promises";
import {
  markPayloadDocumentReadiness,
  validateDocumentReadyText,
} from "./document-readiness.js";
import type { BddDraft, ChatContext, ProposedAction, ProposedActionPayload, SectionVisualDraft } from "./types.js";

export type AssistantSource = "model" | "fallback";

type StreamCallbacks = {
  onAction: (action: ProposedAction) => void;
  onDelta: (delta: string) => void;
  onDone: (payload: { messageId: string; source: AssistantSource; text: string }) => void;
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
  const { action: actionDraft, source, text } = await streamAssistantGeneration(
    db,
    prompt,
    promptScopedContext,
    callbacks.onDelta,
  );
  const assistantMessage = insertChatMessage(db, {
    role: "assistant",
    sessionId,
    text,
  });
  const action = insertProposedAction(db, {
    messageId: assistantMessage.id,
    payload: actionDraft.payload,
    projectId,
    rationale: actionDraft.rationale,
    sessionId,
    title: actionDraft.title,
    type: actionDraft.type,
  });
  callbacks.onAction(action);
  callbacks.onDone({ messageId: assistantMessage.id, source, text });
}

async function streamAssistantGeneration(
  db: WorkbenchDb,
  prompt: string,
  context: ChatContext,
  onDelta: (delta: string) => void,
): Promise<{
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  source: AssistantSource;
  text: string;
}> {
  const fallback = buildDeterministicAssistantResult(prompt, context, db);
  const sourceMetadata = buildSourceMetadata(db, context);

  if (!process.env.OPENAI_API_KEY) {
    await streamText(fallback.text, onDelta);
    return { action: fallback.action, source: "fallback", text: fallback.text };
  }

  try {
    const project = getProject(db, context.projectId);
    const vectorStoreId =
      typeof project.openai_vector_store_id === "string" ? project.openai_vector_store_id : undefined;
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      maxRetries: 0,
      timeout: Number(process.env.OPENAI_CHAT_TIMEOUT_MS ?? 45000),
    });
    const model = process.env.OPENAI_MODEL || "gpt-5-mini";
    const imageInputs = await buildAttachedImageInputs(db, context);
    const stream = await client.responses.stream({
      input: [
        {
          content: [{ text: buildSystemPrompt(context), type: "input_text" }],
          role: "system",
        },
        {
          content: [{ text: prompt, type: "input_text" }, ...imageInputs],
          role: "user",
        },
      ],
      model,
      tools: vectorStoreId
        ? [
            {
              type: "file_search",
              vector_store_ids: [vectorStoreId],
            },
          ]
        : undefined,
    });

    const streamer = new AssistantMessageStreamer(onDelta);
    let raw = "";
    for await (const event of stream) {
      const candidate = event as { delta?: unknown; type?: unknown };
      if (candidate.type === "response.output_text.delta" && typeof candidate.delta === "string") {
        raw += candidate.delta;
        streamer.push(candidate.delta);
      }
    }

    let outputText = raw;
    try {
      const finalResponse = (await stream.finalResponse()) as { output_text?: unknown };
      if (typeof finalResponse.output_text === "string" && finalResponse.output_text) {
        outputText = finalResponse.output_text;
      }
    } catch {
      // Keep the accumulated streamed text if the final response is unavailable.
    }

    const result = finalizeModelResult((outputText || fallback.text).trim(), fallback, sourceMetadata, context);
    streamer.finish(result.text);
    return { action: result.action, source: "model", text: result.text };
  } catch (error) {
    console.error("Assistant model streaming failed; using deterministic fallback.", error);
    await streamText(fallback.text, onDelta);
    return { action: fallback.action, source: "fallback", text: fallback.text };
  }
}

class AssistantMessageStreamer {
  private buffer = "";
  private cursor = 0;
  private started = false;
  private finished = false;
  private escaped = false;
  private emittedAny = false;

  constructor(private readonly onDelta: (delta: string) => void) {}

  push(chunk: string) {
    if (this.finished) {
      return;
    }
    this.buffer += chunk;

    if (!this.started) {
      const keyIndex = this.buffer.indexOf('"assistantMessage"');
      if (keyIndex === -1) {
        return;
      }
      const colonIndex = this.buffer.indexOf(":", keyIndex + '"assistantMessage"'.length);
      if (colonIndex === -1) {
        return;
      }
      const quoteIndex = this.buffer.indexOf('"', colonIndex + 1);
      if (quoteIndex === -1) {
        return;
      }
      this.started = true;
      this.cursor = quoteIndex + 1;
    }

    let out = "";
    while (this.cursor < this.buffer.length) {
      const ch = this.buffer[this.cursor];
      this.cursor += 1;
      if (this.escaped) {
        out += unescapeJsonChar(ch);
        this.escaped = false;
        continue;
      }
      if (ch === "\\") {
        this.escaped = true;
        continue;
      }
      if (ch === '"') {
        this.finished = true;
        break;
      }
      out += ch;
    }

    if (out) {
      this.emittedAny = true;
      this.onDelta(out);
    }
  }

  finish(finalText: string) {
    if (!this.emittedAny && finalText) {
      this.onDelta(finalText);
      this.emittedAny = true;
    }
    this.finished = true;
  }
}

function unescapeJsonChar(ch: string) {
  switch (ch) {
    case "n":
      return "\n";
    case "t":
      return "\t";
    case "r":
      return "\r";
    case "b":
      return "\b";
    case "f":
      return "\f";
    case '"':
      return '"';
    case "\\":
      return "\\";
    case "/":
      return "/";
    default:
      return ch;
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
  const fallback = buildDeterministicAssistantResult(prompt, context, db);
  const sourceMetadata = buildSourceMetadata(db, context);

  if (!process.env.OPENAI_API_KEY) {
    return fallback;
  }

  const project = getProject(db, context.projectId);
  const vectorStoreId =
    typeof project.openai_vector_store_id === "string" ? project.openai_vector_store_id : undefined;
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
      tools: vectorStoreId
        ? [
            {
              type: "file_search",
              vector_store_ids: [vectorStoreId],
            },
          ]
        : undefined,
    });

    const outputText =
      "output_text" in response && typeof response.output_text === "string"
        ? response.output_text
        : fallback.text;
    return finalizeModelResult(outputText, fallback, sourceMetadata, context);
  } catch {
    return fallback;
  }
}

function finalizeModelResult(
  outputText: string,
  fallback: ReturnType<typeof buildDeterministicAssistantResult>,
  sourceMetadata: ReturnType<typeof buildSourceMetadata>,
  context: ChatContext,
): {
  action: Pick<ProposedAction, "payload" | "rationale" | "title" | "type">;
  text: string;
} {
  const parsedOutput = parseModelDraftOutput(outputText.trim());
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
  const rawDraftText =
    hasBddDrafts
      ? ""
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
    status: "AI-generated" as const,
    bddDrafts,
    visualDrafts,
  };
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
  return {
    action: {
      ...fallback.action,
      title: hasBddDrafts ? `Create BDD scenarios for ${context.summary?.sectionTitle ?? "QA"}` : fallback.action.title,
      type: actionType,
      payload,
      rationale:
        hasBddDrafts
          ? "Review the Given / When / Then scenarios below. They are not added to QA until you click Apply."
          : fallback.action.type === "add_section_visuals"
          ? "Review the proposed visual block below. It is not added to the section until you click Apply."
          : "Review the generated section text below. It is not written into the document until you click Apply.",
    },
    text: assistantMessage,
  };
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
  const cleanedPrompt = prompt.trim() || "Use the available project material";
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

function buildSourceMetadata(db: WorkbenchDb, context: ChatContext) {
  const sourceReferences = listReferenceMaterials(db, context.projectId ?? "", {
    documentType: typeof context.summary?.documentType === "string" ? context.summary.documentType : undefined,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
    stage: context.activeStage,
  }).slice(0, 4);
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
      return title.length > 3 && normalizedPrompt.includes(title);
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
  if (!/\b(plantuml|puml|mermaid|diagram|sequence|flow|actor|persona|use\s*case)\b/i.test(prompt)) {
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
  const scenarioTitle = isBundle
    ? `${requirementId} Bundle purchase behaviour`
    : `${requirementId} ${sectionTitle} behaviour`;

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
    "Return JSON only with this shape: {\"assistantMessage\":\"chat-only response\",\"documentDraft\":[\"document-ready paragraph\"],\"visualDrafts\":[{\"kind\":\"plantuml|mermaid\",\"title\":\"...\",\"altText\":\"...\",\"placement\":\"after-section\",\"sourceText\":\"...\"}],\"bddDrafts\":[{\"feature\":\"...\",\"rule\":\"...\",\"scenarioTitle\":\"...\",\"requirementId\":\"FR-001\",\"given\":\"...\",\"when\":\"...\",\"then\":\"...\",\"tags\":[\"BDD\",\"QA\"]}]}. Do not wrap the JSON in markdown.",
    "assistantMessage may be conversational and may suggest next steps. documentDraft must be publication-ready section text only.",
    "documentDraft must not include offers, questions, 'If you want', 'I can', headings, duplicate section titles, alternatives, or AI/meta commentary.",
    "If the user asks for alternatives, put alternatives in assistantMessage and put one recommended final version in documentDraft.",
    "If the user asks for a PlantUML, Mermaid, sequence, flow, actor, or persona diagram, include it in visualDrafts and do not put diagram source into documentDraft unless the user explicitly asks for source text as prose.",
    "If the active stage is Quality Engineering and the user asks for BDD, UAT, behaviour, scenarios, test cases, API cases, or Given/When/Then, include bddDrafts. Keep BDD structured in bddDrafts, not documentDraft.",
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
          : `${requirementId} ${sectionTitle} behaviour`;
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
