// Cloudflare Worker entry point.
//
// Serves the built Vite SPA from the assets binding and forwards all
// /api/* requests to the Fastify backend running in a Cloudflare Container.
// Because the Worker fronts both the SPA and the API on the same origin,
// no CORS configuration is needed in the browser.

import { Container, getContainer } from "@cloudflare/containers";

type WorkerEnv = {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  WORKBENCH_API: DurableObjectNamespace<WorkbenchApi>;
  // Secrets / vars forwarded into the container (all optional).
  OPENAI_API_KEY?: string;
  OPENAI_BETA_RESPONSES_MODEL?: string;
  OPENAI_MODEL?: string;
  ADO_PAT?: string;
  ADO_ORG_URL?: string;
  WEBHOOK_SECRET?: string;
  AUTH_REQUIRED?: string;
  LOG_LEVEL?: string;
  AGENT_AUTONOMY_LEVEL?: string;
  MONITOR_ENABLED?: string;
  PLANTUML_SERVER_URL?: string;
};

export class WorkbenchApi extends Container<WorkerEnv> {
  defaultPort = 5174;
  // Keep the container warm between demo interactions. NOTE: when it sleeps,
  // the ephemeral filesystem (SQLite DB + uploads) is wiped.
  sleepAfter = "30m";

  constructor(ctx: DurableObjectState<WorkerEnv>, env: WorkerEnv) {
    super(ctx, env);
    // Forward Worker secrets/vars into the container process environment.
    const forwarded: Record<string, string> = {};
    const keys: Array<keyof WorkerEnv> = [
      "OPENAI_API_KEY",
      "OPENAI_BETA_RESPONSES_MODEL",
      "OPENAI_MODEL",
      "ADO_PAT",
      "ADO_ORG_URL",
      "WEBHOOK_SECRET",
      "AUTH_REQUIRED",
      "LOG_LEVEL",
      "AGENT_AUTONOMY_LEVEL",
      "MONITOR_ENABLED",
      "PLANTUML_SERVER_URL",
    ];
    for (const key of keys) {
      const value = env[key];
      if (typeof value === "string" && value.length > 0) {
        forwarded[key] = value;
      }
    }
    // The Worker proxies same-origin requests, so cross-origin cookies are
    // not involved; keep CORS permissive inside the container for tooling.
    forwarded.CORS_ALLOWED_ORIGINS = "*";
    this.envVars = forwarded;
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      // Single container instance ("default") — the app uses a single-writer
      // SQLite database, so we must not fan out across instances.
      return getContainer(env.WORKBENCH_API, "default").fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
