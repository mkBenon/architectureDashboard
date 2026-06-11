import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  countUsers,
  createAuthSession,
  createAuditEvent,
  createUser,
  deleteAuthSession,
  getDefaultProjectId,
  getSessionUser,
  verifyUserCredentials,
  type WorkbenchDb,
  type WorkbenchUser,
} from "./db.js";
import { enterWithRequestActor } from "./request-context.js";

export const SESSION_COOKIE = "wb_session";
const SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

declare module "fastify" {
  interface FastifyRequest {
    user?: WorkbenchUser;
  }
}

export function isAuthRequired() {
  return process.env.AUTH_REQUIRED !== "false";
}

// Routes that must work without a session: health, the auth flow itself,
// webhook ingestion (protected by the shared webhook secret instead), and the
// local contract-test mock endpoint.
export function isPublicRoute(url: string) {
  const path = url.split("?")[0];
  if (path === "/api/health") {
    return true;
  }
  if (path.startsWith("/api/auth/")) {
    return true;
  }
  if (path === "/api/webhooks/ado") {
    return true;
  }
  if (/^\/api\/projects\/[^/]+\/webhooks\/ado$/.test(path)) {
    return true;
  }
  if (path.startsWith("/api/mock/")) {
    return true;
  }
  return false;
}

export function resolveRequestUser(db: WorkbenchDb, request: FastifyRequest) {
  const token = request.cookies?.[SESSION_COOKIE];
  if (!token) {
    return undefined;
  }
  return getSessionUser(db, token);
}

export function attachRequestActor(request: FastifyRequest) {
  if (!request.user) {
    return;
  }
  enterWithRequestActor({
    email: request.user.email,
    name: request.user.displayName,
    role: request.user.role,
    userId: request.user.id,
  });
}

function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax",
    // Local dev runs over plain http; set COOKIE_SECURE=true behind TLS.
    secure: process.env.COOKIE_SECURE === "true",
  });
}

export function registerAuthRoutes(app: FastifyInstance, db: WorkbenchDb) {
  app.get("/api/auth/me", async (request, reply) => {
    const user = resolveRequestUser(db, request);
    if (!user) {
      reply.status(401);
      return { authenticated: false, setupRequired: countUsers(db) === 0 };
    }
    return { authenticated: true, user };
  });

  app.post("/api/auth/bootstrap", async (request, reply) => {
    if (countUsers(db) > 0) {
      reply.status(409);
      return { error: "Workbench users already exist. Sign in instead." };
    }
    const body = (request.body ?? {}) as { displayName?: string; email?: string; password?: string };
    const user = createUser(db, {
      displayName: body.displayName ?? "",
      email: body.email ?? "",
      password: body.password ?? "",
      role: "Admin",
    });
    const session = createAuthSession(db, user.id);
    setSessionCookie(reply, session.token);
    createAuditEvent(db, {
      action: "auth.user.bootstrapped",
      actorRole: user.role,
      details: { email: user.email, userId: user.id },
      projectId: getDefaultProjectId(db),
      targetId: user.id,
      targetType: "user",
    });
    return { user };
  });

  app.post("/api/auth/login", async (request, reply) => {
    const body = (request.body ?? {}) as { email?: string; password?: string };
    const user = verifyUserCredentials(db, body.email ?? "", body.password ?? "");
    if (!user) {
      reply.status(401);
      return { error: "Email or password is incorrect." };
    }
    const session = createAuthSession(db, user.id);
    setSessionCookie(reply, session.token);
    createAuditEvent(db, {
      action: "auth.session.created",
      actorRole: user.role,
      details: { email: user.email, userId: user.id },
      projectId: getDefaultProjectId(db),
      targetId: user.id,
      targetType: "user",
    });
    return { user };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE];
    if (token) {
      deleteAuthSession(db, token);
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
}
