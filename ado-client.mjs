import fs from "node:fs/promises";
import path from "node:path";

export const ADO_API_VERSION = "7.1";
export const DEFAULT_PROCESS_NAME = "Agile";

export const WIKI_PAGE_DEFINITIONS = [
  { documentId: "standards-os", path: "/Standards/Standards Setup", title: "Standards Setup" },
  { documentId: "brs", path: "/Business/BRS", title: "BRS" },
  { documentId: "frs", path: "/Business/FRS", title: "FRS" },
  { documentId: "api-contracts", path: "/Business/API Contracts", title: "API Contracts" },
  { documentId: "qa-assurance", path: "/QA/Test Strategy", title: "QA Test Strategy" },
  { documentId: "hla-pack", path: "/Architecture/HLA", title: "HLA" },
  { documentId: "adrs", path: "/Architecture/ADRs", title: "ADRs" },
  { documentId: "traceability-matrix", path: "/Traceability/Matrix", title: "Traceability Matrix" },
  { documentId: "qa-coverage-matrix", path: "/QA/Coverage Matrix", title: "QA Coverage Matrix" },
  { documentId: "qa-test-cases", path: "/QA/Test Cases", title: "QA Test Cases" },
  { documentId: "qa-test-evidence", path: "/QA/Test Evidence", title: "QA Test Evidence" },
  { documentId: "qa-defects-closure", path: "/QA/Defects and Closure", title: "QA Defects and Closure" },
];

function logicalDocumentId(id = "") {
  const value = String(id ?? "");
  const marker = "::";
  const index = value.lastIndexOf(marker);
  return index >= 0 ? value.slice(index + marker.length) : value;
}

export class AdoClientError extends Error {
  constructor(message, { statusCode = 500, details = undefined, url = undefined } = {}) {
    super(message);
    this.name = "AdoClientError";
    this.statusCode = statusCode;
    this.details = details;
    this.url = url;
  }
}

export function normalizeOrganizationUrl(input, { allowCustomHosts = false } = {}) {
  const rawValue = String(input ?? "").trim().replace(/\/+$/, "");

  if (!rawValue) {
    throw new AdoClientError("organizationUrl is required unless ADO_ORG_URL is configured.", {
      statusCode: 400,
    });
  }

  const candidate = /^[a-z][a-z\d+\-.]*:\/\//i.test(rawValue)
    ? rawValue
    : rawValue.includes(".") || rawValue.includes("/")
      ? `https://${rawValue}`
      : `https://dev.azure.com/${rawValue}`;

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new AdoClientError("organizationUrl must be a valid Azure DevOps organization URL.", {
      statusCode: 400,
    });
  }

  if (url.protocol !== "https:") {
    throw new AdoClientError("Azure DevOps organization URL must use https.", { statusCode: 400 });
  }

  if (url.hostname !== "dev.azure.com" && !allowCustomHosts) {
    throw new AdoClientError(
      "Only dev.azure.com Azure DevOps Services URLs are allowed. Set ADO_ALLOW_CUSTOM_ORG_HOSTS=true to allow custom hosts.",
      { statusCode: 400 },
    );
  }

  const organization = url.hostname === "dev.azure.com"
    ? url.pathname.split("/").filter(Boolean)[0]
    : url.pathname.split("/").filter(Boolean)[0] || url.hostname.split(".")[0];

  if (!organization) {
    throw new AdoClientError("organizationUrl must include an organization name.", {
      statusCode: 400,
    });
  }

  return {
    host: url.hostname,
    organization,
    organizationUrl: `https://${url.hostname}/${organization}`,
  };
}

export function requireProjectReference(projectReference) {
  const value = String(projectReference ?? "").trim();

  if (!value) {
    throw new AdoClientError("projectReference is required.", { statusCode: 400 });
  }

  return value;
}

export function buildAdoApiUrl({ organizationUrl, project, segments = [], query = {} }, options = {}) {
  const normalized = normalizeOrganizationUrl(organizationUrl, options);
  const url = new URL(`https://${normalized.host}`);
  const pathSegments = [
    normalized.organization,
    ...(project ? [project] : []),
    ...segments,
  ].map((segment) => encodeURIComponent(String(segment)));

  url.pathname = `/${pathSegments.join("/")}`;

  for (const [key, value] of Object.entries({ "api-version": ADO_API_VERSION, ...query })) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

export function buildProjectWebUrl({ organizationUrl, projectReference }) {
  const normalized = normalizeOrganizationUrl(organizationUrl);
  return `${normalized.organizationUrl}/${encodeURIComponent(requireProjectReference(projectReference))}`;
}

function clampLimit(value, fallback, max) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(parsed, max);
}

function normalizeAdoProject(project = {}, organizationUrl) {
  const name = String(project.name ?? project.projectName ?? project.id ?? "");
  return {
    description: typeof project.description === "string" ? project.description : undefined,
    id: typeof project.id === "string" ? project.id : undefined,
    name,
    restUrl: typeof project.url === "string" ? project.url : undefined,
    state: typeof project.state === "string" ? project.state : undefined,
    visibility: typeof project.visibility === "string" ? project.visibility : undefined,
    webUrl:
      typeof project.webUrl === "string"
        ? project.webUrl
        : name
          ? buildProjectWebUrl({ organizationUrl, projectReference: name })
          : undefined,
  };
}

export function buildWikiHomeUrl({ organizationUrl, projectReference, wikiName }) {
  const normalized = normalizeOrganizationUrl(organizationUrl);
  return `${normalized.organizationUrl}/${encodeURIComponent(requireProjectReference(projectReference))}/_wiki/wikis/${encodeURIComponent(String(wikiName))}`;
}

export function createAdoClient({
  allowCustomHosts = false,
  fetchImpl = fetch,
  organizationUrl,
  token,
} = {}) {
  const normalized = normalizeOrganizationUrl(organizationUrl, { allowCustomHosts });

  if (!token) {
    throw new AdoClientError("ADO_PAT is not configured on the server.", { statusCode: 401 });
  }

  const authHeader = `Basic ${Buffer.from(`:${token}`).toString("base64")}`;

  const requestAbsolute = async (url, { body, contentType = "application/json", headers = {}, method = "GET" } = {}) => {
    const requestHeaders = {
      Accept: "application/json",
      Authorization: authHeader,
      ...headers,
    };

    const requestBody = body === undefined
      ? undefined
      : typeof body === "string" || body instanceof Uint8Array || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body);

    if (requestBody !== undefined && contentType) {
      requestHeaders["Content-Type"] = contentType;
    }

    const response = await fetchImpl(url, {
      body: requestBody,
      headers: requestHeaders,
      method,
    });
    const responseText = await response.text();
    const payload = parseMaybeJson(responseText);

    if (!response.ok) {
      throw new AdoClientError(extractAdoErrorMessage(payload, response.status), {
        details: payload,
        statusCode: response.status,
        url,
      });
    }

    return {
      body: payload,
      headers: {
        continuationToken:
          response.headers?.get?.("x-ms-continuationtoken") ??
          response.headers?.get?.("x-ms-continuation-token") ??
          "",
        etag: response.headers?.get?.("etag") ?? response.headers?.get?.("ETag") ?? "",
      },
      status: response.status,
      url,
    };
  };

  const request = ({ project, query = {}, segments = [], ...options }) =>
    requestAbsolute(
      buildAdoApiUrl({
        organizationUrl: normalized.organizationUrl,
        project,
        query: { ...query, "api-version": query["api-version"] ?? ADO_API_VERSION },
        segments,
      }, { allowCustomHosts }),
      options,
    );

  return {
    organization: normalized.organization,
    organizationUrl: normalized.organizationUrl,
    request,
    requestAbsolute,
  };
}

export function buildCreatePreview({
  organizationUrl,
  processName = DEFAULT_PROCESS_NAME,
  projectReference,
} = {}) {
  const projectName = requireProjectReference(projectReference);
  const normalized = normalizeOrganizationUrl(organizationUrl);

  return {
    boardMapping: {
      epic: "One Epic for the project or initiative",
      features: [
        "Business requirements and process alignment",
        "Functional analysis and API contracts",
        "QA and test assurance",
        "Architecture views and decisions",
      ],
      userStories: [
        "Business requirements",
        "Functional requirements",
        "API contracts tagged API Contract, FRS, Test Evidence",
        "QA test cases and bugs linked to ADO Test Plans",
        "Architecture work items",
      ],
    },
    organizationUrl: normalized.organizationUrl,
    processName,
    projectName,
    status: "create-ready",
    wikiName: `${projectName}.wiki`,
    wikiPages: WIKI_PAGE_DEFINITIONS.map(({ path, title }) => ({ path, title })),
  };
}

export async function resolveAdoProject(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const client = buildClientFromInput(input, clientOptions);

  try {
    const result = await client.request({
      query: { includeCapabilities: "true" },
      segments: ["_apis", "projects", projectReference],
    });

    return {
      organizationUrl: client.organizationUrl,
      project: result.body,
      projectReference,
      remoteRefs: buildRemoteRefs({
        organizationUrl: client.organizationUrl,
        project: result.body,
        projectReference,
        status: "linked existing",
      }),
      status: "linked existing",
    };
  } catch (error) {
    if (error instanceof AdoClientError && error.statusCode === 404) {
      return {
        organizationUrl: client.organizationUrl,
        projectReference,
        status: "missing",
      };
    }

    throw error;
  }
}

