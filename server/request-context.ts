import { AsyncLocalStorage } from "node:async_hooks";

// Request-scoped actor identity, stamped onto audit events by the data layer.
// Set once per request by the auth hook; never derived from request bodies, so
// clients cannot fabricate who performed a governed action.
export type RequestActor = {
  email: string;
  name: string;
  role: string;
  userId: string;
};

const storage = new AsyncLocalStorage<RequestActor>();

export function runWithRequestActor<T>(actor: RequestActor | undefined, fn: () => T): T {
  if (!actor) {
    return fn();
  }
  return storage.run(actor, fn);
}

// For Fastify hooks: binds the actor to the current async resource so it is
// visible for the remainder of the request lifecycle (storage.run cannot wrap
// the framework's continuation from inside a hook).
export function enterWithRequestActor(actor: RequestActor) {
  storage.enterWith(actor);
}

export function getRequestActor(): RequestActor | undefined {
  return storage.getStore();
}
