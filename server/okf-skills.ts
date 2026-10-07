import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import type { StageKey } from "./types.js";

const RESERVED_FILES = new Set(["index.md", "log.md"]);
const SAFE_SKILL_ID = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?$/;
const SAFE_DOMAIN = /^[a-z0-9][a-z0-9-]*$/;

export type OkfExecutionAuthority = "propose" | "execute" | "independently_verify" | "attest";
export type KenteSkillDomain = "paragon" | "microfrontend" | "microservice" | "testing" | "qa";
export type OkfRiskLevel = "low" | "medium" | "high" | "critical";
export type OkfApprovalMode = "none" | "before_execution" | "before_merge" | "before_release";

export type OkfSkill = {
  agentMode: "single_agent" | "multi_agent_review";
  allowedAgents: string[];
  allowedTools: string[];
  approvalMode: OkfApprovalMode;
  artifactKinds: string[];
  body: string;
  contractYaml: string;
  contentDigest: string;
  dependsOn: string[];
  description: string;
  domain: string;
  eligibleStages: StageKey[];
  evidenceRequired: string[];
  executionAuthority: OkfExecutionAuthority;
  failureRoutes: string[];
  kenteDomain: KenteSkillDomain;
  method: "workbench" | "bmad" | "openspec" | "hybrid";
  methodRole?: string;
  id: string;
  owner: string;
  path: string;
  priority: number;
  promptSignals: string[];
  requiresPromptSignal: boolean;
  requiredEvidence: string[];
  resource: string;
  retestTriggers: string[];
  riskLevel: OkfRiskLevel;
  sourceUrls: string[];
  stage: StageKey | "shared";
  status: "draft" | "active" | "deprecated";
  subagentRoles: string[];
  successCriteria: string[];
  tags: string[];
  taskTypes: string[];
  targetDocuments: string[];
  targetSections: string[];
  title: string;
  version: string;
  verificationRequired: boolean;
  verificationTestTypes: string[];
  workflowIds: string[];
};

export type OkfSkillSelectionContext = {
  currentDocumentId?: string;
  prompt?: string;
  selectedSectionId?: string;
  stage: StageKey;
  stageSkillId?: string;
};

export type OkfValidationFinding = { file: string; level: "error" | "warning"; message: string };

export function getOkfSkillsRoot() {
  return path.resolve(process.env.OKF_SKILLS_ROOT ?? path.join(process.cwd(), "agent-knowledge"));
}

export async function listOkfSkills() {
  const root = getOkfSkillsRoot();
  const files = await walkMarkdown(root);
  const skills: OkfSkill[] = [];
  for (const file of files) {
    if (RESERVED_FILES.has(path.basename(file))) {
      continue;
    }
    const parsed = await parseConcept(root, file);
    if (!isAgentSkillType(parsed.frontmatter.type)) {
      continue;
    }
    const metadata = objectValue(parsed.frontmatter.metadata);
    const spec = objectValue(parsed.frontmatter.spec);
    const applicability = objectValue(spec.applicability);
    const workbench = objectValue(applicability.workbench);
    const tools = objectValue(spec.tools);
    const execution = objectValue(spec.execution);
    const approval = objectValue(execution.approval);
    const dependencies = objectValue(spec.dependencies);
    const outcomes = objectValue(spec.outcomes);
    const verification = objectValue(parsed.frontmatter.verification);
    const id = stringValue(workbench.skillId) ?? stringValue(parsed.frontmatter.skill_id) ?? path.basename(file, ".md");
    const stage = stageValue(workbench.stage ?? parsed.frontmatter.stage);
    const domain = stringValue(workbench.domain) ?? stringValue(parsed.frontmatter.domain) ?? inferDomain(root, file, stage);
    const version = stringValue(metadata.version) ?? stringValue(parsed.frontmatter.version) ?? "0.1.0";
    const status = statusValue(metadata.status ?? parsed.frontmatter.status);
    const executionAuthority = executionAuthorityValue(workbench.executionAuthority ?? parsed.frontmatter.execution_authority);
    const kenteDomain = kenteDomainValue(metadata.domain, domain);
    const resource = stringValue(parsed.frontmatter.resource) ?? buildSkillResource(kenteDomain, metadataName(id));
    skills.push({
      agentMode: (workbench.agentMode ?? parsed.frontmatter.agent_mode) === "multi_agent_review" ? "multi_agent_review" : "single_agent",
      allowedAgents: stringList(spec.allowedAgents),
      allowedTools: firstStringList(tools.allowed, parsed.frontmatter.allowed_tools),
      approvalMode: approvalModeValue(approval.mode),
      artifactKinds: firstStringList(workbench.artifactKinds, parsed.frontmatter.artifact_kinds),
      body: parsed.body.trim(),
      contractYaml: YAML.stringify(parsed.frontmatter).trim(),
      contentDigest: createHash("sha256").update(parsed.raw).digest("hex"),
      dependsOn: firstStringList(workbench.dependencySkillIds, parsed.frontmatter.depends_on),
      description: stringValue(parsed.frontmatter.description) ?? "",
      domain,
      eligibleStages: stageList(workbench.eligibleStages ?? parsed.frontmatter.eligible_stages, stage),
      evidenceRequired: stringList(verification.evidenceRequired),
      executionAuthority,
      failureRoutes: firstStringList(outcomes.failureCriteria, parsed.frontmatter.failure_routes),
      kenteDomain,
      method: methodValue(workbench.method ?? parsed.frontmatter.method),
      methodRole: stringValue(workbench.methodRole) ?? stringValue(parsed.frontmatter.method_role),
      id,
      owner: stringValue(metadata.owner) ?? ownerForDomain(domain),
      path: path.relative(root, file),
      priority: numberValue(workbench.priority ?? parsed.frontmatter.priority, 50),
      promptSignals: firstStringList(workbench.promptSignals, parsed.frontmatter.prompt_signals),
      requiresPromptSignal: (workbench.requiresPromptSignal ?? parsed.frontmatter.requires_prompt_signal) === true,
      requiredEvidence: firstStringList(spec.preconditions, parsed.frontmatter.required_evidence),
      resource,
      retestTriggers: stringList(verification.retestTriggers),
      riskLevel: riskLevelValue(metadata.riskLevel, executionAuthority),
      sourceUrls: firstStringList(workbench.sourceUrls, parsed.frontmatter.source_urls),
      stage,
      status,
      subagentRoles: firstStringList(workbench.subagentRoles, parsed.frontmatter.subagent_roles),
      successCriteria: firstStringList(outcomes.successCriteria, parsed.frontmatter.success_criteria),
      tags: stringList(parsed.frontmatter.tags),
      taskTypes: stringList(spec.taskTypes),
      targetDocuments: firstStringList(workbench.targetDocuments, parsed.frontmatter.target_documents),
      targetSections: firstStringList(workbench.targetSections, parsed.frontmatter.target_sections),
      title: stringValue(parsed.frontmatter.title) ?? id,
      version,
      verificationRequired: verification.required !== false,
      verificationTestTypes: stringList(verification.requiredTestTypes),
      workflowIds: firstStringList(workbench.workflowIds, parsed.frontmatter.workflow_ids),
    });
  }
  return skills.sort((a, b) => a.title.localeCompare(b.title));
}