function normalizeForProjectMatch(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function searchAdoProjects(input = {}, clientOptions = {}) {
  const client = buildClientFromInput(input, clientOptions);
  // Separator-insensitive token match: "Agentic-MTN" or "agentic_mtn" must find
  // the ADO project named "Agentic MTN".
  const queryTokens = normalizeForProjectMatch(input.query).split(" ").filter(Boolean);
  const limit = clampLimit(input.limit, 25, 100);
  const pageSize = Math.min(Math.max(limit, 25), 100);
  const collected = [];
  let continuationToken = "";
  let attempts = 0;

  do {
    const result = await client.request({
      query: {
        "$top": pageSize,
        ...(continuationToken ? { continuationToken } : {}),
      },
      segments: ["_apis", "projects"],
    });
    const projects = Array.isArray(result.body?.value) ? result.body.value : [];
    collected.push(...projects);
    continuationToken = String(result.headers?.continuationToken ?? "");
    attempts += 1;
  } while (continuationToken && attempts < 20 && collected.length < 500);

  const projects = collected
    .map((project) => normalizeAdoProject(project, client.organizationUrl))
    .filter((project) => {
      if (!queryTokens.length) {
        return true;
      }
      const haystack = normalizeForProjectMatch(
        [project.id, project.name, project.description].filter(Boolean).join(" "),
      );
      return queryTokens.every((token) => haystack.includes(token));
    })
    .slice(0, limit);

  return {
    organizationUrl: client.organizationUrl,
    projects,
    query: input.query ?? "",
  };
}

export async function createAdoProject(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const processName = input.processName ?? DEFAULT_PROCESS_NAME;
  const client = buildClientFromInput(input, clientOptions);
  const process = await resolveProcess(client, processName);
  const createResult = await client.request({
    body: {
      capabilities: {
        processTemplate: {
          templateTypeId: process.typeId,
        },
        versioncontrol: {
          sourceControlType: "Git",
        },
      },
      description:
        input.description ?? "Created by the MTN requirements-to-architecture workbench.",
      name: projectReference,
      visibility: "private",
    },
    method: "POST",
    segments: ["_apis", "projects"],
  });

  const operation = createResult.body ?? {};
  const operationResult = operation.url
    ? await pollOperation(client, operation.url, input.maxPolls ?? 8)
    : operation;
  const resolvedProject = await waitForProjectReady(client, projectReference, input.maxPolls ?? 8);
  const wiki = await ensureProjectWiki(client, projectReference, resolvedProject);

  return {
    operation,
    operationResult,
    organizationUrl: client.organizationUrl,
    process,
    project: resolvedProject,
    projectReference,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project: resolvedProject,
      projectReference,
      status: "created",
      wiki,
    }),
    status: "created",
    wiki,
  };
}

export async function pushWikiPages(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const client = buildClientFromInput(input, clientOptions);
  const project = await getProject(client, projectReference);
  const wiki = await ensureProjectWiki(client, projectReference, project);
  const qa = input.qa ?? input.snapshot?.qa;
  const visualAttachments = await uploadWikiVisualAttachments(
    client,
    projectReference,
    wiki,
    input.snapshot?.documents ?? [],
  );
  const evidenceAttachments = qa
    ? await uploadQaEvidenceAttachments(client, projectReference, wiki, qa)
    : [];
  const snapshot = {
    ...input.snapshot,
    documents: applyVisualAttachmentsToDocuments(input.snapshot?.documents ?? [], visualAttachments),
    qaEvidenceAttachments: evidenceAttachments,
    visualAttachments,
    organizationUrl: client.organizationUrl,
    projectReference,
  };
  const pages = (input.pages ?? serializeSnapshotToWikiPages(snapshot)).map((page) =>
    logicalDocumentId(page.documentId) === "qa-test-evidence" && qa
      ? {
          ...page,
          content: serializeQaEvidence(qa, snapshot),
        }
      : page
  );
  const pushedPages = [];

  for (const page of pages) {
    await ensureWikiPageAncestors(client, projectReference, wiki, page.path);
    const existing = await getWikiPageIfExists(client, projectReference, wiki, page.path);
    const headers = existing?.etag ? { "If-Match": existing.etag } : {};
    const result = await client.request({
      body: { content: page.content },
      headers,
      method: "PUT",
      project: projectReference,
      query: {
        comment: `Published from MTN workbench (${input.publishMode ?? "draft-and-approved"})`,
        path: page.path,
      },
      segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "pages"],
    });

    const remoteUrl = result.body?.remoteUrl ?? buildWikiWebUrl({
      organizationUrl: client.organizationUrl,
      path: page.path,
      projectReference,
      wikiName: wiki.name,
    });
    pushedPages.push({
      adoId: result.body?.id,
      documentId: page.documentId,
      etag: result.headers.etag,
      pagePath: page.path,
      remoteUrl,
      restUrl: result.body?.url,
      status: existing ? "updated" : "created",
      title: page.title,
    });
  }

  return {
    organizationUrl: client.organizationUrl,
    evidenceAttachments,
    project,
    projectReference,
    pushedPages,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project,
      projectReference,
      status: "wiki-pushed",
      visualAttachments,
      wiki,
      wikiPages: pushedPages,
    }),
    status: "wiki-pushed",
    visualAttachments,
    wiki,
  };
}

export async function pushWikiSection(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const client = buildClientFromInput(input, clientOptions);
  const project = await getProject(client, projectReference);
  const wiki = await ensureProjectWiki(client, projectReference, project);
  const definition = WIKI_PAGE_DEFINITIONS.find((page) => page.documentId === logicalDocumentId(input.document?.id));

  if (!definition) {
    throw new AdoClientError("Document does not map to a configured ADO wiki page.", {
      statusCode: 400,
    });
  }

  if (!input.section?.title) {
    throw new AdoClientError("section is required for section publishing.", { statusCode: 400 });
  }

  const visualAttachments = await uploadWikiVisualAttachments(client, projectReference, wiki, [
    { ...input.document, sections: [input.section] },
  ]);
  const section = applyVisualAttachmentsToSection(input.section, visualAttachments);
  const existing = await getWikiPageIfExists(client, projectReference, wiki, definition.path, true);
  await ensureWikiPageAncestors(client, projectReference, wiki, definition.path);
  const content = existing
    ? replaceWikiSectionContent(existing.content, section)
    : serializeSectionPage(input.document, section, {
        ...input.snapshot,
        generatedAt: input.generatedAt,
        publishMode: input.publishMode ?? "section-approved",
      });
  const headers = existing?.etag ? { "If-Match": existing.etag } : {};
  const result = await client.request({
    body: { content },
    headers,
    method: "PUT",
    project: projectReference,
    query: {
      comment: `Published approved section from MTN workbench: ${input.section.title}`,
      path: definition.path,
    },
    segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "pages"],
  });
  const remoteUrl = result.body?.remoteUrl ?? buildWikiWebUrl({
    organizationUrl: client.organizationUrl,
    path: definition.path,
    projectReference,
    wikiName: wiki.name,
  });

  return {
    adoId: result.body?.id,
    documentId: input.document.id,
    etag: result.headers.etag,
    organizationUrl: client.organizationUrl,
    pagePath: definition.path,
    project,
    projectReference,
    remoteUrl,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project,
      projectReference,
      sectionPublish: {
        adoId: result.body?.id,
        documentId: input.document.id,
        etag: result.headers.etag,
        localId: `${input.document.id}:${input.section.id}`,
        localType: "document_section",
        pagePath: definition.path,
        remoteUrl,
        restUrl: result.body?.url,
        sectionId: input.section.id,
        status: existing ? "remote updated" : "posted",
        title: input.section.title,
      },
      status: "section-pushed",
      visualAttachments,
      wiki,
      wikiPages: [
        {
          adoId: result.body?.id,
          documentId: input.document.id,
          etag: result.headers.etag,
          pagePath: definition.path,
          remoteUrl,
          restUrl: result.body?.url,
          status: existing ? "remote updated" : "posted",
          title: definition.title,
        },
      ],
    }),
    restUrl: result.body?.url,
    section,
    sectionId: input.section.id,
    sectionTitle: input.section.title,
    status: existing ? "remote updated" : "posted",
    visualAttachments,
    wiki,
  };
}

export async function pullWikiPages(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const client = buildClientFromInput(input, clientOptions);
  const project = await getProject(client, projectReference);
  const wiki = await ensureProjectWiki(client, projectReference, project);
  const paths = input.paths ?? WIKI_PAGE_DEFINITIONS.map((page) => page.path);
  const pages = [];

  for (const pagePath of paths) {
    const definition = WIKI_PAGE_DEFINITIONS.find((page) => page.path === pagePath);
    const page = await getWikiPageIfExists(client, projectReference, wiki, pagePath, true);

    if (!page) {
      pages.push({
        documentId: definition?.documentId ?? slugify(pagePath),
        found: false,
        pagePath,
        sections: [],
      });
      continue;
    }

    pages.push({
      content: page.content,
      documentId: definition?.documentId ?? slugify(pagePath),
      etag: page.etag,
      found: true,
      pageId: page.page?.id,
      pagePath,
      remoteUrl: page.page?.remoteUrl ?? buildWikiWebUrl({
        organizationUrl: client.organizationUrl,
        path: pagePath,
        projectReference,
        wikiName: wiki.name,
      }),
      restUrl: page.page?.url,
      sections: mapWikiContentToDraftSections(page.content),
    });
  }

  return {
    importedDrafts: pages.filter((page) => page.found),
    organizationUrl: client.organizationUrl,
    pages,
    project,
    projectReference,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project,
      projectReference,
      status: "imported",
      wiki,
      wikiPages: pages
        .filter((page) => page.found)
        .map((page) => ({
          adoId: page.pageId,
          documentId: page.documentId,
          etag: page.etag,
          pagePath: page.pagePath,
          remoteUrl: page.remoteUrl,
          restUrl: page.restUrl,
          status: "imported",
          title: WIKI_PAGE_DEFINITIONS.find((definition) => definition.path === page.pagePath)?.title ?? page.pagePath,
        })),
    }),
    status: "imported",
    wiki,
  };
}

