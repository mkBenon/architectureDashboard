import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { evaluationCases } from "../tests/fixtures/harness-evaluation.js";

const directory = path.resolve(process.argv[2] || process.env.HARNESS_EVAL_OUTPUT || "data/harness-evaluation");
const report = JSON.parse(await fs.readFile(path.join(directory, "results.json"), "utf8"));
if (report.mode !== "live-model") throw new Error("Mock contract fixtures cannot establish model quality. Run an isolated --live evaluation and obtain human reviews first.");
const reviewSchema = z.array(z.object({
  caseId: z.string(), trial: z.number().int().min(1).max(3), correct: z.boolean(), baselineCorrect: z.boolean(), accepted: z.boolean(),
  unsupportedClaims: z.number().int().nonnegative(), traceabilityExpected: z.number().int().nonnegative(), traceabilityComplete: z.number().int().nonnegative(),
  clarificationRepetitions: z.number().int().nonnegative(), reviewer: z.string().trim().min(1), rationale: z.string().trim().min(1),
}));
const reviews = reviewSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "reviews.json"), "utf8")));
const required = new Set(evaluationCases.flatMap(c => [1, 2, 3].map(trial => `${c.id}:${trial}`)));
if (reviews.length !== 72 || report.trialsDetail?.length !== 72) throw new Error("Grade all 72 isolated trials, including every failure.");
const seen = new Set<string>();
for (const item of reviews) {
  const key = `${item.caseId}:${item.trial}`;
  if (!required.has(key) || seen.has(key) || item.traceabilityComplete > item.traceabilityExpected) throw new Error(`Invalid or duplicate review: ${key}`);
  if (!report.trialsDetail.some((trial: {caseId:string;trial:number}) => trial.caseId === item.caseId && trial.trial === item.trial)) throw new Error(`Missing trial: ${key}`);
  seen.add(key);
}
const total = (key: "unsupportedClaims" | "traceabilityComplete" | "traceabilityExpected" | "clarificationRepetitions") => reviews.reduce((n, r) => n + r[key], 0);
const correct = reviews.filter(r => r.correct).length, baselineCorrect = reviews.filter(r => r.baselineCorrect).length;
const traces = report.trialsDetail as Array<{latencyMs:number;run:{usage:Record<string,{modelCalls:number;toolCalls:number;tokens:number;activeMs:number;unknownUsage:boolean}>}}>;
const latencies = traces.map(t => t.latencyMs).sort((a,b) => a-b);
const usage = traces.flatMap(t => Object.values(t.run.usage)).reduce((sum, item) => ({modelCalls:sum.modelCalls+item.modelCalls,toolCalls:sum.toolCalls+item.toolCalls,tokens:sum.tokens+item.tokens,unknownUsage:sum.unknownUsage||item.unknownUsage}),{modelCalls:0,toolCalls:0,tokens:0,unknownUsage:false});
const graded = {
  version: 1, gradedAt: new Date().toISOString(), mode: report.mode, reviewedTrials: reviews.length,
  correct, outcomeRate: correct / 72, baselineCorrect, baselineOutcomeRate: baselineCorrect / 72,
  qualityGatePassed: correct / 72 >= 0.9, acceptanceRate: reviews.filter(r => r.accepted).length / 72,
  unsupportedClaims: total("unsupportedClaims"), traceabilityCompleteness: total("traceabilityExpected") ? total("traceabilityComplete") / total("traceabilityExpected") : null,
  clarificationRepetitions: total("clarificationRepetitions"), latencyMedianMs: (latencies[35]+latencies[36])/2, usage,
  releaseEligible: false, requiredNextAction: "Record passing governance, recovery, browser, regression and build checks before a human enables the pilot. This grading report never enables the harness.",
};
await fs.writeFile(path.join(directory, "graded-results.json"), JSON.stringify(graded, null, 2));
console.log(JSON.stringify(graded, null, 2));
if (!graded.qualityGatePassed) process.exitCode = 1;
