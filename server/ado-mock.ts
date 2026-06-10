type MockAdoRequest = {
  body?: unknown;
  headers?: Record<string, string>;
  method?: string;
};

export function isAdoMockMode() {
  return process.env.ADO_MOCK_MODE === "true";
}

export function createMockAdoFetch() {
  const pages = new Map<string, { content: string; etag: string; id: string; path: string; url: string }>();
  const organizationUrl = process.env.ADO_MOCK_ORG_URL ?? "https://dev.azure.com/mock-workbench";
  const projectName = process.env.ADO_MOCK_PROJECT_NAME ?? "Architecture Workbench Demo";
  const wikiName = `${projectName}.wiki`;
  const projects = [
    {
      description: "Local mock project for architecture workbench publishing demos.",
      id: "mock-project-id",
      name: projectName,
      state: "wellFormed",
      url: `${organizationUrl}/_apis/projects/mock-project-id`,
      visibility: "private",
      webUrl: `${organizationUrl}/${encodeURIComponent(projectName)}`,
    },
    {
      description: "Mock ADO project with customer-facing mobile journeys.",
      id: "mock-mobile-project-id",
      name: "Mobile Self Service Modernization",
      state: "wellFormed",
      url: `${organizationUrl}/_apis/projects/mock-mobile-project-id`,
      visibility: "private",
      webUrl: `${organizationUrl}/${encodeURIComponent("Mobile Self Service Modernization")}`,
    },
    {
      description: "Mock ADO project for order API enablement.",
      id: "mock-order-api-project-id",
      name: "Customer Order API Enablement",
      state: "wellFormed",
      url: `${organizationUrl}/_apis/projects/mock-order-api-project-id`,
      visibility: "private",
      webUrl: `${organizationUrl}/${encodeURIComponent("Customer Order API Enablement")}`,
    },
  ];

  return async function mockAdoFetch(url: string | URL, options: MockAdoRequest = {}) {
    const requestUrl = new URL(String(url));
    const method = String(options.method ?? "GET").toUpperCase();
    const pathName = requestUrl.pathname;
    const pagePath = requestUrl.searchParams.get("path") ?? "/";
    const attachmentName = requestUrl.searchParams.get("name") ?? "/visuals/mock-diagram.svg";

    if (requestUrl.hostname !== "dev.azure.com") {
      return jsonResponse(400, { message: `Mock ADO expected dev.azure.com request, received ${requestUrl.hostname}.` });
    }

    if (pathName.endsWith("/_apis/projects") && method === "GET") {
      return jsonResponse(200, {
        count: projects.length,
        value: projects,
      });
    }

    if (pathName.includes("/_apis/projects/")) {
      const projectReference = decodeURIComponent(pathName.split("/_apis/projects/")[1]?.split("/")[0] ?? "");
      const project =
        projects.find(
          (item) =>
            item.id.toLowerCase() === projectReference.toLowerCase() ||
            item.name.toLowerCase() === projectReference.toLowerCase(),
        ) ?? projects[0];
      return jsonResponse(200, project);
    }

    if (pathName.includes("/_apis/wiki/wikis") && !pathName.includes("/attachments") && !pathName.includes("/pages")) {
      return jsonResponse(200, {
        value: [
          {
            id: "mock-wiki-id",
            name: wikiName,
            type: "projectWiki",
            url: `${organizationUrl}/_apis/wiki/wikis/mock-wiki-id`,
          },
        ],
      });
    }

    if (pathName.includes("/attachments") && method === "PUT") {
      return jsonResponse(201, {
        name: attachmentName,
        path: attachmentName,
        remoteUrl: `${organizationUrl}/${encodeURIComponent(projectName)}/_wiki/wikis/${encodeURIComponent(wikiName)}?path=${encodeURIComponent(attachmentName)}`,
        url: `${organizationUrl}/_apis/wiki/wikis/mock-wiki-id/attachments?name=${encodeURIComponent(attachmentName)}`,
      });
    }

    if (pathName.includes("/pages") && method === "GET") {
      const existing = pages.get(pagePath);
      if (!existing) {
        return jsonResponse(404, { message: `${pagePath} was not found.` });
      }
      return jsonResponse(200, existing, { etag: existing.etag });
    }

    if (pathName.includes("/pages") && method === "PUT") {
      const body = parseRequestBody(options.body);
      const content = typeof body?.content === "string" ? body.content : "";
      const id = `mock-page-${slugify(pagePath)}`;
      const etag = `mock-etag-${pages.size + 1}`;
      const page = {
        content,
        id,
        path: pagePath,
        remoteUrl: `${organizationUrl}/${encodeURIComponent(projectName)}/_wiki/wikis/${encodeURIComponent(wikiName)}?pagePath=${encodeURIComponent(pagePath)}`,
        url: `${organizationUrl}/_apis/wiki/wikis/mock-wiki-id/pages/${encodeURIComponent(pagePath)}`,
      };
      pages.set(pagePath, { ...page, etag });
      return jsonResponse(200, page, { etag });
    }

    return jsonResponse(500, { message: `Unexpected mock ADO request: ${method} ${requestUrl.toString()}` });
  };
}

function jsonResponse(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    status,
  });
}

function parseRequestBody(body: unknown): Record<string, unknown> | undefined {
  if (!body) {
    return undefined;
  }
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }
  if (typeof body === "object" && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
    return body as Record<string, unknown>;
  }
  return undefined;
}

function slugify(value: string) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "page";
}
