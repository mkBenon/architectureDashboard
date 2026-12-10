import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createDatabase, closeDatabase } from "../db.js";
import { ensureHarnessStorage } from "./store.js";
import { workOnce } from "./engine.js";
import { assertLocalHarness, harnessEnabled } from "./routes.js";
import { coordinateProjectChats, workProjectQuestion } from "./project-chat.js";

if (!harnessEnabled()) throw new Error("Set HARNESS_ENABLED=true to start the durable worker.");
assertLocalHarness(process.env.API_HOST ?? "127.0.0.1");
const db = createDatabase(); ensureHarnessStorage(db);
const owner = randomUUID(); let stopping = false;
let questionWork: Promise<unknown> | undefined;
const tick = () => {
  if (stopping) return;
  try { coordinateProjectChats(db); } catch(error) { console.error("Project guidance assessment failed", (error as Error).message); }
  // Discussion remains available during a long-running artifact operation.
  questionWork ??= workProjectQuestion(db).catch(error => console.error("Project question failed", (error as Error).message)).finally(() => {questionWork=undefined;});
};
const projectTimer = setInterval(tick, 5000);
process.on("SIGINT", () => { stopping = true; }); process.on("SIGTERM", () => { stopping = true; });
console.log("KENTE local durable worker started", { owner, provider: process.env.HARNESS_PROVIDER === "mock" ? "MOCK (not model quality)" : "OpenAI" });
try {
  tick();
  while (!stopping) {
    try { if (await workOnce(db, { owner })) { tick(); continue; } }
    catch (error) { console.error("Harness worker iteration failed; committed checkpoints remain recoverable.", (error as Error).message); }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
} finally { clearInterval(projectTimer); await questionWork; closeDatabase(db); }
