import { z } from "zod";
import type { HarnessRun } from "../../shared/harness.js";
import { getStageAgentSkill } from "../agent/stage-skills.js";
import { hasDocumentCapability } from "../../shared/role-capabilities.js";
import { stageKey } from "./evidence.js";
import { HttpError } from "../db.js";

const schemas = {
  list_stage_outline: z.object({}).strict(),
  read_section: z.object({ documentId: z.string().min(1), sectionId: z.string().min(1) }).strict(),
  search_references: z.object({ query: z.string().max(300) }).strict(),
  get_traceability: z.object({}).strict(),
  read_qa_summary: z.object({}).strict(),
  list_standards_documents: z.object({}).strict(),
  check_brs_completeness: z.object({}).strict(),
  check_brs_frs_coverage: z.object({}).strict(),
  validate_document_draft: z.object({ paragraphs: z.array(z.string()).max(100) }).strict(),
};
export function harnessToolNames(run: HarnessRun, requested = Object.keys(schemas)) {
  const stageMaximum = getStageAgentSkill(stageKey(run.stage)).allowedTools;
  if (!hasDocumentCapability(run.actor.role, stageKey(run.stage), run.stage, "author")) return [];
  return requested.filter(name => name in schemas && stageMaximum.includes(name));
}
export function harnessToolDefinitions(run: HarnessRun) {
  return harnessToolNames(run).map(name => {
    const schema = z.toJSONSchema(schemas[name as keyof typeof schemas]) as Record<string, unknown>; delete schema.$schema;
    return { type: "function" as const, name, description: `Read pinned ${name.replace(/_/g, " ")} evidence for this task. No mutations or approvals.`, parameters: schema, strict: true };
  });
}
export function executeHarnessTool(run: HarnessRun, name: string, raw: string, assertActive: () => void) {
  assertActive();
  if (!harnessToolNames(run).includes(name)) throw new HttpError(403, "Tool is outside this run's stage and actor permissions.");
  let args: Record<string, unknown>;
  try { args = schemas[name as keyof typeof schemas].parse(JSON.parse(raw)) as Record<string, unknown>; } catch { throw new HttpError(400, "Tool arguments do not match the registered schema."); }
  if (!run.manifest) throw new HttpError(409, "No evidence manifest captured.");
  let sources = run.manifest.sources;
  if (name === "read_section") {
    sources = sources.filter(s => ["section", "target_section"].includes(s.kind) && s.key === JSON.stringify([args.documentId, args.sectionId]));
    if (!sources.length) throw new HttpError(403, "Section is outside the run's pinned evidence scope.");
  } else if (name === "search_references") {
    const query = String(args.query).toLowerCase(); sources = sources.filter(s => !["target_section"].includes(s.kind) && `${s.label} ${JSON.stringify(s.content)}`.toLowerCase().includes(query)).slice(0, 6);
  } else if (name === "list_standards_documents") sources = sources.filter(s => ["policy", "template"].includes(s.kind));
  else if (name === "list_stage_outline") sources = sources.filter(s => s.kind === "target_section");
  else if (["get_traceability", "check_brs_frs_coverage", "check_brs_completeness", "read_qa_summary"].includes(name)) sources = sources.filter(s => ["requirement", "criterion", "section"].includes(s.kind));
  if (name === "validate_document_draft") return { result: { empty: !(args.paragraphs as string[]).length }, evidenceIds: [] };
  const selected: Array<{evidenceId:string;sourceKey:string;label:string;content:unknown;passage?:{start:number;end:number}}> = [];
  let size = 0;
  for (const source of sources) {
    const serialized = JSON.stringify(source.content), remaining = 30000 - size;
    if (remaining < 1000) break;
    const limit = Math.min(12000, remaining);
    let content: unknown = source.content, passage: {start:number;end:number} | undefined;
    if (serialized.length > limit) {
      const match = name === "search_references" ? serialized.toLowerCase().indexOf(String(args.query).toLowerCase()) : 0;
      const start = Math.max(0, match - Math.floor(limit / 3)), end = Math.min(serialized.length, start + limit);
      const text = serialized.slice(start, end);
      passage = { start, end }; content = text;
      run.manifest.retrievals ??= [];
      if (!run.manifest.retrievals.some(p => p.sourceId === source.id && p.start === start && p.end === end)) run.manifest.retrievals.push({ sourceId: source.id, start, end, text });
    }
    size += JSON.stringify(content).length;
    selected.push({ evidenceId: source.id, sourceKey: source.key, label: source.label, content, ...(passage ? {passage} : {}) }); source.consulted = true;
  }
  return { result: selected, evidenceIds: selected.map(s => s.evidenceId) };
}
