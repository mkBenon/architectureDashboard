import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(process.cwd(), "agent-knowledge");
const commonTools = ["list_stage_outline", "read_section", "get_traceability", "search_references", "validate_document_draft"];
const qaTools = [...commonTools, "read_qa_summary", "check_brs_frs_coverage"];

const testing = [
  ["derive-test-strategy", "Derive risk-based test strategy", "Select test levels according to risk and architecture.", "Map requirements to unit, component, contract, integration, E2E and NFR tests.", "Test strategy", "propose", ["strategy", "test level", "risk", "nfr"]],
  ["create-requirement-traceability", "Create requirement traceability", "Link every requirement to planned and executed evidence.", "Create requirement, test case, result and defect relationships.", "Traceability matrix", "propose", ["traceability", "coverage", "requirement", "evidence"]],
  ["author-unit-tests", "Author unit tests", "Test isolated business and technical behaviour.", "Create fast deterministic tests for rules, functions, hooks and handlers.", "Unit-test suite", "propose", ["unit test", "function", "hook", "handler"]],
  ["author-component-tests", "Author component tests", "Test UI components through user-visible behaviour.", "Create interaction, state and accessibility component tests.", "Component-test suite", "propose", ["component test", "interaction", "ui state"]],
  ["author-contract-tests", "Author contract tests", "Protect API, event and consumer compatibility.", "Create provider, consumer and schema compatibility tests.", "Contract-test suite", "propose", ["contract test", "provider", "consumer", "schema"]],
  ["author-integration-tests", "Author integration tests", "Test software with real disposable dependencies.", "Exercise databases, Redis, messaging, adaptors and Function hosts.", "Integration-test suite", "propose", ["integration test", "database", "redis", "messaging"]],
  ["author-end-to-end-tests", "Author end-to-end tests", "Test critical journeys across assembled components.", "Automate user and service journeys in an ephemeral environment.", "E2E suite", "propose", ["end-to-end", "e2e", "journey", "playwright"]],
  ["author-accessibility-tests", "Author accessibility tests", "Automate accessibility checks early.", "Test roles, labels, keyboard, focus, contrast and accessibility tree.", "Accessibility suite", "propose", ["accessibility", "keyboard", "focus", "contrast"]],
  ["author-visual-regression-tests", "Author visual regression tests", "Detect unintended visual changes.", "Create and compare approved state and breakpoint baselines.", "Visual baseline suite", "propose", ["visual regression", "screenshot", "baseline", "breakpoint"]],
  ["author-performance-tests", "Author performance tests", "Verify latency, throughput, scale and bundle budgets.", "Create baseline, load, stress and soak scenarios.", "Performance suite", "propose", ["performance", "load", "stress", "soak", "latency"]],
  ["author-security-tests", "Author security tests", "Automate applicable security validation.", "Create SAST, dependency, image, DAST and authorisation checks.", "Security suite", "propose", ["security test", "sast", "dast", "authorisation"]],
  ["author-resilience-tests", "Author resilience tests", "Prove failure and recovery behaviour.", "Test timeouts, retries, duplicates, DLQ, restarts and rollback.", "Resilience suite", "propose", ["resilience", "timeout", "retry", "dlq", "rollback"]],
  ["prepare-test-data", "Prepare deterministic test data", "Create safe and repeatable data for automated tests.", "Generate fixtures, masked datasets and cleanup procedures.", "Test-data package", "propose", ["test data", "fixture", "masked data", "cleanup"]],
  ["provision-test-environment", "Provision test environment", "Provide isolated infrastructure for repeatable testing.", "Create local or ephemeral dependencies and configuration.", "Test environment", "execute", ["test environment", "ephemeral", "provision", "dependency"]],
  ["execute-test-suite", "Execute test suite", "Run approved suites at the correct pipeline stage.", "Select, shard, execute and classify failures.", "Test results", "execute", ["run tests", "execute suite", "regression", "shard"]],
  ["publish-test-evidence", "Publish test evidence", "Make results available for gates and audit.", "Publish reports, coverage, screenshots, traces and requirement links.", "Test-evidence record", "execute", ["publish evidence", "test report", "screenshot", "trace"]],
].map((entry) => createCatalogueSkill("testing", entry));