export async function getOkfSkill(skillId: string) {
  return (await listOkfSkills()).find((skill) => skill.id === skillId);
}

export async function formatOkfSkillForPrompt(skillId?: string) {
  if (!skillId) {
    return undefined;
  }
  const skill = await getOkfSkill(skillId);
  if (!skill || skill.status !== "active") {
    return undefined;
  }
  return [
    `OKF skill: ${skill.title} (${skill.id} v${skill.version})`,
    `Canonical resource: ${skill.resource}. Owner: ${skill.owner}. Risk: ${skill.riskLevel}.`,
    `KENTE domain: ${skill.kenteDomain}. Allowed agents: ${skill.allowedAgents.join(", ") || "stage-routed agent"}.`,
    `Method: ${skill.method}${skill.methodRole ? ` / ${skill.methodRole}` : ""}.`,
    `Execution mode: ${skill.agentMode}.`,
    `Domain: ${skill.domain}. Eligible stages: ${skill.eligibleStages.join(", ") || "none"}.`,
    `Execution authority: ${skill.executionAuthority}. Content digest: sha256:${skill.contentDigest}.`,
    `Allowed tools: ${skill.allowedTools.join(", ") || "none"}.`,
    `Eligible subagent roles: ${skill.subagentRoles.join(", ") || "none"}.`,
    `Skill purpose: ${skill.description}`,
    `Workflow IDs: ${skill.workflowIds.join(", ") || "none"}.`,
    `Source URLs: ${skill.sourceUrls.join(", ") || "none"}.`,
    `Required evidence: ${skill.requiredEvidence.join("; ") || "none declared"}.`,
    `Success criteria: ${skill.successCriteria.join("; ") || "use the skill output contract"}.`,
    `Failure routes: ${skill.failureRoutes.join("; ") || "block and request governed clarification"}.`,
    `Verification: ${skill.verificationRequired ? "required" : "optional"}; ${skill.verificationTestTypes.join(", ") || "no test types declared"}.`,
    "Skill instructions:",
    skill.body,
  ].join("\n");
}

export async function selectOkfSkillsForContext(context: OkfSkillSelectionContext) {
  const active = (await listOkfSkills()).filter((skill) => skill.status === "active");
  const selected: OkfSkill[] = [];
  const add = (skill: OkfSkill | undefined) => {
    if (skill && !selected.some((candidate) => candidate.id === skill.id)) {
      selected.push(skill);
    }
  };

  add(active.find((skill) => skill.id === "governed-proposal-protocol"));
  add(active.find((skill) => skill.id === "method-routing-and-handoff"));
  add(active.find((skill) => skill.id === context.stageSkillId));

  const prompt = (context.prompt ?? "").toLowerCase();
  const overlays = active
    .filter((skill) => isEligibleForStage(skill, context.stage))
    .filter((skill) => (skill.method !== "workbench" || skill.requiresPromptSignal) && skill.id !== context.stageSkillId)
    .map((skill) => ({ score: scoreContextualSkill(skill, context, prompt), skill }))
    .filter((candidate) => candidate.score >= 0)
    .sort((a, b) => b.score - a.score || b.skill.priority - a.skill.priority || a.skill.title.localeCompare(b.skill.title))
    .slice(0, 4);
  overlays.forEach(({ skill }) => add(skill));
  return selected;
}

export async function buildOkfSkillContext(context: OkfSkillSelectionContext) {
  const skills = await selectOkfSkillsForContext(context);
  const blocks = await Promise.all(skills.map((skill) => formatOkfSkillForPrompt(skill.id)));
  return {
    prompt: [
      "Selected OKF skill stack (shared governance -> stage charter -> contextual method overlays):",
      ...blocks.filter((block): block is string => Boolean(block)).map((block) => `\n---\n${block}`),
    ].join("\n"),
    skills,
  };
}