export async function pushBoardWorkItems(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);

  if (input.previewOnly) {
    const normalized = normalizeOrganizationUrl(input.organizationUrl ?? "https://dev.azure.com/preview");
    const snapshot = {
      ...input.snapshot,
      organizationUrl: normalized.organizationUrl,
      projectReference,
    };
    const wikiPages = input.wikiPages ?? serializeSnapshotToWikiPages(snapshot);

    return {
      mapping: buildBoardWorkItems(snapshot, wikiPages),
      organizationUrl: normalized.organizationUrl,
      projectReference,
      status: "board-preview",
    };
  }

  const client = buildClientFromInput(input, clientOptions);
  const project = await getProject(client, projectReference);
  const wikiPages = input.wikiPages ?? serializeSnapshotToWikiPages({
    ...input.snapshot,
    organizationUrl: client.organizationUrl,
    projectReference,
  });
  const mapping = buildBoardWorkItems({
    ...input.snapshot,
    organizationUrl: client.organizationUrl,
    projectReference,
  }, wikiPages);

  if (input.previewOnly) {
    return {
      mapping,
      organizationUrl: client.organizationUrl,
      projectReference,
      status: "board-preview",
    };
  }

  const createdByTemporaryId = new Map();
  const created = [];
  const uploadedVisuals = new Map();
  const visualAttachments = [];

  for (const workItem of mapping.workItems) {
    const parent = workItem.parentTemporaryId
      ? createdByTemporaryId.get(workItem.parentTemporaryId)
      : undefined;
    const workItemVisualAttachments = await uploadWorkItemVisualAttachments(
      client,
      projectReference,
      workItem.visuals ?? [],
      uploadedVisuals,
      workItem.temporaryId,
    );
    visualAttachments.push(...workItemVisualAttachments);
    const patch = createWorkItemPatch(workItem, {
      parentUrl: parent?.url,
      visualAttachments: workItemVisualAttachments.filter((attachment) => attachment.status === "posted"),
      wikiUrl: workItem.wikiUrl,
    });
    const result = await client.request({
      body: patch,
      contentType: "application/json-patch+json",
      method: "POST",
      project: projectReference,
      segments: ["_apis", "wit", "workitems", `$${workItem.type}`],
    });
    const createdWorkItem = {
      id: result.body?.id,
      temporaryId: workItem.temporaryId,
      title: workItem.title,
      type: workItem.type,
      url: result.body?.url,
      visualAttachments: workItemVisualAttachments,
      webUrl: result.body?._links?.html?.href,
    };

    createdByTemporaryId.set(workItem.temporaryId, createdWorkItem);
    created.push(createdWorkItem);
  }

  return {
    created,
    mapping,
    organizationUrl: client.organizationUrl,
    project,
    projectReference,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project,
      projectReference,
      status: "board-pushed",
      visualAttachments,
      workItems: created,
    }),
    status: "board-pushed",
    visualAttachments,
  };
}

export async function pushAdoTestPlans(input, clientOptions = {}) {
  const projectReference = requireProjectReference(input.projectReference);
  const qa = input.qa ?? input.snapshot?.qa ?? {};

  if (input.previewOnly) {
    return {
      mapping: buildAdoTestPlanMapping({
        documents: input.snapshot?.documents ?? [],
        organizationUrl: normalizeOrganizationUrl(input.organizationUrl ?? "https://dev.azure.com/preview").organizationUrl,
        projectReference,
        qa,
        wikiPages: input.wikiPages,
      }),
      organizationUrl: normalizeOrganizationUrl(input.organizationUrl ?? "https://dev.azure.com/preview").organizationUrl,
      projectReference,
      status: "test-plan-preview",
    };
  }

  const client = buildClientFromInput(input, clientOptions);
  const project = await getProject(client, projectReference);
  const mapping = buildAdoTestPlanMapping({
    documents: input.snapshot?.documents ?? [],
    organizationUrl: client.organizationUrl,
    projectReference,
    qa,
    wikiPages: input.wikiPages,
  });
  const planResult = await client.request({
    body: {
      areaPath: project.name ?? projectReference,
      iteration: project.name ?? projectReference,
      name: mapping.planName,
    },
    method: "POST",
    project: projectReference,
    segments: ["_apis", "testplan", "plans"],
  });
  const plan = planResult.body ?? {};
  const planId = plan.id ?? plan.planId;
  const suites = [];
  const createdCases = [];
  const createdBugs = [];
  const uploadedVisuals = new Map();
  const visualAttachments = [];

  for (const suite of mapping.suites) {
    const suiteResult = await client.request({
      body: {
        name: suite.name,
        suiteType: "staticTestSuite",
      },
      method: "POST",
      project: projectReference,
      segments: ["_apis", "testplan", "Plans", planId, "suites"],
    });
    suites.push({
      id: suiteResult.body?.id,
      localId: suite.localId,
      name: suite.name,
      url: suiteResult.body?.url,
      webUrl: suiteResult.body?._links?.web?.href ?? buildAdoTestSuiteWebUrl({
        organizationUrl: client.organizationUrl,
        planId,
        projectReference,
        suiteId: suiteResult.body?.id,
      }),
    });
  }

  for (const testCase of mapping.testCases) {
    const testCaseVisualAttachments = await uploadWorkItemVisualAttachments(
      client,
      projectReference,
      testCase.visuals ?? [],
      uploadedVisuals,
      testCase.localId,
    );
    visualAttachments.push(...testCaseVisualAttachments);
    const result = await client.request({
      body: createWorkItemPatch(
        {
          description: testCase.description,
          tags: testCase.tags,
          testStepsXml: testCase.testStepsXml,
          title: testCase.title,
          type: "Test Case",
        },
        {
          visualAttachments: testCaseVisualAttachments.filter((attachment) => attachment.status === "posted"),
          wikiUrl: testCase.wikiUrl,
        },
      ),
      contentType: "application/json-patch+json",
      method: "POST",
      project: projectReference,
      segments: ["_apis", "wit", "workitems", "$Test Case"],
    });
    createdCases.push({
      id: result.body?.id,
      localId: testCase.localId,
      title: testCase.title,
      url: result.body?.url,
      visualAttachments: testCaseVisualAttachments,
      webUrl: result.body?._links?.html?.href,
    });
  }

  for (const bug of mapping.bugs) {
    const bugVisualAttachments = await uploadWorkItemVisualAttachments(
      client,
      projectReference,
      bug.visuals ?? [],
      uploadedVisuals,
      bug.localId,
    );
    visualAttachments.push(...bugVisualAttachments);
    const result = await client.request({
      body: createWorkItemPatch(
        {
          description: bug.description,
          tags: bug.tags,
          title: bug.title,
          type: "Bug",
        },
        {
          visualAttachments: bugVisualAttachments.filter((attachment) => attachment.status === "posted"),
          wikiUrl: bug.wikiUrl,
        },
      ),
      contentType: "application/json-patch+json",
      method: "POST",
      project: projectReference,
      segments: ["_apis", "wit", "workitems", "$Bug"],
    });
    createdBugs.push({
      id: result.body?.id,
      localId: bug.localId,
      title: bug.title,
      url: result.body?.url,
      visualAttachments: bugVisualAttachments,
      webUrl: result.body?._links?.html?.href,
    });
  }

  const planWebUrl = plan._links?.web?.href ?? buildAdoTestPlanWebUrl({
    organizationUrl: client.organizationUrl,
    planId,
    projectReference,
  });

  return {
    mapping,
    organizationUrl: client.organizationUrl,
    project,
    projectReference,
    remoteRefs: buildRemoteRefs({
      organizationUrl: client.organizationUrl,
      project,
      projectReference,
      status: "test-plan-pushed",
      testPlans: [
        {
          adoId: planId,
          localId: "qa-test-plan",
          localType: "qa",
          name: mapping.planName,
          restUrl: plan.url ?? planResult.url,
          status: "created",
          webUrl: planWebUrl,
        },
      ],
      testSuites: suites,
      testCases: createdCases,
      bugs: createdBugs,
      visualAttachments,
    }),
    status: "test-plan-pushed",
    testPlans: {
      createdBugs,
      createdCases,
      plan: {
        id: planId,
        name: mapping.planName,
        restUrl: plan.url ?? planResult.url,
        webUrl: planWebUrl,
      },
      suites,
    },
    visualAttachments,
  };
}

export async function publishAllToAdo(input, clientOptions = {}) {
  const wikiResult = await pushWikiPages(input, clientOptions);
  const boardResult = await pushBoardWorkItems({
    ...input,
    wikiPages: wikiResult.pushedPages.map((page) => ({
      documentId: page.documentId,
      path: page.pagePath,
      title: page.title,
    })),
  }, clientOptions);

  let testPlanResult;
  try {
    testPlanResult = await pushAdoTestPlans({
      ...input,
      wikiPages: wikiResult.pushedPages.map((page) => ({
        documentId: page.documentId,
        path: page.pagePath,
        remoteUrl: page.remoteUrl,
        title: page.title,
      })),
    }, clientOptions);
  } catch (error) {
    testPlanResult = {
      error: error instanceof Error ? error.message : "ADO Test Plans push failed.",
      status: "test-plan-fallback",
    };
  }

  return {
    board: boardResult,
    organizationUrl: wikiResult.organizationUrl,
    projectReference: wikiResult.projectReference,
    remoteRefs: {
      bugs: testPlanResult.remoteRefs?.bugs ?? [],
      project: wikiResult.remoteRefs?.project ?? boardResult.remoteRefs?.project,
      testCases: testPlanResult.remoteRefs?.testCases ?? [],
      testPlans: testPlanResult.remoteRefs?.testPlans ?? [],
      testRuns: testPlanResult.remoteRefs?.testRuns ?? [],
      testSuites: testPlanResult.remoteRefs?.testSuites ?? [],
      wiki: wikiResult.remoteRefs?.wiki,
      wikiPages: wikiResult.remoteRefs?.wikiPages ?? [],
      workItems: boardResult.remoteRefs?.workItems ?? [],
      visualAttachments: [
        ...(wikiResult.remoteRefs?.visualAttachments ?? []),
        ...(boardResult.remoteRefs?.visualAttachments ?? []),
        ...(testPlanResult.remoteRefs?.visualAttachments ?? []),
      ],
    },
    status: "synced",
    syncedAt: new Date().toISOString(),
    testPlans: testPlanResult.testPlans,
    testPlansStatus: testPlanResult.status,
    testPlansWarning: testPlanResult.error,
    wiki: wikiResult,
  };
}

