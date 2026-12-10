export type WorkbenchRole =
  | "Admin"
  | "Architecture Lead"
  | "Architect"
  | "Business Lead"
  | "Business Owner"
  | "FA Lead"
  | "Functional Analyst"
  | "QA Lead"
  | "Quality Engineer";

export type WorkbenchStageKey = "standards" | "business" | "hla" | "quality";
export type WorkbenchCapability = "author" | "review" | "approve" | "publish";

type RoleCapabilities = {
  defaultStage: WorkbenchStageKey;
  label: string;
  permissions: Partial<Record<WorkbenchStageKey, WorkbenchCapability[]>>;
};

const ALL_STAGES: WorkbenchStageKey[] = ["standards", "business", "hla", "quality"];

const ROLE_CAPABILITIES: Record<WorkbenchRole, RoleCapabilities> = {
  Admin: {
    defaultStage: "standards",
    label: "Global standards and governance",
    permissions: Object.fromEntries(ALL_STAGES.map((stage) => [stage, ["author", "review", "approve", "publish"]])),
  },
  "Architecture Lead": { defaultStage: "hla", label: "Architecture approvals", permissions: { hla: ["review", "approve", "publish"] } },
  Architect: { defaultStage: "hla", label: "Architecture design", permissions: { hla: ["author", "review"] } },
  "Business Lead": { defaultStage: "business", label: "Business approvals", permissions: { business: ["review", "approve", "publish"], quality: ["approve"] } },
  "Business Owner": { defaultStage: "business", label: "Business requirements", permissions: { business: ["author", "review"] } },
  "FA Lead": { defaultStage: "business", label: "Functional approval", permissions: { business: ["review", "approve", "publish"] } },
  "Functional Analyst": { defaultStage: "business", label: "Functional requirements and contracts", permissions: { business: ["author", "review"], quality: ["author", "review"] } },
  "QA Lead": { defaultStage: "quality", label: "Quality approval", permissions: { quality: ["author", "review", "approve", "publish"] } },
  "Quality Engineer": { defaultStage: "quality", label: "Test design and evidence", permissions: { quality: ["author", "review"] } },
};

export const WORKBENCH_ROLES = Object.keys(ROLE_CAPABILITIES) as WorkbenchRole[];

export function getRoleCapabilities(role: string): RoleCapabilities {
  return ROLE_CAPABILITIES[role as WorkbenchRole] ?? {
    defaultStage: "business",
    label: "Read-only participant",
    permissions: {},
  };
}

export function hasStageCapability(role: string, stage: WorkbenchStageKey, capability: WorkbenchCapability) {
  return getRoleCapabilities(role).permissions[stage]?.includes(capability) ?? false;
}

export function defaultStageForRole(role: string) {
  return getRoleCapabilities(role).defaultStage;
}

export function hasDocumentCapability(role: string, stage: WorkbenchStageKey, documentId: string, capability: WorkbenchCapability) {
  if (!hasStageCapability(role, stage, capability)) return false;
  const id = documentId.split("::").slice(-1)[0];
  if (role === "Admin") return true;
  if (stage === "business" && (capability === "approve" || capability === "publish")) {
    return id === "brs" ? role === "Business Lead" : role === "FA Lead";
  }
  if (stage === "business" && capability === "author" && role === "Business Owner") return id === "brs";
  return true;
}

export function roleTaskLabel(role: string) {
  return getRoleCapabilities(role).label;
}
