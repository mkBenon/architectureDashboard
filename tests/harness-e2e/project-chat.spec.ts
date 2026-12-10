import {test,expect,type APIRequestContext,type Page} from "@playwright/test";

const headers={"x-workbench-role":"Admin"};
async function setup(request:APIRequestContext) {
  const config=await (await request.get("/api/harness/config")).json();expect(config.enabled).toBe(true);expect(config.provider).toBe("mock");
  const pack=await (await request.post("/api/template-packs/kente-v1/import",{headers,data:{}})).json();
  for(const template of pack.templates.filter((item:{status:string})=>item.status!=="approved"))expect((await request.post(`/api/templates/${template.id}/approve`,{headers,data:{}})).ok()).toBe(true);
  const policies=await (await request.get("/api/standards/policies")).json();
  if(!policies.versions.some((item:{status:string})=>item.status==="approved")){
    const draft=await (await request.post("/api/standards/policies",{headers,data:{baseVersion:0,config:{requireQaDesignForFrs:false,requireApprovedMappings:false,requiredArchitectureViews:["Business","Information"]}}})).json();
    expect((await request.post(`/api/standards/policies/${draft.versions[0].version}/approve`,{headers,data:{}})).ok()).toBe(true);
  }
  return (await (await request.post("/api/projects",{data:{name:`Project chat browser ${Date.now()}`}})).json()).project.id as string;
}
async function open(page:Page,projectId:string) {
  await page.goto(`/?project=${projectId}&stage=business&doc=${encodeURIComponent(`${projectId}::brs`)}&section=exec-summary&view=project-chat`);
  await page.getByRole("combobox",{name:"Current role"}).first().selectOption("Admin");
  const chat=page.getByRole("complementary",{name:"Project chat",exact:true});await expect(chat).toBeVisible();return chat;
}
async function switchProject(page:Page,request:APIRequestContext,projectId:string) {
  const snapshot=await (await request.get(`/api/projects/${projectId}/workbench`)).json();
  await page.getByRole("button",{name:/^Project:/}).click();
  const dialog=page.getByRole("dialog",{name:"Project switcher"});await dialog.getByRole("searchbox",{name:"Search local projects"}).fill(snapshot.project.name);
  await dialog.locator(".project-row").filter({hasText:snapshot.project.name}).click();
  await page.getByRole("combobox",{name:"Current role"}).first().selectOption("Admin");
  await expect(page.getByRole("complementary",{name:"Project chat",exact:true})).toBeVisible();
}
async function answer(page:Page,text:string) {
  const chat=page.getByRole("complementary",{name:"Project chat",exact:true});
  await chat.getByRole("button",{name:"Answer current question",exact:true}).click();
  await chat.getByLabel("Project message",{exact:true}).fill(text);await chat.getByRole("button",{name:"Send answer",exact:true}).click();
}
async function draft(page:Page) {
  const chat=page.getByRole("complementary",{name:"Project chat",exact:true});
  await chat.getByRole("button",{name:"Start guided work",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("scope and outcome",{timeout:15000});
  await answer(page,"Customers see the complete bundle price before confirming a purchase.");
  await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("owner");
  await answer(page,"Digital business owner");
  await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("measure");
  await chat.getByRole("button",{name:"Answer current question",exact:true}).click();
  await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Project interview recap"})).toBeVisible();
  await chat.getByRole("button",{name:"Prepare draft",exact:true}).click();
  await expect(chat.getByRole("button",{name:"Review proposal",exact:true})).toBeVisible();
}
test("project chat supports discussion, saved answers, adjacent review, and background stage continuation",async({page,request},testInfo)=>{
  const projectId=await setup(request),chat=await open(page,projectId),base=`/api/projects/${projectId}/harness/project-chat`;
  await expect(chat.getByRole("list",{name:"Project progress"})).toContainText("BRS");
  expect((await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers})).json()).tasks).toHaveLength(0);
  await chat.getByRole("button",{name:"Start guided work",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("scope and outcome",{timeout:15000});
  const before=(await (await request.get(base,{headers})).json()).run;
  await chat.getByLabel("Project message",{exact:true}).fill("Why are we asking about scope?");await chat.getByRole("button",{name:"Send question",exact:true}).click();
  await expect(chat.getByLabel("Project transcript")).toContainText("[MOCK]",{timeout:15000});
  expect((await (await request.get(base,{headers})).json()).run.inputs).toEqual(before.inputs);
  await chat.getByRole("button",{name:"Answer current question",exact:true}).click();await chat.getByLabel("Project message",{exact:true}).fill("Customers see the complete bundle price before confirming a purchase.");
  await page.reload();await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("Customers see the complete bundle price before confirming a purchase.");
  await chat.getByRole("button",{name:"Send answer",exact:true}).click();await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("owner");
  await answer(page,"Digital business owner");await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("measure");
  await chat.getByRole("button",{name:"Answer current question",exact:true}).click();await chat.getByRole("button",{name:"I don’t know yet",exact:true}).click();
  await chat.getByRole("button",{name:"Prepare draft",exact:true}).click();await chat.getByRole("button",{name:"Review proposal",exact:true}).click();
  const review=page.getByRole("region",{name:"Project task review",exact:true});await expect(review).toBeVisible();await expect(chat).toBeVisible();
  await expect(review.getByRole("button",{name:"Apply artifact change set",exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("project-chat-review.png"),fullPage:true});
  await review.getByRole("button",{name:"Apply artifact change set",exact:true}).click();await expect(review.getByRole("status")).toHaveText("waiting approval");
  const snapshot=await (await request.get(`/api/projects/${projectId}/workbench`)).json(),doc=snapshot.documents.find((item:{id:string})=>item.id.endsWith("::brs"));
  // Explicit synthetic reviewer actions against the isolated test project.
  for(const section of doc.sections.filter((item:{title:string})=>/approval/i.test(item.title)))expect((await request.post(`/api/documents/${encodeURIComponent(doc.id)}/sections/${section.id}/status`,{data:{actorRole:"Admin",status:"Reviewed"}})).ok()).toBe(true);
  for(const check of doc.qualityChecks)expect((await request.patch(`/api/documents/${encodeURIComponent(doc.id)}/quality-checks`,{data:{actorRole:"Admin",label:check.label,state:"pass"}})).ok()).toBe(true);
  const requirements=await (await request.get(`/api/projects/${projectId}/requirements`)).json();
  for(const requirement of requirements.requirements)expect((await request.post(`/api/projects/${projectId}/requirements/${requirement.id}/approve`,{data:{actorRole:"Admin",revision:requirement.revision}})).ok()).toBe(true);
  const approved=await request.post(`/api/documents/${encodeURIComponent(doc.id)}/approvals`,{data:{actorRole:"Admin",decision:"approved"}});expect(approved.ok(),await approved.text()).toBe(true);
  await expect.poll(async()=>(await (await request.get(base,{headers})).json()).run?.stage,{timeout:20000}).toBe("frs");
  await expect(chat.getByRole("list",{name:"Project progress"}).locator("li").filter({has:page.getByText("BRS",{exact:true})})).toContainText("approved");
  await expect.poll(async()=>{
    if(await chat.getByRole("button",{name:"Resume guidance",exact:true}).isVisible())return true;
    if(await chat.getByRole("alert").filter({hasText:"guidance changed"}).isVisible())await chat.getByRole("button",{name:"Use current task",exact:true}).click();
    const pause=chat.getByRole("button",{name:"Pause guidance",exact:true});if(await pause.isEnabled())await pause.click();return false;
  },{timeout:15000}).toBe(true);
});
test("failed sends retain the reply and project navigation isolates drafts and restores review",async({page,request})=>{
  const projectId=await setup(request),other=await setup(request),chat=await open(page,projectId);
  await draft(page);await chat.getByRole("button",{name:"Review proposal",exact:true}).click();
  await expect(page).toHaveURL(/projectReview=/);await page.reload();await expect(page.getByRole("region",{name:"Project task review",exact:true})).toBeVisible();
  await chat.getByLabel("Project message",{exact:true}).fill("Explain the next approval.");
  await page.route("**/harness/project-chat/messages",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"Synthetic disconnect"})}));
  await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByRole("alert")).toContainText("Synthetic disconnect");await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("Explain the next approval.");
  await page.unroute("**/harness/project-chat/messages");
  await switchProject(page,request,other);await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("");await expect(chat.getByLabel("Project transcript")).not.toContainText("complete bundle price");
  await expect(page.getByRole("region",{name:"Project task review",exact:true})).toHaveCount(0);
  await switchProject(page,request,projectId);await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("Explain the next approval.");
});
for(const width of [390,800,1600])test(`project chat and review remain usable at ${width}px in both themes`,async({page,request},testInfo)=>{
  const projectId=await setup(request);await page.setViewportSize({width,height:1000});const chat=await open(page,projectId);await draft(page);
  await chat.getByRole("button",{name:"Review proposal",exact:true}).click();
  await expect(page.getByRole("region",{name:"Project task review",exact:true}).getByRole("button",{name:"Apply artifact change set",exact:true})).toBeVisible();
  await expect(chat.getByLabel("Project message",{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await page.screenshot({path:testInfo.outputPath(`project-chat-${width}-light.png`),fullPage:true});
  await page.getByRole("button",{name:"Switch to dark mode"}).click();await expect(page.locator(".app-shell")).toHaveAttribute("data-theme","dark");expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await page.screenshot({path:testInfo.outputPath(`project-chat-${width}-dark.png`),fullPage:true});
});
test("a lost accepted response can be retried after reload without duplicating the question",async({page,request})=>{
  const projectId=await setup(request),chat=await open(page,projectId),text="Explain the next stage without starting work.";
  await page.route("**/harness/project-chat/messages",async route=>{const response=await route.fetch();expect(response.status()).toBe(202);await route.abort("failed");});
  await chat.getByLabel("Project message",{exact:true}).fill(text);await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByRole("alert")).toBeVisible();
  await page.unroute("**/harness/project-chat/messages");await page.reload();await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue(text);
  await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("");
  const snapshot=await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json();
  expect(snapshot.messages.filter((message:{role:string;text:string})=>message.role==="user"&&message.text===text)).toHaveLength(1);
  expect((await (await request.get(`/api/projects/${projectId}/harness/tasks`,{headers})).json()).tasks).toHaveLength(0);
});

async function pasteImage(page:Page,name="clipboard-screenshot.png") {
  await page.getByRole("complementary",{name:"Project chat",exact:true}).getByLabel("Project message",{exact:true}).evaluate((element,name)=>{
    const base64="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
    const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(base64),character=>character.charCodeAt(0))],name,{type:"image/png"}));
    element.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
  },name);
  const pending=page.getByLabel("Pending image attachments");await expect(pending.getByRole("img",{name:`Attached image: ${name}`,exact:true})).toBeVisible();
  await expect.poll(()=>pending.getByRole("img",{name:`Attached image: ${name}`,exact:true}).evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}
