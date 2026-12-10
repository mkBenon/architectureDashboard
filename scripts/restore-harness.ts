import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

if (!process.argv[2] || !process.argv[3]) throw new Error("Usage: npm run harness:restore -- BACKUP_DIRECTORY NEW_DESTINATION_DIRECTORY");
const source = path.resolve(process.argv[2]), destination = path.resolve(process.argv[3]);
const manifest = z.object({ version: z.literal(1), files: z.array(z.object({ original: z.string(), backup: z.string().regex(/^assets\/[a-f0-9]{64}(?:\.[\w-]+)?$/), sha256: z.string().regex(/^[a-f0-9]{64}$/) })) }).parse(JSON.parse(await fs.readFile(path.join(source, "manifest.json"), "utf8")));
const assets: Array<{original:string; restored:string; bytes:Buffer}> = [];
for (const item of manifest.files) {
  const bytes = await fs.readFile(path.join(source, item.backup));
  if (createHash("sha256").update(bytes).digest("hex") !== item.sha256) throw new Error(`Backup asset hash mismatch: ${item.backup}`);
  assets.push({ original: item.original, restored: path.join(destination, item.backup), bytes });
}
await fs.mkdir(path.dirname(destination), { recursive: true });
await fs.mkdir(destination); // An existing database or directory is never overwritten.
const databasePath = path.join(destination, "workbench.sqlite"), backup = new Database(path.join(source, "workbench.sqlite"), { readonly: true });
try { await backup.backup(databasePath); } finally { backup.close(); }
for (const asset of assets) { await fs.mkdir(path.dirname(asset.restored), { recursive: true }); await fs.writeFile(asset.restored, asset.bytes); }
const db = new Database(databasePath);
try {
  db.transaction(() => {
    for (const table of ["uploads", "section_visuals", "test_evidence"]) {
      if (!db.prepare("select name from sqlite_master where name=?").get(table)) continue;
      const columns = new Set((db.prepare(`pragma table_info(${table})`).all() as Array<{name:string}>).map(c => c.name));
      for (const column of ["local_path", "thumbnail_path"]) {
        if (!columns.has(column)) continue;
        const rows = db.prepare(`select id,${column} as asset_path from ${table} where ${column} is not null`).all() as Array<{id:string;asset_path:string}>;
        for (const row of rows) {
          const asset = assets.find(item => item.original === path.resolve(row.asset_path));
          if (asset) db.prepare(`update ${table} set ${column}=? where id=?`).run(asset.restored, row.id);
        }
      }
    }
  })();
  console.log(JSON.stringify({ database: databasePath, restoredFiles: assets.length, integrity: db.prepare("pragma integrity_check").get() }));
} finally { db.close(); }
