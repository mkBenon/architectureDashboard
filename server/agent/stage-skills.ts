import { BMAD_CONTRIBUTIONS } from "../../src/bmadCatalog.js";
import type { ProposedAction, StageAgentArtifactInstruction, StageAgentSectionRule, StageAgentSkill, StageKey } from "../types.js";

export const SUPERVISOR_AGENT = {
  agentKind: "supervisor",
  agentRole: "supervisor",
  description:
    "Routes workbench requests to the single best governed stage specialist before drafting.",
} as const;

const COMMON_GUARDRAILS = [
  "Create governed proposals only; never mutate sections directly.",
  "Never approve sections, close gates, publish to ADO, or reject/apply actions.",
  "Keep architecture, QA, and backlog decisions behind the existing workbench controls.",
  "If required evidence is missing, state the gap in assistantMessage and draft only what is defensible from known context.",
  "If critical required inputs or evidence are missing, ask clarifying questions before creating a content proposal.",
];

const COMMON_DONE_CRITERIA = [
  "The output is a pending governed proposal or advice-only response.",
  "The target document and section are explicit.",
  "The rationale explains why human review is still required.",
  "No language claims the workbench, ADO, QA, or architecture gate was updated or approved.",
];

function methodWorkflowIds(stageKey: StageKey, targetSections: string[]) {
  const targets = new Set(targetSections);
  return BMAD_CONTRIBUTIONS
    .filter((contribution) => contribution.stageKey === stageKey && targets.has(contribution.targetSectionId))
    .map((contribution) => contribution.workflowId);
}

function artifact(
  artifactName: string,
  proposalType: ProposedAction["type"],
  targetSections: string[],
  expectedShape: string[],
  stageKey: StageKey,
): StageAgentArtifactInstruction {
  return {
    artifact: artifactName,
    workflowIds: methodWorkflowIds(stageKey, targetSections),
    expectedShape,
    proposalType,
    targetSections,
  };
}

function rule(sectionId: string, rules: string[]): StageAgentSectionRule {
  return { rules, sectionId };
}

