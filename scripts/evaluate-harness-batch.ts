import "dotenv/config";
import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";

const live = process.argv.includes("--live"), resume = process.argv.includes("--resume");
const output = path.resolve(process.env.HARNESS_EVAL_OUTPUT || (live ? "data/harness-evaluation-live-release" : "data/harness-evaluation-batch"));
const stages = ["prepare_brs", "derive_frs", "prepare_hla", "prepare_qa"];
await fs.mkdir(output, { recursive: true });
const children = new Set<ChildProcess>(); let stopping = false;
const stop = (signal: NodeJS.Signals) => { stopping = true; for (const child of children) child.kill(signal); };
process.once("SIGINT", () => stop("SIGINT")); process.once("SIGTERM", () => stop("SIGTERM"));
const jobs = stages.map(async stage => {
  const directory = path.join(output, stage); await fs.mkdir(directory, { recursive: true });
  const hasProgress = await fs.access(path.join(directory, "progress.json")).then(() => true, () => false);
  const log = createWriteStream(path.join(directory, "run.log"), { flags: resume ? "a" : "w" });
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/evaluate-harness.ts", ...(live ? ["--live"] : []), ...(resume && hasProgress ? ["--resume"] : [])], {
      env: { ...process.env, HARNESS_EVAL_OUTPUT: directory, HARNESS_EVAL_WORKFLOW: stage, HARNESS_EVAL_CASE: "", HARNESS_EVAL_TRIALS: "3" }, stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(child); child.stdout!.pipe(log); child.stderr!.pipe(log, {end:false});
    child.once("error", error => { children.delete(child); log.end(); reject(error); });
    child.once("close", code => { children.delete(child); log.end(); console.log(JSON.stringify({ stage, exitCode: code })); if (stopping) reject(new Error("Evaluation cancelled; committed progress files are retained.")); else resolve(); });
  });
  return JSON.parse(await fs.readFile(path.join(directory, "results.json"), "utf8"));
});
const settled = await Promise.allSettled(jobs);
const failure = settled.find(item => item.status === "rejected");
if (failure?.status === "rejected") throw failure.reason;
const reports = settled.map(item => (item as PromiseFulfilledResult<any>).value);
if (new Set(reports.map(report => report.implementationDigest)).size !== 1) throw new Error("Implementation changed between evaluation groups. Preserve these reports and rerun against a fixed version.");
const trials = reports.flatMap(report => report.trialsDetail);
if (trials.length !== 72) throw new Error("The comparison must contain all 72 isolated trials.");
const reviews = (await Promise.all(stages.map(stage => fs.readFile(path.join(output, stage, "review-template.json"), "utf8")))).flatMap(content => JSON.parse(content));
const passed = trials.filter(trial => trial.engineeringPass).length;
const report = { ...reports[0], createdAt: new Date().toISOString(), cases: 24, trials: 72, engineeringPassed: passed, engineeringPassRate: passed / 72, trialsDetail: trials, releaseEligible: false };
await fs.writeFile(path.join(output, "results.json"), JSON.stringify(report, null, 2));
await fs.writeFile(path.join(output, "review-template.json"), JSON.stringify(reviews, null, 2));
console.log(JSON.stringify({ output, trials: 72, statusExpectationsMatched: passed, humanReviewRequired: true, releaseEligible: false }));
if (passed !== 72) process.exitCode = 1;
