import type { DocumentSeed } from "./types.js";

export const projectSeed = {
  id: "default-project",
  name: "Requirements-to-Architecture Control Room",
  currentRole: "Functional Analyst",
};

export const documentsSeed: DocumentSeed[] = [
  {
    id: "standards-os",
    stageKey: "standards",
    title: "Architecture Operating System",
    type: "Standards",
    owner: "Admin",
    approver: "Architecture Governance",
    gate: "Standards baseline",
    summary:
      "Reusable standards, templates, gates, patterns, and reference frameworks that downstream stages must consume.",
    sections: [
      {
        id: "standards-library",
        title: "Standards Library",
        status: "Reviewed",
        badges: ["TOGAF", "eTOM", "SID", "Open APIs"],
        body: [
          "TOGAF is the governing architecture method for viewpoints, decisions, and approval packs.",
          "eTOM is the required process alignment catalogue for business and functional requirements.",
          "SID is the information model reference for business entities, ownership, and canonical data contracts.",
        ],
      },
      {
        id: "templates",
        title: "Document Templates",
        status: "AI-generated",
        badges: ["BRS", "FRS", "HLA"],
        body: [
          "The BRS, FRS, and HLA templates are versioned and published as controlled document structures.",
          "Each template section stores owner, approval role, traceability expectations, and mandatory quality checks.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable Patterns",
        status: "Draft",
        badges: ["Login", "Payment", "Catalogue", "Notification"],
        body: [
          "Solution patterns define reusable guidance for common journeys and architecture decisions.",
          "Pattern usage can be linked to requirements, architecture views, and ADRs for audit reuse.",
        ],
      },
      {
        id: "gates",
        title: "Governance Gates",
        status: "Reviewed",
        badges: ["BRS gate", "FRS gate", "HLA gate"],
        body: [
          "Approval gates enforce minimum content quality before a human approver can sign off.",
          "The default sequence is Business Lead, FA Lead, then Architecture Lead.",
        ],
      },
      {
        id: "rules",
        title: "Quality Rules",
        status: "AI-generated",
        badges: ["Mandatory mapping", "Acceptance criteria", "Risks"],
        body: [
          "BRS approval requires objectives, scope, business requirements, eTOM mapping, and business risks.",
          "FRS approval requires functional requirements, use cases, acceptance criteria, and traceability.",
          "HLA approval requires as-is, transition, target, architecture views, ADRs, risks, and dependencies.",
        ],
      },
      {
        id: "views",
        title: "Architecture Views",
        status: "Reviewed",
        badges: ["Business", "Information", "Application", "Integration"],
        body: [
          "Release one prioritizes Business Architecture, Information Architecture, Application Architecture, and Integration Architecture.",
          "Security, Technology, Deployment, and Operations views are configured for later increment expansion.",
        ],
      },
    ],
    traceability: [
      "Quality Rule -> Approval Gate",
      "Template -> Document Section",
      "Pattern -> ADR",
      "Reference Framework -> Mapping Rule",
    ],
    approvals: [
      "Admin: draft owner",
      "Architecture Governance: baseline approval",
      "Delivery Leads: consumer acknowledgement",
    ],
    comments: [
      "Confirm whether Security Architecture should be mandatory in MVP or optional.",
      "Add Zambia-specific API governance criteria before publishing.",
    ],
    qualityChecks: [
      { label: "BRS, FRS, and HLA templates configured", state: "pass" },
      { label: "Mandatory eTOM and SID rules attached", state: "pass" },
      { label: "Pattern catalogue has owner and review cadence", state: "warn" },
      { label: "Export targets mapped to downstream tools", state: "open" },
    ],
  },
  {
    id: "brs",
    stageKey: "business",
    title: "Business Requirements Specification",
    type: "BRS",
    owner: "Business Owner or FA",
    approver: "Business Lead",
    gate: "BRS approval",
    summary:
      "Business-owned requirements document with objectives, process alignment, business rules, risks, and success measures.",
    sections: [
      {
        id: "exec-summary",
        title: "Executive Summary",
        status: "AI-generated",
        badges: ["Business case", "Outcome"],
        body: [
          "The initiative improves digital customer self-service by aligning business journeys, information concepts, and approval controls before architecture elaboration.",
        ],
      },
      {
        id: "problem",
        title: "Business Problem / Opportunity",
        status: "Draft",
        badges: ["Opportunity", "Operational improvement"],
        body: [
          "Customers currently rely on fragmented support and product information journeys, increasing handling time and reducing consistency across channels.",
        ],
      },
      {
        id: "objectives",
        title: "Business Objectives",
        status: "Reviewed",
        badges: ["KPI", "Success measure"],
        body: [
          "Reduce assisted-channel dependency, improve fulfilment accuracy, and create auditable requirement-to-architecture traceability.",
        ],
      },
      {
        id: "scope",
        title: "Scope and Out of Scope",
        status: "AI-generated",
        badges: ["Scope", "Boundary"],
        body: [
          "In scope: customer balance enquiry, bundle purchase, support-ticket initiation, and business process mapping.",
          "Out of scope: full deployment automation and detailed low-level implementation design.",
        ],
      },
      {
        id: "stakeholders",
        title: "Stakeholders",
        status: "Draft",
        badges: ["Business Lead", "FA Lead", "Architect"],
        body: [
          "Primary stakeholders include business owner, functional analyst, business lead, architecture lead, operations representative, and security reviewer.",
        ],
      },
      {
        id: "asis-process",
        title: "Current Business Process / As-Is",
        status: "Draft",
        badges: ["Baseline", "eTOM"],
        body: [
          "Customer requests are fulfilled through a mix of digital channels, call centre activities, and Zambia-specific fulfilment processes.",
        ],
      },
      {
        id: "target-process",
        title: "Target Business Process",
        status: "AI-generated",
        badges: ["Target", "Capability"],
        body: [
          "Target journeys provide assisted and unassisted channels with consistent product, order, balance, and trouble-ticket information.",
        ],
      },
      {
        id: "requirements",
        title: "Business Requirements",
        status: "Reviewed",
        badges: ["REQ-001", "REQ-002", "REQ-003"],
        body: [
          "REQ-001: Customers must be able to check balance information through approved digital channels.",
          "REQ-002: Customers must be able to buy an eligible bundle with clear order confirmation.",
          "REQ-003: Customers must be able to log a support ticket and receive a reference number.",
        ],
      },
      {
        id: "etom",
        title: "eTOM Process Mapping",
        status: "AI-generated",
        badges: ["Customer Interface", "Selling", "Problem Handling"],
        body: [
          "Balance enquiry maps to Customer Interface Management and Customer Information Management.",
          "Bundle purchase maps to Selling and Order Handling.",
          "Support ticket creation maps to Problem Handling and Customer QoS/SLA Management.",
        ],
      },
      {
        id: "business-rules",
        title: "Business Rules",
        status: "Draft",
        badges: ["Eligibility", "Consent", "SLA"],
        body: [
          "Eligibility, consent, fraud, fulfilment, and SLA rules must be explicit and linked to functional requirements.",
        ],
      },
      {
        id: "risks",
        title: "Risks and Dependencies",
        status: "AI-generated",
        badges: ["Dependency", "Risk"],
        body: [
          "Key risks include incomplete product eligibility rules, inconsistent customer identifiers, and unclear ownership of cross-channel failures.",
        ],
      },
      {
        id: "approval",
        title: "Approval Section",
        status: "Draft",
        badges: ["Business Lead"],
        body: [
          "Business Lead approval is blocked until objectives, scope, requirements, eTOM mapping, and risks are reviewed.",
        ],
      },
    ],
    traceability: [
      "REQ-001 -> eTOM Customer Information Management",
      "REQ-002 -> eTOM Selling / Order Handling",
      "REQ-003 -> eTOM Problem Handling",
      "BRS scope -> HLA business view",
    ],
    approvals: ["Business Owner / FA: author", "Business Lead: approver", "FA Lead: downstream reviewer"],
    comments: [
      "Confirm whether bundle purchase includes prepaid, postpaid, or both.",
      "Business rules need explicit eligibility source system.",
    ],
    qualityChecks: [
      { label: "Objectives and scope populated", state: "pass" },
      { label: "Business requirements have unique identifiers", state: "pass" },
      { label: "All requirements mapped to eTOM", state: "warn" },
      { label: "Risks and dependencies reviewed", state: "open" },
    ],
  },
  {
    id: "frs",
    stageKey: "business",
    title: "Functional Requirements Specification",
    type: "FRS",
    owner: "Functional Analyst",
    approver: "FA Lead",
    gate: "FRS approval",
    summary:
      "Functional analyst-owned elaboration of journeys, use cases, acceptance criteria, SID references, integrations, and traceability.",
    sections: [
      {
        id: "overview",
        title: "Functional Overview",
        status: "AI-generated",
        badges: ["Functional scope", "Journey"],
        body: [
          "The solution supports customer balance enquiry, bundle purchase, and support-ticket initiation across approved channels.",
        ],
      },
      {
        id: "actors",
        title: "Actors and Personas",
        status: "Draft",
        badges: ["Customer", "Agent", "Operations"],
        body: [
          "Primary actors include customer, assisted-channel agent, fulfilment service, support analyst, and operations reviewer.",
        ],
      },
      {
        id: "journeys",
        title: "User Journeys",
        status: "AI-generated",
        badges: ["Balance", "Bundle", "Ticket"],
        body: [
          "Journey maps capture trigger, preconditions, main flow, alternate flows, exceptions, and measurable outcomes.",
        ],
      },
      {
        id: "use-cases",
        title: "Use Cases",
        status: "Reviewed",
        badges: ["UC-001", "UC-002", "UC-003"],
        body: [
          "UC-001: View balance.",
          "UC-002: Buy bundle.",
          "UC-003: Log support ticket.",
        ],
      },
      {
        id: "functional-reqs",
        title: "Functional Requirements",
        status: "AI-generated",
        badges: ["FR-001", "FR-002", "FR-003"],
        body: [
          "FR-001: The channel must retrieve and display customer balance details.",
          "FR-002: The channel must submit a bundle order and return fulfilment status.",
          "FR-003: The channel must create a trouble ticket and show the customer reference.",
        ],
      },
      {
        id: "nfrs",
        title: "Non-Functional Requirement References",
        status: "Draft",
        badges: ["Availability", "Security", "Latency"],
        body: [
          "Non-functional references cover availability, response time, identity, data protection, auditability, and operational support.",
        ],
      },
      {
        id: "sid",
        title: "Data / Information Requirements Using SID",
        status: "AI-generated",
        badges: ["Customer", "Product Offering", "Customer Order"],
        body: [
          "Customer aligns to SID Customer / Party.",
          "Bundle aligns to Product Offering.",
          "Purchase aligns to Customer Order.",
          "Support ticket aligns to Trouble Ticket / Customer Problem.",
        ],
      },
      {
        id: "integration",
        title: "Integration Requirements",
        status: "Draft",
        badges: ["TMF APIs", "MADAPI", "Apigee"],
        body: [
          "Integration requirements identify API providers, request contracts, event needs, error handling, and SLA expectations.",
        ],
      },
      {
        id: "acceptance",
        title: "Acceptance Criteria",
        status: "Reviewed",
        badges: ["Given / When / Then"],
        body: [
          "Each functional requirement must have acceptance criteria that can generate backlog items and test cases.",
        ],
      },
      {
        id: "matrix",
        title: "Traceability Matrix",
        status: "AI-generated",
        badges: ["BRS", "FRS", "HLA", "Tests"],
        body: [
          "The traceability matrix links BRS requirements, functional requirements, SID concepts, architecture views, backlog items, and test cases.",
        ],
      },
      {
        id: "frs-approval",
        title: "Approval Section",
        status: "Draft",
        badges: ["FA Lead"],
        body: [
          "FA Lead approval is blocked until use cases, acceptance criteria, SID references, and traceability are reviewed.",
        ],
      },
    ],
    traceability: [
      "FR-001 -> SID Customer / Account information",
      "FR-002 -> SID Product Offering / Customer Order",
      "FR-003 -> SID Trouble Ticket / Customer Problem",
      "Acceptance criteria -> Test cases",
    ],
    approvals: ["Functional Analyst: author", "FA Lead: approver", "Architecture Lead: downstream reviewer"],
    comments: [
      "Clarify whether balance includes airtime, data, credit, and loyalty balances.",
      "Add error response expectations for failed bundle fulfilment.",
    ],
    qualityChecks: [
      { label: "Use cases and functional requirements linked", state: "pass" },
      { label: "Acceptance criteria captured", state: "pass" },
      { label: "SID references approved by human reviewer", state: "warn" },
      { label: "Integration contracts complete", state: "open" },
    ],
  },
  {
    id: "api-contracts",
    stageKey: "business",
    title: "API Contract Testing Workbench",
    type: "API Contracts",
    owner: "Functional Analyst",
    approver: "FA Lead / Business Lead",
    gate: "FRS contract approval",
    summary:
      "FA-owned contract testing workspace for OpenAPI parity, preprod/prod curl execution, JSON fixtures, and risk evidence.",
    sections: [
      {
        id: "api-contract-library",
        title: "API Contract Library",
        status: "AI-generated",
        badges: ["OpenAPI", "Curl", "Preprod", "Prod"],
        body: [
          "Each API contract stores preprod and prod OpenAPI definitions, environment curls, linked requirements, and acceptance criteria.",
        ],
      },
      {
        id: "api-test-data",
        title: "JSON Test Data",
        status: "AI-generated",
        badges: ["200", "201", "400", "401"],
        body: [
          "Default JSON fixtures cover 200 success, 201 created, 400 validation/business error, and 401 unauthorized outcomes.",
        ],
      },
      {
        id: "api-risk-gate",
        title: "Contract Risk Gate",
        status: "Draft",
        badges: ["Blocked", "Evidence", "Business risk"],
        body: [
          "Preprod/prod contract mismatches block FRS approval until business risk evidence is uploaded and accepted.",
        ],
      },
    ],
    traceability: [
      "API contract -> Functional requirement",
      "JSON fixture -> Acceptance criteria",
      "Curl run -> Test case evidence",
      "Contract mismatch -> Business risk acceptance",
    ],
    approvals: [
      "Functional Analyst: contract and test data owner",
      "FA Lead: test evidence approver",
      "Business Lead: mismatch risk acceptance",
    ],
    comments: [
      "Actual endpoint details are provided by the FA while writing the FRS.",
      "Contract shape must match across preprod and prod; hostnames may differ.",
    ],
    qualityChecks: [
      { label: "OpenAPI contracts captured for preprod and prod", state: "pass" },
      { label: "Default 200, 201, 400, and 401 fixtures available", state: "pass" },
      { label: "Curl runner executed for enabled test cases", state: "warn" },
      { label: "Mismatch evidence uploaded where contracts differ", state: "open" },
    ],
  },
  {
    id: "qa-assurance",
    stageKey: "quality",
    title: "QA / Test Assurance Workbench",
    type: "QA",
    owner: "QA Lead / Functional Analyst",
    approver: "QA Lead",
    gate: "QA sign-off",
    summary:
      "Shift-left QA workspace for requirement coverage, test scenarios, test cases, data, execution evidence, defects, and UAT sign-off.",
    sections: [
      {
        id: "qa-strategy",
        title: "Test Strategy and Scope",
        status: "AI-generated",
        badges: ["Shift-left", "Scope", "Risk based"],
        body: [
          "QA starts during FRS elaboration and validates every approved requirement through scenarios, test cases, test data, API evidence, and UAT evidence.",
        ],
      },
      {
        id: "quality-risks",
        title: "Quality Risks",
        status: "Draft",
        badges: ["Risk", "Defect", "Mitigation"],
        body: [
          "Primary QA risks include incomplete acceptance criteria, missing API evidence, insufficient test data, unresolved high defects, and delayed UAT sign-off.",
        ],
      },
      {
        id: "coverage-matrix",
        title: "Requirement Coverage Matrix",
        status: "AI-generated",
        badges: ["Requirement", "Acceptance criteria", "Test case"],
        body: [
          "Coverage links FRS requirements to acceptance criteria, QA scenarios, test cases, test data, API contract runs, defects, and ADO Test Plan artifacts.",
        ],
      },
      {
        id: "test-scenarios",
        title: "Test Scenarios",
        status: "AI-generated",
        badges: ["Scenario", "Journey", "Risk"],
        body: [
          "Scenarios group test cases by customer journey, business capability, API area, and quality risk.",
        ],
      },
      {
        id: "test-cases",
        title: "Test Cases",
        status: "Draft",
        badges: ["Given / When / Then", "Steps", "Expected result"],
        body: [
          "Each test case captures preconditions, steps, expected result, linked requirement, linked data, execution status, and ADO Test Case reference.",
        ],
      },
      {
        id: "test-data",
        title: "Test Data",
        status: "AI-generated",
        badges: ["Synthetic", "Masked", "Approved"],
        body: [
          "Test data is managed as JSON fixtures with classification, ownership, masking needs, and requirement/test-case traceability.",
        ],
      },
      {
        id: "api-evidence",
        title: "API Contract Test Evidence",
        status: "AI-generated",
        badges: ["200", "201", "400", "401", "Parity"],
        body: [
          "API-linked tests must use the API Contract Testing Workbench evidence for default success, created, validation error, and unauthorized outcomes.",
        ],
      },
      {
        id: "uat-evidence",
        title: "UAT Evidence and Sign-off",
        status: "Draft",
        badges: ["UAT", "Business Lead", "Evidence"],
        body: [
          "UAT evidence must be attached and approved before QA sign-off can close the Quality Engineering gate.",
        ],
      },
      {
        id: "defects-closure",
        title: "Defects, Retest, and Closure",
        status: "Draft",
        badges: ["Defect", "Retest", "Closure"],
        body: [
          "High and critical defects require closure, retest evidence, or explicit risk acceptance before QA sign-off.",
        ],
      },
    ],
    traceability: [
      "FRS requirement -> Acceptance criteria -> QA scenario -> Test case",
      "Test case -> Test data -> Test run evidence",
      "API-linked test -> API contract curl result",
      "Failed test -> Defect -> Retest evidence -> ADO Bug",
    ],
    approvals: [
      "Functional Analyst: requirement and acceptance criteria source",
      "QA Lead: test coverage and evidence approver",
      "Business Lead: UAT sign-off",
    ],
    comments: [
      "Confirm whether QA coverage should block full FRS approval for MTN Zambia.",
      "Attach UAT evidence before closing the QA sign-off gate.",
    ],
    qualityChecks: [
      { label: "Approved requirements have test coverage", state: "pass" },
      { label: "API-linked requirements have contract evidence", state: "warn" },
      { label: "High and critical defects are closed or risk accepted", state: "open" },
      { label: "UAT evidence attached for sign-off", state: "open" },
    ],
  },
  {
    id: "hla-pack",
    stageKey: "hla",
    title: "High-Level Architecture Pack",
    type: "HLA",
    owner: "Architect",
    approver: "Architecture Lead",
    gate: "Architecture approval",
    summary:
      "Architecture approval pack with requirements traceability, as-is, transition, target views, ADRs, risks, and dependencies.",
    sections: [
      {
        id: "context",
        title: "Architecture Context",
        status: "AI-generated",
        badges: ["TOGAF", "Context"],
        body: [
          "The HLA translates approved business and functional requirements into architecture views, state transitions, and decision records.",
        ],
      },
      {
        id: "drivers",
        title: "Business Drivers",
        status: "Reviewed",
        badges: ["Customer experience", "Reuse", "Governance"],
        body: [
          "Primary drivers are consistent customer journeys, reusable integration patterns, architecture governance, and traceable delivery scope.",
        ],
      },
      {
        id: "architecture-scope",
        title: "Scope",
        status: "AI-generated",
        badges: ["Business", "Information", "Application", "Integration"],
        body: [
          "Release one architecture scope covers business, information, application, and integration views.",
        ],
      },
      {
        id: "principles",
        title: "Architecture Principles",
        status: "Draft",
        badges: ["Reuse", "API first", "Governance"],
        body: [
          "Prefer governed patterns, API-first integration, human-approved framework mapping, and reusable architecture decisions.",
        ],
      },
      {
        id: "req-trace",
        title: "Requirements Traceability",
        status: "Reviewed",
        badges: ["BRS", "FRS", "Architecture"],
        body: [
          "Each architecture impact traces to an approved business or functional requirement and carries eTOM or SID context where applicable.",
        ],
      },
      {
        id: "asis",
        title: "As-Is Architecture",
        status: "Draft",
        badges: ["Baseline", "Constraints"],
        body: [
          "Current customer, product, order, and support information is distributed across MTN Zambia systems and exposed through inconsistent channels.",
        ],
      },
      {
        id: "transition",
        title: "Transition Architecture",
        status: "AI-generated",
        badges: ["Migration", "Intermediate"],
        body: [
          "Transition state normalizes journey-specific data through an integration layer while preserving existing fulfilment systems.",
        ],
      },
      {
        id: "target",
        title: "Target Architecture",
        status: "AI-generated",
        badges: ["Canonical model", "API contracts"],
        body: [
          "Target state uses SID-referenced canonical concepts, clear ownership, governed APIs, and traceable architecture decisions.",
        ],
      },
      {
        id: "business-view",
        title: "Business Architecture",
        status: "Reviewed",
        badges: ["Capabilities", "Processes", "eTOM"],
        body: [
          "Business Architecture captures capabilities, processes, actors, business services, and eTOM alignment.",
        ],
      },
      {
        id: "information-view",
        title: "Information Architecture",
        status: "AI-generated",
        badges: ["Entities", "SID", "Ownership"],
        body: [
          "Information Architecture captures business entities, information flows, SID alignment, ownership, and lifecycle rules.",
        ],
      },
      {
        id: "application-view",
        title: "Application and Integration Architecture",
        status: "Draft",
        badges: ["Apps", "APIs", "Events"],
        body: [
          "Application and Integration Architecture captures systems, services, APIs, events, middleware, and gateway responsibilities.",
        ],
      },
      {
        id: "technology-view",
        title: "Technology and Deployment Architecture",
        status: "Draft",
        badges: ["Azure", "AKS", "Networking", "Observability"],
        body: [
          "Technology and Deployment Architecture captures environments, Azure platform services, AKS or runtime topology, networking, resilience, observability, and release controls.",
        ],
      },
      {
        id: "security-technology",
        title: "Security and Technology Notes",
        status: "Draft",
        badges: ["Identity", "Azure", "Observability"],
        body: [
          "Security and Technology Architecture are captured as scoped notes in MVP and can become full views in the next increment.",
        ],
      },
      {
        id: "operations-view",
        title: "Operations Architecture",
        status: "Draft",
        badges: [],
        body: [],
      },
      {
        id: "raids",
        title: "Risks, Assumptions, Issues, Dependencies",
        status: "AI-generated",
        badges: ["RAID", "Governance"],
        body: [
          "Architecture risks, assumptions, issues, and dependencies must be visible before approval and linked to impacted views.",
        ],
      },
      {
        id: "adrs",
        title: "Architecture Decisions / ADRs",
        status: "Reviewed",
        badges: ["ADR-001", "ADR-002"],
        body: [
          "ADRs capture significant choices such as canonical data strategy, gateway usage, eventing boundaries, and migration sequencing.",
        ],
      },
      {
        id: "hla-approval",
        title: "Approval Section",
        status: "Draft",
        badges: ["Architecture Lead"],
        body: [
          "Architecture Lead approval is blocked until as-is, transition, target, views, ADRs, risks, and dependencies are reviewed.",
        ],
      },
    ],
    traceability: [
      "REQ-001 -> Information Architecture balance concept",
      "FR-002 -> Application / Integration bundle order flow",
      "ADR-001 -> SID canonical model",
      "Architecture view -> Approval pack",
    ],
    approvals: ["Architect: author", "Architecture Lead: approver", "Security / Technology leads: specialist reviewers"],
    comments: [
      "Confirm if deployment view is needed for initial approval.",
      "Target APIs need named ownership before final sign-off.",
    ],
    qualityChecks: [
      { label: "As-is, transition, and target captured", state: "pass" },
      { label: "Business and Information views complete", state: "pass" },
      { label: "ADRs linked to requirements", state: "warn" },
      { label: "Security and Technology views expanded", state: "open" },
    ],
  },
];
