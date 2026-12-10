import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  AdoClientError,
  buildAdoApiUrl,
  buildAdoTestPlanMapping,
  buildBoardWorkItems,
  buildProjectWebUrl,
  buildRemoteRefs,
  createAdoClient,
  createWorkItemPatch,
  getWikiAncestorPaths,
  mapWikiContentToDraftSections,
  normalizeOrganizationUrl,
  pushBoardWorkItems,
  pushWikiPages,
  pushWikiSection,
  replaceWikiSectionContent,
  resolveAdoProject,
  searchAdoProjects,
  serializeSectionToMarkdown,
  serializeVisualMarkdown,
  serializeSnapshotToWikiPages,
} from "../ado-client.mjs";
import { createMockAdoFetch } from "../server/ado-mock.ts";

const snapshot = {
  generatedAt: "2026-05-21T00:00:00.000Z",
  organizationUrl: "https://dev.azure.com/mtn-demo",
  projectReference: "MTN Digital Journey",
  publishMode: "draft-and-approved",
  apiContracts: [
    {
      acceptanceCriteria: "200, 201, 400, and 401 fixtures must pass in preprod and prod.",
      method: "POST",
      name: "Customer Order API",
      path: "/customerOrders",
    },
  ],
  documents: [
    {
      approver: "Business Lead",
      gate: "BRS approval",
      id: "brs",
      owner: "Business Owner or FA",
      sections: [
        {
          badges: ["REQ-001"],
          body: ["REQ-001: Customers must be able to check balance information."],
          status: "Reviewed",
          title: "Business Requirements",
        },
      ],
      title: "Business Requirements Specification",
      traceability: ["REQ-001 -> eTOM Customer Information Management"],
      type: "BRS",
    },
    {
      approver: "FA Lead",
      gate: "FRS approval",
      id: "frs",
      owner: "Functional Analyst",
      sections: [
        {
          badges: ["FR-001"],
          body: ["FR-001: The channel must retrieve and display customer balance details."],
          status: "AI-generated",
          title: "Functional Requirements",
        },
      ],
      title: "Functional Requirements Specification",
      traceability: ["FR-001 -> SID Customer / Account information"],
      type: "FRS",
    },
    {
      approver: "FA Lead / Business Lead",
      gate: "FRS contract approval",
      id: "api-contracts",
      owner: "Functional Analyst",
      sections: [
        {
          badges: ["OpenAPI"],
          body: ["Customer Order API contract evidence."],
          status: "Draft",
          title: "API Contract Library",
        },
      ],
      title: "API Contract Testing Workbench",
      traceability: ["API contract -> Functional requirement"],
      type: "API Contracts",
    },
    {
      approver: "Architecture Lead",
      gate: "Architecture approval",
      id: "hla-pack",
      owner: "Architect",
      sections: [
        {
          badges: ["ADR-001"],
          body: ["ADR-001: Use SID-referenced canonical customer model."],
          status: "Reviewed",
          title: "Architecture Decisions / ADRs",
        },
      ],
      title: "High-Level Architecture Pack",
      traceability: ["ADR-001 -> SID canonical model"],
      type: "HLA",
    },
  ],
  qa: {
    defects: [],
    evidence: [
      {
        adoAttachmentUrl: "/.attachments/balance-pass.png",
        evidenceType: "image",
        fileName: "balance-pass.png",
        id: "evidence-fr-001-image",
        mimeType: "image/png",
        notes: "Passed journey screenshot.",
        runId: "run-fr-001-preprod",
        testCaseId: "tc-fr-001-balance-success",
      },
    ],
    gate: { pass: true, reasons: [] },
    scenarios: [
      {
        bddFeature: "Digital customer journey assurance",
        bddRule: "FR-001 Balance retrieval",
        bddTags: ["BDD", "QA", "FR-001"],
        requirementId: "FR-001",
        title: "FR-001 Balance enquiry journey",
      },
    ],
    testCases: [
      {
        bddGiven: "an authenticated customer with an active account is available",
        bddStatus: "ready",
        bddTags: ["BDD", "QA", "FR-001"],
        bddThen: "balance details are displayed and evidence is captured",
        bddWhen: "the balance enquiry is submitted through the approved channel",
        expectedResult: "Customer balance details are retrieved and displayed.",
        id: "tc-fr-001-balance-success",
        preconditions: "Customer has an active account and valid channel session.",
        requirementId: "FR-001",
        status: "ready",
        steps: [
          {
            action: "Submit the balance enquiry.",
            expectedResult: "Balance is returned.",
            order: 1,
          },
        ],
        title: "TC-FR-001 Balance enquiry success",
      },
    ],
  },
};