export async function validateOkfSkillBundle() {
  const root = getOkfSkillsRoot();
  const findings: OkfValidationFinding[] = [];
  const files = await walkMarkdown(root).catch(() => [] as string[]);
  if (!files.length) {
    return { findings: [{ file: root, level: "error" as const, message: "OKF bundle contains no Markdown files." }], valid: false };
  }
  for (const file of files) {
    const relative = path.relative(root, file);
    const basename = path.basename(file);
    const raw = await fs.readFile(file, "utf8");
    if (basename === "index.md") {
      if (!raw.trim()) {
        findings.push({ file: relative, level: "warning", message: "Index file is empty." });
      }
      continue;
    }
    if (basename === "log.md") {
      continue;
    }
    try {
      const parsed = parseMarkdownConcept(raw);
      if (!stringValue(parsed.frontmatter.type)) {
        findings.push({ file: relative, level: "error", message: "Missing required OKF frontmatter field: type." });
      }
      if (isAgentSkillType(parsed.frontmatter.type)) {
        const canonical = parsed.frontmatter.type === "agent_skill";
        const metadata = objectValue(parsed.frontmatter.metadata);
        const spec = objectValue(parsed.frontmatter.spec);
        const applicability = objectValue(spec.applicability);
        const workbench = objectValue(applicability.workbench);
        const execution = objectValue(spec.execution);
        const verification = objectValue(parsed.frontmatter.verification);
        const lifecycle = objectValue(parsed.frontmatter.lifecycle);
        const skillId = stringValue(workbench.skillId) ?? stringValue(parsed.frontmatter.skill_id);
        if (canonical) {
          for (const [field, value] of [
            ["apiVersion", parsed.frontmatter.apiVersion],
            ["kind", parsed.frontmatter.kind],
            ["resource", parsed.frontmatter.resource],
            ["metadata.name", metadata.name],
            ["metadata.version", metadata.version],
            ["metadata.status", metadata.status],
            ["metadata.owner", metadata.owner],
            ["metadata.domain", metadata.domain],
            ["metadata.riskLevel", metadata.riskLevel],
            ["spec.applicability.workbench.skillId", workbench.skillId],
            ["spec.applicability.workbench.stage", workbench.stage],
            ["lifecycle.createdAt", lifecycle.createdAt],
            ["lifecycle.lastReviewedAt", lifecycle.lastReviewedAt],
          ] as Array<[string, unknown]>) {
            if (!stringValue(value)) {
              findings.push({ file: relative, level: "error", message: `KENTE Skill is missing ${field}.` });
            }
          }
          if (parsed.frontmatter.apiVersion !== "okf.kente/v1") {
            findings.push({ file: relative, level: "error", message: "apiVersion must be okf.kente/v1." });
          }
          if (parsed.frontmatter.kind !== "Skill") {
            findings.push({ file: relative, level: "error", message: "kind must be Skill." });
          }
          const resource = stringValue(parsed.frontmatter.resource);
          if (resource && !/^skill:\/\/kente-sdlc\/(paragon|microfrontend|microservice|testing|qa)\/[a-z0-9][a-z0-9-]*$/.test(resource)) {
            findings.push({ file: relative, level: "error", message: "resource must be a canonical skill://kente-sdlc/<domain>/<skill-name> URI." });
          }
          if (!isKenteDomain(metadata.domain)) {
            findings.push({ file: relative, level: "error", message: "metadata.domain must be paragon, microfrontend, microservice, testing, or qa." });
          }
          if (!isRiskLevel(metadata.riskLevel)) {
            findings.push({ file: relative, level: "error", message: "metadata.riskLevel must be low, medium, high, or critical." });
          }
          if (!stringList(spec.allowedAgents).length) {
            findings.push({ file: relative, level: "error", message: "spec.allowedAgents must contain at least one governed agent URI." });
          }
          if (!stringList(spec.taskTypes).length) {
            findings.push({ file: relative, level: "error", message: "spec.taskTypes must contain at least one supported task." });
          }
          if (!Array.isArray(objectValue(spec.procedure).steps) || !(objectValue(spec.procedure).steps as unknown[]).length) {
            findings.push({ file: relative, level: "error", message: "spec.procedure.steps must contain the governed procedure." });
          }
          if (execution.requiresAuthentication !== true || !stringValue(objectValue(execution.idempotency).strategy)) {
            findings.push({ file: relative, level: "error", message: "spec.execution must require authentication and declare an idempotency strategy." });
          }
          if (verification.required !== true || !stringList(verification.requiredTestTypes).length) {
            findings.push({ file: relative, level: "error", message: "verification must be required and declare test types." });
          }
          const observability = objectValue(spec.observability);
          for (const field of ["traceRequired", "recordSkillVersion", "recordAgentVersion", "recordToolVersions", "recordModelVersions", "recordDecisionEvidence", "piiRedactionRequired"]) {
            if (observability[field] !== true) {
              findings.push({ file: relative, level: "error", message: `spec.observability.${field} must be true.` });
            }
          }
        } else {
          for (const required of ["skill_id", "stage", "version", "status", "agent_mode"]) {
            if (!stringValue(parsed.frontmatter[required])) {
              findings.push({ file: relative, level: "error", message: `Agent Skill is missing ${required}.` });
            }
          }
        }
        if (skillId && !SAFE_SKILL_ID.test(skillId)) {
          findings.push({ file: relative, level: "error", message: "skill_id must be a lowercase slug with at most one domain prefix." });
        }
        const domain = stringValue(workbench.domain) ?? stringValue(parsed.frontmatter.domain);
        if (domain && !SAFE_DOMAIN.test(domain)) {
          findings.push({ file: relative, level: "error", message: "domain must be a lowercase slug." });
        }
        for (const stage of firstStringList(workbench.eligibleStages, parsed.frontmatter.eligible_stages)) {
          if (!isStageKey(stage)) {
            findings.push({ file: relative, level: "error", message: `eligible_stages contains invalid stage: ${stage}.` });
          }
        }
        const method = methodValue(workbench.method ?? parsed.frontmatter.method);
        if (method !== "workbench" && !firstStringList(workbench.sourceUrls, parsed.frontmatter.source_urls).length) {
          findings.push({ file: relative, level: "error", message: "Method skill must declare at least one source_urls entry." });
        }
        const hasPurpose = /^#{1,2} Purpose\b/m.test(parsed.body);
        const hasProcedure = /^# Detailed procedure\b/m.test(parsed.body) || /^#{1,2} (Workflow|Operating Rules)\b/m.test(parsed.body);
        if (!hasPurpose || !hasProcedure) {
          findings.push({
            file: relative,
            level: "warning",
            message: "Agent Skill should contain a Purpose and Detailed procedure, Workflow, or Operating Rules section.",
          });
        }
      }
    } catch (error) {
      findings.push({ file: relative, level: "error", message: error instanceof Error ? error.message : "Invalid YAML frontmatter." });
    }
  }
  return { findings, valid: !findings.some((finding) => finding.level === "error") };
}

