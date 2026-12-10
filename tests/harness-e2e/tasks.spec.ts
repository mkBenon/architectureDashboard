import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

async function setup(request: APIRequestContext) {
  const headers={"x-workbench-role":"Admin"};
  const config=(await (await request.get("/api/harness/config")).json());expect(config.enabled).toBe(true);expect(config.provider).toBe("mock");
  const pack=await (await request.post("/api/template-packs/kente-v1/import",{headers,data:{}})).json();
  for(const template of pack.templates.filter((t:{status:string})=>t.status!=="approved"))expect((await request.post(`/api/templates/${template.id}/approve`,{headers,data:{}})).ok()).toBe(true);
  const policies=await (await request.get("/api/standards/policies")).json();
  if(!policies.versions.some((p:{status:string})=>p.status==="approved")){
    const draft=await (await request.post("/api/standards/policies",{headers,data:{baseVersion:0,config:{requireQaDesignForFrs:false,requireApprovedMappings:false,requiredArchitectureViews:["Business","Information"]}}})).json();
    expect((await request.post(`/api/standards/policies/${draft.versions[0].version}/approve`,{headers,data:{}})).ok()).toBe(true);
  }
  const {project}=await (await request.post("/api/projects",{data:{name:`Harness browser ${Date.now()}`}})).json();return project.id as string;
}
async function open(page:Page,projectId:string){
  await page.goto(`/?project=${projectId}&stage=business&doc=${encodeURIComponent(`${projectId}::brs`)}&section=exec-summary&view=home`);
  await page.getByRole("combobox",{name:"Current role"}).first().selectOption("Admin");
  const work=page.getByRole("region",{name:"Durable SDLC tasks"});await expect(work).toBeVisible();return work;
}
async function completeInterview(page:Page) {
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("owner");
  await chat.getByLabel("Task message",{exact:true}).fill("Business owner");
  await chat.getByRole("button",{name:"Send answer",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("measure");
  await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await chat.getByRole("button",{name:"Prepare draft",exact:true}).click();
  await chat.getByRole("button",{name:"Review proposal",exact:true}).click();
}
test("a task survives reload, requests facts, previews changes and applies only after a human decision",async({page,request},testInfo)=>{
  const projectId=await setup(request), work=await open(page,projectId);
  await work.getByLabel("Task objective",{exact:true}).fill("Prepare reviewed bundle purchase requirements");
  await work.getByLabel("Verified source facts",{exact:true}).fill("Customers see the full bundle price before confirming the purchase.");
  await work.getByRole("button",{name:"Start task",exact:true}).click();
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("Who is the accountable owner");
  await page.reload();await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("Who is the accountable owner");
  await chat.getByLabel("Task message",{exact:true}).fill("Prepare purchase reports — Digital business owner");
  await chat.getByLabel("Task message",{exact:true}).press("Enter");
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("measure");
  await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Interview recap"})).toBeVisible();
  expect((await (await request.get(`/api/projects/${projectId}/requirements`)).json()).requirements).toHaveLength(0);
  await chat.getByRole("button",{name:"Prepare draft",exact:true}).click();
  await chat.getByRole("button",{name:"Review proposal",exact:true}).click();
  await expect(work.getByRole("button",{name:"Apply artifact change set",exact:true})).toBeVisible();
  const before=await (await request.get(`/api/projects/${projectId}/requirements`)).json();expect(before.requirements).toHaveLength(0);
  await page.screenshot({path:testInfo.outputPath("review-before-apply.png"),fullPage:true});
  await work.getByRole("button",{name:"Apply artifact change set",exact:true}).click();
  await expect(work.getByRole("status")).toHaveText("waiting approval");
  const after=await (await request.get(`/api/projects/${projectId}/requirements`)).json();expect(after.requirements).toHaveLength(1);expect(after.requirements[0].status).toBe("draft");
  await work.getByRole("button",{name:"Cancel task",exact:true}).click();await expect(work.getByRole("status")).toHaveText("cancelled");
  expect((await (await request.get(`/api/projects/${projectId}/requirements`)).json()).requirements).toHaveLength(1);
});
test("revision feedback replaces a pending proposal without applying it",async({page,request})=>{
  const projectId=await setup(request),work=await open(page,projectId);
  await work.getByLabel("Task objective",{exact:true}).fill("Prepare requirements with explicit review feedback");await work.getByLabel("Verified source facts",{exact:true}).fill("A customer confirms a displayed bundle price.");await work.getByRole("button",{name:"Start task",exact:true}).click();
  await completeInterview(page);await expect(work.getByRole("button",{name:"Apply artifact change set",exact:true})).toBeVisible();
  await work.getByLabel("Revision feedback",{exact:true}).fill("Keep the verified scope and clarify the wording for review.");await work.getByRole("button",{name:"Request revision",exact:true}).click();
  await expect(work.getByRole("button",{name:"Apply artifact change set",exact:true})).toBeVisible();
  const tasks=await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers:{"x-workbench-role":"Admin"}})).json();
  await expect.poll(async()=>{const detail=await (await request.get(`/api/projects/${projectId}/harness/runs/${tasks.tasks[0].run.id}`,{headers:{"x-workbench-role":"Admin"}})).json();return detail.proposals.map((p:{status:string})=>p.status);}).toEqual(["rejected","pending"]);
  expect((await (await request.get(`/api/projects/${projectId}/requirements`)).json()).requirements).toHaveLength(0);
});
test("an unauthorized role cannot start another stage's task",async({page,request})=>{
  const projectId=await setup(request);const result=await request.post(`/api/projects/${projectId}/harness/tasks`,{headers:{"x-workbench-role":"Business Owner","idempotency-key":crypto.randomUUID()},data:{workflowId:"prepare_hla",objective:"Prepare an architecture pack"}});expect(result.status()).toBe(403);
  const work=await open(page,projectId);await work.getByRole("combobox",{name:"Workflow",exact:true}).selectOption("derive_frs");await work.getByLabel("Task objective",{exact:true}).fill("Derive FRS before upstream approval");await work.getByRole("button",{name:"Start task",exact:true}).click();await expect(page.getByRole("complementary",{name:"Task conversation"}).getByText(/current brs artifact must pass/)).toBeVisible();
});
for(const width of [390,800,1600])test(`task control surface is usable in light and dark at ${width}px`,async({page,request},testInfo)=>{
  const projectId=await setup(request);await page.setViewportSize({width,height:900});const work=await open(page,projectId);
  await work.getByLabel("Task objective",{exact:true}).fill("Prepare requirements for responsive review");await work.getByRole("button",{name:"Start task",exact:true}).click();await expect(page.getByRole("region",{name:"Current harness question"})).toContainText("scope and outcome");
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  const selector=await chat.getByRole("combobox",{name:"Task conversation",exact:true}).boundingBox(),status=await chat.getByRole("status").boundingBox();
  expect(status!.y).toBeGreaterThanOrEqual(selector!.y+selector!.height);
  await expect(chat.getByLabel("Task message",{exact:true})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:testInfo.outputPath("task-light.png")});
  await page.getByRole("button",{name:"Switch to dark mode"}).click();await expect(page.locator(".app-shell")).toHaveAttribute("data-theme","dark");expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:testInfo.outputPath("task-dark.png")});
});
test("changed evidence blocks clarification and creates an explicit successor",async({page,request})=>{
  const projectId=await setup(request),work=await open(page,projectId);
  await work.getByLabel("Task objective",{exact:true}).fill("Prepare requirements with a visible source rebase");
  await work.getByLabel("Verified source facts",{exact:true}).fill("The customer reviews the complete price before purchase.");
  await work.getByRole("button",{name:"Start task",exact:true}).click();
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  const owner=chat.getByLabel("Task message",{exact:true});await expect(owner).toBeVisible();
  const headers={"x-workbench-role":"Admin"};const tasks=await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers})).json();const old=tasks.tasks[0].run;
  const sectionId=Object.keys(old.manifest.targetRevisions)[0];
  const changed=await request.patch(`/api/documents/${encodeURIComponent(old.manifest.documentId)}/sections/${encodeURIComponent(sectionId)}`,{data:{actorRole:"Admin",body:["Human revised the source scope while clarification was pending."],expectedRevision:old.manifest.targetRevisions[sectionId]}});expect(changed.ok()).toBe(true);
  await owner.fill("Business owner");await chat.getByRole("button",{name:"Send answer",exact:true}).click();
  await expect(chat.getByRole("status")).toContainText("blocked");
  await chat.getByRole("button",{name:"Open task details",exact:true}).click();
  await work.getByRole("button",{name:"Rebase into successor task",exact:true}).click();await expect(page.getByRole("region",{name:"Current harness question"})).toBeVisible();
  await expect.poll(async()=>{const result=await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers})).json();return result.tasks[0].run.successorOf;}).toBe(old.id);
  expect((await (await request.get(`/api/projects/${projectId}/harness/runs/${old.id}`,{headers})).json()).run.status).toBe("cancelled");
});
test("unknown blockers can be corrected in chat and a failed submission retains the reply",async({page,request})=>{
  const projectId=await setup(request),work=await open(page,projectId);
  await work.getByLabel("Task objective",{exact:true}).fill("Interview with an unknown owner and a correction");
  await work.getByLabel("Verified source facts",{exact:true}).fill("Show the full price before purchase.");
  await work.getByRole("button",{name:"Start task",exact:true}).click();
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("owner");
  await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Current harness question"})).toContainText("measure");
  await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await expect(chat.getByRole("button",{name:"Prepare draft",exact:true})).toBeDisabled();
  await chat.getByRole("combobox",{name:"Reply target",exact:true}).selectOption({label:"Correct: Who is the accountable owner of the requirements?"});
  await chat.getByLabel("Task message",{exact:true}).fill("Digital Business Team");
  await page.route("**/harness/runs/*/conversation",async route=>{if(route.request().method()==="POST")await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"Simulated disconnect; please retry."})});else await route.continue();});
  await chat.getByRole("button",{name:"Send answer",exact:true}).click();
  await expect(chat.getByRole("alert")).toContainText("Simulated disconnect");
  await expect(chat.getByLabel("Task message",{exact:true})).toHaveValue("Digital Business Team");
  await page.unroute("**/harness/runs/*/conversation");
  await chat.getByRole("button",{name:"Send answer",exact:true}).click();
  await expect(chat.getByRole("button",{name:"Prepare draft",exact:true})).toBeEnabled();
  await expect(chat.getByRole("region",{name:"Interview recap"})).toContainText("Digital Business Team");
  await page.reload();
  await expect(chat.getByRole("region",{name:"Interview recap"})).toContainText("Digital Business Team");
  await expect(page.getByRole("region",{name:"Current interview question",exact:true})).toHaveCount(0);
  const tasks=(await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers:{"x-workbench-role":"Admin"}})).json()).tasks;
  const transcript=(await (await request.get(`/api/projects/${projectId}/harness/runs/${tasks[0].run.id}/conversation`,{headers:{"x-workbench-role":"Admin"}})).json()).messages;
  expect(transcript.filter((message:{supersedes?:string})=>message.supersedes)).toHaveLength(1);
});

