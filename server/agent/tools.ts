import {
  getQaWorkbench,
  getTraceabilityMap,
  listDocuments,
  listReferenceMaterials,
  type WorkbenchDb,
} from "../db.js";
import { validateDocumentReadyText } from "../document-readiness.js";
import type { ChatContext, StageKey } from "../types.js";

export type AgentToolDefinition = {
  description: string;
  name: string;
  parameters: Record<string, unknown>;
  strict: false;
  type: "function";
};

const STRING = { type: "string" } as const;

export const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    description:
      "List the documents and their sections (id, title, status) for the active workbench stage so you can target the right section before drafting.",
    name: "list_stage_outline",
    parameters: { additionalProperties: false, properties: {}, type: "object" },
    strict: false,
    type: "function",
  },
  {
    description: "Read the current governed text and status of a specific document section.",
    name: "read_section",
    parameters: {
      additionalProperties: false,
      properties: { documentId: STRING, sectionId: STRING },
      required: ["documentId", "sectionId"],
      type: "object",
    },
    strict: false,
    type: "function",
  },
  {
    description:
      "Search the project's curated reference materials (standards, frameworks, prior decisions) for sources to cite. Returns titles, source, type, and URLs.",
    name: "search_references",
    parameters: {
      additionalProperties: false,
      properties: { documentType: STRING, query: STRING },
      type: "object",
    },
    strict: false,
    type: "function",
  },
  {
    description:
      "Read a summary of the Quality Engineering state: coverage counts, test cases with status, and open defects.",
    name: "read_qa_summary",
    parameters: { additionalProperties: false, properties: {}, type: "object" },
    strict: false,
    type: "function",
  },
  {
    description:
      "Read the requirement-to-artifact traceability links and any open traceability blockers for the project.",
    name: "get_traceability",
    parameters: { additionalProperties: false, properties: {}, type: "object" },
    strict: false,
    type: "function",
  },
  {
    description:
      "Self-check a candidate documentDraft against the workbench document-readiness rules before answering. Returns documentReady plus the exact blockers a human Apply would hit. Revise and re-check until documentReady is true.",
    name: "validate_document_draft",
    parameters: {
      additionalProperties: false,
      properties: {
        paragraphs: { items: { type: "string" }, type: "array" },
      },
      required: ["paragraphs"],
      type: "object",
    },
    strict: false,
    type: "function",
  },
];

const AGENT_TOOL_NAMES = new Set(AGENT_TOOL_DEFINITIONS.map((tool) => tool.name));

export function isAgentToolName(name: string) {
  return AGENT_TOOL_NAMES.has(name);
}

export function executeAgentTool(
  db: WorkbenchDb,
  context: ChatContext,
  name: string,
  argsJson: string,
): string {
  const projectId = context.projectId ?? "";
  let args: Record<string, unknown> = {};
  try {
    args = argsJson ? (JSON.parse(argsJson) as Record<string, unknown>) : {};
  } catch {
    return toolError(`Arguments for ${name} were not valid JSON.`);
  }

  try {
    switch (name) {
      case "list_stage_outline":
        return listStageOutline(db, projectId, context.activeStage);
      case "read_section":
        return readSection(db, projectId, stringArg(args.documentId), stringArg(args.sectionId));
      case "search_references":
        return searchReferences(db, projectId, context.activeStage, stringArg(args.query), stringArg(args.documentType));
      case "read_qa_summary":
        return readQaSummary(db, projectId);
      case "get_traceability":
        return readTraceability(db, projectId);
      case "validate_document_draft":
        return validateDraft(context, args.paragraphs);
      default:
        return toolError(`Unknown tool: ${name}.`);
    }
  } catch (error) {
    return toolError(error instanceof Error ? error.message : `Tool ${name} failed.`);
  }
}

function listStageOutline(db: WorkbenchDb, projectId: string, stage?: StageKey) {
  const documents = listDocuments(db, projectId).filter((document) => !stage || document.stageKey === stage);
  return JSON.stringify({
    stage: stage ?? "all",
    documents: documents.map((document) => ({
      documentId: document.id,
      type: document.type,
      title: document.title,
      sections: document.sections.map((section) => ({
        sectionId: section.id,
        title: section.title,
        status: section.status,
      })),
    })),
  });
}