const qa = [
  ["review-test-strategy", "Review test strategy", "Independently assess whether planned testing matches risk.", "Check test levels, environments, data, NFRs and manual residual scope.", "Strategy review", "independently_verify", ["review strategy", "risk coverage", "residual scope"]],
  ["verify-requirement-coverage", "Verify requirement coverage", "Confirm every acceptance criterion has evidence.", "Trace requirements to tests, results and defects.", "Coverage verdict", "independently_verify", ["verify coverage", "acceptance criterion", "coverage verdict"]],
  ["verify-automation-coverage", "Verify automation coverage", "Identify important behaviour without automation.", "Review test placement, negative cases and regression coverage.", "Automation-gap report", "independently_verify", ["automation coverage", "automation gap", "negative case"]],
  ["execute-independent-regression", "Execute independent regression", "Re-run the approved regression suite independently.", "Execute in controlled environments and preserve evidence.", "Independent regression report", "execute", ["independent regression", "re-run", "controlled environment"]],
  ["verify-test-evidence", "Verify test evidence", "Check that evidence is authentic and matches the tested version.", "Validate content digests, environments, models, harnesses and results.", "Evidence-verification result", "independently_verify", ["verify evidence", "digest", "harness", "tested version"]],
  ["verify-design-conformance", "Verify design conformance", "Confirm UI artifacts match the approved design.", "Review components, states, responsive behaviour and accessibility.", "Design-conformance report", "independently_verify", ["design conformance", "responsive", "paragon", "ui states"]],
  ["verify-api-event-contracts", "Verify API and event contracts", "Confirm API and message implementations remain compatible.", "Run schema, provider, consumer and breaking-change checks.", "Contract verdict", "independently_verify", ["verify contract", "event contract", "breaking change"]],
  ["verify-security-controls", "Verify security controls", "Independently validate applicable security controls.", "Review auth, tenancy, secrets, dependencies, images and findings.", "Security verdict", "independently_verify", ["verify security", "tenancy", "secret", "security verdict"]],
  ["verify-performance-slos", "Verify performance SLOs", "Confirm defined performance budgets and SLOs.", "Review and execute load, latency, scaling and endurance tests.", "Performance verdict", "independently_verify", ["performance slo", "performance budget", "endurance"]],
  ["verify-azure-deployment-readiness", "Verify Azure deployment readiness", "Validate Azure packaging and operational readiness.", "Check IaC, identity, networking, probes, scaling, rollback and smoke tests.", "Azure readiness report", "independently_verify", ["azure readiness", "iac", "probe", "smoke test"]],
  ["govern-flaky-tests", "Govern flaky tests", "Prevent inconsistent tests from being silently ignored.", "Detect, quarantine visibly, assign ownership and track correction.", "Flaky-test record", "independently_verify", ["flaky test", "quarantine", "intermittent"]],
  ["triage-defect", "Triage defect", "Classify and route verified product or test defects.", "Record severity, evidence, reproduction, ownership and affected skills.", "Defect record", "independently_verify", ["triage defect", "severity", "reproduction", "bug"]],
  ["issue-skill-verification-attestation", "Issue SkillVerification attestation", "Record how an exact skill version was verified.", "Capture agent, model, harness, tester, suites, evidence and verdict.", "SkillVerification attestation", "attest", ["skill verification", "attestation", "skill digest"]],
  ["evaluate-quality-gate", "Evaluate quality gate", "Issue an independent pass, fail or conditional recommendation.", "Evaluate mandatory criteria, unresolved risk, approvals and attestations.", "Quality-gate verdict", "attest", ["quality gate", "gate verdict", "conditional decision"]],
].map((entry) => createCatalogueSkill("qa", entry));

