import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test("harness development worker reloads imported TypeScript modules",{timeout:30000},async t=>{
  const scripts=JSON.parse(readFileSync("package.json","utf8")).scripts as Record<string,string>;
  assert.match(scripts["harness:dev"],/npm:harness:worker:dev/);
  assert.doesNotMatch(scripts["harness:worker"],/--watch/);
  const command=scripts["harness:worker:dev"].split(" ");
  const directory=mkdtempSync(path.join(os.tmpdir(),"harness-watch-")),entry=path.join(directory,"worker.ts"),dependency=path.join(directory,"image-path.ts");
  writeFileSync(path.join(directory,"package.json"),JSON.stringify({type:"module"}));
  writeFileSync(dependency,'export const revision: string = "text-only";');
  writeFileSync(entry,'import { revision } from "./image-path.ts"; console.log(`fixture:${revision}`); setInterval(()=>{},1000);');
  const child=spawn(process.execPath,[...command.slice(1,-1),entry],{cwd:process.cwd(),env:{...process.env,NODE_NO_WARNINGS:"1"},stdio:["ignore","pipe","pipe"]});
  let output="";child.stdout.on("data",data=>{output+=data.toString();});child.stderr.on("data",data=>{output+=data.toString();});
  const exited=new Promise<void>(resolve=>child.once("exit",()=>resolve()));
  t.after(async()=>{child.kill("SIGTERM");await exited;rmSync(directory,{recursive:true,force:true});});
  async function waitFor(text:string) {
    if(output.includes(text))return;
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>{cleanup();reject(new Error(`Worker did not load ${text}: ${output}`));},10000);
      const check=()=>{if(output.includes(text)){cleanup();resolve();}};
      const failed=()=>{cleanup();reject(new Error(`Worker exited before ${text}: ${output}`));};
      function cleanup(){clearTimeout(timer);child.stdout.off("data",check);child.stderr.off("data",check);child.off("exit",failed);}
      child.stdout.on("data",check);child.stderr.on("data",check);child.once("exit",failed);
    });
  }
  await waitFor("fixture:text-only");
  writeFileSync(dependency,'export const revision: string = "vision-enabled";');
  await waitFor("fixture:vision-enabled");
  assert.equal(child.exitCode,null,"The development watcher must remain running after restart.");
});
