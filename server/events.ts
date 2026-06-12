import { EventEmitter } from "node:events";

export type WorkbenchEventType =
  | "action.created"
  | "action.updated"
  | "webhook.received"
  | "audit.created"
  | "monitor.finding";

export type WorkbenchEvent = {
  at: string;
  data: Record<string, unknown>;
  projectId: string;
  type: WorkbenchEventType;
};

const bus = new EventEmitter();
bus.setMaxListeners(200);

export function publishWorkbenchEvent(event: { data: Record<string, unknown>; projectId: string; type: WorkbenchEventType }) {
  const enriched: WorkbenchEvent = { ...event, at: new Date().toISOString() };
  // Deliver after the current call stack so emits inside SQLite transactions
  // never run subscriber code mid-transaction.
  queueMicrotask(() => {
    bus.emit("workbench", enriched);
  });
}

export function subscribeWorkbenchEvents(listener: (event: WorkbenchEvent) => void) {
  bus.on("workbench", listener);
  return () => {
    bus.off("workbench", listener);
  };
}