const backlog = [
  skill("backlog/validate-source-readiness", "Validate backlog source readiness", "Confirm BRS, FRS, HLA and QA sources are sufficiently governed before decomposition.", "source-readiness", ["source readiness", "backlog readiness", "approved requirements"], ["business", "hla", "quality"], "propose", "Source-readiness verdict"),
  skill("backlog/derive-initiative-epic", "Derive initiative Epic", "Convert approved business outcomes, scope and success measures into an outcome-led Epic proposal.", "initiative-epic", ["derive epic", "initiative epic", "business outcome"], ["business"], "propose", "Epic proposal", ["brs"]),
  skill("backlog/derive-capability-features", "Derive capability Features", "Group approved requirements, capabilities, target processes and eTOM areas into coherent Features.", "capability-features", ["derive feature", "capability feature", "etom feature"], ["business", "hla"], "propose", "Feature hierarchy", ["brs", "frs", "hla-pack"]),
  skill("backlog/slice-user-stories", "Slice User Stories", "Turn FRS requirements, journeys and use cases into independently valuable and testable User Stories.", "user-story-slicing", ["slice stories", "user story", "user stories", "story slicing"], ["business", "hla"], "propose", "User Story set", ["frs"]),
  skill("backlog/derive-api-integration-stories", "Derive API and integration Stories", "Create API, event, data and compatibility Stories from governed integration contracts.", "integration-stories", ["api story", "integration story", "contract story"], ["business", "hla"], "propose", "Integration Story set", ["frs", "api-contracts", "hla-pack"]),
  skill("backlog/derive-architecture-enablers", "Derive architecture enablers", "Create enabler Features and Stories from HLA states, architecture views, ADRs and RAID items.", "architecture-enablers", ["architecture enabler", "technical feature", "enabler story"], ["hla"], "propose", "Architecture enabler backlog", ["hla-pack"]),
  skill("backlog/derive-implementation-tasks", "Derive implementation Tasks", "Create dependency-ordered and verifiable Tasks only from approved detailed design or OpenSpec task contracts.", "implementation-tasks", ["implementation task", "derive tasks", "openspec tasks"], ["hla"], "propose", "Implementation Task plan", ["hla-pack"]),
  skill("backlog/derive-test-work-items", "Derive test work items", "Create ADO Test Cases and automation Tasks from acceptance criteria, BDD scenarios and risk priority.", "test-work-items", ["test work item", "test task", "ado test case"], ["business", "quality"], "propose", "Test work-item plan", ["frs", "qa-assurance"]),
  skill("backlog/derive-defect-retest-work", "Derive defect and retest work", "Create Bug and retest Task proposals from verified failed runs without changing defect state.", "defect-retest-work", ["retest task", "defect work", "failed run"], ["quality"], "propose", "Defect and retest plan", ["qa-assurance"]),
  skill("backlog/validate-work-item-quality", "Validate work-item quality", "Check value, scope, INVEST characteristics, acceptance criteria, ownership and duplication.", "work-item-quality", ["validate backlog", "invest", "story quality"], ["business", "hla", "quality"], "independently_verify", "Backlog quality report"),
  skill("backlog/validate-end-to-end-traceability", "Validate end-to-end backlog traceability", "Verify links from BRS through Features, FRS, Stories, architecture, Tasks, tests, evidence and defects.", "backlog-traceability", ["backlog traceability", "end-to-end traceability", "missing link"], ["business", "hla", "quality"], "independently_verify", "Traceability verdict"),
  skill("backlog/sequence-dependencies", "Sequence backlog dependencies", "Identify prerequisites, transition work, dependency ordering and releasable slices.", "dependency-sequencing", ["sequence dependencies", "release slice", "prerequisite"], ["business", "hla", "quality"], "propose", "Dependency plan"),
  skill("backlog/reconcile-ado-work-items", "Reconcile ADO work items", "Match proposed items to existing ADO references and identify create, update or conflict actions.", "ado-reconciliation", ["reconcile ado", "existing work item", "duplicate ado"], ["business", "hla", "quality"], "independently_verify", "ADO reconciliation report"),
  skill("backlog/prepare-ado-publish-plan", "Prepare ADO publish plan", "Prepare a human-reviewable Epic to Task and Test Case publish tree without publishing it.", "ado-publish-plan", ["publish plan", "ado backlog", "work item plan"], ["business", "hla", "quality"], "propose", "ADO publish plan"),
];

