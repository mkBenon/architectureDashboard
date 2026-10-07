import type OpenAI from "openai";
import type { WorkbenchDb } from "../db.js";
import type { ChatContext } from "../types.js";
import { assistantAnswerResponseFormat } from "./schema.js";
import { executeAgentTool, getAgentToolDefinitions } from "./tools.js";

const MAX_TOOL_ROUNDS = Number(process.env.AGENT_MAX_TOOL_ROUNDS ?? 4);
const MAX_TOOL_CALLS = Number(process.env.AGENT_MAX_TOOL_CALLS ?? 8);

type ImageInput = { detail: "auto"; image_url: string; type: "input_image" };

export type AgentToolEvent = { detail?: string; kind?: string; label: string; name: string; ok: boolean };

const TOOL_LABELS: Record<string, string> = {
  check_brs_completeness: "Checking BRS completeness",
  check_brs_frs_coverage: "Checking BRS→FRS coverage",
  get_traceability: "Checking traceability",
  list_stage_outline: "Reading the document outline",
  list_standards_documents: "Consulting the standards library",
  read_qa_summary: "Reviewing QA state",
  read_section: "Reading a section",
  search_references: "Searching reference materials",
  validate_document_draft: "Self-checking the draft",
};

function toolLabel(name: string) {
  return TOOL_LABELS[name] ?? `Using ${name.replace(/_/g, " ")}`;
}

function summarizeToolArgs(name: string, argsJson: string): string | undefined {
  try {
    const args = JSON.parse(argsJson) as Record<string, unknown>;
    if (name === "read_section" && typeof args.sectionId === "string" && args.sectionId.trim()) {
      return String(args.sectionId);
    }
    if (name === "search_references" && typeof args.query === "string" && args.query.trim()) {
      return `"${String(args.query).slice(0, 48)}"`;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export type AgentLoopParams = {
  allowedToolNames?: string[];
  client: OpenAI;
  context: ChatContext;
  imageInputs: ImageInput[];
  model: string;
  prompt: string;
  systemPrompt: string;
  vectorStoreIds?: string[];
};

export type AgentLoopResult = {
  outputText: string;
  toolCalls: number;
};

// Runs a bounded tool-calling loop: the model may call read-only tools to ground
// itself, then must return the workbench JSON answer. The loop never mutates state;
// every governed change still flows through proposed_actions + human Apply.
export async function runAgentLoop(
  db: WorkbenchDb,
  params: AgentLoopParams,
  hooks: { onDelta: (delta: string) => void; onToolEvent?: (event: AgentToolEvent) => void },
): Promise<AgentLoopResult> {
  const { allowedToolNames, client, context, imageInputs, model, prompt, systemPrompt, vectorStoreIds } = params;
  const agentToolDefinitions = getAgentToolDefinitions(allowedToolNames);
  const fileSearchTools = vectorStoreIds?.length
    ? [{ type: "file_search" as const, vector_store_ids: vectorStoreIds }]
    : [];
  const input: Array<Record<string, unknown>> = [
    { content: [{ text: systemPrompt, type: "input_text" }], role: "system" },
    { content: [{ text: prompt, type: "input_text" }, ...imageInputs], role: "user" },
  ];

  let outputText = "";
  let toolCalls = 0;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const isLastRound = round === MAX_TOOL_ROUNDS;
    // On the final round, drop the function tools so the model is forced to answer.
    const tools = isLastRound
      ? fileSearchTools
      : [...agentToolDefinitions, ...fileSearchTools];

    const stream = await client.responses.stream({
      input: input as never,
      model,
      text: assistantAnswerResponseFormat() as never,
      tools: tools.length ? (tools as never) : undefined,
    });

    const streamer = new AssistantMessageStreamer(hooks.onDelta);
    let raw = "";
    for await (const event of stream) {
      const candidate = event as { delta?: unknown; type?: unknown };
      if (candidate.type === "response.output_text.delta" && typeof candidate.delta === "string") {
        raw += candidate.delta;
        streamer.push(candidate.delta);
      }
    }

    const final = (await stream.finalResponse()) as { output?: unknown[]; output_text?: unknown };
    const finalText = typeof final.output_text === "string" && final.output_text ? final.output_text : raw;
    const functionCalls = Array.isArray(final.output)
      ? (final.output.filter(
          (item) => isRecord(item) && item.type === "function_call",
        ) as Array<Record<string, unknown>>)
      : [];

    if (functionCalls.length === 0 || isLastRound) {
      outputText = finalText;
      break;
    }

    // Echo back a clean function_call item — the SDK's streamed item carries
    // convenience fields (e.g. parsed_arguments) the API rejects as input.
    for (const call of functionCalls) {
      input.push({
        arguments: String(call.arguments ?? ""),
        call_id: String(call.call_id ?? ""),
        name: String(call.name ?? ""),
        type: "function_call",
      });
    }
    for (const call of functionCalls) {
      const callId = String(call.call_id ?? "");
      if (toolCalls >= MAX_TOOL_CALLS) {
        input.push({
          call_id: callId,
          output: JSON.stringify({ error: "Tool-call budget exhausted; answer with what you have." }),
          type: "function_call_output",
        });
        continue;
      }
      toolCalls += 1;
      const toolName = String(call.name ?? "");
      const rawArgs = String(call.arguments ?? "{}");
      const output = executeAgentTool(db, context, toolName, rawArgs);
      hooks.onToolEvent?.({
        detail: summarizeToolArgs(toolName, rawArgs),
        label: toolLabel(toolName),
        name: toolName,
        ok: !output.startsWith('{"error"'),
      });
      input.push({ call_id: callId, output, type: "function_call_output" });
    }
  }

  return { outputText, toolCalls };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object");
}

// Extracts the `assistantMessage` string value from the model's streamed JSON answer
// and forwards only that prose to the user, decoded from JSON escapes, as it arrives.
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
