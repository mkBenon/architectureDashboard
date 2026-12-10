import { expect, test, type APIRequestContext } from "@playwright/test";

async function project(request: APIRequestContext, name: string) {
  const response = await request.post("/api/projects", { data: { name: `UX regression ${name} ${Date.now()}` } });
  expect(response.ok()).toBeTruthy();
  const { project } = await response.json();
  const snapshot = await (await request.get(`/api/projects/${project.id}/workbench`)).json();
  return { id: project.id as string, documents: snapshot.documents as Array<{ id: string; type: string; sections: Array<{ id: string; title: string; revision: number }> }> };
}

test("a failed save retains text, retries, approves only its revision and reopens on edit", async ({ page, request }) => {
  const p = await project(request, "section lifecycle");
  const doc = p.documents.find(d => d.type === "BRS")!, section = doc.sections[0];
  await page.goto(`/?project=${p.id}&stage=business&doc=${doc.id}&section=${section.id}`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Admin");
  const endpoint = (url: URL) => decodeURIComponent(url.pathname) === `/api/documents/${doc.id}/sections/${section.id}`;
  await page.route(endpoint, async route => { if (route.request().method() === "PATCH") { await route.fulfill({ status: 500, json: { error: "Test save failure. Draft retained." } }); } else await route.continue(); });
  const editor = page.getByRole("textbox", { name: "Executive Summary content" });
  await editor.fill("Customers can buy a bundle with a clear price and confirmation.");
  await expect(page.getByText("Test save failure. Draft retained.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve revision", exact: true })).toBeDisabled();
  await expect(editor).toHaveValue(/clear price/);
  await page.unroute(endpoint);
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved · revision 2" })).toBeVisible();
  await page.getByRole("button", { name: "Approve revision", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/api/projects/${p.id}/workbench`)).json()).documents.find((d: { id: string }) => d.id === doc.id).sections[0].status).toBe("Approved");
  await editor.fill("Customers can buy or renew a bundle with an explicit confirmation.");
  await expect(page.getByRole("status").filter({ hasText: "Saved · revision 3" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Customers can buy or renew a bundle with an explicit confirmation.", { exact: true })).toBeVisible();
  const saved = (await (await request.get(`/api/projects/${p.id}/workbench`)).json()).documents.find((d: { id: string }) => d.id === doc.id).sections[0];
  expect(saved.status).toBe("Draft"); expect(saved.sync.approvedRevision).toBeUndefined();
});

test("QA preview, editable design, failed run, defect, retest and closure form one journey", async ({ page, request }) => {
  const p = await project(request, "QA lifecycle");
  const frs = p.documents.find(d => d.type === "FRS")!;
  const req = frs.sections.find(s => s.title === "Functional Requirements")!;
  const ac = frs.sections.find(s => s.title === "Acceptance Criteria")!;
  await request.patch(`/api/documents/${frs.id}/sections/${req.id}`, { data: { actorRole: "Functional Analyst", body: ["FR-001: Display the price before confirming a bundle purchase."] } });
  await request.patch(`/api/documents/${frs.id}/sections/${ac.id}`, { data: { actorRole: "Functional Analyst", body: ["Given an eligible customer, when a bundle is chosen, then the total price is displayed."] } });
  await page.goto(`/?project=${p.id}&stage=quality&doc=${p.id}::qa-assurance&section=qa-strategy`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("QA Lead");
  await page.getByRole("button", { name: "Generate from FRS", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Review generated QA scenarios" });
  await expect(preview).toBeVisible();
  expect((await (await request.get(`/api/projects/${p.id}/qa`)).json()).qa.testCases).toHaveLength(0);
  await preview.getByRole("button", { name: "Apply scenarios", exact: true }).click();
  await page.getByRole("button", { name: "Edit test case", exact: true }).click();
  const design = page.getByRole("dialog", { name: "Edit test case" });
  await design.getByLabel("Test case title", { exact: true }).fill("Price is visible before confirmation");
  await design.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Record run", exact: true }).click();
  let run = page.getByRole("dialog", { name: "Record manual run" });
  await run.getByLabel("Result", { exact: true }).selectOption("failed");
  await run.getByLabel("Actual result and observations").fill("The confirmation screen omitted the total price.");
  await run.getByRole("button", { name: "Record result", exact: true }).click();
  await page.getByRole("button", { name: "Log defect", exact: true }).click();
  const defect = page.getByRole("dialog", { name: "Log defect" });
  await defect.getByLabel("Defect title").fill("Missing total price");
  await defect.getByLabel("Assigned owner").fill("Checkout team");
  await defect.getByLabel("Reproduction steps and observations").fill("Choose a bundle and continue. The price label is absent.");
  await defect.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("tab", { name: "Cases", exact: true }).click();
  await page.getByRole("button", { name: "Record run", exact: true }).click();
  run = page.getByRole("dialog", { name: "Record manual run" });
  await run.getByLabel("Actual result and observations").fill("Retest: the total price is displayed before confirmation.");
  await run.getByRole("button", { name: "Record result", exact: true }).click();
  await page.getByRole("tab", { name: "Defects", exact: true }).click();
  await page.getByRole("button", { name: "Triage / retest", exact: true }).click();
  const triage = page.getByRole("dialog", { name: "Triage and retest defect" });
  await triage.getByLabel("Status", { exact: true }).selectOption("closed");
  await triage.getByLabel("Resolution or risk acceptance rationale").fill("Fixed the missing price label and verified by retest.");
  await triage.getByLabel("Passing retest").selectOption({ index: 1 });
  await triage.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/api/projects/${p.id}/qa`)).json()).qa.defects[0].status).toBe("closed");
  await page.reload();
  await expect(page.getByRole("button", { name: "Triage / retest" })).toBeVisible();
});