export function serializeSnapshotToWikiPages(snapshot = {}) {
  const documents = snapshot.documents ?? [];
  const pages = [];

  for (const document of documents) {
    const definition = WIKI_PAGE_DEFINITIONS.find((page) => page.documentId === logicalDocumentId(document.id));

    if (!definition) {
      continue;
    }

    pages.push({
      content: serializeDocumentToMarkdown(document, snapshot),
      documentId: logicalDocumentId(document.id),
      path: definition.path,
      title: definition.title,
    });
  }

  const hla = documents.find((document) => logicalDocumentId(document.id) === "hla-pack");
  const adrs = hla?.sections?.filter((section) => /adr|decision/i.test(section.title)) ?? [];
  pages.push({
    content: serializeDerivedSectionsToMarkdown("Architecture Decisions / ADRs", adrs, snapshot),
    documentId: "adrs",
    path: "/Architecture/ADRs",
    title: "ADRs",
  });

  pages.push({
    content: serializeTraceabilityMatrix(snapshot),
    documentId: "traceability-matrix",
    path: "/Traceability/Matrix",
    title: "Traceability Matrix",
  });

  if (snapshot.qa) {
    pages.push(
      {
        content: serializeQaCoverageMatrix(snapshot.qa, snapshot),
        documentId: "qa-coverage-matrix",
        path: "/QA/Coverage Matrix",
        title: "QA Coverage Matrix",
      },
      {
        content: serializeQaTestCases(snapshot.qa, snapshot),
        documentId: "qa-test-cases",
        path: "/QA/Test Cases",
        title: "QA Test Cases",
      },
      {
        content: serializeQaEvidence(snapshot.qa, snapshot),
        documentId: "qa-test-evidence",
        path: "/QA/Test Evidence",
        title: "QA Test Evidence",
      },
      {
        content: serializeQaDefects(snapshot.qa, snapshot),
        documentId: "qa-defects-closure",
        path: "/QA/Defects and Closure",
        title: "QA Defects and Closure",
      },
    );
  }

  return pages;
}

export function serializeDocumentToMarkdown(document, snapshot = {}) {
  return [
    `# ${document.title}`,
    "",
    "| Field | Value |",
    "| --- | --- |",
    `| Type | ${escapeTableValue(document.type)} |`,
    `| Owner | ${escapeTableValue(document.owner)} |`,
    `| Approver | ${escapeTableValue(document.approver)} |`,
    `| Gate | ${escapeTableValue(document.gate)} |`,
    `| Publish mode | ${escapeTableValue(snapshot.publishMode ?? "draft-and-approved")} |`,
    `| Generated at | ${escapeTableValue(snapshot.generatedAt ?? new Date().toISOString())} |`,
    "",
    document.summary ?? "",
    "",
    ...(document.sections ?? []).flatMap((section) => serializeSection(section)),
    "## Traceability",
    "",
    ...(document.traceability ?? []).map((item) => `- ${item}`),
    "",
    "## Approvals",
    "",
    ...(document.approvals ?? []).map((item) => `- ${item}`),
    "",
  ].join("\n");
}

export function serializeSectionToMarkdown(section) {
  return serializeSection(section).join("\n").replace(/\n+$/, "\n");
}

export function serializeVisualMarkdown(visual) {
  return serializeVisuals([visual], visual?.placement ?? "after-section", visual?.paragraphIndex).join("\n");
}