describe("ado client helpers", () => {
  it("normalizes dev.azure.com organization URLs and URL-encodes API paths", () => {
    const normalized = normalizeOrganizationUrl("https://dev.azure.com/mtn-demo/SomeProject");
    assert.equal(normalized.organization, "mtn-demo");
    assert.equal(normalized.organizationUrl, "https://dev.azure.com/mtn-demo");

    const url = buildAdoApiUrl({
      organizationUrl: "https://dev.azure.com/mtn-demo",
      project: "MTN Digital Journey",
      query: { path: "/Business/BRS" },
      segments: ["_apis", "wiki", "wikis", "MTN Digital Journey.wiki", "pages"],
    });

    assert.match(url, /MTN%20Digital%20Journey/);
    assert.match(url, /path=%2FBusiness%2FBRS/);
    assert.match(url, /api-version=7\.1/);
  });

  it("builds project browser URLs for project names with spaces and symbols", () => {
    const url = buildProjectWebUrl({
      organizationUrl: "https://dev.azure.com/mtn-demo",
      projectReference: "MTN Digital Journey + API",
    });

    assert.equal(url, "https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey%20%2B%20API");
  });

  it("rejects missing server PAT before creating an authenticated client", () => {
    assert.throws(
      () => createAdoClient({ organizationUrl: "https://dev.azure.com/mtn-demo" }),
      (error) => error instanceof AdoClientError && error.statusCode === 401,
    );
  });

  it("resolves an existing ADO project through a mocked API response", async () => {
    const result = await resolveAdoProject(
      {
        organizationUrl: "https://dev.azure.com/mtn-demo",
        projectReference: "MTN Digital Journey",
      },
      {
        fetchImpl: async (url, options) => {
          assert.match(url, /_apis\/projects\/MTN%20Digital%20Journey/);
          assert.equal(options.headers.Authorization.startsWith("Basic "), true);
          return jsonResponse(200, {
            id: "project-1",
            name: "MTN Digital Journey",
            state: "wellFormed",
          });
        },
        token: "server-token",
      },
    );

    assert.equal(result.status, "linked existing");
    assert.equal(result.project.name, "MTN Digital Journey");
  });

  it("returns missing when the ADO project lookup returns 404", async () => {
    const result = await resolveAdoProject(
      {
        organizationUrl: "https://dev.azure.com/mtn-demo",
        projectReference: "Missing Project",
      },
      {
        fetchImpl: async () => jsonResponse(404, { message: "Project not found" }),
        token: "server-token",
      },
    );

    assert.equal(result.status, "missing");
    assert.equal(result.projectReference, "Missing Project");
  });

  it("searches ADO projects and filters by name, id, or description", async () => {
    const result = await searchAdoProjects(
      {
        organizationUrl: "https://dev.azure.com/mtn-demo",
        query: "order",
      },
      {
        fetchImpl: async (url, options) => {
          assert.match(url, /_apis\/projects/);
          assert.equal(options.headers.Authorization.startsWith("Basic "), true);
          return jsonResponse(200, {
            count: 3,
            value: [
              {
                description: "Customer mobile journey.",
                id: "project-1",
                name: "Mobile Self Service",
                state: "wellFormed",
                url: "https://dev.azure.com/mtn-demo/_apis/projects/project-1",
              },
              {
                description: "Order orchestration and billing.",
                id: "project-2",
                name: "Customer Order API Enablement",
                state: "wellFormed",
                url: "https://dev.azure.com/mtn-demo/_apis/projects/project-2",
                visibility: "private",
              },
              {
                description: "Architecture standards.",
                id: "order-governance",
                name: "Architecture Governance",
                state: "wellFormed",
                url: "https://dev.azure.com/mtn-demo/_apis/projects/order-governance",
              },
            ],
          });
        },
        token: "server-token",
      },
    );

    assert.equal(result.projects.length, 2);
    assert.equal(result.projects[0].name, "Customer Order API Enablement");
    assert.equal(result.projects[0].webUrl, "https://dev.azure.com/mtn-demo/Customer%20Order%20API%20Enablement");
    assert.equal(result.projects[1].id, "order-governance");
  });

  it("matches projects regardless of separator style or token order in the query", async () => {
    const fetchImpl = async () =>
      jsonResponse(200, {
        count: 2,
        value: [
          {
            id: "8ed6ee19-e6a3-4b7f-bfe2-6e0c6c61b23e",
            name: "Agentic MTN",
            state: "wellFormed",
            url: "https://dev.azure.com/kenteio/_apis/projects/8ed6ee19",
          },
          {
            id: "project-2",
            name: "Mobile Self Service",
            state: "wellFormed",
            url: "https://dev.azure.com/kenteio/_apis/projects/project-2",
          },
        ],
      });

    for (const query of ["Agentic-MTN", "agentic_mtn", "MTN agentic", "AGENTIC  MTN"]) {
      const result = await searchAdoProjects(
        { organizationUrl: "https://dev.azure.com/kenteio", query },
        { fetchImpl, token: "server-token" },
      );
      assert.equal(result.projects.length, 1, `query "${query}" should match Agentic MTN`);
      assert.equal(result.projects[0].name, "Agentic MTN");
    }

    const noMatch = await searchAdoProjects(
      { organizationUrl: "https://dev.azure.com/kenteio", query: "agentic billing" },
      { fetchImpl, token: "server-token" },
    );
    assert.equal(noMatch.projects.length, 0, "all query tokens must match");
  });

  it("returns listed ADO projects for an empty search up to the requested limit", async () => {
    const result = await searchAdoProjects(
      {
        limit: 1,
        organizationUrl: "https://dev.azure.com/mtn-demo",
        query: "",
      },
      {
        fetchImpl: async () =>
          jsonResponse(200, {
            count: 2,
            value: [
              {
                id: "project-1",
                name: "Mobile Self Service",
                state: "wellFormed",
                url: "https://dev.azure.com/mtn-demo/_apis/projects/project-1",
              },
              {
                id: "project-2",
                name: "Customer Order API Enablement",
                state: "wellFormed",
                url: "https://dev.azure.com/mtn-demo/_apis/projects/project-2",
              },
            ],
          }),
        token: "server-token",
      },
    );

    assert.equal(result.projects.length, 1);
    assert.equal(result.projects[0].name, "Mobile Self Service");
  });

  it("rejects missing server PAT before searching ADO projects", async () => {
    await assert.rejects(
      () =>
        searchAdoProjects(
          {
            organizationUrl: "https://dev.azure.com/mtn-demo",
            query: "mobile",
          },
          { token: "" },
        ),
      (error) => error instanceof AdoClientError && error.statusCode === 401,
    );
  });

  it("derives missing ancestor wiki pages from nested page paths", () => {
    assert.deepEqual(getWikiAncestorPaths("/Business/BRS"), ["/Business"]);
    assert.deepEqual(getWikiAncestorPaths("/A/B/C"), ["/A", "/A/B"]);
    assert.deepEqual(getWikiAncestorPaths("/Traceability"), []);
  });

  it("creates missing wiki parent pages before posting an approved section", async () => {
    const putPaths = [];
    const result = await pushWikiSection(
      {
        document: snapshot.documents.find((document) => document.id === "brs"),
        organizationUrl: "https://dev.azure.com/mtn-demo",
        projectReference: "MTN Digital Journey",
        section: {
          badges: ["Outcome"],
          body: ["Approved executive summary."],
          id: "exec-summary",
          status: "Approved",
          title: "Executive Summary",
        },
      },
      {
        fetchImpl: async (url, options = {}) => {
          const requestUrl = new URL(url);
          const method = options.method ?? "GET";
          const pagePath = requestUrl.searchParams.get("path");

          if (url.includes("/_apis/projects/")) {
            return jsonResponse(200, {
              id: "project-1",
              name: "MTN Digital Journey",
              state: "wellFormed",
            });
          }

          if (url.includes("/_apis/wiki/wikis") && !url.includes("/pages")) {
            return jsonResponse(200, {
              value: [{ id: "wiki-1", name: "MTN Digital Journey.wiki", type: "projectWiki" }],
            });
          }

          if (url.includes("/pages") && method === "GET") {
            return jsonResponse(404, { message: `${pagePath} was not found` });
          }

          if (url.includes("/pages") && method === "PUT") {
            putPaths.push(pagePath);
            return jsonResponse(200, {
              id: `page-${pagePath}`,
              path: pagePath,
              remoteUrl: `https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey/_wiki?pagePath=${encodeURIComponent(pagePath ?? "")}`,
              url: `https://dev.azure.com/mtn-demo/_apis/wiki/pages/${encodeURIComponent(pagePath ?? "")}`,
            }, { etag: "etag-section" });
          }

          return jsonResponse(500, { message: `Unexpected request ${method} ${url}` });
        },
        token: "server-token",
      },
    );

    assert.deepEqual(putPaths, ["/Business", "/Business/BRS"]);
    assert.equal(result.status, "posted");
    assert.equal(result.pagePath, "/Business/BRS");
    assert.equal(result.remoteRefs.sectionPublish.adoId, "page-/Business/BRS");
    assert.equal(result.remoteRefs.sectionPublish.etag, "etag-section");
    assert.match(result.remoteRefs.sectionPublish.restUrl, /_apis\/wiki\/pages/);
  });

  it("uploads QA image evidence before writing the QA evidence wiki page", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-evidence-"));
    const evidencePath = path.join(tempDir, "proof.png");
    await fs.writeFile(evidencePath, Buffer.from("png-evidence"));

    const attachmentNames = [];
    const pageBodies = [];
    const result = await pushWikiPages(
      {
        organizationUrl: "https://dev.azure.com/mtn-demo",
        pages: [
          {
            content: "placeholder",
            documentId: "qa-test-evidence",
            path: "/QA/Test Evidence",
            title: "QA Test Evidence",
          },
        ],
        projectReference: "MTN Digital Journey",
        qa: {
          evidence: [
            {
              evidenceType: "image",
              fileName: "proof.png",
              id: "evidence-image-1",
              localPath: evidencePath,
              mimeType: "image/png",
              notes: "Run screenshot.",
              runId: "run-1",
              testCaseId: "tc-1",
            },
          ],
        },
      },
      {
        fetchImpl: async (url, options = {}) => {
          const requestUrl = new URL(url);
          const method = options.method ?? "GET";
          const pagePath = requestUrl.searchParams.get("path");

          if (url.includes("/_apis/projects/")) {
            return jsonResponse(200, {
              id: "project-1",
              name: "MTN Digital Journey",
              state: "wellFormed",
            });
          }

          if (url.includes("/_apis/wiki/wikis") && !url.includes("/pages") && !url.includes("/attachments")) {
            return jsonResponse(200, {
              value: [{ id: "wiki-1", name: "MTN Digital Journey.wiki", type: "projectWiki" }],
            });
          }

          if (url.includes("/attachments") && method === "PUT") {
            attachmentNames.push(requestUrl.searchParams.get("name"));
            return jsonResponse(201, {
              path: "/.attachments/proof.png",
              url: "https://dev.azure.com/mtn-demo/_apis/wiki/attachments/proof.png",
            });
          }

          if (url.includes("/pages") && method === "GET") {
            return jsonResponse(404, { message: `${pagePath} was not found` });
          }

          if (url.includes("/pages") && method === "PUT") {
            pageBodies.push(JSON.parse(String(options.body)).content);
            return jsonResponse(200, {
              id: `page-${pagePath}`,
              path: pagePath,
              remoteUrl: `https://dev.azure.com/mtn-demo/MTN%20Digital%20Journey/_wiki?pagePath=${encodeURIComponent(pagePath ?? "")}`,
              url: `https://dev.azure.com/mtn-demo/_apis/wiki/pages/${encodeURIComponent(pagePath ?? "")}`,
            }, { etag: "etag-evidence" });
          }

          return jsonResponse(500, { message: `Unexpected request ${method} ${url}` });
        },
        token: "server-token",
      },
    );

    assert.equal(result.evidenceAttachments[0].status, "posted");
    assert.equal(result.evidenceAttachments[0].evidenceId, "evidence-image-1");
    assert.match(attachmentNames[0] ?? "", /run-1-proof\.png$/);
    assert.match(pageBodies.at(-1) ?? "", /!\[proof.png\]\(\/\.attachments\/proof.png\)/);

    await fs.rm(tempDir, { force: true, recursive: true });
  });

  it("serializes rendered PlantUML as an ADO wiki attachment image", () => {
    const markdown = serializeVisualMarkdown({
      adoAttachmentPath: "/visuals/frs/actors/actors.svg",
      altText: "Actors and personas",
      kind: "plantuml",
      placement: "after-section",
      renderStatus: "rendered",
      title: "Actors and Personas",
    });

    assert.match(markdown, /!\[Actors and personas\]\(\/visuals\/frs\/actors\/actors\.svg\)/);
  });

  it("blocks unrendered PlantUML during section wiki publish", async () => {
    await assert.rejects(
      () =>
        pushWikiSection(
          {
            document: snapshot.documents.find((document) => document.id === "frs"),
            organizationUrl: "https://dev.azure.com/mtn-demo",
            projectReference: "MTN Digital Journey",
            section: {
              badges: ["Actors"],
              body: ["Approved actors and personas content."],
              id: "actors",
              status: "Approved",
              title: "Actors and Personas",
              visuals: [
                {
                  id: "visual-plantuml-1",
                  kind: "plantuml",
                  placement: "after-section",
                  renderStatus: "render-required",
                  sourceText: "@startuml\nactor Customer\n@enduml",
                  title: "Actors Diagram",
                },
              ],
            },
          },
          {
            fetchImpl: async (url) => {
              if (url.includes("/_apis/projects/")) {
                return jsonResponse(200, {
                  id: "project-1",
                  name: "MTN Digital Journey",
                  state: "wellFormed",
                });
              }
              if (url.includes("/_apis/wiki/wikis")) {
                return jsonResponse(200, {
                  value: [{ id: "wiki-1", name: "MTN Digital Journey.wiki", type: "projectWiki" }],
                });
              }
              return jsonResponse(500, { message: `Unexpected request ${url}` });
            },
            token: "server-token",
          },
        ),
      (error) => error instanceof AdoClientError && error.statusCode === 409 && /must be rendered/i.test(error.message),
    );
  });

  it("uploads rendered PlantUML before writing a wiki section", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantuml-wiki-"));
    const diagramPath = path.join(tempDir, "actors.svg");
    await fs.writeFile(diagramPath, "<svg><text>actors</text></svg>");
    const attachmentNames = [];
    const pageBodies = [];

    const result = await pushWikiSection(
      {
        document: snapshot.documents.find((document) => document.id === "frs"),
        organizationUrl: "https://dev.azure.com/mtn-demo",
        projectReference: "MTN Digital Journey",
        section: {
          badges: ["Actors"],
          body: ["Approved actors and personas content."],
          id: "actors",
          status: "Approved",
          title: "Actors and Personas",
          visuals: [
            {
              altText: "Actors and personas",
              documentId: "frs",
              id: "visual-plantuml-2",
              kind: "plantuml",
              localPath: diagramPath,
              placement: "after-section",
              renderMimeType: "image/svg+xml",
              renderStatus: "rendered",
              sectionId: "actors",
              title: "Actors Diagram",
            },
          ],
        },
      },
      {
        fetchImpl: async (url, options = {}) => {
          const requestUrl = new URL(url);
          const method = options.method ?? "GET";
          const pagePath = requestUrl.searchParams.get("path");

          if (url.includes("/_apis/projects/")) {
            return jsonResponse(200, {
              id: "project-1",
              name: "MTN Digital Journey",
              state: "wellFormed",
            });
          }
          if (url.includes("/_apis/wiki/wikis") && !url.includes("/pages") && !url.includes("/attachments")) {
            return jsonResponse(200, {
              value: [{ id: "wiki-1", name: "MTN Digital Journey.wiki", type: "projectWiki" }],
            });
          }
          if (url.includes("/attachments") && method === "PUT") {
            attachmentNames.push(requestUrl.searchParams.get("name"));
            return jsonResponse(201, {
              path: "/visuals/frs/actors/actors.svg",
              url: "https://dev.azure.com/mtn-demo/_apis/wiki/attachments/actors.svg",
            });
          }
          if (url.includes("/pages") && method === "GET") {
            return jsonResponse(404, { message: `${pagePath} was not found` });
          }
          if (url.includes("/pages") && method === "PUT") {
            pageBodies.push(JSON.parse(String(options.body)).content);
            return jsonResponse(200, {
              id: `page-${pagePath}`,
              path: pagePath,
              url: `https://dev.azure.com/mtn-demo/_apis/wiki/pages/${encodeURIComponent(pagePath ?? "")}`,
            }, { etag: "etag-visual" });
          }
          return jsonResponse(500, { message: `Unexpected request ${method} ${url}` });
        },
        token: "server-token",
      },
    );

    assert.equal(result.visualAttachments[0].status, "posted");
    assert.equal(result.visualAttachments[0].visualId, "visual-plantuml-2");
    assert.match(attachmentNames[0] ?? "", /visuals\/frs\/actors\/Actors-Diagram-visual-plantuml-2\.svg$/);
    assert.match(pageBodies.at(-1) ?? "", /!\[Actors and personas\]\(\/visuals\/frs\/actors\/actors\.svg\)/);

    await fs.rm(tempDir, { force: true, recursive: true });
  });

  it("publishes a rendered PlantUML sequence diagram through mock ADO wiki fetch", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantuml-mock-wiki-"));
    const diagramPath = path.join(tempDir, "sequence.svg");
    await fs.writeFile(diagramPath, "<svg><text>sequence</text></svg>");
    const mockFetch = createMockAdoFetch();
    let requestCount = 0;

    const result = await pushWikiSection(
      {
        document: snapshot.documents.find((document) => document.id === "hla-pack"),
        organizationUrl: "https://dev.azure.com/mock-workbench",
        projectReference: "Architecture Workbench Demo",
        section: {
          badges: ["ADR-001"],
          body: ["ADR-001: Use governed bundle purchase sequence traceability."],
          id: "adrs",
          status: "Approved",
          title: "Architecture Decisions / ADRs",
          visuals: [
            {
              altText: "Bundle purchase sequence",
              documentId: "hla-pack",
              id: "visual-mock-sequence",
              kind: "plantuml",
              localPath: diagramPath,
              placement: "after-section",
              renderMimeType: "image/svg+xml",
              renderStatus: "rendered",
              sectionId: "adrs",
              title: "Bundle Sequence",
            },
          ],
        },
      },
      {
        fetchImpl: async (url, options = {}) => {
          requestCount += 1;
          return mockFetch(url, options);
        },
        token: "mock-token",
      },
    );

    assert.ok(requestCount > 0);
    assert.equal(result.visualAttachments[0].status, "posted");
    assert.equal(result.visualAttachments[0].visualId, "visual-mock-sequence");
    assert.match(result.remoteUrl, /mock-workbench/);
    assert.match(result.remoteUrl, /pagePath=%2FArchitecture%2FHLA/);
    assert.match(serializeSectionToMarkdown(result.section), /!\[Bundle purchase sequence\]\(\/visuals\/hla-pack\/adrs\/Bundle-Sequence-visual-mock-sequence\.svg\)/);

    await fs.rm(tempDir, { force: true, recursive: true });
  });

  it("attaches rendered PlantUML to ADO board work items", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantuml-board-"));
    const diagramPath = path.join(tempDir, "functional.svg");
    await fs.writeFile(diagramPath, "<svg><text>functional</text></svg>");
    let attachmentUploadCount = 0;
    const workItemPatches = [];
    const visualSnapshot = {
      ...snapshot,
      documents: snapshot.documents.map((document) =>
        document.id === "frs"
          ? {
              ...document,
              sections: document.sections.map((section) => ({
                ...section,
                visuals: [
                  {
                    altText: "Functional flow",
                    documentId: "frs",
                    id: "visual-board-1",
                    kind: "plantuml",
                    localPath: diagramPath,
                    placement: "after-section",
                    renderMimeType: "image/svg+xml",
                    renderStatus: "rendered",
                    sectionId: section.id ?? "functional-requirements",
                    title: "Functional Flow",
                  },
                ],
              })),
            }
          : document,
      ),
    };

    const result = await pushBoardWorkItems(
      {
        organizationUrl: "https://dev.azure.com/mtn-demo",
        projectReference: "MTN Digital Journey",
        snapshot: visualSnapshot,
      },
      {
        fetchImpl: async (url, options = {}) => {
          const method = options.method ?? "GET";
          if (url.includes("/_apis/projects/")) {
            return jsonResponse(200, {
              id: "project-1",
              name: "MTN Digital Journey",
              state: "wellFormed",
            });
          }
          if (url.includes("/_apis/wit/attachments") && method === "POST") {
            attachmentUploadCount += 1;
            return jsonResponse(201, {
              url: "https://dev.azure.com/mtn-demo/_apis/wit/attachments/diagram-1",
            });
          }
          if (url.includes("/_apis/wit/workitems") && method === "POST") {
            workItemPatches.push(JSON.parse(String(options.body)));
            return jsonResponse(200, {
              id: 100 + workItemPatches.length,
              url: `https://dev.azure.com/mtn-demo/_apis/wit/workItems/${100 + workItemPatches.length}`,
              _links: {
                html: { href: `https://dev.azure.com/mtn-demo/project/_workitems/edit/${100 + workItemPatches.length}` },
              },
            });
          }
          return jsonResponse(500, { message: `Unexpected request ${method} ${url}` });
        },
        token: "server-token",
      },
    );

    assert.equal(attachmentUploadCount, 1);
    assert.ok(result.visualAttachments.some((attachment) => attachment.kind === "work_item_attachment"));
    assert.ok(
      workItemPatches.some((patch) =>
        patch.some((operation) => operation.path === "/relations/-" && operation.value?.rel === "AttachedFile"),
      ),
    );

    await fs.rm(tempDir, { force: true, recursive: true });
  });

  it("normalizes remote refs for projects, wiki pages, and work items", () => {
    const refs = buildRemoteRefs({
      organizationUrl: "https://dev.azure.com/mtn-demo",
      project: {
        id: "project-1",
        name: "MTN Digital Journey",
        url: "https://dev.azure.com/mtn-demo/_apis/projects/project-1",
      },
      projectReference: "MTN Digital Journey",
      status: "synced",
      wiki: {
        id: "wiki-1",
        name: "MTN Digital Journey.wiki",
        url: "https://dev.azure.com/mtn-demo/_apis/wiki/wikis/wiki-1",
      },
      wikiPages: [
        {
          adoId: "page-1",
          documentId: "brs",
          etag: "etag-1",
          pagePath: "/Business/BRS",
          remoteUrl: "https://dev.azure.com/mtn-demo/project/_wiki/wikis/wiki?pagePath=%2FBusiness%2FBRS",
          restUrl: "https://dev.azure.com/mtn-demo/_apis/wiki/pages/page-1",
          status: "created",
          title: "BRS",
        },
      ],
      workItems: [
        {
          id: 101,
          temporaryId: "story-contract",
          title: "Customer Order API contract test evidence",
          url: "https://dev.azure.com/mtn-demo/_apis/wit/workItems/101",
          webUrl: "https://dev.azure.com/mtn-demo/project/_workitems/edit/101",
        },
      ],
    });

    assert.equal(refs.project.adoId, "project-1");
    assert.match(refs.project.webUrl, /MTN%20Digital%20Journey$/);
    assert.equal(refs.wiki.adoId, "wiki-1");
    assert.equal(refs.wikiPages[0].adoId, "page-1");
    assert.equal(refs.wikiPages[0].etag, "etag-1");
    assert.equal(refs.workItems[0].adoId, "101");
    assert.match(refs.workItems[0].webUrl, /_workitems\/edit\/101/);
  });

  it("serializes stage documents to deterministic ADO wiki pages", () => {
    const pages = serializeSnapshotToWikiPages(snapshot);
    const brs = pages.find((page) => page.path === "/Business/BRS");

    assert.ok(brs);
    assert.equal(pages.some((page) => page.path === "/Traceability/Matrix"), true);
    assert.match(brs.content, /# Business Requirements Specification/);
    assert.match(brs.content, /\*\*Status:\*\* Reviewed/);
    assert.match(brs.content, /REQ-001 -> eTOM Customer Information Management/);
  });

  it("serializes BDD into QA wiki pages and ADO Test Case payloads", () => {
    const pages = serializeSnapshotToWikiPages(snapshot);
    const qaCases = pages.find((page) => page.path === "/QA/Test Cases");
    const qaEvidence = pages.find((page) => page.path === "/QA/Test Evidence");
    const mapping = buildAdoTestPlanMapping({
      organizationUrl: snapshot.organizationUrl,
      projectReference: snapshot.projectReference,
      qa: snapshot.qa,
      wikiPages: pages,
    });
    const testCase = mapping.testCases[0];
    const patch = createWorkItemPatch(
      {
        description: testCase.description,
        tags: testCase.tags,
        testStepsXml: testCase.testStepsXml,
        title: testCase.title,
        type: "Test Case",
      },
    );

    assert.ok(qaCases);
    assert.ok(qaEvidence);
    assert.match(qaCases.content, /```gherkin/);
    assert.match(qaCases.content, /Given an authenticated customer/);
    assert.match(qaEvidence.content, /!\[balance-pass.png\]\(\/\.attachments\/balance-pass.png\)/);
    assert.match(qaEvidence.content, /run-fr-001-preprod/);
    assert.ok(testCase.tags.includes("BDD"));
    assert.match(testCase.description, /Feature: Quality Engineering behaviour coverage/);
    assert.match(testCase.wikiUrl, /pagePath=%2FQA%2FTest\+Evidence|pagePath=%2FQA%2FTest%20Evidence/);
    assert.ok(patch.some((operation) => operation.path === "/fields/Microsoft.VSTS.TCM.Steps"));
    assert.match(
      String(patch.find((operation) => operation.path === "/fields/Microsoft.VSTS.TCM.Steps")?.value),
      /Given an authenticated customer/,
    );
  });

  it("maps documents and contracts into Agile Epic, Feature, and User Story items", () => {
    const mapping = buildBoardWorkItems(snapshot);

    assert.equal(mapping.hierarchy, "Epic -> Feature -> User Story");
    assert.equal(mapping.workItems[0].type, "Epic");
    assert.equal(mapping.workItems.some((item) => item.type === "Feature"), true);

    const contractStory = mapping.workItems.find((item) =>
      item.title === "Customer Order API contract test evidence"
    );
    assert.ok(contractStory);
    assert.equal(contractStory.type, "User Story");
    assert.deepEqual(contractStory.tags, ["API Contract", "FRS", "Test Evidence"]);
    assert.ok(mapping.workItems.some((item) => item.type === "Test Case" && item.tags.includes("BDD")));
  });

  it("creates JSON Patch payloads with tags, parent links, and wiki hyperlinks", () => {
    const patch = createWorkItemPatch(
      {
        description: "Contract evidence",
        tags: ["API Contract", "FRS"],
        title: "Customer Order API contract test evidence",
      },
      {
        parentUrl: "https://dev.azure.com/mtn-demo/_apis/wit/workItems/101",
        wikiUrl: "https://dev.azure.com/mtn-demo/project/_wiki/wikis/project.wiki?pagePath=%2FBusiness%2FBRS",
      },
    );

    assert.deepEqual(patch[0], {
      op: "add",
      path: "/fields/System.Title",
      value: "Customer Order API contract test evidence",
    });
    assert.equal(patch[2].value, "API Contract; FRS");
    assert.equal(patch.some((operation) => operation.value?.rel === "Hyperlink"), true);
    assert.equal(patch.some((operation) => operation.value?.rel === "System.LinkTypes.Hierarchy-Reverse"), true);
  });

  it("maps wiki markdown content into editable draft sections", () => {
    const sections = mapWikiContentToDraftSections(`
# Business Requirements Specification

## Business Requirements

**Status:** Reviewed

REQ-001: Customers must be able to check balance information.

**Traceability badges:** REQ-001

## Risks and Dependencies

- Incomplete eligibility rules.
`);

    assert.deepEqual(sections, [
      {
        body: ["REQ-001: Customers must be able to check balance information."],
        title: "Business Requirements",
      },
      {
        body: ["Incomplete eligibility rules."],
        title: "Risks and Dependencies",
      },
    ]);
  });

  it("replaces only the matching wiki section content", () => {
    const updated = replaceWikiSectionContent(
      [
        "# Business Requirements Specification",
        "",
        "## Executive Summary",
        "",
        "**Status:** Draft",
        "",
        "Old summary.",
        "",
        "## Risks and Dependencies",
        "",
        "Existing risk text.",
        "",
      ].join("\n"),
      {
        badges: ["Business case"],
        body: ["New approved summary."],
        status: "Approved",
        title: "Executive Summary",
      },
    );

    assert.match(updated, /New approved summary/);
    assert.doesNotMatch(updated, /Old summary/);
    assert.match(updated, /Existing risk text/);
  });

  it("serializes a single wiki section with status and badges", () => {
    const markdown = serializeSectionToMarkdown({
      badges: ["Outcome"],
      body: ["Approved text."],
      status: "Approved",
      title: "Executive Summary",
    });

    assert.match(markdown, /## Executive Summary/);
    assert.match(markdown, /\*\*Status:\*\* Approved/);
    assert.match(markdown, /\*\*Traceability badges:\*\* Outcome/);
  });
});

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? headers[name] ?? "",
    },
    text: async () => JSON.stringify(body),
  };
}

it("maps structured requirements and criteria once and resolves scoped document wiki links", () => {
  const scoped = {
    ...snapshot,
    documents: snapshot.documents.map(document => ({ ...document, id: `project-a::${document.id}` })),
    requirementRecords: [
      { id: "business-record", key: "BR-001", kind: "business", title: "Make prices clear", outcome: "Customers see the total.", owner: "Business owner", priority: "High", status: "approved", revision: 1 },
      { id: "functional-record", key: "FR-001", kind: "functional", title: "Display the total", outcome: "The checkout includes taxes.", parentId: "business-record", owner: "FA", priority: "High", status: "approved", revision: 2 },
    ],
    acceptanceCriteria: [{ id: "criterion", key: "AC-001", requirementId: "functional-record", title: "Checkout total", given: "a selected offer", when: "checkout opens", then: "the complete total is displayed" }],
  };
  const mapping = buildBoardWorkItems(scoped);
  const functional = mapping.workItems.find(item => item.temporaryId === "story-requirement-functional-record");
  assert.ok(functional);
  assert.ok(functional.tags.includes("AC-001"));
  assert.match(functional.description, /Given a selected offer/);
  assert.match(functional.description, /Business source: BR-001/);
  assert.ok(functional.wikiUrl?.includes("Business%2FFRS"));
  assert.equal(mapping.workItems.filter(item => item.title.startsWith("FR-001 ")).length, 1);
});

it("does not fabricate a contract story for projects without saved contracts", () => {
  const mapping = buildBoardWorkItems({ documents: [], apiContracts: [] });
  assert.ok(!mapping.workItems.some(item => item.temporaryId.startsWith("story-contract-")));
});