export async function writeOkfSkillRevision(input: {
  agentMode: "single_agent" | "multi_agent_review";
  allowedAgents?: string[];
  allowedTools: string[];
  approvalMode?: OkfApprovalMode;
  artifactKinds?: string[];
  body: string;
  dependsOn?: string[];
  description: string;
  domain?: string;
  eligibleStages?: StageKey[];
  executionAuthority?: OkfExecutionAuthority;
  failureRoutes?: string[];
  id: string;
  kenteDomain?: KenteSkillDomain;
  method?: OkfSkill["method"];
  methodRole?: string;
  owner?: string;
  priority?: number;
  promptSignals?: string[];
  requiresPromptSignal?: boolean;
  requiredEvidence?: string[];
  riskLevel?: OkfRiskLevel;
  sourceUrls?: string[];
  stage: StageKey | "shared";
  status: "draft" | "active" | "deprecated";
  subagentRoles: string[];
  successCriteria?: string[];
  taskTypes?: string[];
  targetDocuments?: string[];
  targetSections?: string[];
  title: string;
  version: string;
  workflowIds?: string[];
}) {
  if (!SAFE_SKILL_ID.test(input.id)) {
    throw new Error("Skill id must use lowercase slugs and may include one domain prefix.");
  }
  const root = getOkfSkillsRoot();
  const existingSkill = await getOkfSkill(input.id);
  const domain = input.domain ?? existingSkill?.domain ?? input.stage;
  if (!SAFE_DOMAIN.test(domain)) {
    throw new Error("Skill domain must use lowercase letters, numbers, and hyphens only.");
  }
  const directory = path.join(root, "skills", domain);
  const target = path.join(directory, `${input.id.split("/").at(-1)}.md`);
  await fs.mkdir(directory, { recursive: true });
  const existingPath = existingSkill ? path.join(root, existingSkill.path) : target;
  const existing = await fs.readFile(existingPath, "utf8").then(parseMarkdownConcept).catch(() => undefined);
  const resources = new Map((await listOkfSkills()).map((skill) => [skill.id, skill.resource]));
  const frontmatter = buildKenteFrontmatter({
    ...input,
    approvalMode: input.approvalMode ?? existingSkill?.approvalMode,
    allowedAgents: input.allowedAgents ?? existingSkill?.allowedAgents,
    artifactKinds: input.artifactKinds ?? existingSkill?.artifactKinds,
    dependsOn: input.dependsOn ?? existingSkill?.dependsOn,
    domain,
    eligibleStages: input.eligibleStages ?? existingSkill?.eligibleStages,
    executionAuthority: input.executionAuthority ?? existingSkill?.executionAuthority,
    failureRoutes: input.failureRoutes ?? existingSkill?.failureRoutes,
    kenteDomain: input.kenteDomain ?? existingSkill?.kenteDomain,
    method: input.method ?? existingSkill?.method,
    methodRole: input.methodRole ?? existingSkill?.methodRole,
    owner: input.owner ?? existingSkill?.owner,
    priority: input.priority ?? existingSkill?.priority,
    promptSignals: input.promptSignals ?? existingSkill?.promptSignals,
    requiredEvidence: input.requiredEvidence ?? existingSkill?.requiredEvidence,
    requiresPromptSignal: input.requiresPromptSignal ?? existingSkill?.requiresPromptSignal,
    riskLevel: input.riskLevel ?? existingSkill?.riskLevel,
    sourceUrls: input.sourceUrls ?? existingSkill?.sourceUrls,
    successCriteria: input.successCriteria ?? existingSkill?.successCriteria,
    targetDocuments: input.targetDocuments ?? existingSkill?.targetDocuments,
    targetSections: input.targetSections ?? existingSkill?.targetSections,
    taskTypes: input.taskTypes ?? existingSkill?.taskTypes,
    workflowIds: input.workflowIds ?? existingSkill?.workflowIds,
  }, existing?.frontmatter, resources);
  await fs.writeFile(target, `---\n${YAML.stringify(frontmatter).trim()}\n---\n\n${normalizeDetailedProcedure(input.body)}\n`, "utf8");
  if (existingSkill && existingPath !== target) {
    await fs.unlink(existingPath);
  }
  await regenerateIndexes(root);
  await appendOkfLog(root, `**Update**: Saved ${input.status} skill [${input.title}](/skills/${domain}/${path.basename(target)}) v${input.version}.`);
  return getOkfSkill(input.id);
}

