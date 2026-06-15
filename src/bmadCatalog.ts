export type BmadStageKey = "standards" | "business" | "hla" | "quality";

export type BmadPhase = "Analysis" | "Planning" | "Solutioning" | "Implementation";

export type BmadContribution = {
  agent: string;
  artifact: string;
  description: string;
  id: string;
  phase: BmadPhase;
  prompt: string;
  stageKey: BmadStageKey;
  targetDocumentId: string;
  targetSectionId: string;
  targetSectionTitle: string;
  title: string;
  workflowId: string;
  workflowName: string;
};

export type BmadSourceMetadata = {
  agent: string;
  artifact: string;
  phase: BmadPhase;
  stageKey: BmadStageKey;
  targetDocumentId: string;
  targetSectionId: string;
  workflowId: string;
};

export type BmadReferenceMaterial = {
  accessLevel: "public" | "member" | "internal";
  documentType?: string;
  id: string;
  owner: string;
  sectionTags: string[];
  source: string;
  stage: BmadStageKey | "all";
  title: string;
  type: string;
  url: string;
};

export const BMAD_PROMPT_MARKER = "BMAD-GOVERNED-SOURCE";

export const BMAD_CONTRIBUTIONS: BmadContribution[] = [
  {
    agent: "BMAD Analyst",
    artifact: "Context and standards baseline",
    description: "Clarifies project context, mandatory standards, and what evidence should govern the downstream stages.",
    id: "bmad-standards-project-context",
    phase: "Analysis",
    prompt:
      "Assess the selected standards section and draft a governed baseline for project context, required standards, and downstream evidence expectations.",
    stageKey: "standards",
    targetDocumentId: "standards-os",
    targetSectionId: "standards-library",
    targetSectionTitle: "Standards Library",
    title: "Project Context Baseline",
    workflowId: "standards.project-context",
    workflowName: "Project context framing",
  },
  {
    agent: "BMAD Architect",
    artifact: "Governance gate critique",
    description: "Challenges the current gates and quality rules before they are reused by BRS, FRS, HLA, and QA.",
    id: "bmad-standards-adversarial-review",
    phase: "Planning",
    prompt:
      "Run an adversarial review of the selected governance gate or quality-rule section. Identify missing controls and draft proposal text that strengthens the gate without approving it.",
    stageKey: "standards",
    targetDocumentId: "standards-os",
    targetSectionId: "gates",
    targetSectionTitle: "Governance Gates",
    title: "Adversarial Gate Review",
    workflowId: "standards.adversarial-review",
    workflowName: "Governance challenge review",
  },
  {
    agent: "BMAD Technical Writer",
    artifact: "Document structure proposal",
    description: "Drafts cleaner structure and section expectations for reusable workbench templates.",
    id: "bmad-standards-document-structure",
    phase: "Implementation",
    prompt:
      "Review the document template structure and draft governed improvements to section order, ownership, quality checks, and traceability expectations.",
    stageKey: "standards",
    targetDocumentId: "standards-os",
    targetSectionId: "templates",
    targetSectionTitle: "Document Templates",
    title: "Template Structure Review",
    workflowId: "standards.document-structure",
    workflowName: "Document structure governance",
  },
  {
    agent: "BMAD Analyst",
    artifact: "Business elicitation notes",
    description: "Uses brainstorming and elicitation to sharpen objectives, scope, stakeholders, and requirement gaps.",
    id: "bmad-business-elicitation",
    phase: "Analysis",
    prompt:
      "Use BMAD-style brainstorming and elicitation to draft improvements for the selected business section. Focus on assumptions, stakeholder questions, scope boundaries, and requirement clarity.",
    stageKey: "business",
    targetDocumentId: "brs",
    targetSectionId: "requirements",
    targetSectionTitle: "Business Requirements",
    title: "Requirements Elicitation",
    workflowId: "business.requirements-elicitation",
    workflowName: "Business analysis elicitation",
  },
  {
    agent: "BMAD Product Manager",
    artifact: "Product brief validation",
    description: "Validates the BRS/FRS as a product brief with outcomes, measurable acceptance, and readiness gaps.",
    id: "bmad-business-product-brief",
    phase: "Planning",
    prompt:
      "Validate the selected requirements as a product brief. Draft proposal text that improves business outcome, priority, acceptance, and readiness evidence.",
    stageKey: "business",
    targetDocumentId: "brs",
    targetSectionId: "objectives",
    targetSectionTitle: "Business Objectives",
    title: "Product Brief Validation",
    workflowId: "business.product-brief-validation",
    workflowName: "Product brief validation",
  },
  {
    agent: "BMAD Product Manager",
    artifact: "PRD-style acceptance criteria",
    description: "Strengthens FRS acceptance criteria and traceability without bypassing the FRS approval gate.",
    id: "bmad-business-prd-validation",
    phase: "Solutioning",
    prompt:
      "Review the selected functional section as a PRD-style specification. Draft acceptance criteria, traceability notes, and validation gaps as a pending proposal.",
    stageKey: "business",
    targetDocumentId: "frs",
    targetSectionId: "acceptance",
    targetSectionTitle: "Acceptance Criteria",
    title: "PRD-Style Validation",
    workflowId: "business.prd-validation",
    workflowName: "PRD-style requirements validation",
  },
  {
    agent: "BMAD Architect",
    artifact: "Architecture decision draft",
    description: "Drafts ADR candidates and architecture implications from requirements and constraints.",
    id: "bmad-hla-architecture-decisions",
    phase: "Solutioning",
    prompt:
      "Use BMAD architecture guidance to draft an ADR candidate for the selected architecture section. Include context, decision, consequences, risks, and traceability.",
    stageKey: "hla",
    targetDocumentId: "hla-pack",
    targetSectionId: "adrs",
    targetSectionTitle: "Architecture Decisions / ADRs",
    title: "ADR Candidate",
    workflowId: "hla.adr-draft",
    workflowName: "Architecture decision drafting",
  },
  {
    agent: "BMAD Architect",
    artifact: "Implementation readiness review",
    description: "Checks as-is, transition, target, risks, and dependencies for delivery readiness gaps.",
    id: "bmad-hla-implementation-readiness",
    phase: "Planning",
    prompt:
      "Review implementation readiness for the selected HLA section. Draft governed content for gaps, readiness blockers, architecture dependencies, and required evidence.",
    stageKey: "hla",
    targetDocumentId: "hla-pack",
    targetSectionId: "raids",
    targetSectionTitle: "Risks, Assumptions, Issues, Dependencies",
    title: "Implementation Readiness",
    workflowId: "hla.implementation-readiness",
    workflowName: "Architecture readiness review",
  },
  {
    agent: "BMAD Scrum Master",
    artifact: "Epic and story slicing proposal",
    description: "Shapes architecture-aware backlog slices while leaving ADO publication governed by existing approval flow.",
    id: "bmad-hla-epic-story-slicing",
    phase: "Implementation",
    prompt:
      "Draft architecture-aware epic and story slicing guidance for the selected HLA section. Keep it as a governed proposal and do not publish work items.",
    stageKey: "hla",
    targetDocumentId: "hla-pack",
    targetSectionId: "req-trace",
    targetSectionTitle: "Requirements Traceability",
    title: "Architecture Backlog Slicing",
    workflowId: "hla.epic-story-slicing",
    workflowName: "Epic and story slicing",
  },
  {
    agent: "BMAD Test Architect",
    artifact: "Risk-based test strategy",
    description: "Builds risk-based QA strategy and NFR coverage from approved requirements and architecture drivers.",
    id: "bmad-qa-risk-based-strategy",
    phase: "Planning",
    prompt:
      "Apply BMAD Test Architect guidance to draft risk-based test strategy improvements for the selected QA section. Include NFR, traceability, evidence, and release-readiness controls.",
    stageKey: "quality",
    targetDocumentId: "qa-assurance",
    targetSectionId: "qa-strategy",
    targetSectionTitle: "Test Strategy and Scope",
    title: "Risk-Based Test Strategy",
    workflowId: "qa.risk-based-strategy",
    workflowName: "Risk-based QA planning",
  },
  {
    agent: "BMAD Test Architect",
    artifact: "ATDD scenarios and traceability",
    description: "Drafts ATDD/BDD-ready scenarios while keeping test-case creation under human Apply.",
    id: "bmad-qa-atdd-traceability",
    phase: "Solutioning",
    prompt:
      "Draft ATDD and traceability improvements for the selected QA section. Use Given/When/Then language where useful and keep the output as a pending governed proposal.",
    stageKey: "quality",
    targetDocumentId: "qa-assurance",
    targetSectionId: "test-scenarios",
    targetSectionTitle: "Test Scenarios",
    title: "ATDD Traceability",
    workflowId: "qa.atdd-traceability",
    workflowName: "ATDD and traceability design",
  },
  {
    agent: "BMAD Test Architect",
    artifact: "Release readiness review",
    description: "Critiques QA sign-off readiness without closing the QA gate or approving release.",
    id: "bmad-qa-release-readiness",
    phase: "Implementation",
    prompt:
      "Review release readiness for the selected QA section. Draft proposal text covering evidence, defects, UAT status, residual risk, and blockers. Do not approve QA sign-off.",
    stageKey: "quality",
    targetDocumentId: "qa-assurance",
    targetSectionId: "defects-closure",
    targetSectionTitle: "Defects, Retest, and Closure",
    title: "Release Readiness Review",
    workflowId: "qa.release-readiness",
    workflowName: "Release readiness critique",
  },
];

