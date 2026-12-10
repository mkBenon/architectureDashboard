import type { ProposedActionPayload } from "./types.js";

export type DocumentReadinessContext = {
  documentId?: string;
  sectionId?: string;
  sectionTitle?: string;
};

export type DocumentReadinessValidation = {
  documentReady: boolean;
  documentReadyBlockers: string[];
};

const ASSISTANT_LANGUAGE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Resolve template placeholders before applying, approving or publishing.", pattern: /\{\{\s*[A-Za-z_][A-Za-z0-9_. -]*\s*\}\}/ },
  { label: "Remove template authoring guidance before publication.", pattern: /(?:^|\n)\s*(?:#+\s*)?(?:Authoring guide|Required inputs|Completion review)\s*:?(?:\s*$|\n)/im },
  { label: "Remove template filling instructions before publication.", pattern: /\b(?:replace every placeholder|remove the authoring guide|fill (?:in )?the (?:following )?placeholders)\b/i },
  { label: "Remove drafting instructions from document content.", pattern: /\binstruction:\s*(rewrite|draft|create|update|replace|generate|rephrase)/i },
  { label: "Remove follow-up offers such as 'If you want'.", pattern: /\bif\s+you\s+want\b/i },
  { label: "Remove first-person assistant wording such as 'I can'.", pattern: /\bi\s+(?:can|would|will|have|reviewed|prepared|recommend)\b/i },
  { label: "Remove preference questions such as 'Which do you prefer'.", pattern: /\bwhich\s+do\s+you\s+prefer\b/i },
  { label: "Remove user-facing prompts such as 'Would you like'.", pattern: /\bwould\s+you\s+like\b/i },
  { label: "Remove conversational intros such as 'Here are'.", pattern: /^\s*here\s+(?:are|is)\b/im },
  { label: "Remove conversational intros such as 'As requested'.", pattern: /^\s*as\s+requested\b/im },
  { label: "Remove assistant proposal labels.", pattern: /\bai\s+propos(?:al|ed)\b/i },
  { label: "Remove 'let me know' follow-up wording.", pattern: /\blet\s+me\s+know\b/i },
  { label: "Remove direct next-step questions.", pattern: /\?\s*$/m },
  { label: "Remove wording intended for chat, not the document.", pattern: /\bto\s+drop\s+directly\s+into\b/i },
];

export class DocumentReadinessError extends Error {
  blockers: string[];
  code = "document_draft_not_ready";
  documentId?: string;
  sectionId?: string;
  statusCode = 409;

  constructor(context: DocumentReadinessContext, blockers: string[]) {
    const target = [context.documentId, context.sectionId].filter(Boolean).join(":") || "document draft";
    super(`Document draft is not ready for ${target}: ${blockers.join("; ")}`);
    this.name = "DocumentReadinessError";
    this.blockers = blockers;
    this.documentId = context.documentId;
    this.sectionId = context.sectionId;
  }
}

export function markPayloadDocumentReadiness<T extends ProposedActionPayload>(
  payload: T,
  context: DocumentReadinessContext = {},
): T {
  const validation = validateDocumentReadyText(getPayloadDraftParagraphs(payload), context);
  return {
    ...payload,
    documentReady: validation.documentReady,
    documentReadyBlockers: validation.documentReadyBlockers,
  };
}

export function getPayloadDraftParagraphs(payload: ProposedActionPayload): string[] {
  if (payload.documentDraft?.length) {
    return payload.documentDraft;
  }

  if (payload.body?.length) {
    return payload.body;
  }

  if (payload.paragraph?.trim()) {
    return [payload.paragraph];
  }

  return [];
}

export function assertDocumentReadyText(
  paragraphs: string[] | string,
  context: DocumentReadinessContext = {},
) {
  const validation = validateDocumentReadyText(paragraphs, context);
  if (!validation.documentReady) {
    throw new DocumentReadinessError(context, validation.documentReadyBlockers);
  }
  return validation;
}

export function validateDocumentReadyText(
  paragraphs: string[] | string,
  context: DocumentReadinessContext = {},
): DocumentReadinessValidation {
  const items = Array.isArray(paragraphs) ? paragraphs : [paragraphs];
  const text = items.map((paragraph) => String(paragraph ?? "").trim()).filter(Boolean).join("\n\n");
  const blockers: string[] = [];

  if (!text) {
    blockers.push("Document draft is empty.");
  }

  for (const { label, pattern } of ASSISTANT_LANGUAGE_PATTERNS) {
    if (pattern.test(text)) {
      blockers.push(label);
    }
  }

  const duplicateHeading = findDuplicateHeading(text, context.sectionTitle);
  if (duplicateHeading) {
    blockers.push(`Remove duplicate section heading '${duplicateHeading}'.`);
  }

  return {
    documentReady: blockers.length === 0,
    documentReadyBlockers: Array.from(new Set(blockers)),
  };
}

function findDuplicateHeading(text: string, sectionTitle?: string) {
  if (!sectionTitle?.trim()) {
    return undefined;
  }

  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  if (!firstLine) {
    return undefined;
  }

  const normalizedFirstLine = firstLine.replace(/^#+\s*/, "");
  const normalizedTitle = sectionTitle.trim();
  const lowerFirstLine = normalizedFirstLine.toLowerCase();
  const lowerTitle = normalizedTitle.toLowerCase();

  if (
    lowerFirstLine === lowerTitle ||
    lowerFirstLine.startsWith(`${lowerTitle}:`) ||
    lowerFirstLine.startsWith(`${lowerTitle} -`)
  ) {
    return normalizedFirstLine;
  }

  return undefined;
}
