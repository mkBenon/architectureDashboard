import type OpenAI from "openai";
import type { WorkbenchDb } from "../db.js";
import type { ChatContext } from "../types.js";
import { assistantAnswerResponseFormat } from "./schema.js";
import { executeAgentTool, getAgentToolDefinitions } from "./tools.js";

const MAX_TOOL_ROUNDS = Number(process.env.AGENT_MAX_TOOL_ROUNDS ?? 4);
const MAX_TOOL_CALLS = Number(process.env.AGENT_MAX_TOOL_CALLS ?? 8);
const ROOT_AGENT = "/root";

type ImageInput = { detail: "auto"; image_url: string; type: "input_image" };

export type BetaAgentEvent = {
  agentPath?: string;
  detail?: string;
  kind: "delegation" | "tool" | "trace";
  label: string;
  name: string;
  ok: boolean;
};

export type ResponsesBetaTrace = {
  delegated: boolean;
  model: string;
  okfSkillDigests?: Record<string, string>;
  okfSkillIds?: string[];
  providerResponseId?: string;
  rootAgentPath: string;
  subagentPaths: string[];
  toolCalls: number;
  usage?: Record<string, unknown>;
};

export type ResponsesBetaRunParams = {
  allowedToolNames?: string[];
  client: OpenAI;
  context: ChatContext;
  imageInputs: ImageInput[];
  model?: string;
  prompt: string;
  systemPrompt: string;
  vectorStoreIds?: string[];
};

export type ResponsesBetaRunResult = {
  outputText: string;
  trace: ResponsesBetaTrace;
};

// The beta API is used for every model-backed generation. Multi-agent is only
// enabled for bounded research/review requests; ordinary drafting stays one root
// agent to avoid unnecessary delegation and shared-document contention.
export function shouldDelegateToSubagents(prompt: string, context: ChatContext) {
  if (process.env.OPENAI_MULTI_AGENT_ENABLED === "false") {
    return false;
  }
  if (context.clarificationAnswer || context.pendingSectionDraft) {
    return false;
  }
  const normalized = prompt.toLowerCase();
  return /\b(compare|assess|analyse|analyze|review|coverage|traceability|map|impact|gap|risk|evidence|sources?|alternatives?)\b/.test(
    normalized,
  );
}

export function getResponsesBetaModel() {
  return process.env.OPENAI_BETA_RESPONSES_MODEL || "gpt-5.6-luna";
}

