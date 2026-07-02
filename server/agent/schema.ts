import { toJSONSchema, z } from "zod";

// Contract for the assistant's final answer, enforced end-to-end: the Responses
// API validates generation against the JSON schema (strict structured outputs),
// and the server re-validates with zod before building a proposal. Strict mode
// requires every field present, so empties are explicit ("" / []) not omitted.
export const AssistantAnswerSchema = z.object({
  assistantMessage: z.string(),
  bddDrafts: z.array(
    z.object({
      feature: z.string(),
      given: z.string(),
      requirementId: z.string(),
      rule: z.string(),
      scenarioTitle: z.string(),
      tags: z.array(z.string()),
      then: z.string(),
      when: z.string(),
    }),
  ),
  clarifyingQuestions: z.array(z.string()),
  citations: z.array(z.string()),
  confidence: z.number(),
  documentDraft: z.array(z.string()),
  requiresAnswerBeforeProposal: z.boolean(),
  // Drafts targeting several sections of the current document at once (e.g.
  // populating a document from an uploaded source). Each entry becomes its own
  // governed proposal; sectionId must come from the stage document outline.
  sectionDrafts: z.array(
    z.object({
      paragraphs: z.array(z.string()),
      sectionId: z.string(),
    }),
  ),
  visualDrafts: z.array(
    z.object({
      altText: z.string(),
      kind: z.enum(["plantuml", "mermaid"]),
      placement: z.enum(["before-section", "after-paragraph", "after-section"]),
      sourceText: z.string(),
      title: z.string(),
    }),
  ),
});

export type AssistantAnswer = z.infer<typeof AssistantAnswerSchema>;

export function assistantAnswerResponseFormat() {
  const schema = toJSONSchema(AssistantAnswerSchema) as Record<string, unknown>;
  delete schema.$schema;
  return {
    format: {
      name: "workbench_assistant_answer",
      schema,
      strict: true,
      type: "json_schema" as const,
    },
  };
}

export function parseAssistantAnswer(text: string): AssistantAnswer | undefined {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  // Models occasionally emit more than one top-level JSON object in a single
  // answer (e.g. a preliminary "thinking" object followed by the real one).
  // Parse every complete object and keep the richest, latest valid answer.
  let best: AssistantAnswer | undefined;
  let bestScore = -1;
  for (const candidate of extractTopLevelJsonObjects(trimmed)) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(candidate);
    } catch {
      continue;
    }
    const result = AssistantAnswerSchema.safeParse(parsedJson);
    if (!result.success) {
      continue;
    }
    const answer = { ...result.data, confidence: clampConfidence(result.data.confidence) };
    const score =
      (answer.documentDraft.some((item) => item.trim()) ? 4 : 0) +
      (answer.sectionDrafts.some((draft) => draft.paragraphs.some((item) => item.trim())) ? 4 : 0) +
      (answer.bddDrafts.length ? 4 : 0) +
      (answer.visualDrafts.length ? 4 : 0) +
      (answer.assistantMessage.trim() ? 1 : 0);
    // Later answers win ties so the model's final emission is preferred.
    if (score >= bestScore) {
      best = answer;
      bestScore = score;
    }
  }
  return best;
}

function extractTopLevelJsonObjects(text: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
      continue;
    }
    if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          objects.push(text.slice(start, index + 1));
          start = -1;
        }
      }
    }
  }
  return objects;
}

// An answer with no draft, BDD, or visual content is advice/coaching only —
// the assistant message stands alone and no proposal should be created.
export function isAdviceOnlyAnswer(answer: AssistantAnswer) {
  return (
    !isBlockingClarificationAnswer(answer) &&
    !answer.documentDraft.some((paragraph) => paragraph.trim()) &&
    !answer.sectionDrafts.some((draft) => draft.paragraphs.some((paragraph) => paragraph.trim())) &&
    answer.bddDrafts.length === 0 &&
    answer.visualDrafts.length === 0
  );
}

export function isBlockingClarificationAnswer(answer: AssistantAnswer) {
  return answer.requiresAnswerBeforeProposal && answer.clarifyingQuestions.some((question) => question.trim());
}

export function clampConfidence(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}