export function replaceWikiSectionContent(content = "", section) {
  const lines = String(content).split(/\r?\n/);
  const blockLines = serializeSectionToMarkdown(section).trimEnd().split("\n");
  const targetHeading = `## ${section.title}`.trim();
  const start = lines.findIndex((line) => line.trim() === targetHeading);

  if (start >= 0) {
    const nextHeading = lines.findIndex((line, index) => index > start && /^##\s+/.test(line.trim()));
    const end = nextHeading >= 0 ? nextHeading : lines.length;
    return [...lines.slice(0, start), ...blockLines, ...lines.slice(end)].join("\n").replace(/\n*$/, "\n");
  }

  const insertAt = lines.findIndex((line) => /^##\s+(Traceability|Approvals)\s*$/i.test(line.trim()));
  const index = insertAt >= 0 ? insertAt : lines.length;
  return [...lines.slice(0, index), ...blockLines, "", ...lines.slice(index)].join("\n").replace(/\n*$/, "\n");
}

export function getWikiAncestorPaths(pagePath = "") {
  const parts = String(pagePath).split("/").filter(Boolean);
  return parts.slice(0, -1).map((_, index) => `/${parts.slice(0, index + 1).join("/")}`);
}

export function buildBoardWorkItems(snapshot = {}, wikiPages = serializeSnapshotToWikiPages(snapshot)) {
  const projectReference = snapshot.projectReference ?? snapshot.projectName ?? "Architecture Workbench Project";
  const wikiByDocumentId = new Map(wikiPages.map((page) => [logicalDocumentId(page.documentId), page]));
  const visualsFor = (...documentIds) => collectVisualsForDocuments(snapshot.documents ?? [], documentIds);
  const wikiUrlFor = (documentId) => {
    const page = wikiByDocumentId.get(documentId);

    if (!page || !snapshot.organizationUrl) {
      return undefined;
    }

    return buildWikiWebUrl({
      organizationUrl: snapshot.organizationUrl,
      path: page.path,
      projectReference,
      wikiName: `${projectReference}.wiki`,
    });
  };
  const workItems = [
    {
      description: addDiagramSection(
        "System-of-record initiative created by the MTN requirements-to-architecture workbench.",
        collectVisualsForDocuments(snapshot.documents ?? []),
        wikiUrlFor("traceability-matrix"),
      ),
      tags: ["MTN Workbench", "ADO Sync"],
      temporaryId: "epic-project",
      title: `${projectReference} delivery scope`,
      type: "Epic",
      visuals: collectVisualsForDocuments(snapshot.documents ?? []),
      wikiUrl: wikiUrlFor("traceability-matrix"),
    },
    {
      description: addDiagramSection(
        "Business requirements, process alignment, eTOM mapping, risks, and success measures.",
        visualsFor("brs"),
        wikiUrlFor("brs"),
      ),
      parentTemporaryId: "epic-project",
      tags: ["BRS", "Business Requirement"],
      temporaryId: "feature-business",
      title: "Business requirements and process alignment",
      type: "Feature",
      visuals: visualsFor("brs"),
      wikiUrl: wikiUrlFor("brs"),
    },
    {
      description: addDiagramSection(
        "Functional requirements, acceptance criteria, SID references, and API contract test evidence.",
        visualsFor("frs", "api-contracts"),
        wikiUrlFor("frs"),
      ),
      parentTemporaryId: "epic-project",
      tags: ["FRS", "API Contract"],
      temporaryId: "feature-functional",
      title: "Functional analysis and API contracts",
      type: "Feature",
      visuals: visualsFor("frs", "api-contracts"),
      wikiUrl: wikiUrlFor("frs"),
    },
    {
      description: addDiagramSection(
        "QA coverage, test scenarios, test cases, test data, execution evidence, defects, and UAT sign-off.",
        visualsFor("qa-assurance"),
        wikiUrlFor("qa-assurance"),
      ),
      parentTemporaryId: "epic-project",
      tags: ["QA", "Test Evidence"],
      temporaryId: "feature-qa",
      title: "QA and test assurance",
      type: "Feature",
      visuals: visualsFor("qa-assurance"),
      wikiUrl: wikiUrlFor("qa-assurance"),
    },
    {
      description: addDiagramSection(
        "Architecture state views, architecture decisions, risks, assumptions, issues, and dependencies.",
        visualsFor("hla-pack"),
        wikiUrlFor("hla-pack"),
      ),
      parentTemporaryId: "epic-project",
      tags: ["HLA", "Architecture"],
      temporaryId: "feature-architecture",
      title: "Architecture views and decisions",
      type: "Feature",
      visuals: visualsFor("hla-pack"),
      wikiUrl: wikiUrlFor("hla-pack"),
    },
  ];

  const structuredRequirements = snapshot.requirementRecords ?? [];
  for (const requirement of structuredRequirements) {
    const business = requirement.kind === "business", documentId = business ? "brs" : "frs";
    const criteria = (snapshot.acceptanceCriteria ?? []).filter(criterion => criterion.requirementId === requirement.id);
    const parent = structuredRequirements.find(item => item.id === requirement.parentId);
    const description = [requirement.outcome, `Owner: ${requirement.owner || "Not assigned"}`, `Priority: ${requirement.priority}`, `Review: ${requirement.status} / revision ${requirement.revision}`,
      ...(parent ? [`Business source: ${parent.key} - ${parent.title}`] : []),
      ...criteria.map(criterion => `${criterion.key}: ${criterion.title}\nGiven ${criterion.given}\nWhen ${criterion.when}\nThen ${criterion.then}`),
    ].join("\n\n");
    workItems.push({ temporaryId: `story-requirement-${requirement.id}`, title: `${requirement.key} ${requirement.title}`, type: "User Story", parentTemporaryId: business ? "feature-business" : "feature-functional", tags: [business ? "BRS" : "FRS", requirement.key, ...criteria.map(criterion => criterion.key), ...(criteria.length ? ["BDD"] : [])], description: addDiagramSection(description, visualsFor(documentId), wikiUrlFor(documentId)), visuals: visualsFor(documentId), wikiUrl: wikiUrlFor(documentId) });
  }

  for (const requirement of extractNumberedRows(findDocument(snapshot, "brs"), "Business Requirements").filter(item => !structuredRequirements.some(record => record.key === item.id))) {
    const visuals = visualsFor("brs");
    workItems.push({
      description: addDiagramSection(requirement.description, visuals, wikiUrlFor("brs")),
      parentTemporaryId: "feature-business",
      tags: ["BRS", "Business Requirement"],
      temporaryId: `story-brs-${slugify(requirement.id)}`,
      title: requirement.title,
      type: "User Story",
      visuals,
      wikiUrl: wikiUrlFor("brs"),
    });
  }

  for (const requirement of extractNumberedRows(findDocument(snapshot, "frs"), "Functional Requirements").filter(item => !structuredRequirements.some(record => record.key === item.id))) {
    const visuals = visualsFor("frs");
    workItems.push({
      description: addDiagramSection(requirement.description, visuals, wikiUrlFor("frs")),
      parentTemporaryId: "feature-functional",
      tags: ["FRS", "Functional Requirement"],
      temporaryId: `story-frs-${slugify(requirement.id)}`,
      title: requirement.title,
      type: "User Story",
      visuals,
      wikiUrl: wikiUrlFor("frs"),
    });
  }

  for (const contract of buildContractStories(snapshot)) {
    const visuals = visualsFor("api-contracts");
    workItems.push({
      description: addDiagramSection(contract.description, visuals, wikiUrlFor("api-contracts")),
      parentTemporaryId: "feature-functional",
      tags: ["API Contract", "FRS", "Test Evidence"],
      temporaryId: `story-contract-${slugify(contract.title)}`,
      title: contract.title,
      type: "User Story",
      visuals,
      wikiUrl: wikiUrlFor("api-contracts"),
    });
  }

  for (const testCase of snapshot.qa?.testCases ?? []) {
    const visuals = visualsFor("qa-assurance");
    workItems.push({
      description: addDiagramSection(
        `${formatBddMarkdown(testCase)}\n\nPreconditions: ${testCase.preconditions}\n\nExpected result: ${testCase.expectedResult}`.trim(),
        visuals,
        wikiUrlFor("qa-test-evidence"),
      ),
      parentTemporaryId: "feature-qa",
      tags: ["BDD", "QA", "Test Case", testCase.requirementId].filter(Boolean),
      testStepsXml: formatBddTestStepsXml(testCase),
      temporaryId: `test-case-${slugify(testCase.id ?? testCase.title)}`,
      title: testCase.title,
      type: "Test Case",
      visuals,
      wikiUrl: wikiUrlFor("qa-test-evidence"),
    });
  }

  for (const defect of snapshot.qa?.defects ?? []) {
    const visuals = visualsFor("qa-assurance");
    workItems.push({
      description: addDiagramSection(
        `Failed QA validation linked to ${defect.testCaseId}. Severity: ${defect.severity}. Status: ${defect.status}.`,
        visuals,
        wikiUrlFor("qa-defects-closure"),
      ),
      parentTemporaryId: "feature-qa",
      tags: ["QA", "Defect", defect.severity].filter(Boolean),
      temporaryId: `bug-${slugify(defect.id ?? defect.title)}`,
      title: defect.title,
      type: "Bug",
      visuals,
      wikiUrl: wikiUrlFor("qa-defects-closure"),
    });
  }

  const hlaVisuals = visualsFor("hla-pack");
  workItems.push({
    description: addDiagramSection(
      "Capture as-is, transition, and target architecture impact for the approved scope.",
      hlaVisuals,
      wikiUrlFor("hla-pack"),
    ),
    parentTemporaryId: "feature-architecture",
    tags: ["HLA", "Architecture", "Traceability"],
    temporaryId: "story-hla-state-views",
    title: "Trace requirements to architecture state views",
    type: "User Story",
    visuals: hlaVisuals,
    wikiUrl: wikiUrlFor("hla-pack"),
  });

  return {
    hierarchy: "Epic -> Feature -> User Story",
    workItems,
  };
}

export function collectVisualsForDocuments(documents = [], documentIds = []) {
  const allowed = new Set(documentIds.filter(Boolean));
  return collectVisualsFromDocuments(documents)
    .filter((visual) => !allowed.size || allowed.has(logicalDocumentId(visual.documentId)))
    .filter(isAdoVisualAttachment);
}

function addDiagramSection(description = "", visuals = [], wikiUrl = undefined) {
  const diagramVisuals = visuals.filter(isAdoVisualAttachment);
  if (!diagramVisuals.length && !wikiUrl) {
    return description;
  }
  const lines = ["", "Diagrams:"];
  if (wikiUrl) {
    lines.push(`- Canonical wiki view: ${wikiUrl}`);
  }
  for (const visual of diagramVisuals) {
    lines.push(`- ${visual.title || visual.id || "Section diagram"}`);
  }
  return `${description.trim()}\n${lines.join("\n")}`.trim();
}

export function createWorkItemPatch(workItem, { parentUrl, visualAttachments = [], wikiUrl } = {}) {
  const patch = [
    { op: "add", path: "/fields/System.Title", value: workItem.title },
    { op: "add", path: "/fields/System.Description", value: workItem.description },
    { op: "add", path: "/fields/System.Tags", value: workItem.tags.join("; ") },
  ];

  if (workItem.type === "Test Case" && workItem.testStepsXml) {
    patch.push({
      op: "add",
      path: "/fields/Microsoft.VSTS.TCM.Steps",
      value: workItem.testStepsXml,
    });
  }

  if (parentUrl) {
    patch.push({
      op: "add",
      path: "/relations/-",
      value: {
        attributes: { comment: "Parent created by MTN workbench ADO sync." },
        rel: "System.LinkTypes.Hierarchy-Reverse",
        url: parentUrl,
      },
    });
  }

  for (const attachment of visualAttachments) {
    const attachmentUrl = attachment.restUrl ?? attachment.adoAttachmentUrl ?? attachment.webUrl;
    if (!attachmentUrl) {
      continue;
    }
    patch.push({
      op: "add",
      path: "/relations/-",
      value: {
        attributes: { comment: `Diagram: ${attachment.name ?? attachment.fileName ?? "section visual"}` },
        rel: "AttachedFile",
        url: attachmentUrl,
      },
    });
  }

  if (wikiUrl) {
    patch.push({
      op: "add",
      path: "/relations/-",
      value: {
        attributes: { comment: "Traceability wiki page." },
        rel: "Hyperlink",
        url: wikiUrl,
      },
    });
  }

  return patch;
}

export function collectVisualsForWorkItem(workItem = {}, snapshot = {}) {
  if (Array.isArray(workItem.visuals)) {
    return workItem.visuals;
  }
  return collectVisualsForDocuments(snapshot.documents ?? [], [workItem.wikiDocumentId].filter(Boolean));
}

export function mapWikiContentToDraftSections(content = "") {
  const sections = [];
  let current = undefined;

  for (const line of String(content).split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);

    if (heading) {
      if (current) {
        sections.push(cleanImportedSection(current));
      }

      current = {
        body: [],
        title: heading[1].trim(),
      };
      continue;
    }

    if (!current || line.startsWith("|") || line.startsWith("**Status:**") || line.startsWith("**Traceability badges:**")) {
      continue;
    }

    const trimmed = line.replace(/^-\s+/, "").trim();
    if (trimmed) {
      current.body.push(trimmed);
    }
  }

  if (current) {
    sections.push(cleanImportedSection(current));
  }

  return sections.filter((section) => section.body.length > 0);
}

export function buildWikiWebUrl({ organizationUrl, path, projectReference, wikiName }) {
  const normalized = normalizeOrganizationUrl(organizationUrl);
  const url = new URL(`${normalized.organizationUrl}/${encodeURIComponent(projectReference)}/_wiki/wikis/${encodeURIComponent(wikiName)}`);
  url.searchParams.set("pagePath", path);
  return url.toString();
}

export function buildAdoTestPlanWebUrl({ organizationUrl, planId, projectReference }) {
  const normalized = normalizeOrganizationUrl(organizationUrl);
  const url = new URL(`${normalized.organizationUrl}/${encodeURIComponent(projectReference)}/_testPlans/define`);
  if (planId !== undefined && planId !== null) {
    url.searchParams.set("planId", String(planId));
  }
  return url.toString();
}

export function buildAdoTestSuiteWebUrl({ organizationUrl, planId, projectReference, suiteId }) {
  const url = new URL(buildAdoTestPlanWebUrl({ organizationUrl, planId, projectReference }));
  if (suiteId !== undefined && suiteId !== null) {
    url.searchParams.set("suiteId", String(suiteId));
  }
  return url.toString();
}

export function buildAdoTestPlanMapping({ documents = [], organizationUrl, projectReference, qa = {}, wikiPages = [] } = {}) {
  const scenarios = qa.scenarios ?? [];
  const testCases = qa.testCases ?? [];
  const defects = qa.defects ?? [];
  const evidenceWikiUrl = resolveEvidenceWikiUrl({ organizationUrl, projectReference, wikiPages });
  const qaVisuals = collectVisualsForDocuments(documents, ["qa-assurance"]);
  const suiteByRequirement = new Map();
  for (const scenario of scenarios) {
    const requirement = scenario.requirementId || "Unmapped";
    if (!suiteByRequirement.has(requirement)) {
      suiteByRequirement.set(requirement, {
        localId: `suite-${slugify(requirement)}`,
        name: `${requirement} ${scenario.title || "QA Suite"}`.trim(),
        requirementId: requirement,
      });
    }
  }
  if (!suiteByRequirement.size && testCases.length) {
    for (const testCase of testCases) {
      const requirement = testCase.requirementId || "Unmapped";
      suiteByRequirement.set(requirement, {
        localId: `suite-${slugify(requirement)}`,
        name: `${requirement} QA Suite`,
        requirementId: requirement,
      });
    }
  }
  return {
    bugs: defects.map((defect) => ({
      description: addDiagramSection(
        `QA defect linked to ${defect.testCaseId}. Severity: ${defect.severity}. Status: ${defect.status}.`,
        qaVisuals,
        evidenceWikiUrl,
      ),
      localId: defect.id,
      tags: ["QA", "Defect", defect.severity].filter(Boolean),
      title: defect.title,
      visuals: qaVisuals,
      wikiUrl: evidenceWikiUrl,
    })),
    planName: `${projectReference} QA Test Plan`,
    suites: Array.from(suiteByRequirement.values()),
    testCases: testCases.map((testCase) => ({
      description: addDiagramSection(
        `${formatBddMarkdown(testCase)}\n\nPreconditions: ${testCase.preconditions}\n\nExpected result: ${testCase.expectedResult}`.trim(),
        qaVisuals,
        evidenceWikiUrl,
      ),
      localId: testCase.id,
      requirementId: testCase.requirementId,
      tags: ["BDD", "QA", "Test Case", testCase.requirementId].filter(Boolean),
      testStepsXml: formatBddTestStepsXml(testCase),
      title: testCase.title,
      visuals: qaVisuals,
      wikiUrl: evidenceWikiUrl,
    })),
  };
}

function resolveEvidenceWikiUrl({ organizationUrl, projectReference, wikiPages = [] } = {}) {
  const evidencePage = wikiPages.find((page) =>
    logicalDocumentId(page.documentId) === "qa-test-evidence" || page.path === "/QA/Test Evidence" || page.pagePath === "/QA/Test Evidence"
  );

  if (evidencePage?.remoteUrl || evidencePage?.webUrl) {
    return evidencePage.remoteUrl ?? evidencePage.webUrl;
  }

  if (!organizationUrl || !projectReference) {
    return undefined;
  }

  return buildWikiWebUrl({
    organizationUrl,
    path: "/QA/Test Evidence",
    projectReference,
    wikiName: `${projectReference}.wiki`,
  });
}

export function buildRemoteRefs({
  bugs = [],
  organizationUrl,
  project,
  projectReference,
  sectionPublish,
  status = "synced",
  testCases = [],
  testPlans = [],
  testRuns = [],
  testSuites = [],
  visualAttachments = [],
  wiki,
  wikiPages = [],
  workItems = [],
} = {}) {
  const lastSyncedAt = new Date().toISOString();
  const projectName = project?.name ?? projectReference;
  const projectRef = project
    ? {
        adoId: project.id ? String(project.id) : undefined,
        kind: "project",
        lastSyncedAt,
        localId: projectReference,
        localType: "project",
        name: projectName,
        restUrl: project.url,
        status,
        webUrl: organizationUrl && projectReference
          ? buildProjectWebUrl({ organizationUrl, projectReference })
          : undefined,
      }
    : undefined;
  const wikiRef = wiki
    ? {
        adoId: wiki.id ? String(wiki.id) : undefined,
        kind: "wiki",
        lastSyncedAt,
        localId: "project-wiki",
        localType: "wiki",
        name: wiki.name,
        restUrl: wiki.url,
        status,
        webUrl: organizationUrl && projectReference && wiki.name
          ? buildWikiHomeUrl({ organizationUrl, projectReference, wikiName: wiki.name })
          : undefined,
      }
    : undefined;
  const wikiPageRefs = wikiPages.map((page) => ({
    adoId: page.adoId || page.pageId ? String(page.adoId ?? page.pageId) : undefined,
    etag: page.etag,
    kind: "wiki_page",
    lastSyncedAt,
    localId: page.localId ?? page.documentId ?? page.pagePath,
    localType: page.localType ?? "document",
    name: page.title ?? page.pagePath,
    path: page.pagePath,
    restUrl: page.restUrl,
    status: page.status ?? status,
    webUrl: page.remoteUrl ?? (
      organizationUrl && projectReference && wiki?.name
        ? buildWikiWebUrl({ organizationUrl, path: page.pagePath, projectReference, wikiName: wiki.name })
        : undefined
    ),
  }));
  const workItemRefs = workItems.map((workItem) => ({
    adoId: workItem.id ? String(workItem.id) : undefined,
    kind: "work_item",
    lastSyncedAt,
    localId: workItem.temporaryId ?? workItem.title,
    localType: "work_item",
    name: workItem.title,
    restUrl: workItem.url,
    status: workItem.status ?? status,
    webUrl: workItem.webUrl,
  }));
  const testRefs = (items, kind, localType) => items.map((item) => ({
    adoId: item.id || item.adoId ? String(item.id ?? item.adoId) : undefined,
    kind,
    lastSyncedAt,
    localId: item.localId ?? item.temporaryId ?? item.title ?? item.name,
    localType,
    name: item.title ?? item.name,
    restUrl: item.url ?? item.restUrl,
    status: item.status ?? status,
    webUrl: item.webUrl,
  }));
  const visualAttachmentRefs = visualAttachments.map((attachment) => ({
    adoId: attachment.adoId ? String(attachment.adoId) : undefined,
    kind: attachment.kind ?? "wiki_attachment",
    lastSyncedAt,
    localId: attachment.localId ?? attachment.visualId,
    localType: attachment.localType ?? "section_visual",
    name: attachment.name ?? attachment.fileName,
    path: attachment.path ?? attachment.adoAttachmentPath,
    restUrl: attachment.restUrl ?? attachment.adoAttachmentUrl,
    status: attachment.status ?? status,
    webUrl: attachment.webUrl ?? attachment.adoWebUrl ?? attachment.adoAttachmentUrl,
  }));

  return {
    bugs: testRefs(bugs, "bug", "defect"),
    project: projectRef,
    sectionPublish: sectionPublish
      ? {
          adoId: sectionPublish.adoId ? String(sectionPublish.adoId) : undefined,
          etag: sectionPublish.etag,
          kind: "wiki_page",
          lastSyncedAt,
          localId: sectionPublish.localId,
          localType: sectionPublish.localType,
          name: sectionPublish.title,
          path: sectionPublish.pagePath,
          restUrl: sectionPublish.restUrl,
          status: sectionPublish.status,
          webUrl: sectionPublish.remoteUrl,
        }
      : undefined,
    testCases: testRefs(testCases, "test_case", "test_case"),
    testPlans: testRefs(testPlans, "test_plan", "qa"),
    testRuns: testRefs(testRuns, "test_run", "test_run"),
    testSuites: testRefs(testSuites, "test_suite", "test_suite"),
    visualAttachments: visualAttachmentRefs,
    wiki: wikiRef,
    wikiPages: wikiPageRefs,
    workItems: workItemRefs,
  };
}

export function maskAdoHeaders(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      /authorization|pat|token|cookie/i.test(key) ? "******" : value,
    ]),
  );
}