test("task selection is explicit and browser navigation restores the selected conversation",async({page,request})=>{
  const projectId=await setup(request),headers={"x-workbench-role":"Admin"};
  const ids:string[]=[];
  for(const objective of ["Gather facts for the first task","Gather facts for the second task"]) {
    const result=await request.post(`/api/projects/${projectId}/harness/tasks`,{headers:{...headers,"idempotency-key":crypto.randomUUID()},data:{workflowId:"prepare_brs",objective,interactionMode:"guided_interview"}});
    expect(result.ok()).toBe(true);ids.push((await result.json()).run.id);
  }
  await open(page,projectId);
  await page.getByRole("button",{name:"Open chat",exact:true}).click();
  await page.getByRole("button",{name:"Task conversations",exact:true}).click();
  const chat=page.getByRole("complementary",{name:"Task conversation"});
  await expect(chat.getByRole("combobox",{name:"Task conversation",exact:true})).toHaveValue("");
  await chat.getByRole("combobox",{name:"Task conversation",exact:true}).selectOption(ids[0]);
  await expect(chat.getByRole("heading",{name:"Gather facts for the first task",exact:true})).toBeVisible();
  await chat.getByRole("combobox",{name:"Task conversation",exact:true}).selectOption(ids[1]);
  await expect(page).toHaveURL(new RegExp(`harnessRun=${ids[1]}`));
  await page.goBack();
  await expect(chat.getByRole("heading",{name:"Gather facts for the first task",exact:true})).toBeVisible();
  await page.reload();
  await expect(chat.getByRole("combobox",{name:"Task conversation",exact:true})).toHaveValue(ids[0]);
});