const qaBacklog = [
  skill("qa/verify-story-testability", "Verify Story testability", "Assess whether each Story has observable behaviour, sufficient acceptance criteria and testable boundaries.", "story-testability", ["story testability", "testable story"], ["quality"], "independently_verify", "Story testability verdict", ["qa-assurance"]),
  skill("qa/verify-acceptance-coverage", "Verify acceptance coverage", "Confirm every acceptance criterion is represented by planned and executed test evidence.", "acceptance-coverage", ["acceptance coverage", "uncovered criterion"], ["quality"], "independently_verify", "Acceptance coverage report", ["qa-assurance"]),
  skill("qa/verify-automation-task-coverage", "Verify automation Task coverage", "Identify governed Stories and scenarios that require automation Tasks but have none.", "automation-task-coverage", ["automation task coverage", "missing automation task"], ["quality"], "independently_verify", "Automation Task gap report", ["qa-assurance"]),
  skill("qa/verify-nfr-work-item-coverage", "Verify NFR work-item coverage", "Trace security, performance, resilience, accessibility and operability requirements to work and tests.", "nfr-work-coverage", ["nfr coverage", "security task", "performance task"], ["quality"], "independently_verify", "NFR coverage verdict", ["qa-assurance"]),
  skill("qa/verify-release-slice-readiness", "Verify release-slice readiness", "Assess whether a proposed release slice has complete scope, dependencies, tests, evidence and residual-risk decisions.", "release-slice-readiness", ["release slice readiness", "release readiness"], ["quality"], "independently_verify", "Release-slice verdict", ["qa-assurance"]),
  skill("qa/verify-backlog-evidence-links", "Verify backlog evidence links", "Check that backlog items link to authoritative sections, tests, runs, defects and ADO references.", "backlog-evidence-links", ["backlog evidence", "evidence links", "ado links"], ["quality"], "independently_verify", "Evidence-link report", ["qa-assurance"]),
];

const definitions = [...testing, ...qa, ...backlog, ...qaBacklog];
if (new Set(definitions.map((definition) => definition.id)).size !== definitions.length) {
  throw new Error("Skill catalogue contains duplicate ids.");
}

for (const definition of definitions) {
  const directory = path.join(root, "skills", definition.domain);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, `${definition.id.split("/").at(-1)}.md`), renderSkill(definition), "utf8");
}

await writeIndex("testing", testing);
await writeIndex("qa", [...qa, ...qaBacklog]);
await writeIndex("backlog", backlog);

const migration = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate-kente-okf-v1.ts"], {
  cwd: process.cwd(),
  stdio: "inherit",
});
if (migration.status !== 0) {
  throw new Error("Generated skills could not be normalized to okf.kente/v1.");
}

console.log(`Synchronized ${definitions.length} KENTE workbench skills.`);

function createCatalogueSkill(domain, entry) {
  const [name, title, purpose, activity, output, authority, signals] = entry;
  return skill(`${domain}/${name}`, title, purpose, name, signals, domain === "testing" ? ["business", "hla", "quality"] : ["quality"], authority, output, domain === "qa" ? ["qa-assurance"] : undefined, activity);
}

function skill(id, title, purpose, methodRole, promptSignals, eligibleStages, executionAuthority, output, targetDocuments = undefined, activity = undefined) {
  const domain = id.split("/")[0];
  return {
    activity: activity ?? purpose,
    agentMode: executionAuthority === "propose" ? "single_agent" : "multi_agent_review",
    allowedTools: domain === "qa" ? qaTools : commonTools,
    artifactKinds: [slug(output)],
    dependsOn: domain === "backlog" ? ["method-routing-and-handoff", "governed-proposal-protocol"] : ["governed-proposal-protocol"],
    domain,
    eligibleStages,
    executionAuthority,
    failureRoutes: ["block when authoritative source evidence is missing", "return unresolved ownership or traceability gaps", "route source defects to the accountable stage"],
    id,
    methodRole,
    output,
    promptSignals,
    purpose,
    requiredEvidence: evidenceFor(domain),
    stage: domain === "qa" ? "quality" : "shared",
    subagentRoles: executionAuthority === "propose" ? [] : reviewerRoles(domain),
    successCriteria: [`${output} is traceable to governed source artifacts`, "No approval or execution status is fabricated", "Human Apply or deterministic controls retain final authority"],
    targetDocuments: targetDocuments ?? [],
    title,
  };
}