function buildClientFromInput(input, clientOptions) {
  return createAdoClient({
    allowCustomHosts:
      clientOptions.allowCustomHosts ??
      process.env.ADO_ALLOW_CUSTOM_ORG_HOSTS === "true",
    fetchImpl: clientOptions.fetchImpl ?? fetch,
    organizationUrl: input.organizationUrl || process.env.ADO_ORG_URL,
    token: clientOptions.token ?? process.env.ADO_PAT,
  });
}

async function resolveProcess(client, processName) {
  const result = await client.request({
    segments: ["_apis", "work", "processes"],
  });
  const process = (result.body?.value ?? []).find(
    (item) => String(item.name).toLowerCase() === String(processName).toLowerCase(),
  );

  if (!process?.typeId) {
    throw new AdoClientError(`Azure DevOps process "${processName}" was not found.`, {
      details: result.body,
      statusCode: 404,
    });
  }

  return process;
}

async function pollOperation(client, operationUrl, maxPolls) {
  let latest = undefined;

  for (let attempt = 0; attempt < maxPolls; attempt += 1) {
    const result = await client.requestAbsolute(operationUrl);
    latest = result.body;

    if (["succeeded", "failed", "cancelled"].includes(String(latest?.status))) {
      break;
    }

    await delay(650);
  }

  if (latest?.status === "failed" || latest?.status === "cancelled") {
    throw new AdoClientError(`Project create operation ${latest.status}.`, {
      details: latest,
      statusCode: 502,
    });
  }

  return latest;
}

async function waitForProjectReady(client, projectReference, maxPolls) {
  let project = undefined;

  for (let attempt = 0; attempt < maxPolls; attempt += 1) {
    project = await getProject(client, projectReference);

    if (project?.state === "wellFormed") {
      return project;
    }

    await delay(650);
  }

  return project;
}

async function getProject(client, projectReference) {
  const result = await client.request({
    query: { includeCapabilities: "true" },
    segments: ["_apis", "projects", projectReference],
  });
  return result.body;
}

async function ensureProjectWiki(client, projectReference, project) {
  const listResult = await client.request({
    project: projectReference,
    segments: ["_apis", "wiki", "wikis"],
  });
  const existingWiki = (listResult.body?.value ?? []).find((wiki) => wiki.type === "projectWiki")
    ?? (listResult.body?.value ?? [])[0];

  if (existingWiki) {
    return existingWiki;
  }

  const createResult = await client.request({
    body: {
      name: `${projectReference}.wiki`,
      projectId: project.id,
      type: "projectWiki",
    },
    method: "POST",
    project: projectReference,
    segments: ["_apis", "wiki", "wikis"],
  });

  return createResult.body;
}

async function getWikiPageIfExists(client, projectReference, wiki, pagePath, includeContent = false) {
  try {
    const result = await client.request({
      project: projectReference,
      query: {
        includeContent: includeContent ? "true" : "false",
        path: pagePath,
      },
      segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "pages"],
    });

    return {
      content: result.body?.content ?? "",
      etag: result.headers.etag,
      page: result.body,
    };
  } catch (error) {
    if (error instanceof AdoClientError && error.statusCode === 404) {
      return undefined;
    }

    throw error;
  }
}

async function ensureWikiPageAncestors(client, projectReference, wiki, pagePath) {
  for (const ancestorPath of getWikiAncestorPaths(pagePath)) {
    const existing = await getWikiPageIfExists(client, projectReference, wiki, ancestorPath);

    if (existing) {
      continue;
    }

    const title = ancestorPath.split("/").filter(Boolean).at(-1);
    await client.request({
      body: {
        content: [`# ${title}`, "", "Created by the MTN requirements-to-architecture workbench."].join("\n"),
      },
      method: "PUT",
      project: projectReference,
      query: {
        comment: "Created parent page for MTN workbench wiki structure.",
        path: ancestorPath,
      },
      segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "pages"],
    });
  }
}

async function uploadQaEvidenceAttachments(client, projectReference, wiki, qa = {}) {
  const attachments = [];
  const evidenceItems = qa.evidence ?? [];

  for (const evidence of evidenceItems) {
    if (!evidence?.id || !evidence.localPath || !isAdoEvidenceAttachment(evidence)) {
      continue;
    }

    const attachmentName = safeAdoAttachmentName(
      `${evidence.runId || evidence.testCaseId || "qa"}-${evidence.fileName || evidence.id}`,
    );
    const attachmentPath = `/qa-evidence/${attachmentName}`;

    try {
      const body = await fs.readFile(evidence.localPath);
      const result = await client.request({
        body,
        contentType: evidence.mimeType || "application/octet-stream",
        method: "PUT",
        project: projectReference,
        query: {
          name: attachmentPath,
        },
        segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "attachments"],
      });
      attachments.push({
        adoAttachmentPath: result.body?.path ?? result.body?.name ?? attachmentPath,
        adoAttachmentUrl: result.body?.url ?? result.url,
        adoWebUrl: result.body?.remoteUrl ?? result.body?.url ?? result.url,
        evidenceId: evidence.id,
        fileName: evidence.fileName,
        mimeType: evidence.mimeType,
        runId: evidence.runId,
        status: "posted",
        testCaseId: evidence.testCaseId,
      });
    } catch (error) {
      attachments.push({
        evidenceId: evidence.id,
        error: error instanceof Error ? error.message : "Evidence attachment upload failed.",
        fileName: evidence.fileName,
        mimeType: evidence.mimeType,
        runId: evidence.runId,
        status: "post failed",
        testCaseId: evidence.testCaseId,
      });
    }
  }

  return attachments;
}

