import YAML from "yaml";

const HTTP_METHODS = new Set(["get", "put", "post", "delete", "patch", "options", "head", "trace"]);
const SENSITIVE_HEADER_PATTERNS = [/authorization/i, /cookie/i, /x-api-key/i, /api-key/i, /subscription-key/i];

export function parseCurl(curl) {
  const tokens = tokenizeCurl(curl);
  const command = tokens[0] === "curl" ? tokens.slice(1) : tokens;
  const headers = {};
  let method = "";
  let body = undefined;
  let url = "";

  for (let index = 0; index < command.length; index += 1) {
    const token = command[index];
    const next = command[index + 1];

    if (token === "-X" || token === "--request") {
      method = next?.toUpperCase() ?? "";
      index += 1;
      continue;
    }

    if (token === "-H" || token === "--header") {
      const separatorIndex = next?.indexOf(":") ?? -1;
      if (next && separatorIndex > -1) {
        const key = next.slice(0, separatorIndex).trim();
        const value = next.slice(separatorIndex + 1).trim();
        headers[key] = value;
      }
      index += 1;
      continue;
    }

    if (["-d", "--data", "--data-raw", "--data-binary", "--data-ascii"].includes(token)) {
      body = next ?? "";
      index += 1;
      continue;
    }

    if (!token.startsWith("-") && !url && /^https?:\/\//i.test(token)) {
      url = token;
    }
  }

  if (!url) {
    throw new Error("Curl must include an http or https URL.");
  }

  const parsedUrl = new URL(url);
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("Only http and https URLs are allowed.");
  }

  return {
    body,
    headers,
    maskedHeaders: maskHeaders(headers),
    method: method || (body ? "POST" : "GET"),
    url,
  };
}

export function maskHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      SENSITIVE_HEADER_PATTERNS.some((pattern) => pattern.test(key)) ? "******" : value,
    ]),
  );
}

export function parseOpenApiInput(input) {
  if (!input) {
    return {};
  }

  if (typeof input === "object") {
    return input;
  }

  try {
    return JSON.parse(input);
  } catch {
    return YAML.parse(input);
  }
}

export function compareOpenApiDocuments(preprodInput, prodInput) {
  const preprod = normalizeOpenApi(parseOpenApiInput(preprodInput));
  const prod = normalizeOpenApi(parseOpenApiInput(prodInput));
  const mismatches = [];
  const allOperations = new Set([...Object.keys(preprod), ...Object.keys(prod)]);

  for (const operationKey of [...allOperations].sort()) {
    const preprodOperation = preprod[operationKey];
    const prodOperation = prod[operationKey];

    if (!preprodOperation) {
      mismatches.push(`${operationKey} exists in prod but not preprod.`);
      continue;
    }

    if (!prodOperation) {
      mismatches.push(`${operationKey} exists in preprod but not prod.`);
      continue;
    }

    if (stableStringify(preprodOperation.parameters) !== stableStringify(prodOperation.parameters)) {
      mismatches.push(`${operationKey} has different parameters.`);
    }

    if (stableStringify(preprodOperation.requestBody) !== stableStringify(prodOperation.requestBody)) {
      mismatches.push(`${operationKey} has different request body schema.`);
    }

    const allStatuses = new Set([
      ...Object.keys(preprodOperation.responses),
      ...Object.keys(prodOperation.responses),
    ]);

    for (const status of [...allStatuses].sort()) {
      if (!preprodOperation.responses[status]) {
        mismatches.push(`${operationKey} response ${status} exists in prod but not preprod.`);
        continue;
      }

      if (!prodOperation.responses[status]) {
        mismatches.push(`${operationKey} response ${status} exists in preprod but not prod.`);
        continue;
      }

      if (
        stableStringify(preprodOperation.responses[status]) !==
        stableStringify(prodOperation.responses[status])
      ) {
        mismatches.push(`${operationKey} response ${status} schema differs.`);
      }
    }
  }

  return {
    mismatches,
    parityStatus: mismatches.length ? "mismatch" : "matching",
  };
}

