export type TraceTarget = {
  stage: "business" | "hla" | "quality";
  documentId: string;
  sectionId: string;
  requirementId?: string;
  testCaseId?: string;
  qaTab?: string;
};

export type TraceLink = {
  id: string;
  projectId?: string;
  fromId?: string;
  fromLabel: string;
  fromType: string;
  fromTarget?: TraceTarget;
  toId?: string;
  toLabel: string;
  toType: string;
  toTarget?: TraceTarget;
  status: "complete" | "missing" | "blocked";
};

export type TraceMap = {
  blockers: string[];
  links: TraceLink[];
  nodes: Array<{ id: string; label: string; type: string }>;
};