function readSection(db: WorkbenchDb, projectId: string, documentId: string, sectionId: string) {
  if (!documentId || !sectionId) {
    return toolError("read_section requires both documentId and sectionId.");
  }
  const document = listDocuments(db, projectId).find((item) => item.id === documentId);
  const section = document?.sections.find((item) => item.id === sectionId);
  if (!document || !section) {
    return toolError(`Section ${documentId}/${sectionId} was not found. Call list_stage_outline for valid ids.`);
  }
  return JSON.stringify({
    documentId,
    sectionId,
    documentTitle: document.title,
    sectionTitle: section.title,
    status: section.status,
    body: section.body,
  });
}

function searchReferences(
  db: WorkbenchDb,
  projectId: string,
  stage: StageKey | undefined,
  query: string,
  documentType: string,
) {
  const references = listReferenceMaterials(db, projectId, {
    documentType: documentType || undefined,
    stage,
  });
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored = references
    .map((reference) => {
      const haystack = `${reference.title} ${reference.sectionTags.join(" ")} ${reference.type} ${reference.source}`.toLowerCase();
      const score = tokens.length ? tokens.filter((token) => haystack.includes(token)).length : 1;
      return { reference, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 6);
  return JSON.stringify({
    matches: scored.map(({ reference }) => ({
      title: reference.title,
      type: reference.type,
      source: reference.source,
      url: reference.url,
      sectionTags: reference.sectionTags,
    })),
  });
}

function readQaSummary(db: WorkbenchDb, projectId: string) {
  const qa = getQaWorkbench(db, projectId) as unknown as {
    coverageRows?: Array<Record<string, unknown>>;
    defects?: Array<Record<string, unknown>>;
    testCases?: Array<Record<string, unknown>>;
  };
  return JSON.stringify({
    coverage: (qa.coverageRows ?? []).map((row) => ({
      requirementId: row.requirementId ?? row.requirement ?? "",
      status: row.status ?? row.coverageStatus ?? "",
    })),
    testCases: (qa.testCases ?? []).slice(0, 25).map((testCase) => ({
      id: testCase.id,
      title: testCase.title,
      status: testCase.runStatus ?? testCase.bddStatus ?? "",
    })),
    openDefects: (qa.defects ?? [])
      .filter((defect) => defect.status !== "closed" && defect.status !== "risk accepted")
      .slice(0, 25)
      .map((defect) => ({ id: defect.id, title: defect.title, severity: defect.severity, status: defect.status })),
  });
}

function readTraceability(db: WorkbenchDb, projectId: string) {
  const map = getTraceabilityMap(db, projectId) as {
    blockers?: string[];
    links?: Array<{ fromLabel: string; status: string; toLabel: string }>;
  };
  return JSON.stringify({
    blockers: (map.blockers ?? []).slice(0, 20),
    links: (map.links ?? [])
      .slice(0, 40)
      .map((link) => ({ from: link.fromLabel, to: link.toLabel, status: link.status })),
  });
}

function validateDraft(context: ChatContext, rawParagraphs: unknown) {
  const paragraphs = Array.isArray(rawParagraphs)
    ? rawParagraphs.map((item) => String(item ?? "")).filter((item) => item.trim().length > 0)
    : [];
  if (!paragraphs.length) {
    return toolError("validate_document_draft requires a non-empty paragraphs array.");
  }
  const readiness = validateDocumentReadyText(paragraphs, {
    documentId: context.currentDocumentId,
    sectionId: context.selectedSectionId,
    sectionTitle: typeof context.summary?.sectionTitle === "string" ? context.summary.sectionTitle : undefined,
  });
  return JSON.stringify({
    blockers: readiness.documentReadyBlockers,
    documentReady: readiness.documentReady,
  });
}

function stringArg(value: unknown) {
  return typeof value === "string" ? value : "";
}

function toolError(message: string) {
  return JSON.stringify({ error: message });
}