test("opening API contracts is read-only and production execution needs explicit consent", async ({ page, request }) => {
  const p = await project(request, "contract safety");
  let executions = 0;
  page.on("request", request => { if (request.url().endsWith("/api/contracts/run")) executions++; });
  await page.goto(`/?project=${p.id}&stage=business&doc=${p.id}::api-contracts&section=api-library`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Functional Analyst");
  await page.getByRole("button", { name: "API Contracts", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add contract", exact: true })).toBeVisible();
  expect((await (await request.get(`/api/projects/${p.id}/contracts`)).json()).contracts).toHaveLength(0);
  expect(executions).toBe(0);
  const definition = JSON.stringify({ openapi: "3.0.3", paths: { "/orders": { post: { responses: { "201": { description: "Created" } } } } } });
  await request.post(`/api/projects/${p.id}/contracts`, { data: { actorRole: "Functional Analyst", contract: { id: "orders", name: "Orders", method: "POST", path: "/orders", preprodBaseUrl: "https://test.example", prodBaseUrl: "https://prod.example", preprodOpenApi: definition, prodOpenApi: definition } } });
  const denied = await request.post("/api/contracts/run", { data: { projectId: p.id, contractId: "orders", testCaseId: "201", baseUrl: "https://prod.example", environment: "prod", curl: "curl https://prod.example/orders" } });
  expect(denied.status()).toBe(409); expect((await denied.json()).error).toContain("explicit confirmation");
});

test("chat stays beside the artifact and direct Mermaid authoring survives reload", async ({ page, request }) => {
  const p = await project(request, "visual authoring");
  const doc = p.documents.find(d => d.type === "HLA")!, section = doc.sections[0];
  await page.goto(`/?project=${p.id}&stage=hla&doc=${doc.id}&section=${section.id}`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Architect");
  await page.getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(page.getByRole("region", { name: "Document review workspace", exact: true })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Stage assistant workspace", exact: true })).toBeVisible();
  await page.getByText("Add visual", { exact: true }).click();
  await page.getByRole("button", { name: "Add Mermaid", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add Mermaid" });
  await dialog.getByLabel("Title", { exact: true }).fill("Order flow");
  await dialog.getByLabel("Alternative text").fill("Customer sends an order to the API");
  await dialog.getByLabel("Mermaid source").fill("graph LR\nCustomer --> API");
  await dialog.getByRole("button", { name: "Add to section", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".section-visual-card svg")).toBeVisible();
  await page.reload();
  await expect(page.locator(".section-visual-card svg")).toBeVisible();
});

test("Back and Forward restore the selected document section", async ({ page, request }) => {
  const p = await project(request, "navigation");
  const doc = p.documents.find(d => d.type === "BRS")!;
  await page.goto(`/?project=${p.id}&stage=business&doc=${doc.id}&section=${doc.sections[0].id}`);
  await page.getByRole("combobox", { name: "Selected document section", exact: true }).selectOption({ label: "Business Problem / Opportunity · Draft" });
  await expect(page.getByRole("heading", { name: "Business Problem / Opportunity", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Executive Summary", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Business Problem / Opportunity", exact: true })).toBeVisible();
});

test("business intent flows through structured FRS criteria into independent QA cases", async ({ page, request }) => {
  const p = await project(request, "BR to AC to QA");
  const brs = p.documents.find(d => d.type === "BRS")!;
  await page.goto(`/?project=${p.id}&stage=business&doc=${brs.id}&section=${brs.sections[0].id}`);
  const role = page.getByRole("combobox", { name: "Current role" }).first();
  await role.selectOption("Business Owner");
  await page.getByRole("button", { name: "Requirements & criteria", exact: true }).click();
  await page.getByRole("button", { name: "Add requirement", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Add business requirement" });
  await dialog.getByLabel("Requirement title").fill("Show complete prices before purchase");
  await dialog.getByLabel("Measurable outcome").fill("Every checkout displays the total price before confirmation.");
  await dialog.getByLabel("Accountable owner").fill("Digital business owner");
  await dialog.getByRole("button", { name: "Save requirement", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await role.selectOption("Business Lead");
  await page.getByRole("button", { name: "Approve requirement", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve requirement", exact: true })).toHaveCount(0);
  await role.selectOption("Functional Analyst");
  await page.getByRole("button", { name: "FRS", exact: true }).click();
  await page.getByRole("button", { name: "Requirements & criteria", exact: true }).click();
  await page.getByRole("button", { name: "Add requirement", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Add functional requirement" });
  await dialog.getByLabel("Requirement title").fill("Display the checkout total");
  await dialog.getByLabel("Measurable outcome").fill("The displayed price includes taxes and fees.");
  await dialog.getByLabel("Accountable owner").fill("Checkout analyst");
  await dialog.getByLabel("Source business requirement", { exact: true }).selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Save requirement", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  for (const behaviour of [
    { title: "Available offer", given: "an available offer", when: "checkout is opened", then: "the complete price is displayed" },
    { title: "Expired offer", given: "an expired offer", when: "checkout is opened", then: "an availability error is displayed" },
  ]) {
    await page.getByRole("button", { name: "Add criterion", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Add acceptance criterion" });
    await dialog.getByLabel("Behaviour name").fill(behaviour.title);
    await dialog.getByLabel("Given", { exact: true }).fill(behaviour.given);
    await dialog.getByLabel("When", { exact: true }).fill(behaviour.when);
    await dialog.getByLabel("Then", { exact: true }).fill(behaviour.then);
    await dialog.getByRole("button", { name: "Save criterion", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await role.selectOption("FA Lead");
  await page.getByRole("button", { name: "Approve requirement", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve requirement", exact: true })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Workflow stages" }).getByRole("button", { name: /^Quality Engineering QA/ }).click();
  await role.selectOption("Quality Engineer");
  await page.getByRole("button", { name: "Generate from FRS", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Review generated QA scenarios" });
  await expect(dialog.locator("article")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Apply scenarios", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const qa = (await (await request.get(`/api/projects/${p.id}/qa`)).json()).qa;
  expect(qa.testCases).toHaveLength(2);
  expect(new Set(qa.testCases.map((c: { acceptanceCriterionId: string }) => c.acceptanceCriterionId)).size).toBe(2);
  expect(qa.gate.pass).toBe(false);
  await page.getByRole("tab", { name: "Coverage", exact: true }).click();
  await expect(page.getByText("FR-001 / AC-001", { exact: true })).toBeVisible();
  await expect(page.getByText("FR-001 / AC-002", { exact: true })).toBeVisible();
  await page.goto(`/?project=${p.id}&stage=business&doc=${brs.id}&section=${brs.sections[0].id}&view=traceability`);
  const matrix = page.getByRole("region", { name: "Project traceability matrix" });
  await expect(matrix.getByRole("button", { name: "AC-002: Expired offer", exact: true }).first()).toBeVisible();
  await matrix.getByRole("button", { name: "AC-002: Expired offer", exact: true }).first().click();
  await expect(page.getByRole("region", { name: "Structured requirements" }).getByText("FR-001", { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/record=/);
  await page.reload();
  await expect(page.getByRole("region", { name: "Structured requirements" }).getByRole("heading", { name: "Display the checkout total", exact: true })).toBeVisible();
});

test("only Admin can prepare and approve a global typed standards policy", async ({ page, request }) => {
  const previous = await (await request.get("/api/standards/policies")).json();
  const prior = previous.versions.find((version: { status: string }) => version.status === "approved");
  const p = await project(request, "global policy");
  const standard = p.documents.find(item => item.type === "Standards")!;
  const rules = standard.sections.find(item => item.title === "Quality Rules")!;
  const denied = await request.post("/api/standards/policies", { headers: { "X-Workbench-Role": "Functional Analyst" }, data: { baseVersion: prior?.version ?? 0, config: { requireQaDesignForFrs: true, requireApprovedMappings: false, requiredArchitectureViews: [] } } });
  expect(denied.status()).toBe(403);
  await page.goto(`/?project=${p.id}&stage=standards&doc=${standard.id}&section=${rules.id}`);
  const role = page.getByRole("combobox", { name: "Current role" }).first();
  await role.selectOption("Admin");
  const policy = page.getByRole("region", { name: "Global governance policy" });
  await policy.getByRole("checkbox", { name: "QA design coverage before FRS approval", exact: true }).check();
  await policy.getByRole("button", { name: "Save policy revision", exact: true }).click();
  const approve = policy.getByRole("button", { name: /^Approve baseline v/ });
  await expect(approve).toBeVisible();
  const draftResult = await (await request.get("/api/standards/policies")).json();
  expect(draftResult.versions.find((v: { status: string }) => v.status === "approved")?.version).toBe(prior?.version);
  await approve.click();
  await expect(approve).toHaveCount(0);
  await role.selectOption("Functional Analyst");
  await expect(policy.getByRole("checkbox", { name: "QA design coverage before FRS approval", exact: true })).toBeDisabled();
  const activeResult = await (await request.get("/api/standards/policies")).json();
  const active = activeResult.versions.find((v: { status: string }) => v.status === "approved");
  const restored = await (await request.post("/api/standards/policies", { headers: { "X-Workbench-Role": "Admin" }, data: { baseVersion: active.version, config: prior?.config ?? { requireQaDesignForFrs: false, requireApprovedMappings: false, requiredArchitectureViews: [] } } })).json();
  const restoreResponse = await request.post(`/api/standards/policies/${restored.versions[0].version}/approve`, { headers: { "X-Workbench-Role": "Admin" }, data: {} });
  expect(restoreResponse.ok()).toBeTruthy();
});

test("a revision conflict compares saved text and preserves the user's explicit choice", async ({ page, request }) => {
  const p = await project(request, "concurrent save");
  const document = p.documents.find(item => item.type === "BRS")!, section = document.sections[0];
  await page.goto(`/?project=${p.id}&stage=business&doc=${document.id}&section=${section.id}`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Business Owner");
  const editor = page.getByRole("textbox", { name: "Executive Summary content", exact: true });
  await editor.fill("My draft retains the agreed digital purchase outcome.");
  const remote = await request.patch(`/api/documents/${document.id}/sections/${section.id}`, { data: { actorRole: "Business Owner", expectedRevision: 1, body: ["A newer saved revision records a different agreed scope."] } });
  expect(remote.ok()).toBeTruthy();
  const conflict = page.getByRole("region", { name: "Resolve section conflict", exact: true });
  await expect(conflict).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry save", exact: true })).toBeDisabled();
  await conflict.getByRole("button", { name: "Compare saved revision", exact: true }).click();
  await expect(conflict.getByText("A newer saved revision records a different agreed scope.", { exact: true })).toBeVisible();
  await expect(editor).toHaveValue("My draft retains the agreed digital purchase outcome.");
  await conflict.getByRole("button", { name: "Continue with my draft", exact: true }).click();
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved · revision 3" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("My draft retains the agreed digital purchase outcome.", { exact: true })).toBeVisible();
});

test("an uploaded section image renders from its project-owned file after reload", async ({ page, request }) => {
  const p = await project(request, "image visual");
  const document = p.documents.find(item => item.type === "HLA")!, section = document.sections[0];
  await page.goto(`/?project=${p.id}&stage=hla&doc=${document.id}&section=${section.id}`);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Architect");
  await page.getByText("Add visual", { exact: true }).click();
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add image", exact: true });
  await dialog.getByLabel("Title", { exact: true }).fill("Architecture evidence");
  await dialog.getByLabel("Alternative text", { exact: true }).fill("Synthetic architecture evidence image");
  await dialog.getByLabel("Image", { exact: true }).setInputFiles({ name: "architecture-evidence.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") });
  await dialog.getByRole("button", { name: "Add to section", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const image = page.locator(".section-visual-card img");
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(1);
  await page.reload();
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(1);
});

test("project creation and searchable switching keep maintenance out of the normal path", async ({ page }) => {
  const name = `UI created blank project ${Date.now()}`;
  await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  let switcher = page.getByRole("dialog", { name: "Project switcher", exact: true });
  await switcher.getByRole("textbox", { name: "New local project name", exact: true }).fill(name);
  await switcher.getByRole("button", { name: "New project", exact: true }).click();
  await expect(page.locator(".project-context-button")).toContainText(name);
  await expect(switcher).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Section content editor" }).getByRole("textbox")).toHaveValue("");
  await page.locator(".project-context-button").click();
  switcher = page.getByRole("dialog", { name: "Project switcher", exact: true });
  await switcher.getByRole("searchbox", { name: "Search local projects", exact: true }).fill("Requirements-to-Architecture Control Room");
  await expect(switcher.getByRole("button", { name: /^Delete project/ })).toHaveCount(0);
  await switcher.getByRole("button", { name: /^Requirements-to-Architecture Control Room Local/ }).click();
  await expect(page.locator(".project-context-button")).toContainText("Requirements-to-Architecture Control Room");
  await expect(page).toHaveURL(/project=default-project/);
  await page.goBack();
  await expect(page.locator(".project-context-button")).toContainText(name);
  await page.goForward();
  await expect(page.locator(".project-context-button")).toContainText("Requirements-to-Architecture Control Room");
});

test("slow initial loading preserves the deep link before section navigation becomes available", async ({ page, request }) => {
  const p = await project(request, "slow load"), document = p.documents.find(item => item.type === "BRS")!;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const endpoint = `/api/projects/${p.id}/workbench`;
  await page.route(url => url.pathname === endpoint, async route => { await gate; await route.continue(); });
  await page.goto(`/?project=${p.id}&stage=business&doc=${document.id}&section=${document.sections[0].id}`);
  await expect(page.getByRole("status").filter({ hasText: "Loading project..." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Document review workspace" })).toBeHidden();
  release();
  await expect(page.getByRole("heading", { name: "Executive Summary", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Selected document section", exact: true }).selectOption({ label: "Business Problem / Opportunity · Draft" });
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Executive Summary", exact: true })).toBeVisible();
});

test("an initial backend failure has a visible retry instead of an editable demo fallback", async ({ page, request }) => {
  const p = await project(request, "load recovery"), document = p.documents.find(item => item.type === "BRS")!;
  const endpoint = (url: URL) => url.pathname === `/api/projects/${p.id}/workbench`;
  await page.route(endpoint, route => route.fulfill({ status: 500, json: { error: "Synthetic connection failure" } }));
  await page.goto(`/?project=${p.id}&stage=business&doc=${document.id}&section=${document.sections[0].id}`);
  await expect(page.getByText("Synthetic connection failure", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Document review workspace" })).toBeHidden();
  await page.unroute(endpoint);
  await page.getByRole("button", { name: "Retry connection", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Executive Summary", exact: true })).toBeVisible();
});
