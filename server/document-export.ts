import { getDocument, listDocuments, type WorkbenchDb } from "./db.js";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export function exportDocument(db: WorkbenchDb, documentId: string, format: string) {
  const record = getDocument(db, documentId);
  const document = listDocuments(db, String(record.project_id)).find(item => item.id === documentId)!;
  const markdown = [`# ${document.title}`, ...document.sections.flatMap(section => [
    `## ${section.title}`, `Status: ${section.status} | Revision: ${section.revision}`, ...section.body,
    ...(section.visuals ?? []).map(visual => visual.kind === "mermaid" ? `\`\`\`mermaid\n${visual.sourceText}\n\`\`\`` : visual.kind === "plantuml" ? `\`\`\`plantuml\n${visual.sourceText}\n\`\`\`` : `![${visual.altText}](${visual.adoAttachmentPath ?? `/api/section-visuals/${visual.id}/file`})`),
  ])].join("\n\n");
  const name = document.type.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  if (format === "markdown") return { body: markdown, filename: `${name}.md`, contentType: "text/markdown; charset=utf-8" };
  if (format !== "word" && format !== "print") return undefined;
  const content = document.sections.map(section => `<section><h2>${escapeHtml(section.title)}</h2><p class="status">${escapeHtml(section.status)} | Revision ${section.revision}</p>${section.body.map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("")}${(section.visuals ?? []).map(visual => `<figure><figcaption>${escapeHtml(visual.title)}</figcaption>${visual.kind !== "image" && visual.renderStatus !== "rendered" ? `<pre>${escapeHtml(visual.sourceText ?? "")}</pre>` : `<img src="/api/section-visuals/${encodeURIComponent(visual.id)}/file" alt="${escapeHtml(visual.altText)}">`}</figure>`).join("")}</section>`).join("");
  const body = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(document.title)}</title><style>body{font:12pt Arial,sans-serif;line-height:1.5;max-width:800px;margin:32px auto;padding:24px;color:#111}h1{font-size:24pt}h2{font-size:17pt;margin-top:24px}.status{font-size:9pt;color:#555}img{max-width:100%;max-height:600px}pre{white-space:pre-wrap}section{break-inside:auto}@media print{button{display:none}body{margin:0;padding:0}}</style></head><body>${format === "print" ? '<button onclick="window.print()">Print / Save as PDF</button>' : ""}<h1>${escapeHtml(document.title)}</h1>${content}</body></html>`;
  return { body, filename: `${name}.${format === "word" ? "doc" : "html"}`, contentType: format === "word" ? "application/msword; charset=utf-8" : "text/html; charset=utf-8" };
}