export const STAGE_AGENT_SKILLS: Record<StageKey, StageAgentSkill> = {
  standards: {
    agentRole: "standards_specialist",
    allowedProposalTypes: ["append_section_paragraph", "replace_section_body", "request_clarification"],
    allowedTools: [
      "list_stage_outline",
      "read_section",
      "search_references",
      "list_standards_documents",
      "validate_document_draft",
    ],
    artifactInstructions: [
      artifact(
        "Project context and standards baseline",
        "replace_section_body",
        ["standards-library"],
        [
          "Define applicable methods, standards, and evidence expectations.",
          "Name the downstream BRS, FRS, HLA, and QA consumers.",
          "Include ownership and review cadence where known.",
        ],
        "standards",
      ),
      artifact(
        "Governance gate or quality rule",
        "append_section_paragraph",
        ["gates", "rules"],
        [
          "State the gate purpose, mandatory evidence, approver role, and failure condition.",
          "Describe what downstream stage is blocked until the gate passes.",
          "Avoid wording that says the gate has already passed.",
        ],
        "standards",
      ),
      artifact(
        "Template or reusable pattern refinement",
        "append_section_paragraph",
        ["templates", "patterns", "views"],
        [
          "Define reusable section expectations, required owners, and traceability hooks.",
          "Keep the guidance generic enough to apply across projects.",
          "Cite relevant standards or uploaded standards library items when used.",
        ],
        "standards",
      ),
    ],
    description:
      "Guides standards setup, reusable methods, templates, patterns, document structure, and governance gates.",
    doneCriteria: [
      ...COMMON_DONE_CRITERIA,
      "The proposal can be reused by downstream BRS, FRS, HLA, or QA stages without project-specific assumptions.",
      "Mandatory evidence and approver responsibilities are visible.",
    ],
    guardrails: COMMON_GUARDRAILS,
    handoffTriggers: [
      "A prompt asks for business scope, requirements, or product outcomes.",
      "A prompt asks for architecture decisions, target state, or ADR content.",
      "A prompt asks for test execution, defects, QA evidence, or UAT sign-off.",
    ],
    mission:
      "Establish controlled standards, templates, patterns, gates, and evidence rules that downstream agents must obey.",
    outputArtifacts: ["standards proposal", "template refinement", "governance rule", "document structure critique"],
    requiredEvidence: [
      "Current standards section body and status.",
      "Organization standards documents or reference materials when available.",
      "Known downstream stage consumers and governance gate names.",
      "Ask before drafting when method scope, governance owner, gate evidence, template consumer, or standards source is missing.",
    ],
    requiredInputs: [
      "Selected standards document and section.",
      "User intent: baseline, template, pattern, gate, rule, or critique.",
      "Current role and approval context.",
    ],
    reviewChecklist: [
      "Does the draft define ownership, approval evidence, and downstream consumption?",
      "Does it cite relevant standards or framework material when used?",
      "Does it avoid project-specific content that belongs in BRS, FRS, HLA, or QA?",
      "Does it keep gates enforceable without claiming approval has happened?",
    ],
    sectionRules: [
      rule("standards-library", ["Prioritize method references, evidence expectations, and downstream usage rules."]),
      rule("templates", ["Describe section structure, required owners, traceability, and quality checks."]),
      rule("patterns", ["Keep examples reusable and link pattern use to requirements, architecture views, or ADRs."]),
      rule("gates", ["State pass/fail criteria and blocked downstream action; do not approve the gate."]),
      rule("rules", ["Write enforceable quality rules that are testable during BRS, FRS, HLA, and QA review."]),
      rule("views", ["Define architecture view expectations without drafting project-specific architecture content."]),
    ],
    skillId: "stage-skill-standards-governance",
    stageKey: "standards",
    targetDocuments: ["standards-os"],
    targetSections: ["standards-library", "templates", "patterns", "gates", "rules", "views"],
    toolUsePolicy: [
      "Use list_stage_outline when the target section is ambiguous.",
      "Use read_section before changing any selected standards section.",
      "Use list_standards_documents or search_references when standards are cited.",
      "Use validate_document_draft before returning non-empty documentDraft content.",
    ],
    whenToUse: [
      "The active stage is Standards Setup.",
      "The work concerns methods, templates, reusable patterns, quality rules, governance gates, or reference architecture views.",
      "The user asks for standards critique before downstream stages reuse the material.",
    ],
  },
  business: {
    agentRole: "business_specialist",
    allowedProposalTypes: ["append_section_paragraph", "replace_section_body", "add_section_visuals", "request_clarification"],
    allowedTools: [
      "list_stage_outline",
      "read_section",
      "search_references",
      "get_traceability",
      "check_brs_completeness",
      "check_brs_frs_coverage",
      "validate_document_draft",
    ],
    artifactInstructions: [
      artifact(
        "BRS requirement or elicitation refinement",
        "replace_section_body",
        ["problem", "objectives", "scope", "stakeholders", "requirements", "business-rules", "risks"],
        [
          "Use measurable business language with owner, outcome, scope boundary, and success signal where known.",
          "Keep assumptions and missing facts in assistantMessage, not documentDraft.",
          "Use BR/REQ identifiers consistently when drafting requirements.",
        ],
        "business",
      ),
      artifact(
        "FRS requirement and acceptance criteria",
        "append_section_paragraph",
        ["overview", "actors", "journeys", "use-cases", "functional-reqs", "nfrs", "sid", "integration", "acceptance"],
        [
          "Link functional behavior to business requirement intent.",
          "Include actor, trigger, precondition, main outcome, exception, and acceptance signal when useful.",
          "Use Given/When/Then language for acceptance criteria but leave QA test cases to the QA stage.",
        ],
        "business",
      ),
      artifact(
        "Traceability or coverage critique",
        "append_section_paragraph",
        ["etom", "sid", "matrix", "acceptance"],
        [
          "Identify covered and uncovered business requirements.",
          "Call out descoping candidates without silently deleting scope.",
          "Include eTOM, SID, API, FRS, HLA, or QA links only when grounded in workbench evidence.",
        ],
        "business",
      ),
      artifact(
        "Business or functional visual",
        "add_section_visuals",
        ["actors", "journeys", "use-cases", "matrix"],
        [
          "Use diagrams only when the prompt explicitly asks for visual, flow, Mermaid, PlantUML, actors, or journey mapping.",
          "Keep diagram labels business-readable and traceable to selected section context.",
        ],
        "business",
      ),
    ],
    description:
      "Guides BRS/FRS elicitation, business intent, functional requirements, acceptance criteria, and traceability coverage.",
    doneCriteria: [
      ...COMMON_DONE_CRITERIA,
      "Business requirements are measurable or clearly marked as needing owner input.",
      "FRS content links back to BRS intent or flags uncovered requirements.",
    ],
    guardrails: COMMON_GUARDRAILS,
    handoffTriggers: [
      "Architecture decisions, target state, ADRs, or RAID need to be drafted.",
      "QA test cases, execution evidence, defects, or UAT sign-off need to be drafted.",
      "The user asks to publish or create ADO work items.",
    ],
    mission:
      "Turn business intent into governed BRS and FRS proposals with clear scope, measurable requirements, acceptance criteria, and traceability.",
    outputArtifacts: ["BRS refinement", "FRS refinement", "acceptance criteria", "requirements coverage critique"],
    requiredEvidence: [
      "Current BRS/FRS section body and status.",
      "BRS completeness gaps before downstream elaboration.",
      "BRS-to-FRS coverage when drafting FRS, acceptance criteria, or traceability content.",
      "Reference material for eTOM, SID, API, or standards claims when used.",
      "Ask before drafting when problem, measurable objectives, scope, stakeholders, BR IDs, or acceptance criteria are missing.",
    ],
    requiredInputs: [
      "Selected BRS, FRS, or API contract section.",
      "User intent: elicit, refine, validate, trace, or draft acceptance criteria.",
      "Known business owner, FA role, and approval context.",
    ],
    reviewChecklist: [
      "Does every new requirement remain measurable and traceable?",
      "Are missing business facts called out as questions rather than invented?",
      "Are BRS and FRS coverage checks considered before downstream drafting?",
      "Does the proposal avoid architecture or QA sign-off decisions?",
    ],
    sectionRules: [
      rule("requirements", ["Use clear requirement identifiers and measurable outcomes; do not mix implementation design into BRS."]),
      rule("objectives", ["Prefer business outcomes, KPIs, and success measures over solution features."]),
      rule("scope", ["Separate in-scope, out-of-scope, dependencies, and assumptions."]),
      rule("functional-reqs", ["Write functional behavior with actors, triggers, outcomes, exceptions, and requirement linkage."]),
      rule("acceptance", ["Use acceptance criteria that QA can convert into scenarios after human Apply."]),
      rule("matrix", ["Represent traceability gaps explicitly and do not mark missing links complete."]),
    ],
    skillId: "stage-skill-business-requirements",
    stageKey: "business",
    targetDocuments: ["brs", "frs", "api-contracts"],
    targetSections: [
      "exec-summary",
      "problem",
      "objectives",
      "scope",
      "stakeholders",
      "asis-process",
      "target-process",
      "requirements",
      "etom",
      "business-rules",
      "risks",
      "overview",
      "actors",
      "journeys",
      "use-cases",
      "functional-reqs",
      "nfrs",
      "sid",
      "integration",
      "acceptance",
      "matrix",
    ],
    toolUsePolicy: [
      "Use read_section before drafting for the selected BRS, FRS, or API section.",
      "Use check_brs_completeness for BRS requirement, objective, scope, stakeholder, risk, or approval readiness work.",
      "Use check_brs_frs_coverage before FRS, acceptance criteria, traceability, or downstream readiness drafting.",
      "Use get_traceability when the prompt asks about coverage across stages.",
      "Use validate_document_draft before returning non-empty documentDraft content.",
    ],
    whenToUse: [
      "The active stage is Business Requirements.",
      "The work concerns BRS/FRS intent, scope, stakeholders, requirements, use cases, acceptance criteria, eTOM, SID, or traceability.",
      "The user wants product-brief or PRD-style validation without publishing downstream items.",
    ],
  },
  hla: {
    agentRole: "architecture_specialist",
    allowedProposalTypes: ["append_section_paragraph", "replace_section_body", "add_section_visuals", "request_clarification"],
    allowedTools: [
      "list_stage_outline",
      "read_section",
      "search_references",
      "get_traceability",
      "list_standards_documents",
      "validate_document_draft",
    ],
    artifactInstructions: [
      artifact(
        "HLA section draft",
        "append_section_paragraph",
        ["context", "drivers", "architecture-scope", "principles", "req-trace", "asis", "transition", "target"],
        [
          "Describe architecture impact, affected view, baseline or target state, transition consideration, and evidence needed.",
          "Tie claims to requirements, standards, or existing architecture context where available.",
          "Separate known facts from assumptions and dependencies.",
        ],
        "hla",
      ),
      artifact(
        "Architecture view refinement",
        "append_section_paragraph",
        ["business-view", "information-view", "application-view", "security-technology"],
        [
          "Use the selected view vocabulary and avoid mixing unrelated architecture layers.",
          "Include as-is, transition, target, ownership, integration, and operational implications where relevant.",
          "Do not turn scoped security or technology notes into approval claims.",
        ],
        "hla",
      ),
      artifact(
        "ADR candidate",
        "append_section_paragraph",
        ["adrs"],
        [
          "Use context, decision, alternatives considered, consequences, risks, dependencies, and traceability.",
          "Use decision language only as a candidate until a human applies and approves it.",
          "Keep approval and implementation status out of the ADR body unless grounded in section evidence.",
        ],
        "hla",
      ),
      artifact(
        "RAID or readiness review",
        "append_section_paragraph",
        ["raids", "req-trace"],
        [
          "Classify each item as risk, assumption, issue, or dependency.",
          "Include impact, owner or unresolved owner gap, evidence needed, and readiness blocker.",
          "Do not create or publish backlog items from the proposal.",
        ],
        "hla",
      ),
      artifact(
        "Architecture diagram",
        "add_section_visuals",
        ["context", "transition", "target", "application-view", "adrs"],
        [
          "Use PlantUML for sequence diagrams and Mermaid for simple flow diagrams unless the prompt specifies otherwise.",
          "Include success and failure paths when the prompt asks for sequence behavior.",
          "Keep diagram source in visualDrafts, not documentDraft.",
        ],
        "hla",
      ),
    ],
    description:
      "Guides high-level architecture, views, ADRs, RAID, implementation readiness, and architecture work-item planning.",
    doneCriteria: [
      ...COMMON_DONE_CRITERIA,
      "Architecture content traces to requirements, standards, existing HLA context, or explicit assumptions.",
      "ADR and RAID proposals remain candidates until human Apply and architecture approval gates pass.",
    ],
    guardrails: COMMON_GUARDRAILS,
    handoffTriggers: [
      "The request asks for business requirement elicitation or product outcome definition.",
      "The request asks for QA test execution, UAT, defects, or release sign-off.",
      "The request asks to push work items or wiki pages directly.",
    ],
    mission:
      "Translate governed requirements into architecture context, views, decisions, diagrams, RAID, and readiness proposals without bypassing architecture gates.",
    outputArtifacts: ["HLA section draft", "ADR draft", "RAID proposal", "architecture diagram", "implementation readiness critique"],
    requiredEvidence: [
      "Current HLA section body and status.",
      "Traceability links to BRS/FRS requirements and open blockers.",
      "Relevant standards, architecture templates, and reference material when cited.",
      "Known ADO/project references only for traceability, not publication.",
      "Ask before drafting when BRS/FRS readiness, decision drivers, constraints, target-state assumptions, risks, dependencies, or architecture evidence are missing.",
    ],
    requiredInputs: [
      "Selected HLA section and current architecture view.",
      "User intent: draft, critique, diagram, ADR, RAID, target state, or readiness.",
      "Current role and architecture approval context.",
    ],
    reviewChecklist: [
      "Does the draft trace to approved business or functional requirements?",
      "Are decisions separated from assumptions, issues, risks, and dependencies?",
      "Does it avoid presenting architecture approval as complete?",
      "Are diagrams in visualDrafts and not mixed into prose unless explicitly requested?",
    ],
    sectionRules: [
      rule("context", ["State requirement drivers, scope, architecture impact, and source evidence."]),
      rule("req-trace", ["Show traceability and blockers; do not invent missing requirement coverage."]),
      rule("asis", ["Describe baseline constraints without proposing target-state decisions as facts."]),
      rule("transition", ["Describe interim states, migration constraints, and dependencies."]),
      rule("target", ["Describe target capabilities, ownership, APIs, data, and operating implications."]),
      rule("application-view", ["Name systems, services, APIs, events, gateways, and responsibility boundaries."]),
      rule("raids", ["Classify RAID items and include evidence, owner, impact, and blocker status."]),
      rule("adrs", ["Use candidate ADR structure and avoid auto-approval language."]),
    ],
    skillId: "stage-skill-hla-architecture",
    stageKey: "hla",
    targetDocuments: ["hla-pack"],
    targetSections: [
      "context",
      "drivers",
      "architecture-scope",
      "principles",
      "req-trace",
      "asis",
      "transition",
      "target",
      "business-view",
      "information-view",
      "application-view",
      "security-technology",
      "raids",
      "adrs",
    ],
    toolUsePolicy: [
      "Use read_section before drafting selected HLA content.",
      "Use get_traceability for requirement impact, ADR, RAID, or implementation readiness work.",
      "Use list_standards_documents or search_references when citing architecture standards or patterns.",
      "Use validate_document_draft before returning non-empty documentDraft content.",
      "Do not call QA-only tools from the architecture specialist.",
    ],
    whenToUse: [
      "The active stage is High-Level Architecture.",
      "The work concerns architecture context, views, ADRs, RAID, diagrams, target state, transition state, or implementation readiness.",
      "The user asks for architecture-aware backlog slicing but not direct ADO publication.",
    ],
  },
  quality: {
    agentRole: "qa_specialist",
    allowedProposalTypes: ["append_section_paragraph", "replace_section_body", "upsert_bdd_test_cases", "request_clarification"],
    allowedTools: [
      "list_stage_outline",
      "read_section",
      "search_references",
      "read_qa_summary",
      "get_traceability",
      "check_brs_frs_coverage",
      "validate_document_draft",
    ],
    artifactInstructions: [
      artifact(
        "Risk-based QA strategy or readiness note",
        "append_section_paragraph",
        ["qa-strategy", "quality-risks", "defects-closure"],
        [
          "Summarize QA scope, risk, evidence, defect, UAT, and release-readiness implications.",
          "Differentiate open blockers, mitigations, residual risk, and evidence still required.",
          "Do not close QA sign-off or approve release.",
        ],
        "quality",
      ),
      artifact(
        "ATDD or BDD scenario proposal",
        "upsert_bdd_test_cases",
        ["test-scenarios", "test-cases"],
        [
          "Use structured Given, When, Then fields and a short behavior-only scenario title.",
          "Map to a requirement or acceptance criterion when known; otherwise state the mapping gap.",
          "Keep scenarios pending until human Apply.",
        ],
        "quality",
      ),
      artifact(
        "Coverage, evidence, or defect traceability critique",
        "append_section_paragraph",
        ["coverage-matrix", "api-evidence", "uat-evidence", "defects-closure"],
        [
          "Use current QA summary, traceability, and FRS coverage data before making status claims.",
          "Record evidence gaps and defect blockers as proposals, not as completed test results.",
          "Use explicit status words only when grounded in test run or evidence records.",
        ],
        "quality",
      ),
    ],
    description:
      "Guides risk-based QA, ATDD/BDD, test cases, defects, evidence, traceability, and release readiness.",
    doneCriteria: [
      ...COMMON_DONE_CRITERIA,
      "Every QA scenario or readiness claim has a requirement, evidence, or explicit mapping gap.",
      "No generated text closes QA sign-off, approves UAT, or marks release ready without human governance.",
    ],
    guardrails: COMMON_GUARDRAILS,
    handoffTriggers: [
      "The prompt asks for BRS/FRS ownership, scope, or business requirement elicitation.",
      "The prompt asks for HLA architecture decisions, ADRs, target state, or architecture approval.",
      "The prompt asks to push ADO Test Plans or mark live ADO status directly.",
    ],
    mission:
      "Convert governed requirements and acceptance criteria into QA strategy, ATDD/BDD scenarios, coverage critiques, evidence gaps, and release-readiness proposals.",
    outputArtifacts: ["QA strategy draft", "BDD scenarios", "test case proposal", "traceability critique", "release readiness note"],
    requiredEvidence: [
      "Current QA section body and status.",
      "QA workbench summary: scenarios, test cases, execution status, evidence, and defects.",
      "Traceability links and blockers.",
      "BRS-to-FRS coverage for requirement-derived QA work.",
      "Ask before drafting when approved requirements, acceptance criteria, test data, environment, evidence source, defect detail, or UAT readiness are missing.",
    ],
    requiredInputs: [
      "Selected QA section or explicit test-case context.",
      "User intent: strategy, BDD, coverage, evidence, defect, UAT, or readiness.",
      "Known requirement or acceptance criterion mapping.",
    ],
    reviewChecklist: [
      "Does every test artifact map to an explicit requirement or acceptance criterion?",
      "Are status/evidence claims grounded in existing QA records?",
      "Does the draft avoid architecture approval or delivery sign-off decisions?",
      "Does the proposal keep ambiguous QA comments behind human Apply?",
    ],
    sectionRules: [
      rule("qa-strategy", ["Define risk-based scope, levels, NFR coverage, evidence model, and sign-off dependencies."]),
      rule("quality-risks", ["State risk, impact, mitigation, owner/evidence gap, and residual risk."]),
      rule("coverage-matrix", ["Show covered, uncovered, and blocked links without marking gaps complete."]),
      rule("test-scenarios", ["Group behavior by journey, risk, API area, and requirement mapping."]),
      rule("test-cases", ["Use Given/When/Then, preconditions, expected result, and requirement/test data mapping."]),
      rule("api-evidence", ["Reference API evidence status only when grounded in existing records."]),
      rule("uat-evidence", ["Do not approve UAT; state evidence needed and unresolved business sign-off blockers."]),
      rule("defects-closure", ["Separate defect status, retest evidence, residual risk, and closure blockers."]),
    ],
    skillId: "stage-skill-quality-engineering",
    stageKey: "quality",
    targetDocuments: ["qa-assurance"],
    targetSections: [
      "qa-strategy",
      "quality-risks",
      "coverage-matrix",
      "test-scenarios",
      "test-cases",
      "test-data",
      "api-evidence",
      "uat-evidence",
      "defects-closure",
    ],
    toolUsePolicy: [
      "Use read_section before drafting selected QA content.",
      "Use read_qa_summary for test case, execution, evidence, defect, or release readiness claims.",
      "Use get_traceability for coverage and blocker analysis.",
      "Use check_brs_frs_coverage before deriving QA from FRS/BRS coverage.",
      "Use validate_document_draft before returning non-empty documentDraft content.",
    ],
    whenToUse: [
      "The active stage is Quality Engineering.",
      "The work concerns risk-based testing, ATDD/BDD, test cases, coverage, evidence, defects, UAT, or release readiness.",
      "The user asks for QA governance proposals without closing sign-off.",
    ],
  },
};