export async function migrateOkfSkillBundleToKenteV1() {
  const root = getOkfSkillsRoot();
  const skills = await listOkfSkills();
  const resources = new Map(skills.map((skill) => [skill.id, buildSkillResource(skill.kenteDomain, metadataName(skill.id))]));
  for (const skill of skills) {
    const file = path.join(root, skill.path);
    const parsed = parseMarkdownConcept(await fs.readFile(file, "utf8"));
    const frontmatter = buildKenteFrontmatter(skill, parsed.frontmatter, resources);
    await fs.writeFile(
      file,
      `---\n${YAML.stringify(frontmatter).trim()}\n---\n\n${normalizeDetailedProcedure(skill.body)}\n`,
      "utf8",
    );
  }
  await regenerateIndexes(root);
  await appendOkfLog(root, `**Migration**: Normalized ${skills.length} skills to the okf.kente/v1 contract.`);
  return { migrated: skills.length };
}

type KenteFrontmatterInput = {
  agentMode: OkfSkill["agentMode"];
  allowedAgents?: string[];
  allowedTools: string[];
  approvalMode?: OkfApprovalMode;
  artifactKinds?: string[];
  dependsOn?: string[];
  description: string;
  domain?: string;
  eligibleStages?: StageKey[];
  executionAuthority?: OkfExecutionAuthority;
  failureRoutes?: string[];
  id: string;
  kenteDomain?: KenteSkillDomain;
  method?: OkfSkill["method"];
  methodRole?: string;
  owner?: string;
  priority?: number;
  promptSignals?: string[];
  requiredEvidence?: string[];
  requiresPromptSignal?: boolean;
  riskLevel?: OkfRiskLevel;
  sourceUrls?: string[];
  stage: OkfSkill["stage"];
  status: OkfSkill["status"];
  subagentRoles: string[];
  successCriteria?: string[];
  tags?: string[];
  targetDocuments?: string[];
  targetSections?: string[];
  taskTypes?: string[];
  title: string;
  version: string;
  workflowIds?: string[];
};

