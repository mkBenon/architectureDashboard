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
  citations: z.array(z.string()),
  confidence: z.number(),
  documentDraft: z.array(z.string()),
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
  try {
    const result = AssistantAnswerSchema.safeParse(JSON.parse(trimmed));
    if (!result.success) {
      return undefined;
    }
    return {
      ...result.data,
      confidence: clampConfidence(result.data.confidence),
    };
  } catch {
    return undefined;
  }
}

export function clampConfidence(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}