export async function runResponsesBetaAgent(
  db: WorkbenchDb,
  params: ResponsesBetaRunParams,
  hooks: { onDelta: (delta: string) => void; onEvent?: (event: BetaAgentEvent) => void },
): Promise<ResponsesBetaRunResult> {
  const delegated = shouldDelegateToSubagents(params.prompt, params.context);
  const model = params.model || getResponsesBetaModel();
  const tools = [
    ...getAgentToolDefinitions(params.allowedToolNames),
    ...(params.vectorStoreIds?.length
      ? [{ type: "file_search" as const, vector_store_ids: params.vectorStoreIds, max_num_results: 6 }]
      : []),
  ];
  const input: Array<Record<string, unknown>> = [
    { content: [{ text: params.systemPrompt, type: "input_text" }], role: "developer" },
    { content: [{ text: params.prompt, type: "input_text" }, ...params.imageInputs], role: "user" },
  ];
  const subagentPaths = new Set<string>();
  let outputText = "";
  let toolCalls = 0;
  let providerResponseId: string | undefined;
  let usage: Record<string, unknown> | undefined;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const isLastRound = round === MAX_TOOL_ROUNDS;
    const requestTools = isLastRound ? tools.filter((tool) => tool.type === "file_search") : tools;
    const stream = (await params.client.beta.responses.create({
      betas: ["responses_multi_agent=v1"],
      include: ["file_search_call.results", "reasoning.encrypted_content"],
      input: input as never,
      model,
      multi_agent: delegated
        ? { enabled: true, max_concurrent_subagents: Number(process.env.OPENAI_MULTI_AGENT_MAX_CONCURRENCY ?? 3) }
        : { enabled: false },
      store: false,
      stream: true,
      text: assistantAnswerResponseFormat() as never,
      tools: requestTools.length ? (requestTools as never) : undefined,
    } as never)) as unknown as AsyncIterable<Record<string, unknown>>;

    const outputItems: Array<Record<string, unknown>> = [];
    const pendingCalls: Array<Record<string, unknown>> = [];
    let rawRootText = "";

    for await (const rawEvent of stream) {
      const type = String(rawEvent.type ?? "");
      const agentPath = readAgentPath(rawEvent.agent);
      if (agentPath && agentPath !== ROOT_AGENT) {
        subagentPaths.add(agentPath);
      }
      if (type === "response.created") {
        const response = asRecord(rawEvent.response);
        providerResponseId = stringValue(response?.id) ?? providerResponseId;
        hooks.onEvent?.({
          agentPath: ROOT_AGENT,
          kind: "trace",
          label: "Started Responses beta run",
          name: "responses_beta.created",
          ok: true,
        });
      } else if (type === "response.output_text.delta" && agentPath !== undefined && agentPath !== ROOT_AGENT) {
        // Subagent text is trace-only. The root owns the user-visible result.
      } else if (type === "response.output_text.delta") {
        const delta = stringValue(rawEvent.delta) ?? "";
        rawRootText += delta;
        hooks.onDelta(delta);
      } else if (type === "response.output_item.done") {
        const item = asRecord(rawEvent.item);
        if (item) {
          outputItems.push(item);
          if (item.type === "function_call") {
            pendingCalls.push(item);
          }
          if (item.type === "multi_agent_call") {
            const action = stringValue(item.action) ?? "delegation";
            hooks.onEvent?.({
              agentPath: readAgentPath(item.agent),
              detail: stringValue(item.arguments),
              kind: "delegation",
              label: `Delegated: ${action.replace(/_/g, " ")}`,
              name: `responses_beta.${action}`,
              ok: true,
            });
          }
        }
      } else if (type === "response.completed") {
        const response = asRecord(rawEvent.response);
        providerResponseId = stringValue(response?.id) ?? providerResponseId;
        usage = asRecord(response?.usage) ?? usage;
      } else if (type === "response.failed" || type === "response.incomplete" || type === "error") {
        throw new Error(readResponseError(rawEvent));
      }
    }

    const rootFinal = extractRootFinalText(outputItems);
    outputText = rootFinal || rawRootText || outputText;
    input.push(...outputItems);
    if (!pendingCalls.length || isLastRound) {
      break;
    }

    for (const call of pendingCalls) {
      const callId = stringValue(call.call_id);
      const name = stringValue(call.name);
      if (!callId || !name) {
        continue;
      }
      const args = stringValue(call.arguments) ?? "{}";
      const exhausted = toolCalls >= MAX_TOOL_CALLS;
      const output = exhausted
        ? JSON.stringify({ error: "Read-only tool-call budget exhausted; synthesize using available evidence." })
        : executeAgentTool(db, params.context, name, args);
      toolCalls += exhausted ? 0 : 1;
      hooks.onEvent?.({
        agentPath: readAgentPath(call.agent),
        detail: summarizeToolArgs(name, args),
        kind: "tool",
        label: exhausted ? "Tool-call budget exhausted" : `Using ${name.replace(/_/g, " ")}`,
        name,
        ok: !output.startsWith('{"error"'),
      });
      input.push({ call_id: callId, output, type: "function_call_output" });
    }
  }

  return {
    outputText,
    trace: {
      delegated,
      model,
      providerResponseId,
      rootAgentPath: ROOT_AGENT,
      subagentPaths: [...subagentPaths].sort(),
      toolCalls,
      usage,
    },
  };
}

function asRecord(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function readAgentPath(value: unknown) {
  const agent = asRecord(value);
  return stringValue(agent?.agent_name);
}

function extractRootFinalText(items: Array<Record<string, unknown>>) {
  const text: string[] = [];
  for (const item of items) {
    if (item.type !== "message" || readAgentPath(item.agent) !== ROOT_AGENT) {
      continue;
    }
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content) {
      const value = asRecord(part);
      if (value?.type === "output_text" && typeof value.text === "string") {
        text.push(value.text);
      }
    }
  }
  return text.join("");
}

function summarizeToolArgs(name: string, argsJson: string) {
  try {
    const args = JSON.parse(argsJson) as Record<string, unknown>;
    if (name === "read_section" && typeof args.sectionId === "string") {
      return args.sectionId;
    }
    if (name === "search_references" && typeof args.query === "string") {
      return `"${args.query.slice(0, 48)}"`;
    }
  } catch {
    // Trace records remain useful even when tool argument parsing fails.
  }
  return undefined;
}

function readResponseError(event: Record<string, unknown>) {
  const error = asRecord(event.error);
  return stringValue(error?.message) ?? stringValue(event.message) ?? "Responses beta run failed.";
}