export const BMAD_REFERENCE_MATERIALS: BmadReferenceMaterial[] = [
  {
    accessLevel: "public",
    documentType: "All",
    id: "bmad-method",
    owner: "Architecture Governance",
    sectionTags: ["bmad", "method", "agentic development", "governance", "workflow"],
    source: "BMad Method",
    stage: "all",
    title: "BMad Method",
    type: "Agentic development method",
    url: "https://docs.bmad-method.org/",
  },
  {
    accessLevel: "public",
    documentType: "All",
    id: "bmad-workflow-map",
    owner: "Architecture Governance",
    sectionTags: ["bmad", "workflow map", "analysis", "planning", "solutioning", "implementation"],
    source: "BMad Method",
    stage: "all",
    title: "BMad Workflow Map",
    type: "Workflow reference",
    url: "https://docs.bmad-method.org/",
  },
  {
    accessLevel: "public",
    documentType: "All",
    id: "bmad-agents",
    owner: "Architecture Governance",
    sectionTags: ["bmad", "agents", "analyst", "pm", "architect", "developer", "technical writer"],
    source: "BMad Method",
    stage: "all",
    title: "BMad Agents",
    type: "Agent role catalog",
    url: "https://docs.bmad-method.org/",
  },
  {
    accessLevel: "public",
    documentType: "All",
    id: "bmad-core-tools",
    owner: "Architecture Governance",
    sectionTags: ["bmad", "core tools", "checklist", "elicitation", "documents", "review"],
    source: "BMad Method",
    stage: "all",
    title: "BMad Core Tools",
    type: "Method tool catalog",
    url: "https://docs.bmad-method.org/",
  },
  {
    accessLevel: "public",
    documentType: "QA",
    id: "bmad-test-architect",
    owner: "QA Lead",
    sectionTags: ["bmad", "test architect", "risk based testing", "atdd", "traceability", "nfr"],
    source: "BMad Method",
    stage: "quality",
    title: "BMad Test Architect",
    type: "Quality engineering guidance",
    url: "https://docs.bmad-method.org/",
  },
];

