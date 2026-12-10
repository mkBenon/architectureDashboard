import "dotenv/config";
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const source = path.resolve((process.env.DATABASE_URL || "file:./data/workbench.sqlite").replace(/^file:/, ""));
const destination = path.resolve(process.argv[2] || `data/backups/harness-${new Date().toISOString().replace(/[:.]/g, "-")}`);
await fs.mkdir(path.dirname(destination), { recursive: true });
// Never overwrite an existing backup directory.
await fs.mkdir(destination, { recursive: false });
const db = new Database(source, { readonly: true });
try {
  const databasePath = path.join(destination, "workbench.sqlite");
  await db.backup(databasePath);
  const snapshot = new Database(databasePath, { readonly: true });
  try {
    const manifest: Array<{ original: string; backup: string; sha256: string }> = [];
    for (const table of ["uploads", "section_visuals", "test_evidence"]) {
      if (!snapshot.prepare("select name from sqlite_master where name=?").get(table)) continue;
      const columns = new Set((snapshot.prepare(`pragma table_info(${table})`).all() as Array<{name:string}>).map(c => c.name));
      for (const column of ["local_path", "thumbnail_path"]) {
        if (!columns.has(column)) continue;
        const rows = snapshot.prepare(`select ${column} as asset_path from ${table} where ${column} is not null`).all() as Array<{asset_path:string}>;
        for (const row of rows) {
          if (!row.asset_path || manifest.some(item => item.original === path.resolve(row.asset_path))) continue;
          const original = path.resolve(row.asset_path), bytes = await fs.readFile(original);
          const sha256 = createHash("sha256").update(bytes).digest("hex"), backup = `assets/${sha256}${path.extname(original)}`;
          await fs.mkdir(path.join(destination, "assets"), { recursive: true });
          await fs.writeFile(path.join(destination, backup), bytes);
          manifest.push({ original, backup, sha256 });
        }
      }
    }
    const integrity = snapshot.prepare("pragma integrity_check").get();
    if ((integrity as {integrity_check:string}).integrity_check !== "ok") throw new Error("SQLite backup integrity check failed.");
    await fs.writeFile(path.join(destination, "manifest.json"), JSON.stringify({ version: 1, source, createdAt: new Date().toISOString(), files: manifest }, null, 2));
    console.log(JSON.stringify({ backup: destination, referencedFiles: manifest.length, databaseIntegrity: integrity }));
  } finally { snapshot.close(); }
} finally { db.close(); }
