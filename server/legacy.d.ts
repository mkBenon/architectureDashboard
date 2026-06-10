declare module "../ado-client.mjs" {
  export class AdoClientError extends Error {
    statusCode?: number;
    details?: unknown;
  }
  export function buildCreatePreview(input: unknown): unknown;
  export function buildProjectWebUrl(input: unknown): string;
  export function buildBoardWorkItems(snapshot?: unknown, wikiPages?: unknown[]): {
    hierarchy: string;
    workItems: Array<Record<string, unknown>>;
  };
  export function publishAllToAdo(input: unknown): Promise<unknown>;
  export function pullWikiPages(input: unknown, clientOptions?: unknown): Promise<unknown>;
  export function pushBoardWorkItems(input: unknown): Promise<unknown>;
  export function pushWikiSection(input: unknown): Promise<unknown>;
  export function pushWikiPages(input: unknown): Promise<unknown>;
  export function resolveAdoProject(input: unknown, clientOptions?: unknown): Promise<unknown>;
  export function searchAdoProjects(input: unknown, clientOptions?: unknown): Promise<unknown>;
  export function createAdoProject(input: unknown): Promise<unknown>;
}

declare module "../contract-core.mjs" {
  export function applyFixtureToParsedCurl(parsedCurl: unknown, fixture: unknown): {
    body?: string;
    headers: Record<string, string>;
    maskedHeaders: Record<string, string>;
    method: string;
    url: string;
  };
  export function assertAllowedBaseUrl(requestUrl: string, allowedBaseUrl: string): void;
  export function buildRunResult(input: {
    actualStatus: number;
    durationMs: number;
    fixture: Record<string, unknown>;
    request: {
      maskedHeaders: Record<string, string>;
      url: string;
    };
    responseText: string;
  }): unknown;
  export function compareOpenApiDocuments(preprodInput: unknown, prodInput: unknown): {
    mismatches: string[];
    parityStatus: string;
  };
  export function parseCurl(curl: string): unknown;
}