export async function uploadWikiVisualAttachments(client, projectReference, wiki, documents = []) {
  const attachments = [];
  const visuals = collectVisualsFromDocuments(documents).filter(isAdoVisualAttachment);

  for (const visual of visuals) {
    if (visual.adoAttachmentPath) {
      attachments.push({
        adoAttachmentPath: visual.adoAttachmentPath,
        adoAttachmentUrl: visual.adoAttachmentUrl,
        documentId: visual.documentId,
        fileName: visualAttachmentFileName(visual),
        kind: "wiki_attachment",
        localId: visual.id,
        localType: "section_visual",
        name: visual.title,
        path: visual.adoAttachmentPath,
        sectionId: visual.sectionId,
        status: "posted",
        visualId: visual.id,
        visualKind: visual.kind,
      });
      continue;
    }

    assertVisualReadyForAdo(visual);
    const attachmentPath = buildWikiVisualAttachmentPath(visual);

    try {
      const body = await fs.readFile(visual.localPath);
      const result = await client.request({
        body,
        contentType: visual.renderMimeType || "application/octet-stream",
        method: "PUT",
        project: projectReference,
        query: {
          name: attachmentPath,
        },
        segments: ["_apis", "wiki", "wikis", wiki.id ?? wiki.name, "attachments"],
      });
      attachments.push({
        adoAttachmentPath: result.body?.path ?? result.body?.name ?? attachmentPath,
        adoAttachmentUrl: result.body?.url ?? result.url,
        documentId: visual.documentId,
        fileName: path.basename(visual.localPath),
        kind: "wiki_attachment",
        localId: visual.id,
        localType: "section_visual",
        name: visual.title,
        path: result.body?.path ?? result.body?.name ?? attachmentPath,
        restUrl: result.body?.url ?? result.url,
        sectionId: visual.sectionId,
        status: "posted",
        visualId: visual.id,
        visualKind: visual.kind,
        webUrl: result.body?.remoteUrl ?? result.body?.url ?? result.url,
      });
    } catch (error) {
      attachments.push({
        documentId: visual.documentId,
        error: error instanceof Error ? error.message : "Visual attachment upload failed.",
        fileName: visualAttachmentFileName(visual),
        kind: "wiki_attachment",
        localId: visual.id,
        localType: "section_visual",
        name: visual.title,
        sectionId: visual.sectionId,
        status: "post failed",
        visualId: visual.id,
        visualKind: visual.kind,
      });
    }
  }

  const failed = attachments.filter((attachment) => attachment.status === "post failed");
  if (failed.length) {
    throw new AdoClientError(
      `Visual attachment upload failed: ${failed.map((item) => item.name || item.visualId).join(", ")}`,
      { details: failed, statusCode: 502 },
    );
  }

  return attachments;
}

async function uploadWorkItemVisualAttachments(
  client,
  projectReference,
  visuals = [],
  uploadedVisuals = new Map(),
  workItemTemporaryId = undefined,
) {
  const attachments = [];

  for (const visual of visuals.filter(isAdoVisualAttachment)) {
    assertVisualReadyForAdo(visual);
    const cacheKey = visual.id || `${visual.documentId}:${visual.sectionId}:${visual.title}`;
    let attachment = uploadedVisuals.get(cacheKey);

    if (!attachment) {
      try {
        const body = await fs.readFile(visual.localPath);
        const fileName = visualAttachmentFileName(visual);
        const result = await client.request({
          body,
          contentType: visual.renderMimeType || "application/octet-stream",
          method: "POST",
          project: projectReference,
          query: {
            fileName,
          },
          segments: ["_apis", "wit", "attachments"],
        });
        attachment = {
          adoAttachmentUrl: result.body?.url ?? result.url,
          documentId: visual.documentId,
          fileName,
          kind: "work_item_attachment",
          localId: visual.id,
          localType: "section_visual",
          name: visual.title,
          restUrl: result.body?.url ?? result.url,
          sectionId: visual.sectionId,
          status: "posted",
          visualId: visual.id,
          visualKind: visual.kind,
          webUrl: result.body?.url ?? result.url,
        };
      } catch (error) {
        attachment = {
          documentId: visual.documentId,
          error: error instanceof Error ? error.message : "Work item visual attachment upload failed.",
          fileName: visualAttachmentFileName(visual),
          kind: "work_item_attachment",
          localId: visual.id,
          localType: "section_visual",
          name: visual.title,
          sectionId: visual.sectionId,
          status: "post failed",
          visualId: visual.id,
          visualKind: visual.kind,
        };
      }
      uploadedVisuals.set(cacheKey, attachment);
    }

    attachments.push({
      ...attachment,
      workItemTemporaryId,
    });
  }

  return attachments;
}

function applyVisualAttachmentsToDocuments(documents = [], attachments = []) {
  return documents.map((document) => ({
    ...document,
    sections: (document.sections ?? []).map((section) => applyVisualAttachmentsToSection(section, attachments)),
  }));
}

function applyVisualAttachmentsToSection(section = {}, attachments = []) {
  const attachmentByVisualId = new Map(
    attachments
      .filter((attachment) => attachment.status === "posted" && attachment.visualId)
      .map((attachment) => [attachment.visualId, attachment]),
  );
  return {
    ...section,
    visuals: (section.visuals ?? []).map((visual) => {
      const attachment = attachmentByVisualId.get(visual.id);
      if (!attachment) {
        return visual;
      }
      return {
        ...visual,
        adoAttachmentPath: attachment.adoAttachmentPath ?? visual.adoAttachmentPath,
        adoAttachmentUrl: attachment.adoAttachmentUrl ?? visual.adoAttachmentUrl,
      };
    }),
  };
}

function collectVisualsFromDocuments(documents = []) {
  return documents.flatMap((document) =>
    (document.sections ?? []).flatMap((section) =>
      (section.visuals ?? []).map((visual) => ({
        ...visual,
        documentId: visual.documentId ?? document.id,
        sectionId: visual.sectionId ?? section.id,
      })),
    ),
  );
}

function isAdoVisualAttachment(visual = {}) {
  return visual.kind === "plantuml" || visual.kind === "image";
}

function assertVisualReadyForAdo(visual = {}) {
  if (visual.kind === "plantuml" && !visual.adoAttachmentPath) {
    if (visual.renderStatus !== "rendered" || !visual.localPath) {
      throw new AdoClientError(
        `PlantUML visual "${visual.title || visual.id || "diagram"}" must be rendered before ADO publishing.`,
        { details: { visualId: visual.id, renderStatus: visual.renderStatus }, statusCode: 409 },
      );
    }
  }

  if (visual.kind === "image" && !visual.adoAttachmentPath && !visual.localPath) {
    throw new AdoClientError(
      `Image visual "${visual.title || visual.id || "image"}" has no local file to upload.`,
      { details: { visualId: visual.id }, statusCode: 409 },
    );
  }
}

function buildWikiVisualAttachmentPath(visual = {}) {
  return `/visuals/${safeAdoAttachmentName(visual.documentId || "document")}/${safeAdoAttachmentName(
    visual.sectionId || "section",
  )}/${visualAttachmentFileName(visual)}`;
}

function visualAttachmentFileName(visual = {}) {
  const title = safeAdoAttachmentName(visual.title || visual.id || "diagram");
  const extension =
    path.extname(visual.localPath || "") ||
    (String(visual.renderMimeType ?? "").includes("svg") ? ".svg" : "") ||
    (String(visual.renderMimeType ?? "").includes("png") ? ".png" : "") ||
    (visual.kind === "plantuml" ? ".svg" : ".png");
  return `${safeAdoAttachmentName(`${title}-${visual.id || "visual"}`)}${extension}`;
}

function isAdoEvidenceAttachment(evidence = {}) {
  const type = String(evidence.evidenceType ?? "").toLowerCase();
  const mimeType = String(evidence.mimeType ?? "").toLowerCase();
  return type === "image" || type === "file" || mimeType.startsWith("image/");
}

function safeAdoAttachmentName(fileName = "qa-evidence") {
  return path.basename(String(fileName)).replace(/[^\w.\-()]+/g, "-").replace(/^-+|-+$/g, "") || "qa-evidence";
}

function serializeDerivedSectionsToMarkdown(title, sections = [], snapshot = {}) {
  return [
    `# ${title}`,
    "",
    `Generated at: ${snapshot.generatedAt ?? new Date().toISOString()}`,
    "",
    ...(sections.length
      ? sections.flatMap((section) => serializeSection(section))
      : ["No generated sections are available yet.", ""]),
  ].join("\n");
}

function serializeSectionPage(document, section, snapshot = {}) {
  return [
    `# ${document.title}`,
    "",
    "| Field | Value |",
    "| --- | --- |",
    `| Type | ${escapeTableValue(document.type)} |`,
    `| Owner | ${escapeTableValue(document.owner)} |`,
    `| Approver | ${escapeTableValue(document.approver)} |`,
    `| Gate | ${escapeTableValue(document.gate)} |`,
    `| Publish mode | ${escapeTableValue(snapshot.publishMode ?? "section-approved")} |`,
    `| Generated at | ${escapeTableValue(snapshot.generatedAt ?? new Date().toISOString())} |`,
    "",
    document.summary ?? "",
    "",
    serializeSectionToMarkdown(section),
    "## Traceability",
    "",
    ...(document.traceability ?? []).map((item) => `- ${item}`),
    "",
    "## Approvals",
    "",
    ...(document.approvals ?? []).map((item) => `- ${item}`),
    "",
  ].join("\n");
}

function serializeTraceabilityMatrix(snapshot = {}) {
  const rows = [];

  for (const document of snapshot.documents ?? []) {
    for (const traceability of document.traceability ?? []) {
      rows.push({
        document: document.type,
        link: traceability,
      });
    }
  }

  return [
    "# Traceability Matrix",
    "",
    "| Document | Link |",
    "| --- | --- |",
    ...(rows.length
      ? rows.map((row) => `| ${escapeTableValue(row.document)} | ${escapeTableValue(row.link)} |`)
      : ["| None | No traceability rows generated yet. |"]),
    "",
  ].join("\n");
}