function buildKenteFrontmatter(
  input: KenteFrontmatterInput,
  existing: Record<string, unknown> | undefined,
  resources: Map<string, string>,
) {
  const existingMetadata = objectValue(existing?.metadata);
  const existingSpec = objectValue(existing?.spec);
  const existingApplicability = objectValue(existingSpec.applicability);
  const existingWorkbench = objectValue(existingApplicability.workbench);
  const existingInputs = objectValue(existingSpec.inputs);
  const existingOutputs = objectValue(existingSpec.outputs);
  const existingDependencies = objectValue(existingSpec.dependencies);
  const existingTools = objectValue(existingSpec.tools);
  const existingProcedure = objectValue(existingSpec.procedure);
  const existingExecution = objectValue(existingSpec.execution);
  const existingRetry = objectValue(existingExecution.retry);
  const existingIdempotency = objectValue(existingExecution.idempotency);
  const existingApproval = objectValue(existingExecution.approval);
  const existingOutcomes = objectValue(existingSpec.outcomes);
  const existingFailureHandling = objectValue(existingSpec.failureHandling);
  const existingFailureRoutes = objectValue(existingFailureHandling.routes);
  const existingObservability = objectValue(existingSpec.observability);
  const existingVerification = objectValue(existing?.verification);
  const existingModelPolicy = objectValue(existingVerification.modelPolicy);
  const existingPassCriteria = objectValue(existingVerification.passCriteria);
  const existingLifecycle = objectValue(existing?.lifecycle);
  const existingCompatibility = objectValue(existingLifecycle.compatibility);
  const domain = input.domain ?? stringValue(existingWorkbench.domain) ?? input.stage;
  const authority = input.executionAuthority ?? executionAuthorityValue(existingWorkbench.executionAuthority);
  const kenteDomain = input.kenteDomain ?? kenteDomainValue(existingMetadata.domain, domain);
  const name = metadataName(input.id);
  const owner = input.owner ?? stringValue(existingMetadata.owner) ?? ownerForDomain(domain);
  const riskLevel = input.riskLevel ?? riskLevelValue(existingMetadata.riskLevel, authority);
  const allowedAgents = input.allowedAgents?.length
    ? input.allowedAgents
    : stringList(existingSpec.allowedAgents).length
      ? stringList(existingSpec.allowedAgents)
      : agentsForSkill(input.stage, input.eligibleStages ?? []);
  const taskTypes = input.taskTypes?.length
    ? [...input.taskTypes]
    : stringList(existingSpec.taskTypes).length
      ? [...stringList(existingSpec.taskTypes)]
      : input.workflowIds?.length
        ? [...input.workflowIds]
        : [input.methodRole ?? input.id.replace("/", "-")];
  const artifactKinds = input.artifactKinds ?? stringList(existingWorkbench.artifactKinds);
  const outputArtifacts = artifactKinds.map((artifact) => `artifact://kente-sdlc/${slugValue(artifact)}`);
  const dependencyIds = input.dependsOn ?? stringList(existingWorkbench.dependencySkillIds);
  const dependencyResources = dependencyIds.map((dependency) => resources.get(dependency) ?? dependencySkillResource(dependency));
  const stateChanging = authority === "execute" || authority === "attest";
  const approvalMode = input.approvalMode ?? approvalModeValue(existingApproval.mode, authority);
  const timestamp = stringValue(existing?.timestamp) ?? new Date().toISOString();
  const createdAt = stringValue(existingLifecycle.createdAt) ?? timestamp.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const failureCriteria = input.failureRoutes ?? stringList(existingOutcomes.failureCriteria);
  const tags = uniqueStrings([
    ...(input.tags ?? stringList(existing?.tags)),
    domain,
    kenteDomain,
    ...(kenteDomain === "testing" ? ["tdd"] : []),
  ]);

  return {
    type: "agent_skill",
    title: input.title,
    description: input.description,
    resource: buildSkillResource(kenteDomain, name),
    tags,
    timestamp,
    apiVersion: "okf.kente/v1",
    kind: "Skill",
    metadata: {
      ...existingMetadata,
      name,
      version: input.version,
      status: input.status,
      owner,
      domain: kenteDomain,
      riskLevel,
    },
    spec: {
      ...existingSpec,
      allowedAgents,
      taskTypes,
      applicability: {
        ...existingApplicability,
        workbench: {
          ...existingWorkbench,
          skillId: input.id,
          stage: input.stage,
          domain,
          eligibleStages: input.eligibleStages ?? stringList(existingWorkbench.eligibleStages),
          agentMode: input.agentMode,
          method: input.method ?? methodValue(existingWorkbench.method),
          methodRole: input.methodRole ?? stringValue(existingWorkbench.methodRole),
          priority: input.priority ?? numberValue(existingWorkbench.priority, 50),
          targetDocuments: input.targetDocuments ?? stringList(existingWorkbench.targetDocuments),
          targetSections: input.targetSections ?? stringList(existingWorkbench.targetSections),
          promptSignals: input.promptSignals ?? stringList(existingWorkbench.promptSignals),
          requiresPromptSignal: input.requiresPromptSignal ?? existingWorkbench.requiresPromptSignal === true,
          workflowIds: [...(input.workflowIds ?? stringList(existingWorkbench.workflowIds))],
          artifactKinds,
          sourceUrls: input.sourceUrls ?? stringList(existingWorkbench.sourceUrls),
          subagentRoles: input.subagentRoles,
          dependencySkillIds: dependencyIds,
          executionAuthority: authority,
        },
      },
      inputs: {
        ...existingInputs,
        schemaRef: stringValue(existingInputs.schemaRef) ?? `schema://kente-sdlc/${name}-input@1.0.0`,
        requiredArtifacts: stringList(existingInputs.requiredArtifacts),
        artifacts: stringList(existingInputs.artifacts),
      },
      outputs: {
        ...existingOutputs,
        schemaRef: stringValue(existingOutputs.schemaRef) ?? `schema://kente-sdlc/${name}-output@1.0.0`,
        artifacts: outputArtifacts,
      },
      preconditions: input.requiredEvidence ?? stringList(existingSpec.preconditions),
      dependencies: {
        ...existingDependencies,
        skills: dependencyResources,
        policies: stringList(existingDependencies.policies),
        artifacts: stringList(existingDependencies.artifacts),
      },
      tools: {
        ...existingTools,
        allowed: input.allowedTools,
        denied: stringList(existingTools.denied).length
          ? stringList(existingTools.denied)
          : stateChanging
            ? ["approval_mutation"]
            : ["direct_external_write", "approval_mutation"],
      },
      procedure: {
        ...existingProcedure,
        steps: Array.isArray(existingProcedure.steps) && existingProcedure.steps.length
          ? existingProcedure.steps
          : [
              { id: "validate-inputs", action: "Validate the mandatory inputs and preconditions." },
              { id: "execute-task", action: "Execute the approved task procedure." },
              { id: "verify-outcome", action: "Verify artifacts, tests and semantic success." },
            ],
      },
      execution: {
        ...existingExecution,
        stateChanging,
        requiresAuthentication: true,
        environments: stringList(existingExecution.environments).length
          ? stringList(existingExecution.environments)
          : ["development", "test"],
        timeoutSeconds: numberValue(existingExecution.timeoutSeconds, 900),
        retry: {
          ...existingRetry,
          automatic: existingRetry.automatic === true,
          maximumAttempts: numberValue(existingRetry.maximumAttempts, 1),
        },
        idempotency: {
          ...existingIdempotency,
          required: true,
          strategy: stringValue(existingIdempotency.strategy) ?? idempotencyStrategy(authority),
        },
        approval: {
          ...existingApproval,
          mode: approvalMode,
          approvers: stringList(existingApproval.approvers).length ? stringList(existingApproval.approvers) : [owner],
        },
      },
      policies: stringList(existingSpec.policies).length
        ? stringList(existingSpec.policies)
        : ["policy://kente-sdlc/governed-proposal", "policy://kente-sdlc/human-approval"],
      outcomes: {
        ...existingOutcomes,
        responseSchemaRef:
          stringValue(existingOutcomes.responseSchemaRef) ?? `schema://kente-sdlc/${name}-output@1.0.0`,
        successCriteria: input.successCriteria ?? stringList(existingOutcomes.successCriteria),
        failureCriteria,
        businessOutcomeConfirmation:
          stringValue(existingOutcomes.businessOutcomeConfirmation) ?? "artifact_validated",
      },
      failureHandling: {
        ...existingFailureHandling,
        routes: {
          ...existingFailureRoutes,
          missing_input: stringValue(existingFailureRoutes.missing_input) ?? "block_and_report",
          failed_test: stringValue(existingFailureRoutes.failed_test) ?? "return_for_correction",
        },
      },
      observability: {
        ...existingObservability,
        traceRequired: true,
        recordSkillVersion: true,
        recordAgentVersion: true,
        recordToolVersions: true,
        recordModelVersions: true,
        recordDecisionEvidence: true,
        piiRedactionRequired: true,
      },
    },
    verification: {
      ...existingVerification,
      required: true,
      strategyRef:
        stringValue(existingVerification.strategyRef) ?? `test-strategy://kente-sdlc/${name}@1.0.0`,
      requiredTestTypes: stringList(existingVerification.requiredTestTypes).length
        ? stringList(existingVerification.requiredTestTypes)
        : ["schema", "behavioural-eval"],
      testSuites: stringList(existingVerification.testSuites).length
        ? stringList(existingVerification.testSuites)
        : [`test-suite://kente-sdlc/${name}@1.0.0`],
      evalSuites: stringList(existingVerification.evalSuites).length
        ? stringList(existingVerification.evalSuites)
        : [`eval-suite://kente-sdlc/${name}@1.0.0`],
      harnessProfiles: stringList(existingVerification.harnessProfiles).length
        ? stringList(existingVerification.harnessProfiles)
        : ["harness://kente-sdlc/sdlc-eval-runner@1.0.0"],
      modelPolicy: {
        ...existingModelPolicy,
        mode: stringValue(existingModelPolicy.mode) ?? modelPolicyMode(authority),
        allowedProfiles: stringList(existingModelPolicy.allowedProfiles).length
          ? stringList(existingModelPolicy.allowedProfiles)
          : ["model-profile://kente-sdlc/gpt-5.6-luna"],
        minimumTrials: numberValue(existingModelPolicy.minimumTrials, 1),
      },
      passCriteria: {
        ...existingPassCriteria,
        minimumPassRate: numberValue(existingPassCriteria.minimumPassRate, 0.95),
        maximumCriticalFailures: numberValue(existingPassCriteria.maximumCriticalFailures, 0),
        maximumHighSeverityFailures: numberValue(existingPassCriteria.maximumHighSeverityFailures, 0),
        allDeterministicTestsMustPass: existingPassCriteria.allDeterministicTestsMustPass !== false,
      },
      evidenceRequired: stringList(existingVerification.evidenceRequired).length
        ? stringList(existingVerification.evidenceRequired)
        : ["test-report", "eval-report", "redacted-traces"],
      retestTriggers: stringList(existingVerification.retestTriggers).length
        ? stringList(existingVerification.retestTriggers)
        : ["skill_changed", "agent_changed", "model_changed"],
      attestationRequired: existingVerification.attestationRequired !== false,
    },
    lifecycle: {
      ...existingLifecycle,
      createdAt,
      lastReviewedAt: today,
      reviewCycle: stringValue(existingLifecycle.reviewCycle) ?? "P6M",
      changeAuthority: stringList(existingLifecycle.changeAuthority).length
        ? stringList(existingLifecycle.changeAuthority)
        : [owner],
      compatibility: {
        ...existingCompatibility,
        okfProfile: "1.0.0",
      },
    },
  };
}

