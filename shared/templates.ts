export type TemplateDefinition = {
  id: string; version: string; title: string; stage: string; category: "templates" | "patterns";
  purpose: string; owner: string; workspaceAvailability: string;
  relatedWorkbenchDocumentIds: string[]; requiredInputs: string[];
  authoringGuidance: string[]; completionChecks: string[];
  sectionMappings: Array<{ documentId: string; sectionId: string; title: string }>;
  contentSections: Array<{ title: string; sectionId: string | null; fields: Array<{ label: string; value: string }>; paragraphs: string[]; tables: unknown[]; code: unknown; recommended: boolean }>;
  files: { word: string; markdown: string }; sha256: { word: string; markdown: string };
};
export type ManagedTemplate = {
  id: string; templateId: string; version: string; title: string; stage: string;
  category: "templates" | "patterns"; status: "draft" | "approved" | "retired";
  checksum: string; importedAt: string; approvedAt?: string; definition: TemplateDefinition;
};
export type TemplateSelection = {
  templateVersionId: string; templateId: string; version: string; documentId: string; sectionId: string;
  inputs: Record<string, string>; selectedAt: string;
};
export type TemplatePreview = {
  template: ManagedTemplate; sections: Array<{ id: string; title: string; revision: number; status: string }>;
  evidence: Array<{ label: string; count: number }>; requiredInputs: string[]; questions: string[];
  selection?: TemplateSelection;
};