export function applyFixtureToParsedCurl(parsedCurl, fixture = {}) {
  const targetUrl = new URL(parsedCurl.url);

  for (const [key, value] of Object.entries(fixture.query ?? {})) {
    targetUrl.searchParams.set(key, String(value));
  }

  const headers = {
    ...parsedCurl.headers,
    ...(fixture.headers ?? {}),
  };

  let body = parsedCurl.body;
  if (fixture.body !== undefined) {
    body = typeof fixture.body === "string" ? fixture.body : JSON.stringify(fixture.body);
    if (!hasHeader(headers, "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  }

  return {
    body,
    headers,
    maskedHeaders: maskHeaders(headers),
    method: fixture.method ?? (body && parsedCurl.method.toUpperCase() === "GET" ? "POST" : parsedCurl.method),
    url: targetUrl.toString(),
  };
}

export function assertAllowedBaseUrl(requestUrl, allowedBaseUrl) {
  const request = new URL(requestUrl);
  const allowed = new URL(allowedBaseUrl);
  const normalizedAllowedPath = allowed.pathname.endsWith("/")
    ? allowed.pathname
    : `${allowed.pathname}/`;
  const normalizedRequestPath = request.pathname.endsWith("/")
    ? request.pathname
    : `${request.pathname}/`;

  if (request.origin !== allowed.origin) {
    throw new Error("Curl URL origin does not match the configured environment base URL.");
  }

  if (!normalizedRequestPath.startsWith(normalizedAllowedPath)) {
    throw new Error("Curl URL path is outside the configured environment base URL.");
  }
}

export function isIpLiteral(host) {
  if (typeof host !== "string") {
    return false;
  }
  const stripped = host.replace(/^\[|\]$/g, "");
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(stripped) || stripped.includes(":");
}

export function isPrivateOrReservedIp(ip) {
  if (typeof ip !== "string") {
    return false;
  }
  const addr = ip.trim().replace(/^\[|\]$/g, "").toLowerCase();

  if (addr.includes(":")) {
    if (addr === "::1" || addr === "::") {
      return true;
    }
    if (addr.startsWith("fe80") || addr.startsWith("fc") || addr.startsWith("fd")) {
      return true;
    }
    const mapped = addr.match(/(?:::ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mapped) {
      return isPrivateOrReservedIp(mapped[1]);
    }
    return false;
  }

  const parts = addr.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 127 || a === 10) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a >= 224) {
    return true;
  }
  return false;
}

export function assertPublicHttpTarget(rawUrl, { allowPrivateHosts = false } = {}) {
  const url = new URL(rawUrl);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http and https URLs are allowed.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new Error("Request URL must include a host.");
  }
  if (!allowPrivateHosts && isIpLiteral(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new Error("Requests to private or reserved IP addresses are not allowed.");
  }
  return { hostname };
}

export function buildRunResult({ actualStatus, durationMs, fixture, responseText, request }) {
  const expectedStatus = fixture.expectedStatus ?? fixture.assertions?.status;
  const assertionResults = [];

  if (expectedStatus !== undefined) {
    assertionResults.push({
      label: `Expected HTTP ${expectedStatus}`,
      pass: actualStatus === Number(expectedStatus),
    });
  }

  for (const expectedText of fixture.assertions?.responseContains ?? []) {
    assertionResults.push({
      label: `Response contains "${expectedText}"`,
      pass: responseText.includes(expectedText),
    });
  }

  const pass = assertionResults.length > 0 && assertionResults.every((assertion) => assertion.pass);

  return {
    actualStatus,
    assertionResults,
    durationMs,
    failedAssertions: assertionResults.filter((assertion) => !assertion.pass).map((assertion) => assertion.label),
    maskedRequestHeaders: request.maskedHeaders,
    pass,
    responseSnippet: responseText.slice(0, 640),
    testedUrl: request.url,
  };
}

function normalizeOpenApi(document) {
  const paths = document?.paths ?? {};
  const normalized = {};

  for (const [path, operations] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(operations ?? {})) {
      if (!HTTP_METHODS.has(method.toLowerCase())) {
        continue;
      }

      normalized[`${method.toUpperCase()} ${path}`] = {
        parameters: normalizeParameters(operation.parameters),
        requestBody: normalizeContentSchemas(operation.requestBody?.content),
        responses: normalizeResponses(operation.responses),
      };
    }
  }

  return normalized;
}

function normalizeParameters(parameters = []) {
  return [...parameters]
    .map((parameter) => ({
      in: parameter.in,
      name: parameter.name,
      required: Boolean(parameter.required),
      schema: parameter.schema ?? null,
    }))
    .sort((left, right) => `${left.in}:${left.name}`.localeCompare(`${right.in}:${right.name}`));
}

function normalizeResponses(responses = {}) {
  return Object.fromEntries(
    Object.entries(responses).map(([status, response]) => [
      status,
      normalizeContentSchemas(response?.content),
    ]),
  );
}

function normalizeContentSchemas(content = {}) {
  return Object.fromEntries(
    Object.entries(content).map(([contentType, definition]) => [contentType, definition?.schema ?? null]),
  );
}

function hasHeader(headers, headerName) {
  return Object.keys(headers).some((key) => key.toLowerCase() === headerName.toLowerCase());
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }

  return JSON.stringify(value);
}

function tokenizeCurl(input) {
  const tokens = [];
  let current = "";
  let quote = "";
  let escaped = false;

  for (const character of input.trim()) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }

    if (character === "\\") {
      escaped = true;
      continue;
    }

    if (quote) {
      if (character === quote) {
        quote = "";
      } else {
        current += character;
      }
      continue;
    }

    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }

    if (/\s/.test(character)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += character;
  }

  if (current) {
    tokens.push(current);
  }

  return tokens;
}