test("SSE replays after Last-Event-ID and delivers subsequent durable commands",async({request,baseURL})=>{
  const projectId=await setup(request),headers={"x-workbench-role":"Admin"};
  const created=await (await request.post(`/api/projects/${projectId}/harness/tasks`,{headers:{...headers,"idempotency-key":crypto.randomUUID()},data:{workflowId:"prepare_brs",objective:"Verify durable event stream reconnection",facts:"A customer reviews the complete bundle price before purchase."}})).json();
  const runUrl=`/api/projects/${projectId}/harness/runs/${created.run.id}`;
  await expect.poll(async()=> (await (await request.get(runUrl,{headers})).json()).run.status).toBe("waiting_input");
  const run=(await (await request.get(runUrl,{headers})).json()).run;
  const history=(await (await request.get(`${runUrl}/events?format=json`,{headers})).json()).events;const cursor=history.at(-1).id;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    const stream=await fetch(new URL(`${runUrl}/events`,baseURL),{headers:{...headers,"Last-Event-ID":String(cursor)},signal:controller.signal});expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const reader=stream.body!.getReader();await reader.read();
    const answered=await request.post(`${runUrl}/input`,{headers:{...headers,"idempotency-key":crypto.randomUUID()},data:{expectedRunVersion:run.version,requestId:`brs:${run.generation}`,answers:{owner:"Business owner"}}});expect(answered.ok()).toBe(true);
    let text="";while(!text.includes("command.input")){const part=await reader.read();if(part.done)break;text+=new TextDecoder().decode(part.value);}
    expect(text).toContain("command.input");const ids=[...text.matchAll(/^id: (\d+)$/gm)].map(match=>Number(match[1]));expect(ids.length).toBeGreaterThan(0);expect(ids.every(id=>id>cursor)).toBe(true);
  }finally{clearTimeout(timer);controller.abort();}
});