test("pasted image previews can be removed, restored, sent without text and replayed",async({page,request},testInfo)=>{
  const projectId=await setup(request),chat=await open(page,projectId);
  await chat.getByLabel("Project message",{exact:true}).fill("Keep this caption while pasting.");await pasteImage(page);
  await expect(chat.getByLabel("Project message",{exact:true})).toHaveValue("Keep this caption while pasting.");
  await chat.getByRole("button",{name:"Remove image clipboard-screenshot.png",exact:true}).click();await expect(chat.getByLabel("Pending image attachments")).toHaveCount(0);
  await pasteImage(page);await chat.getByLabel("Project message",{exact:true}).fill("");await page.reload();
  await expect(chat.getByLabel("Pending image attachments").getByRole("img")).toBeVisible();await expect(chat.getByRole("button",{name:"Send question",exact:true})).toBeEnabled();
  await expect(chat.getByLabel("Pending image attachments").getByRole("img")).toBeInViewport({ratio:1});await expect(chat.getByRole("button",{name:"Send question",exact:true})).toBeInViewport({ratio:1});
  await page.screenshot({path:testInfo.outputPath("project-chat-pasted-image.png"),fullPage:true});
  await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByLabel("Pending image attachments")).toHaveCount(0);
  await expect(chat.getByLabel("Project transcript").getByRole("img")).toHaveCount(1);await expect(chat.getByLabel("Project transcript")).toContainText("[MOCK]",{timeout:15000});
  await page.reload();await expect(chat.getByLabel("Project transcript").getByRole("img")).toHaveCount(1);
  const snapshot=await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json();expect(snapshot.messages.filter((message:{role:string})=>message.role==="user")[0].attachments).toHaveLength(1);
});
test("a lost image message response retains its preview and retries once after reload",async({page,request})=>{
  const projectId=await setup(request),chat=await open(page,projectId);await pasteImage(page);
  await page.route("**/harness/project-chat/messages",async route=>{expect((await route.fetch()).status()).toBe(202);await route.abort("failed");});
  await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByRole("alert")).toBeVisible();await expect(chat.getByLabel("Pending image attachments").getByRole("img")).toHaveCount(1);
  await page.unroute("**/harness/project-chat/messages");await page.reload();await expect(chat.getByLabel("Pending image attachments").getByRole("img")).toHaveCount(1);
  await chat.getByRole("button",{name:"Send question",exact:true}).click();await expect(chat.getByLabel("Pending image attachments")).toHaveCount(0);
  const snapshot=await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json();expect(snapshot.messages.filter((message:{role:string})=>message.role==="user")).toHaveLength(1);
});
test("image drafts stay in their project and interview answers retain their images",async({page,request})=>{
  const projectId=await setup(request),other=await setup(request),chat=await open(page,projectId);await pasteImage(page);
  await switchProject(page,request,other);await expect(chat.getByLabel("Pending image attachments")).toHaveCount(0);
  await switchProject(page,request,projectId);await expect(chat.getByLabel("Pending image attachments").getByRole("img")).toHaveCount(1);
  await chat.getByRole("button",{name:"Start guided work",exact:true}).click();await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("scope and outcome",{timeout:15000});
  await chat.getByRole("button",{name:"Answer current question",exact:true}).click();await chat.getByLabel("Project message",{exact:true}).fill("Customers see the complete bundle price before confirming a purchase.");await chat.getByRole("button",{name:"Send answer",exact:true}).click();
  await expect(chat.getByRole("region",{name:"Current project question"})).toContainText("owner");await expect(chat.getByLabel("Project transcript").getByRole("img")).toHaveCount(1);
  const snapshot=await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json();const uploadId=snapshot.messages.find((message:{attachments?:unknown[]})=>message.attachments?.length)?.attachments[0].uploadId;expect(uploadId).toBeTruthy();expect(snapshot.run.manifest.sources.some((source:{content:{id?:string}})=>source.content.id===uploadId)).toBe(true);
});
test("revision feedback accepts pasted images and keeps the replacement draft under review",async({page,request})=>{
  const projectId=await setup(request),chat=await open(page,projectId);await draft(page);
  const before=await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json();
  await chat.getByRole("button",{name:"Request draft revision",exact:true}).click();await pasteImage(page);await chat.getByLabel("Project message",{exact:true}).fill("Use this reference image when revising.");await chat.getByRole("button",{name:"Send revision request",exact:true}).click();
  await expect.poll(async()=>(await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json()).run.proposalId).not.toBe(before.run.proposalId);
  await expect(chat.getByLabel("Project transcript")).toContainText("Use this reference image when revising.");await expect(chat.getByLabel("Project transcript").getByRole("img")).toHaveCount(1);
  await expect.poll(async()=>(await (await request.get(`/api/projects/${projectId}/harness/project-chat`,{headers})).json()).run.status).toBe("waiting_review");
});