async function parseConcept(root: string, file: string) {
  const raw = await fs.readFile(file, "utf8");
  return { ...parseMarkdownConcept(raw), raw };
}

function parseMarkdownConcept(raw: string) {
  const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!match) {
    throw new Error("Concept must start with a YAML frontmatter block.");
  }
  const frontmatter = YAML.parse(match[1]);
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    throw new Error("YAML frontmatter must be an object.");
  }
  return { body: match[2] ?? "", frontmatter: frontmatter as Record<string, unknown> };
}

async function walkMarkdown(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const resolved = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkMarkdown(resolved)));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(resolved);
    }
  }
  return files;
}

async function regenerateIndexes(root: string) {
  const directories = new Set<string>([root]);
  for (const file of await walkMarkdown(root)) {
    directories.add(path.dirname(file));
  }
  for (const directory of directories) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const lines: string[] = ["# Knowledge index", ""];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === "index.md" || entry.name === "log.md") continue;
      if (entry.isDirectory()) {
        lines.push(`* [${entry.name}](${entry.name}/index.md) - Knowledge group.`);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        try {
          const concept = parseMarkdownConcept(await fs.readFile(path.join(directory, entry.name), "utf8"));
          const title = stringValue(concept.frontmatter.title) ?? entry.name.replace(/\.md$/, "");
          const description = stringValue(concept.frontmatter.description) ?? "Knowledge concept.";
          lines.push(`* [${title}](${entry.name}) - ${description}`);
        } catch {
          lines.push(`* [${entry.name.replace(/\.md$/, "")}](${entry.name}) - Unvalidated concept.`);
        }
      }
    }
    await fs.writeFile(path.join(directory, "index.md"), `${lines.join("\n")}\n`, "utf8");
  }
}