function serializeQaCoverageMatrix(qa = {}, snapshot = {}) {
  return [
    "# QA Coverage Matrix",
    "",
    `Generated at: ${snapshot.generatedAt ?? new Date().toISOString()}`,
    "",
    "| Requirement | Coverage | Scenarios | Test Cases | API Evidence | Defects |",
    "| --- | --- | ---: | ---: | --- | --- |",
    ...((qa.coverageRows ?? []).length
      ? qa.coverageRows.map((row) =>
          `| ${escapeTableValue(row.requirementId)} ${escapeTableValue(row.requirementTitle)} | ${escapeTableValue(row.coverageStatus)} | ${Number(row.scenarioCount ?? 0)} | ${Number(row.testCaseCount ?? 0)} | ${escapeTableValue(row.apiEvidenceStatus)} | ${escapeTableValue(row.defectStatus)} |`,
        )
      : ["| None | missing | 0 | 0 | missing | clear |"]),
    "",
    "## QA Gate",
    "",
    qa.gate?.pass ? "QA gate is ready." : `QA gate is blocked: ${(qa.gate?.reasons ?? []).join("; ")}`,
    "",
  ].join("\n");
}

function serializeQaTestCases(qa = {}, snapshot = {}) {
  return [
    "# QA Test Cases",
    "",
    `Generated at: ${snapshot.generatedAt ?? new Date().toISOString()}`,
    "",
    ...((qa.testCases ?? []).length
      ? qa.testCases.flatMap((testCase) => [
          `## ${testCase.title}`,
          "",
          `**Requirement:** ${testCase.requirementId}`,
          "",
          `**Status:** ${testCase.status}`,
          "",
          `**Preconditions:** ${testCase.preconditions}`,
          "",
          `**Expected result:** ${testCase.expectedResult}`,
          "",
          "### BDD",
          "",
          formatBddMarkdown(testCase),
          "",
          "### Steps",
          "",
          ...(testCase.steps ?? []).map((step) => `${step.order}. ${step.action} Expected: ${step.expectedResult}`),
          "",
        ])
      : ["No QA test cases have been generated yet.", ""]),
  ].join("\n");
}

function formatBddMarkdown(testCase = {}) {
  const feature = testCase.bddFeature || "Quality Engineering behaviour coverage";
  const rule = testCase.bddRule || testCase.requirementId || "Acceptance criteria";
  const scenario = testCase.title || "BDD scenario";
  const given = testCase.bddGiven || testCase.preconditions || "approved preconditions and test data are available";
  const when =
    testCase.bddWhen ||
    (testCase.steps ?? [])[0]?.action ||
    "the behaviour is executed through the approved journey";
  const then = testCase.bddThen || testCase.expectedResult || "the expected outcome is observed";
  const tags = Array.isArray(testCase.bddTags) && testCase.bddTags.length
    ? testCase.bddTags.map((tag) => `@${String(tag).replace(/^@+/, "")}`).join(" ")
    : "@BDD @QA";
  return [
    "```gherkin",
    `Feature: ${feature}`,
    `Rule: ${rule}`,
    tags,
    `Scenario: ${scenario}`,
    `  Given ${given}`,
    `  When ${when}`,
    `  Then ${then}`,
    "```",
  ].join("\n");
}

function formatBddTestStepsXml(testCase = {}) {
  const given = testCase.bddGiven || testCase.preconditions || "approved preconditions and test data are available";
  const when =
    testCase.bddWhen ||
    (testCase.steps ?? [])[0]?.action ||
    "the behaviour is executed through the approved journey";
  const then = testCase.bddThen || testCase.expectedResult || "the expected outcome is observed";
  const steps = [
    [`Given ${given}`, "The context and data are available."],
    [`When ${when}`, "The behaviour is executed."],
    [`Then ${then}`, "The expected outcome and evidence are captured."],
  ];
  return `<steps id="0" last="${steps.length}">${steps
    .map(
      ([action, expected], index) =>
        `<step id="${index + 1}" type="ActionStep"><parameterizedString isformatted="true">${escapeXml(action)}</parameterizedString><parameterizedString isformatted="true">${escapeXml(expected)}</parameterizedString><description/></step>`,
    )
    .join("")}</steps>`;
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function serializeQaEvidence(qa = {}, snapshot = {}) {
  const attachmentByEvidenceId = new Map(
    [
      ...(snapshot.qaEvidenceAttachments ?? []),
      ...((qa.evidence ?? [])
        .filter((item) => item.adoAttachmentUrl || item.adoWebUrl)
        .map((item) => [
          item.id,
          {
            adoAttachmentPath: item.adoAttachmentUrl,
            adoAttachmentUrl: item.adoAttachmentUrl,
            adoWebUrl: item.adoWebUrl,
            evidenceId: item.id,
            status: "posted",
          },
        ])),
    ].map((item) => Array.isArray(item) ? item : [item.evidenceId, item]),
  );
  return [
    "# QA Test Evidence",
    "",
    `Generated at: ${snapshot.generatedAt ?? new Date().toISOString()}`,
    "",
    "| Test Case | Run | Evidence | Type | Status | Notes |",
    "| --- | --- | --- | --- | --- | --- |",
    ...((qa.evidence ?? []).length
      ? qa.evidence.map((item) => {
          const attachment = attachmentByEvidenceId.get(item.id);
          return `| ${escapeTableValue(item.testCaseId)} | ${escapeTableValue(item.runId ?? "general")} | ${renderEvidenceMarkdown(item, attachment)} | ${escapeTableValue(item.evidenceType)} | ${escapeTableValue(attachment?.status ?? "local")} | ${escapeTableValue(formatEvidenceNotes(item, attachment))} |`;
        })
      : ["| None | general | No evidence captured yet. | note | pending | Pending. |"]),
    "",
  ].join("\n");
}

function renderEvidenceMarkdown(item = {}, attachment = undefined) {
  const fileName = escapeMarkdownLinkText(item.fileName || "Evidence");
  const attachmentTarget = attachment?.adoAttachmentPath || attachment?.adoWebUrl || attachment?.adoAttachmentUrl;
  const localTarget = item.adoWebUrl || item.adoAttachmentUrl;
  const target = attachmentTarget || localTarget;

  if (!target) {
    return escapeTableValue(item.fileName);
  }

  if (String(item.evidenceType).toLowerCase() === "image" || String(item.mimeType ?? "").startsWith("image/")) {
    return `![${fileName}](${target})`;
  }

  return `[${fileName}](${target})`;
}

function formatEvidenceNotes(item = {}, attachment = undefined) {
  const notes = item.notes ?? "";
  if (attachment?.status === "post failed") {
    return `${notes} Attachment post failed: ${attachment.error ?? "Unknown ADO attachment error."}`.trim();
  }
  return notes;
}

function escapeMarkdownLinkText(value) {
  return String(value ?? "").replace(/[\[\]]/g, "");
}

function serializeQaDefects(qa = {}, snapshot = {}) {
  return [
    "# QA Defects and Closure",
    "",
    `Generated at: ${snapshot.generatedAt ?? new Date().toISOString()}`,
    "",
    "| Defect | Test Case | Severity | Status |",
    "| --- | --- | --- | --- |",
    ...((qa.defects ?? []).length
      ? qa.defects.map((defect) =>
          `| ${escapeTableValue(defect.title)} | ${escapeTableValue(defect.testCaseId)} | ${escapeTableValue(defect.severity)} | ${escapeTableValue(defect.status)} |`,
        )
      : ["| None | None | Low | Closed |"]),
    "",
  ].join("\n");
}

function serializeSection(section) {
  return [
    `## ${section.title}`,
    "",
    `**Status:** ${section.status}`,
    "",
    ...serializeVisuals(section.visuals, "before-section"),
    ...(section.body ?? []).flatMap((paragraph, index) => [
      `${paragraph}`,
      ...serializeVisuals(section.visuals, "after-paragraph", index),
    ]),
    "",
    ...serializeVisuals(section.visuals, "after-section"),
    section.badges?.length
      ? `**Traceability badges:** ${section.badges.join(", ")}`
      : "",
    "",
  ];
}

function serializeVisuals(visuals = [], placement, paragraphIndex) {
  return visuals
    .filter((visual) => visual?.placement === placement)
    .filter((visual) => placement !== "after-paragraph" || Number(visual.paragraphIndex ?? 0) === Number(paragraphIndex ?? 0))
    .flatMap((visual) => {
      const title = visual.title ? `**${visual.title}**` : "";
      if (visual.kind === "mermaid" && visual.sourceText) {
        return [title, "", "::: mermaid", visual.sourceText, ":::", ""].filter((line) => line !== undefined);
      }
      if (visual.kind === "plantuml" && visual.adoAttachmentPath) {
        return [title, "", `![${visual.altText ?? visual.title ?? "PlantUML diagram"}](${visual.adoAttachmentPath})`, ""];
      }
      if (visual.kind === "image" && visual.adoAttachmentPath) {
        return [title, "", `![${visual.altText ?? visual.title ?? "Section image"}](${visual.adoAttachmentPath})`, ""];
      }
      if (visual.kind === "plantuml" && visual.sourceText) {
        return [
          title,
          "",
          "> PlantUML render is required before this diagram can be embedded as an ADO wiki image.",
          "",
          "```plantuml",
          visual.sourceText,
          "```",
          "",
        ].filter((line) => line !== undefined);
      }
      return [];
    });
}

function extractNumberedRows(document, sectionTitle) {
  const section = document?.sections?.find((item) => item.title === sectionTitle);
  const rows = [];

  for (const paragraph of section?.body ?? []) {
    const match = String(paragraph).match(/^([A-Z]+-\d+):\s*(.+)$/);
    if (!match) {
      continue;
    }

    rows.push({
      description: paragraph,
      id: match[1],
      title: `${match[1]} ${match[2]}`,
    });
  }

  return rows;
}

function buildContractStories(snapshot) {
  if (snapshot.apiContracts?.length) {
    return snapshot.apiContracts.map((contract) => ({
      description: `${contract.method ?? "GET"} ${contract.path ?? ""}. ${contract.acceptanceCriteria ?? ""}`.trim(),
      title: `${contract.name ?? "API Contract"} contract test evidence`,
    }));
  }

  return [];
}

function findDocument(snapshot, documentId) {
  return (snapshot.documents ?? []).find((document) => logicalDocumentId(document.id) === documentId);
}

function cleanImportedSection(section) {
  return {
    body: section.body.map((line) => line.trim()).filter(Boolean),
    title: section.title,
  };
}

function parseMaybeJson(text) {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractAdoErrorMessage(payload, status) {
  if (payload && typeof payload === "object") {
    return payload.message ?? payload.Message ?? payload.error?.message ?? `Azure DevOps request failed with HTTP ${status}.`;
  }

  return payload || `Azure DevOps request failed with HTTP ${status}.`;
}

function escapeTableValue(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function slugify(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
