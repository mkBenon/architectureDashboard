import { z } from "zod";
import type { WorkbenchDb } from "./db.js";

export const architectureViews = ["Business", "Information", "Application", "Integration", "Security", "Technology", "Deployment", "Operations"] as const;
export const standardsPolicySchema = z.object({
  requireQaDesignForFrs: z.boolean(),
  requireApprovedMappings: z.boolean(),
  requiredArchitectureViews: z.array(z.enum(architectureViews)).max(8),
});
export type StandardsPolicy = z.infer<typeof standardsPolicySchema>;
export const defaultPolicy: StandardsPolicy = { requireQaDesignForFrs: false, requireApprovedMappings: false, requiredArchitectureViews: ["Business", "Information"] };

export function ensurePolicyStorage(db: WorkbenchDb) {
  db.exec(`create table if not exists standards_policy_versions (
    version integer primary key, base_version integer not null, config_json text not null, status text not null,
    created_at text not null, approved_at text, actor_role text not null
  )`);
}
export function listStandardsPolicies(db: WorkbenchDb) {
  ensurePolicyStorage(db);
  return (db.prepare("select * from standards_policy_versions order by version desc").all() as Array<Record<string, unknown>>).map(row => ({
    version: Number(row.version), baseVersion: Number(row.base_version), config: standardsPolicySchema.parse(JSON.parse(String(row.config_json))),
    status: String(row.status), createdAt: String(row.created_at), approvedAt: row.approved_at ? String(row.approved_at) : undefined,
  }));
}
export function getActiveStandardsPolicy(db: WorkbenchDb) {
  return listStandardsPolicies(db).find(item => item.status === "approved");
}

export function draftStandardsPolicy(db: WorkbenchDb, input: unknown, baseVersion: number) {
  const parsed = standardsPolicySchema.safeParse(input);
  if (!parsed.success) throw Object.assign(new Error("Choose valid standards policy settings."), { statusCode: 400 });
  const versions = listStandardsPolicies(db), active = versions.find(item => item.status === "approved");
  if ((active?.version ?? 0) !== baseVersion) throw Object.assign(new Error("The standards baseline changed. Reload before preparing a revision."), { statusCode: 409 });
  const version = (versions[0]?.version ?? 0) + 1;
  db.prepare("insert into standards_policy_versions (version, base_version, config_json, status, created_at, actor_role) values (?, ?, ?, 'draft', ?, 'Admin')")
    .run(version, baseVersion, JSON.stringify({ ...parsed.data, requiredArchitectureViews: [...new Set(parsed.data.requiredArchitectureViews)] }), new Date().toISOString());
  return listStandardsPolicies(db);
}

export function approveStandardsPolicy(db: WorkbenchDb, version: number) {
  const versions = listStandardsPolicies(db), target = versions.find(item => item.version === version), active = versions.find(item => item.status === "approved");
  if (!target || target.status !== "draft") throw Object.assign(new Error("Choose a draft standards policy version."), { statusCode: 404 });
  if (target.baseVersion !== (active?.version ?? 0)) throw Object.assign(new Error("A newer baseline was approved. Prepare a revision against it."), { statusCode: 409 });
  db.prepare("update standards_policy_versions set status = 'approved', approved_at = ? where version = ?").run(new Date().toISOString(), version);
  return listStandardsPolicies(db);
}