async function appendOkfLog(root: string, entry: string) {
  const file = path.join(root, "log.md");
  const date = new Date().toISOString().slice(0, 10);
  const existing = await fs.readFile(file, "utf8").catch(() => "# Directory Update Log\n");
  if (existing.includes(`* ${entry}`)) return;
  const heading = `## ${date}`;
  const next = existing.includes(heading)
    ? existing.replace(heading, `${heading}\n* ${entry}`)
    : `${existing.trimEnd()}\n\n${heading}\n* ${entry}\n`;
  await fs.writeFile(file, next, "utf8");
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function firstStringList(...values: unknown[]) {
  for (const value of values) {
    const items = stringList(value);
    if (items.length) return items;
  }
  return [];
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function isAgentSkillType(value: unknown) {
  return value === "Agent Skill" || value === "agent_skill";
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function numberValue(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function methodValue(value: unknown): OkfSkill["method"] {
  return value === "bmad" || value === "openspec" || value === "hybrid" ? value : "workbench";
}

function executionAuthorityValue(value: unknown): OkfExecutionAuthority {
  return value === "execute" || value === "independently_verify" || value === "attest" ? value : "propose";
}

function isKenteDomain(value: unknown): value is KenteSkillDomain {
  return value === "paragon" || value === "microfrontend" || value === "microservice" || value === "testing" || value === "qa";
}

function kenteDomainValue(value: unknown, workbenchDomain: string): KenteSkillDomain {
  if (isKenteDomain(value)) return value;
  if (workbenchDomain === "testing") return "testing";
  if (workbenchDomain === "qa" || workbenchDomain === "quality") return "qa";
  if (workbenchDomain === "paragon") return "paragon";
  if (workbenchDomain === "microfrontend") return "microfrontend";
  return "microservice";
}

function isRiskLevel(value: unknown): value is OkfRiskLevel {
  return value === "low" || value === "medium" || value === "high" || value === "critical";
}

function riskLevelValue(value: unknown, authority: OkfExecutionAuthority): OkfRiskLevel {
  if (isRiskLevel(value)) return value;
  if (authority === "attest") return "critical";
  if (authority === "execute" || authority === "independently_verify") return "high";
  return "medium";
}

function approvalModeValue(value: unknown, authority: OkfExecutionAuthority = "propose"): OkfApprovalMode {
  if (value === "none" || value === "before_execution" || value === "before_merge" || value === "before_release") {
    return value;
  }
  if (authority === "execute") return "before_execution";
  if (authority === "attest") return "before_release";
  if (authority === "independently_verify") return "none";
  return "before_merge";
}

function isStageKey(value: unknown): value is StageKey {
  return value === "standards" || value === "business" || value === "hla" || value === "quality";
}

function stageList(value: unknown, stage: OkfSkill["stage"]): StageKey[] {
  const configured = stringList(value).filter(isStageKey);
  if (configured.length) return configured;
  return stage === "shared" ? [] : [stage];
}

function inferDomain(root: string, file: string, stage: OkfSkill["stage"]) {
  const relative = path.relative(path.join(root, "skills"), file);
  const directory = relative.split(path.sep)[0];
  return SAFE_DOMAIN.test(directory) ? directory : stage;
}

function metadataName(skillId: string) {
  const parts = skillId.split("/");
  if (parts.length === 2 && (parts[0] === "testing" || parts[0] === "qa")) return slugValue(parts[1]);
  return slugValue(parts.join("-"));
}

function slugValue(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "skill";
}

function buildSkillResource(domain: KenteSkillDomain, name: string) {
  return `skill://kente-sdlc/${domain}/${slugValue(name)}`;
}

function dependencySkillResource(skillId: string) {
  const [prefix, ...rest] = skillId.split("/");
  if (prefix === "testing") return buildSkillResource("testing", rest.join("-") || prefix);
  if (prefix === "qa" || prefix === "quality") return buildSkillResource("qa", rest.join("-") || prefix);
  return buildSkillResource("microservice", metadataName(skillId));
}

function ownerForDomain(domain: string) {
  const owners: Record<string, string> = {
    backlog: "product-delivery",
    business: "business-analysis",
    hla: "architecture-governance",
    qa: "quality-assurance",
    quality: "quality-assurance",
    standards: "architecture-governance",
    testing: "quality-engineering",
  };
  return owners[domain] ?? "kente-sdlc-governance";
}

function agentsForSkill(stage: OkfSkill["stage"], eligibleStages: StageKey[]) {
  const stages = uniqueStrings([...(stage === "shared" ? [] : [stage]), ...eligibleStages]);
  const agents = stages.flatMap((item) => {
    if (item === "standards") return ["standards-admin"];
    if (item === "business") return ["business-owner", "functional-analyst"];
    if (item === "hla") return ["architect"];
    return ["quality-engineer", "qa-lead"];
  });
  return uniqueStrings(agents.length ? agents : ["supervisor-agent"]).map((agent) => `agent://kente-sdlc/${agent}`);
}

function idempotencyStrategy(authority: OkfExecutionAuthority) {
  if (authority === "attest") return "attestation-id-and-skill-digest";
  if (authority === "execute") return "artifact-version-and-environment-key";
  return "skill-digest-and-input-artifact-digest";
}

function modelPolicyMode(authority: OkfExecutionAuthority) {
  return authority === "independently_verify" || authority === "attest" ? "judge" : "executor";
}

function normalizeDetailedProcedure(body: string) {
  const trimmed = body.trim();
  if (/^# Detailed procedure\b/m.test(trimmed)) return `${trimmed}\n`;
  let fenced = false;
  const demoted = (trimmed || "# Purpose\n\nDefine the governed purpose.\n\n# Workflow\n\n1. Execute the governed procedure.")
    .split("\n")
    .map((line) => {
      if (/^```/.test(line.trim())) fenced = !fenced;
      return !fenced && /^# /.test(line) ? `#${line}` : line;
    })
    .join("\n");
  return `# Detailed procedure\n\n${demoted.trim()}\n`;
}

function isEligibleForStage(skill: OkfSkill, stage: StageKey) {
  return skill.stage === stage || skill.eligibleStages.includes(stage);
}

function scoreContextualSkill(skill: OkfSkill, context: OkfSkillSelectionContext, prompt: string) {
  let score = skill.priority;
  const documentId = logicalId(context.currentDocumentId);
  const sectionId = logicalId(context.selectedSectionId);
  if (skill.targetDocuments.length) {
    if (!documentId || !skill.targetDocuments.includes(documentId)) {
      return -1;
    }
    score += 80;
  }
  if (skill.targetSections.length) {
    if (!sectionId || !skill.targetSections.includes(sectionId)) {
      return -1;
    }
    score += 100;
  }
  const signalMatches = skill.promptSignals.filter((signal) => prompt.includes(signal.toLowerCase())).length;
  if (skill.requiresPromptSignal && signalMatches === 0) {
    return -1;
  }
  score += signalMatches * 12;
  return score;
}

function logicalId(value?: string) {
  return value?.split("::").at(-1);
}

function statusValue(value: unknown): OkfSkill["status"] {
  return value === "draft" || value === "deprecated" ? value : "active";
}

function stageValue(value: unknown): OkfSkill["stage"] {
  return value === "standards" || value === "business" || value === "hla" || value === "quality" ? value : "shared";
}
