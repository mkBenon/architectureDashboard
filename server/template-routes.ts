import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { getDocument, HttpError, type WorkbenchDb } from "./db.js";
import { hasDocumentCapability } from "../shared/role-capabilities.js";
import type { StageKey } from "./types.js";
import { decideTemplate, getTemplate, getTemplateFile, getTemplateSelection, importTemplatePack, isTemplateCompatible, listTemplates, previewTemplate, previewTemplateImport, selectTemplate } from "./template-library.js";

export function registerTemplateRoutes(app: FastifyInstance, db: WorkbenchDb, requireAdmin: (request: FastifyRequest) => void) {
  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new HttpError(400, result.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; "));
    return result.data;
  }
  const previewSchema = z.object({ templateVersionId: z.string(), sectionId: z.string() });
  app.get("/api/template-packs/kente-v1/example", async (_request, reply) => reply.type("text/markdown; charset=utf-8").header("Content-Disposition", 'attachment; filename="fictional-bundle-purchase.md"').send(fs.readFileSync(path.resolve("templates/kente-sdlc/v1/markdown/examples/kente-ex-01-fictional-bundle-purchase.md"))));
  app.get("/api/templates", async request => {
    const query = request.query as { stage?: string; documentId?: string; sectionId?: string; status?: string; category?: string };
    const templates = listTemplates(db).filter(item => (!query.status || item.status === query.status) && (!query.category || item.category === query.category) &&
      (!query.stage || item.stage === query.stage) && (!query.documentId || isTemplateCompatible(item.definition, String(getDocument(db, query.documentId).stage_key), query.documentId, query.sectionId)));
    return { templates, selection: query.documentId && query.sectionId ? getTemplateSelection(db, query.documentId, query.sectionId) : undefined };
  });
  app.get("/api/templates/:templateVersionId", async request => {
    const { templateVersionId } = request.params as { templateVersionId: string };
    return { template: getTemplate(db, templateVersionId), markdown: getTemplateFile(db, templateVersionId, "markdown").toString("utf8"), decisions: db.prepare("select decision, actor_role as actorRole, created_at as createdAt from template_decisions where template_version_id = ? order by created_at").all(templateVersionId) };
  });
  app.get("/api/templates/:templateVersionId/files/:format", async (request, reply) => {
    const { templateVersionId, format } = request.params as { templateVersionId: string; format: string };
    if (format !== "word" && format !== "markdown") throw new HttpError(400, "Choose word or markdown.");
    const template = getTemplate(db, templateVersionId);
    return reply.header("Content-Disposition", `attachment; filename="${template.templateId}-${template.version}.${format === "word" ? "docx" : "md"}"`).type(format === "word" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "text/markdown; charset=utf-8").send(getTemplateFile(db, templateVersionId, format));
  });
  app.post("/api/template-packs/kente-v1/import-preview", async request => { requireAdmin(request); return { templates: previewTemplateImport(db), exampleExcluded: true }; });
  app.post("/api/template-packs/kente-v1/import", async request => { requireAdmin(request); return { templates: importTemplatePack(db) }; });
  for (const [action, decision] of [["approve", "approved"], ["retire", "retired"]] as const) {
    app.post(`/api/templates/:templateVersionId/${action}`, async request => {
      requireAdmin(request);
      return { template: decideTemplate(db, (request.params as { templateVersionId: string }).templateVersionId, decision) };
    });
  }
  app.post("/api/documents/:documentId/template-preview", async request => {
    const { documentId } = request.params as { documentId: string };
    const body = parse(previewSchema, request.body);
    return previewTemplate(db, documentId, body.templateVersionId, body.sectionId);
  });
  app.post("/api/documents/:documentId/template-selection", async request => {
    const { documentId } = request.params as { documentId: string };
    const body = parse(z.object({ templateVersionId: z.string(), sectionIds: z.array(z.string()).min(1).max(50), inputs: z.record(z.string().max(300), z.string().max(10000)).default({}), actorRole: z.string().optional() }), request.body);
    const role = request.user?.role ?? body.actorRole ?? "Functional Analyst";
    const document = getDocument(db, documentId);
    if (!hasDocumentCapability(role, document.stage_key as StageKey, documentId, "author")) throw new HttpError(403, "Your role cannot select a template for this artifact.");
    return { selections: selectTemplate(db, documentId, body.templateVersionId, [...new Set(body.sectionIds)], body.inputs, role) };
  });
}