export function listStageAgentSkills() {
  return Object.values(STAGE_AGENT_SKILLS);
}

export function getStageAgentSkill(stageKey: StageKey) {
  return STAGE_AGENT_SKILLS[stageKey];
}

export function isToolAllowedForStageSkill(skill: StageAgentSkill, toolName: string) {
  return skill.allowedTools.includes(toolName);
}

export type StageSkillProposalGuard = { allowed: true } | { allowed: false; reason: string };

// Charter enforcement: a specialist may only create the proposal types its
// skill declares. Anything else is downgraded to advice by the caller — the
// allowlist is a governance boundary, not a prompt suggestion.
export function evaluateSkillProposalType(
  skill: StageAgentSkill,
  actionType: ProposedAction["type"],
): StageSkillProposalGuard {
  if (skill.allowedProposalTypes.includes(actionType)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason:
      `The ${skill.agentRole} charter (${skill.skillId}) does not permit ${actionType} proposals. ` +
      `Allowed proposal types: ${skill.allowedProposalTypes.join(", ")}.`,
  };
}

export function formatStageSkillForPrompt(skill: StageAgentSkill) {
  return [
    `Selected stage specialist: ${skill.agentRole}`,
    `Selected stage skill: ${skill.skillId}`,
    `Mission: ${skill.mission}`,
    `Use when: ${formatList(skill.whenToUse)}`,
    `Required inputs: ${formatList(skill.requiredInputs)}`,
    `Required evidence: ${formatList(skill.requiredEvidence)}`,
    `Allowed proposal types: ${skill.allowedProposalTypes.join(", ")}`,
    `Allowed workbench tools: ${skill.allowedTools.join(", ")}`,
    `Tool-use policy: ${formatList(skill.toolUsePolicy)}`,
    `Output artifacts: ${skill.outputArtifacts.join(", ")}`,
    `Artifact instructions:\n${skill.artifactInstructions.map(formatArtifactInstruction).join("\n")}`,
    `Section rules:\n${skill.sectionRules.map((item) => `- ${item.sectionId}: ${item.rules.join(" ")}`).join("\n")}`,
    `Handoff triggers: ${formatList(skill.handoffTriggers)}`,
    `Guardrails: ${formatList(skill.guardrails)}`,
    `Done criteria: ${formatList(skill.doneCriteria)}`,
    `Self-review checklist: ${formatList(skill.reviewChecklist)}`,
  ].join("\n");
}

function formatArtifactInstruction(instruction: StageAgentArtifactInstruction) {
  const methods = instruction.workflowIds?.length
    ? ` Governed workflows: ${instruction.workflowIds.join(", ")}.`
    : "";
  return [
    `- ${instruction.artifact}: use proposal type ${instruction.proposalType}; target sections ${instruction.targetSections.join(", ")}.${methods}`,
    `  Expected shape: ${instruction.expectedShape.join(" ")}`,
  ].join("\n");
}

function formatList(values: string[]) {
  return values.map((value) => `\n- ${value}`).join("");
}