export function bmadSourceFromContribution(contribution: BmadContribution): BmadSourceMetadata {
  return {
    agent: contribution.agent,
    artifact: contribution.artifact,
    phase: contribution.phase,
    stageKey: contribution.stageKey,
    targetDocumentId: contribution.targetDocumentId,
    targetSectionId: contribution.targetSectionId,
    workflowId: contribution.workflowId,
  };
}

export function buildBmadPrompt(contribution: BmadContribution) {
  const metadata = JSON.stringify(bmadSourceFromContribution(contribution));
  return [
    `${BMAD_PROMPT_MARKER}: ${metadata}`,
    `Run BMAD workflow "${contribution.workflowName}" as ${contribution.agent}.`,
    `Target stage: ${contribution.stageKey}. Target document: ${contribution.targetDocumentId}. Target section: ${contribution.targetSectionTitle} (${contribution.targetSectionId}).`,
    `Expected artifact: ${contribution.artifact}.`,
    contribution.prompt,
    "Governance constraints: create a pending governed proposal only. Do not auto-approve, publish to ADO, close QA sign-off, or apply architecture decisions.",
  ].join("\n");
}

export function extractBmadSourceFromPrompt(prompt: string): BmadSourceMetadata | undefined {
  const markerIndex = prompt.indexOf(BMAD_PROMPT_MARKER);
  if (markerIndex < 0) {
    return undefined;
  }
  const line = prompt.slice(markerIndex).split(/\r?\n/, 1)[0] ?? "";
  const jsonStart = line.indexOf("{");
  if (jsonStart < 0) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(line.slice(jsonStart)) as Partial<BmadSourceMetadata>;
    if (
      !parsed.phase ||
      !parsed.workflowId ||
      !parsed.agent ||
      !parsed.artifact ||
      !parsed.stageKey ||
      !parsed.targetDocumentId ||
      !parsed.targetSectionId
    ) {
      return undefined;
    }
    return {
      agent: parsed.agent,
      artifact: parsed.artifact,
      phase: parsed.phase,
      stageKey: parsed.stageKey,
      targetDocumentId: parsed.targetDocumentId,
      targetSectionId: parsed.targetSectionId,
      workflowId: parsed.workflowId,
    };
  } catch {
    return undefined;
  }
}

export function stripBmadPromptMetadata(prompt: string) {
  if (!prompt.includes(BMAD_PROMPT_MARKER)) {
    return prompt;
  }

  return prompt
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return (
        trimmed &&
        !trimmed.startsWith(`${BMAD_PROMPT_MARKER}:`) &&
        !/^Run BMAD workflow\b/i.test(trimmed) &&
        !/^Target stage:/i.test(trimmed) &&
        !/^Expected artifact:/i.test(trimmed) &&
        !/^Governance constraints:/i.test(trimmed)
      );
    })
    .join("\n")
    .trim();
}

export function listBmadContributions(stageKey?: BmadStageKey) {
  return stageKey ? BMAD_CONTRIBUTIONS.filter((contribution) => contribution.stageKey === stageKey) : BMAD_CONTRIBUTIONS;
}