function evidenceFor(domain) {
  if (domain === "qa") return ["approved requirements and acceptance criteria", "test plans runs evidence and defects", "applicable standards risks and gate rules"];
  if (domain === "testing") return ["approved requirement or architecture risk", "testable acceptance outcome", "environment data and contract constraints"];
  return ["reviewed BRS FRS and HLA content as applicable", "stable identifiers and acceptance criteria", "existing ADO references and traceability links"];
}

function reviewerRoles(domain) {
  if (domain === "qa") return ["coverage_reviewer", "evidence_reviewer", "risk_reviewer"];
  return ["traceability_reviewer", "delivery_reviewer"];
}

function renderSkill(definition) {
  const guardrail = definition.executionAuthority === "execute"
    ? "Execution may use only an approved deterministic workbench runner. Never infer a pass result from a plan or missing evidence."
    : definition.executionAuthority === "attest"
      ? "Return an independent recommendation with exact versions and evidence. Only the deterministic governance control records the final attestation or gate decision."
      : definition.executionAuthority === "independently_verify"
        ? "Do not modify the source artifacts under review. Findings remain proposals until accepted through governed controls."
        : "Return a pending proposal only. Do not create, update or publish ADO work items and do not record approval or execution results.";
  return `---\n${yaml({
    type: "Agent Skill",
    title: definition.title,
    description: definition.purpose,
    skill_id: definition.id,
    version: "1.0.0",
    stage: definition.stage,
    domain: definition.domain,
    eligible_stages: definition.eligibleStages,
    status: "active",
    agent_mode: definition.agentMode,
    method: "workbench",
    method_role: definition.methodRole,
    priority: definition.domain === "backlog" ? 118 : definition.domain === "qa" ? 112 : 105,
    target_documents: definition.targetDocuments,
    target_sections: [],
    prompt_signals: definition.promptSignals,
    requires_prompt_signal: true,
    workflow_ids: [definition.id],
    artifact_kinds: definition.artifactKinds,
    allowed_tools: definition.allowedTools,
    subagent_roles: definition.subagentRoles,
    depends_on: definition.dependsOn,
    required_evidence: definition.requiredEvidence,
    success_criteria: definition.successCriteria,
    failure_routes: definition.failureRoutes,
    execution_authority: definition.executionAuthority,
    source_urls: [],
    tags: ["agent-skill", definition.domain, "kente-sdlc"],
    timestamp: "2026-07-24T00:00:00Z",
  })}\n---\n\n# Purpose\n\n${definition.purpose}\n\n# Workflow\n\n1. Resolve the governed source artifacts and their stable identifiers.\n2. ${definition.activity}\n3. Preserve requirement, architecture, backlog, test and evidence links that apply.\n4. Report missing evidence, ownership, conflicts and blockers explicitly.\n5. Return the ${definition.output} through the governed proposal or verification flow.\n\n# Output Contract\n\nProduce a structured ${definition.output} with source links, status, owner, evidence and unresolved gaps.\n\n# Guardrails\n\n${guardrail}\n`;
}

async function writeIndex(domain, skills) {
  const lines = [`# ${domain === "qa" ? "Quality Assurance" : titleCase(domain)} skill index`, ""];
  for (const definition of [...skills].sort((left, right) => left.title.localeCompare(right.title))) {
    lines.push(`* [${definition.title}](${definition.id.split("/").at(-1)}.md) - ${definition.purpose}`);
  }
  await fs.writeFile(path.join(root, "skills", domain, "index.md"), `${lines.join("\n")}\n`, "utf8");
}

function yaml(value) {
  return Object.entries(value).map(([key, item]) => `${key}: ${formatYamlValue(item)}`).join("\n");
}

function formatYamlValue(value) {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function titleCase(value) {
  return value.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
